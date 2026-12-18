-- v3.84 (18.12.2026, Oliver):
-- 1. Kein Bestätigen mehr nach dem Spiel. Ein beendetes Spiel ist sofort gewertet ('confirmed').
--    Wer mitgespielt hat, kann es bis 2 Stunden nach Spielende anfechten ('reject' → 'disputed', zählt dann nicht);
--    die Anfechtung lässt sich zurückziehen ('ok'). Korrigiert wird wie bisher (reopen → neue Fassung → wieder gewertet).
--    Bestehende Spiele, die noch auf Bestätigung warten, werden jetzt gewertet.
-- 2. Selbst zählen im Doppel mit Gästen: Hat ein Team niemanden mit eigenem Handy (nur Gäste), zählt dessen Tore
--    genau ein bestimmter Spieler der Gegenseite mit (guest_counter). Gäste des eigenen Teams zählt man wie bisher.

create or replace function public.settle_match(p_match uuid)
 returns text language plpgsql security definer set search_path to '' as $function$
declare
  m public.matches;
begin
  select * into m from public.matches where id = p_match;
  if m.id is null or m.state not in ('finished', 'disputed', 'confirmed') then
    return coalesce(m.state, 'unbekannt');
  end if;
  if m.edition_id is not null then
    return m.state;
  end if;
  if exists (select 1 from public.match_confirmations
              where match_id = p_match and rev = m.rev and decision = 'reject') then
    if m.state <> 'disputed' then
      update public.matches set state = 'disputed' where id = p_match;
    end if;
    return 'disputed';
  end if;
  if m.state <> 'confirmed' then
    update public.matches set state = 'confirmed' where id = p_match;
  end if;
  return 'confirmed';
end;
$function$;

-- Anfechten ('reject', mit Hinweis) oder Anfechtung zurückziehen ('ok'); nur Mitspieler, nur bis 2 Stunden nach Spielende
create or replace function public.confirm_match(p_match uuid, p_decision text, p_comment text default null)
returns public.matches
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.my_player_id();
  m  public.matches;
begin
  if me is null then raise exception 'Kein Spielerprofil' using errcode = 'P0001'; end if;
  if p_decision not in ('ok', 'reject') then raise exception 'Unbekannte Entscheidung' using errcode = 'P0001'; end if;
  select * into m from public.matches where id = p_match for update;
  if m.id is null then raise exception 'Spiel nicht gefunden' using errcode = 'P0001'; end if;
  if m.edition_id is not null then raise exception 'Im Turnier korrigiert die Turnierleitung' using errcode = 'P0001'; end if;
  if m.state not in ('finished', 'confirmed', 'disputed') then
    raise exception 'Anfechten geht nur bei beendeten Spielen' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.match_players where match_id = p_match and player_id = me) then
    raise exception 'Du hast bei diesem Spiel nicht mitgespielt' using errcode = '42501';
  end if;
  if p_decision = 'reject' and (m.finished_at is null or m.finished_at < now() - interval '2 hours') then
    raise exception 'Nach 2 Stunden ist das Ergebnis endgültig' using errcode = 'P0001';
  end if;
  delete from public.match_confirmations where match_id = p_match and player_id = me and rev = m.rev;
  if p_decision = 'reject' then
    insert into public.match_confirmations (match_id, player_id, rev, decision, comment)
    values (p_match, me, m.rev, 'reject', nullif(btrim(coalesce(p_comment, '')), ''));
  end if;
  perform public.settle_match(p_match);
  select * into m from public.matches where id = p_match;
  return m;
end;
$$;
revoke execute on function public.confirm_match(uuid, text, text) from public, anon;
grant execute on function public.confirm_match(uuid, text, text) to authenticated;

-- Wer zählt die Tore eines Teams ohne eigenes Handy (nur Gäste)? Genau einer der Gegenseite mit eigenem Handy.
-- null: das Team zählt selbst, oder jemand zählt ohnehin für alle.
create function public.guest_counter(p_match uuid, p_team smallint) returns uuid
language sql stable security definer set search_path = '' as $$
  select case
    when exists (select 1 from public.match_players where match_id = p_match and team = p_team and device is not null) then null
    when exists (select 1 from public.matches m join public.match_players hp on hp.match_id = m.id and hp.player_id = m.host_id
                  where m.id = p_match and hp.device is null) then null
    else (select mp.player_id from public.match_players mp
           where mp.match_id = p_match and mp.team <> p_team and mp.device = 'own'
           order by (mp.position = 'off') desc nulls last, mp.player_id limit 1) end
$$;
revoke execute on function public.guest_counter(uuid, smallint) from public, anon;
grant execute on function public.guest_counter(uuid, smallint) to authenticated;

create or replace function public.record_goal(
  p_match    uuid,
  p_team     smallint,
  p_scorer   uuid default null,
  p_position text default null,
  p_own      boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  me     uuid := public.my_player_id();
  m      public.matches;
  mine   public.match_players;
  sc     public.match_players;
  cur    public.match_sets;
  nextq  int;
  s1     smallint;
  s2     smallint;
  wins   int;
  sw     smallint;
  scorer uuid := p_scorer;
  pos    text := p_position;
  own    boolean := coalesce(p_own, false);
  counter text;
  guest_side boolean := false;
begin
  -- Sperre: gleichzeitige Tore von zwei Handys werden nacheinander gezählt
  select * into m from public.matches where id = p_match for update;
  if m.id is null then
    raise exception 'Spiel nicht gefunden' using errcode = 'P0001';
  end if;
  if p_team not in (1, 2) then
    raise exception 'Unbekanntes Team' using errcode = 'P0001';
  end if;

  if m.host_id <> me then
    select * into mine from public.match_players where match_id = p_match and player_id = me;
    if mine.player_id is null or mine.device is null then
      raise exception 'Nur der Host zählt die Tore' using errcode = '42501';
    end if;
    -- v3.79: Zählt jemand für alle (Host mit device null), sind die Einzelknöpfe der anderen gesperrt
    if m.count_all then
      select p.nickname into counter from public.match_players hp join public.players p on p.id = hp.player_id
       where hp.match_id = p_match and hp.player_id = m.host_id and hp.device is null;
    end if;
    if counter is not null then
      raise exception '% zählt für alle', counter using errcode = 'P0001';
    end if;
    -- v3.84: Ein Team nur aus Gästen (ohne eigenes Handy) zählt der dafür bestimmte Spieler der Gegenseite mit
    if mine.team <> p_team then
      if own or public.guest_counter(p_match, p_team) is distinct from me then
        raise exception 'Du zählst nur Tore für dein Team' using errcode = '42501';
      end if;
      if m.detail = 'full' and (scorer is null or not exists (select 1 from public.match_players gm join public.players g on g.id = gm.player_id
           where gm.match_id = p_match and gm.player_id = scorer and gm.team = p_team and g.kind = 'guest')) then
        raise exception 'Für die Gegenseite zählst du nur Tore ihrer Gäste' using errcode = '42501';
      end if;
      guest_side := true;
    end if;
    if m.detail = 'full' and not guest_side then
      if own then
        -- Eigentor des Gegners: Schütze muss im anderen Team stehen
        if scorer is null or not exists (select 1 from public.match_players
             where match_id = p_match and player_id = scorer and team <> mine.team) then
          raise exception 'Beim Eigentor steht der Schütze im anderen Team' using errcode = 'P0001';
        end if;
      elsif mine.device = 'own' then
        -- v3.79: Zusätzlich Gäste des eigenen Teams (die haben kein Handy)
        if scorer is not null and scorer <> me and not exists (
             select 1 from public.match_players gm join public.players g on g.id = gm.player_id
              where gm.match_id = p_match and gm.player_id = scorer and gm.team = mine.team and g.kind = 'guest') then
          raise exception 'Mit dem eigenen Handy zählst du nur deine eigenen Tore und die Gäste deines Teams' using errcode = '42501';
        end if;
        scorer := coalesce(scorer, me);
      else
        if scorer is not null and not exists (select 1 from public.match_players
             where match_id = p_match and player_id = scorer and team = mine.team) then
          raise exception 'Der Schütze muss in deinem Team spielen' using errcode = '42501';
        end if;
      end if;
    end if;
  end if;

  if m.state <> 'running' then
    raise exception 'Das Spiel läuft nicht mehr' using errcode = 'P0001';
  end if;

  select * into cur from public.match_sets
   where match_id = p_match and winner_team is null order by set_no limit 1;
  if cur.set_no is null then
    raise exception 'Kein laufender Satz' using errcode = 'P0001';
  end if;

  -- Position: ohne Angabe die aktuelle des Schützen (eigenes Handy schickt keine)
  if m.detail = 'full' and m.mode = 'double' and pos is null and scorer is not null then
    select * into sc from public.match_players where match_id = p_match and player_id = scorer;
    pos := sc.position;
  end if;

  select coalesce(max(seq), 0) + 1 into nextq
    from public.goals where match_id = p_match and set_no = cur.set_no;
  insert into public.goals
    (match_id, set_no, seq, team, scorer_id, scorer_position, own_goal, t, by_player)
  values
    (p_match, cur.set_no, nextq, p_team,
     case when m.detail = 'full' and scorer is not null and exists (
            select 1 from public.match_players
             where match_id = p_match and player_id = scorer)
          then scorer end,
     case when m.detail = 'full' and m.mode = 'double' and pos in ('off', 'def') then pos end,
     case when m.detail = 'full' then own else false end, now(), me);

  update public.match_sets
     set score1 = score1 + case when p_team = 1 then 1 else 0 end,
         score2 = score2 + case when p_team = 2 then 1 else 0 end
   where match_id = p_match and set_no = cur.set_no
  returning score1, score2 into s1, s2;

  sw := public.set_end(m, cur.set_no, s1, s2);
  if sw is not null then
    update public.match_sets
       set winner_team = sw, finished_at = now()
     where match_id = p_match and set_no = cur.set_no;

    select count(*) into wins from public.match_sets
     where match_id = p_match and winner_team = sw;

    if sw = 0 or wins >= m.sets_to_win then
      update public.matches set state = 'finished', finished_at = now() where id = p_match;
      perform public.settle_match(p_match);
    else
      insert into public.match_sets (match_id, set_no, started_at)
      values (p_match, cur.set_no + 1, now());
    end if;
  end if;

  return public.match_state(p_match);
end;
$$;


-- Korrigieren: ohne Bestätigen gibt es keine „bestätigte Fassung“ mehr, die die Gegenseite erst freigeben müsste.
-- Wer mitgespielt hat (mit Konto), korrigiert bis 2 Stunden nach Spielende direkt; die anderen können danach anfechten.
CREATE OR REPLACE FUNCTION public.reopen_match(p_match uuid)
 RETURNS matches LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
declare
  me uuid := public.my_player_id();
  m  public.matches;
begin
  select * into m from public.matches where id = p_match;
  if m.id is null then
    raise exception 'Spiel nicht gefunden' using errcode = 'P0001';
  end if;
  if m.host_id <> me and not exists (select 1 from public.match_players mp join public.players p on p.id = mp.player_id
       where mp.match_id = p_match and mp.player_id = me and p.kind = 'account') then
    raise exception 'Korrigieren kann nur, wer mitgespielt hat' using errcode = '42501';
  end if;
  if m.state not in ('finished', 'confirmed', 'disputed') then
    raise exception 'In diesem Zustand nicht möglich' using errcode = 'P0001';
  end if;
  if m.finished_at is null or m.finished_at < now() - interval '2 hours' then
    raise exception 'Die Korrekturzeit von 2 Stunden ist abgelaufen' using errcode = 'P0001';
  end if;
  return public.match_reopen_do(p_match, me);
end;
$function$;

-- Was noch auf Bestätigung wartet, ist ab jetzt gewertet (Elo rechnet per Trigger nach)
do $$ declare r record; begin
  for r in select id from public.matches where state = 'finished' and edition_id is null loop
    perform public.settle_match(r.id);
  end loop;
end $$;

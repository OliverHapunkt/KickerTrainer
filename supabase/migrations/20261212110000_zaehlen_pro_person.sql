-- Zählen pro Person (v3.79), Entscheidung Oliver 12.12.:
-- * Standard: jeder zählt nur seine eigenen Tore am eigenen Handy, auch wer das Spiel angelegt hat.
-- * „Alle zählen“: wer sie wählt, wird Zähler (host_id) und hat device = null; dann sind die Einzelknöpfe der
--   anderen gesperrt, damit nichts doppelt zählt. „Nur ich“ stellt wieder auf eigenes Handy; wer das tippt,
--   während ein anderer für alle zählt, beendet damit dessen „Alle zählen“.
-- * matches.count_all merkt, dass jemand „Alle zählen“ gewählt hat; ohne das Flag gilt unverändert das alte Verhalten
--   (Zähler und eigene Handys nebeneinander).
-- * Mit dem eigenen Handy darf man zusätzlich die Tore der Gäste des eigenen Teams zählen.

alter table public.matches add column count_all boolean not null default false;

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
    if mine.team <> p_team then
      raise exception 'Du zählst nur Tore für dein Team' using errcode = '42501';
    end if;
    if m.detail = 'full' then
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

-- count_mode: p_all = true → ich zähle für alle; false → nur ich (und ein anderer Zähler für alle wird beendet)
create function public.count_mode(p_match uuid, p_all boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.my_player_id();
  m  public.matches;
  prev uuid;
begin
  select * into m from public.matches where id = p_match for update;
  if m.id is null then
    raise exception 'Spiel nicht gefunden' using errcode = 'P0001';
  end if;
  if m.state not in ('lobby', 'running') then
    raise exception 'Das Spiel läuft nicht mehr' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.match_players mp join public.players p on p.id = mp.player_id
                  where mp.match_id = p_match and mp.player_id = me and p.kind = 'account') then
    raise exception 'Zählen kann nur, wer mit Konto mitspielt' using errcode = '42501';
  end if;

  if coalesce(p_all, false) then
    prev := m.host_id;
    if prev is distinct from me then
      if m.lobby_id is not null then
        perform public.lobby_transfer(m.lobby_id, me);
      else
        update public.matches set host_id = me where id = p_match;
      end if;
      -- der bisherige Zähler zählt danach nur noch sich selbst
      update public.match_players set device = 'own'
       where match_id = p_match and player_id = prev and device is null
         and exists (select 1 from public.players p where p.id = prev and p.kind = 'account');
    end if;
    update public.match_players set device = null where match_id = p_match and player_id = me;
    update public.matches set count_all = true where id = p_match;
  else
    update public.matches set count_all = false where id = p_match;
    -- Nur ich: auch ein anderer Zähler für alle wird damit beendet
    update public.match_players set device = 'own'
     where match_id = p_match and device is null
       and player_id = case when m.host_id <> me then m.host_id else me end
       and exists (select 1 from public.players p where p.id = player_id and p.kind = 'account');
    update public.match_players set device = 'own' where match_id = p_match and player_id = me and device is null;
  end if;
end;
$$;
revoke execute on function public.count_mode(uuid, boolean) from public, anon;
grant execute on function public.count_mode(uuid, boolean) to authenticated;

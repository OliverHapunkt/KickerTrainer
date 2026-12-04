-- Lobby: Rotation, Teamvorschlag nach Elo, Host auf der Bank (v3.46)
--
-- Entscheidungen Oliver (04.12.): Mit „Rotation mit Bank“ und „Teamvorschlag nach Elo“ anfangen;
-- der Host kann auf der Bank sitzen – er stellt dann nur auf, startet und zählt.
--
-- Einstellungen je Lobby (nur der Host ändert sie, lobby_set_mode):
--   rot        'same'  gleiche Aufstellung wie im letzten Spiel (bisheriges Verhalten)
--              'bank'  Bank zuerst: wer wartet, spielt; dann wer heute am wenigsten gespielt hat (Standard)
--              'king'  Gewinner bleibt: Siegerteam bleibt stehen, Herausforderer von der Bank;
--                      nach 3 Siegen in Folge geht auch das Siegerteam auf die Bank (dann wie 'bank')
--   balance    Doppel: die vier ausgewählten Spieler so auf zwei Teams verteilen, dass die Elo-Summen
--              möglichst gleich sind (Doppel-Elo, ohne Wertung 1000; Gäste 1000)
--   host_plays false = Host sitzt auf der Bank und wird bei Vorschlägen nicht eingeplant
-- Alles bleibt ein Vorschlag: Der Host ändert die Aufstellung vor dem Start wie bisher.
--
-- Host spielt nicht mit: Seine Tore zählt er weiter. Bestätigen müssen dann beide Teams
-- (team_confirmed: kein Team enthält den Host) – genau richtig für einen neutralen Zähler.

alter table public.lobbies
  add column rot        text    not null default 'bank' check (rot in ('same', 'bank', 'king')),
  add column balance    boolean not null default true,
  add column host_plays boolean not null default true;

-- ---------------------------------------------------------------------------
-- Aufstellung für ein offenes Lobby-Spiel neu setzen (intern)
-- ---------------------------------------------------------------------------
create function public.lobby_lineup(p_match uuid)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  m    public.matches;
  l    public.lobbies;
  pv   public.matches;
  need int;
  pw   smallint;                       -- Siegerteam des letzten Spiels (null = keins/unentschieden)
  win  uuid[];                         -- Sieger des letzten Spiels, die noch da sind
  ids  uuid[] := '{}';
  tms  smallint[] := '{}';
  r    record;
  streak int := 0;
  g    record;
  ws   uuid[];
  best int; d int; s int;
  a uuid; b uuid; c uuid; e uuid;
  split int := 0;
  n1 int; n2 int; t smallint; i int;
begin
  select * into m from public.matches where id = p_match;
  if m.id is null or m.lobby_id is null or m.state <> 'lobby' then return 0; end if;
  select * into l from public.lobbies where id = m.lobby_id;
  need := case when m.mode = 'single' then 1 else 2 end;

  select * into pv from public.matches
   where lobby_id = l.id and id <> p_match and state in ('finished', 'confirmed', 'disputed')
   order by coalesce(finished_at, created_at) desc limit 1;

  -- Kandidaten: anwesend, nicht gesperrt, nicht gelöscht; Host nur, wenn er mitspielt
  create temp table if not exists _ll (pid uuid, joined timestamptz, games int, last_at timestamptz,
    pteam smallint, ppos text, pdev text, elo double precision, ord int) on commit drop;
  truncate _ll;
  insert into _ll
  select lm.player_id, lm.joined_at,
         (select count(*) from public.match_players x join public.matches gg on gg.id = x.match_id
           where gg.lobby_id = l.id and gg.state in ('finished', 'confirmed', 'disputed') and x.player_id = lm.player_id),
         (select max(coalesce(gg.finished_at, gg.created_at)) from public.match_players x join public.matches gg on gg.id = x.match_id
           where gg.lobby_id = l.id and gg.state in ('finished', 'confirmed', 'disputed') and x.player_id = lm.player_id),
         pmp.team, pmp.position, pmp.device,
         coalesce((select rt.rating from public.ratings rt where rt.player_id = lm.player_id and rt.kind = m.mode), 1000),
         null
    from public.lobby_members lm
    join public.players p on p.id = lm.player_id
    left join public.match_players pmp on pmp.match_id = pv.id and pmp.player_id = lm.player_id
   where lm.lobby_id = l.id and lm.left_at is null and not lm.banned and p.deleted_at is null
     and (l.host_plays or lm.player_id <> l.host_id);

  -- Siegerteam des letzten Spiels
  if pv.id is not null then
    select case when count(*) filter (where winner_team = 1) > count(*) filter (where winner_team = 2) then 1
                when count(*) filter (where winner_team = 2) > count(*) filter (where winner_team = 1) then 2 end
      into pw from public.match_sets where match_id = pv.id;
  end if;

  if l.rot = 'same' then
    -- Wie bisher: wer im letzten Spiel war und noch da ist, auf seinem Platz
    for r in select * from _ll where pteam is not null order by pteam, ppos nulls last loop
      ids := ids || r.pid; tms := tms || r.pteam;
    end loop;
  else
    if l.rot = 'king' and pw is not null then
      select array_agg(pid order by pid) into win from _ll where pteam = pw;
      -- Siegesserie dieser Sieger in Folge (jüngstes Spiel zuerst)
      for g in select gg.id from public.matches gg
                where gg.lobby_id = l.id and gg.state in ('finished', 'confirmed', 'disputed') and gg.id <> p_match
                order by coalesce(gg.finished_at, gg.created_at) desc loop
        select array_agg(x.player_id order by x.player_id) into ws
          from public.match_players x
         where x.match_id = g.id and x.team = (select case when count(*) filter (where winner_team = 1) > count(*) filter (where winner_team = 2) then 1
                                                          when count(*) filter (where winner_team = 2) > count(*) filter (where winner_team = 1) then 2 end
                                                 from public.match_sets where match_id = g.id);
        exit when ws is null or ws <> win;
        streak := streak + 1;
      end loop;
      if win is not null and cardinality(win) = need and streak < 3 then
        foreach a in array win loop ids := ids || a; tms := tms || pw; end loop;
      end if;
    end if;
    -- Rest auffüllen: erst wer im letzten Spiel nicht dabei war, dann wer heute am wenigsten gespielt hat,
    -- dann wer am längsten wartet, dann wer zuerst da war
    for r in select * from _ll where not (pid = any(ids))
              order by (pteam is not null), games, last_at nulls first, joined loop
      exit when cardinality(ids) >= 2 * need;
      ids := ids || r.pid; tms := tms || 0::smallint;
    end loop;

    -- Teams verteilen
    if cardinality(ids) = 4 and need = 2 and l.balance and 0 = all(tms) then
      -- vier neu zu verteilende Spieler: drei mögliche Paarungen, kleinste Elo-Differenz
      a := ids[1]; b := ids[2]; c := ids[3]; e := ids[4];
      best := null;
      for s in 1..3 loop
        d := abs(round(
               (select sum(elo) from _ll where pid in (a, case s when 1 then b when 2 then c else e end))
             - (select sum(elo) from _ll where pid in (case s when 1 then c else b end, case s when 3 then c else e end))));
        if best is null or d < best then best := d; split := s; end if;
      end loop;
      tms := array[1, case when split = 1 then 1 else 2 end, case when split = 2 then 1 else 2 end, case when split = 3 then 1 else 2 end]::smallint[];
    else
      -- Ohne Ausgleich (oder Sieger stehen fest): eigener Platz von eben, wenn frei; sonst wo Platz ist
      for i in 1..coalesce(cardinality(ids), 0) loop
        continue when tms[i] <> 0;
        select count(*) filter (where tt = 1), count(*) filter (where tt = 2) into n1, n2 from unnest(tms) tt;
        select pteam into t from _ll where pid = ids[i];
        if pw is not null and l.rot = 'king' and tms[1] = pw then t := case when pw = 1 then 2 else 1 end; end if;
        if t is null or (t = 1 and n1 >= need) or (t = 2 and n2 >= need) then
          t := case when n1 <= n2 then 1 else 2 end;
        end if;
        tms[i] := t;
      end loop;
    end if;
  end if;

  -- Schreiben: Position im genauen Doppel – wer eben vorne stand, bleibt vorne, sonst der Reihe nach
  delete from public.match_players where match_id = p_match;
  for r in
    select x.pid, x.tm, ll.ppos, ll.pdev,
           row_number() over (partition by x.tm order by (ll.ppos = 'off' and ll.pteam is not null) desc nulls last,
                                                        (ll.ppos = 'def') nulls first, x.k) as rk
      from unnest(ids, tms) with ordinality as x(pid, tm, k)
      join _ll ll on ll.pid = x.pid
  loop
    insert into public.match_players (match_id, player_id, team, position, is_host, device)
    values (p_match, r.pid, r.tm,
            case when m.mode = 'double' and m.detail = 'full' then case when r.rk = 1 then 'off' else 'def' end end,
            r.pid = m.host_id, r.pdev);
  end loop;
  return coalesce(cardinality(ids), 0);
end;
$$;
revoke execute on function public.lobby_lineup(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Einstellungen der Lobby (nur Host)
-- ---------------------------------------------------------------------------
create function public.lobby_set_mode(p_lobby uuid, p_rot text, p_balance boolean, p_host_plays boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  l public.lobbies;
  cur uuid;
begin
  select * into l from public.lobbies where id = p_lobby for update;
  if l.id is null or not public.is_lobby_member(p_lobby) then
    raise exception 'Lobby nicht gefunden' using errcode = 'P0001';
  end if;
  if l.host_id <> public.my_player_id() then
    raise exception 'Das entscheidet der Host' using errcode = '42501';
  end if;
  if p_rot is not null and p_rot not in ('same', 'bank', 'king') then
    raise exception 'Unbekannter Ablauf' using errcode = 'P0001';
  end if;
  update public.lobbies
     set rot = coalesce(p_rot, rot), balance = coalesce(p_balance, balance), host_plays = coalesce(p_host_plays, host_plays)
   where id = p_lobby returning * into l;
  -- Host setzt aus: aus der offenen Aufstellung nehmen
  if not l.host_plays then
    select id into cur from public.matches where lobby_id = p_lobby and state = 'lobby' order by created_at desc limit 1;
    if cur is not null then delete from public.match_players where match_id = cur and player_id = l.host_id; end if;
  end if;
  return jsonb_build_object('rot', l.rot, 'balance', l.balance, 'host_plays', l.host_plays);
end;
$$;
revoke execute on function public.lobby_set_mode(uuid, text, boolean, boolean) from public, anon;
grant execute on function public.lobby_set_mode(uuid, text, boolean, boolean) to authenticated;

-- Vorschlag für das offene Spiel neu berechnen (Knopf „Aufstellung vorschlagen“)
create function public.lobby_suggest(p_match uuid)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare m public.matches; lh uuid;
begin
  select * into m from public.matches where id = p_match;
  if m.id is null or m.lobby_id is null then
    raise exception 'Spiel nicht gefunden' using errcode = 'P0001';
  end if;
  select host_id into lh from public.lobbies where id = m.lobby_id;
  if lh <> public.my_player_id() then
    raise exception 'Das entscheidet der Host' using errcode = '42501';
  end if;
  if m.state <> 'lobby' then
    raise exception 'Das Spiel läuft schon' using errcode = 'P0001';
  end if;
  return public.lobby_lineup(p_match);
end;
$$;
revoke execute on function public.lobby_suggest(uuid) from public, anon;
grant execute on function public.lobby_suggest(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Nächstes Spiel: Aufstellung nach den Einstellungen der Lobby
-- ---------------------------------------------------------------------------
create or replace function public.next_match(p_prev uuid)
returns public.matches
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.my_player_id();
  p  public.matches;
  m  public.matches;
  l  uuid;
  lh uuid;
begin
  select * into p from public.matches where id = p_prev;
  if p.id is null then
    raise exception 'Spiel nicht gefunden' using errcode = 'P0001';
  end if;
  if p.lobby_id is not null then
    select host_id into lh from public.lobbies where id = p.lobby_id;
    if lh <> me then
      raise exception 'Nur der Host startet das nächste Spiel' using errcode = '42501';
    end if;
    if not public.lobby_live(p.lobby_id) then
      raise exception 'Die Lobby ist geschlossen' using errcode = 'P0001';
    end if;
  elsif p.host_id <> me then
    raise exception 'Nur der Host startet das nächste Spiel' using errcode = '42501';
  end if;
  if p.state not in ('finished', 'confirmed', 'disputed') then
    raise exception 'Das Spiel ist noch nicht beendet' using errcode = 'P0001';
  end if;

  select * into m from public.matches where prev_match_id = p_prev and state <> 'cancelled';
  if m.id is not null then return m; end if;
  if p.lobby_id is not null then
    select * into m from public.matches where lobby_id = p.lobby_id and state in ('lobby', 'running')
     order by created_at desc limit 1;
    if m.id is not null then return m; end if;
  end if;

  -- Spiel ohne Lobby: jetzt eine anlegen, alle Spieler sind Mitglieder. Ablauf wie bisher (gleiche Aufstellung).
  l := p.lobby_id;
  if l is null then
    insert into public.lobbies (host_id, code, group_id, rot) values (me, public.lobby_code(), p.group_id, 'same')
    returning id into l;
    insert into public.lobby_members (lobby_id, player_id)
    select l, mp.player_id from public.match_players mp join public.players pl on pl.id = mp.player_id
     where mp.match_id = p_prev and pl.deleted_at is null
    on conflict do nothing;
    insert into public.lobby_members (lobby_id, player_id) values (l, me) on conflict do nothing;
    update public.matches set lobby_id = l where id = p_prev;
  end if;

  begin
    insert into public.matches
      (host_id, mode, detail, goals_per_set, sets_to_win, group_id, state, join_code, category,
       win_by, win_by_scope, goal_cap, draw_at, tbl, tbl_name, prev_match_id, lobby_id)
    values
      (me, p.mode, p.detail, p.goals_per_set, p.sets_to_win, p.group_id, 'lobby', null, p.category,
       p.win_by, p.win_by_scope, p.goal_cap, p.draw_at, p.tbl, p.tbl_name, p_prev, l)
    returning * into m;
  exception when unique_violation then
    select * into m from public.matches where prev_match_id = p_prev and state <> 'cancelled';
    return m;
  end;

  perform public.lobby_lineup(m.id);
  update public.lobbies set last_at = now() where id = l;
  return m;
end;
$$;

-- ---------------------------------------------------------------------------
-- lobby_view: zusätzlich die Einstellungen
-- ---------------------------------------------------------------------------
create or replace function public.lobby_view(p_lobby uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  l public.lobbies;
begin
  if not public.is_lobby_member(p_lobby) then
    raise exception 'Lobby nicht gefunden' using errcode = 'P0001';
  end if;
  perform public.lobby_settle(p_lobby);
  select * into l from public.lobbies where id = p_lobby;
  return jsonb_build_object(
    'id', l.id, 'host', l.host_id,
    'open', public.lobby_live(l.id),
    'code', case when public.lobby_live(l.id) then l.code end,
    'current', public.lobby_current(l.id),
    'created_at', l.created_at,
    'rot', l.rot, 'balance', l.balance, 'host_plays', l.host_plays,
    'claim', case when l.claim_by is not null then jsonb_build_object(
        'by', l.claim_by,
        'nickname', (select nickname from public.players where id = l.claim_by),
        'left', greatest(0, 60 - extract(epoch from now() - l.claim_at))::int) end,
    'members', coalesce((select jsonb_agg(jsonb_build_object(
        'player_id', p.id, 'nickname', p.nickname, 'kind', p.kind,
        'present', lm.left_at is null and p.deleted_at is null) order by lm.joined_at)
      from public.lobby_members lm join public.players p on p.id = lm.player_id
      where lm.lobby_id = l.id and not lm.banned), '[]'::jsonb),
    'games', coalesce((select jsonb_agg(jsonb_build_object(
        'id', m.id, 'state', m.state, 'mode', m.mode, 'at', coalesce(m.finished_at, m.created_at),
        'sets', (select coalesce(jsonb_agg(jsonb_build_object('s1', s.score1, 's2', s.score2, 'w', s.winner_team) order by s.set_no), '[]'::jsonb)
                   from public.match_sets s where s.match_id = m.id),
        'players', (select coalesce(jsonb_agg(jsonb_build_object('id', mp.player_id, 'team', mp.team)), '[]'::jsonb)
                      from public.match_players mp where mp.match_id = m.id)) order by m.created_at)
      from public.matches m where m.lobby_id = l.id and m.state in ('finished', 'confirmed', 'disputed')), '[]'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Host spielt nicht mit: Abbrechen/Löschen beantragen darf er trotzdem; zustimmen darf dann
-- jedes Konto aus dem Spiel (es gibt keine „Gegenseite“ zu ihm)
-- ---------------------------------------------------------------------------
create or replace function public.end_approvers(p_match uuid, p_by uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  with req as (select team from public.match_players where match_id = p_match and player_id = p_by),
  other as (
    select mp.player_id from public.match_players mp
      join public.players p on p.id = mp.player_id
     where mp.match_id = p_match and mp.player_id <> p_by
       and (not exists (select 1 from req) or mp.team <> (select team from req))
       and p.kind = 'account' and p.deleted_at is null)
  select player_id from other
  union all
  select m.host_id from public.matches m
   where m.id = p_match and m.host_id <> p_by and not exists (select 1 from other)
$$;

create or replace function public.request_end(p_match uuid, p_kind text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.my_player_id();
  m  public.matches;
begin
  select * into m from public.matches where id = p_match for update;
  if m.id is null then
    raise exception 'Spiel nicht gefunden' using errcode = 'P0001';
  end if;
  if m.host_id <> me and not exists (select 1 from public.match_players where match_id = p_match and player_id = me) then
    raise exception 'Du spielst in diesem Spiel nicht mit' using errcode = '42501';
  end if;
  if p_kind not in ('cancel', 'delete') then
    raise exception 'Unbekannte Anfrage' using errcode = 'P0001';
  end if;
  if not public.end_fits(m.state, p_kind) then
    raise exception '%', case p_kind
      when 'cancel' then 'Abbrechen geht nur, solange das Spiel läuft. Ein beendetes Spiel kannst du löschen'
      else 'Löschen geht erst, wenn das Spiel beendet ist. Ein laufendes Spiel brichst du ab' end
      using errcode = 'P0001';
  end if;

  if p_kind = 'delete' and m.host_id <> me then
    raise exception 'Löschen kann nur der Host. Stimmt das Ergebnis nicht, widersprich ihm' using errcode = '42501';
  end if;

  if m.state = 'lobby' then
    if m.host_id <> me then
      raise exception 'Die Lobby schließt der Host. Du kannst aussteigen' using errcode = '42501';
    end if;
    perform public.end_execute(p_match, 'cancel');
    return 'done';
  end if;

  if m.end_req = p_kind and m.end_req_by is not null
     and me in (select public.end_approvers(p_match, m.end_req_by)) then
    perform public.end_execute(p_match, p_kind);
    return 'done';
  end if;

  if not exists (select 1 from public.end_approvers(p_match, me)) then
    perform public.end_execute(p_match, p_kind);
    return 'done';
  end if;

  update public.matches set end_req = p_kind, end_req_by = me, end_req_at = now() where id = p_match;
  return 'requested';
end;
$$;

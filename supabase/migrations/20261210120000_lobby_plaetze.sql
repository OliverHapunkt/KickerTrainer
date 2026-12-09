-- Lobby neu (v3.60): freie Plätze selbst belegen, Sturm/Abwehr im eigenen Team tauschen,
-- Host kann die Plätze sperren; Spielerprofil mit Form und Ranglistenplatz.
--
-- Entscheidungen Oliver (09.12.2026):
-- - Standard: jeder setzt sich auf einen freien Platz, ohne Bestätigung. Der Host kann sperren
--   („Der Host verteilt die Plätze“) und jederzeit umsetzen.
-- - Wer im Team ist, tauscht Sturm und Abwehr selbst.
-- - Profil als kleine Karte: Elo, letzte Spiele, Ranglistenplatz.

alter table public.lobbies add column seats_locked boolean not null default false;

-- Freien Platz belegen (auch: ins andere Team wechseln)
create function public.lobby_take_seat(p_match uuid, p_team smallint, p_pos text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me   uuid := public.my_player_id();
  m    public.matches;
  l    public.lobbies;
  need int;
  n    int;
  pos  text;
  mine boolean;
begin
  select * into m from public.matches where id = p_match;
  if m.id is null or m.lobby_id is null or m.state <> 'lobby' then
    raise exception 'Das Spiel läuft schon' using errcode = 'P0001';
  end if;
  select * into l from public.lobbies where id = m.lobby_id for update;
  if not exists (select 1 from public.lobby_members where lobby_id = l.id and player_id = me and left_at is null and not banned) then
    raise exception 'Du bist nicht in der Lobby' using errcode = 'P0001';
  end if;
  if l.seats_locked and l.host_id <> me then
    raise exception 'Der Host verteilt die Plätze' using errcode = '42501';
  end if;
  if l.q_entry is not null then
    raise exception 'Gerade ist eine Herausforderung gesetzt – fordere heraus, dann bist du dran' using errcode = 'P0001';
  end if;
  if p_team is null or p_team not in (1, 2) then
    raise exception 'Unbekanntes Team' using errcode = 'P0001';
  end if;
  need := case when m.mode = 'single' then 1 else 2 end;
  select count(*) into n from public.match_players where match_id = p_match and team = p_team and player_id <> me;
  if n >= need then
    raise exception 'Der Platz ist schon belegt' using errcode = 'P0001';
  end if;
  if m.mode = 'double' and m.detail = 'full' then
    pos := coalesce(p_pos, case when exists (select 1 from public.match_players where match_id = p_match and team = p_team
                                              and player_id <> me and position = 'off') then 'def' else 'off' end);
    if pos not in ('off', 'def') then raise exception 'Unbekannte Position' using errcode = 'P0001'; end if;
    if exists (select 1 from public.match_players where match_id = p_match and team = p_team and player_id <> me and position = pos) then
      raise exception 'Der Platz ist schon belegt' using errcode = 'P0001';
    end if;
  end if;
  mine := exists (select 1 from public.match_players where match_id = p_match and player_id = me);
  if mine then
    update public.match_players set team = p_team, position = pos where match_id = p_match and player_id = me;
  else
    insert into public.match_players (match_id, player_id, team, position, is_host)
    values (p_match, me, p_team, pos, me = m.host_id);
  end if;
  if me = l.host_id and not l.host_plays then
    update public.lobbies set host_plays = true where id = l.id;
  end if;
  -- Wer sich hinsetzt, steht nicht mehr in der Schlange
  update public.lobby_queue set p1 = null where lobby_id = l.id and p1 = me;
  update public.lobby_queue set p2 = null where lobby_id = l.id and p2 = me;
  update public.lobby_queue set p1 = p2, p2 = null where lobby_id = l.id and p1 is null and p2 is not null;
  delete from public.lobby_queue where lobby_id = l.id and p1 is null;
  update public.lobbies set last_at = now() where id = l.id;
end;
$$;
revoke execute on function public.lobby_take_seat(uuid, smallint, text) from public, anon;
grant execute on function public.lobby_take_seat(uuid, smallint, text) to authenticated;

-- Sturm und Abwehr im Team tauschen: jeder im Team oder der Host; auch bei gesperrten Plätzen
create function public.lobby_swap_pos(p_match uuid, p_player uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me  uuid := public.my_player_id();
  who uuid := coalesce(p_player, me);
  m   public.matches;
  t   smallint;
begin
  select * into m from public.matches where id = p_match;
  if m.id is null or m.state <> 'lobby' then
    raise exception 'Das Spiel läuft schon' using errcode = 'P0001';
  end if;
  if not (m.mode = 'double' and m.detail = 'full') then
    raise exception 'In diesem Spiel gibt es kein Sturm und Abwehr' using errcode = 'P0001';
  end if;
  select team into t from public.match_players where match_id = p_match and player_id = who;
  if t is null then raise exception 'Nicht im Spiel' using errcode = 'P0001'; end if;
  if m.host_id <> me and not exists (select 1 from public.match_players where match_id = p_match and player_id = me and team = t) then
    raise exception 'Tauschen kann nur das Team selbst oder der Host' using errcode = '42501';
  end if;
  update public.match_players set position = case when position = 'off' then 'def' else 'off' end
   where match_id = p_match and team = t;
end;
$$;
revoke execute on function public.lobby_swap_pos(uuid, uuid) from public, anon;
grant execute on function public.lobby_swap_pos(uuid, uuid) to authenticated;

-- Plätze sperren (nur der Host verteilt) oder freigeben
create function public.lobby_set_lock(p_lobby uuid, p_locked boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.lobbies where id = p_lobby and host_id = public.my_player_id()) then
    raise exception 'Das entscheidet der Host' using errcode = '42501';
  end if;
  update public.lobbies set seats_locked = coalesce(p_locked, false) where id = p_lobby;
end;
$$;
revoke execute on function public.lobby_set_lock(uuid, boolean) from public, anon;
grant execute on function public.lobby_set_lock(uuid, boolean) to authenticated;

-- lobby_view: zusätzlich „locked“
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
    'rot', l.rot, 'balance', l.balance, 'host_plays', l.host_plays, 'locked', l.seats_locked,
    'group', l.group_id, 'group_name', (select g.name from public.groups g where g.id = l.group_id),
    'table', l.table_id, 'table_name', (select t.name from public.kicker_tables t where t.id = l.table_id),
    'claim', case when l.claim_by is not null then jsonb_build_object(
        'by', l.claim_by,
        'nickname', (select nickname from public.players where id = l.claim_by),
        'left', greatest(0, 60 - extract(epoch from now() - l.claim_at))::int) end,
    'members', coalesce((select jsonb_agg(jsonb_build_object(
        'player_id', p.id, 'nickname', p.nickname, 'kind', p.kind,
        'present', lm.left_at is null and p.deleted_at is null) order by lm.joined_at)
      from public.lobby_members lm join public.players p on p.id = lm.player_id
      where lm.lobby_id = l.id and not lm.banned), '[]'::jsonb),
    'queue', coalesce((select jsonb_agg(jsonb_build_object(
        'id', q.id, 'need', q.need, 'skips', q.skips, 'out', q.skip_match is not null,
        'players', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'nickname', p.nickname, 'kind', p.kind) order by x.k), '[]'::jsonb)
                      from unnest(array[q.p1, q.p2]) with ordinality as x(pid, k) join public.players p on p.id = x.pid)) order by q.ord)
      from public.lobby_queue q where q.lobby_id = l.id), '[]'::jsonb),
    'q_entry', l.q_entry,
    'q_left', case when l.q_entry is not null then greatest(0, 180 - extract(epoch from now() - l.q_since))::int end,
    'q_yield', l.q_yield is not null and l.q_yield = (select id from public.matches where lobby_id = l.id and state = 'lobby' order by created_at desc limit 1),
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

-- Spielerprofil: zusätzlich Form (letzte 5 gewertete Spiele als S/N/U, ohne Gegner und Datum)
-- und Ranglistenplatz (nur wer der Rangliste zugestimmt hat und mindestens 10 Spiele hat)
create or replace function public.player_profile(p_player uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := public.my_player_id();
  pl public.players%rowtype;
  j jsonb;
begin
  if me is null then raise exception 'Kein Spielerprofil' using errcode = '28000'; end if;
  select * into pl from public.players where id = p_player;
  if not found or pl.kind <> 'account' or pl.deleted_at is not null then
    raise exception 'Kein Profil' using errcode = 'P0002';
  end if;
  if pl.id <> me and not (
       pl.profile_vis = 'mates'
       and (public.shares_match_with(pl.id) or public.shares_group_with(pl.id) or public.shares_lobby_with(pl.id))
     ) then
    raise exception 'Profil nicht sichtbar' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'id', pl.id,
    'nick', pl.nickname,
    'me', pl.id = me,
    'vis', pl.profile_vis,
    'ratings', coalesce((
      select jsonb_object_agg(r.kind, jsonb_build_object(
               'rating', round(r.rating)::int, 'games', r.games, 'wins', r.wins, 'draws', r.draws))
        from public.ratings r where r.player_id = pl.id), '{}'::jsonb),
    'rank', coalesce((
      select jsonb_object_agg(x.kind, jsonb_build_object('pos', x.pos, 'of', x.n))
        from (select r.kind, r.player_id,
                     rank() over (partition by r.kind order by r.rating desc) as pos,
                     count(*) over (partition by r.kind) as n
                from public.ratings r join public.players p on p.id = r.player_id
               where r.games >= 10 and p.kind = 'account' and p.ranking_opt_in and p.deleted_at is null) x
       where x.player_id = pl.id), '{}'::jsonb),
    'form', coalesce((
      select jsonb_agg(f.res order by f.at desc)
        from (select coalesce(m.finished_at, m.created_at) as at,
                     case when w.w1 = w.w2 then 'U'
                          when (w.w1 > w.w2) = (mp.team = 1) then 'S' else 'N' end as res
                from public.match_players mp
                join public.matches m on m.id = mp.match_id
                cross join lateral (select count(*) filter (where winner_team = 1) as w1,
                                           count(*) filter (where winner_team = 2) as w2
                                      from public.match_sets where match_id = m.id) w
               where mp.player_id = pl.id and m.state = 'confirmed' and m.category = 'ranked'
               order by coalesce(m.finished_at, m.created_at) desc limit 5) f), '[]'::jsonb),
    'since', (select min(m.finished_at)
                from public.match_players mp join public.matches m on m.id = mp.match_id
               where mp.player_id = pl.id and m.state = 'confirmed'),
    'history', coalesce((
      select jsonb_agg(jsonb_build_array(h.kind, round(h.after)::int, h.at) order by h.at)
        from (select kind, after, at from public.rating_history
               where player_id = pl.id order by at desc limit 40) h), '[]'::jsonb),
    'goals', jsonb_build_object(
      'off', (select count(*) from public.goals g join public.matches m on m.id = g.match_id
               where g.scorer_id = pl.id and m.state = 'confirmed' and g.scorer_position = 'off' and not g.own_goal),
      'def', (select count(*) from public.goals g join public.matches m on m.id = g.match_id
               where g.scorer_id = pl.id and m.state = 'confirmed' and g.scorer_position = 'def' and not g.own_goal),
      'own', (select count(*) from public.goals g join public.matches m on m.id = g.match_id
               where g.scorer_id = pl.id and m.state = 'confirmed' and g.own_goal),
      'games', (select count(distinct mp.match_id)
                  from public.match_players mp join public.matches m on m.id = mp.match_id
                 where mp.player_id = pl.id and m.state = 'confirmed' and m.detail = 'full'))
  ) into j;
  return j;
end $$;

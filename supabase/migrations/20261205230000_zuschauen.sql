-- v3.52: Zuschauen am Tisch – nur lesen. Wer den Tisch sehen darf (Gruppenmitglied, bei Tisch ohne Gruppe der Ersteller),
-- sieht das laufende Spiel der Tisch-Lobby live: Teams, Stand, Uhr, Torverlauf (mit Schützen bei „Erweitert“).
-- Läuft gerade nichts, das zuletzt beendete Spiel dieser Lobby. Die App fragt alle paar Sekunden nach.
create function public.table_watch(p_table uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := public.my_player_id();
  t  public.kicker_tables;
  l  public.lobbies;
  m  public.matches;
  live boolean := false;
begin
  select * into t from public.kicker_tables where id = p_table;
  if t.id is null or me is null
     or not (case when t.group_id is not null then public.is_group_member(t.group_id) else t.created_by = me end) then
    raise exception 'Tisch nicht gefunden' using errcode = 'P0001';
  end if;
  select * into l from public.lobbies where table_id = t.id and state = 'open';
  if l.id is null or not public.lobby_live(l.id) then
    return jsonb_build_object('table', t.name, 'state', 'free');
  end if;
  select * into m from public.matches where lobby_id = l.id and state = 'running' order by created_at desc limit 1;
  live := m.id is not null;
  if not live then
    select * into m from public.matches where lobby_id = l.id and state in ('finished', 'confirmed', 'disputed')
     order by coalesce(finished_at, created_at) desc limit 1;
  end if;
  if m.id is null then
    return jsonb_build_object('table', t.name, 'state', 'lobby',
      'players', (select coalesce(jsonb_agg(p.nickname order by lm.joined_at), '[]'::jsonb)
                    from public.lobby_members lm join public.players p on p.id = lm.player_id
                   where lm.lobby_id = l.id and lm.left_at is null and not lm.banned and p.deleted_at is null));
  end if;
  return jsonb_build_object('table', t.name, 'state', case when live then 'playing' else 'done' end,
    'match', m.id, 'mode', m.mode, 'detail', m.detail, 'cat', m.category,
    'gps', m.goals_per_set, 'stw', m.sets_to_win, 'win_by', m.win_by, 'scope', m.win_by_scope, 'cap', m.goal_cap, 'draw_at', m.draw_at,
    'started_at', m.started_at, 'finished_at', m.finished_at, 'played_ms', m.played_ms, 'run_since', m.run_since,
    'st', public.match_state(m.id),
    'sets', (select coalesce(jsonb_agg(jsonb_build_array(s.score1, s.score2, s.winner_team) order by s.set_no), '[]'::jsonb)
               from public.match_sets s where s.match_id = m.id),
    'team1', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'nick', p.nickname, 'pos', mp.position) order by mp.position nulls last, p.nickname), '[]'::jsonb)
                from public.match_players mp join public.players p on p.id = mp.player_id where mp.match_id = m.id and mp.team = 1),
    'team2', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'nick', p.nickname, 'pos', mp.position) order by mp.position nulls last, p.nickname), '[]'::jsonb)
                from public.match_players mp join public.players p on p.id = mp.player_id where mp.match_id = m.id and mp.team = 2),
    'goals', case when m.result_only then '[]'::jsonb else
       (select coalesce(jsonb_agg(jsonb_build_object('set', g.set_no, 'team', g.team, 't', g.t, 'own', g.own_goal,
           'nick', case when m.detail = 'full' then (select nickname from public.players where id = g.scorer_id) end,
           'pos', case when m.detail = 'full' then g.scorer_position end) order by g.set_no, g.seq), '[]'::jsonb)
          from public.goals g where g.match_id = m.id) end);
end;
$$;
revoke execute on function public.table_watch(uuid) from public, anon;
grant execute on function public.table_watch(uuid) to authenticated;

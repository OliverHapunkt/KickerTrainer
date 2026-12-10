-- ===========================================================================
-- Tischseite (v3.61.1): Tore getrennt nach Sturm, Abwehr (Doppel) und Einzel
-- Einzel-Tore haben keine Position; bisher fehlten sie unter dem Namen, nur die
-- Gesamtzahl rechts enthielt sie. Jetzt je Schütze: off, def (Doppel), single,
-- nopos (Doppel ohne Position). In 'goals' zusätzlich 'single'.
-- ===========================================================================

create or replace function public.table_stats(p_table uuid, p_days integer default null, p_mode text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me    uuid := public.my_player_id();
  t     public.kicker_tables;
  since timestamptz;
begin
  select * into t from public.kicker_tables where id = p_table;
  if t.id is null or me is null or not public.table_seen(t.id) then
    raise exception 'Tisch nicht gefunden' using errcode = 'P0001';
  end if;
  if p_mode is not null and p_mode not in ('single', 'double') then
    raise exception 'Unbekannter Modus' using errcode = '22023';
  end if;
  if p_days is not null then since := now() - make_interval(days => greatest(1, least(p_days, 3650))); end if;

  return (
    with g as (
      select m.id, m.mode, m.category, m.state, m.detail, m.played_ms,
             coalesce(m.finished_at, m.created_at) as at,
             (select count(*) filter (where s.winner_team = 1) from public.match_sets s where s.match_id = m.id)::int as w1,
             (select count(*) filter (where s.winner_team = 2) from public.match_sets s where s.match_id = m.id)::int as w2
        from public.matches m join public.lobbies l on l.id = m.lobby_id
       where l.table_id = t.id and m.state in ('finished', 'confirmed')
         and (p_mode is null or m.mode = p_mode)
         and (since is null or coalesce(m.finished_at, m.created_at) >= since)
    ), acc as (
      select p.id, p.nickname, p.ranking_opt_in from public.players p where p.kind = 'account' and p.deleted_at is null
    ), gp as (
      select g.*, mp.player_id, mp.team,
             case when g.w1 = g.w2 then null when (g.w1 > g.w2) = (mp.team = 1) then true else false end as won
        from g join public.match_players mp on mp.match_id = g.id
    ), rk as (
      select a.id, a.nickname as nick, count(*)::int as games,
             count(*) filter (where gp.won)::int as wins,
             count(*) filter (where gp.won = false)::int as losses
        from gp join acc a on a.id = gp.player_id
       group by a.id, a.nickname
    ), el as (
      -- rating_history gibt es nur für bestätigte, gewertete Spiele
      select a.id, a.nickname as nick, round(sum(h.after - h.before))::int as d, count(*)::int as n
        from public.rating_history h join g on g.id = h.match_id join acc a on a.id = h.player_id
       where a.ranking_opt_in
       group by a.id, a.nickname
    ), duo as (
      select least(a1.nickname, a2.nickname) as n1, greatest(a1.nickname, a2.nickname) as n2,
             count(*)::int as games, count(*) filter (where x.won)::int as wins
        from gp x join gp y on y.id = x.id and y.team = x.team and y.player_id > x.player_id
        join acc a1 on a1.id = x.player_id join acc a2 on a2.id = y.player_id
       where x.mode = 'double'
       group by 1, 2
    ), st as (
      -- Siegesserien am Tisch (Inseln aufeinanderfolgender Siege je Spieler)
      select z.player_id, count(*)::int as n
        from (select gp.player_id, gp.won,
                     row_number() over (partition by gp.player_id order by gp.at, gp.id)
                   - row_number() over (partition by gp.player_id, coalesce(gp.won, false) order by gp.at, gp.id) as grp
                from gp) z
       where z.won
       group by z.player_id, z.grp
    ), gl as (
      select go.*, g.mode from public.goals go join g on g.id = go.match_id
    ), nm as (
      -- Namen je Spiel und Team, Gäste markiert
      select mp.match_id, mp.team,
             jsonb_agg(jsonb_build_object('n', p.nickname, 'g', p.kind = 'guest') order by p.nickname) as names
        from public.match_players mp join public.players p on p.id = mp.player_id
       where mp.match_id in (select id from g)
       group by mp.match_id, mp.team
    ), zs as (
      -- Krabbeln: Sätze zu null
      select s.match_id, s.set_no, s.score1, s.score2, g.at,
             case when s.score1 = 0 then 1 else 2 end as loser
        from public.match_sets s join g on g.id = s.match_id
       where s.winner_team is not null and (s.score1 = 0 or s.score2 = 0) and s.score1 + s.score2 > 0
    )
    select jsonb_build_object(
      'table', public.table_json(t),
      'days', p_days, 'mode', p_mode,
      'games', (select count(*) from g),
      'players', (select count(*) from rk),
      'first', (select min(at) from g),
      'last_at', (select max(at) from g),
      'week', (select count(*) from g where at >= now() - interval '7 days'),
      'prev_week', (select count(*) from g where at >= now() - interval '14 days' and at < now() - interval '7 days'),
      'avg_ms', (select round(avg(played_ms))::bigint from g where played_ms > 0),
      'rank', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'nick', q.nick, 'games', q.games, 'wins', q.wins, 'losses', q.losses)
                                  order by q.wins desc, q.wins::numeric / q.games desc, q.games, q.nick)
                          from (select * from rk order by wins desc, wins::numeric / games desc, games, nick limit 10) q), '[]'::jsonb),
      'king', (select jsonb_build_object('id', id, 'nick', nick, 'wins', wins, 'games', games)
                 from rk where games >= 3 order by wins desc, wins::numeric / games desc, games, nick limit 1),
      'elo_up', coalesce((select jsonb_agg(jsonb_build_object('nick', q.nick, 'd', q.d, 'n', q.n) order by q.d desc, q.nick)
                            from (select * from el where d > 0 order by d desc, nick limit 3) q), '[]'::jsonb),
      'elo_down', coalesce((select jsonb_agg(jsonb_build_object('nick', q.nick, 'd', q.d, 'n', q.n) order by q.d, q.nick)
                              from (select * from el where d < 0 order by d, nick limit 3) q), '[]'::jsonb),
      'elo_avg', (select jsonb_object_agg(x.kind, x.v) from (
                    select r.kind, round(avg(r.rating))::int as v
                      from public.ratings r join acc a on a.id = r.player_id
                     where r.games > 0 and exists (select 1 from gp where gp.player_id = r.player_id and gp.mode = r.kind)
                     group by r.kind having count(*) >= 3) x),
      'goals', (select jsonb_build_object(
                  'total', count(*) filter (where not own_goal),
                  'off', count(*) filter (where not own_goal and mode = 'double' and scorer_position = 'off'),
                  'def', count(*) filter (where not own_goal and mode = 'double' and scorer_position = 'def'),
                  'single', count(*) filter (where not own_goal and mode = 'single'),
                  'own', count(*) filter (where own_goal),
                  'games', (select count(*) from g where detail = 'full')) from gl),
      'scorers', coalesce((select jsonb_agg(jsonb_build_object('nick', q.nick, 'n', q.n, 'off', q.off, 'def', q.def, 'single', q.single, 'nopos', q.nopos) order by q.n desc, q.nick)
                             from (select a.nickname as nick, count(*)::int as n,
                                          count(*) filter (where gl.mode = 'double' and gl.scorer_position = 'off')::int as off,
                                          count(*) filter (where gl.mode = 'double' and gl.scorer_position = 'def')::int as def,
                                          count(*) filter (where gl.mode = 'single')::int as single,
                                          count(*) filter (where gl.mode = 'double' and gl.scorer_position is null)::int as nopos
                                     from gl join acc a on a.id = gl.scorer_id
                                    where not gl.own_goal
                                    group by a.nickname order by count(*) desc, a.nickname limit 5) q), '[]'::jsonb),
      'duo', coalesce((select jsonb_agg(jsonb_build_object('n1', q.n1, 'n2', q.n2, 'games', q.games, 'wins', q.wins) order by q.wins desc, q.games, q.n1)
                         from (select * from duo where games >= 2 order by wins desc, wins::numeric / games desc, games, n1 limit 3) q), '[]'::jsonb),
      'streak', (select jsonb_build_object('nick', a.nickname, 'n', st.n)
                   from st join acc a on a.id = st.player_id where st.n >= 2
                  order by st.n desc, a.nickname limit 1),
      'longest', (select jsonb_build_object('ms', g.played_ms, 'at', g.at,
                         't1', (select names from nm where nm.match_id = g.id and nm.team = 1),
                         't2', (select names from nm where nm.match_id = g.id and nm.team = 2))
                    from g where g.played_ms > 0 order by g.played_ms desc limit 1),
      'zero_count', (select count(*) from zs),
      'zero', coalesce((select jsonb_agg(jsonb_build_object('at', q.at, 'set', q.set_no, 's1', q.score1, 's2', q.score2, 'loser', q.loser,
                                 't1', (select names from nm where nm.match_id = q.match_id and nm.team = 1),
                                 't2', (select names from nm where nm.match_id = q.match_id and nm.team = 2)) order by q.at desc, q.set_no desc)
                          from (select * from zs order by at desc, set_no desc limit 10) q), '[]'::jsonb),
      'zero_most', (select jsonb_build_object('nick', a.nickname, 'n', count(*))
                      from zs join public.match_players mp on mp.match_id = zs.match_id and mp.team = zs.loser
                      join acc a on a.id = mp.player_id
                     group by a.nickname order by count(*) desc, a.nickname limit 1),
      'weekday', (select jsonb_agg(coalesce(c.n, 0) order by d.d)
                    from generate_series(1, 7) d(d)
                    left join (select extract(isodow from at at time zone 'Europe/Berlin')::int as d, count(*)::int as n from g group by 1) c on c.d = d.d),
      'hours', (select jsonb_agg(coalesce(c.n, 0) order by h.h)
                  from generate_series(0, 23) h(h)
                  left join (select extract(hour from at at time zone 'Europe/Berlin')::int as h, count(*)::int as n from g group by 1) c on c.h = h.h),
      'weeks', (select jsonb_agg(coalesce(c.n, 0) order by w.w desc)
                  from generate_series(0, 7) w(w)
                  left join (select floor(extract(epoch from now() - at) / 604800)::int as w, count(*)::int as n from g group by 1) c on c.w = w.w),
      'last', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'at', r.at, 'mode', r.mode, 'cat', r.category, 'w1', r.w1, 'w2', r.w2,
                                 'sets', (select jsonb_agg(jsonb_build_array(s.score1, s.score2) order by s.set_no) from public.match_sets s where s.match_id = r.id),
                                 't1', (select names from nm where nm.match_id = r.id and nm.team = 1),
                                 't2', (select names from nm where nm.match_id = r.id and nm.team = 2)) order by r.at desc)
                          from (select * from g order by at desc limit 8) r), '[]'::jsonb)
    )
  );
end;
$$;

revoke execute on function public.table_stats(uuid, integer, text) from public, anon;
grant execute on function public.table_stats(uuid, integer, text) to authenticated;

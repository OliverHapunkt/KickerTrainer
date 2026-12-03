-- my_match_history: zusätzlich 'dur' = Spieldauer in Sekunden (erstes bis letztes Tor), null ohne Torzeiten.
-- Gleiche Signatur und Rechte wie bisher.

create or replace function public.my_match_history()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with me as (select public.my_player_id() as id),
  mine as (
    select m.*, mp.team as my_team
      from public.matches m
      join public.match_players mp on mp.match_id = m.id
     where mp.player_id = (select id from me)
       and m.state in ('finished', 'confirmed', 'disputed')
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',       m.id,
    'me',       (select id from me),
    'at',       coalesce(m.finished_at, m.started_at, m.created_at),
    'mode',     m.mode,
    'detail',   m.detail,
    'category', m.category,
    'table',    m.tbl,
    'table_name', m.tbl_name,
    'state',    m.state,
    'host',     m.host_id = (select id from me),
    'team',     m.my_team,
    'players',  (select coalesce(jsonb_agg(jsonb_build_object(
                    'id', p.id, 'nick', p.nickname, 'kind', p.kind, 'team', x.team,
                    'pos', x.position, 'del', p.deleted_at is not null,
                    'elo', (select round(r.rating)::int from public.ratings r
                             where r.player_id = p.id
                               and r.kind = case when m.mode = 'single' then 'single' else 'double' end))
                    order by x.team, x.position nulls last), '[]'::jsonb)
                   from public.match_players x join public.players p on p.id = x.player_id
                  where x.match_id = m.id),
    'sets',     (select coalesce(jsonb_agg(jsonb_build_array(s.score1, s.score2, s.winner_team)
                    order by s.set_no), '[]'::jsonb)
                   from public.match_sets s where s.match_id = m.id),
    'elo',      (select round(rh.after - rh.before)::int from public.rating_history rh
                  where rh.match_id = m.id and rh.player_id = (select id from me)),
    'dur',      (select case when count(*) >= 2 then round(extract(epoch from max(g.t) - min(g.t)))::int end
                   from public.goals g where g.match_id = m.id),
    'goals',    case when m.detail = 'full' then
                  (select coalesce(jsonb_agg(jsonb_build_array(g.set_no, g.team, g.scorer_id,
                      g.scorer_position, g.own_goal) order by g.set_no, g.seq), '[]'::jsonb)
                     from public.goals g where g.match_id = m.id)
                else '[]'::jsonb end
  ) order by coalesce(m.finished_at, m.started_at, m.created_at) desc), '[]'::jsonb)
  from mine m
$$;

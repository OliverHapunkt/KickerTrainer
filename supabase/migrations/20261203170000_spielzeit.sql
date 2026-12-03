-- Spielzeit mit Pause (v3.37)
--
-- Uhr je Spiel: played_ms = bisher gelaufene Zeit, run_since = seit wann sie läuft (null = Pause).
-- Angezeigt wird played_ms + (jetzt − run_since). So braucht es keinen Takt auf dem Server,
-- und jedes Gerät rechnet dieselbe Zeit aus.
--
-- - Spiel geht auf „running“ (Start, Direktspiel) → Uhr läuft ab started_at, sofern noch nie gelaufen
-- - Spiel verlässt „running“ (Ende, Abbruch) → Uhr bleibt stehen, die Zeit wird festgeschrieben
-- - Korrektur (wieder „running“) → Uhr bleibt in Pause, sonst zählte die Korrekturzeit mit
-- - Pause/Weiter: match_clock(p_match, p_run) – Host und alle Mitspieler mit Konto
-- - my_match_history().dur nimmt die gemessene Spielzeit, sonst wie bisher erstes bis letztes Tor

alter table public.matches
  add column played_ms bigint not null default 0 check (played_ms >= 0),
  add column run_since timestamptz;

create function public.match_clock_trg()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.state = 'running' and (tg_op = 'INSERT' or old.state is distinct from 'running')
     and new.run_since is null and new.played_ms = 0 then
    new.run_since := least(coalesce(new.started_at, now()), now());
  elsif tg_op = 'UPDATE' and old.state = 'running' and new.state is distinct from 'running'
     and new.run_since is not null then
    new.played_ms := new.played_ms + greatest(0, (extract(epoch from (now() - new.run_since)) * 1000)::bigint);
    new.run_since := null;
  end if;
  return new;
end $$;

create trigger match_clock before insert or update of state on public.matches
  for each row execute function public.match_clock_trg();

-- Laufende Spiele bekommen ihre Uhr ab Start (einmalig beim Einspielen)
update public.matches set run_since = coalesce(started_at, now())
 where state = 'running' and run_since is null and played_ms = 0;

create function public.match_clock(p_match uuid, p_run boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare m public.matches;
begin
  select * into m from public.matches where id = p_match for update;
  if not found then raise exception 'Spiel nicht gefunden' using errcode = 'P0002'; end if;
  if not (m.host_id = public.my_player_id() or public.plays_in_match(p_match)) then
    raise exception 'Nur Mitspieler können die Uhr anhalten' using errcode = '42501';
  end if;
  if m.state <> 'running' then raise exception 'Das Spiel läuft nicht' using errcode = 'P0001'; end if;
  if p_run and m.run_since is null then
    update public.matches set run_since = now() where id = p_match;
  elsif not p_run and m.run_since is not null then
    update public.matches
       set played_ms = played_ms + greatest(0, (extract(epoch from (now() - run_since)) * 1000)::bigint),
           run_since = null
     where id = p_match;
  end if;
  select * into m from public.matches where id = p_match;
  return jsonb_build_object('played_ms', m.played_ms, 'run_since', m.run_since, 'now', now());
end $$;
revoke execute on function public.match_clock(uuid, boolean) from public, anon;
grant execute on function public.match_clock(uuid, boolean) to authenticated;

-- Historie: gemessene Spielzeit vor Torspanne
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
    'dur',      coalesce(nullif(round(m.played_ms / 1000.0)::int, 0),
                  (select case when count(*) >= 2 then round(extract(epoch from max(g.t) - min(g.t)))::int end
                     from public.goals g where g.match_id = m.id)),
    'timed',    m.played_ms > 0,
    'goals',    case when m.detail = 'full' then
                  (select coalesce(jsonb_agg(jsonb_build_array(g.set_no, g.team, g.scorer_id,
                      g.scorer_position, g.own_goal) order by g.set_no, g.seq), '[]'::jsonb)
                     from public.goals g where g.match_id = m.id)
                else '[]'::jsonb end
  ) order by coalesce(m.finished_at, m.started_at, m.created_at) desc), '[]'::jsonb)
  from mine m
$$;

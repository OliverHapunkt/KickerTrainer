-- ---------------------------------------------------------------------------
-- Tisch (v3.30): auf welchem Tisch wurde gespielt
--
-- Gespeichert als Schlüssel (leonhart, bonzini, ...) plus optionalem Namen bei
-- „other“. Die Liste folgt der ITSF: fünf offizielle Marken und einige anerkannte.
-- Gesetzt wird der Tisch nach dem Anlegen mit set_match_table(); import_match
-- (Offline-Spiele) setzt ihn gleich mit. create_match/create_lobby bleiben unverändert.
-- ---------------------------------------------------------------------------
alter table public.matches
  add column tbl text check (tbl in ('leonhart','bonzini','garlando','roberto','tornado',
                                     'fireball','warrior','rosengart','ullrich','other')),
  add column tbl_name text check (char_length(tbl_name) <= 40);

create function public.set_match_table(p_match uuid, p_table text, p_name text default null)
returns public.matches
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.matches;
begin
  select * into m from public.matches where id = p_match for update;
  if m.id is null then
    raise exception 'Spiel nicht gefunden' using errcode = 'P0001';
  end if;
  if m.host_id <> public.my_player_id() then
    raise exception 'Nur der Host legt den Tisch fest' using errcode = '42501';
  end if;
  if m.state not in ('lobby', 'running', 'finished') then
    raise exception 'Das Spiel ist schon bestätigt' using errcode = 'P0001';
  end if;
  if p_table is not null and p_table not in ('leonhart','bonzini','garlando','roberto','tornado',
                                             'fireball','warrior','rosengart','ullrich','other') then
    raise exception 'Unbekannter Tisch' using errcode = 'P0001';
  end if;
  update public.matches
     set tbl = p_table,
         tbl_name = case when p_table = 'other' then nullif(left(btrim(coalesce(p_name, '')), 40), '') else null end
   where id = m.id
  returning * into m;
  return m;
end;
$$;
revoke execute on function public.set_match_table(uuid, text, text) from public, anon;
grant execute on function public.set_match_table(uuid, text, text) to authenticated;

-- Historie mit Tisch -----------------------------------------------------------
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
    'goals',    case when m.detail = 'full' then
                  (select coalesce(jsonb_agg(jsonb_build_array(g.set_no, g.team, g.scorer_id,
                      g.scorer_position, g.own_goal) order by g.set_no, g.seq), '[]'::jsonb)
                     from public.goals g where g.match_id = m.id)
                else '[]'::jsonb end
  ) order by coalesce(m.finished_at, m.started_at, m.created_at) desc), '[]'::jsonb)
  from mine m
$$;

-- import_match mit Tisch ---------------------------------------------------------
drop function public.import_match(uuid, text, text, smallint, smallint, jsonb, text, jsonb, jsonb, timestamptz, uuid);

create function public.import_match(
  p_id            uuid,
  p_mode          text,
  p_detail        text,
  p_goals_per_set smallint,
  p_sets_to_win   smallint,
  p_players       jsonb,
  p_category      text,
  p_rules         jsonb,
  p_goals         jsonb,
  p_started_at    timestamptz default null,
  p_group_id      uuid default null,
  p_table         text default null,
  p_table_name    text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  me     uuid := public.my_player_id();
  m      public.matches;
  g      jsonb;
  t0     timestamptz;
  gt     timestamptz;
  lastt  timestamptz;
begin
  if me is null then
    raise exception 'Zum Spielen wird erst ein Nickname benötigt' using errcode = 'P0001';
  end if;
  if p_id is null then
    raise exception 'Spiel-Nummer fehlt' using errcode = 'P0001';
  end if;
  if p_goals is null or jsonb_typeof(p_goals) <> 'array' then
    raise exception 'Tore fehlen' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_goals) > 1000 then
    raise exception 'Zu viele Tore' using errcode = 'P0001';
  end if;

  -- Zeitangaben vom Gerät nur in vernünftigen Grenzen übernehmen
  t0 := least(now(), greatest(now() - interval '60 days', coalesce(p_started_at, now())));

  select * into m from public.matches where id = p_id;
  if m.id is not null then
    if m.host_id <> me then
      raise exception 'Diese Spiel-Nummer ist schon vergeben' using errcode = 'P0001';
    end if;
    -- Schon hochgeladen (Tore da oder nicht mehr laufend): nichts doppelt eintragen
    if m.state <> 'running'
       or exists (select 1 from public.goals where match_id = p_id) then
      return public.match_state(p_id);
    end if;
    -- Sonst: Anlegen klappte noch online, die Tore kamen offline dazu → einspielen
  else
    perform public.create_match(p_mode, p_detail, p_goals_per_set, p_sets_to_win,
      p_group_id, p_players, p_category, p_rules, p_id);
  end if;

  -- Tisch, solange das Spiel noch läuft (nach dem letzten Tor ist es schon bestätigt)
  if p_table is not null then
    perform public.set_match_table(p_id, p_table, p_table_name);
  end if;

  lastt := t0;
  for g in select value from jsonb_array_elements(p_goals) loop
    perform public.record_goal(p_id, (g->>'team')::smallint,
      nullif(g->>'scorer', '')::uuid, g->>'position', coalesce((g->>'own')::boolean, false));
    -- Zeit des Tors: aufsteigend, nicht vor dem Spielbeginn, nicht in der Zukunft
    gt := least(now(), greatest(lastt, coalesce(to_timestamp((g->>'t')::double precision / 1000), lastt)));
    lastt := gt;
    update public.goals set t = gt
     where match_id = p_id
       and (set_no, seq) = (select set_no, seq from public.goals
                             where match_id = p_id order by set_no desc, seq desc limit 1);
  end loop;

  -- Zeiten von Sätzen und Spiel aus den Toren ableiten
  update public.match_sets s
     set started_at = coalesce((select min(x.t) from public.goals x
                                 where x.match_id = s.match_id and x.set_no = s.set_no), lastt),
         finished_at = case when s.winner_team is not null then
                         (select max(x.t) from public.goals x
                           where x.match_id = s.match_id and x.set_no = s.set_no) end
   where s.match_id = p_id;
  update public.matches
     set started_at = t0, created_at = t0,
         finished_at = case when finished_at is not null then lastt end
   where id = p_id;

  return public.match_state(p_id);
end;
$$;
revoke execute on function public.import_match(uuid, text, text, smallint, smallint, jsonb, text, jsonb, jsonb, timestamptz, uuid, text, text) from public, anon;
grant execute on function public.import_match(uuid, text, text, smallint, smallint, jsonb, text, jsonb, jsonb, timestamptz, uuid, text, text) to authenticated;

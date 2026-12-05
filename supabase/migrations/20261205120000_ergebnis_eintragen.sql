-- Ergebnis eintragen (v3.49): Spiele ohne Torverlauf und Uhr, auch nachträglich und mit Turnier-Bezeichnung
--
-- enter_result(match, sets, event, at): trägt die Satzstände eines laufenden, noch leeren Spiels ein.
--   Die Stände werden Tor für Tor durch record_goal() gespielt – Regeln, Satzende, Bestätigung und Elo
--   laufen also genau wie bei einem gezählten Spiel. Passt ein Stand nicht zu den Regeln, wird nichts gespeichert.
-- record_result(...): legt das Spiel an und trägt es ein (ohne Lobby, z. B. gegen eigene Gäste).
-- Mit Gästen ist ein Spiel immer „locker“ (zählt nicht für Wertungen) – erzwingt der Server.

alter table public.matches
  add column result_only boolean not null default false,
  add column event text check (event is null or char_length(event) between 1 and 40);

create function public.enter_result(
  p_match uuid,
  p_sets  jsonb,
  p_event text default null,
  p_at    timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  me   uuid := public.my_player_id();
  m    public.matches;
  s    jsonb;
  a    int;
  b    int;
  x    int;
  y    int;
  t0   timestamptz;
  ev   text := nullif(btrim(coalesce(p_event, '')), '');
  n    int;
begin
  if me is null then
    raise exception 'Zum Spielen wird erst ein Nickname benötigt' using errcode = 'P0001';
  end if;
  select * into m from public.matches where id = p_match for update;
  if m.id is null then
    raise exception 'Spiel nicht gefunden' using errcode = 'P0001';
  end if;
  if m.host_id <> me then
    raise exception 'Nur der Host trägt das Ergebnis ein' using errcode = '42501';
  end if;
  if m.state <> 'running' then
    raise exception 'Das Spiel läuft nicht mehr' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.goals where match_id = p_match)
     or exists (select 1 from public.match_sets where match_id = p_match and (score1 > 0 or score2 > 0 or winner_team is not null)) then
    raise exception 'Es wurde schon gezählt – das Ergebnis lässt sich nicht mehr eintragen' using errcode = 'P0001';
  end if;
  if p_sets is null or jsonb_typeof(p_sets) <> 'array' or jsonb_array_length(p_sets) < 1
     or jsonb_array_length(p_sets) > 2 * m.sets_to_win - 1 then
    raise exception 'Die Satzstände fehlen oder sind zu viele' using errcode = 'P0001';
  end if;
  if ev is not null and char_length(ev) > 40 then
    raise exception 'Bezeichnung höchstens 40 Zeichen' using errcode = 'P0001';
  end if;
  t0 := coalesce(p_at, now());
  if t0 > now() + interval '5 minutes' or t0 < now() - interval '1 year' then
    raise exception 'Das Datum darf höchstens ein Jahr zurückliegen und nicht in der Zukunft liegen' using errcode = 'P0001';
  end if;

  -- ohne Torverlauf; Gäste im Spiel → locker
  update public.matches
     set detail = 'simple', result_only = true, event = ev,
         category = case when exists (select 1 from public.match_players mp join public.players p on p.id = mp.player_id
                                       where mp.match_id = p_match and p.kind = 'guest') then 'casual' else category end
   where id = p_match;
  update public.match_players set position = null where match_id = p_match;

  begin
    for s in select value from jsonb_array_elements(p_sets) loop
      a := (s->>0)::int; b := (s->>1)::int;
      if a is null or b is null or a < 0 or b < 0 or a > 50 or b > 50 then
        raise exception 'ungültig';
      end if;
      x := 0; y := 0;
      while x < a or y < b loop
        if x < a and (x <= y or y >= b) then
          perform public.record_goal(p_match, 1::smallint); x := x + 1;
        else
          perform public.record_goal(p_match, 2::smallint); y := y + 1;
        end if;
      end loop;
    end loop;
  exception when others then
    raise exception 'Der Stand passt nicht zu den Regeln dieses Spiels (Satzziel, Vorsprung, Obergrenze)' using errcode = 'P0001';
  end;

  -- Alles muss genau so übernommen sein, das Spiel muss zu Ende sein
  select count(*) into n from public.match_sets where match_id = p_match and winner_team is not null;
  if n <> jsonb_array_length(p_sets)
     or (select state from public.matches where id = p_match) = 'running'
     or exists (select 1 from public.match_sets ms
                 where ms.match_id = p_match and ms.winner_team is not null
                   and (ms.score1, ms.score2) is distinct from (
                         ((p_sets->(ms.set_no - 1))->>0)::int, ((p_sets->(ms.set_no - 1))->>1)::int)) then
    raise exception 'Der Stand passt nicht zu den Regeln dieses Spiels (Satzziel, Vorsprung, Obergrenze)' using errcode = 'P0001';
  end if;

  -- record_goal legt für jedes Tor eine Zeile an (für „Zurücknehmen“). Hier gibt es keinen Torverlauf: wieder weg
  delete from public.goals where match_id = p_match;

  -- Zeit: ein Zeitpunkt, keine Dauer
  update public.match_sets set started_at = t0, finished_at = t0 where match_id = p_match and winner_team is not null;
  update public.matches
     set started_at = t0, finished_at = t0, created_at = t0, played_ms = 0, run_since = null
   where id = p_match;
  return public.match_state(p_match);
end;
$$;
revoke execute on function public.enter_result(uuid, jsonb, text, timestamptz) from public, anon;
grant execute on function public.enter_result(uuid, jsonb, text, timestamptz) to authenticated;

create function public.record_result(
  p_id            uuid,
  p_mode          text,
  p_goals_per_set smallint,
  p_sets_to_win   smallint,
  p_players       jsonb,
  p_category      text,
  p_rules         jsonb,
  p_sets          jsonb,
  p_event         text default null,
  p_at            timestamptz default null,
  p_group_id      uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.my_player_id();
  m  public.matches;
begin
  if me is null then
    raise exception 'Zum Spielen wird erst ein Nickname benötigt' using errcode = 'P0001';
  end if;
  if p_id is not null then
    select * into m from public.matches where id = p_id;
    if m.id is not null then
      if m.host_id <> me then
        raise exception 'Diese Spiel-Nummer ist schon vergeben' using errcode = 'P0001';
      end if;
      if m.state <> 'running' then
        return public.match_state(p_id);   -- schon eingetragen (Wiederholung nach Verbindungsabbruch)
      end if;
    end if;
  end if;
  if m.id is null then
    m := public.create_match(p_mode, 'simple', p_goals_per_set, p_sets_to_win, p_group_id, p_players,
                             p_category, p_rules, p_id);
  end if;
  return public.enter_result(m.id, p_sets, p_event, p_at);
end;
$$;
revoke execute on function public.record_result(uuid, text, smallint, smallint, jsonb, text, jsonb, jsonb, text, timestamptz, uuid) from public, anon;
grant execute on function public.record_result(uuid, text, smallint, smallint, jsonb, text, jsonb, jsonb, text, timestamptz, uuid) to authenticated;

-- Spielliste der Bilanz: Kennzeichen „nur Ergebnis“ und Bezeichnung mitliefern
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
    'result_only', m.result_only,
    'event',    m.event,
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
revoke execute on function public.my_match_history() from public, anon;
grant execute on function public.my_match_history() to authenticated;

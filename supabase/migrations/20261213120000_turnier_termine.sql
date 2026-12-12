-- Turnier v3.81: flexible Termine, Zuschauen einer Partie, Korrekturen
-- * Rhythmus (tournaments.schedule): once | weekly | biweekly | monthly (n-ter Wochentag) | dates (eigene Liste).
--   Regelmäßige Termine hängen immer an einem Wochentag. Die App legt die nächsten 4 Termine im Voraus an.
-- * Mehrere geplante Termine je Turnier (state 'signup'); gespielt wird immer nur einer (open/prelim/ko).
-- * Termine absagen, verschieben, Zusatztermin; Serie pausieren (bis Datum oder offen), fortsetzen, beenden.
-- * Anmelden für einen bestimmten Termin. tour_match_view: eine Partie live ansehen (auch ohne Konto).

alter table public.tournaments add column schedule jsonb not null default '{"kind":"once"}'::jsonb;
alter table public.tournaments add column paused_until timestamptz;   -- 'infinity' = bis auf Weiteres
alter table public.tournaments add column ended_at timestamptz;       -- Serie beendet: keine neuen Termine

update public.tournaments t set schedule = jsonb_build_object('kind', 'weekly',
         'dow', extract(dow from (e.starts_at at time zone 'Europe/Berlin'))::int,
         'time', to_char(e.starts_at at time zone 'Europe/Berlin', 'HH24:MI'))
  from public.tournament_editions e
 where e.tournament_id = t.id and t.weekly and e.starts_at is not null
   and e.created_at = (select max(created_at) from public.tournament_editions x where x.tournament_id = t.id);

drop index public.tournament_editions_one_live;
create unique index tournament_editions_one_running on public.tournament_editions (tournament_id)
  where state in ('open', 'prelim', 'ko');

-- Laufender Termin, sonst der nächste geplante
create or replace function public.tour_live(p_tour uuid) returns public.tournament_editions
language sql stable security definer set search_path = '' as $$
  select * from public.tournament_editions
   where tournament_id = p_tour and state in ('signup', 'open', 'prelim', 'ko')
   order by (state in ('open', 'prelim', 'ko')) desc, starts_at nulls last, created_at
   limit 1
$$;

-- Lokales Datum/Uhrzeit (Berlin) → Zeitpunkt
create function public.tour_at(d date, hm text) returns timestamptz
language sql immutable set search_path = '' as $$
  select (d + coalesce(nullif(hm, ''), '20:00')::time) at time zone 'Europe/Berlin'
$$;

-- Nächste Termine nach Rhythmus anlegen (bis 4 im Voraus), Pausen und abgesagte Tage auslassen
create function public.tour_plan(p_tour uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare
  t public.tournaments; sc jsonb; k text; d date; today date := (now() at time zone 'Europe/Berlin')::date;
  ts timestamptz; n int := 0; have int; anchor date; nth int; x text;
begin
  select * into t from public.tournaments where id = p_tour for update;
  if t.id is null or t.deleted_at is not null or t.ended_at is not null then return 0; end if;
  sc := t.schedule; k := coalesce(sc->>'kind', 'once');
  if k = 'once' then return 0; end if;
  if k = 'dates' then
    for x in select jsonb_array_elements_text(coalesce(sc->'dates', '[]'::jsonb)) loop
      begin ts := (x::timestamp) at time zone 'Europe/Berlin'; exception when others then continue; end;
      continue when ts <= now();
      continue when t.paused_until is not null and ts < t.paused_until;
      continue when exists (select 1 from public.tournament_editions e where e.tournament_id = p_tour
                              and (e.starts_at at time zone 'Europe/Berlin')::date = (ts at time zone 'Europe/Berlin')::date);
      insert into public.tournament_editions (tournament_id, starts_at, settings) values (p_tour, ts, t.settings);
      n := n + 1;
    end loop;
    return n;
  end if;
  select count(*) into have from public.tournament_editions where tournament_id = p_tour and state = 'signup' and starts_at > now();
  anchor := coalesce((sc->>'start')::date, today);
  nth := coalesce((sc->>'nth')::int, 1);
  d := greatest(today, anchor);
  while have < 4 and d < today + 400 loop
    if extract(dow from d)::int = coalesce((sc->>'dow')::int, -1)
       and (k = 'weekly'
            or (k = 'biweekly' and ((d - anchor) / 7) % 2 = 0)
            or (k = 'monthly' and (case when nth = -1 then (d + 7) > (date_trunc('month', d) + interval '1 month')::date
                                        else (extract(day from d)::int - 1) / 7 + 1 = nth end))) then
      ts := public.tour_at(d, sc->>'time');
      if ts > now() and (t.paused_until is null or ts >= t.paused_until)
         and not exists (select 1 from public.tournament_editions e where e.tournament_id = p_tour
                           and (e.starts_at at time zone 'Europe/Berlin')::date = d) then
        insert into public.tournament_editions (tournament_id, starts_at, settings) values (p_tour, ts, t.settings);
        have := have + 1; n := n + 1;
      end if;
    end if;
    d := d + 1;
  end loop;
  return n;
end $$;

-- Rhythmus prüfen und vereinheitlichen
create function public.tour_sched(p jsonb, p_starts_at timestamptz) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare k text := coalesce(p->>'kind', 'once'); loc timestamp := p_starts_at at time zone 'Europe/Berlin';
begin
  if k not in ('once', 'weekly', 'biweekly', 'monthly', 'dates') then
    raise exception 'Unbekannter Rhythmus' using errcode = 'P0001';
  end if;
  if k in ('weekly', 'biweekly', 'monthly') then
    return jsonb_build_object('kind', k,
      'dow', coalesce((p->>'dow')::int, extract(dow from loc)::int),
      'time', coalesce(p->>'time', to_char(loc, 'HH24:MI')),
      'nth', case when k = 'monthly' then coalesce((p->>'nth')::int, (extract(day from loc)::int - 1) / 7 + 1) end,
      'start', coalesce(p->>'start', to_char(loc, 'YYYY-MM-DD')));
  elsif k = 'dates' then
    if jsonb_array_length(coalesce(p->'dates', '[]'::jsonb)) > 60 then raise exception 'Höchstens 60 Termine' using errcode = 'P0001'; end if;
    return jsonb_build_object('kind', k, 'dates', coalesce(p->'dates', '[]'::jsonb));
  end if;
  return jsonb_build_object('kind', 'once');
end $$;

-- Anlegen / Bearbeiten mit Rhythmus (ersetzt die Fassung mit p_weekly)
drop function public.tour_create(uuid, text, jsonb, uuid[], boolean, boolean, timestamptz);
drop function public.tour_update(uuid, text, jsonb, uuid[], boolean, boolean, timestamptz);

create function public.tour_create(p_group uuid, p_name text, p_settings jsonb, p_tables uuid[],
                                   p_public boolean, p_schedule jsonb, p_starts_at timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := public.my_player_id(); t public.tournaments; st jsonb := public.tour_settings(p_settings);
        sc jsonb := public.tour_sched(p_schedule, coalesce(p_starts_at, now()));
begin
  if me is null or not public.is_group_member(p_group) then
    raise exception 'Turniere legt an, wer in der Gruppe ist' using errcode = '42501';
  end if;
  if (select count(*) from public.tournaments where created_by = me and created_at > now() - interval '1 day') >= 10 then
    raise exception 'Zu viele neue Turniere heute' using errcode = 'P0001';
  end if;
  insert into public.tournaments (group_id, name, is_public, weekly, schedule, settings, created_by)
  values (p_group, btrim(p_name), coalesce(p_public, false), sc->>'kind' <> 'once', sc, st, me)
  returning * into t;
  insert into public.tournament_staff values (t.id, me, 'lead');
  perform public.tour_set_tables(t.id, p_group, p_tables);
  if sc->>'kind' = 'once' or p_starts_at <= now() + interval '1 minute' then
    insert into public.tournament_editions (tournament_id, starts_at, settings) values (t.id, coalesce(p_starts_at, now()), st);
  end if;
  perform public.tour_plan(t.id);
  if not exists (select 1 from public.tournament_editions where tournament_id = t.id) then
    raise exception 'Kein Termin in der Zukunft – prüfe Datum und Rhythmus' using errcode = 'P0001';
  end if;
  return jsonb_build_object('id', t.id, 'code', t.code);
end $$;

create function public.tour_update(p_tour uuid, p_name text, p_settings jsonb, p_tables uuid[],
                                   p_public boolean, p_schedule jsonb, p_starts_at timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare t public.tournaments; st jsonb := public.tour_settings(p_settings); e public.tournament_editions; sc jsonb;
begin
  perform public.tour_need_staff(p_tour);
  select * into t from public.tournaments where id = p_tour and deleted_at is null;
  if t.id is null then raise exception 'Turnier nicht gefunden' using errcode = 'P0001'; end if;
  sc := public.tour_sched(p_schedule, coalesce(p_starts_at, now()));
  update public.tournaments set name = btrim(p_name), settings = st, is_public = coalesce(p_public, false),
         schedule = sc, weekly = sc->>'kind' <> 'once' where id = p_tour;
  perform public.tour_set_tables(p_tour, t.group_id, p_tables);
  -- Regeln gelten für die laufende Ausgabe ab der nächsten Partie und für alle geplanten
  update public.tournament_editions set settings = st where tournament_id = p_tour and state in ('signup', 'open', 'prelim', 'ko');
  if sc is distinct from t.schedule then
    -- geplante Termine ohne Anmeldungen fallen weg und werden nach dem neuen Rhythmus neu angelegt
    delete from public.tournament_editions x where x.tournament_id = p_tour and x.state = 'signup'
       and not exists (select 1 from public.tournament_players tp where tp.edition_id = x.id);
    if sc->>'kind' = 'once' and p_starts_at is not null
       and not exists (select 1 from public.tournament_editions where tournament_id = p_tour and state in ('signup', 'open', 'prelim', 'ko')) then
      insert into public.tournament_editions (tournament_id, starts_at, settings) values (p_tour, p_starts_at, st);
    end if;
  elsif sc->>'kind' = 'once' and p_starts_at is not null then
    update public.tournament_editions set starts_at = p_starts_at
     where id = (select id from public.tournament_editions where tournament_id = p_tour and state = 'signup' order by starts_at limit 1);
  end if;
  perform public.tour_plan(p_tour);
  e := public.tour_live(p_tour);
  if e.state in ('prelim', 'ko') then perform public.tour_dispatch(e.id); end if;
end $$;

-- Einzelner Termin: absagen, verschieben, wieder ansetzen
create function public.tour_edition(p_edition uuid, p_action text, p_starts_at timestamptz default null) returns void
language plpgsql security definer set search_path = '' as $$
declare e public.tournament_editions;
begin
  select * into e from public.tournament_editions where id = p_edition for update;
  if e.id is null then raise exception 'Termin nicht gefunden' using errcode = 'P0001'; end if;
  perform public.tour_need_staff(e.tournament_id);
  if p_action = 'cancel' then
    if e.state <> 'signup' then raise exception 'Nur geplante Termine lassen sich absagen. Ein laufendes Turnier beendest du.' using errcode = 'P0001'; end if;
    update public.tournament_editions set state = 'cancelled', finished_at = now() where id = e.id;
    perform public.tour_plan(e.tournament_id);
  elsif p_action = 'move' then
    if e.state <> 'signup' then raise exception 'Nur geplante Termine lassen sich verschieben' using errcode = 'P0001'; end if;
    if p_starts_at is null or p_starts_at < now() - interval '1 hour' then raise exception 'Der neue Termin liegt in der Vergangenheit' using errcode = 'P0001'; end if;
    update public.tournament_editions set starts_at = p_starts_at where id = e.id;
  elsif p_action = 'restore' then
    if e.state <> 'cancelled' or e.starts_at < now() or e.opened_at is not null then
      raise exception 'Dieser Termin lässt sich nicht wieder ansetzen' using errcode = 'P0001';
    end if;
    update public.tournament_editions set state = 'signup', finished_at = null where id = e.id;
  else
    raise exception 'Unbekannte Aktion' using errcode = 'P0001';
  end if;
end $$;

-- Zusatztermin
create function public.tour_edition_add(p_tour uuid, p_starts_at timestamptz) returns uuid
language plpgsql security definer set search_path = '' as $$
declare t public.tournaments; nid uuid;
begin
  perform public.tour_need_staff(p_tour);
  select * into t from public.tournaments where id = p_tour and deleted_at is null;
  if t.id is null then raise exception 'Turnier nicht gefunden' using errcode = 'P0001'; end if;
  if p_starts_at is null or p_starts_at < now() - interval '1 hour' then raise exception 'Der Termin liegt in der Vergangenheit' using errcode = 'P0001'; end if;
  if exists (select 1 from public.tournament_editions where tournament_id = p_tour and state = 'signup'
               and (starts_at at time zone 'Europe/Berlin')::date = (p_starts_at at time zone 'Europe/Berlin')::date) then
    raise exception 'An diesem Tag gibt es schon einen Termin' using errcode = 'P0001';
  end if;
  insert into public.tournament_editions (tournament_id, starts_at, settings) values (p_tour, p_starts_at, t.settings) returning tournament_editions.id into nid;
  if t.ended_at is not null then update public.tournaments set ended_at = null where id = p_tour; end if;
  return nid;
end $$;

-- Serie pausieren (bis Datum oder offen), fortsetzen, beenden
create function public.tour_series(p_tour uuid, p_action text, p_until timestamptz default null) returns void
language plpgsql security definer set search_path = '' as $$
declare lim timestamptz;
begin
  perform public.tour_need_staff(p_tour);
  if p_action = 'pause' then
    lim := coalesce(p_until, 'infinity'::timestamptz);
    update public.tournaments set paused_until = lim where id = p_tour;
    -- geplante Termine in der Pause: ohne Anmeldungen löschen, sonst absagen
    delete from public.tournament_editions e where e.tournament_id = p_tour and e.state = 'signup' and e.starts_at < lim
       and not exists (select 1 from public.tournament_players tp where tp.edition_id = e.id);
    update public.tournament_editions set state = 'cancelled', finished_at = now()
     where tournament_id = p_tour and state = 'signup' and starts_at < lim;
    perform public.tour_plan(p_tour);
  elsif p_action = 'resume' then
    update public.tournaments set paused_until = null, ended_at = null where id = p_tour;
    perform public.tour_plan(p_tour);
  elsif p_action = 'end' then
    update public.tournaments set ended_at = now() where id = p_tour;
    delete from public.tournament_editions e where e.tournament_id = p_tour and e.state = 'signup'
       and not exists (select 1 from public.tournament_players tp where tp.edition_id = e.id);
    update public.tournament_editions set state = 'cancelled', finished_at = now() where tournament_id = p_tour and state = 'signup';
  else
    raise exception 'Unbekannte Aktion' using errcode = 'P0001';
  end if;
end $$;

-- Anmelden / Abmelden für einen bestimmten Termin (ohne Angabe: der nächste)
drop function public.tour_register(text);
create function public.tour_register(p_code text, p_edition uuid default null) returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.my_player_id(); t public.tournaments; e public.tournament_editions; n int; st text;
begin
  if me is null or not exists (select 1 from public.players where id = me and kind = 'account') then
    raise exception 'Zum Anmelden brauchst du ein Konto' using errcode = '42501';
  end if;
  select * into t from public.tournaments where code = upper(btrim(p_code)) and deleted_at is null;
  if t.id is null then raise exception 'Turnier nicht gefunden' using errcode = 'P0001'; end if;
  if p_edition is null then e := public.tour_live(t.id);
  else select * into e from public.tournament_editions where id = p_edition and tournament_id = t.id; end if;
  if e.id is null or e.state not in ('signup', 'open', 'prelim') then raise exception 'Anmeldung ist geschlossen' using errcode = 'P0001'; end if;
  select status into st from public.tournament_players where edition_id = e.id and player_id = me;
  if st in ('registered', 'waitlist', 'active') then return st; end if;
  if st = 'out' then raise exception 'Die Turnierleitung hat dich herausgenommen' using errcode = 'P0001'; end if;
  select count(*) into n from public.tournament_players where edition_id = e.id and status in ('registered', 'active');
  st := case when n >= (public.tour_settings(e.settings)->>'max')::int then 'waitlist' else 'registered' end;
  insert into public.tournament_players (edition_id, player_id, status) values (e.id, me, st)
  on conflict (edition_id, player_id) do update set status = excluded.status, registered_at = now(), checked_in_at = null;
  return st;
end $$;

drop function public.tour_leave(uuid);
create function public.tour_leave(p_tour uuid, p_edition uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.my_player_id(); e public.tournament_editions; st text;
begin
  if p_edition is null then e := public.tour_live(p_tour);
  else select * into e from public.tournament_editions where id = p_edition and tournament_id = p_tour; end if;
  select status into st from public.tournament_players where edition_id = e.id and player_id = me for update;
  if st is null then return; end if;
  if st = 'active' then
    if e.state = 'ko' then raise exception 'Im K.-o. kannst du nicht mehr gehen' using errcode = 'P0001'; end if;
    update public.tournament_players set status = 'left' where edition_id = e.id and player_id = me;
    perform public.tour_reshuffle(e.id, me);
  elsif st in ('registered', 'waitlist') then
    delete from public.tournament_players where edition_id = e.id and player_id = me;
    perform public.tour_waitlist_fill(e.id);
  end if;
end $$;

-- Öffnen: nur ein Termin zur Zeit; geöffnet wird der nächste geplante
create or replace function public.tour_open(p_tour uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare e public.tournament_editions; c text;
begin
  perform public.tour_need_staff(p_tour);
  e := public.tour_live(p_tour);
  if e.id is null then raise exception 'Kein Termin geplant' using errcode = 'P0001'; end if;
  if e.state <> 'signup' then return e.checkin_code; end if;
  if not exists (select 1 from public.tournament_tables where tournament_id = p_tour and active) then
    raise exception 'Wähle zuerst mindestens einen Tisch' using errcode = 'P0001';
  end if;
  loop
    c := public.gen_code(6, 'ABCDEFGHJKMNPQRSTUVWXYZ23456789');
    exit when not exists (select 1 from public.tournament_editions where checkin_code = c);
  end loop;
  update public.tournament_editions set state = 'open', checkin_code = c, opened_at = now() where id = e.id;
  return c;
end $$;

-- Beenden: danach den nächsten Termin nach Rhythmus sicherstellen
create or replace function public.tour_finish(p_tour uuid, p_cancel boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare e public.tournament_editions; t public.tournaments; r jsonb; i int := 0;
begin
  perform public.tour_need_staff(p_tour);
  perform set_config('kt.tour', '1', true);
  e := public.tour_live(p_tour);
  if e.id is null then raise exception 'Kein laufender Termin' using errcode = 'P0001'; end if;
  select * into t from public.tournaments where id = p_tour;
  if exists (select 1 from public.tournament_slots s where s.edition_id = e.id and s.state = 'playing'
               and exists (select 1 from public.goals g where g.match_id = s.match_id)) and not coalesce(p_cancel, false) then
    raise exception 'Es laufen noch Partien. Trage die Ergebnisse ein oder warte, bis sie fertig sind.' using errcode = 'P0001';
  end if;
  update public.matches set state = 'cancelled', join_code = null
   where id in (select match_id from public.tournament_slots where edition_id = e.id and state = 'playing')
     and state = 'running';
  update public.tournament_slots set state = 'void' where edition_id = e.id and state in ('queued', 'playing');
  if not coalesce(p_cancel, false) then
    for r in select * from jsonb_array_elements(public.tour_standings(e.id)) loop
      i := i + 1;
      update public.tournament_players set final_rank = i where edition_id = e.id and player_id = (r->>'id')::uuid;
    end loop;
  end if;
  update public.tournament_editions
     set state = case when coalesce(p_cancel, false) then 'cancelled' else 'finished' end,
         checkin_code = null, finished_at = now()
   where id = e.id;
  perform public.tour_plan(p_tour);
end $$;

-- Eine Partie ansehen (Tore je Satz für den Live-Verlauf); wer das Turnier sehen darf, darf zuschauen
create function public.tour_match_view(p_match uuid, p_code text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare m public.matches; t public.tournaments; tb text;
begin
  select * into m from public.matches where id = p_match;
  if m.edition_id is null then raise exception 'Kein Turnierspiel' using errcode = 'P0001'; end if;
  -- sichtbar wie das Turnier: per Code (Link) oder öffentlich/Mitglied/Teilnehmer/Leitung
  select x.* into t from public.tournaments x join public.tournament_editions e on e.tournament_id = x.id
   where e.id = m.edition_id and x.deleted_at is null and x.code = upper(btrim(coalesce(p_code, '')));
  if t.id is null then
    t := public.tour_find((select tournament_id::text from public.tournament_editions where id = m.edition_id));
  end if;
  if t.id is null then raise exception 'Turnier nicht gefunden' using errcode = 'P0001'; end if;
  select k.name into tb from public.tournament_slots s join public.kicker_tables k on k.id = s.table_id where s.id = m.slot_id;
  return jsonb_build_object(
    'id', m.id, 'state', m.state, 'detail', m.detail, 'mode', m.mode, 'gps', m.goals_per_set, 'stw', m.sets_to_win,
    'started_at', m.started_at, 'finished_at', m.finished_at, 'time_limit', m.time_limit, 'table', tb, 'tournament', t.code,
    'players', (select coalesce(jsonb_agg(jsonb_build_object('player_id', mp.player_id, 'team', mp.team, 'position', mp.position,
                   'nickname', p.nickname, 'kind', p.kind) order by mp.team, mp.position), '[]'::jsonb)
                  from public.match_players mp join public.players p on p.id = mp.player_id where mp.match_id = m.id),
    'sets', (select coalesce(jsonb_agg(jsonb_build_object('set_no', set_no, 'score1', score1, 'score2', score2, 'winner_team', winner_team) order by set_no), '[]'::jsonb)
               from public.match_sets where match_id = m.id),
    'goals', (select coalesce(jsonb_agg(jsonb_build_object('set_no', g.set_no, 'seq', g.seq, 'team', g.team, 'scorer_id', g.scorer_id,
                 'scorer_position', g.scorer_position, 'own_goal', g.own_goal, 't', g.t) order by g.set_no, g.seq), '[]'::jsonb)
                from public.goals g where g.match_id = m.id));
end $$;

-- Ansicht: Rhythmus, Pause, geplante Termine mit eigener Anmeldung
create or replace function public.tour_view(p_ref text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  t public.tournaments; e public.tournament_editions; me uuid := public.my_player_id(); staff boolean; g public.groups;
  rounds int; mine jsonb;
begin
  t := public.tour_find(p_ref);
  if t.id is null then raise exception 'Turnier nicht gefunden' using errcode = 'P0001'; end if;
  staff := me is not null and public.tour_is_staff(t.id);
  select * into g from public.groups where id = t.group_id;
  e := public.tour_live(t.id);
  if e.id is null then
    select * into e from public.tournament_editions where tournament_id = t.id and state = 'finished' order by finished_at desc nulls last limit 1;
  end if;
  if e.id is null then
    select * into e from public.tournament_editions where tournament_id = t.id order by created_at desc limit 1;
  end if;
  select count(*) into rounds from public.tournament_rounds where edition_id = e.id and phase = 'prelim';
  select to_jsonb(tp) - 'edition_id' into mine from public.tournament_players tp where tp.edition_id = e.id and tp.player_id = me;
  return jsonb_build_object(
    'id', t.id, 'name', t.name, 'code', t.code, 'public', t.is_public, 'weekly', t.weekly, 'settings', t.settings,
    'schedule', t.schedule, 'paused_until', t.paused_until, 'ended', t.ended_at is not null,
    'group', jsonb_build_object('id', g.id, 'name', g.name, 'place', coalesce(g.loc_name, g.place), 'city', g.loc_city,
                                'member', me is not null and public.is_group_member(g.id)),
    'staff', staff,
    'lead', (select jsonb_agg(jsonb_build_object('id', p.id, 'nick', p.nickname, 'role', s.role))
               from public.tournament_staff s join public.players p on p.id = s.player_id where s.tournament_id = t.id),
    'tables', (select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name, 'active', tt.active) order by k.name), '[]'::jsonb)
                 from public.tournament_tables tt join public.kicker_tables k on k.id = tt.table_id where tt.tournament_id = t.id),
    'edition', case when e.id is null then null else jsonb_build_object(
        'id', e.id, 'state', e.state, 'starts_at', e.starts_at, 'settings', e.settings, 'rounds', rounds,
        'checkin', case when staff then e.checkin_code end, 'finished_at', e.finished_at) end,
    'upcoming', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'starts_at', x.starts_at, 'state', x.state,
                    'count', (select count(*) from public.tournament_players tp where tp.edition_id = x.id and tp.status in ('registered', 'active')),
                    'mine', (select tp.status from public.tournament_players tp where tp.edition_id = x.id and tp.player_id = me))
                    order by x.starts_at), '[]'::jsonb)
                   from public.tournament_editions x
                  where x.tournament_id = t.id and (x.state = 'signup' or (staff and x.state = 'cancelled' and x.starts_at > now() and x.opened_at is null))
                    and x.id is distinct from e.id),
    'me', case when me is null then null else coalesce(mine, '{}'::jsonb) || jsonb_build_object('id', me) end,
    'players', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'nick', p.nickname, 'status', tp.status,
                                   'in', tp.checked_in_at is not null) order by lower(p.nickname)), '[]'::jsonb)
                  from public.tournament_players tp join public.players p on p.id = tp.player_id
                 where tp.edition_id = e.id and tp.status <> 'out'),
    'slots', (select coalesce(jsonb_agg(jsonb_build_object(
                 'id', s.id, 'round', r.no, 'ord', s.ord, 'state', s.state, 'table', k.name, 'table_id', s.table_id,
                 'match', s.match_id, 't1', jsonb_build_array(s.p1, s.p2), 't2', jsonb_build_array(s.p3, s.p4),
                 'n', jsonb_build_array(n1.nickname, n2.nickname, n3.nickname, n4.nickname),
                 's1', ms.score1, 's2', ms.score2, 'w', ms.winner_team, 'started', m.started_at, 'limit', m.time_limit)
                 order by case s.state when 'playing' then 0 when 'queued' then 1 else 2 end,
                          case when s.state = 'done' then -extract(epoch from m.finished_at) else s.ord end), '[]'::jsonb)
                from public.tournament_slots s
                join public.tournament_rounds r on r.id = s.round_id
                left join public.kicker_tables k on k.id = s.table_id
                left join public.matches m on m.id = s.match_id
                left join public.match_sets ms on ms.match_id = s.match_id and ms.set_no = 1
                join public.players n1 on n1.id = s.p1 join public.players n2 on n2.id = s.p2
                join public.players n3 on n3.id = s.p3 join public.players n4 on n4.id = s.p4
               where s.edition_id = e.id and s.state <> 'void'),
    'byes', (select coalesce(jsonb_agg(jsonb_build_object('round', r.no, 'id', b.player_id, 'nick', p.nickname)), '[]'::jsonb)
               from public.tournament_byes b join public.tournament_rounds r on r.id = b.round_id
               join public.players p on p.id = b.player_id
              where r.edition_id = e.id and r.no = rounds and r.phase = 'prelim'),
    'standings', case when e.id is null then '[]'::jsonb else public.tour_standings(e.id) end
  );
end $$;

-- Liste: nächster Termin je Turnier
create or replace function public.tour_list(p_q text default null, p_group uuid default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x order by x->>'sort'), '[]'::jsonb) from (
    select jsonb_build_object('id', t.id, 'name', t.name, 'code', case when p_group is not null then t.code end,
             'group', g.name, 'place', coalesce(g.loc_name, g.place), 'city', g.loc_city, 'weekly', t.weekly,
             'kind', t.schedule->>'kind', 'paused', t.paused_until is not null, 'ended', t.ended_at is not null,
             'public', t.is_public, 'state', e.state, 'starts_at', e.starts_at,
             'count', (select count(*) from public.tournament_players tp where tp.edition_id = e.id and tp.status in ('registered', 'active')),
             'sort', case when e.state in ('open', 'prelim', 'ko') then '0' when e.state = 'signup' then '1' else '2' end
                     || coalesce(to_char(e.starts_at, 'YYYYMMDDHH24MI'), '9')) as x
      from public.tournaments t
      join public.groups g on g.id = t.group_id
      left join lateral (select * from public.tournament_editions ee where ee.tournament_id = t.id
                          order by (ee.state in ('open', 'prelim', 'ko')) desc, (ee.state = 'signup') desc,
                                   case when ee.state = 'signup' then ee.starts_at end, ee.created_at desc limit 1) e on true
     where t.deleted_at is null
       and case when p_group is not null then t.group_id = p_group and public.is_group_member(p_group)
                else t.is_public and e.state in ('signup', 'open', 'prelim', 'ko')
                     and (coalesce(btrim(p_q), '') = ''
                          or t.name ilike '%' || btrim(p_q) || '%' or g.name ilike '%' || btrim(p_q) || '%'
                          or coalesce(g.loc_name, g.place, '') ilike '%' || btrim(p_q) || '%'
                          or coalesce(g.loc_city, '') ilike '%' || btrim(p_q) || '%') end
     limit 50) z
$$;

-- Meine Turniere: je Turnier der nächste Termin, für den ich angemeldet bin (oder Leitung)
create or replace function public.tour_mine() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(z.j order by z.at nulls last), '[]'::jsonb) from (
    select distinct on (t.id) jsonb_build_object('id', t.id, 'name', t.name, 'edition', e.id, 'state', e.state, 'starts_at', e.starts_at,
             'status', tp.status, 'staff', s.player_id is not null) as j, e.starts_at as at
      from public.tournaments t
      join public.tournament_editions e on e.tournament_id = t.id and e.state in ('signup', 'open', 'prelim', 'ko')
      left join public.tournament_players tp on tp.edition_id = e.id and tp.player_id = public.my_player_id()
      left join public.tournament_staff s on s.tournament_id = t.id and s.player_id = public.my_player_id()
     where t.deleted_at is null and (tp.player_id is not null and tp.status in ('registered', 'waitlist', 'active') or s.player_id is not null)
     order by t.id, (e.state in ('open', 'prelim', 'ko')) desc, (tp.player_id is not null) desc, e.starts_at) z
$$;

do $$ declare f text; begin
  foreach f in array array['tour_at(date,text)', 'tour_plan(uuid)', 'tour_sched(jsonb,timestamptz)'] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'tour_create(uuid,text,jsonb,uuid[],boolean,jsonb,timestamptz)', 'tour_update(uuid,text,jsonb,uuid[],boolean,jsonb,timestamptz)',
    'tour_edition(uuid,text,timestamptz)', 'tour_edition_add(uuid,timestamptz)', 'tour_series(uuid,text,timestamptz)',
    'tour_register(text,uuid)', 'tour_leave(uuid,uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  execute 'revoke execute on function public.tour_match_view(uuid,text) from public';
  execute 'grant execute on function public.tour_match_view(uuid,text) to anon, authenticated';
end $$;

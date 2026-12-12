-- Turnier, Stufe 1 (Entwurf claude/turnier-entwurf-2026-12-12.md):
-- * Turnier (Serie) gehört zu einer Gruppe, jede/r aus der Gruppe darf anlegen. Ausgaben (Termine) mit eigenen
--   Teilnehmern, Runden und Tabelle; wöchentliche Turniere bekommen nach dem Ende automatisch die nächste Ausgabe.
-- * Anmelden per dauerhaftem Code (Link), Einchecken per Code, der erst beim Öffnen der Ausgabe entsteht.
-- * Vorrunde Monster-DYP: Runde = jeder aktive Spieler eine Partie; Partien stehen in einer Warteschlange und
--   werden auf freie Turniertische verteilt. Freilose bei Rest. Wertung Sieg 2 / Unentschieden 1 / Niederlage 0,
--   Freilos 1, verpasste Runden beim Späteinstieg je 1.
-- * Turnierspiele sind normale Spiele (Zählen pro Person), gelten nach Spielende sofort als bestätigt und zählen
--   für die Elo (category 'ranked').
-- * Lesen nur über RPCs (Tabellen ohne Policies). tour_view/tour_list auch ohne Konto (Zuschauen).

-- ---------- Tabellen ----------
create table public.tournaments (
  id          uuid primary key default gen_random_uuid(),
  group_id    uuid not null references public.groups(id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 3 and 40),
  is_public   boolean not null default false,
  code        text not null unique default public.gen_code(8, 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'),
  weekly      boolean not null default false,
  settings    jsonb not null default '{}'::jsonb,
  created_by  uuid references public.players(id) on delete set null,
  created_at  timestamptz not null default now(),
  deleted_at  timestamptz
);

create table public.tournament_editions (
  id            uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  starts_at     timestamptz,
  state         text not null default 'signup'
                check (state in ('signup', 'open', 'prelim', 'ko', 'finished', 'cancelled')),
  checkin_code  text unique,
  settings      jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now(),
  opened_at     timestamptz,
  finished_at   timestamptz
);
create unique index tournament_editions_one_live on public.tournament_editions (tournament_id)
  where state in ('signup', 'open', 'prelim', 'ko');

create table public.tournament_staff (
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  player_id     uuid not null references public.players(id) on delete cascade,
  role          text not null check (role in ('lead', 'co')),
  primary key (tournament_id, player_id)
);

create table public.tournament_tables (
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  table_id      uuid not null references public.kicker_tables(id) on delete cascade,
  active        boolean not null default true,
  primary key (tournament_id, table_id)
);

create table public.tournament_players (
  edition_id    uuid not null references public.tournament_editions(id) on delete cascade,
  player_id     uuid not null references public.players(id) on delete cascade,
  status        text not null default 'registered'
                check (status in ('registered', 'waitlist', 'active', 'left', 'out')),
  registered_at timestamptz not null default now(),
  checked_in_at timestamptz,
  bonus         smallint not null default 0,     -- verpasste Runden beim Späteinstieg (je 1 Punkt)
  final_rank    smallint,
  primary key (edition_id, player_id)
);

create table public.tournament_rounds (
  id         uuid primary key default gen_random_uuid(),
  edition_id uuid not null references public.tournament_editions(id) on delete cascade,
  phase      text not null default 'prelim' check (phase in ('prelim', 'ko')),
  no         smallint not null,
  created_at timestamptz not null default now(),
  unique (edition_id, phase, no)
);

create table public.tournament_byes (
  round_id  uuid not null references public.tournament_rounds(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  primary key (round_id, player_id)
);

create table public.tournament_slots (
  id         uuid primary key default gen_random_uuid(),
  edition_id uuid not null references public.tournament_editions(id) on delete cascade,
  round_id   uuid not null references public.tournament_rounds(id) on delete cascade,
  ord        int not null,
  p1 uuid not null, p2 uuid not null,   -- Team 1
  p3 uuid not null, p4 uuid not null,   -- Team 2
  state      text not null default 'queued' check (state in ('queued', 'playing', 'done', 'void')),
  table_id   uuid references public.kicker_tables(id) on delete set null,
  match_id   uuid references public.matches(id) on delete set null,
  created_at timestamptz not null default now()
);
create index tournament_slots_edition on public.tournament_slots (edition_id, state, ord);

alter table public.matches add column edition_id uuid references public.tournament_editions(id) on delete set null;
alter table public.matches add column slot_id uuid;
alter table public.matches add column time_limit smallint check (time_limit is null or time_limit between 1 and 60);
create index matches_edition on public.matches (edition_id) where edition_id is not null;

do $$ declare t text; begin
  foreach t in array array['tournaments','tournament_editions','tournament_staff','tournament_tables',
                           'tournament_players','tournament_rounds','tournament_byes','tournament_slots'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
  end loop;
end $$;

-- ---------- Hilfsfunktionen ----------
-- Standardregeln, überschrieben durch die gespeicherten
create function public.tour_settings(p jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'gps',      least(greatest(coalesce((p->>'gps')::int, 7), 1), 20),
    'time',     case when coalesce((p->>'time')::int, 0) between 1 and 60 then (p->>'time')::int end,
    'draw',     coalesce((p->>'draw')::boolean, true),
    'ko_gps',   least(greatest(coalesce((p->>'ko_gps')::int, 7), 1), 20),
    'ko_stw',   least(greatest(coalesce((p->>'ko_stw')::int, 1), 1), 3),
    'final_stw',least(greatest(coalesce((p->>'final_stw')::int, 2), 1), 3),
    'third',    coalesce((p->>'third')::boolean, false),
    'max',      least(greatest(coalesce((p->>'max')::int, 60), 4), 60))
$$;

create function public.tour_live(p_tour uuid) returns public.tournament_editions
language sql stable security definer set search_path = '' as $$
  select * from public.tournament_editions
   where tournament_id = p_tour and state in ('signup', 'open', 'prelim', 'ko')
   order by created_at desc limit 1
$$;

create function public.tour_is_staff(p_tour uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.tournament_staff where tournament_id = p_tour and player_id = public.my_player_id())
      or exists (select 1 from public.tournaments t where t.id = p_tour and public.is_group_admin(t.group_id))
$$;

create function public.tour_need_staff(p_tour uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.tour_is_staff(p_tour) then
    raise exception 'Nur die Turnierleitung darf das' using errcode = '42501';
  end if;
end $$;

-- Spielt jemand gerade in einer laufenden Turnier-Ausgabe?
create function public.tour_busy(p_player uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select tp.edition_id from public.tournament_players tp
    join public.tournament_editions e on e.id = tp.edition_id
   where tp.player_id = p_player and tp.status = 'active' and e.state in ('open', 'prelim', 'ko')
   limit 1
$$;

-- Bisherige Paarungen einer Ausgabe (für die Auslosung): Partner zählen schwer, Gegner leicht
create function public.tour_pair_cost(p_edition uuid, a uuid, b uuid, p_partner boolean) returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int * case when p_partner then 10 else 1 end
    from public.tournament_slots s
   where s.edition_id = p_edition and s.state <> 'void' and (
     case when p_partner then
       (s.p1 = a and s.p2 = b) or (s.p1 = b and s.p2 = a) or (s.p3 = a and s.p4 = b) or (s.p3 = b and s.p4 = a)
     else
       (a in (s.p1, s.p2) and b in (s.p3, s.p4)) or (a in (s.p3, s.p4) and b in (s.p1, s.p2))
     end)
$$;

-- Vier Spieler bestmöglich auf zwei Teams aufteilen; liefert [t1a, t1b, t2a, t2b, kosten]
create function public.tour_split(p_edition uuid, x uuid[]) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare best int := null; c int; r jsonb; s int[][] := array[[1,2,3,4],[1,3,2,4],[1,4,2,3]]; i int;
begin
  for i in 1..3 loop
    c := public.tour_pair_cost(p_edition, x[s[i][1]], x[s[i][2]], true) + public.tour_pair_cost(p_edition, x[s[i][3]], x[s[i][4]], true)
       + public.tour_pair_cost(p_edition, x[s[i][1]], x[s[i][3]], false) + public.tour_pair_cost(p_edition, x[s[i][1]], x[s[i][4]], false)
       + public.tour_pair_cost(p_edition, x[s[i][2]], x[s[i][3]], false) + public.tour_pair_cost(p_edition, x[s[i][2]], x[s[i][4]], false);
    if best is null or c < best then
      best := c;
      r := jsonb_build_array(x[s[i][1]], x[s[i][2]], x[s[i][3]], x[s[i][4]], c);
    end if;
  end loop;
  return r;
end $$;

-- Spieler zufällig in Vierer teilen; mehrere Versuche, der mit den wenigsten Wiederholungen gewinnt
create function public.tour_draw(p_edition uuid, p_round uuid, p_players uuid[], p_ord int) returns int
language plpgsql security definer set search_path = '' as $$
declare
  tries int := 40; t int; arr uuid[]; i int; sp jsonb; cost int; best int := null; plan jsonb; bestplan jsonb; n int;
begin
  n := coalesce(array_length(p_players, 1), 0) / 4 * 4;
  if n = 0 then return p_ord; end if;
  for t in 1..tries loop
    select array_agg(x order by random()) into arr from unnest(p_players[1:n]) x;
    cost := 0; plan := '[]'::jsonb;
    for i in 0..(n / 4 - 1) loop
      sp := public.tour_split(p_edition, arr[i*4+1:i*4+4]);
      cost := cost + (sp->>4)::int;
      plan := plan || jsonb_build_array(sp);
    end loop;
    if best is null or cost < best then best := cost; bestplan := plan; end if;
    exit when best = 0;
  end loop;
  for i in 0..jsonb_array_length(bestplan) - 1 loop
    p_ord := p_ord + 1;
    insert into public.tournament_slots (edition_id, round_id, ord, p1, p2, p3, p4)
    values (p_edition, p_round, p_ord, (bestplan->i->>0)::uuid, (bestplan->i->>1)::uuid,
            (bestplan->i->>2)::uuid, (bestplan->i->>3)::uuid);
  end loop;
  return p_ord;
end $$;

-- Freie Tische mit wartenden Partien belegen
create function public.tour_dispatch(p_edition uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare
  e public.tournament_editions; tr public.tournaments; tb record; s public.tournament_slots; mid uuid; n int := 0; st jsonb;
begin
  select * into e from public.tournament_editions where id = p_edition for update;
  if e.state not in ('prelim', 'ko') then return 0; end if;
  select * into tr from public.tournaments where id = e.tournament_id;
  st := public.tour_settings(e.settings);
  for tb in
    select k.id, k.name from public.tournament_tables tt join public.kicker_tables k on k.id = tt.table_id
     where tt.tournament_id = tr.id and tt.active
       and not exists (select 1 from public.tournament_slots x where x.edition_id = p_edition and x.state = 'playing' and x.table_id = k.id)
     order by k.name, k.id
  loop
    select q.* into s from public.tournament_slots q
     where q.edition_id = p_edition and q.state = 'queued'
       and not exists (
         select 1 from public.tournament_slots b
          where b.edition_id = p_edition and b.state = 'playing'
            and (b.p1 in (q.p1, q.p2, q.p3, q.p4) or b.p2 in (q.p1, q.p2, q.p3, q.p4)
              or b.p3 in (q.p1, q.p2, q.p3, q.p4) or b.p4 in (q.p1, q.p2, q.p3, q.p4)))
       and (select count(*) from public.tournament_players tp
             where tp.edition_id = p_edition and tp.status = 'active' and tp.player_id in (q.p1, q.p2, q.p3, q.p4)) = 4
     order by q.ord
     limit 1;
    exit when s.id is null;

    insert into public.matches (host_id, mode, detail, goals_per_set, sets_to_win, state, join_code, category,
                                group_id, edition_id, slot_id, time_limit)
    values (s.p1, 'double', 'full', (st->>'gps')::smallint, 1, 'lobby', null, 'ranked',
            tr.group_id, p_edition, s.id, (st->>'time')::smallint)
    returning id into mid;
    insert into public.match_players (match_id, player_id, team, position, is_host, device) values
      (mid, s.p1, 1, 'off', true, 'own'), (mid, s.p2, 1, 'def', false, 'own'),
      (mid, s.p3, 2, 'off', false, 'own'), (mid, s.p4, 2, 'def', false, 'own');
    update public.matches set state = 'running', started_at = now() where id = mid;
    insert into public.match_sets (match_id, set_no, started_at) values (mid, 1, now()) on conflict do nothing;
    update public.tournament_slots set state = 'playing', table_id = tb.id, match_id = mid where id = s.id;
    n := n + 1;
    s := null;
  end loop;
  return n;
end $$;

-- Wartende Partien neu mischen, wenn jemand nicht mehr da ist (Ich gehe, auschecken, entfernen).
-- Betroffen: wartende Partien mit der Person und noch torlose laufende Partien mit ihr.
create function public.tour_reshuffle(p_edition uuid, p_player uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r record; pool uuid[]; o int;
begin
  perform set_config('kt.tour', '1', true);
  -- laufende Partie ohne Tor abbrechen und zurück in die Schlange
  for r in select s.* from public.tournament_slots s
            where s.edition_id = p_edition and s.state = 'playing' and p_player in (s.p1, s.p2, s.p3, s.p4) loop
    if not exists (select 1 from public.goals g where g.match_id = r.match_id) then
      update public.matches set state = 'cancelled', join_code = null where id = r.match_id;
      update public.tournament_slots set state = 'queued', table_id = null, match_id = null where id = r.id;
    end if;
  end loop;
  -- je Runde: Mitspieler der betroffenen Partien neu auslosen (mit den Freilosen dieser Runde)
  for r in select distinct s.round_id, min(s.ord) as o from public.tournament_slots s
            where s.edition_id = p_edition and s.state = 'queued' and p_player in (s.p1, s.p2, s.p3, s.p4)
            group by s.round_id loop
    select array_agg(distinct x) into pool from (
      select unnest(array[s.p1, s.p2, s.p3, s.p4]) as x from public.tournament_slots s
       where s.round_id = r.round_id and s.state = 'queued' and p_player in (s.p1, s.p2, s.p3, s.p4)
      union select b.player_id from public.tournament_byes b where b.round_id = r.round_id) z
     where x <> p_player
       and exists (select 1 from public.tournament_players tp where tp.edition_id = p_edition and tp.player_id = x and tp.status = 'active');
    update public.tournament_slots set state = 'void'
     where round_id = r.round_id and state = 'queued' and p_player in (p1, p2, p3, p4);
    delete from public.tournament_byes where round_id = r.round_id;
    select array_agg(x order by random()) into pool from unnest(pool) x;
    o := public.tour_draw(p_edition, r.round_id, pool, (select max(ord) from public.tournament_slots where edition_id = p_edition));
    -- wer übrig bleibt, hat in dieser Runde ein Freilos
    insert into public.tournament_byes (round_id, player_id)
      select r.round_id, x from unnest(pool) x
       where not exists (select 1 from public.tournament_slots s where s.round_id = r.round_id and s.state <> 'void'
                           and x in (s.p1, s.p2, s.p3, s.p4))
      on conflict do nothing;
  end loop;
  perform public.tour_dispatch(p_edition);
end $$;

-- Tabelle der Vorrunde
create function public.tour_standings(p_edition uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  with res as (
    select s.id, s.p1, s.p2, s.p3, s.p4, ms.score1 as g1, ms.score2 as g2, ms.winner_team as w
      from public.tournament_slots s
      join public.tournament_rounds r on r.id = s.round_id and r.phase = 'prelim'
      join public.matches m on m.id = s.match_id and m.state in ('finished', 'confirmed')
      join public.match_sets ms on ms.match_id = m.id and ms.set_no = 1
     where s.edition_id = p_edition and s.state = 'done'
  ), per as (
    select x.pid, x.team, res.* from res
      cross join lateral (values (res.p1, 1), (res.p2, 1), (res.p3, 2), (res.p4, 2)) as x(pid, team)
  ), base as (
    select tp.player_id, p.nickname, tp.status, tp.bonus,
           (select count(*) from public.tournament_byes b join public.tournament_rounds r on r.id = b.round_id
             where r.edition_id = p_edition and b.player_id = tp.player_id) as byes,
           count(per.id) as games,
           count(*) filter (where per.w = per.team) as w,
           count(*) filter (where per.w = 0) as d,
           count(*) filter (where per.w is not null and per.w <> 0 and per.w <> per.team) as l,
           coalesce(sum(case when per.team = 1 then per.g1 - per.g2 else per.g2 - per.g1 end), 0) as gd
      from public.tournament_players tp
      join public.players p on p.id = tp.player_id
      left join per on per.pid = tp.player_id
     where tp.edition_id = p_edition and tp.status in ('active', 'left')
     group by tp.player_id, p.nickname, tp.status, tp.bonus
  ), pts as (
    select b.*, (2 * b.w + b.d + b.byes + b.bonus)::int as pts from base b
  ), bh as (
    select per.pid, avg(o.pts)::numeric(6,2) as bh
      from per join pts o on o.player_id in (case when per.team = 1 then per.p3 else per.p1 end,
                                             case when per.team = 1 then per.p4 else per.p2 end)
     group by per.pid
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', pts.player_id, 'nick', pts.nickname, 'status', pts.status, 'pts', pts.pts, 'games', pts.games,
           'w', pts.w, 'd', pts.d, 'l', pts.l, 'gd', pts.gd, 'byes', pts.byes + pts.bonus, 'bh', coalesce(bh.bh, 0))
         order by pts.pts desc, pts.gd desc, coalesce(bh.bh, 0) desc, pts.w desc, lower(pts.nickname)), '[]'::jsonb)
    from pts left join bh on bh.pid = pts.player_id
$$;

-- ---------- Anlegen / Bearbeiten ----------
create function public.tour_set_tables(p_tour uuid, p_group uuid, p_tables uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from unnest(coalesce(p_tables, '{}')) x
              where not exists (select 1 from public.kicker_tables k where k.id = x and k.group_id = p_group)) then
    raise exception 'Nur Tische dieser Gruppe' using errcode = 'P0001';
  end if;
  update public.tournament_tables set active = false where tournament_id = p_tour and not (table_id = any(coalesce(p_tables, '{}')));
  insert into public.tournament_tables (tournament_id, table_id, active)
    select p_tour, x, true from unnest(coalesce(p_tables, '{}')) x
  on conflict (tournament_id, table_id) do update set active = true;
end $$;

create function public.tour_create(p_group uuid, p_name text, p_settings jsonb, p_tables uuid[],
                                   p_public boolean, p_weekly boolean, p_starts_at timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := public.my_player_id(); t public.tournaments; st jsonb := public.tour_settings(p_settings);
begin
  if me is null or not public.is_group_member(p_group) then
    raise exception 'Turniere legt an, wer in der Gruppe ist' using errcode = '42501';
  end if;
  if (select count(*) from public.tournaments where created_by = me and created_at > now() - interval '1 day') >= 10 then
    raise exception 'Zu viele neue Turniere heute' using errcode = 'P0001';
  end if;
  insert into public.tournaments (group_id, name, is_public, weekly, settings, created_by)
  values (p_group, btrim(p_name), coalesce(p_public, false), coalesce(p_weekly, false), st, me)
  returning * into t;
  insert into public.tournament_staff values (t.id, me, 'lead');
  perform public.tour_set_tables(t.id, p_group, p_tables);
  insert into public.tournament_editions (tournament_id, starts_at, settings) values (t.id, p_starts_at, st);
  return jsonb_build_object('id', t.id, 'code', t.code);
end $$;

create function public.tour_update(p_tour uuid, p_name text, p_settings jsonb, p_tables uuid[],
                                   p_public boolean, p_weekly boolean, p_starts_at timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare t public.tournaments; st jsonb := public.tour_settings(p_settings); e public.tournament_editions;
begin
  perform public.tour_need_staff(p_tour);
  select * into t from public.tournaments where id = p_tour and deleted_at is null;
  if t.id is null then raise exception 'Turnier nicht gefunden' using errcode = 'P0001'; end if;
  update public.tournaments set name = btrim(p_name), settings = st, is_public = coalesce(p_public, false),
         weekly = coalesce(p_weekly, false) where id = p_tour;
  perform public.tour_set_tables(p_tour, t.group_id, p_tables);
  e := public.tour_live(p_tour);
  if e.id is not null then
    -- gilt für die nächsten Partien; Termin nur vor dem Öffnen änderbar
    update public.tournament_editions set settings = st,
           starts_at = case when state = 'signup' then p_starts_at else starts_at end
     where id = e.id;
    perform public.tour_dispatch(e.id);
  else
    insert into public.tournament_editions (tournament_id, starts_at, settings) values (p_tour, p_starts_at, st);
  end if;
end $$;

create function public.tour_delete(p_tour uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare e public.tournament_editions;
begin
  perform public.tour_need_staff(p_tour);
  e := public.tour_live(p_tour);
  if e.state in ('prelim', 'ko') then
    raise exception 'Das Turnier läuft. Beende es zuerst.' using errcode = 'P0001';
  end if;
  update public.tournament_editions set state = 'cancelled', checkin_code = null, finished_at = now() where id = e.id;
  update public.tournaments set deleted_at = now() where id = p_tour;
end $$;

-- Co-Leitung ernennen / entfernen
create function public.tour_staff(p_tour uuid, p_player uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.tour_need_staff(p_tour);
  if p_on then
    if not exists (select 1 from public.players where id = p_player and kind = 'account' and deleted_at is null) then
      raise exception 'Nur Spieler mit Konto' using errcode = 'P0001';
    end if;
    insert into public.tournament_staff values (p_tour, p_player, 'co') on conflict do nothing;
  else
    delete from public.tournament_staff where tournament_id = p_tour and player_id = p_player and role = 'co';
  end if;
end $$;

-- ---------- Ansehen ----------
create function public.tour_find(p_ref text) returns public.tournaments
language plpgsql stable security definer set search_path = '' as $$
declare t public.tournaments; me uuid := public.my_player_id();
begin
  select * into t from public.tournaments where code = upper(btrim(coalesce(p_ref, ''))) and deleted_at is null;
  if t.id is not null then return t; end if;
  if coalesce(p_ref, '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return null; end if;
  select * into t from public.tournaments x
   where (x.id = p_ref::uuid or x.id = (select tournament_id from public.tournament_editions where id = p_ref::uuid))
     and x.deleted_at is null
     and (x.is_public or public.is_group_member(x.group_id)
          or exists (select 1 from public.tournament_staff s where s.tournament_id = x.id and s.player_id = me)
          or exists (select 1 from public.tournament_players tp join public.tournament_editions e on e.id = tp.edition_id
                      where e.tournament_id = x.id and tp.player_id = me));
  return t;
end $$;

-- Verpasste Runden (weder Partie noch Freilos) – je 1 Punkt
create function public.tour_missed(p_edition uuid, p_player uuid) returns smallint
language sql stable security definer set search_path = '' as $$
  select count(*)::smallint from public.tournament_rounds r
   where r.edition_id = p_edition and r.phase = 'prelim'
     and not exists (select 1 from public.tournament_slots s where s.round_id = r.id and s.state <> 'void'
                       and p_player in (s.p1, s.p2, s.p3, s.p4))
     and not exists (select 1 from public.tournament_byes b where b.round_id = r.id and b.player_id = p_player)
$$;

create function public.tour_view(p_ref text) returns jsonb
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
    select * into e from public.tournament_editions where tournament_id = t.id order by created_at desc limit 1;
  end if;
  select count(*) into rounds from public.tournament_rounds where edition_id = e.id and phase = 'prelim';
  select to_jsonb(tp) - 'edition_id' into mine from public.tournament_players tp where tp.edition_id = e.id and tp.player_id = me;
  return jsonb_build_object(
    'id', t.id, 'name', t.name, 'code', t.code, 'public', t.is_public, 'weekly', t.weekly, 'settings', t.settings,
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
                 order by case s.state when 'playing' then 0 when 'queued' then 1 else 2 end, s.ord), '[]'::jsonb)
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

-- Öffentliche Turniere (Suche) bzw. Turniere einer Gruppe
create function public.tour_list(p_q text default null, p_group uuid default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x order by x->>'sort'), '[]'::jsonb) from (
    select jsonb_build_object('id', t.id, 'name', t.name, 'code', case when p_group is not null then t.code end,
             'group', g.name, 'place', coalesce(g.loc_name, g.place), 'city', g.loc_city, 'weekly', t.weekly,
             'public', t.is_public, 'state', e.state, 'starts_at', e.starts_at,
             'count', (select count(*) from public.tournament_players tp where tp.edition_id = e.id and tp.status in ('registered', 'active')),
             'sort', case when e.state in ('open', 'prelim', 'ko') then '0' else '1' end || coalesce(to_char(e.starts_at, 'YYYYMMDDHH24MI'), '9')) as x
      from public.tournaments t
      join public.groups g on g.id = t.group_id
      left join lateral (select * from public.tournament_editions ee where ee.tournament_id = t.id
                          order by (ee.state in ('signup', 'open', 'prelim', 'ko')) desc, ee.created_at desc limit 1) e on true
     where t.deleted_at is null
       and case when p_group is not null then t.group_id = p_group and public.is_group_member(p_group)
                else t.is_public and e.state in ('signup', 'open', 'prelim', 'ko')
                     and (coalesce(btrim(p_q), '') = ''
                          or t.name ilike '%' || btrim(p_q) || '%' or g.name ilike '%' || btrim(p_q) || '%'
                          or coalesce(g.loc_name, g.place, '') ilike '%' || btrim(p_q) || '%'
                          or coalesce(g.loc_city, '') ilike '%' || btrim(p_q) || '%') end
     limit 50) z
$$;

-- Meine Turniere (angemeldet, Leitung) – für Spielmenü und „Weiter zum Turnier“
create function public.tour_mine() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'edition', e.id, 'state', e.state, 'starts_at', e.starts_at,
           'status', tp.status, 'staff', s.player_id is not null) order by e.starts_at nulls last), '[]'::jsonb)
    from public.tournaments t
    join public.tournament_editions e on e.tournament_id = t.id and e.state in ('signup', 'open', 'prelim', 'ko')
    left join public.tournament_players tp on tp.edition_id = e.id and tp.player_id = public.my_player_id()
    left join public.tournament_staff s on s.tournament_id = t.id and s.player_id = public.my_player_id()
   where t.deleted_at is null and (tp.player_id is not null and tp.status in ('registered', 'waitlist', 'active') or s.player_id is not null)
$$;

-- ---------- Teilnehmen ----------
create function public.tour_register(p_code text) returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.my_player_id(); t public.tournaments; e public.tournament_editions; n int; st text;
begin
  if me is null or not exists (select 1 from public.players where id = me and kind = 'account') then
    raise exception 'Zum Anmelden brauchst du ein Konto' using errcode = '42501';
  end if;
  select * into t from public.tournaments where code = upper(btrim(p_code)) and deleted_at is null;
  if t.id is null then raise exception 'Turnier nicht gefunden' using errcode = 'P0001'; end if;
  e := public.tour_live(t.id);
  if e.id is null or e.state = 'ko' then raise exception 'Anmeldung ist geschlossen' using errcode = 'P0001'; end if;
  select status into st from public.tournament_players where edition_id = e.id and player_id = me;
  if st in ('registered', 'waitlist', 'active') then return st; end if;
  if st = 'out' then raise exception 'Die Turnierleitung hat dich herausgenommen' using errcode = 'P0001'; end if;
  select count(*) into n from public.tournament_players where edition_id = e.id and status in ('registered', 'active');
  st := case when n >= (public.tour_settings(e.settings)->>'max')::int then 'waitlist' else 'registered' end;
  insert into public.tournament_players (edition_id, player_id, status) values (e.id, me, st)
  on conflict (edition_id, player_id) do update set status = excluded.status, registered_at = now(), checked_in_at = null;
  return st;
end $$;

-- Selbst abmelden / „Ich gehe“
create function public.tour_leave(p_tour uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.my_player_id(); e public.tournament_editions; st text;
begin
  e := public.tour_live(p_tour);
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

create function public.tour_waitlist_fill(p_edition uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare e public.tournament_editions; free int;
begin
  select * into e from public.tournament_editions where id = p_edition;
  free := (public.tour_settings(e.settings)->>'max')::int
        - (select count(*) from public.tournament_players where edition_id = p_edition and status in ('registered', 'active'));
  if free > 0 then
    update public.tournament_players set status = 'registered'
     where edition_id = p_edition and player_id in (
       select player_id from public.tournament_players where edition_id = p_edition and status = 'waitlist'
        order by registered_at limit free);
  end if;
end $$;

-- Leitung: Ausgabe öffnen → Check-in-Code entsteht
create function public.tour_open(p_tour uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare e public.tournament_editions; c text;
begin
  perform public.tour_need_staff(p_tour);
  e := public.tour_live(p_tour);
  if e.id is null then raise exception 'Kein Termin angelegt' using errcode = 'P0001'; end if;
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

-- Einchecken vor Ort (meldet auch gleich an)
create function public.tour_checkin(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.my_player_id(); e public.tournament_editions; st text; n int; busy uuid;
begin
  if me is null or not exists (select 1 from public.players where id = me and kind = 'account') then
    raise exception 'Zum Mitspielen brauchst du ein Konto' using errcode = '42501';
  end if;
  select * into e from public.tournament_editions where checkin_code = upper(btrim(p_code)) and state in ('open', 'prelim');
  if e.id is null then raise exception 'Dieser Check-in-Code gilt nicht (mehr)' using errcode = 'P0001'; end if;
  busy := public.tour_busy(me);
  if busy is not null and busy <> e.id then raise exception 'Du spielst schon in einem anderen Turnier' using errcode = 'P0001'; end if;
  if exists (select 1 from public.match_players mp join public.matches m on m.id = mp.match_id
              where mp.player_id = me and m.state = 'running' and m.edition_id is null) then
    raise exception 'Beende zuerst dein laufendes Spiel' using errcode = 'P0001';
  end if;
  select status into st from public.tournament_players where edition_id = e.id and player_id = me for update;
  if st = 'out' then raise exception 'Die Turnierleitung hat dich herausgenommen' using errcode = 'P0001'; end if;
  if st is distinct from 'active' then
    select count(*) into n from public.tournament_players where edition_id = e.id and status = 'active';
    if n >= (public.tour_settings(e.settings)->>'max')::int then
      raise exception 'Das Turnier ist voll' using errcode = 'P0001';
    end if;
    insert into public.tournament_players (edition_id, player_id, status, checked_in_at, bonus)
    values (e.id, me, 'active', now(), public.tour_missed(e.id, me))
    on conflict (edition_id, player_id) do update set status = 'active', checked_in_at = now(),
      bonus = public.tour_missed(e.id, me);
  end if;
  perform public.lobby_leave_others(null);
  return jsonb_build_object('tournament', e.tournament_id, 'edition', e.id);
end $$;

-- Leitung: Teilnehmer einchecken, auschecken, herausnehmen, wieder zulassen
create function public.tour_player(p_tour uuid, p_player uuid, p_action text) returns void
language plpgsql security definer set search_path = '' as $$
declare e public.tournament_editions; st text;
begin
  perform public.tour_need_staff(p_tour);
  e := public.tour_live(p_tour);
  if e.id is null then raise exception 'Kein laufender Termin' using errcode = 'P0001'; end if;
  select status into st from public.tournament_players where edition_id = e.id and player_id = p_player for update;
  if st is null then raise exception 'Nicht angemeldet' using errcode = 'P0001'; end if;
  if p_action = 'checkin' then
    if e.state not in ('open', 'prelim') then raise exception 'Einchecken geht erst nach dem Öffnen' using errcode = 'P0001'; end if;
    update public.tournament_players set status = 'active', checked_in_at = now(), bonus = public.tour_missed(e.id, p_player)
     where edition_id = e.id and player_id = p_player;
  elsif p_action in ('checkout', 'remove') then
    update public.tournament_players
       set status = case when p_action = 'remove' then 'out'
                         when exists (select 1 from public.tournament_slots s where s.edition_id = e.id and s.state = 'done'
                                        and p_player in (s.p1, s.p2, s.p3, s.p4)) then 'left'
                         else 'registered' end
     where edition_id = e.id and player_id = p_player;
    perform public.tour_reshuffle(e.id, p_player);
    perform public.tour_waitlist_fill(e.id);
  elsif p_action = 'readmit' then
    update public.tournament_players set status = 'registered' where edition_id = e.id and player_id = p_player and status = 'out';
  else
    raise exception 'Unbekannte Aktion' using errcode = 'P0001';
  end if;
end $$;

-- ---------- Vorrunde ----------
create function public.tour_round(p_tour uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  e public.tournament_editions; rid uuid; rno smallint; act uuid[]; byes uuid[]; nb int; o int;
begin
  perform public.tour_need_staff(p_tour);
  e := public.tour_live(p_tour);
  if e.id is null or e.state not in ('open', 'prelim') then
    raise exception 'Die Vorrunde ist vorbei oder das Turnier ist noch nicht geöffnet' using errcode = 'P0001';
  end if;
  select array_agg(player_id) into act from public.tournament_players where edition_id = e.id and status = 'active';
  if coalesce(array_length(act, 1), 0) < 4 then
    raise exception 'Es braucht mindestens 4 eingecheckte Spieler' using errcode = 'P0001';
  end if;
  select coalesce(max(r.no), 0) + 1 into rno from public.tournament_rounds r where r.edition_id = e.id and r.phase = 'prelim';
  insert into public.tournament_rounds (edition_id, phase, no) values (e.id, 'prelim', rno) returning id into rid;
  if e.state = 'open' then update public.tournament_editions set state = 'prelim' where id = e.id; end if;

  -- Freilose: wer bisher die wenigsten hatte, nie zweimal hintereinander, sonst Zufall
  nb := array_length(act, 1) % 4;
  select array_agg(x) into byes from (
    select x from unnest(act) x
     order by (select count(*) from public.tournament_byes b join public.tournament_rounds r on r.id = b.round_id
                where r.edition_id = e.id and b.player_id = x),
              exists (select 1 from public.tournament_byes b join public.tournament_rounds r on r.id = b.round_id
                       where r.edition_id = e.id and r.no = rno - 1 and r.phase = 'prelim' and b.player_id = x),
              random()
     limit nb) z;
  insert into public.tournament_byes (round_id, player_id) select rid, x from unnest(coalesce(byes, '{}')) x;
  select coalesce(max(ord), 0) into o from public.tournament_slots where edition_id = e.id;
  o := public.tour_draw(e.id, rid, array(select x from unnest(act) x where not (x = any(coalesce(byes, '{}')))), o);
  perform public.tour_dispatch(e.id);
  return jsonb_build_object('round', rno, 'games', (select count(*) from public.tournament_slots where round_id = rid),
                            'byes', coalesce(array_length(byes, 1), 0));
end $$;

-- „Kurz weg“: eigene nächste Partie ans Ende der Schlange
create function public.tour_away(p_tour uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.my_player_id(); e public.tournament_editions; s uuid; o int;
begin
  e := public.tour_live(p_tour);
  select q.id into s from public.tournament_slots q
   where q.edition_id = e.id and q.state = 'queued' and me in (q.p1, q.p2, q.p3, q.p4)
   order by q.ord limit 1;
  if s is null then raise exception 'Du hast gerade keine wartende Partie' using errcode = 'P0001'; end if;
  select max(ord) + 1 into o from public.tournament_slots where edition_id = e.id;
  -- ans Ende der ganzen Schlange (auch hinter spätere Runden)
  update public.tournament_slots set ord = o where id = s;
  perform public.tour_dispatch(e.id);
  return o;
end $$;

-- Leitung: Tisch für das Turnier an/aus (laufende Partie dort geht zurück in die Schlange, wenn noch 0:0)
create function public.tour_table(p_tour uuid, p_table uuid, p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare e public.tournament_editions; s public.tournament_slots;
begin
  perform public.tour_need_staff(p_tour);
  perform set_config('kt.tour', '1', true);
  update public.tournament_tables set active = p_active where tournament_id = p_tour and table_id = p_table;
  if not found then raise exception 'Tisch gehört nicht zum Turnier' using errcode = 'P0001'; end if;
  e := public.tour_live(p_tour);
  if e.id is null then return; end if;
  if not p_active then
    select * into s from public.tournament_slots where edition_id = e.id and state = 'playing' and table_id = p_table;
    if s.id is not null and not exists (select 1 from public.goals where match_id = s.match_id) then
      update public.matches set state = 'cancelled' where id = s.match_id;
      update public.tournament_slots set state = 'queued', table_id = null, match_id = null where id = s.id;
    end if;
  end if;
  perform public.tour_dispatch(e.id);
end $$;

-- Leitung: laufende Partie auf einen anderen (freien) Tisch verschieben
create function public.tour_move(p_slot uuid, p_table uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.tournament_slots; e public.tournament_editions;
begin
  select * into s from public.tournament_slots where id = p_slot;
  select * into e from public.tournament_editions where id = s.edition_id;
  perform public.tour_need_staff(e.tournament_id);
  if s.state <> 'playing' then raise exception 'Die Partie läuft nicht' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.tournament_tables where tournament_id = e.tournament_id and table_id = p_table and active)
     or exists (select 1 from public.tournament_slots where edition_id = e.id and state = 'playing' and table_id = p_table) then
    raise exception 'Der Tisch ist nicht frei' using errcode = 'P0001';
  end if;
  update public.tournament_slots set table_id = p_table where id = p_slot;
end $$;

-- Ergebnis eintragen oder korrigieren (Leitung); Vorrunde ein Satz
create function public.tour_result(p_match uuid, p_s1 smallint, p_s2 smallint) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.matches; e public.tournament_editions; w smallint; st jsonb;
begin
  select * into m from public.matches where id = p_match for update;
  if m.edition_id is null then raise exception 'Kein Turnierspiel' using errcode = 'P0001'; end if;
  select * into e from public.tournament_editions where id = m.edition_id;
  perform public.tour_need_staff(e.tournament_id);
  if m.state not in ('running', 'finished', 'confirmed') then raise exception 'Das Spiel ist abgebrochen' using errcode = 'P0001'; end if;
  if p_s1 < 0 or p_s2 < 0 or p_s1 > 50 or p_s2 > 50 then raise exception 'Ungültiger Stand' using errcode = 'P0001'; end if;
  st := public.tour_settings(e.settings);
  if p_s1 = p_s2 then
    if not (st->>'draw')::boolean then raise exception 'Unentschieden ist ausgeschaltet' using errcode = 'P0001'; end if;
    w := 0;
  else
    w := case when p_s1 > p_s2 then 1 else 2 end;
  end if;
  update public.match_sets set score1 = p_s1, score2 = p_s2, winner_team = w, finished_at = coalesce(finished_at, now())
   where match_id = p_match and set_no = 1;
  if m.state = 'confirmed' then
    -- Elo neu rechnen lassen
    update public.matches set state = 'finished', rev = rev + 1 where id = p_match;
  else
    update public.matches set state = 'finished', finished_at = now() where id = p_match;
  end if;
end $$;

-- Zeit abgelaufen: Stand übernehmen (Teilnehmer oder Leitung). Gleichstand ohne Unentschieden → nächstes Tor entscheidet.
create function public.tour_time_up(p_match uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare m public.matches; e public.tournament_editions; ms public.match_sets; st jsonb;
begin
  select * into m from public.matches where id = p_match for update;
  if m.edition_id is null or m.time_limit is null then raise exception 'Kein Zeitlimit' using errcode = 'P0001'; end if;
  select * into e from public.tournament_editions where id = m.edition_id;
  if not public.plays_in_match(p_match) and not public.tour_is_staff(e.tournament_id) then
    raise exception 'Nur Mitspieler oder Leitung' using errcode = '42501';
  end if;
  if m.state <> 'running' then return m.state; end if;
  if now() < m.started_at + make_interval(mins => m.time_limit) - interval '5 seconds' then
    raise exception 'Die Zeit läuft noch' using errcode = 'P0001';
  end if;
  select * into ms from public.match_sets where match_id = p_match and set_no = 1 for update;
  st := public.tour_settings(e.settings);
  if ms.score1 = ms.score2 then
    if (st->>'draw')::boolean then
      update public.match_sets set winner_team = 0, finished_at = now() where match_id = p_match and set_no = 1;
    else
      update public.matches set goal_cap = greatest(ms.score1 + 1, 2) where id = p_match;
      return 'next_goal';
    end if;
  else
    update public.match_sets set winner_team = case when ms.score1 > ms.score2 then 1 else 2 end, finished_at = now()
     where match_id = p_match and set_no = 1;
  end if;
  update public.matches set state = 'finished', finished_at = now() where id = p_match;
  return 'finished';
end $$;

-- Ausgabe beenden: Platzierungen festhalten, wöchentlich → nächster Termin
create function public.tour_finish(p_tour uuid, p_cancel boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare e public.tournament_editions; t public.tournaments; nxt timestamptz; r jsonb; i int := 0;
begin
  perform public.tour_need_staff(p_tour);
  perform set_config('kt.tour', '1', true);
  e := public.tour_live(p_tour);
  if e.id is null then raise exception 'Kein laufender Termin' using errcode = 'P0001'; end if;
  select * into t from public.tournaments where id = p_tour;
  -- laufende Partien ohne Tor fallen weg, mit Toren zählt der Stand (sonst bitte vorher eintragen)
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
  if t.weekly and t.deleted_at is null then
    nxt := coalesce(e.starts_at, now());
    loop
      nxt := ((nxt at time zone 'Europe/Berlin') + interval '7 days') at time zone 'Europe/Berlin';
      exit when nxt > now();
    end loop;
    insert into public.tournament_editions (tournament_id, starts_at, settings) values (t.id, nxt, t.settings);
  end if;
end $$;

-- ---------- Spielende, Sperren ----------
-- Turnierspiele gelten nach Spielende sofort als bestätigt; danach den nächsten Tisch belegen
create function public.tour_match_trg() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.edition_id is null or new.state is not distinct from old.state then return null; end if;
  if new.state = 'finished' then
    update public.matches set state = 'confirmed' where id = new.id;
    update public.tournament_slots set state = 'done' where id = new.slot_id and state = 'playing';
    perform public.tour_dispatch(new.edition_id);
  end if;
  return null;
end $$;
create trigger tour_match after update of state on public.matches
  for each row execute function public.tour_match_trg();

-- settle_match darf ein Turnierspiel nicht wieder auf „finished“ setzen
create or replace function public.settle_match(p_match uuid)
 returns text language plpgsql security definer set search_path to '' as $function$
declare
  m public.matches;
begin
  select * into m from public.matches where id = p_match;
  if m.id is null or m.state not in ('finished', 'disputed', 'confirmed') then
    return coalesce(m.state, 'unbekannt');
  end if;
  if m.edition_id is not null then
    return m.state;
  end if;

  if exists (select 1 from public.match_confirmations
              where match_id = p_match and rev = m.rev and decision = 'reject') then
    if m.state <> 'disputed' then
      update public.matches set state = 'disputed' where id = p_match;
    end if;
    return 'disputed';
  end if;

  if public.team_confirmed(p_match, 1::smallint)
     and public.team_confirmed(p_match, 2::smallint) then
    if m.state <> 'confirmed' then
      update public.matches set state = 'confirmed' where id = p_match;
    end if;
    return 'confirmed';
  end if;

  if m.state <> 'finished' then
    update public.matches set state = 'finished' where id = p_match;
  end if;
  return 'finished';
end;
$function$;

-- Turnierspiele: Abbrechen, Löschen, Korrigieren nur über die Turnierleitung (tour_result u. a.)
create function public.tour_guard_match() returns trigger
language plpgsql security definer set search_path = '' as $$
declare via boolean := coalesce(current_setting('kt.tour', true), '') = '1';
begin
  if tg_op = 'DELETE' then
    if old.edition_id is not null and not via then
      raise exception 'Turnierspiele löscht nur die Turnierleitung (Turnier beenden)' using errcode = 'P0001';
    end if;
    return old;
  end if;
  if new.edition_id is null then return new; end if;
  if new.end_req is not null and old.end_req is distinct from new.end_req then
    raise exception 'Im Turnier trägt die Turnierleitung das Ergebnis ein' using errcode = 'P0001';
  end if;
  if new.state is distinct from old.state and not via and not (
       (old.state = 'lobby' and new.state = 'running') or (old.state = 'running' and new.state = 'finished')
       or (old.state = 'finished' and new.state = 'confirmed') or (old.state = 'confirmed' and new.state = 'finished')) then
    raise exception 'Im Turnier trägt die Turnierleitung das Ergebnis ein' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger tour_guard_match before update or delete on public.matches
  for each row execute function public.tour_guard_match();

-- Wer im Turnier ist, startet keine freien Spiele und tritt keiner Lobby bei
create function public.tour_guard_mp() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select edition_id from public.matches where id = new.match_id) is null and public.tour_busy(new.player_id) is not null then
    raise exception 'Du spielst gerade im Turnier' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger tour_guard_mp before insert on public.match_players
  for each row execute function public.tour_guard_mp();

create function public.tour_guard_lm() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.left_at is null and public.tour_busy(new.player_id) is not null then
    raise exception 'Du spielst gerade im Turnier' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger tour_guard_lm before insert or update of left_at on public.lobby_members
  for each row execute function public.tour_guard_lm();

-- Turniertische sind während des Turniers für Lobbys gesperrt
create function public.tour_guard_lobby() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.table_id is not null and new.state = 'open' and exists (
       select 1 from public.tournament_tables tt
         join public.tournament_editions e on e.tournament_id = tt.tournament_id and e.state in ('open', 'prelim', 'ko')
        where tt.table_id = new.table_id and tt.active) then
    raise exception 'An diesem Tisch läuft gerade ein Turnier' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger tour_guard_lobby before insert or update of table_id on public.lobbies
  for each row execute function public.tour_guard_lobby();

-- ---------- Rechte ----------
do $$ declare f text; begin
  foreach f in array array[
    'tour_settings(jsonb)', 'tour_live(uuid)', 'tour_is_staff(uuid)', 'tour_need_staff(uuid)', 'tour_busy(uuid)',
    'tour_pair_cost(uuid,uuid,uuid,boolean)', 'tour_split(uuid,uuid[])', 'tour_draw(uuid,uuid,uuid[],integer)',
    'tour_dispatch(uuid)', 'tour_reshuffle(uuid,uuid)', 'tour_standings(uuid)', 'tour_set_tables(uuid,uuid,uuid[])',
    'tour_find(text)', 'tour_missed(uuid,uuid)', 'tour_waitlist_fill(uuid)', 'tour_match_trg()', 'tour_guard_match()', 'tour_guard_mp()', 'tour_guard_lm()', 'tour_guard_lobby()',
    'tour_create(uuid,text,jsonb,uuid[],boolean,boolean,timestamptz)',
    'tour_update(uuid,text,jsonb,uuid[],boolean,boolean,timestamptz)',
    'tour_delete(uuid)', 'tour_staff(uuid,uuid,boolean)', 'tour_view(text)', 'tour_list(text,uuid)', 'tour_mine()',
    'tour_register(text)', 'tour_leave(uuid)', 'tour_open(uuid)', 'tour_checkin(text)', 'tour_player(uuid,uuid,text)',
    'tour_round(uuid)', 'tour_away(uuid)', 'tour_table(uuid,uuid,boolean)', 'tour_move(uuid,uuid)',
    'tour_result(uuid,smallint,smallint)', 'tour_time_up(uuid)', 'tour_finish(uuid,boolean)'] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'tour_create(uuid,text,jsonb,uuid[],boolean,boolean,timestamptz)',
    'tour_update(uuid,text,jsonb,uuid[],boolean,boolean,timestamptz)',
    'tour_delete(uuid)', 'tour_staff(uuid,uuid,boolean)', 'tour_mine()',
    'tour_register(text)', 'tour_leave(uuid)', 'tour_open(uuid)', 'tour_checkin(text)', 'tour_player(uuid,uuid,text)',
    'tour_round(uuid)', 'tour_away(uuid)', 'tour_table(uuid,uuid,boolean)', 'tour_move(uuid,uuid)',
    'tour_result(uuid,smallint,smallint)', 'tour_time_up(uuid)', 'tour_finish(uuid,boolean)'] loop
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  -- Zuschauen und Turnierliste auch ohne Konto
  execute 'grant execute on function public.tour_view(text) to anon, authenticated';
  execute 'grant execute on function public.tour_list(text,uuid) to anon, authenticated';
end $$;

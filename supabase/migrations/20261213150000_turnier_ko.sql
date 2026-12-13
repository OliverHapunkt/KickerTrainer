-- Turnier Stufe 2 (v3.82): K.-o.-Runde
-- * Umschalten: Vorschlag (tour_ko_preview) aus Vorrunde und/oder Elo (Gewicht), Größe, Teambildung „Ausgleich“ oder
--   „Stark mit stark“; die Leitung tauscht Spieler/Setzplätze im Client und startet mit tour_ko_start (Teams in Setzreihenfolge).
-- * Einfacher K.-o. mit Freilosen (nächste Zweierpotenz, Standard-Setzung 1–16, 8–9 …), optional Spiel um Platz 3.
-- * Partien je Runde mit eigenen Regeln (Tore, Gewinnsätze; Finale eigene Satzzahl). Gleichstand nach Zeitlimit: nächstes Tor entscheidet.
-- * Korrektur einer K.-o.-Partie nur, solange die Folgepartie nicht begonnen hat.
-- * Wer nicht (mehr) im K.-o. ist, bekommt Status 'done' (frei für andere Spiele, bleibt in der Tabelle).
-- * Endplatzierung: K.-o.-Ergebnis vor Vorrunden-Tabelle.

alter table public.tournament_players drop constraint tournament_players_status_check;
alter table public.tournament_players add constraint tournament_players_status_check
  check (status in ('registered', 'waitlist', 'active', 'left', 'out', 'done'));

alter table public.tournament_slots add column gps smallint;
alter table public.tournament_slots add column stw smallint;

create table public.tournament_teams (
  edition_id uuid not null references public.tournament_editions(id) on delete cascade,
  team_no    smallint not null,
  p1 uuid not null references public.players(id),
  p2 uuid not null references public.players(id),
  primary key (edition_id, team_no)
);

create table public.tournament_ko (
  edition_id uuid not null references public.tournament_editions(id) on delete cascade,
  kind       text not null default 'main' check (kind in ('main', 'third')),
  rnd        smallint not null,
  pos        smallint not null,
  t1         smallint,
  t2         smallint,
  winner     smallint,
  slot_id    uuid references public.tournament_slots(id) on delete set null,
  primary key (edition_id, kind, rnd, pos)
);

do $$ declare t text; begin
  foreach t in array array['tournament_teams', 'tournament_ko'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
  end loop;
end $$;

-- Tabelle: auch wer im K.-o. fertig ist ('done')
create or replace function public.tour_standings(p_edition uuid) returns jsonb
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
     where tp.edition_id = p_edition and tp.status in ('active', 'left', 'done')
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

-- Vorschlag für den K.-o.: Rangfolge aus Vorrunde (Gewicht p_weight %) und Elo Doppel (Rest),
-- Neue mit weniger als 5 Doppeln nur nach Vorrunde. Größe = Spielerzahl (gerade), Teambildung balance|strong.
create function public.tour_ko_preview(p_tour uuid, p_size int default null, p_weight int default 100, p_mode text default 'balance')
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  e public.tournament_editions; w numeric := least(greatest(coalesce(p_weight, 100), 0), 100); n int; k int;
  ids uuid[]; teams jsonb := '[]'::jsonb; i int; rows jsonb;
begin
  perform public.tour_need_staff(p_tour);
  e := public.tour_live(p_tour);
  if e.id is null or e.state not in ('open', 'prelim') then raise exception 'Der K.-o. geht aus der Vorrunde heraus' using errcode = 'P0001'; end if;
  with st as (
    select (x->>'id')::uuid as pid, x->>'nick' as nick, row_number() over () as rv
      from jsonb_array_elements(public.tour_standings(e.id)) x
     where x->>'status' = 'active'
  ), el as (
    select st.*, coalesce(r.rating, 1000) as elo, coalesce(r.games, 0) as games,
           rank() over (order by coalesce(r.rating, 1000) desc) as re
      from st left join public.ratings r on r.player_id = st.pid and r.kind = 'double'
  ), sc as (
    select el.*, case when el.games < 5 then el.rv::numeric else (w * el.rv + (100 - w) * el.re) / 100 end as score
      from el
  )
  select jsonb_agg(jsonb_build_object('id', pid, 'nick', nick, 'rv', rv, 're', re, 'elo', round(elo)::int, 'games', games,
                                      'score', round(score, 2)) order by score, rv),
         array_agg(pid order by score, rv)
    into rows, ids
    from sc;
  n := coalesce(array_length(ids, 1), 0);
  k := least(coalesce(p_size, n), n); k := k - k % 2;
  if k < 4 then raise exception 'Für den K.-o. braucht es mindestens 4 eingecheckte Spieler' using errcode = 'P0001'; end if;
  for i in 1..k / 2 loop
    teams := teams || jsonb_build_array(case when p_mode = 'strong' then jsonb_build_array(ids[2*i - 1], ids[2*i])
                                             else jsonb_build_array(ids[i], ids[k + 1 - i]) end);
  end loop;
  return jsonb_build_object('players', coalesce(rows, '[]'::jsonb), 'teams', teams,
                            'out', to_jsonb(coalesce(ids[k + 1:n], '{}'::uuid[])), 'size', k);
end $$;

-- Standard-Setzung für P Plätze: 1, P, P/2+… (z. B. P=8: 1 8 4 5 2 7 3 6)
create function public.tour_seed_order(p int) returns int[]
language plpgsql immutable set search_path = '' as $$
declare o int[] := array[1]; nxt int[]; s int; l int;
begin
  while coalesce(array_length(o, 1), 0) < p loop
    l := array_length(o, 1); nxt := '{}';
    foreach s in array o loop nxt := nxt || s || (2 * l + 1 - s); end loop;
    o := nxt;
  end loop;
  return o;
end $$;

-- Knoten mit zwei Teams bekommen eine Partie in der Warteschlange
create function public.tour_ko_ready(p_edition uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare k record; a public.tournament_teams; b public.tournament_teams; st jsonb; rr int; rid uuid; sid uuid; o int;
begin
  select public.tour_settings(settings) into st from public.tournament_editions where id = p_edition;
  select max(rnd) into rr from public.tournament_ko where edition_id = p_edition and kind = 'main';
  for k in select * from public.tournament_ko
            where edition_id = p_edition and t1 is not null and t2 is not null and winner is null and slot_id is null
            order by rnd, kind, pos loop
    select * into a from public.tournament_teams where edition_id = p_edition and team_no = k.t1;
    select * into b from public.tournament_teams where edition_id = p_edition and team_no = k.t2;
    select id into rid from public.tournament_rounds where edition_id = p_edition and phase = 'ko' and no = k.rnd;
    select coalesce(max(ord), 0) + 1 into o from public.tournament_slots where edition_id = p_edition;
    insert into public.tournament_slots (edition_id, round_id, ord, p1, p2, p3, p4, gps, stw)
    values (p_edition, rid, o, a.p1, a.p2, b.p1, b.p2, (st->>'ko_gps')::smallint,
            case when k.kind = 'main' and k.rnd = rr then (st->>'final_stw')::smallint else (st->>'ko_stw')::smallint end)
    returning id into sid;
    update public.tournament_ko set slot_id = sid where edition_id = p_edition and kind = k.kind and rnd = k.rnd and pos = k.pos;
  end loop;
end $$;

-- Sieger eines Knotens setzen und weitertragen (Folgepartie, ggf. Spiel um Platz 3), Status der Spieler pflegen.
-- Idempotent: eine Korrektur ruft es erneut auf und überschreibt die Folgepartie, solange diese noch nicht begonnen hat.
create function public.tour_ko_win(p_edition uuid, p_kind text, p_rnd smallint, p_pos smallint, p_team smallint) returns void
language plpgsql security definer set search_path = '' as $$
declare k public.tournament_ko; rr int; loser smallint; third boolean; par public.tournament_ko; ps public.tournament_slots;
begin
  select * into k from public.tournament_ko where edition_id = p_edition and kind = p_kind and rnd = p_rnd and pos = p_pos for update;
  loser := case when p_team = k.t1 then k.t2 else k.t1 end;
  update public.tournament_ko set winner = p_team where edition_id = p_edition and kind = p_kind and rnd = p_rnd and pos = p_pos;
  select max(rnd) into rr from public.tournament_ko where edition_id = p_edition and kind = 'main';
  third := exists (select 1 from public.tournament_ko where edition_id = p_edition and kind = 'third');

  -- Spieler: Sieger weiter aktiv (außer nach Finale/Platz 3), Verlierer fertig (außer Halbfinale mit Platz 3)
  update public.tournament_players set status = 'active'
   where edition_id = p_edition and status = 'done'
     and player_id in (select unnest(array[p1, p2]) from public.tournament_teams where edition_id = p_edition and team_no = p_team)
     and not (p_kind = 'third' or p_rnd = rr);
  if loser is not null then
    update public.tournament_players set status = case when p_kind = 'main' and third and p_rnd = rr - 1 then 'active' else 'done' end
     where edition_id = p_edition and status in ('active', 'done')
       and player_id in (select unnest(array[p1, p2]) from public.tournament_teams where edition_id = p_edition and team_no = loser);
  end if;
  if p_kind = 'third' or p_rnd = rr then
    update public.tournament_players set status = 'done'
     where edition_id = p_edition and status = 'active'
       and player_id in (select unnest(array[p1, p2]) from public.tournament_teams where edition_id = p_edition and team_no = p_team);
  end if;

  -- Folgeknoten
  if p_kind = 'main' and p_rnd < rr then
    select * into par from public.tournament_ko where edition_id = p_edition and kind = 'main' and rnd = p_rnd + 1 and pos = p_pos / 2 for update;
    if par.slot_id is not null then
      select * into ps from public.tournament_slots where id = par.slot_id;
      if ps.state in ('playing', 'done') then raise exception 'Die nächste Partie hat schon begonnen' using errcode = 'P0001'; end if;
      update public.tournament_slots set state = 'void' where id = par.slot_id;
    end if;
    if p_pos % 2 = 0 then update public.tournament_ko set t1 = p_team, slot_id = null, winner = null where edition_id = p_edition and kind = 'main' and rnd = p_rnd + 1 and pos = p_pos / 2;
    else update public.tournament_ko set t2 = p_team, slot_id = null, winner = null where edition_id = p_edition and kind = 'main' and rnd = p_rnd + 1 and pos = p_pos / 2; end if;
    -- Spiel um Platz 3: Verlierer der Halbfinals
    if third and p_rnd = rr - 1 then
      select * into par from public.tournament_ko where edition_id = p_edition and kind = 'third' for update;
      if par.slot_id is not null then
        select * into ps from public.tournament_slots where id = par.slot_id;
        if ps.state in ('playing', 'done') then raise exception 'Das Spiel um Platz 3 hat schon begonnen' using errcode = 'P0001'; end if;
        update public.tournament_slots set state = 'void' where id = par.slot_id;
      end if;
      if p_pos % 2 = 0 then update public.tournament_ko set t1 = loser, slot_id = null, winner = null where edition_id = p_edition and kind = 'third';
      else update public.tournament_ko set t2 = loser, slot_id = null, winner = null where edition_id = p_edition and kind = 'third'; end if;
    end if;
  end if;
  perform public.tour_ko_ready(p_edition);
end $$;

-- Nach Spielende einer K.-o.-Partie: Sieger aus den gewonnenen Sätzen
create function public.tour_ko_after(p_slot uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare k public.tournament_ko; s public.tournament_slots; w1 int; w2 int;
begin
  select * into s from public.tournament_slots where id = p_slot;
  select * into k from public.tournament_ko where slot_id = p_slot;
  if k.edition_id is null then return; end if;
  select count(*) filter (where winner_team = 1), count(*) filter (where winner_team = 2) into w1, w2
    from public.match_sets where match_id = s.match_id;
  if w1 = w2 then return; end if;
  perform public.tour_ko_win(k.edition_id, k.kind, k.rnd, k.pos, case when w1 > w2 then k.t1 else k.t2 end);
end $$;

-- K.-o. starten: Teams in Setzreihenfolge [[p1,p2], …]
create function public.tour_ko_start(p_tour uuid, p_teams jsonb, p_third boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  e public.tournament_editions; n int; p int := 1; rr int := 0; i int; ord int[]; all_ids uuid[]; x uuid; r record;
begin
  perform public.tour_need_staff(p_tour);
  perform set_config('kt.tour', '1', true);
  e := public.tour_live(p_tour);
  if e.id is null or e.state not in ('open', 'prelim') then raise exception 'Der K.-o. geht aus der Vorrunde heraus' using errcode = 'P0001'; end if;
  n := jsonb_array_length(coalesce(p_teams, '[]'::jsonb));
  if n < 2 then raise exception 'Es braucht mindestens 2 Teams' using errcode = 'P0001'; end if;
  select array_agg(v::uuid) into all_ids from jsonb_array_elements(p_teams) t, jsonb_array_elements_text(t) v;
  if exists (select 1 from jsonb_array_elements(p_teams) t where jsonb_array_length(t) <> 2)
     or array_length(all_ids, 1) <> (select count(distinct v) from unnest(all_ids) v) then
    raise exception 'Jedes Team braucht zwei verschiedene Spieler, niemand doppelt' using errcode = 'P0001';
  end if;
  foreach x in array all_ids loop
    if not exists (select 1 from public.tournament_players where edition_id = e.id and player_id = x and status = 'active') then
      raise exception 'Nur eingecheckte Spieler' using errcode = 'P0001';
    end if;
  end loop;
  -- laufende Vorrundenpartien: mit Toren erst eintragen, ohne Tore fallen sie weg
  if exists (select 1 from public.tournament_slots s where s.edition_id = e.id and s.state = 'playing'
               and exists (select 1 from public.goals g where g.match_id = s.match_id)) then
    raise exception 'Es laufen noch Vorrundenpartien. Trage die Ergebnisse ein oder warte, bis sie fertig sind.' using errcode = 'P0001';
  end if;
  update public.matches set state = 'cancelled', join_code = null
   where id in (select match_id from public.tournament_slots where edition_id = e.id and state = 'playing') and state = 'running';
  update public.tournament_slots set state = 'void' where edition_id = e.id and state in ('queued', 'playing');

  for i in 0..n - 1 loop
    insert into public.tournament_teams (edition_id, team_no, p1, p2)
    values (e.id, i + 1, (p_teams->i->>0)::uuid, (p_teams->i->>1)::uuid);
  end loop;
  update public.tournament_players set status = 'done'
   where edition_id = e.id and status = 'active' and not (player_id = any(all_ids));
  update public.tournament_editions set state = 'ko' where id = e.id;

  while p < n loop p := p * 2; rr := rr + 1; end loop;
  for i in 1..rr loop
    insert into public.tournament_rounds (edition_id, phase, no) values (e.id, 'ko', i);
    insert into public.tournament_ko (edition_id, kind, rnd, pos)
      select e.id, 'main', i, g from generate_series(0, (p >> i) - 1) g;
  end loop;
  if coalesce(p_third, false) and rr >= 2 then
    insert into public.tournament_ko (edition_id, kind, rnd, pos) values (e.id, 'third', rr, 0);
  end if;
  ord := public.tour_seed_order(p);
  for i in 0..p / 2 - 1 loop
    update public.tournament_ko set t1 = case when ord[2*i + 1] <= n then ord[2*i + 1] end,
                                    t2 = case when ord[2*i + 2] <= n then ord[2*i + 2] end
     where edition_id = e.id and kind = 'main' and rnd = 1 and pos = i;
  end loop;
  -- Freilose: Team ohne Gegner kommt direkt weiter
  for r in select * from public.tournament_ko where edition_id = e.id and kind = 'main' and rnd = 1 and (t1 is null or t2 is null) loop
    if coalesce(r.t1, r.t2) is not null then
      perform public.tour_ko_win(e.id, 'main', 1::smallint, r.pos, coalesce(r.t1, r.t2));
    end if;
  end loop;
  perform public.tour_ko_ready(e.id);
  perform public.tour_dispatch(e.id);
  return jsonb_build_object('teams', n, 'rounds', rr, 'byes', p - n);
end $$;

-- Verteilen: K.-o.-Partien mit eigenen Regeln (Tore, Gewinnsätze); Zeitlimit nur bei einem Satz
create or replace function public.tour_dispatch(p_edition uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare
  e public.tournament_editions; tr public.tournaments; tb record; s public.tournament_slots; mid uuid; n int := 0; st jsonb; stw smallint;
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
    stw := coalesce(s.stw, 1);
    insert into public.matches (host_id, mode, detail, goals_per_set, sets_to_win, state, join_code, category,
                                group_id, edition_id, slot_id, time_limit)
    values (s.p1, 'double', 'full', coalesce(s.gps, (st->>'gps')::smallint), stw, 'lobby', null, 'ranked',
            tr.group_id, p_edition, s.id, case when stw = 1 then (st->>'time')::smallint end)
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

-- Spielende: K.-o. weitertragen
create or replace function public.tour_match_trg() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.edition_id is null or new.state is not distinct from old.state then return null; end if;
  if new.state = 'finished' then
    update public.matches set state = 'confirmed' where id = new.id;
    update public.tournament_slots set state = 'done' where id = new.slot_id and state = 'playing';
    if exists (select 1 from public.tournament_ko where slot_id = new.slot_id) then
      perform public.tour_ko_after(new.slot_id);
    end if;
    perform public.tour_dispatch(new.edition_id);
  end if;
  return null;
end $$;

-- Ist die Partie Teil des K.-o.? (kein Unentschieden)
create function public.tour_is_ko(p_match uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.matches m join public.tournament_ko k on k.slot_id = m.slot_id where m.id = p_match)
$$;

-- Zeit abgelaufen: im K.-o. nie Unentschieden
create or replace function public.tour_time_up(p_match uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare m public.matches; e public.tournament_editions; ms public.match_sets; st jsonb; draw boolean;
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
  select * into ms from public.match_sets where match_id = p_match and winner_team is null order by set_no limit 1 for update;
  st := public.tour_settings(e.settings);
  draw := (st->>'draw')::boolean and not public.tour_is_ko(p_match);
  if ms.score1 = ms.score2 then
    if draw then
      update public.match_sets set winner_team = 0, finished_at = now() where match_id = p_match and set_no = ms.set_no;
    else
      update public.matches set goal_cap = greatest(ms.score1 + 1, 2) where id = p_match;
      return 'next_goal';
    end if;
  else
    update public.match_sets set winner_team = case when ms.score1 > ms.score2 then 1 else 2 end, finished_at = now()
     where match_id = p_match and set_no = ms.set_no;
  end if;
  update public.matches set state = 'finished', finished_at = now() where id = p_match;
  return 'finished';
end $$;

-- Ergebnis eintragen/korrigieren; im K.-o. auch mehrere Sätze ([[a,b],…]), nie unentschieden;
-- eine fertige K.-o.-Partie nur, solange die Folgepartie nicht begonnen hat
drop function public.tour_result(uuid, smallint, smallint);
create function public.tour_result(p_match uuid, p_s1 smallint default null, p_s2 smallint default null, p_sets jsonb default null)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.matches; e public.tournament_editions; w smallint; st jsonb; ko boolean; sets jsonb; i int; a int; b int; w1 int := 0; w2 int := 0;
begin
  select * into m from public.matches where id = p_match for update;
  if m.edition_id is null then raise exception 'Kein Turnierspiel' using errcode = 'P0001'; end if;
  select * into e from public.tournament_editions where id = m.edition_id;
  perform public.tour_need_staff(e.tournament_id);
  if m.state not in ('running', 'finished', 'confirmed') then raise exception 'Das Spiel ist abgebrochen' using errcode = 'P0001'; end if;
  st := public.tour_settings(e.settings);
  ko := public.tour_is_ko(p_match);
  sets := coalesce(p_sets, jsonb_build_array(jsonb_build_array(p_s1, p_s2)));
  if jsonb_array_length(sets) < 1 or jsonb_array_length(sets) > 2 * m.sets_to_win - 1 then
    raise exception 'Ungültige Zahl an Sätzen' using errcode = 'P0001';
  end if;
  for i in 0..jsonb_array_length(sets) - 1 loop
    a := (sets->i->>0)::int; b := (sets->i->>1)::int;
    if a is null or b is null or a < 0 or b < 0 or a > 50 or b > 50 then raise exception 'Ungültiger Stand' using errcode = 'P0001'; end if;
    if a = b and (ko or m.sets_to_win > 1 or not (st->>'draw')::boolean) then
      raise exception '%', case when ko then 'Im K.-o. gibt es kein Unentschieden' else 'Unentschieden ist ausgeschaltet' end using errcode = 'P0001';
    end if;
    if a > b then w1 := w1 + 1; elsif b > a then w2 := w2 + 1; end if;
  end loop;
  if m.sets_to_win > 1 and greatest(w1, w2) <> m.sets_to_win then
    raise exception 'Ein Team braucht % gewonnene Sätze', m.sets_to_win using errcode = 'P0001';
  end if;
  if m.state = 'confirmed' and ko then
    -- Folgepartie schon gestartet? (tour_ko_win prüft das auch, hier mit klarer Meldung vor dem Umschreiben)
    if exists (select 1 from public.tournament_ko k join public.tournament_ko par on par.edition_id = k.edition_id
                 join public.tournament_slots ps on ps.id = par.slot_id
                where k.slot_id = m.slot_id and ps.state in ('playing', 'done')
                  and ((par.kind = 'main' and k.kind = 'main' and par.rnd = k.rnd + 1 and par.pos = k.pos / 2) or par.kind = 'third' and k.kind = 'main'
                       and k.rnd = (select max(rnd) - 1 from public.tournament_ko where edition_id = k.edition_id and kind = 'main'))) then
      raise exception 'Die nächste Partie hat schon begonnen – Korrektur nicht mehr möglich' using errcode = 'P0001';
    end if;
  end if;
  delete from public.match_sets where match_id = p_match and set_no > jsonb_array_length(sets);
  for i in 0..jsonb_array_length(sets) - 1 loop
    a := (sets->i->>0)::int; b := (sets->i->>1)::int;
    w := case when a = b then 0 when a > b then 1 else 2 end;
    insert into public.match_sets (match_id, set_no, score1, score2, winner_team, started_at, finished_at)
    values (p_match, i + 1, a, b, w, now(), now())
    on conflict (match_id, set_no) do update set score1 = excluded.score1, score2 = excluded.score2, winner_team = excluded.winner_team,
       finished_at = coalesce(public.match_sets.finished_at, now());
  end loop;
  if m.state = 'confirmed' then
    update public.matches set state = 'finished', rev = rev + 1 where id = p_match;
  else
    update public.matches set state = 'finished', finished_at = now() where id = p_match;
  end if;
end $$;

-- Gehen / Herausnehmen im K.-o. nicht mehr (Teams stehen fest)
create or replace function public.tour_player(p_tour uuid, p_player uuid, p_action text) returns void
language plpgsql security definer set search_path = '' as $$
declare e public.tournament_editions; st text;
begin
  perform public.tour_need_staff(p_tour);
  e := public.tour_live(p_tour);
  if e.id is null then raise exception 'Kein laufender Termin' using errcode = 'P0001'; end if;
  select status into st from public.tournament_players where edition_id = e.id and player_id = p_player for update;
  if st is null then raise exception 'Nicht angemeldet' using errcode = 'P0001'; end if;
  if e.state = 'ko' and p_action <> 'readmit' then raise exception 'Im K.-o. stehen die Teams fest' using errcode = 'P0001'; end if;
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

-- K.-o.-Daten für die Ansicht
create function public.tour_ko_view(p_edition uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when not exists (select 1 from public.tournament_teams where edition_id = p_edition) then null else jsonb_build_object(
    'rounds', (select max(rnd) from public.tournament_ko where edition_id = p_edition and kind = 'main'),
    'teams', (select jsonb_agg(jsonb_build_object('no', t.team_no, 'p', jsonb_build_array(t.p1, t.p2),
                 'n', jsonb_build_array(a.nickname, b.nickname)) order by t.team_no)
                from public.tournament_teams t join public.players a on a.id = t.p1 join public.players b on b.id = t.p2
               where t.edition_id = p_edition),
    'games', (select jsonb_agg(jsonb_build_object('kind', k.kind, 'rnd', k.rnd, 'pos', k.pos, 't1', k.t1, 't2', k.t2, 'winner', k.winner,
                 'slot', k.slot_id, 'state', s.state, 'match', s.match_id, 'table', tb.name, 'stw', s.stw,
                 'sets', (select jsonb_agg(jsonb_build_array(ms.score1, ms.score2, ms.winner_team) order by ms.set_no)
                            from public.match_sets ms where ms.match_id = s.match_id))
                 order by k.kind, k.rnd, k.pos)
                from public.tournament_ko k
                left join public.tournament_slots s on s.id = k.slot_id
                left join public.kicker_tables tb on tb.id = s.table_id
               where k.edition_id = p_edition))
  end
$$;

-- Ansicht: K.-o. ergänzen, Phase je Partie, Satzzahl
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
                                   'in', tp.checked_in_at is not null, 'rank', tp.final_rank) order by lower(p.nickname)), '[]'::jsonb)
                  from public.tournament_players tp join public.players p on p.id = tp.player_id
                 where tp.edition_id = e.id and tp.status <> 'out'),
    'slots', (select coalesce(jsonb_agg(jsonb_build_object(
                 'id', s.id, 'round', r.no, 'phase', r.phase, 'ord', s.ord, 'state', s.state, 'table', k.name, 'table_id', s.table_id,
                 'match', s.match_id, 't1', jsonb_build_array(s.p1, s.p2), 't2', jsonb_build_array(s.p3, s.p4),
                 'n', jsonb_build_array(n1.nickname, n2.nickname, n3.nickname, n4.nickname), 'stw', coalesce(m.sets_to_win, s.stw, 1),
                 'kokind', (select ko.kind from public.tournament_ko ko where ko.slot_id = s.id),
                 's1', cs.score1, 's2', cs.score2, 'w', case when coalesce(m.sets_to_win, 1) = 1 then cs.winner_team end,
                 'sets', (select jsonb_agg(jsonb_build_array(x.score1, x.score2, x.winner_team) order by x.set_no) from public.match_sets x where x.match_id = s.match_id),
                 'started', m.started_at, 'limit', m.time_limit)
                 order by case s.state when 'playing' then 0 when 'queued' then 1 else 2 end,
                          case when s.state = 'done' then -extract(epoch from m.finished_at) else s.ord end), '[]'::jsonb)
                from public.tournament_slots s
                join public.tournament_rounds r on r.id = s.round_id
                left join public.kicker_tables k on k.id = s.table_id
                left join public.matches m on m.id = s.match_id
                left join lateral (select * from public.match_sets z where z.match_id = s.match_id
                                    order by (z.winner_team is null) desc, z.set_no desc limit 1) cs on true
                join public.players n1 on n1.id = s.p1 join public.players n2 on n2.id = s.p2
                join public.players n3 on n3.id = s.p3 join public.players n4 on n4.id = s.p4
               where s.edition_id = e.id and s.state <> 'void'),
    'byes', (select coalesce(jsonb_agg(jsonb_build_object('round', r.no, 'id', b.player_id, 'nick', p.nickname)), '[]'::jsonb)
               from public.tournament_byes b join public.tournament_rounds r on r.id = b.round_id
               join public.players p on p.id = b.player_id
              where r.edition_id = e.id and r.no = rounds and r.phase = 'prelim' and e.state in ('open', 'prelim')),
    'standings', case when e.id is null then '[]'::jsonb else public.tour_standings(e.id) end,
    'ko', case when e.id is null then null else public.tour_ko_view(e.id) end
  );
end $$;

-- Beenden: Endplatzierung = K.-o.-Ergebnis (Finale, Platz 3, dann nach Ausscheiden), danach Vorrunden-Tabelle
create or replace function public.tour_finish(p_tour uuid, p_cancel boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare e public.tournament_editions; t public.tournaments; r record; i int := 0; rr int;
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
    select max(rnd) into rr from public.tournament_ko where edition_id = e.id and kind = 'main';
    for r in
      with st as (
        select (x->>'id')::uuid as pid, row_number() over () as rv from jsonb_array_elements(public.tour_standings(e.id)) x
      ), lvl as (   -- je Team: wie weit gekommen (höher = besser)
        select tt.team_no,
               case when exists (select 1 from public.tournament_ko k where k.edition_id = e.id and k.kind = 'main' and k.rnd = rr and k.winner = tt.team_no) then 1000
                    when exists (select 1 from public.tournament_ko k where k.edition_id = e.id and k.kind = 'main' and k.rnd = rr and tt.team_no in (k.t1, k.t2)) then 900
                    when exists (select 1 from public.tournament_ko k where k.edition_id = e.id and k.kind = 'third' and k.winner = tt.team_no) then 800
                    when exists (select 1 from public.tournament_ko k where k.edition_id = e.id and k.kind = 'third' and tt.team_no in (k.t1, k.t2)) then 700
                    else coalesce((select max(k.rnd) from public.tournament_ko k where k.edition_id = e.id and k.kind = 'main' and tt.team_no in (k.t1, k.t2)), 0) * 10 end as lv
          from public.tournament_teams tt where tt.edition_id = e.id
      ), per as (
        select x.pid, l.lv from lvl l join public.tournament_teams tt on tt.edition_id = e.id and tt.team_no = l.team_no
          cross join lateral (values (tt.p1), (tt.p2)) x(pid)
      )
      select st.pid from st left join per on per.pid = st.pid
       order by coalesce(per.lv, -1) desc, st.rv
    loop
      i := i + 1;
      update public.tournament_players set final_rank = i where edition_id = e.id and player_id = r.pid;
    end loop;
  end if;
  update public.tournament_players set status = 'done' where edition_id = e.id and status = 'active';
  update public.tournament_editions
     set state = case when coalesce(p_cancel, false) then 'cancelled' else 'finished' end,
         checkin_code = null, finished_at = now()
   where id = e.id;
  perform public.tour_plan(p_tour);
end $$;

do $$ declare f text; begin
  foreach f in array array['tour_seed_order(integer)', 'tour_ko_ready(uuid)', 'tour_ko_win(uuid,text,smallint,smallint,smallint)',
                           'tour_ko_after(uuid)', 'tour_is_ko(uuid)', 'tour_ko_view(uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['tour_ko_preview(uuid,integer,integer,text)', 'tour_ko_start(uuid,jsonb,boolean)',
                           'tour_result(uuid,smallint,smallint,jsonb)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- Prüfung Tisch-QR (v3.50)
\set QUIET on
\pset tuples_only on
\pset border 0
create function g_role(uid text) returns text language sql immutable as $$
  select case when uid = 'super' then 'postgres' when uid is null then 'anon' else 'authenticated' end
$$;
create function gtst(label text, uid text, sql text, expect text)
returns text language plpgsql as $$
declare res text; msg text;
begin
  begin
    perform set_config('request.jwt.claim.sub', coalesce(nullif(uid,'super'), ''), true);
    execute 'set local role ' || g_role(uid);
    execute sql; res := 'ok';
  exception when others then res := 'err'; msg := sqlerrm; end;
  reset role;
  if res = expect then return 'PASS  ' || label; end if;
  return 'FAIL  ' || label || '  (erwartet ' || expect || ', war ' || res || coalesce(': ' || left(msg, 95), '') || ')';
end $$;
create function gnum(label text, uid text, sql text, expect bigint)
returns text language plpgsql as $$
declare n bigint;
begin
  perform set_config('request.jwt.claim.sub', coalesce(nullif(uid,'super'), ''), true);
  execute 'set local role ' || g_role(uid);
  execute sql into n;
  reset role;
  if n = expect then return 'PASS  ' || label; end if;
  return 'FAIL  ' || label || '  (erwartet ' || expect || ', war ' || n || ')';
exception when others then reset role; return 'FAIL  ' || label || '  (Fehler: ' || left(sqlerrm, 95) || ')';
end $$;

create function gtxt(label text, uid text, sql text, expect text)
returns text language plpgsql as $$
declare v text;
begin
  perform set_config('request.jwt.claim.sub', coalesce(nullif(uid,'super'), ''), true);
  execute 'set local role ' || g_role(uid);
  execute sql into v;
  reset role;
  if coalesce(v,'null') = expect then return 'PASS  ' || label; end if;
  return 'FAIL  ' || label || '  (erwartet ' || expect || ', war ' || coalesce(v,'null') || ')';
exception when others then reset role; return 'FAIL  ' || label || '  (Fehler: ' || left(sqlerrm, 95) || ')';
end $$;
create function gmsg(label text, uid text, sql text, needle text)
returns text language plpgsql as $$
declare msg text := '';
begin
  begin
    perform set_config('request.jwt.claim.sub', coalesce(nullif(uid,'super'), ''), true);
    execute 'set local role ' || g_role(uid);
    execute sql;
  exception when others then msg := sqlerrm; end;
  reset role;
  if msg like '%' || needle || '%' then return 'PASS  ' || label; end if;
  return 'FAIL  ' || label || '  (Meldung: ' || coalesce(nullif(msg,''),'kein Fehler') || ')';
end $$;
insert into auth.users (id, email) values
  ('aaaa1111-0000-4000-8000-00000000000a','a@example.org'),
  ('bbbb2222-0000-4000-8000-00000000000b','b@example.org'),
  ('cccc3333-0000-4000-8000-00000000000c','c@example.org'),
  ('dddd4444-0000-4000-8000-00000000000d','d@example.org'),
  ('eeee5555-0000-4000-8000-00000000000e','e@example.org');
insert into players (id,user_id,nickname,kind,ranking_opt_in) values
  ('a0000000-0000-4000-8000-0000000000aa','aaaa1111-0000-4000-8000-00000000000a','Oli','account',true),
  ('b0000000-0000-4000-8000-0000000000bb','bbbb2222-0000-4000-8000-00000000000b','Basti','account',true),
  ('c0000000-0000-4000-8000-0000000000cc','cccc3333-0000-4000-8000-00000000000c','Cara','account',false),
  ('d0000000-0000-4000-8000-0000000000dd','dddd4444-0000-4000-8000-00000000000d','Dani','account',true),
  ('e0000000-0000-4000-8000-0000000000ee','eeee5555-0000-4000-8000-00000000000e','Emil','account',true);
insert into players (id,nickname,kind,owner_id) values ('f0000000-0000-4000-8000-0000000000ff','Gus','guest','b0000000-0000-4000-8000-0000000000bb');
\set a '''aaaa1111-0000-4000-8000-00000000000a'''
\set b '''bbbb2222-0000-4000-8000-00000000000b'''
\set c '''cccc3333-0000-4000-8000-00000000000c'''
\set e '''eeee5555-0000-4000-8000-00000000000e'''
create table t8 (k text primary key, j jsonb);
grant all on t8 to authenticated;
create function tid() returns uuid language sql security definer as $$ select id from public.kicker_tables where name = 'Keller' $$;
grant execute on function tid() to authenticated;
select gtst('Oli legt Tisch an', :a, $$insert into t8 select 'k', public.table_create('Keller')$$, 'ok');
insert into public.lobbies (id, host_id, table_id, state) values ('77770000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-0000000000aa', tid(), 'closed');
insert into public.lobby_members (lobby_id, player_id) values
  ('77770000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-0000000000aa'),
  ('77770000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-0000000000bb'),
  ('77770000-0000-4000-8000-000000000001','c0000000-0000-4000-8000-0000000000cc'),
  ('77770000-0000-4000-8000-000000000001','d0000000-0000-4000-8000-0000000000dd');
-- M1 Doppel Oli+Basti 5:0 gegen Cara+Dani (vor 3 Tagen, 10 min, mit Toren)
-- M2 Doppel Oli+Basti 5:3 (vor 2 Tagen) · M3 Einzel Oli 2:5 Cara (vor 10 Tagen) · M4 Einzel Basti 5:4 Gast Gus (gestern, unbestätigt) · M5 abgebrochen
insert into public.matches (id, host_id, mode, detail, goals_per_set, sets_to_win, state, category, lobby_id, finished_at, created_at, played_ms, join_code) values
  ('55550000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-0000000000aa','double','full',5,1,'confirmed','ranked','77770000-0000-4000-8000-000000000001', now()-interval '3 days', now()-interval '3 days', 600000, null),
  ('55550000-0000-4000-8000-000000000002','a0000000-0000-4000-8000-0000000000aa','double','simple',5,1,'confirmed','ranked','77770000-0000-4000-8000-000000000001', now()-interval '2 days', now()-interval '2 days', 300000, null),
  ('55550000-0000-4000-8000-000000000003','a0000000-0000-4000-8000-0000000000aa','single','simple',5,1,'confirmed','ranked','77770000-0000-4000-8000-000000000001', now()-interval '10 days', now()-interval '10 days', 0, null),
  ('55550000-0000-4000-8000-000000000004','b0000000-0000-4000-8000-0000000000bb','single','simple',5,1,'finished','casual','77770000-0000-4000-8000-000000000001', now()-interval '1 day', now()-interval '1 day', 0, null),
  ('55550000-0000-4000-8000-000000000005','b0000000-0000-4000-8000-0000000000bb','single','simple',5,1,'cancelled','casual','77770000-0000-4000-8000-000000000001', now()-interval '1 day', now()-interval '1 day', 0, null);
insert into public.match_players (match_id, player_id, team, is_host) values
  ('55550000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-0000000000aa',1,true),('55550000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-0000000000bb',1,false),
  ('55550000-0000-4000-8000-000000000001','c0000000-0000-4000-8000-0000000000cc',2,false),('55550000-0000-4000-8000-000000000001','d0000000-0000-4000-8000-0000000000dd',2,false),
  ('55550000-0000-4000-8000-000000000002','a0000000-0000-4000-8000-0000000000aa',1,true),('55550000-0000-4000-8000-000000000002','b0000000-0000-4000-8000-0000000000bb',1,false),
  ('55550000-0000-4000-8000-000000000002','c0000000-0000-4000-8000-0000000000cc',2,false),('55550000-0000-4000-8000-000000000002','d0000000-0000-4000-8000-0000000000dd',2,false),
  ('55550000-0000-4000-8000-000000000003','a0000000-0000-4000-8000-0000000000aa',1,true),('55550000-0000-4000-8000-000000000003','c0000000-0000-4000-8000-0000000000cc',2,false),
  ('55550000-0000-4000-8000-000000000004','b0000000-0000-4000-8000-0000000000bb',1,true),('55550000-0000-4000-8000-000000000004','f0000000-0000-4000-8000-0000000000ff',2,false),
  ('55550000-0000-4000-8000-000000000005','b0000000-0000-4000-8000-0000000000bb',1,true),('55550000-0000-4000-8000-000000000005','c0000000-0000-4000-8000-0000000000cc',2,false);
insert into public.match_sets (match_id, set_no, score1, score2, winner_team) values
  ('55550000-0000-4000-8000-000000000001',1,5,0,1),('55550000-0000-4000-8000-000000000002',1,5,3,1),
  ('55550000-0000-4000-8000-000000000003',1,2,5,2),('55550000-0000-4000-8000-000000000004',1,5,4,1),('55550000-0000-4000-8000-000000000005',1,5,0,1);
insert into public.goals (match_id, set_no, seq, team, scorer_id, scorer_position, own_goal, t)
  select '55550000-0000-4000-8000-000000000001', 1, i, 1, case when i <= 3 then 'a0000000-0000-4000-8000-0000000000aa'::uuid else 'b0000000-0000-4000-8000-0000000000bb'::uuid end,
         case when i <= 3 then 'off' else 'def' end, false, now() - interval '3 days' + i * interval '1 minute' from generate_series(1,5) i;
insert into public.rating_history (match_id, player_id, kind, before, after, at) values
  ('55550000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-0000000000aa','double',1000,1010,now()-interval '3 days'),
  ('55550000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-0000000000bb','double',1000,1010,now()-interval '3 days'),
  ('55550000-0000-4000-8000-000000000001','c0000000-0000-4000-8000-0000000000cc','double',1000,990,now()-interval '3 days'),
  ('55550000-0000-4000-8000-000000000001','d0000000-0000-4000-8000-0000000000dd','double',1000,990,now()-interval '3 days'),
  ('55550000-0000-4000-8000-000000000002','a0000000-0000-4000-8000-0000000000aa','double',1010,1018,now()-interval '2 days'),
  ('55550000-0000-4000-8000-000000000002','b0000000-0000-4000-8000-0000000000bb','double',1010,1018,now()-interval '2 days'),
  ('55550000-0000-4000-8000-000000000002','c0000000-0000-4000-8000-0000000000cc','double',990,982,now()-interval '2 days'),
  ('55550000-0000-4000-8000-000000000002','d0000000-0000-4000-8000-0000000000dd','double',990,982,now()-interval '2 days'),
  ('55550000-0000-4000-8000-000000000003','a0000000-0000-4000-8000-0000000000aa','single',1000,988,now()-interval '10 days'),
  ('55550000-0000-4000-8000-000000000003','c0000000-0000-4000-8000-0000000000cc','single',1000,1012,now()-interval '10 days');
insert into public.ratings (player_id, kind, rating, games, wins) values
  ('a0000000-0000-4000-8000-0000000000aa','double',1018,2,2),('b0000000-0000-4000-8000-0000000000bb','double',1018,2,2),
  ('c0000000-0000-4000-8000-0000000000cc','double',982,2,0),('d0000000-0000-4000-8000-0000000000dd','double',982,2,0),
  ('a0000000-0000-4000-8000-0000000000aa','single',988,1,0),('c0000000-0000-4000-8000-0000000000cc','single',1012,1,1);

select gnum('Vier beendete Spiele (abgebrochenes zählt nicht)', :b, $$select (public.table_stats(tid())->>'games')::int$$, 4);
select gnum('… vier Konten (Gast nicht)', :b, $$select (public.table_stats(tid())->>'players')::int$$, 4);
select gtxt('Tischkönig: Basti', :b, $$select public.table_stats(tid())->'king'->>'nick'$$, 'Basti');
select gtxt('… mit 3 Siegen', :b, $$select public.table_stats(tid())->'king'->>'wins'$$, '3');
select gtxt('Rangliste Platz 2: Oli', :b, $$select public.table_stats(tid())->'rank'->1->>'nick'$$, 'Oli');
select gtxt('Elo gewonnen: Basti +18 zuerst', :b, $$select (public.table_stats(tid())->'elo_up'->0)::text$$, '{"d": 18, "n": 2, "nick": "Basti"}');
select gtxt('… Oli +6 danach', :b, $$select public.table_stats(tid())->'elo_up'->1->>'d'$$, '6');
select gtxt('Elo verloren: Dani −18', :b, $$select public.table_stats(tid())->'elo_down'->0->>'nick'$$, 'Dani');
select gtxt('… Cara ohne Ranglisten-Zustimmung nicht genannt', :b, $$select (public.table_stats(tid())::text like '%"nick": "Cara", "d"%')::text$$, 'false');
select gtxt('Durchschnitts-Elo Doppel (4 Spieler)', :b, $$select public.table_stats(tid())->'elo_avg'->>'double'$$, '1000');
select gtxt('… Einzel fehlt (nur 2 Spieler)', :b, $$select coalesce(public.table_stats(tid())->'elo_avg'->>'single', 'fehlt')$$, 'fehlt');
select gtxt('Bestes Duo Basti & Oli', :b, $$select public.table_stats(tid())->'duo'->0->>'n1' || '&' || (public.table_stats(tid())->'duo'->0->>'n2')$$, 'Basti&Oli');
select gtxt('Längste Siegesserie: Basti 3', :b, $$select (public.table_stats(tid())->'streak'->>'nick') || (public.table_stats(tid())->'streak'->>'n')$$, 'Basti3');
select gnum('Krabbeln: ein Satz zu null', :b, $$select (public.table_stats(tid())->>'zero_count')::int$$, 1);
select gtxt('… gekrabbelt hat Cara (alphabetisch vor Dani)', :b, $$select public.table_stats(tid())->'zero_most'->>'nick'$$, 'Cara');
select gtxt('… Verlierer Team 2', :b, $$select public.table_stats(tid())->'zero'->0->>'loser'$$, '2');
select gtxt('Tore: 5, davon 3 Sturm, 2 Abwehr', :b, $$select (public.table_stats(tid())->'goals'->>'total') || (public.table_stats(tid())->'goals'->>'off') || (public.table_stats(tid())->'goals'->>'def')$$, '532');
select gtxt('Torschützenkönig Oli', :b, $$select public.table_stats(tid())->'scorers'->0->>'nick'$$, 'Oli');
select gtxt('Längstes Spiel 10 min', :b, $$select public.table_stats(tid())->'longest'->>'ms'$$, '600000');
select gnum('Durchschnittliche Spielzeit 7:30', :b, $$select (public.table_stats(tid())->>'avg_ms')::int$$, 450000);
select gnum('Wochentage zusammen = Spiele', :b, $$select sum(x::int) from jsonb_array_elements_text(public.table_stats(tid())->'weekday') x$$, 4);
select gnum('Stunden: 24 Werte', :b, $$select jsonb_array_length(public.table_stats(tid())->'hours')$$, 24);
select gtxt('Wochen: diese Woche 3, Vorwoche 1', :b, $$select (public.table_stats(tid())->'weeks'->7)::text || (public.table_stats(tid())->'weeks'->6)::text$$, '31');
select gnum('Diese Woche 3 Spiele', :b, $$select (public.table_stats(tid())->>'week')::int$$, 3);
select gtxt('Letzte Spiele: neuestes mit Gast markiert', :b, $$select public.table_stats(tid())->'last'->0->'t2'->0->>'g'$$, 'true');
select gnum('Zeitraum 7 Tage: drei Spiele', :b, $$select (public.table_stats(tid(), 7)->>'games')::int$$, 3);
select gnum('Nur Einzel: zwei Spiele', :b, $$select (public.table_stats(tid(), null, 'single')->>'games')::int$$, 2);
select gnum('Nur Doppel: kein Einzel-Elo im Verlust', :b, $$select jsonb_array_length(public.table_stats(tid(), null, 'double')->'elo_down')$$, 1);
select gmsg('Unbekannter Modus abgelehnt', :b, $$select public.table_stats(tid(), null, 'triple')$$, 'Unbekannter Modus');
select gtxt('Tischdaten dabei (Code für Ersteller)', :a, $$select (public.table_stats(tid())->'table'->>'manage')$$, 'true');
select gtst('Mitspielerin Cara sieht die Seite', :c, $$select public.table_stats(tid())$$, 'ok');
select gmsg('Fremder ohne Scan sieht sie nicht', :e, $$select public.table_stats(tid())$$, 'nicht gefunden');
select gmsg('Ohne Anmeldung nicht', null, $$select public.table_stats(tid())$$, 'permission');
select gtxt('Letzte Spiele mit Satzständen', :b, $$select (public.table_stats(tid())->'last'->0->'sets')::text$$, '[[5, 4]]');
-- v3.61.1: Einzel-Tore getrennt
insert into public.goals (match_id, set_no, seq, team, scorer_id, scorer_position, own_goal, t)
  select '55550000-0000-4000-8000-000000000003', 1, i, 1, 'a0000000-0000-4000-8000-0000000000aa', null, false, now() - interval '10 days' from generate_series(1,2) i;
update public.matches set detail = 'full' where id = '55550000-0000-4000-8000-000000000003';
select gtxt('Oli: 3 Sturm, 0 Abwehr, 2 Einzel = 5', :b, $$select (s->>'off') || (s->>'def') || (s->>'single') || (s->>'n') from (select public.table_stats(tid())->'scorers'->0 s) q$$, '3025');
select gtxt('Gesamt: Einzel-Tore extra gezählt', :b, $$select public.table_stats(tid())->'goals'->>'single'$$, '2');
-- v3.62: Tischliste mit Nutzung
select gtxt('Tischliste: Spiele gesamt', :a, $$select public.tables_list(null)->0->'use'->>'games'$$, '4');
select gnum('… Wochentage zusammen = Spiele', :a, $$select sum(x::int) from jsonb_array_elements_text(public.tables_list(null)->0->'use'->'wd') x$$, 4);
select gtxt('… zuletzt gespielt gesetzt', :a, $$select (public.tables_list(null)->0->'use'->>'last' is not null)::text$$, 'true');
select gtxt('Hier hast du gespielt: Nutzung dabei', :b, $$select public.tables_played()->0->'use'->>'games'$$, '4');
select gmsg('table_usage nicht direkt aufrufbar', :b, $$select public.table_usage(tid())$$, 'permission');

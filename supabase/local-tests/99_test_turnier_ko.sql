-- Prüfung Turnier Stufe 2 (K.-o.): Vorschlag, Start mit Freilosen, Weitertragen, Sätze, kein Unentschieden,
-- nächstes Tor entscheidet, Korrektur nur vor Folgepartie, Platz 3, Endplatzierung.

\set QUIET on
\pset tuples_only on
\pset border 0

create table t3 (name text primary key, id uuid);
-- Codes getrennt ablegen: Wer beitreten will, darf das Spiel vorher nicht sehen
-- und kann den Code also nicht selbst aus matches lesen. Genau das ist gewollt.
create table t3c (name text primary key, code text);
grant select on t3, t3c to authenticated;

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
  return 'FAIL  ' || label || '  (erwartet ' || expect || ', war ' || res ||
         coalesce(': ' || left(msg, 95), '') || ')';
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
exception when others then
  reset role;
  return 'FAIL  ' || label || '  (Fehler: ' || left(sqlerrm, 95) || ')';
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
exception when others then
  reset role;
  return 'FAIL  ' || label || '  (Fehler: ' || left(sqlerrm, 95) || ')';
end $$;

create function gjson(label text, uid text, sql text, key text, expect text)
returns text language plpgsql as $$
declare j jsonb; got text;
begin
  perform set_config('request.jwt.claim.sub', coalesce(nullif(uid,'super'), ''), true);
  execute 'set local role ' || g_role(uid);
  execute sql into j;
  reset role;
  got := coalesce(j ->> key, 'null');
  if got = expect then return 'PASS  ' || label || ' (' || key || '=' || got || ')'; end if;
  return 'FAIL  ' || label || '  (' || key || ': erwartet ' || expect || ', war ' || got || ')';
exception when others then
  reset role;
  return 'FAIL  ' || label || '  (Fehler: ' || left(sqlerrm, 95) || ')';
end $$;


-- 11 Spieler P01..P11
insert into auth.users (id, email)
  select ('00000000-0000-4000-8000-0000000000' || lpad(i::text, 2, '0'))::uuid, 'p' || i || '@example.org' from generate_series(1, 11) i;
insert into players (user_id, nickname, kind)
  select ('00000000-0000-4000-8000-0000000000' || lpad(i::text, 2, '0'))::uuid, 'P' || lpad(i::text, 2, '0'), 'account' from generate_series(1, 11) i;
insert into t3 select nickname, id from players;
\set U1 '00000000-0000-4000-8000-000000000001'
\set U2 '00000000-0000-4000-8000-000000000002'
\set U3 '00000000-0000-4000-8000-000000000003'
\set U5 '00000000-0000-4000-8000-000000000005'
\set U10 '00000000-0000-4000-8000-000000000010'
\set U11 '00000000-0000-4000-8000-000000000011'
create function uid_of(n int) returns text language sql as $$ select '00000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0') $$;
grant execute on function uid_of(int) to public;
create table tv (k text primary key, v text);
grant select on tv to authenticated, anon;

\echo
select '== Gruppe, Tische ==';
select gtst('P01 legt Gruppe an', :'U1', $$select create_group('Kneipe')$$, 'ok');
insert into t3 select 'G', id from groups;
-- P02..P09 sind Mitglieder, P10/P11 nicht
insert into group_members (group_id, player_id) select (select id from t3 where name='G'), id from players
  where nickname between 'P02' and 'P09';
select gtst('Tisch 1', :'U1', $$select table_create('Tisch 1',(select id from t3 where name='G'))$$, 'ok');
select gtst('Tisch 2', :'U1', $$select table_create('Tisch 2',(select id from t3 where name='G'))$$, 'ok');
select gtst('Tisch 3 (nicht im Turnier)', :'U1', $$select table_create('Tisch 3',(select id from t3 where name='G'))$$, 'ok');
insert into t3 select name, id from kicker_tables;

create function as_user(n int, q text) returns text language plpgsql as $$
declare r text; begin
  perform set_config('request.jwt.claim.sub', uid_of(n), true);
  set local role authenticated; execute q into r; reset role; return r;
exception when others then reset role; raise;
end $$;
grant execute on function as_user(int, text) to public;

\echo
select '== Turnier mit Vorrunde ==';
select gtst('Anlegen (K.-o.: bis 5, Finale 2 Gewinnsätze, Platz 3, 1 min)', :'U5',
  $$select tour_create((select id from t3 where name='G'),'Pokal','{"gps":5,"time":1,"ko_gps":5,"ko_stw":1,"final_stw":2,"third":true}'::jsonb,
     array[(select id from t3 where name='Tisch 1'),(select id from t3 where name='Tisch 2')],false,'{"kind":"once"}'::jsonb,now())$$, 'ok');
insert into t3 select 'T', id from tournaments;
select gtst('Öffnen', :'U5', $$insert into tv select 'ci', tour_open((select id from t3 where name='T'))$$, 'ok');
do $$ begin for i in 1..10 loop
  perform set_config('request.jwt.claim.sub', uid_of(i), true);
  set local role authenticated; perform tour_checkin((select v from tv where k='ci')); reset role;
end loop; end $$;
select gtst('Runde 1', :'U5', $$select tour_round((select id from t3 where name='T'))$$, 'ok');
do $$ declare r record; begin
  for r in select match_id from tournament_slots where state='playing' loop
    perform set_config('request.jwt.claim.sub', uid_of(5), true);
    set local role authenticated; perform tour_result(r.match_id, 5::smallint, 2::smallint); reset role;
  end loop;
end $$;
-- Elo: P10 ist erfahren und stark
insert into ratings (player_id, kind, rating, games) values ((select id from t3 where name='P10'), 'double', 1400, 20)
  on conflict (player_id, kind) do update set rating = 1400, games = 20;

\echo
select '== Vorschlag ==';
select gtst('P02 (keine Leitung) bekommt keinen Vorschlag', :'U2', $$select tour_ko_preview((select id from t3 where name='T'))$$, 'err');
insert into tv select 'pv', as_user(5, format('select tour_ko_preview(%L::uuid, null, 100, %L)::text', (select id from t3 where name='T'), 'balance'));
insert into tv select 'code', code from tournaments;
select gnum('Alle 10 → 5 Teams', 'super', $$select jsonb_array_length((v::jsonb)->'teams') from tv where k='pv'$$, 5);
select gtxt('Ausgleich: Bester mit Schwächstem', 'super', $$select ((v::jsonb)->'teams'->0->>0 = (v::jsonb)->'players'->0->>'id'
   and (v::jsonb)->'teams'->0->>1 = (v::jsonb)->'players'->9->>'id')::text from tv where k='pv'$$, 'true');
select gtxt('Stark mit stark: 1+2', :'U5', $$select (x->'teams'->0->>1 = x->'players'->1->>'id')::text
   from (select tour_ko_preview((select id from t3 where name='T'), null, 100, 'strong') x) z$$, 'true');
select gtxt('Nur Elo: P10 (1400, 20 Spiele) unter den ersten zwei', :'U5', $$select (tour_ko_preview((select id from t3 where name='T'), null, 0, 'balance')->'players' @? '$[0 to 1] ? (@.nick == "P10")')::text$$, 'true');
select gnum('Größe 8 → 4 Teams, 2 draußen', :'U5', $$select jsonb_array_length(tour_ko_preview((select id from t3 where name='T'), 8, 100, 'balance')->'out')$$, 2);
select gnum('Größe 7 → 6 Spieler (gerade)', :'U5', $$select (tour_ko_preview((select id from t3 where name='T'), 7, 100, 'balance')->>'size')::int$$, 6);

\echo
select '== Start mit Freilosen ==';
select gtst('Doppelter Spieler wird abgewiesen', :'U5', $$select tour_ko_start((select id from t3 where name='T'),
   jsonb_build_array(jsonb_build_array((select id from t3 where name='P01'),(select id from t3 where name='P01')), jsonb_build_array((select id from t3 where name='P02'),(select id from t3 where name='P03'))), true)$$, 'err');
select gjson('Start: 5 Teams, 3 Runden, 3 Freilose', :'U5', $$select tour_ko_start((select id from t3 where name='T'),
   (select (v::jsonb)->'teams' from tv where k='pv'), true)$$, 'byes', '3');
select gtxt('… Ausgabe im K.-o.', 'super', $$select state from tournament_editions$$, 'ko');
select gnum('… 8 Knoten (4+2+1 + Platz 3)', 'super', $$select count(*) from tournament_ko$$, 8);
select gnum('… zwei Partien laufen (4–5 und Halbfinale 2–3 nach Freilosen)', 'super', $$select count(*) from tournament_slots s join tournament_ko k on k.slot_id=s.id where s.state='playing'$$, 2);
select gtxt('… Teams 1–3 direkt in Runde 2', 'super', $$select string_agg(coalesce(t1::text,'-')||'/'||coalesce(t2::text,'-'), ' ' order by pos) from tournament_ko where kind='main' and rnd=2$$, '1/- 2/3');
select gnum('… Vorrundenpartien weg', 'super', $$select count(*) from tournament_slots s join tournament_rounds r on r.id=s.round_id where r.phase='prelim' and s.state in ('queued','playing')$$, 0);
select gtst('Herausnehmen im K.-o. geht nicht', :'U5', $$select tour_player((select id from t3 where name='T'),(select id from t3 where name='P01'),'checkout')$$, 'err');
select gtst('Zweiter Start geht nicht', :'U5', $$select tour_ko_start((select id from t3 where name='T'),(select (v::jsonb)->'teams' from tv where k='pv'), true)$$, 'err');
select gtxt('Ansicht enthält den Baum', null, $$select jsonb_array_length(tour_view((select v from tv where k='code'))->'ko'->'games')::text$$, '8');

\echo
select '== Zeitlimit: nächstes Tor entscheidet ==';
insert into t3 select 'R1', s.match_id from tournament_slots s join tournament_ko k on k.slot_id=s.id where s.state='playing' and k.rnd=1;
select gtxt('K.-o.-Partie mit 1 min', 'super', $$select time_limit::text from matches where id=(select id from t3 where name='R1')$$, '1');
update matches set started_at = now() - interval '2 minutes' where id=(select id from t3 where name='R1');
update match_sets set score1=2, score2=2 where match_id=(select id from t3 where name='R1');
select gtxt('Zeit um bei 2:2 → nächstes Tor', :'U5', $$select tour_time_up((select id from t3 where name='R1'))$$, 'next_goal');
select gtxt('… läuft weiter, goal_cap 3', 'super', $$select state||' '||goal_cap from matches where id=(select id from t3 where name='R1')$$, 'running 3');
select gmsg('Unentschieden eintragen geht im K.-o. nicht', :'U5', $$select tour_result((select id from t3 where name='R1'),3::smallint,3::smallint)$$, 'kein Unentschieden');

\echo
select '== Weitertragen ==';
select gtst('Leitung trägt 5:3 ein', :'U5', $$select tour_result((select id from t3 where name='R1'),5::smallint,3::smallint)$$, 'ok');
select gtxt('… Sieger (Team 4) im Halbfinale gegen Team 1', 'super', $$select t1||'/'||t2 from tournament_ko where kind='main' and rnd=2 and pos=0$$, '1/4');
select gnum('… Verlierer (Team 5) ist fertig', 'super', $$select count(*) from tournament_players tp join tournament_teams t on tp.player_id in (t.p1,t.p2)
   where t.team_no=5 and tp.status='done'$$, 2);
select gnum('… beide Halbfinals laufen', 'super', $$select count(*) from tournament_slots s join tournament_ko k on k.slot_id=s.id where k.rnd=2 and s.state='playing'$$, 2);
select gmsg('Korrektur nach Start der Folgepartie: nein', :'U5', $$select tour_result((select id from t3 where name='R1'),3::smallint,5::smallint)$$, 'schon begonnen');
insert into t3 select 'H1', s.match_id from tournament_slots s join tournament_ko k on k.slot_id=s.id where k.kind='main' and k.rnd=2 and k.pos=0;
insert into t3 select 'H2', s.match_id from tournament_slots s join tournament_ko k on k.slot_id=s.id where k.kind='main' and k.rnd=2 and k.pos=1;
select gtst('Halbfinale 1: 5:1', :'U5', $$select tour_result((select id from t3 where name='H1'),5::smallint,1::smallint)$$, 'ok');
select gtst('Korrektur vor Start der Folgepartie: geht (1:5)', :'U5', $$select tour_result((select id from t3 where name='H1'),1::smallint,5::smallint)$$, 'ok');
select gtxt('… jetzt Team 4 im Finale, Team 1 im Spiel um Platz 3', 'super',
  $$select (select coalesce(t1::text,'-') from tournament_ko where kind='main' and rnd=3)||' '||(select coalesce(t1::text,'-') from tournament_ko where kind='third')$$, '4 1');
select gnum('… Halbfinal-Verlierer bleiben aktiv (Platz 3)', 'super', $$select count(*) from tournament_players tp join tournament_teams t on tp.player_id in (t.p1,t.p2)
   where t.team_no=1 and tp.status='active'$$, 2);
select gtst('Halbfinale 2: 2:5', :'U5', $$select tour_result((select id from t3 where name='H2'),2::smallint,5::smallint)$$, 'ok');
select gtxt('… Finale 4 gegen 3, Platz 3: 1 gegen 2', 'super',
  $$select (select t1||'/'||t2 from tournament_ko where kind='main' and rnd=3)||' '||(select t1||'/'||t2 from tournament_ko where kind='third')$$, '4/3 1/2');
insert into t3 select 'F', s.match_id from tournament_slots s join tournament_ko k on k.slot_id=s.id where k.kind='main' and k.rnd=3;
insert into t3 select 'P3', s.match_id from tournament_slots s join tournament_ko k on k.slot_id=s.id where k.kind='third';
select gtxt('Finale: 2 Gewinnsätze, kein Zeitlimit', 'super', $$select sets_to_win||' '||coalesce(time_limit::text,'-') from matches where id=(select id from t3 where name='F')$$, '2 -');
select gmsg('Finale mit einem Satz eintragen: nein', :'U5', $$select tour_result((select id from t3 where name='F'),5::smallint,2::smallint)$$, '2 gewonnene Sätze');
select gtst('Finale 5:3, 2:5, 5:4', :'U5', $$select tour_result((select id from t3 where name='F'),null,null,'[[5,3],[2,5],[5,4]]'::jsonb)$$, 'ok');
select gnum('… 3 Sätze gespeichert', 'super', $$select count(*) from match_sets where match_id=(select id from t3 where name='F')$$, 3);
select gtxt('… Team 4 gewinnt', 'super', $$select winner::text from tournament_ko where kind='main' and rnd=3$$, '4');
select gtst('Platz 3: 5:2', :'U5', $$select tour_result((select id from t3 where name='P3'),5::smallint,2::smallint)$$, 'ok');
select gnum('Elo: alle K.-o.-Partien gewertet', 'super', $$select count(distinct rh.match_id) from rating_history rh join matches m on m.id=rh.match_id
   join tournament_ko k on k.slot_id=m.slot_id$$, 5);

\echo
select '== Beenden ==';
select gtst('Beenden', :'U5', $$select tour_finish((select id from t3 where name='T'), false)$$, 'ok');
select gnum('Platz 1+2: Team 4', 'super', $$select count(*) from tournament_players tp join tournament_teams t on tp.player_id in (t.p1,t.p2)
   where t.team_no=4 and tp.final_rank in (1,2)$$, 2);
select gnum('Platz 3+4: Team 3 (Finalverlierer)', 'super', $$select count(*) from tournament_players tp join tournament_teams t on tp.player_id in (t.p1,t.p2)
   where t.team_no=3 and tp.final_rank in (3,4)$$, 2);
select gnum('Platz 5+6: Team 1 (Sieger Platz 3)', 'super', $$select count(*) from tournament_players tp join tournament_teams t on tp.player_id in (t.p1,t.p2)
   where t.team_no=1 and tp.final_rank in (5,6)$$, 2);
select gnum('Alle 10 platziert, alle frei', 'super', $$select count(*) from tournament_players where final_rank is not null and status='done'$$, 10);
select gtst('Danach wieder freie Spiele', :'U2', $$select create_lobby('double','full',5::smallint,1::smallint,null)$$, 'ok');

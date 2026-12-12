-- Prüfung Turnier Stufe 1: Anlegen, Anmelden, Öffnen, Einchecken, Vorrunde (Auslosung, Freilose, Warteschlange),
-- Ergebnis/Zeit, Kurz weg, Ich gehe, Späteinstieg, Tabelle 2/1/0, Sperren, Beenden, wöchentlich.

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

\echo
select '== Anlegen ==';
select gtst('P10 (nicht in der Gruppe) darf nicht anlegen', :'U10',
  $$select tour_create((select id from t3 where name='G'),'X',null,null,true,'{"kind":"once"}'::jsonb,now())$$, 'err');
select gtst('P05 (Mitglied, kein Admin) legt an', :'U5',
  $$select tour_create((select id from t3 where name='G'),'Dienstags-DYP','{"gps":5}'::jsonb,
     array[(select id from t3 where name='Tisch 1'),(select id from t3 where name='Tisch 2')],true,'{"kind":"weekly"}'::jsonb,now() + interval '1 hour')$$, 'ok');
insert into t3 select 'T', id from tournaments;
insert into tv select 'code', code from tournaments;
select gtst('Fremder Tisch wird abgewiesen', :'U5',
  $$select tour_create((select id from t3 where name='G'),'Fremd',null,array[gen_random_uuid()],false,'{"kind":"once"}'::jsonb,now())$$, 'err');
select gtxt('Ohne Konto sichtbar (Zuschauen per Code)', null, $$select tour_view((select v from tv where k='code'))->>'name'$$, 'Dienstags-DYP');
select gtxt('… Check-in-Code ist für Zuschauer nicht sichtbar', null, $$select coalesce(tour_view((select v from tv where k='code'))->'edition'->>'checkin','null')$$, 'null');
select gnum('Öffentliche Liste ohne Konto', null, $$select jsonb_array_length(tour_list(''))$$, 1);
select gnum('Suche nach Gruppenname', null, $$select jsonb_array_length(tour_list('kneipe'))$$, 1);
select gnum('Direkter Tabellenzugriff gesperrt', 'super', $$select count(*) from information_schema.role_table_grants where table_name like 'tournament%' and grantee in ('anon','authenticated')$$, 0);
select gtst('Ohne Konto kein Anlegen', null,
  $$select tour_create((select id from t3 where name='G'),'X',null,null,true,'{"kind":"once"}'::jsonb,now())$$, 'err');

\echo
select '== Anmelden ==';
select gtxt('P10 (nicht Mitglied) meldet sich an', :'U10', $$select tour_register((select v from tv where k='code'))$$, 'registered');
select gtxt('… doppelt ist harmlos', :'U10', $$select tour_register((select v from tv where k='code'))$$, 'registered');
select gtxt('P10 sieht seine Anmeldung', :'U10', $$select tour_view((select v from tv where k='code'))->'me'->>'status'$$, 'registered');
select gtst('Einchecken geht vor dem Öffnen nicht', :'U10', $$select tour_checkin('XXXXXX')$$, 'err');
select gtst('Runde vor dem Öffnen geht nicht', :'U5', $$select tour_round((select id from t3 where name='T'))$$, 'err');

\echo
select '== Öffnen, Einchecken ==';
select gtst('P02 (keine Leitung) darf nicht öffnen', :'U2', $$select tour_open((select id from t3 where name='T'))$$, 'err');
select gtst('Leitung öffnet', :'U5', $$insert into tv select 'ci', tour_open((select id from t3 where name='T'))$$, 'ok');
select gtst('Gruppenadmin P01 darf auch', :'U1', $$select tour_open((select id from t3 where name='T'))$$, 'ok');
select gnum('Check-in-Code hat 6 Zeichen', 'super', $$select length(v) from tv where k='ci'$$, 6);
select gtxt('Leitung sieht den Check-in-Code', :'U5', $$select (tour_view((select v from tv where k='code'))->'edition'->>'checkin') = (select v from tv where k='ci')$$, 'true');
select gtst('Falscher Code', :'U2', $$select tour_checkin('ZZZZZZ')$$, 'err');
do $$ begin for i in 1..10 loop
  perform set_config('request.jwt.claim.sub', uid_of(i), true);
  set local role authenticated;
  perform tour_checkin((select v from tv where k='ci'));
  reset role;
end loop; end $$;
select gnum('10 eingecheckt (P01..P10, auch ohne vorherige Anmeldung)', 'super', $$select count(*) from tournament_players where status='active'$$, 10);
select gmsg('Eingecheckt: keine freie Lobby', :'U2', $$select create_lobby('double','full',5::smallint,1::smallint,null)$$, 'Turnier');
select gmsg('Turniertisch für Lobbys gesperrt', 'super',
  $$insert into lobbies (host_id, table_id) values ((select id from t3 where name='P11'), (select id from t3 where name='Tisch 1'))$$, 'Turnier');
select gtst('Tisch 3 bleibt frei', 'super',
  $$insert into lobbies (host_id, table_id) values ((select id from t3 where name='P11'), (select id from t3 where name='Tisch 3'))$$, 'ok');

\echo
select '== Runde 1 ==';
select gtst('P02 darf keine Runde starten', :'U2', $$select tour_round((select id from t3 where name='T'))$$, 'err');
select gjson('Runde 1: 2 Partien, 2 Freilose', :'U5', $$select tour_round((select id from t3 where name='T'))$$, 'byes', '2');
select gnum('… beide Tische belegt', 'super', $$select count(*) from tournament_slots where state='playing'$$, 2);
select gnum('… je Partie 4 verschiedene Spieler', 'super', $$select count(*) from tournament_slots where array_length(array(select distinct unnest(array[p1,p2,p3,p4])),1)=4$$, 2);
select gnum('… Spiele laufen, Konto-Spieler zählen am eigenen Handy', 'super',
  $$select count(*) from match_players mp join matches m on m.id=mp.match_id where m.edition_id is not null and m.state='running' and mp.device='own'$$, 8);
select gtxt('… Ausgabe in der Vorrunde', 'super', $$select state from tournament_editions where opened_at is not null$$, 'prelim');
insert into t3 select 'S1', id from tournament_slots order by ord limit 1;
insert into t3 select 'S2', id from tournament_slots order by ord offset 1 limit 1;
insert into t3 select 'M1', match_id from tournament_slots where id=(select id from t3 where name='S1');
insert into t3 select 'M2', match_id from tournament_slots where id=(select id from t3 where name='S2');
-- Tore: Spieler p1 (Team 1) trifft 5x selbst
create function goal_as(p_match uuid, p_who uuid, p_team int) returns void language plpgsql as $$
declare u text; begin
  select user_id::text into u from players where id = p_who;
  perform set_config('request.jwt.claim.sub', u, true);
  set local role authenticated;
  perform record_goal(p_match, p_team::smallint);
  reset role;
end $$;
select goal_as((select id from t3 where name='M1'), (select p2 from tournament_slots where id=(select id from t3 where name='S1')), 1) from generate_series(1,5);
select gtxt('Partie 1 fertig → sofort bestätigt', 'super', $$select state from matches where id=(select id from t3 where name='M1')$$, 'confirmed');
select gtxt('… Platz in der Schlange erledigt', 'super', $$select state from tournament_slots where id=(select id from t3 where name='S1')$$, 'done');
select gnum('… Elo gerechnet (4 Einträge)', 'super', $$select count(*) from rating_history where match_id=(select id from t3 where name='M1')$$, 4);
select gnum('… Tisch frei, aber Runde 1 hat nichts mehr in der Schlange', 'super', $$select count(*) from tournament_slots where state='playing'$$, 1);

\echo
select '== Runde 2 überlappend ==';
select gjson('Runde 2 startet, obwohl Partie 2 noch läuft', :'U5', $$select tour_round((select id from t3 where name='T'))$$, 'games', '2');
select gnum('Niemand hat zwei Freilose', 'super', $$select coalesce(max(c),0) from (select count(*) c from tournament_byes group by player_id) z$$, 1);
select gnum('Freier Tisch hat eine Partie ohne Spieler aus der laufenden', 'super', $$
  select count(*) from tournament_slots a join tournament_slots b on b.id=(select id from t3 where name='S2')
   where a.state='playing' and a.id<>b.id
     and array[a.p1,a.p2,a.p3,a.p4] && array[b.p1,b.p2,b.p3,b.p4]$$, 0);
select gnum('Spielende (Tabelle)', null, $$select jsonb_array_length(tour_view((select v from tv where k='code'))->'standings')$$, 10);

\echo
select '== Abbrechen/Korrigieren nur über die Leitung ==';
select gmsg('Spieler kann Turnierspiel nicht abbrechen lassen', 'super',
  $$update matches set end_req='cancel' where id=(select id from t3 where name='M2')$$, 'Turnierleitung');
select gmsg('… und nicht wieder öffnen', 'super',
  $$update matches set state='running' where id=(select id from t3 where name='M1')$$, 'Turnierleitung');
select gmsg('… und nicht löschen', 'super', $$delete from matches where id=(select id from t3 where name='M1')$$, 'Turnierleitung');

\echo
select '== Ergebnis eintragen, Unentschieden ==';
select gtst('Mitspieler darf kein Ergebnis eintragen', :'U2', $$select tour_result((select id from t3 where name='M2'),3::smallint,3::smallint)$$, 'err');
select gtst('Leitung trägt 3:3 ein', :'U5', $$select tour_result((select id from t3 where name='M2'),3::smallint,3::smallint)$$, 'ok');
select gtxt('… Unentschieden', 'super', $$select winner_team::text from match_sets where match_id=(select id from t3 where name='M2')$$, '0');
select gtxt('… bestätigt', 'super', $$select state from matches where id=(select id from t3 where name='M2')$$, 'confirmed');
select gtst('Korrektur auf 5:2', :'U5', $$select tour_result((select id from t3 where name='M2'),5::smallint,2::smallint)$$, 'ok');
select gtxt('… Sieger Team 1', 'super', $$select winner_team::text from match_sets where match_id=(select id from t3 where name='M2')$$, '1');
select gtxt('… wieder bestätigt', 'super', $$select state from matches where id=(select id from t3 where name='M2')$$, 'confirmed');
select gnum('Punkte gesamt: 2 Siege × 2 Spieler × 2 + 4 Freilose', null,
  $$select sum((x->>'pts')::int) from jsonb_array_elements(tour_view((select v from tv where k='code'))->'standings') x$$, 12);
select gtxt('Tabelle: absteigend nach Punkten, vorn ein Sieger', null,
  $$select ((s->0->>'w')::int >= 1 and (select bool_and(true) from generate_series(1, jsonb_array_length(s)-1) i
            where (s->(i-1)->>'pts')::int >= (s->i->>'pts')::int))::text
      from (select tour_view((select v from tv where k='code'))->'standings' s) z$$, 'true');

\echo
select '== Runde 3 (Schlange) ==';
select gjson('Runde 3 startet', :'U5', $$select tour_round((select id from t3 where name='T'))$$, 'round', '3');
select gnum('… Partien warten in der Schlange', 'super', $$select count(*) from tournament_slots where state='queued'$$, 2);
select gnum('… kein Partner doppelt über 3 Runden', 'super', $$
  select count(*) from (select least(a,b) x, greatest(a,b) y from (
      select p1 a, p2 b from tournament_slots where state<>'void' union all select p3, p4 from tournament_slots where state<>'void') z
     group by 1, 2 having count(*) > 1) w$$, 0);

\echo
select '== Kurz weg ==';
create function first_queued(p int) returns uuid language sql as $$
  select s.id from tournament_slots s join tournament_rounds r on r.id=s.round_id
   where s.state='queued' and (select id from players where nickname='P'||lpad(p::text,2,'0')) in (s.p1,s.p2,s.p3,s.p4)
   order by r.no, s.ord limit 1 $$;
grant execute on function first_queued(int) to public;
insert into tv select 'qp', (select nickname from players where id in (select unnest(array[p1,p2,p3,p4]) from tournament_slots where state='queued') order by nickname limit 1);
insert into tv select 'qs', first_queued(substr((select v from tv where k='qp'),2)::int);
do $$ begin
  perform set_config('request.jwt.claim.sub', uid_of(substr((select v from tv where k='qp'),2)::int), true);
  set local role authenticated; perform tour_away((select id from t3 where name='T')); reset role;
end $$;
select gtxt('… seine Partie steht jetzt ganz hinten', 'super',
  $$select ((select ord from tournament_slots where id=(select v from tv where k='qs')::uuid) = (select max(ord) from tournament_slots))::text$$, 'true');
select gtst('Ohne wartende Partie: Fehler', :'U11', $$select tour_away((select id from t3 where name='T'))$$, 'err');

\echo
select '== Späteinstieg ==';
select gtst('P11 checkt nach 2 Runden ein', :'U11', $$select tour_checkin((select v from tv where k='ci'))$$, 'ok');
select gnum('… 3 Punkte für 3 verpasste Runden', null,
  $$select (x->>'pts')::int from jsonb_array_elements(tour_view((select v from tv where k='code'))->'standings') x where x->>'nick'='P11'$$, 3);

\echo
select '== Ich gehe ==';
insert into tv select 'lp', (select nickname from players p where exists (select 1 from tournament_slots s where s.state='queued' and p.id in (s.p1,s.p2,s.p3,s.p4)) order by nickname desc limit 1);
do $$ begin
  perform set_config('request.jwt.claim.sub', uid_of(substr((select v from tv where k='lp'),2)::int), true);
  set local role authenticated; perform tour_leave((select id from t3 where name='T')); reset role;
end $$;
select gtxt('… Status left', 'super', $$select status from tournament_players where player_id=(select id from players where nickname=(select v from tv where k='lp'))$$, 'left');
select gnum('… keine wartende Partie mehr mit ihm', 'super', $$select count(*) from tournament_slots s where s.state in ('queued','playing')
   and (select id from players where nickname=(select v from tv where k='lp')) in (s.p1,s.p2,s.p3,s.p4)$$, 0);
select gnum('… bleibt in der Tabelle', null,
  $$select count(*) from jsonb_array_elements(tour_view((select v from tv where k='code'))->'standings') x where x->>'nick'=(select v from tv where k='lp')$$, 1);

\echo
select '== Zeitlimit ==';
select gtst('Leitung setzt 1 Minute', :'U5', $$select tour_update((select id from t3 where name='T'),'Dienstags-DYP','{"gps":5,"time":1,"draw":true}'::jsonb,
     array[(select id from t3 where name='Tisch 1'),(select id from t3 where name='Tisch 2')],true,'{"kind":"weekly"}'::jsonb,now())$$, 'ok');
-- Laufende Partien beenden, neue bekommen das Zeitlimit
do $$ declare r record; begin
  for r in select match_id from tournament_slots where state='playing' loop
    perform set_config('request.jwt.claim.sub', uid_of(5), true);
    set local role authenticated; perform tour_result(r.match_id, 5::smallint, 1::smallint); reset role;
  end loop;
end $$;
insert into t3 select 'M3', match_id from tournament_slots where state='playing' order by ord limit 1;
select gtxt('Neue Partie hat 1 Minute', 'super', $$select time_limit::text from matches where id=(select id from t3 where name='M3')$$, '1');
select gmsg('… Fehler', :'U5', $$select tour_time_up((select id from t3 where name='M3'))$$, 'Zeit läuft noch');
update matches set started_at = now() - interval '2 minutes' where id=(select id from t3 where name='M3');
select goal_as((select id from t3 where name='M3'), (select p3 from tournament_slots where match_id=(select id from t3 where name='M3')), 2);
do $$ declare u text; begin
  select user_id::text into u from players where id=(select p4 from tournament_slots where match_id=(select id from t3 where name='M3'));
  perform set_config('request.jwt.claim.sub', u, true);
  set local role authenticated; perform tour_time_up((select id from t3 where name='M3')); reset role;
end $$;
select gtxt('… 0:1 zählt, Team 2 gewinnt', 'super', $$select winner_team::text from match_sets where match_id=(select id from t3 where name='M3')$$, '2');
select gtxt('… bestätigt', 'super', $$select state from matches where id=(select id from t3 where name='M3')$$, 'confirmed');

\echo
select '== Tisch raus, Beenden ==';
select gtst('Leitung nimmt Tisch 2 raus', :'U5', $$select tour_table((select id from t3 where name='T'),(select id from t3 where name='Tisch 2'),false)$$, 'ok');
select gnum('… dort läuft nichts mehr (0:0 zurück in die Schlange)', 'super',
  $$select count(*) from tournament_slots where state='playing' and table_id=(select id from t3 where name='Tisch 2')
     and exists (select 1 from goals g where g.match_id=tournament_slots.match_id) is false$$, 0);
select goal_as(match_id, p1, 1) from tournament_slots where state='playing';
select gmsg('Beenden mit laufender Partie (mit Tor) geht nicht', :'U5', $$select tour_finish((select id from t3 where name='T'), false)$$, 'laufen noch');
do $$ declare r record; begin
  for r in select match_id from tournament_slots where state='playing' loop
    perform set_config('request.jwt.claim.sub', uid_of(5), true);
    set local role authenticated; perform tour_result(r.match_id, 2::smallint, 2::smallint); reset role;
  end loop;
end $$;
select gtst('Leitung beendet', :'U5', $$select tour_finish((select id from t3 where name='T'), false)$$, 'ok');
select gtxt('… Ausgabe beendet', 'super', $$select state from tournament_editions where opened_at is not null$$, 'finished');
select gnum('… Platzierungen vergeben', 'super', $$select count(*) from tournament_players where final_rank is not null$$, 11);
select gnum('… wöchentlich: weiter 4 Termine geplant', 'super', $$select count(*) from tournament_editions where state='signup'$$, 4);
select gtst('Danach wieder frei: Lobby geht', :'U2', $$select create_lobby('double','full',5::smallint,1::smallint,null)$$, 'ok');
select gtxt('Nächster Termin: gleicher Code, neu anmelden', :'U2', $$select tour_register((select v from tv where k='code'))$$, 'registered');
select gtst('Turnier löschen (Leitung)', :'U5', $$select tour_delete((select id from t3 where name='T'))$$, 'ok');
select gnum('… nicht mehr in der Liste', null, $$select jsonb_array_length(tour_list(''))$$, 0);

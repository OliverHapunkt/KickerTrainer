-- Prüfung Turnier-Termine v3.81: Rhythmus (wöchentlich, 2-wöchentlich, monatlich n-ter Wochentag, eigene Termine),
-- absagen, verschieben, Zusatztermin, pausieren, fortsetzen, beenden, Anmeldung je Termin, Zuschauen einer Partie.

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

create function berl(ts timestamptz) returns timestamp language sql as $$ select ts at time zone 'Europe/Berlin' $$;
grant execute on function berl(timestamptz) to public;
-- nächster Dienstag 20:00 (Berlin), mindestens morgen
insert into tv select 'tue', to_char(d, 'YYYY-MM-DD') from (select d::date d from generate_series(current_date + 1, current_date + 8, '1 day') d where extract(dow from d) = 2 limit 1) z;
create function tix() returns uuid[] language sql as $$ select array[(select id from t3 where name='Tisch 1')] $$;
grant execute on function tix() to public;

\echo
select '== Wöchentlich ==';
select gtst('Wöchentlich dienstags 20 Uhr', :'U5',
  $$select tour_create((select id from t3 where name='G'),'Dienstag',null,tix(),true,'{"kind":"weekly"}'::jsonb,
     ((select v from tv where k='tue')::date + time '20:00') at time zone 'Europe/Berlin')$$, 'ok');
insert into t3 select 'TW', id from tournaments where name='Dienstag';
insert into tv select 'cw', code from tournaments where name='Dienstag';
select gnum('… 4 Termine im Voraus', 'super', $$select count(*) from tournament_editions where tournament_id=(select id from t3 where name='TW') and state='signup'$$, 4);
select gnum('… alle dienstags 20:00', 'super', $$select count(*) from tournament_editions where tournament_id=(select id from t3 where name='TW')
   and extract(dow from berl(starts_at))=2 and to_char(berl(starts_at),'HH24:MI')='20:00'$$, 4);
select gnum('… im Wochenabstand', 'super', $$select count(distinct (berl(starts_at)::date - (select v from tv where k='tue')::date)) from tournament_editions
   where tournament_id=(select id from t3 where name='TW') and (berl(starts_at)::date - (select v from tv where k='tue')::date) in (0,7,14,21)$$, 4);
select gtxt('Rhythmus in der Ansicht', null, $$select tour_view((select v from tv where k='cw'))->'schedule'->>'kind'$$, 'weekly');
select gnum('… 3 weitere Termine unter „upcoming“', null, $$select jsonb_array_length(tour_view((select v from tv where k='cw'))->'upcoming')$$, 3);

\echo
select '== Anmeldung je Termin ==';
insert into tv select 'e2', id::text from tournament_editions where tournament_id=(select id from t3 where name='TW') order by starts_at offset 1 limit 1;
select gtxt('P02 meldet sich für den 2. Termin an', :'U2', $$select tour_register((select v from tv where k='cw'), (select v from tv where k='e2')::uuid)$$, 'registered');
select gtxt('… in der Ansicht beim 2. Termin vermerkt', :'U2',
  $$select x->>'mine' from jsonb_array_elements(tour_view((select v from tv where k='cw'))->'upcoming') x where x->>'id'=(select v from tv where k='e2')$$, 'registered');
select gtxt('… beim 1. Termin nicht', :'U2', $$select coalesce(tour_view((select v from tv where k='cw'))->'me'->>'status','–')$$, '–');
select gtst('P02 meldet sich vom 2. Termin ab', :'U2', $$select tour_leave((select id from t3 where name='TW'), (select v from tv where k='e2')::uuid)$$, 'ok');
select gnum('… weg', 'super', $$select count(*) from tournament_players where edition_id=(select v from tv where k='e2')::uuid$$, 0);
select gtxt('P02 wieder angemeldet (für Pause-Test)', :'U2', $$select tour_register((select v from tv where k='cw'), (select v from tv where k='e2')::uuid)$$, 'registered');

\echo
select '== Absagen, wieder ansetzen, verschieben, Zusatztermin ==';
insert into tv select 'e1', id::text from tournament_editions where tournament_id=(select id from t3 where name='TW') order by starts_at limit 1;
select gtst('P02 (keine Leitung) darf nicht absagen', :'U2', $$select tour_edition((select v from tv where k='e1')::uuid,'cancel')$$, 'err');
select gtst('Leitung sagt den 1. Termin ab', :'U5', $$select tour_edition((select v from tv where k='e1')::uuid,'cancel')$$, 'ok');
select gnum('… nachgeplant: wieder 4 geplante Termine', 'super', $$select count(*) from tournament_editions where tournament_id=(select id from t3 where name='TW') and state='signup'$$, 4);
select gtxt('… abgesagter Tag wird nicht neu angelegt', 'super', $$select count(*)::text from tournament_editions where tournament_id=(select id from t3 where name='TW')
   and berl(starts_at)::date=(select v from tv where k='tue')::date$$, '1');
select gtxt('… nächster Termin ist jetzt der 2.', null, $$select (tour_view((select v from tv where k='cw'))->'edition'->>'id')=(select v from tv where k='e2')$$, 'true');
select gtst('Wieder ansetzen', :'U5', $$select tour_edition((select v from tv where k='e1')::uuid,'restore')$$, 'ok');
select gtxt('… nächster Termin wieder der 1.', null, $$select (tour_view((select v from tv where k='cw'))->'edition'->>'id')=(select v from tv where k='e1')$$, 'true');
select gtst('Verschieben auf Mittwoch 19 Uhr', :'U5', $$select tour_edition((select v from tv where k='e1')::uuid,'move',
   ((select v from tv where k='tue')::date + 1 + time '19:00') at time zone 'Europe/Berlin')$$, 'ok');
select gtxt('… verschoben', 'super', $$select to_char(berl(starts_at),'Dy HH24:MI') from tournament_editions where id=(select v from tv where k='e1')::uuid$$, 'Wed 19:00');
select gtst('Zusatztermin Samstag', :'U5', $$select tour_edition_add((select id from t3 where name='TW'),
   ((select v from tv where k='tue')::date + 4 + time '18:00') at time zone 'Europe/Berlin')$$, 'ok');
select gtst('… am selben Tag kein zweiter', :'U5', $$select tour_edition_add((select id from t3 where name='TW'),
   ((select v from tv where k='tue')::date + 4 + time '21:00') at time zone 'Europe/Berlin')$$, 'err');
select gtst('Termin in der Vergangenheit geht nicht', :'U5', $$select tour_edition_add((select id from t3 where name='TW'), now() - interval '2 days')$$, 'err');

\echo
select '== Pausieren, fortsetzen, beenden ==';
select gtst('Pause für 3 Wochen', :'U5', $$select tour_series((select id from t3 where name='TW'),'pause',now() + interval '20 days')$$, 'ok');
select gnum('… in der Pause kein geplanter Termin', 'super', $$select count(*) from tournament_editions where tournament_id=(select id from t3 where name='TW')
   and state='signup' and starts_at < now() + interval '20 days'$$, 0);
select gtxt('… Termin mit Anmeldung wird abgesagt, nicht gelöscht', 'super', $$select state from tournament_editions where id=(select v from tv where k='e2')::uuid$$, 'cancelled');
select gnum('… nach der Pause wieder 4 Termine', 'super', $$select count(*) from tournament_editions where tournament_id=(select id from t3 where name='TW') and state='signup'$$, 4);
select gtst('Fortsetzen', :'U5', $$select tour_series((select id from t3 where name='TW'),'resume')$$, 'ok');
select gtxt('… Pause aufgehoben', 'super', $$select coalesce(paused_until::text,'null') from tournaments where id=(select id from t3 where name='TW')$$, 'null');
select gtst('Bis auf Weiteres pausieren', :'U5', $$select tour_series((select id from t3 where name='TW'),'pause',null)$$, 'ok');
select gnum('… keine geplanten Termine', 'super', $$select count(*) from tournament_editions where tournament_id=(select id from t3 where name='TW') and state='signup'$$, 0);
select gtst('Fortsetzen', :'U5', $$select tour_series((select id from t3 where name='TW'),'resume')$$, 'ok');
select gnum('… wieder 4', 'super', $$select count(*) from tournament_editions where tournament_id=(select id from t3 where name='TW') and state='signup'$$, 4);
select gtst('Serie beenden', :'U5', $$select tour_series((select id from t3 where name='TW'),'end')$$, 'ok');
select gnum('… keine geplanten Termine mehr', 'super', $$select count(*) from tournament_editions where tournament_id=(select id from t3 where name='TW') and state='signup'$$, 0);
select gtxt('… beendet in der Ansicht', null, $$select tour_view((select v from tv where k='cw'))->>'ended'$$, 'true');

\echo
select '== Alle 2 Wochen, monatlich, eigene Termine ==';
select gtst('Alle 2 Wochen', :'U5', $$select tour_create((select id from t3 where name='G'),'Zweiwoechig',null,tix(),false,'{"kind":"biweekly"}'::jsonb,
     ((select v from tv where k='tue')::date + time '20:00') at time zone 'Europe/Berlin')$$, 'ok');
select gnum('… 14 Tage Abstand', 'super', $$select count(*) from tournament_editions e join tournaments t on t.id=e.tournament_id where t.name='Zweiwoechig'
   and (berl(e.starts_at)::date - (select v from tv where k='tue')::date) in (0,14,28,42)$$, 4);
select gtst('Jeden 1. Samstag', :'U5', $$select tour_create((select id from t3 where name='G'),'Erster Samstag',null,tix(),false,'{"kind":"monthly","dow":6,"nth":1,"time":"18:30"}'::jsonb, now() + interval '1 day')$$, 'ok');
select gnum('… 4 Termine, alle 1. Samstag 18:30', 'super', $$select count(*) from tournament_editions e join tournaments t on t.id=e.tournament_id where t.name='Erster Samstag'
   and extract(dow from berl(e.starts_at))=6 and extract(day from berl(e.starts_at)) <= 7 and to_char(berl(e.starts_at),'HH24:MI')='18:30'$$, 4);
select gtst('Jeden letzten Freitag', :'U5', $$select tour_create((select id from t3 where name='G'),'Letzter Freitag',null,tix(),false,'{"kind":"monthly","dow":5,"nth":-1,"time":"20:00"}'::jsonb, now() + interval '1 day')$$, 'ok');
select gnum('… alle letzter Freitag im Monat', 'super', $$select count(*) from tournament_editions e join tournaments t on t.id=e.tournament_id where t.name='Letzter Freitag'
   and extract(dow from berl(e.starts_at))=5 and extract(month from berl(e.starts_at) + interval '7 days') <> extract(month from berl(e.starts_at))$$, 4);
select gtst('Eigene Termine (einer in der Vergangenheit)', :'U5', $$select tour_create((select id from t3 where name='G'),'Unregelmaessig',null,tix(),false,
   jsonb_build_object('kind','dates','dates',jsonb_build_array(to_char(now() at time zone 'Europe/Berlin' + interval '3 days','YYYY-MM-DD"T"19:00'),
     to_char(now() at time zone 'Europe/Berlin' + interval '10 days','YYYY-MM-DD"T"20:30'), to_char(now() at time zone 'Europe/Berlin' - interval '3 days','YYYY-MM-DD"T"19:00'))),
   now() + interval '3 days')$$, 'ok');
select gnum('… 2 Termine (Vergangenheit fällt weg)', 'super', $$select count(*) from tournament_editions e join tournaments t on t.id=e.tournament_id where t.name='Unregelmaessig'$$, 2);

\echo
select '== Jetzt starten ==';
select gtst('Einmalig, jetzt', :'U5', $$select tour_create((select id from t3 where name='G'),'Spontan',null,tix(),false,'{"kind":"once"}'::jsonb, now())$$, 'ok');
insert into t3 select 'TS', id from tournaments where name='Spontan';
select gtst('… sofort öffnen', :'U5', $$select tour_open((select id from t3 where name='TS'))$$, 'ok');
select gtxt('… Check-in läuft', 'super', $$select state from tournament_editions where tournament_id=(select id from t3 where name='TS')$$, 'open');

\echo
select '== Zuschauen einer Partie ==';
insert into tv select 'cs', code from tournaments where name='Spontan';
insert into tv select 'sci', checkin_code from tournament_editions where tournament_id=(select id from t3 where name='TS');
do $$ begin for i in 1..4 loop
  perform set_config('request.jwt.claim.sub', uid_of(i), true);
  set local role authenticated;
  perform tour_checkin((select v from tv where k='sci'));
  reset role;
end loop; end $$;
select gtst('Runde 1', :'U5', $$select tour_round((select id from t3 where name='TS'))$$, 'ok');
insert into t3 select 'SM', match_id from tournament_slots where state='playing' and edition_id=(select id from tournament_editions where tournament_id=(select id from t3 where name='TS'));
insert into goals (match_id, set_no, seq, team, scorer_id, scorer_position, t, by_player)
  select (select id from t3 where name='SM'), 1, 1, 1, p1, 'off', now(), p1 from tournament_slots where match_id=(select id from t3 where name='SM');
select gnum('Ohne Konto mit Code: Tore sichtbar', null, $$select jsonb_array_length(tour_match_view((select id from t3 where name='SM'),(select v from tv where k='cs'))->'goals')$$, 1);
select gnum('… 4 Spieler mit Namen', null, $$select jsonb_array_length(tour_match_view((select id from t3 where name='SM'),(select v from tv where k='cs'))->'players')$$, 4);
select gtst('Ohne Code (nicht öffentlich): nicht sichtbar', null, $$select tour_match_view((select id from t3 where name='SM'))$$, 'err');
select gtst('Gruppenmitglied ohne Code: sichtbar', :'U2', $$select tour_match_view((select id from t3 where name='SM'))$$, 'ok');

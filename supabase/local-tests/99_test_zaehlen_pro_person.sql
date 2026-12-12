-- Prüfung Zählen pro Person (v3.79): count_mode, Sperre der Einzelknöpfe, Gäste mit eigenem Handy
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

insert into auth.users (id, email) values
  ('aaaa1111-0000-4000-8000-00000000000a', 'h@example.org'),
  ('bbbb2222-0000-4000-8000-00000000000b', 'b@example.org'),
  ('cccc3333-0000-4000-8000-00000000000c', 'c@example.org'),
  ('dddd4444-0000-4000-8000-00000000000d', 'd@example.org'),
  ('eeee5555-0000-4000-8000-00000000000e', 'e@example.org');
\set H 'aaaa1111-0000-4000-8000-00000000000a'
\set B 'bbbb2222-0000-4000-8000-00000000000b'
\set C 'cccc3333-0000-4000-8000-00000000000c'
\set D 'dddd4444-0000-4000-8000-00000000000d'
\set E 'eeee5555-0000-4000-8000-00000000000e'

\echo
select '== Vorbereitung: Doppel, Erweitert, Host+Chris gegen Basti+Dani ==';
select gtst('Nicknames', 'super', $$insert into players (user_id,nickname,kind) values
  ('aaaa1111-0000-4000-8000-00000000000a','Host','account'),
  ('bbbb2222-0000-4000-8000-00000000000b','Basti','account'),
  ('cccc3333-0000-4000-8000-00000000000c','Chris','account'),
  ('dddd4444-0000-4000-8000-00000000000d','Dani','account'),
  ('eeee5555-0000-4000-8000-00000000000e','Emil','account')$$, 'ok');
insert into t3 select nickname, id from players;
select gtst('Lobby (Satz bis 9, ein Satz)', :'H',
  $$select create_lobby('double','full',9::smallint,1::smallint,null)$$, 'ok');
insert into t3 select 'Spiel', id from matches;
insert into t3c select 'Spiel', join_code from matches;
select gtst('Basti tritt bei', :'B', $$select join_match_by_code((select code from t3c where name='Spiel'))$$, 'ok');
select gtst('Chris tritt bei', :'C', $$select join_match_by_code((select code from t3c where name='Spiel'))$$, 'ok');
select gtst('Dani tritt bei', :'D', $$select join_match_by_code((select code from t3c where name='Spiel'))$$, 'ok');
-- Aufstellung festlegen (wie der Host es in der Lobby täte)
update match_players set team = 1, position = 'def' where player_id = (select id from t3 where name='Chris');
update match_players set team = 2, position = 'off' where player_id = (select id from t3 where name='Basti');
update match_players set team = 2, position = 'def' where player_id = (select id from t3 where name='Dani');
select gnum('Aufstellung 2:2 mit Sturm/Abwehr', 'super',
  $$select count(*) from match_players where (team, position) in ((1,'off'),(1,'def'),(2,'off'),(2,'def'))$$, 4);

select gtst('Alle zählen eigenes Handy', 'super', $$update match_players set device='own'$$, 'ok');
select gtst('Start', :'H', $$select start_match((select id from t3 where name='Spiel'))$$, 'ok');

\echo
select '== Alle zählen ==';
select gtst('Emil (nicht im Spiel) darf nicht', :'E', $$select count_mode((select id from t3 where name='Spiel'), true)$$, 'err');
select gtst('Basti: Alle zählen', :'B', $$select count_mode((select id from t3 where name='Spiel'), true)$$, 'ok');
select gtxt('… Basti ist Zähler (host_id)', 'super', $$select (host_id = (select id from t3 where name='Basti'))::text from matches where id=(select id from t3 where name='Spiel')$$, 'true');
select gtxt('… Basti device null', 'super', $$select coalesce(device,'null') from match_players where player_id=(select id from t3 where name='Basti')$$, 'null');
select gtxt('… bisheriger Zähler (Host) zählt nur noch sich', 'super', $$select device from match_players where player_id=(select id from t3 where name='Host')$$, 'own');
select gtxt('… Flag count_all gesetzt', 'super', $$select count_all::text from matches where id=(select id from t3 where name='Spiel')$$, 'true');
select gmsg('Chris (eigenes Handy) ist gesperrt', :'C',
  $$select record_goal((select id from t3 where name='Spiel'), 1::smallint)$$, 'Basti zählt für alle');
select gmsg('Dani auch', :'D',
  $$select record_goal((select id from t3 where name='Spiel'), 2::smallint)$$, 'Basti zählt für alle');
select gjson('Basti zählt für Chris', :'B',
  $$select record_goal((select id from t3 where name='Spiel'), 1::smallint, (select id from t3 where name='Chris'))$$, 'score1', '1');
select gjson('Basti zählt für Dani', :'B',
  $$select record_goal((select id from t3 where name='Spiel'), 2::smallint, (select id from t3 where name='Dani'))$$, 'score2', '1');

\echo
select '== Wieder ich ==';
select gtst('Dani: Nur ich beendet Bastis Alle zählen', :'D', $$select count_mode((select id from t3 where name='Spiel'), false)$$, 'ok');
select gtxt('… Basti zählt wieder nur sich', 'super', $$select device from match_players where player_id=(select id from t3 where name='Basti')$$, 'own');
select gtxt('… Flag zurückgesetzt', 'super', $$select count_all::text from matches where id=(select id from t3 where name='Spiel')$$, 'false');
select gjson('Chris zählt wieder selbst', :'C',
  $$select record_goal((select id from t3 where name='Spiel'), 1::smallint)$$, 'score1', '2');

\echo
select '== Gäste mit eigenem Handy ==';
insert into players (nickname, kind, owner_id) values ('Gast', 'guest', (select id from t3 where name='Chris'));
insert into match_players (match_id, player_id, team, position)
  select (select id from t3 where name='Spiel'), id, 1, null from players where nickname='Gast';
select gjson('Chris zählt das Tor seines Gastes', :'C',
  $$select record_goal((select id from t3 where name='Spiel'), 1::smallint, (select id from players where nickname='Gast'))$$, 'score1', '3');
select gmsg('Dani (anderes Team) kann den Gast nicht zählen', :'D',
  $$select record_goal((select id from t3 where name='Spiel'), 2::smallint, (select id from players where nickname='Gast'))$$, 'nur deine eigenen Tore');
select gnum('… Tor des Gastes mit Eintragendem Chris', 'super',
  $$select count(*) from goals where scorer_id=(select id from players where nickname='Gast') and by_player=(select id from t3 where name='Chris')$$, 1);

\echo
select '== Zurück zu Alle zählen: übernehmen ohne Ruhezeit ==';
select gtst('Dani: Alle zählen', :'D', $$select count_mode((select id from t3 where name='Spiel'), true)$$, 'ok');
select gtst('Chris: Alle zählen übernimmt sofort', :'C', $$select count_mode((select id from t3 where name='Spiel'), true)$$, 'ok');
select gtxt('… Dani wieder eigenes Handy', 'super', $$select device from match_players where player_id=(select id from t3 where name='Dani')$$, 'own');

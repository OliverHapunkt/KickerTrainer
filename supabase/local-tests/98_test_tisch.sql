-- Prüfung Tisch (v3.30): set_match_table, Historie, import_match mit Tisch.
-- Testgerüst wie 30_test_lobby.sql.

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
  ('bbbb2222-0000-4000-8000-00000000000b', 'b@example.org');
\set H 'aaaa1111-0000-4000-8000-00000000000a'
\set B 'bbbb2222-0000-4000-8000-00000000000b'
select gtst('Nicknames', 'super', $$insert into players (user_id,nickname,kind) values
  ('aaaa1111-0000-4000-8000-00000000000a','Host','account'),
  ('bbbb2222-0000-4000-8000-00000000000b','Basti','account')$$, 'ok');
insert into t3 select nickname, id from players;
insert into players (owner_id, nickname, kind) select id, 'Gast1', 'guest' from players where nickname='Host';
insert into t3 select nickname, id from players where nickname='Gast1';

select gtst('Spiel laufend anlegen', 'super', $$insert into matches (id, host_id, mode, detail, goals_per_set, sets_to_win, state, join_code, started_at)
  values ('11111111-0000-4000-8000-000000000001',(select id from t3 where name='Host'),'single','simple',3,1,'running',null,now())$$, 'ok');
insert into match_players (match_id, player_id, team, is_host) values
  ('11111111-0000-4000-8000-000000000001',(select id from t3 where name='Host'),1,true),
  ('11111111-0000-4000-8000-000000000001',(select id from t3 where name='Gast1'),2,false);
insert into match_sets (match_id, set_no, started_at) values ('11111111-0000-4000-8000-000000000001',1,now());

select gtxt('Ohne Angabe: kein Tisch', 'super', $$select coalesce(tbl,'null') from matches where id='11111111-0000-4000-8000-000000000001'$$, 'null');
select gtst('Host setzt Tisch', :'H', $$select set_match_table('11111111-0000-4000-8000-000000000001','leonhart')$$, 'ok');
select gtxt('Tisch gespeichert', 'super', $$select tbl from matches where id='11111111-0000-4000-8000-000000000001'$$, 'leonhart');
select gtst('Fremder darf nicht', :'B', $$select set_match_table('11111111-0000-4000-8000-000000000001','bonzini')$$, 'err');
select gmsg('Unbekannter Tisch abgelehnt', :'H', $$select set_match_table('11111111-0000-4000-8000-000000000001','xyz')$$, 'Unbekannter');
select gtst('Ohne Anmeldung gesperrt', null, $$select set_match_table('11111111-0000-4000-8000-000000000001','bonzini')$$, 'err');
select gtst('Anderer mit Name', :'H', $$select set_match_table('11111111-0000-4000-8000-000000000001','other','  Kneipe Rössle  ')$$, 'ok');
select gtxt('Name getrimmt gespeichert', 'super', $$select tbl_name from matches where id='11111111-0000-4000-8000-000000000001'$$, 'Kneipe Rössle');
select gtst('Anderer ohne Name', :'H', $$select set_match_table('11111111-0000-4000-8000-000000000001','other',null)$$, 'ok');
select gtxt('Ohne Name bleibt leer', 'super', $$select coalesce(tbl_name,'null') from matches where id='11111111-0000-4000-8000-000000000001'$$, 'null');
select gtst('Name zu lang wird gekürzt', :'H', $$select set_match_table('11111111-0000-4000-8000-000000000001','other',repeat('x',80))$$, 'ok');
select gtxt('Auf 40 gekürzt', 'super', $$select char_length(tbl_name)::text from matches where id='11111111-0000-4000-8000-000000000001'$$, '40');
select gtst('Marke löscht den Namen', :'H', $$select set_match_table('11111111-0000-4000-8000-000000000001','bonzini','Rössle')$$, 'ok');
select gtxt('Name weg bei Marke', 'super', $$select coalesce(tbl_name,'null') from matches where id='11111111-0000-4000-8000-000000000001'$$, 'null');
select gtst('null löscht den Tisch', :'H', $$select set_match_table('11111111-0000-4000-8000-000000000001',null)$$, 'ok');
select gnum('Direkt in Tabelle schreiben: 0 Zeilen', :'H', $$with u as (update matches set tbl='bonzini' where id='11111111-0000-4000-8000-000000000001' returning 1) select count(*) from u$$, 0);
select gtst('Tabelle verweigert falschen Wert', 'super', $$update matches set tbl='xyz' where id='11111111-0000-4000-8000-000000000001'$$, 'err');

-- bestätigt: nicht mehr änderbar
update matches set state='confirmed', finished_at=now() where id='11111111-0000-4000-8000-000000000001';
select gmsg('Bestätigtes Spiel: Tisch fest', :'H', $$select set_match_table('11111111-0000-4000-8000-000000000001','bonzini')$$, 'bestätigt');

-- Historie
update matches set state='finished', tbl='garlando' where id='11111111-0000-4000-8000-000000000001';
select gtxt('Historie nennt den Tisch', :'H', $$select my_match_history() -> 0 ->> 'table'$$, 'garlando');
select gtxt('Historie: Name bei Marke leer', :'H', $$select coalesce(my_match_history() -> 0 ->> 'table_name','null')$$, 'null');

-- Offline-Import mit Tisch
select gtst('Import mit Tisch', :'H', $$select import_match('22222222-0000-4000-8000-000000000002','single','simple',3::smallint,1::smallint,
  jsonb_build_array(jsonb_build_object('player_id',(select id from t3 where name='Host'),'team',1,'position',null),
                    jsonb_build_object('player_id',(select id from t3 where name='Gast1'),'team',2,'position',null)),
  'ranked',null,
  jsonb_build_array(jsonb_build_object('team',1,'t',extract(epoch from now()-interval '2 hours')*1000),
                    jsonb_build_object('team',1,'t',extract(epoch from now()-interval '119 minutes')*1000),
                    jsonb_build_object('team',1,'t',extract(epoch from now()-interval '118 minutes')*1000)),
  now() - interval '3 hours', null, 'other', 'Sportheim')$$, 'ok');
select gtxt('Import: Tisch gesetzt', 'super', $$select tbl || '/' || coalesce(tbl_name,'') from matches where id='22222222-0000-4000-8000-000000000002'$$, 'other/Sportheim');
select gnum('Import: Spiel trotzdem durch', 'super', $$select count(*) from matches where id='22222222-0000-4000-8000-000000000002' and state in ('finished','confirmed')$$, 1);
select gtst('Import ohne Tisch geht weiter', :'H', $$select import_match('33333333-0000-4000-8000-000000000003','single','simple',3::smallint,1::smallint,
  jsonb_build_array(jsonb_build_object('player_id',(select id from t3 where name='Host'),'team',1,'position',null),
                    jsonb_build_object('player_id',(select id from t3 where name='Gast1'),'team',2,'position',null)),
  'ranked',null,'[]'::jsonb, now() - interval '1 hour')$$, 'ok');
select gnum('Import ohne Tisch: leer', 'super', $$select count(*) from matches where id='33333333-0000-4000-8000-000000000003' and tbl is null$$, 1);

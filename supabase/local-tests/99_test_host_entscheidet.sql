-- Prüfung Host entscheidet (v3.31): host_end.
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
  ('bbbb2222-0000-4000-8000-00000000000b', 'b@example.org'),
  ('cccc3333-0000-4000-8000-00000000000c', 'c@example.org');
\set H 'aaaa1111-0000-4000-8000-00000000000a'
\set B 'bbbb2222-0000-4000-8000-00000000000b'
\set C 'cccc3333-0000-4000-8000-00000000000c'
select gtst('Nicknames', 'super', $$insert into players (user_id,nickname,kind) values
  ('aaaa1111-0000-4000-8000-00000000000a','Host','account'),
  ('bbbb2222-0000-4000-8000-00000000000b','Basti','account'),
  ('cccc3333-0000-4000-8000-00000000000c','Cleo','account')$$, 'ok');
insert into t3 select nickname, id from players;
insert into players (owner_id, nickname, kind) select id, 'Gast1', 'guest' from players where nickname='Host';
insert into t3 select nickname, id from players where nickname='Gast1';

\set M1 '11111111-0000-4000-8000-000000000001'
\set M2 '11111111-0000-4000-8000-000000000002'
\set M3 '11111111-0000-4000-8000-000000000003'
\set M4 '11111111-0000-4000-8000-000000000004'
insert into matches (id, host_id, mode, detail, goals_per_set, sets_to_win, state, join_code, started_at, category) values
  (:'M1',(select id from t3 where name='Host'),'single','simple',5,1,'running',null,now(),'ranked'),
  (:'M2',(select id from t3 where name='Host'),'single','simple',5,1,'running',null,now(),'ranked'),
  (:'M3',(select id from t3 where name='Host'),'single','simple',5,1,'running',null,now(),'ranked'),
  (:'M4',(select id from t3 where name='Host'),'single','simple',5,1,'running',null,now(),'ranked');
insert into match_players (match_id, player_id, team, is_host)
  select m.id, (select id from t3 where name='Host'), 1, true from matches m
  union all select m.id, (select id from t3 where name='Basti'), 2, false from matches m;

select gtst('Gegner darf nicht allein abbrechen', :'B', $$select host_end('11111111-0000-4000-8000-000000000001','cancel')$$, 'err');
select gtst('Fremde Person darf nicht', :'C', $$select host_end('11111111-0000-4000-8000-000000000001','cancel')$$, 'err');
select gtst('Ohne Anmeldung gesperrt', null, $$select host_end('11111111-0000-4000-8000-000000000001','cancel')$$, 'err');
select gmsg('Löschen eines laufenden Spiels geht nicht', :'H', $$select host_end('11111111-0000-4000-8000-000000000001','delete')$$, 'erst, wenn');
select gmsg('Unbekannte Art', :'H', $$select host_end('11111111-0000-4000-8000-000000000001','xyz')$$, 'Unbekannte');
select gtxt('Host bricht laufendes Spiel allein ab', :'H', $$select host_end('11111111-0000-4000-8000-000000000001','cancel')$$, 'done');
select gtxt('…Spiel ist abgebrochen', 'super', $$select state from matches where id='11111111-0000-4000-8000-000000000001'$$, 'cancelled');
select gmsg('Abgebrochenes nicht nochmal', :'H', $$select host_end('11111111-0000-4000-8000-000000000001','cancel')$$, 'nur, solange');

-- offene Anfrage der Gegenseite wird mit erledigt
update matches set end_req='cancel', end_req_by=(select id from t3 where name='Basti'), end_req_at=now() where id=:'M2';
select gtxt('Host bricht trotz offener Anfrage ab', :'H', $$select host_end('11111111-0000-4000-8000-000000000002','cancel')$$, 'done');
select gnum('…Anfrage ist weg', 'super', $$select count(*) from matches where id='11111111-0000-4000-8000-000000000002' and end_req is not null$$, 0);

-- beendet, nicht in der Wertung: Host löscht allein
update matches set state='finished', finished_at=now() where id=:'M3';
select gtst('Basti darf nicht löschen', :'B', $$select host_end('11111111-0000-4000-8000-000000000003','delete')$$, 'err');
select gmsg('Beendetes Spiel: Abbrechen geht nicht', :'H', $$select host_end('11111111-0000-4000-8000-000000000003','cancel')$$, 'nur, solange');
select gtxt('Host löscht beendetes Spiel allein', :'H', $$select host_end('11111111-0000-4000-8000-000000000003','delete')$$, 'done');
select gnum('…Spiel ist weg', 'super', $$select count(*) from matches where id='11111111-0000-4000-8000-000000000003'$$, 0);

-- bestätigt und gewertet: braucht die Gegenseite
update matches set state='confirmed', finished_at=now() where id=:'M4';
update matches set rated=true where id=:'M4';
select gmsg('Gewertetes Spiel: Host allein verweigert', :'H', $$select host_end('11111111-0000-4000-8000-000000000004','delete')$$, 'Gegenseite zustimmen');
select gnum('…Spiel bleibt', 'super', $$select count(*) from matches where id='11111111-0000-4000-8000-000000000004'$$, 1);
select gtxt('Beantragen geht weiter', :'H', $$select request_end('11111111-0000-4000-8000-000000000004','delete')$$, 'requested');
select gtxt('Gegenseite stimmt zu', :'B', $$select answer_end('11111111-0000-4000-8000-000000000004',true)$$, 'done');
select gnum('…jetzt gelöscht', 'super', $$select count(*) from matches where id='11111111-0000-4000-8000-000000000004'$$, 0);

-- bestätigt, aber nicht gewertet (Host gegen Gäste o. ä.): Host löscht allein
insert into matches (id, host_id, mode, detail, goals_per_set, sets_to_win, state, join_code, started_at, finished_at, category, rated)
  values ('11111111-0000-4000-8000-000000000005',(select id from t3 where name='Host'),'single','simple',5,1,'confirmed',null,now(),now(),'ranked',false);
insert into match_players (match_id, player_id, team, is_host) values
  ('11111111-0000-4000-8000-000000000005',(select id from t3 where name='Host'),1,true),
  ('11111111-0000-4000-8000-000000000005',(select id from t3 where name='Gast1'),2,false);
select gtxt('Bestätigt ohne Wertung: Host löscht allein', :'H', $$select host_end('11111111-0000-4000-8000-000000000005','delete')$$, 'done');

-- Lobby: Host schließt
insert into matches (id, host_id, mode, detail, goals_per_set, sets_to_win, state, join_code, category)
  values ('11111111-0000-4000-8000-000000000006',(select id from t3 where name='Host'),'single','simple',5,1,'lobby','123456','ranked');
select gtxt('Host schließt Lobby', :'H', $$select host_end('11111111-0000-4000-8000-000000000006','cancel')$$, 'done');

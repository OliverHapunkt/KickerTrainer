-- Prüfung Realtime-Klingel (v3.33): rt_ring, Trigger, rt_can.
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
  ('cccc3333-0000-4000-8000-00000000000c', 'c@example.org'),
  ('dddd4444-0000-4000-8000-00000000000d', 'd@example.org'),
  ('eeee5555-0000-4000-8000-00000000000e', 'e@example.org');
\set H 'aaaa1111-0000-4000-8000-00000000000a'
\set B 'bbbb2222-0000-4000-8000-00000000000b'
\set C 'cccc3333-0000-4000-8000-00000000000c'
\set D 'dddd4444-0000-4000-8000-00000000000d'
\set E 'eeee5555-0000-4000-8000-00000000000e'
insert into players (user_id,nickname,kind) values
  ('aaaa1111-0000-4000-8000-00000000000a','Host','account'),
  ('bbbb2222-0000-4000-8000-00000000000b','Basti','account'),
  ('cccc3333-0000-4000-8000-00000000000c','Cleo','account'),
  ('dddd4444-0000-4000-8000-00000000000d','Dani','account'),
  ('eeee5555-0000-4000-8000-00000000000e','Troll','account');
insert into t3 select nickname, id from players;
create table tl (k text primary key, v uuid); grant select on tl to authenticated;

-- Ersatz für Supabases realtime.send: schreibt die Klingeltöne mit
create schema realtime;
create table realtime.log (topic text, event text, at timestamptz default clock_timestamp());
create function realtime.send(payload jsonb, event text, topic text, private boolean)
returns void language plpgsql as $$ begin
  if topic like 'match:boom%' then raise exception 'Kanal kaputt'; end if;
  insert into realtime.log (topic, event) values (topic, event); end $$;

select gtst('Lobby anlegen', :'H', $$select create_lobby('single','simple',3::smallint,1::smallint,null,'ranked',null)$$, 'ok');
insert into tl select 'L', id from lobbies; insert into tl select 'M1', id from matches;
insert into t3c select 'code', code from lobbies;
select gnum('Anlegen klingelt im Spiel-Kanal', 'super', $$select (count(*)>0)::int from realtime.log where topic='match:'||(select v from tl where k='M1')$$, 1);
select gnum('…und im Lobby-Kanal', 'super', $$select (count(*)>0)::int from realtime.log where topic='lobby:'||(select v from tl where k='L')$$, 1);
delete from realtime.log where true;
select gtst('Basti tritt bei', :'B', $$select join_lobby((select code from t3c where name='code'))$$, 'ok');
select gnum('Beitritt klingelt in der Lobby', 'super', $$select (count(*)>0)::int from realtime.log where topic='lobby:'||(select v from tl where k='L')$$, 1);
delete from realtime.log where true;
select gtst('Start', :'H', $$select start_match((select v from tl where k='M1'))$$, 'ok');
delete from realtime.log where true;
select gtst('Tor', :'H', $$select record_goal((select v from tl where k='M1'),1::smallint)$$, 'ok');
select gnum('Ein Tor klingelt im Spiel', 'super', $$select (count(*)>0)::int from realtime.log where topic='match:'||(select v from tl where k='M1')$$, 1);
select gnum('Alles als Ereignis chg', 'super', $$select count(*) from realtime.log where event<>'chg'$$, 0);
-- kaputter Kanal: Tor geht trotzdem
create or replace function realtime.send(payload jsonb, event text, topic text, private boolean)
returns void language plpgsql as $$ begin raise exception 'Kanal kaputt'; end $$;
select gtst('Tor trotz kaputtem Realtime', :'H', $$select record_goal((select v from tl where k='M1'),1::smallint)$$, 'ok');
select gnum('…und gezählt', 'super', $$select score1 from match_sets where match_id=(select v from tl where k='M1')$$, 2);

-- Wer darf hören?
select gtxt('Host hört das Spiel', :'H', $$select rt_can('match:'||(select v from tl where k='M1'))::text$$, 'true');
select gtxt('Basti hört die Lobby', :'B', $$select rt_can('lobby:'||(select v from tl where k='L'))::text$$, 'true');
select gtxt('Cleo hört das Spiel nicht', :'C', $$select rt_can('match:'||(select v from tl where k='M1'))::text$$, 'false');
select gtxt('Cleo hört die Lobby nicht', :'C', $$select rt_can('lobby:'||(select v from tl where k='L'))::text$$, 'false');
select gtxt('Unsinn-Kanal', :'H', $$select rt_can('match:xyz')::text$$, 'false');
select gtxt('Fremde Art', :'H', $$select rt_can('foo:'||(select v from tl where k='M1'))::text$$, 'false');
select gtst('Ohne Anmeldung kein Zugriff', null, $$select rt_can('match:'||(select v from tl where k='M1'))$$, 'err');

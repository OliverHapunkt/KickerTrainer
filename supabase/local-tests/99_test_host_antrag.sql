-- Prüfung Host-Antrag und Lobby-Regeln (v3.34).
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

select gtst('Host legt Lobby an', :'H', $$select create_lobby('single','simple',3::smallint,1::smallint,null,'ranked',null)$$, 'ok');
insert into tl select 'L', id from lobbies; insert into tl select 'M1', id from matches;
insert into t3c select 'code', code from lobbies;
select gtst('Basti', :'B', $$select join_lobby((select code from t3c where name='code'))$$, 'ok');
select gtst('Cleo (Bank)', :'C', $$select join_lobby((select code from t3c where name='code'))$$, 'ok');
insert into players (owner_id, nickname, kind) select id, 'Gast1', 'guest' from players where nickname='Host';

-- Antrag, Host lehnt ab
select gtxt('Basti beantragt', :'B', $$select lobby_claim((select v from tl where k='L'))$$, 'requested');
select gtxt('Antrag sichtbar', :'C', $$select lobby_view((select v from tl where k='L'))->'claim'->>'nickname'$$, 'Basti');
select gmsg('Cleo kann nicht zusätzlich', :'C', $$select lobby_claim((select v from tl where k='L'))$$, 'schon beantragt');
select gtst('Cleo kann nicht antworten', :'C', $$select lobby_claim_answer((select v from tl where k='L'), true)$$, 'err');
select gtxt('Host lehnt ab', :'H', $$select lobby_claim_answer((select v from tl where k='L'), false)$$, 'rejected');
select gtxt('Host bleibt', 'super', $$select (select nickname from players where id=host_id) from lobbies$$, 'Host');
select gtxt('Antrag weg', :'B', $$select coalesce(lobby_view((select v from tl where k='L'))->>'claim','null')$$, 'null');

-- Antrag, Host übergibt
select gtxt('Cleo beantragt', :'C', $$select lobby_claim((select v from tl where k='L'))$$, 'requested');
select gtxt('Cleo zieht zurück', :'C', $$select lobby_claim_answer((select v from tl where k='L'), false)$$, 'withdrawn');
select gtxt('Basti beantragt wieder', :'B', $$select lobby_claim((select v from tl where k='L'))$$, 'requested');
select gtxt('Host übergibt', :'H', $$select lobby_claim_answer((select v from tl where k='L'), true)$$, 'done');
select gtxt('Basti ist Host', 'super', $$select (select nickname from players where id=host_id) from lobbies$$, 'Basti');
select gtxt('…auch des offenen Spiels', 'super', $$select (select nickname from players where id=host_id) from matches where id=(select v from tl where k='M1')$$, 'Basti');

-- Frist: niemand antwortet, nach 60 s wechselt es – auch während eines Spiels
select gtst('Start', :'B', $$select start_match((select v from tl where k='M1'))$$, 'ok');
select gtxt('Host (alt) beantragt zurück', :'H', $$select lobby_claim((select v from tl where k='L'))$$, 'requested');
select gtxt('Vor Ablauf: Basti bleibt', :'C', $$select (select nickname from players where id=(lobby_view((select v from tl where k='L'))->>'host')::uuid)$$, 'Basti');
select gnum('Restzeit um 60 s', :'C', $$select (lobby_view((select v from tl where k='L'))->'claim'->>'left')::int / 10$$, 6);
update lobbies set claim_at = now() - interval '61 seconds';
select gtxt('Nach Ablauf: Host wieder Host', :'C', $$select (select nickname from players where id=(lobby_view((select v from tl where k='L'))->>'host')::uuid)$$, 'Host');
select gtxt('…auch im laufenden Spiel', 'super', $$select (select nickname from players where id=host_id) from matches where id=(select v from tl where k='M1')$$, 'Host');
select gtst('Neuer Host zählt weiter', :'H', $$select record_goal((select v from tl where k='M1'),1::smallint)$$, 'ok');
select gmsg('Alter Host zählt nicht mehr fürs Gegnerteam', :'B', $$select record_goal((select v from tl where k='M1'),1::smallint)$$, 'Host');
select gtst('Tor', :'H', $$select record_goal((select v from tl where k='M1'),1::smallint)$$, 'ok');
select gtst('Tor (Ende)', :'H', $$select record_goal((select v from tl where k='M1'),1::smallint)$$, 'ok');

-- Gast kann nicht Host werden; Gehen eines Antragstellers löscht den Antrag
select gtxt('Cleo beantragt', :'C', $$select lobby_claim((select v from tl where k='L'))$$, 'requested');
select gtst('Cleo geht', :'C', $$select lobby_remove((select v from tl where k='L'))$$, 'ok');
select gtxt('Antrag verfällt mit dem Gehen', 'super', $$select coalesce(claim_by::text,'null') from lobbies$$, 'null');

-- Host geht bewusst: Rolle an den, der am längsten da ist
select gtst('Host geht', :'H', $$select lobby_remove((select v from tl where k='L'))$$, 'ok');
select gtxt('Basti übernimmt automatisch', 'super', $$select (select nickname from players where id=host_id) from lobbies$$, 'Basti');
select gtxt('Lobby offen', 'super', $$select state from lobbies$$, 'open');

-- Letzter geht: Lobby zu
select gtst('Basti geht als Letzter', :'B', $$select lobby_remove((select v from tl where k='L'))$$, 'ok');
select gtxt('Lobby geschlossen', 'super', $$select state from lobbies$$, 'closed');
select gnum('Code weg', 'super', $$select count(*) from lobbies where code is not null$$, 0);

-- Eine Lobby pro Person
select gtst('Dani öffnet Lobby A', :'D', $$select create_lobby('single','simple',3::smallint,1::smallint,null,'ranked',null)$$, 'ok');
delete from t3c; insert into t3c select 'A', code from lobbies where state='open';
select gtst('Cleo tritt A bei', :'C', $$select join_lobby((select code from t3c where name='A'))$$, 'ok');
select gtst('Dani öffnet Lobby B', :'D', $$select create_lobby('single','simple',3::smallint,1::smallint,null,'ranked',null)$$, 'ok');
select gnum('Dani ist nur noch in einer Lobby', 'super', $$select count(*) from lobby_members lm join lobbies l on l.id=lm.lobby_id where l.state='open' and lm.left_at is null and lm.player_id=(select id from t3 where name='Dani')$$, 1);
select gtxt('Lobby A: Cleo ist jetzt Host', 'super', $$select (select nickname from players where id=host_id) from lobbies where code=(select code from t3c where name='A')$$, 'Cleo');
select gtst('Basti tritt A bei', :'B', $$select join_lobby((select code from t3c where name='A'))$$, 'ok');
insert into t3c select 'B', code from lobbies where state='open' and host_id=(select id from t3 where name='Dani');
select gtst('Cleo wechselt zu Lobby B', :'C', $$select join_lobby((select code from t3c where name='B'))$$, 'ok');
select gtxt('Lobby A: Basti übernimmt', 'super', $$select (select nickname from players where id=host_id) from lobbies where code=(select code from t3c where name='A')$$, 'Basti');
select gnum('Cleo nur noch in B', 'super', $$select count(*) from lobby_members lm join lobbies l on l.id=lm.lobby_id where l.state='open' and lm.left_at is null and lm.player_id=(select id from t3 where name='Cleo')$$, 1);

-- Prüfung Nächstes Spiel (v3.31): next_match, successor_of.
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

-- beendetes Doppel mit Regeln und Tisch
insert into matches (id, host_id, mode, detail, goals_per_set, sets_to_win, state, join_code, started_at, win_by, goal_cap, tbl, category)
  values ('11111111-0000-4000-8000-000000000001',(select id from t3 where name='Host'),'single','simple',5,1,'running',null,now(),2,8,'leonhart','casual');
insert into match_players (match_id, player_id, team, is_host) values
  ('11111111-0000-4000-8000-000000000001',(select id from t3 where name='Host'),1,true),
  ('11111111-0000-4000-8000-000000000001',(select id from t3 where name='Basti'),2,false);
insert into match_sets (match_id, set_no, started_at) values ('11111111-0000-4000-8000-000000000001',1,now());

select gmsg('Laufendes Spiel: kein Folgespiel', :'H', $$select next_match('11111111-0000-4000-8000-000000000001')$$, 'noch nicht beendet');

update matches set state='finished', finished_at=now() where id='11111111-0000-4000-8000-000000000001';
select gtst('Ohne Host: auch der Mitspieler legt das Folgespiel an', :'B', $$select next_match('11111111-0000-4000-8000-000000000001')$$, 'ok');
select gtst('Ohne Anmeldung gesperrt', null, $$select next_match('11111111-0000-4000-8000-000000000001')$$, 'err');
select gtst('Host legt Folgespiel an', :'H', $$select next_match('11111111-0000-4000-8000-000000000001')$$, 'ok');
select gnum('Genau ein Folgespiel', 'super', $$select count(*) from matches where prev_match_id='11111111-0000-4000-8000-000000000001'$$, 1);
select gtxt('Folgespiel ist Lobby', 'super', $$select state from matches where prev_match_id='11111111-0000-4000-8000-000000000001'$$, 'lobby');
select gnum('Folgespiel hängt an einer Lobby mit Code', 'super', $$select count(*) from matches m join lobbies l on l.id=m.lobby_id where m.prev_match_id='11111111-0000-4000-8000-000000000001' and l.code is not null$$, 1);
select gnum('Regeln übernommen', 'super', $$select count(*) from matches where prev_match_id='11111111-0000-4000-8000-000000000001' and win_by=2 and goal_cap=8 and goals_per_set=5 and sets_to_win=1 and category='casual' and tbl='leonhart'$$, 1);
select gnum('Aufstellung übernommen', 'super', $$select count(*) from match_players where match_id=(select id from matches where prev_match_id='11111111-0000-4000-8000-000000000001')$$, 2);
select gnum('Teams gleich', 'super', $$select count(*) from match_players a join match_players b on a.player_id=b.player_id and a.team=b.team where a.match_id='11111111-0000-4000-8000-000000000001' and b.match_id=(select id from matches where prev_match_id='11111111-0000-4000-8000-000000000001')$$, 2);
select gtst('Doppeltipp: zweiter Aufruf klappt', :'H', $$select next_match('11111111-0000-4000-8000-000000000001')$$, 'ok');
select gnum('…und legt kein zweites an', 'super', $$select count(*) from matches where prev_match_id='11111111-0000-4000-8000-000000000001'$$, 1);

-- Sichtbarkeit und successor_of
select gtst('Basti findet das Folgespiel', :'B', $$select 1 where successor_of('11111111-0000-4000-8000-000000000001') is not null$$, 'ok');
select gnum('Basti: Folgespiel gefunden', :'B', $$select count(*) from matches where id = successor_of('11111111-0000-4000-8000-000000000001')$$, 1);
select gnum('Cleo (nicht dabei) findet nichts', :'C', $$select count(*) from (select successor_of('11111111-0000-4000-8000-000000000001') s) x where s is not null$$, 0);

-- Platz tauschen in der neuen Lobby: Basti raus, Cleo rein per Code
select gtst('Host entfernt Basti', :'H', $$delete from match_players where match_id=(select id from matches where prev_match_id='11111111-0000-4000-8000-000000000001') and player_id=(select id from t3 where name='Basti')$$, 'ok');
select gnum('Basti findet nach Entfernen nichts mehr', :'B', $$select count(*) from (select successor_of('11111111-0000-4000-8000-000000000001') s) x where s is not null$$, 0);
insert into t3c select 'code', l.code from matches m join lobbies l on l.id=m.lobby_id where m.prev_match_id='11111111-0000-4000-8000-000000000001';
select gtst('Cleo tritt per Code bei', :'C', $$select join_lobby((select code from t3c where name='code'))$$, 'ok');
select gnum('Cleo findet das Folgespiel', :'C', $$select count(*) from matches where id = successor_of('11111111-0000-4000-8000-000000000001')$$, 1);

-- Kette: Folgespiel beendet, daraus das nächste
update matches set state='running', join_code=null where prev_match_id='11111111-0000-4000-8000-000000000001';
update matches set state='confirmed', finished_at=now() where prev_match_id='11111111-0000-4000-8000-000000000001';
select gtst('Kette: Folgespiel vom Folgespiel', :'H', $$select next_match((select id from matches where prev_match_id='11111111-0000-4000-8000-000000000001'))$$, 'ok');
select gnum('Kette: Ein Eintrag mehr', 'super', $$select count(*) from matches where prev_match_id is not null$$, 2);

-- abgebrochenes Folgespiel blockiert kein neues
update matches set state='cancelled', join_code=null where prev_match_id=(select id from matches where prev_match_id='11111111-0000-4000-8000-000000000001');
select gtst('Nach Abbruch neues Folgespiel', :'H', $$select next_match((select id from matches where prev_match_id='11111111-0000-4000-8000-000000000001'))$$, 'ok');



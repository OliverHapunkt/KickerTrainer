-- Prüfung Lobby-Abend (v3.32): Lobby mit festem Code, Bank, Host-Wechsel, Schließen.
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

-- Anlegen
select gtst('Host legt Lobby an (Einzel bis 3)', :'H', $$select create_lobby('single','simple',3::smallint,1::smallint,null,'ranked',null)$$, 'ok');
-- Ablauf „gleiche Aufstellung“ (v3.46): dieser Test prüft das bisherige Verhalten; Rotation in 99_test_rotation.sql
update lobbies set rot = 'same';
insert into tl select 'L', id from lobbies; insert into tl select 'M1', id from matches;
insert into t3c select 'code', code from lobbies;
select gnum('Lobby hat 6-stelligen Code', 'super', $$select count(*) from lobbies where code ~ '^[0-9]{6}$'$$, 1);
select gnum('Erstes Spiel hängt an der Lobby', 'super', $$select count(*) from matches where lobby_id=(select v from tl where k='L')$$, 1);
select gnum('Host ist Mitglied', 'super', $$select count(*) from lobby_members where player_id=(select id from t3 where name='Host')$$, 1);
select gtst('Tabelle direkt nicht lesbar', :'H', $$select count(*) from lobbies$$, 'err');

-- Beitreten: erst Platz, dann Bank
select gtxt('Basti tritt bei und spielt', :'B', $$select join_lobby((select code from t3c where name='code'))->>'seated'$$, 'true');
select gtxt('Cleo tritt bei: Bank', :'C', $$select join_lobby((select code from t3c where name='code'))->>'seated'$$, 'false');
select gnum('Cleo ist Mitglied', 'super', $$select count(*) from lobby_members where player_id=(select id from t3 where name='Cleo') and left_at is null$$, 1);
select gtxt('Cleo sieht die Lobby (Host)', :'C', $$select (lobby_view((select v from tl where k='L'))->>'host')$$, (select id::text from t3 where name='Host'));
select gnum('Cleo sieht drei Mitglieder', :'C', $$select jsonb_array_length(lobby_view((select v from tl where k='L'))->'members')$$, 3);
select gnum('Cleo (Bank) sieht das aktuelle Spiel', :'C', $$select count(*) from matches where id=(select v from tl where k='M1')$$, 1);
select gnum('Cleo sieht die Aufstellung', :'C', $$select count(*) from match_players where match_id=(select v from tl where k='M1')$$, 2);
select gnum('Cleo sieht Bastis Namen', :'C', $$select count(*) from players where nickname='Basti'$$, 1);
select gtst('Dani (fremd) sieht die Lobby nicht', :'D', $$select lobby_view((select v from tl where k='L'))$$, 'err');
select gnum('Dani sieht das Spiel nicht', :'D', $$select count(*) from matches where id=(select v from tl where k='M1')$$, 0);
select gtxt('my_lobby für Cleo', :'C', $$select my_lobby()->>'match'$$, (select v::text from tl where k='M1'));
select gtst('Falscher Code', :'D', $$select join_lobby('000000')$$, 'err');

-- Bank ↔ Platz
select gtst('Nur Host setzt ein', :'B', $$select lobby_seat((select v from tl where k='M1'),(select id from t3 where name='Cleo'),2::smallint)$$, 'err');
select gmsg('Kein Platz frei', :'H', $$select lobby_seat((select v from tl where k='M1'),(select id from t3 where name='Cleo'),2::smallint)$$, 'Kein Platz');
select gtst('Host nimmt Basti aus dem Spiel (direkt)', :'H', $$delete from match_players where match_id=(select v from tl where k='M1') and player_id=(select id from t3 where name='Basti')$$, 'ok');
select gnum('Basti bleibt Mitglied (Bank)', 'super', $$select count(*) from lobby_members where player_id=(select id from t3 where name='Basti') and left_at is null$$, 1);
select gtst('Host setzt Cleo ein', :'H', $$select lobby_seat((select v from tl where k='M1'),(select id from t3 where name='Cleo'),2::smallint)$$, 'ok');
select gnum('Cleo spielt', 'super', $$select count(*) from match_players where match_id=(select v from tl where k='M1') and player_id=(select id from t3 where name='Cleo') and team=2$$, 1);
select gmsg('Fremde Person nicht einsetzbar', :'H', $$select lobby_seat((select v from tl where k='M1'),(select id from t3 where name='Dani'),2::smallint)$$, 'Nicht in der Lobby');

-- Troll: beitreten, sperren, kommt nicht wieder rein
select gtst('Troll tritt bei', :'E', $$select join_lobby((select code from t3c where name='code'))$$, 'ok');
-- v3.66: kein Host, keine Sperre – jeder in der Lobby nimmt heraus und erneuert den Code
select gtst('Basti nimmt Troll heraus', :'B', $$select lobby_remove((select v from tl where k='L'),(select id from t3 where name='Troll'),true)$$, 'ok');
select gnum('…ohne Sperre', 'super', $$select count(*) from lobby_members where banned$$, 0);
select gtst('Troll kommt mit dem Code wieder rein', :'E', $$select join_lobby((select code from t3c where name='code'))$$, 'ok');
select gtst('Fremder (nicht in der Lobby) nimmt niemanden heraus', :'D', $$select lobby_remove((select v from tl where k='L'),(select id from t3 where name='Troll'))$$, 'err');
select gtst('Host nimmt Troll wieder heraus', :'H', $$select lobby_remove((select v from tl where k='L'),(select id from t3 where name='Troll'))$$, 'ok');
select gtst('Troll (draußen) erneuert keinen Code', :'E', $$select lobby_new_code((select v from tl where k='L'))$$, 'err');
select gtst('Basti erneuert den Code', :'B', $$select lobby_new_code((select v from tl where k='L'))$$, 'ok');
select gtst('Alter Code gilt nicht mehr', :'D', $$select join_lobby((select code from t3c where name='code'))$$, 'err');
select gnum('Alter Code auch nicht am Spiel', 'super', $$select count(*) from matches where join_code=(select code from t3c where name='code')$$, 0);
delete from t3c; insert into t3c select 'code', code from lobbies;
select gtst('Dani mit neuem Code', :'D', $$select join_lobby((select code from t3c where name='code'))$$, 'ok');

-- Spiel, nächstes Spiel, wer gegangen ist, fällt raus
select gtst('Start', :'H', $$select start_match((select v from tl where k='M1'))$$, 'ok');
select gmsg('Spielende Cleo kann nicht gehen', :'C', $$select lobby_remove((select v from tl where k='L'))$$, 'Spielt gerade');
select gtst('Tor', :'H', $$select record_goal((select v from tl where k='M1'),1::smallint)$$, 'ok');
select gtst('Tor', :'H', $$select record_goal((select v from tl where k='M1'),1::smallint)$$, 'ok');
select gtst('Tor (Ende)', :'H', $$select record_goal((select v from tl where k='M1'),1::smallint)$$, 'ok');
select gtxt('Lobby-Ansicht zählt das Spiel', :'D', $$select jsonb_array_length(lobby_view((select v from tl where k='L'))->'games')::text$$, '1');
select gtst('Cleo geht', :'C', $$select lobby_remove((select v from tl where k='L'))$$, 'ok');
select gtst('Cleo sieht die Lobby weiter (Statistik)', :'C', $$select lobby_view((select v from tl where k='L'))$$, 'ok');
select gtxt('…aber nicht mehr als anwesend', :'C', $$select (select x->>'present' from jsonb_array_elements(lobby_view((select v from tl where k='L'))->'members') x where x->>'nickname'='Cleo')$$, 'false');
select gtxt('my_lobby leer für Cleo', :'C', $$select coalesce(my_lobby()::text,'null')$$, 'null');
select gtst('Nächstes Spiel', :'H', $$select next_match((select v from tl where k='M1'))$$, 'ok');
insert into tl select 'M2', id from matches where prev_match_id=(select v from tl where k='M1');
select gnum('Cleo ist nicht mehr in der Aufstellung', 'super', $$select count(*) from match_players where match_id=(select v from tl where k='M2') and player_id=(select id from t3 where name='Cleo')$$, 0);
select gnum('Host ist drin', 'super', $$select count(*) from match_players where match_id=(select v from tl where k='M2') and is_host$$, 1);
select gtxt('Aktuelles Spiel der Lobby ist M2', :'B', $$select lobby_view((select v from tl where k='L'))->>'current'$$, (select v::text from tl where k='M2'));
select gtst('Cleo kommt mit Code zurück', :'C', $$select join_lobby((select code from t3c where name='code'))$$, 'ok');
select gnum('…und sitzt im freien Platz', 'super', $$select count(*) from match_players where match_id=(select v from tl where k='M2') and player_id=(select id from t3 where name='Cleo')$$, 1);

-- Host übergeben
select gtst('Wer nicht in der Lobby ist, zählt nicht', :'H', $$select lobby_set_host((select v from tl where k='L'),(select id from t3 where name='Troll'))$$, 'err');
select gtst('Host übergibt an Basti', :'H', $$select lobby_set_host((select v from tl where k='L'),(select id from t3 where name='Basti'))$$, 'ok');
select gtxt('Basti ist Host der Lobby', 'super', $$select host_id::text from lobbies$$, (select id::text from t3 where name='Basti'));
select gtxt('…und des offenen Spiels', 'super', $$select host_id::text from matches where id=(select v from tl where k='M2')$$, (select id::text from t3 where name='Basti'));
select gtst('Alter Host darf jetzt gehen', :'H', $$select lobby_remove((select v from tl where k='L'))$$, 'ok');
select gnum('…und ist aus der Aufstellung', 'super', $$select count(*) from match_players where match_id=(select v from tl where k='M2') and player_id=(select id from t3 where name='Host')$$, 0);
select gtst('Alter Host kann nicht mehr schließen', :'H', $$select lobby_close((select v from tl where k='L'))$$, 'err');

-- 12 Stunden Ruhe: zu
update lobbies set last_at = now() - interval '13 hours';
update matches set created_at = now() - interval '13 hours', started_at = now() - interval '13 hours', finished_at = case when finished_at is null then null else now() - interval '13 hours' end where lobby_id is not null;
select gtxt('Nach 12 h zu', :'B', $$select lobby_view((select v from tl where k='L'))->>'open'$$, 'false');
select gtst('Beitritt nach 12 h abgelehnt', :'E', $$select join_lobby((select code from t3c where name='code'))$$, 'err');
update lobbies set last_at = now();
select gtxt('Wieder aktiv', :'B', $$select lobby_view((select v from tl where k='L'))->>'open'$$, 'true');

-- Schließen
select gmsg('Basti schließt nicht, solange andere da sind', :'B', $$select lobby_close((select v from tl where k='L'))$$, 'Ich bin weg');
update lobby_members set left_at = now() where lobby_id = (select v from tl where k='L') and player_id <> (select id from t3 where name='Basti');
select gtst('Allein: Basti schließt', :'B', $$select lobby_close((select v from tl where k='L'))$$, 'ok');
select gtxt('Offenes Spiel abgebrochen', 'super', $$select state from matches where id=(select v from tl where k='M2')$$, 'cancelled');
select gtxt('Gespieltes bleibt', 'super', $$select state from matches where id=(select v from tl where k='M1')$$, 'confirmed');
select gtst('Code ungültig', :'D', $$select join_lobby((select code from t3c where name='code'))$$, 'err');
select gmsg('Kein nächstes Spiel mehr', :'B', $$select next_match((select v from tl where k='M1'))$$, 'geschlossen');

-- Spiel ohne Lobby wird mit „nächstes Spiel“ zur Lobby
insert into matches (id, host_id, mode, detail, goals_per_set, sets_to_win, state, join_code, started_at, finished_at)
  values ('99999999-0000-4000-8000-000000000009',(select id from t3 where name='Dani'),'single','simple',3,1,'finished',null,now(),now());
insert into match_players (match_id, player_id, team, is_host) values
  ('99999999-0000-4000-8000-000000000009',(select id from t3 where name='Dani'),1,true),
  ('99999999-0000-4000-8000-000000000009',(select id from t3 where name='Cleo'),2,false);
select gtst('Dani: nächstes Spiel aus Direktspiel', :'D', $$select next_match('99999999-0000-4000-8000-000000000009')$$, 'ok');
select gnum('Neue Lobby mit zwei Mitgliedern', 'super', $$select count(*) from lobby_members where lobby_id=(select lobby_id from matches where id='99999999-0000-4000-8000-000000000009')$$, 2);
select gtxt('Cleo hat jetzt eine offene Lobby', :'C', $$select (my_lobby()->>'host')$$, (select id::text from t3 where name='Dani'));

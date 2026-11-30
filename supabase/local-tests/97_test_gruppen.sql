-- Prüfung Gruppen (v3.28): Beitritt per Code, Austritt, Ansicht, Gruppen-Rangliste.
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
  ('dddd4444-0000-4000-8000-00000000000d', 'd@example.org');
\set H 'aaaa1111-0000-4000-8000-00000000000a'
\set B 'bbbb2222-0000-4000-8000-00000000000b'
\set C 'cccc3333-0000-4000-8000-00000000000c'
\set D 'dddd4444-0000-4000-8000-00000000000d'

select gtst('Nicknames', 'super', $$insert into players (user_id,nickname,kind) values
  ('aaaa1111-0000-4000-8000-00000000000a','Host','account'),
  ('bbbb2222-0000-4000-8000-00000000000b','Basti','account'),
  ('cccc3333-0000-4000-8000-00000000000c','Chris','account'),
  ('dddd4444-0000-4000-8000-00000000000d','Dani','account')$$, 'ok');
insert into t3 select nickname, id from players;

-- Gruppe anlegen, Code merken
select gtst('Host legt Gruppe an', :'H', $$select create_group('Stammtisch')$$, 'ok');
insert into t3c select 'code', invite_code from groups;
insert into t3 select 'G', id from groups;

-- Vorschau
select gjson('Vorschau mit Code (Kleinbuchstaben, Leerzeichen)', :'B',
  $$select group_preview(' ' || lower(substr((select code from t3c),1,4)) || '-' || lower(substr((select code from t3c),5)) || ' ')$$, 'name', 'Stammtisch');
select gjson('Vorschau: noch nicht Mitglied', :'B', $$select group_preview((select code from t3c))$$, 'already', 'false');
select gmsg('Vorschau mit falschem Code', :'B', $$select group_preview('ZZZZZZZZ')$$, 'Keine Gruppe');
select gtst('Vorschau ohne Anmeldung gesperrt', null, $$select group_preview((select code from t3c))$$, 'err');

-- Beitritt
select gtst('Basti tritt bei', :'B', $$select join_group((select code from t3c))$$, 'ok');
select gtst('Beitritt wiederholbar', :'B', $$select join_group((select code from t3c))$$, 'ok');
select gnum('Basti nur einmal Mitglied', 'super', $$select count(*) from group_members where group_id=(select id from t3 where name='G')$$, 2);
select gtxt('Basti ist Mitglied (Rolle)', 'super', $$select role from group_members where player_id=(select id from t3 where name='Basti')$$, 'member');
select gmsg('Beitritt mit falschem Code', :'C', $$select join_group('ABCDEFGH')$$, 'Keine Gruppe');
select gtst('Beitritt ohne Anmeldung gesperrt', null, $$select join_group((select code from t3c))$$, 'err');

-- Ansicht
select gjson('Mitglied sieht Code', :'B', $$select group_view((select id from t3 where name='G'))$$, 'role', 'member');
select gtst('Nichtmitglied sieht Gruppe nicht', :'C', $$select group_view((select id from t3 where name='G'))$$, 'err');
select gtxt('Ansicht: Gründer steht oben', :'B', $$select group_view((select id from t3 where name='G')) -> 'members' -> 0 ->> 'nick'$$, 'Host');
select gtxt('my_groups: Rolle', :'B', $$select my_groups() -> 0 ->> 'role'$$, 'member');
select gtxt('my_groups: Größe', :'B', $$select my_groups() -> 0 ->> 'members'$$, '2');
select gtxt('my_groups: Nichtmitglied leer', :'C', $$select my_groups()::text$$, '[]');

-- Gast der Gruppe erscheint in der Ansicht
select gtst('Gruppen-Gast anlegen', :'H', $$insert into players (group_id,nickname,kind) values ((select id from t3 where name='G'),'Gastmann','guest')$$, 'ok');
select gtxt('Gast in der Ansicht', :'B', $$select group_view((select id from t3 where name='G')) -> 'guests' -> 0 ->> 'nick'$$, 'Gastmann');
select gtst('Gruppe mit Gast nicht löschbar', :'H', $$delete from groups where id=(select id from t3 where name='G')$$, 'err');

-- Austritt
select gmsg('Gründer kann nicht austreten', :'H', $$select leave_group((select id from t3 where name='G'))$$, 'Gründer');
select gmsg('Nichtmitglied kann nicht austreten', :'C', $$select leave_group((select id from t3 where name='G'))$$, 'nicht Mitglied');

-- Rangliste (Ratings direkt gesetzt)
insert into ratings (player_id, kind, rating, games, wins) values
  ((select id from t3 where name='Host'),  'single', 1100, 3, 2),
  ((select id from t3 where name='Basti'), 'single', 1050, 3, 1),
  ((select id from t3 where name='Chris'), 'single', 1300, 20, 15);
select gtxt('Rangliste: Erster', :'B', $$select group_leaderboard((select id from t3 where name='G'),'single') -> 0 ->> 'nick'$$, 'Host');
select gnum('Rangliste: nur Mitglieder (Chris fehlt)', :'B', $$select jsonb_array_length(group_leaderboard((select id from t3 where name='G'),'single'))$$, 2);
select gtxt('Rangliste: ich markiert', :'B', $$select group_leaderboard((select id from t3 where name='G'),'single') -> 1 ->> 'me'$$, 'true');
select gtst('Rangliste für Nichtmitglied gesperrt', :'C', $$select group_leaderboard((select id from t3 where name='G'),'single')$$, 'err');
select gmsg('Unbekannte Wertung', :'B', $$select group_leaderboard((select id from t3 where name='G'),'xx')$$, 'Unbekannte');

-- Chris tritt bei und ist jetzt in der Rangliste, danach tritt er aus
select gtst('Chris tritt bei', :'C', $$select join_group((select code from t3c))$$, 'ok');
select gtxt('Chris nun Erster', :'B', $$select group_leaderboard((select id from t3 where name='G'),'single') -> 0 ->> 'nick'$$, 'Chris');
select gtst('Chris tritt aus', :'C', $$select leave_group((select id from t3 where name='G'))$$, 'ok');
select gnum('Chris nicht mehr gelistet', :'B', $$select jsonb_array_length(group_leaderboard((select id from t3 where name='G'),'single'))$$, 2);

-- Direktzugriff auf Beitritt gibt es nicht: Mitglied einfügen darf nur Admin
select gtst('Direktes Einfügen als Nichtmitglied gesperrt', :'D', $$insert into group_members (group_id, player_id) values ((select id from t3 where name='G'),(select id from t3 where name='Dani'))$$, 'err');

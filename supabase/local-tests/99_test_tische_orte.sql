-- Prüfung v3.57: Tischbuch für Mitspieler, Zusammenführen, Löschsperre
\set QUIET on
\pset tuples_only on
\pset border 0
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
  return 'FAIL  ' || label || '  (erwartet ' || expect || ', war ' || res || coalesce(': ' || left(msg, 95), '') || ')';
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
exception when others then reset role; return 'FAIL  ' || label || '  (Fehler: ' || left(sqlerrm, 95) || ')';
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

insert into auth.users (id, email) values
  ('aaaa1111-0000-4000-8000-00000000000a','a@example.org'),
  ('bbbb2222-0000-4000-8000-00000000000b','b@example.org'),
  ('cccc3333-0000-4000-8000-00000000000c','c@example.org'),
  ('dddd4444-0000-4000-8000-00000000000d','d@example.org');
insert into players (id,user_id,nickname,kind) values
  ('a0000000-0000-4000-8000-0000000000aa','aaaa1111-0000-4000-8000-00000000000a','Oli','account'),
  ('b0000000-0000-4000-8000-0000000000bb','bbbb2222-0000-4000-8000-00000000000b','Wirt','account'),
  ('c0000000-0000-4000-8000-0000000000cc','cccc3333-0000-4000-8000-00000000000c','Gast','account'),
  ('d0000000-0000-4000-8000-0000000000dd','dddd4444-0000-4000-8000-00000000000d','Fremd','account');
insert into groups (id, name) values ('99990000-0000-4000-8000-000000000002','Kneipe');
insert into group_members (group_id, player_id, role) values
  ('99990000-0000-4000-8000-000000000002','b0000000-0000-4000-8000-0000000000bb','owner');

\set a '''aaaa1111-0000-4000-8000-00000000000a'''
\set b '''bbbb2222-0000-4000-8000-00000000000b'''
\set c '''cccc3333-0000-4000-8000-00000000000c'''
\set d '''dddd4444-0000-4000-8000-00000000000d'''
create function tq(n text) returns uuid language sql security definer as $$ select id from public.kicker_tables where name = n $$;
grant execute on function tq(text) to authenticated;
create function tc(n text) returns text language sql security definer as $$ select code from public.kicker_tables where name = n $$;
grant execute on function tc(text) to authenticated;
create table t9 (k text primary key, v text);
grant all on t9 to authenticated;

-- Oli legt in der Kneipe einen Tisch ohne Gruppe an, der Wirt später denselben Tisch in seiner Gruppe
select gtst('Oli legt „Tisch Oli“ ohne Gruppe an', :a, $$select public.table_create('Tisch Oli')$$, 'ok');
select gtst('Wirt legt „Tisch 1“ in seiner Gruppe an', :b, $$select public.table_create('Tisch 1', '99990000-0000-4000-8000-000000000002')$$, 'ok');
insert into t9 select 'oldcode', code from public.kicker_tables where name = 'Tisch Oli';

-- Sichtbarkeit: Gast scannt Olis Tisch und spielt dort
select gtst('Gast scannt Olis Tisch', :c, $$select public.table_enter(tc('Tisch Oli'))$$, 'ok');
select gtst('… Gast sieht das Tischbuch', :c, $$select public.table_book(tq('Tisch Oli'))$$, 'ok');
select gtst('… und darf zuschauen', :c, $$select public.table_watch(tq('Tisch Oli'))$$, 'ok');
select gtxt('… Tisch steht in „gespielte Tische“', :c, $$select public.tables_played()->0->>'name'$$, 'Tisch Oli');
select gtxt('… ohne Verwaltungsrecht', :c, $$select public.tables_played()->0->>'manage'$$, 'false');
select gmsg('Fremder ohne Scan sieht das Tischbuch nicht', :d, $$select public.table_book(tq('Tisch Oli'))$$, 'nicht gefunden');
select gmsg('… und darf nicht zuschauen', :d, $$select public.table_watch(tq('Tisch Oli'))$$, 'nicht gefunden');
select gtxt('… keine gespielten Tische', :d, $$select jsonb_array_length(public.tables_played())::text$$, '0');
select gtxt('Eigene Tische erscheinen nicht unter „gespielt“', :a, $$select jsonb_array_length(public.tables_played())::text$$, '0');
-- Rausgeworfene sehen nichts
update public.lobby_members set banned = true where player_id = 'c0000000-0000-4000-8000-0000000000cc';
select gmsg('Vom Host entfernter Gast sieht das Tischbuch nicht', :c, $$select public.table_book(tq('Tisch Oli'))$$, 'nicht gefunden');
update public.lobby_members set banned = false where player_id = 'c0000000-0000-4000-8000-0000000000cc';

-- Zusammenführen: nur wer beide verwaltet
select gmsg('Oli kann nicht in den Tisch des Wirts zusammenführen', :a, $$select public.table_merge(tq('Tisch Oli'), tq('Tisch 1'))$$, 'die du verwaltest');
select gmsg('Wirt kann Olis Tisch nicht zusammenführen', :b, $$select public.table_merge(tq('Tisch Oli'), tq('Tisch 1'))$$, 'die du verwaltest');
select gmsg('Gleicher Tisch geht nicht', :a, $$select public.table_merge(tq('Tisch Oli'), tq('Tisch Oli'))$$, 'zwei verschiedene');
-- Oli tritt der Gruppe bei und gibt seinen Tisch hinein → Wirt (Owner) verwaltet beide
insert into group_members (group_id, player_id, role) values ('99990000-0000-4000-8000-000000000002','a0000000-0000-4000-8000-0000000000aa','member');
select gtst('Oli gibt seinen Tisch in die Gruppe', :a, $$select public.table_edit(tq('Tisch Oli'), 'Tisch Oli', '99990000-0000-4000-8000-000000000002', null, null, false)$$, 'ok');
select gtxt('Wirt verwaltet jetzt beide', :b, $$select jsonb_array_length(public.tables_managed())::text$$, '2');
select gtxt('Oli verwaltet nur seinen', :a, $$select jsonb_array_length(public.tables_managed())::text$$, '1');
-- Spiel am Wirt-Tisch läuft (offene Lobby), Olis Tisch hat auch eine offene Lobby (vom Gast)
select gtst('Fremder scannt Wirt-Tisch', :d, $$select public.table_enter(tc('Tisch 1'))$$, 'ok');
select gtxt('Wirt führt Olis Tisch in Tisch 1 zusammen', :b, $$select public.table_merge(tq('Tisch Oli'), tq('Tisch 1'))->>'name'$$, 'Tisch 1');
select gtxt('… Olis Tisch ist weg', 'super', $$select count(*)::text from public.kicker_tables where name = 'Tisch Oli'$$, '0');
select gtxt('… genau eine offene Lobby am Tisch', 'super', $$select count(*)::text from public.lobbies where table_id = tq('Tisch 1') and state = 'open'$$, '1');
select gtxt('… Lobbys des alten Tisches hängen am neuen', 'super', $$select count(*)::text from public.lobbies where table_id = tq('Tisch 1')$$, '2');
select gtst('… Gast sieht weiter das Tischbuch (jetzt Tisch 1)', :c, $$select public.table_book(tq('Tisch 1'))$$, 'ok');
select gtxt('Alter Aufkleber führt zum neuen Tisch', :c, $$select (public.table_enter(t9.v))->'table'->>'name' from t9 where k = 'oldcode'$$, 'Tisch 1');
select gtxt('… und in die offene Lobby (kein neuer Host)', 'super', $$select count(*)::text from public.lobbies where table_id = tq('Tisch 1') and state = 'open'$$, '1');
select gtst('Code erneuern', :b, $$select public.table_edit(tq('Tisch 1'), 'Tisch 1', '99990000-0000-4000-8000-000000000002', null, null, false, true)$$, 'ok');
select gmsg('… danach gilt auch der alte Aufkleber nicht mehr', :c, $$select public.table_enter(t9.v) from t9 where k = 'oldcode'$$, 'gibt es nicht');
select gmsg('Kein Direktzugriff auf die Code-Tabelle', :b, $$select count(*) from public.kicker_table_codes$$, 'permission');

-- Löschsperre
select gmsg('Gruppe mit Tischen nicht löschbar', 'super', $$delete from public.groups where id = '99990000-0000-4000-8000-000000000002'$$, 'noch Tische');
select gtst('Tisch löschen', :b, $$select public.table_delete(tq('Tisch 1'))$$, 'ok');
select gtst('… danach geht die Gruppe zu löschen', 'super', $$delete from public.groups where id = '99990000-0000-4000-8000-000000000002'$$, 'ok');

-- Prüfung Tisch-QR (v3.50)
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
exception when others then reset role; return 'FAIL  ' || label || '  (Fehler: ' || left(sqlerrm, 95) || ')';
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
  ('cccc3333-0000-4000-8000-00000000000c','c@example.org');
insert into players (id,user_id,nickname,kind) values
  ('a0000000-0000-4000-8000-0000000000aa','aaaa1111-0000-4000-8000-00000000000a','Oli','account'),
  ('b0000000-0000-4000-8000-0000000000bb','bbbb2222-0000-4000-8000-00000000000b','Basti','account'),
  ('c0000000-0000-4000-8000-0000000000cc','cccc3333-0000-4000-8000-00000000000c','Cara','account');
insert into groups (id, name) values ('99990000-0000-4000-8000-000000000001','Büro');
insert into group_members (group_id, player_id, role) values
  ('99990000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-0000000000aa','owner'),
  ('99990000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-0000000000bb','member');
\set a '''aaaa1111-0000-4000-8000-00000000000a'''
\set b '''bbbb2222-0000-4000-8000-00000000000b'''
\set c '''cccc3333-0000-4000-8000-00000000000c'''
create table t8 (k text primary key, j jsonb);
grant all on t8 to authenticated;
create function tbl_id(n text) returns uuid language sql security definer as $$ select id from public.kicker_tables where name = n $$;
grant execute on function tbl_id(text) to authenticated;

create function tj(n text) returns jsonb language sql security definer as $$ select public.table_json(t) from public.kicker_tables t where name = n $$;
grant execute on function tj(text) to authenticated;
select gtst('Basti legt Keller an (Gruppe, noch ohne Ort)', :b, $$select public.table_create('Keller','99990000-0000-4000-8000-000000000001','leonhart',null)$$, 'ok');
select gtst('Basti legt Kantine an', :b, $$select public.table_create('Kantine','99990000-0000-4000-8000-000000000001','bonzini',null)$$, 'ok');
select gtst('Kantine bekommt einen eigenen Ort', :b, $$select public.table_set_place(tbl_id('Kantine'),'Eigene Halle','Neu-Ulm',48.39,10.01,null)$$, 'ok');
select gtst('Cara legt Daheim an (ohne Gruppe)', :c, $$select public.table_create('Daheim')$$, 'ok');

select '-- group_set_place';
select gtst('Mitglied (kein Admin) darf den Gruppen-Ort nicht setzen', :b, $$select public.group_set_place('99990000-0000-4000-8000-000000000001','Vereinsheim','Ulm',48.4012,9.9876)$$, 'err');
select gtst('Fremde dürfen nicht', :c, $$select public.group_set_place('99990000-0000-4000-8000-000000000001','x','y',null,null)$$, 'err');
select gtst('Anon darf nicht', null, $$select public.group_set_place('99990000-0000-4000-8000-000000000001','x','y',null,null)$$, 'err');
select gmsg('Standort halb abgelehnt', :a, $$select public.group_set_place('99990000-0000-4000-8000-000000000001','x','y',48.4,null)$$, 'unvollständig');
select gmsg('Breite 91 abgelehnt', :a, $$select public.group_set_place('99990000-0000-4000-8000-000000000001','x','y',91,9)$$, 'ungültig');
select gmsg('Name über 60 abgelehnt', :a, $$select public.group_set_place('99990000-0000-4000-8000-000000000001',repeat('x',61),null,null,null)$$, '60');
select gmsg('Tisch ohne Gruppen-Ort kann nicht übernehmen', :b, $$select public.table_set_place(tbl_id('Keller'),null,null,null,null,null,null,true)$$, 'noch keinen Ort');
select gtst('Admin setzt den Ort der Gruppe', :a, $$select public.group_set_place('99990000-0000-4000-8000-000000000001','Vereinsheim','Ulm',48.40123,9.98765)$$, 'ok');
select gtxt('Keller (ohne eigenen Ort) übernimmt den Ort von selbst', :b, $$select tj('Keller')->'place'->>'name'$$, 'Vereinsheim');
select gtxt('…mit Standort auf 3 Stellen gerundet', :b, $$select (tj('Keller')->'place'->>'lat')||'/'||(tj('Keller')->'place'->>'lon')$$, '48.401/9.988');
select gtxt('Keller steht auf „übernimmt Gruppen-Ort“', :b, $$select tj('Keller')->>'place_from_group'$$, 'true');
select gtxt('Kantine mit eigenem Ort bleibt unberührt', :b, $$select tj('Kantine')->'place'->>'name'$$, 'Eigene Halle');
select gtxt('…und folgt der Gruppe nicht', :b, $$select tj('Kantine')->>'place_from_group'$$, 'false');
select gtst('Neuer Tisch in der Gruppe', :b, $$select public.table_create('Halle 2','99990000-0000-4000-8000-000000000001','leonhart',null)$$, 'ok');
select gtxt('…übernimmt den Ort sofort', :b, $$select tj('Halle 2')->'place'->>'city'$$, 'Ulm');
select gtxt('Daheim bleibt ohne Ort', :c, $$select coalesce(tj('Daheim')->>'place','kein')$$, 'kein');

select '-- Ort ändern, Tische ziehen nach';
select gtst('Admin ändert Name und Stadt', :a, $$select public.group_set_place('99990000-0000-4000-8000-000000000001','Neues Heim','Ulm-Mitte',48.41,9.99)$$, 'ok');
select gtxt('Keller folgt', :b, $$select tj('Keller')->'place'->>'name'$$, 'Neues Heim');
select gtxt('Halle 2 folgt', :b, $$select tj('Halle 2')->'place'->>'city'$$, 'Ulm-Mitte');
select gtxt('Kantine bleibt', :b, $$select tj('Kantine')->'place'->>'name'$$, 'Eigene Halle');
select gtxt('group_view nennt den Ort der Gruppe (Mitglied)', :b, $$select public.group_view('99990000-0000-4000-8000-000000000001')->'loc'->>'name'$$, 'Neues Heim');
select gtxt('Tisch nennt der Gruppe ihren Ort (Mitglied)', :b, $$select tj('Keller')->'group_loc'->>'name'$$, 'Neues Heim');
select gtxt('Nicht-Mitglied sieht den Gruppen-Ort nicht im Tisch', :c, $$select coalesce(tj('Keller')->>'group_loc','kein')$$, 'kein');

select '-- Tisch übernimmt oder friert ein';
select gtst('Kantine übernimmt den Ort der Gruppe', :b, $$select public.table_set_place(tbl_id('Kantine'),null,null,null,null,null,null,true)$$, 'ok');
select gtxt('…hat jetzt den Gruppen-Ort', :b, $$select tj('Kantine')->'place'->>'name'$$, 'Neues Heim');
select gtst('Kantine löst sich: eigener Ort (eingefroren)', :b, $$select public.table_set_place(tbl_id('Kantine'),'Neues Heim','Ulm-Mitte',48.41,9.99,null,null,false)$$, 'ok');
select gtst('Admin ändert die Gruppe erneut', :a, $$select public.group_set_place('99990000-0000-4000-8000-000000000001','Drittes Heim','Ulm',48.5,9.9)$$, 'ok');
select gtxt('Eingefrorene Kantine folgt nicht mehr', :b, $$select tj('Kantine')->'place'->>'name'$$, 'Neues Heim');
select gtxt('Keller folgt weiter', :b, $$select tj('Keller')->'place'->>'name'$$, 'Drittes Heim');
select gmsg('Tisch ohne Gruppe kann nicht übernehmen', :c, $$select public.table_set_place(tbl_id('Daheim'),null,null,null,null,null,null,true)$$, 'noch keinen Ort');

select '-- Listung bleibt je Tisch';
select gtst('Keller wird gelistet', :b, $$select public.table_set_place(tbl_id('Keller'),null,null,null,null,null,true)$$, 'ok');
select gtxt('Halle 2 ist trotz gleichem Ort nicht gelistet', :b, $$select tj('Halle 2')->>'listed'$$, 'false');
select gnum('Suche findet nur Keller', :c, $$select jsonb_array_length(public.tables_search())$$, 1);
select gtxt('Gruppen-Ort wird gelöscht: Keller verliert den Ort', :a, $$select (public.group_set_place('99990000-0000-4000-8000-000000000001',null,null,null,null))->>'tables'$$, '2');
select gtxt('…Keller ohne Ort', :b, $$select coalesce(tj('Keller')->>'place','kein')$$, 'kein');
select gtxt('…und nicht mehr gelistet', :b, $$select tj('Keller')->>'listed'$$, 'false');
select gtxt('…Kantine (eingefroren) behält ihren Ort', :b, $$select tj('Kantine')->'place'->>'name'$$, 'Neues Heim');
select gtxt('group_view ohne Ort: loc leer', :b, $$select coalesce(public.group_view('99990000-0000-4000-8000-000000000001')->>'loc','kein')$$, 'kein');
select gtst('Tisch aus der Gruppe nehmen schaltet „folgt Gruppe“ ab', :b, $$select public.table_edit(tbl_id('Keller'),'Keller',null,'leonhart',null,false,false)$$, 'ok');
select gtxt('…Flag aus', :b, $$select tj('Keller')->>'place_from_group'$$, 'false');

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

select gtst('Basti legt Tisch Keller an', :b, $$select public.table_create('Keller','99990000-0000-4000-8000-000000000001','leonhart',null)$$, 'ok');
select gtst('Oli legt Tisch Kantine an', :a, $$select public.table_create('Kantine','99990000-0000-4000-8000-000000000001','leonhart',null)$$, 'ok');
select gtst('Cara legt Tisch Daheim an', :c, $$select public.table_create('Daheim')$$, 'ok');
select gtxt('Neuer Tisch: kein Ort', :b, $$select coalesce(tj('Keller')->>'place','kein')$$, 'kein');

select '-- Setzen';
select gtst('Ersteller setzt Ort und Seriennummer', :b, $$insert into t8 select 'k', public.table_set_place(tbl_id('Keller'),'  Kneipe Rössle ','Ulm',48.398765,9.991234,' LT-2019-0042 ')$$, 'ok');
select gtxt('Ortsname getrimmt', 'super', $$select j->'place'->>'name' from t8 where k='k'$$, 'Kneipe Rössle');
select gtxt('Stadt', 'super', $$select j->'place'->>'city' from t8 where k='k'$$, 'Ulm');
select gtxt('Breite auf 3 Stellen (≈100 m)', 'super', $$select j->'place'->>'lat' from t8 where k='k'$$, '48.399');
select gtxt('Seriennummer getrimmt', 'super', $$select j->>'serial' from t8 where k='k'$$, 'LT-2019-0042');
select gtxt('Keine Dublette', 'super', $$select j->>'serial_dup' from t8 where k='k'$$, 'false');
select gtxt('table_json liefert Ort', :b, $$select tj('Keller')->'place'->>'name'$$, 'Kneipe Rössle');
select gtxt('tables_list liefert Ort', :b, $$select e->'place'->>'city' from jsonb_array_elements(public.tables_list('99990000-0000-4000-8000-000000000001')) e where e->>'name'='Keller'$$, 'Ulm');

select '-- Rechte';
select gtst('Gruppenmitglied ohne Verwaltung darf nicht', :b, $$select public.table_set_place(tbl_id('Kantine'),'x',null,null,null,null)$$, 'err');
select gtst('Fremde dürfen nicht', :c, $$select public.table_set_place(tbl_id('Keller'),'x',null,null,null,null)$$, 'err');
select gtst('Anon darf nicht', null, $$select public.table_set_place(tbl_id('Keller'),'x',null,null,null,null)$$, 'err');
select gtst('Gruppen-Owner darf Tisch eines Mitglieds ändern', :a, $$select public.table_set_place(tbl_id('Keller'),'Kneipe Rössle','Ulm',48.39877,9.99123,'LT-2019-0042')$$, 'ok');

select '-- Prüfungen';
select gmsg('Nur Breite abgelehnt', :b, $$select public.table_set_place(tbl_id('Keller'),'a','b',48.1,null,null)$$, 'unvollständig');
select gmsg('Breite 91 abgelehnt', :b, $$select public.table_set_place(tbl_id('Keller'),'a','b',91,9,null)$$, 'ungültig');
select gmsg('Länge 181 abgelehnt', :b, $$select public.table_set_place(tbl_id('Keller'),'a','b',48,181,null)$$, 'ungültig');
select gmsg('Ortsname über 60 abgelehnt', :b, $$select public.table_set_place(tbl_id('Keller'),repeat('x',61),null,null,null,null)$$, '60');
select gmsg('Seriennummer über 40 abgelehnt', :b, $$select public.table_set_place(tbl_id('Keller'),null,null,null,null,repeat('9',41))$$, '40');

select '-- Dublette';
select gtst('Kantine mit gleicher Nummer (anderes Format)', :a, $$insert into t8 select 'd', public.table_set_place(tbl_id('Kantine'),null,null,null,null,'lt 2019 0042')$$, 'ok');
select gtxt('Leerzeichen-Variante ohne Bindestrich ist keine Dublette', 'super', $$select j->>'serial_dup' from t8 where k='d'$$, 'false');
select gtst('Kantine mit gleicher Nummer in Kleinbuchstaben', :a, $$insert into t8 select 'e', public.table_set_place(tbl_id('Kantine'),null,null,null,null,'lt-2019-0042')$$, 'ok');
select gtxt('Dublette erkannt (Groß-/Kleinschreibung egal)', 'super', $$select j->>'serial_dup' from t8 where k='e'$$, 'true');
select gtst('Anderes Modell zählt nicht als Dublette', :c, $$insert into t8 select 'f', public.table_set_place(tbl_id('Daheim'),null,null,null,null,'LT-2019-0042')$$, 'ok');
select gtxt('…also keine Dublette', 'super', $$select j->>'serial_dup' from t8 where k='f'$$, 'false');

select '-- Löschen';
select gtst('Leere Werte löschen Ort und Nummer', :b, $$select public.table_set_place(tbl_id('Keller'),'  ',null,null,null,'')$$, 'ok');
select gtxt('Danach kein Ort', :b, $$select coalesce(tj('Keller')->>'place','kein')$$, 'kein');
select gtxt('Danach keine Nummer', :b, $$select coalesce(tj('Keller')->>'serial','keine')$$, 'keine');
select gtst('Tabelle bleibt gesperrt (direkter Zugriff)', :b, $$update public.kicker_tables set lat = 1, lon = 1$$, 'err');

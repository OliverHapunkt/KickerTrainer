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

select gtst('Basti legt Keller an (Gruppe, nicht gelistet)', :b, $$select public.table_create('Keller','99990000-0000-4000-8000-000000000001','leonhart',null)$$, 'ok');
select gtst('Cara legt Daheim an (privat, nicht gelistet)', :c, $$select public.table_create('Daheim')$$, 'ok');
select gtst('Cara legt Kneipe an', :c, $$select public.table_create('Kneipe Tisch 1',null,'leonhart',null)$$, 'ok');
select gtst('Cara listet die Kneipe', :c, $$select public.table_set_place(tbl_id('Kneipe Tisch 1'),'Kneipe Rössle','Berlin',52.5201,13.4049,null,true)$$, 'ok');

select '-- table_enter_id';
select gtxt('Gelisteter fremder Tisch: Oli eröffnet dort eine Lobby', :a, $$select (public.table_enter_id(tbl_id('Kneipe Tisch 1')))->>'created'$$, 'true');
select gtxt('Ergebnis nennt den Tisch', :a, $$select (public.table_enter_id(tbl_id('Kneipe Tisch 1')))->'table'->>'name'$$, 'Kneipe Tisch 1');
select gtxt('Zweiter Einstieg tritt der offenen Lobby bei', :b, $$select (public.table_enter_id(tbl_id('Kneipe Tisch 1')))->>'created'$$, 'false');
select gtxt('Kein QR-Code im Ergebnis', :b, $$select ((public.table_enter_id(tbl_id('Kneipe Tisch 1'))) ? 'code')::text$$, 'false');
select gtst('Gruppentisch ohne Listung: Gruppenmitglied darf', :a, $$select public.table_enter_id(tbl_id('Keller'))$$, 'ok');
select gtst('Fremder privater Tisch: nicht ohne QR-Code', :a, $$select public.table_enter_id(tbl_id('Daheim'))$$, 'err');
select gmsg('Meldung', :a, $$select public.table_enter_id(tbl_id('Daheim'))$$, 'gibt es nicht');
select gtst('Eigener privater Tisch: darf', :c, $$select public.table_enter_id(tbl_id('Daheim'))$$, 'ok');
select gtst('Unbekannte Tisch-ID', :a, $$select public.table_enter_id('00000000-0000-4000-8000-000000000000')$$, 'err');
select gtst('Ohne Anmeldung gesperrt', null, $$select public.table_enter_id(tbl_id('Kneipe Tisch 1'))$$, 'err');
select '-- Listung';
select gtst('(Cara) als Verwalter schaltet ab', :c, $$select public.table_set_place(tbl_id('Kneipe Tisch 1'),'Kneipe Rössle','Berlin',null,null,null,false)$$, 'ok');
select gtxt('Danach: Oli findet die Kneipe nicht mehr', :a, $$select count(*)::text from jsonb_array_elements(public.tables_search('rössle')) e$$, '0');
select gtst('Wer dort schon gespielt hat, darf weiter einsteigen (Tisch gesehen)', :a, $$select public.table_enter_id(tbl_id('Kneipe Tisch 1'))$$, 'ok');
select '-- Verlassen am Tisch';
select gtst('Allein am Tisch: Lobby verlassen geht', :c, $$select public.lobby_remove(((public.table_enter_id(tbl_id('Daheim')))->>'lobby')::uuid)$$, 'ok');
select gtst('Danach wieder einsteigen geht', :c, $$select public.table_enter_id(tbl_id('Daheim'))$$, 'ok');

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

select gtst('Basti legt Keller an (Gruppe, mit Ort Ulm)', :b, $$select public.table_create('Keller','99990000-0000-4000-8000-000000000001','leonhart',null)$$, 'ok');
select gtst('Basti legt Kantine an (Gruppe, ohne Ort)', :b, $$select public.table_create('Kantine','99990000-0000-4000-8000-000000000001','bonzini',null)$$, 'ok');
select gtst('Cara legt Daheim an (privat)', :c, $$select public.table_create('Daheim')$$, 'ok');
select gtst('Cara legt Kneipe an (mit Ort Berlin)', :c, $$select public.table_create('Kneipe Tisch 1',null,'leonhart',null)$$, 'ok');
select gtst('Ort Keller (Ulm, Koordinaten)', :b, $$select public.table_set_place(tbl_id('Keller'),'Büro Ulm','Ulm',48.40,9.99,null,true)$$, 'ok');
select gtst('Ort Kneipe (Berlin, Koordinaten)', :c, $$select public.table_set_place(tbl_id('Kneipe Tisch 1'),'Kneipe Rössle','Berlin',52.52,13.40,null,true)$$, 'ok');

select '-- tables_mine';
select gnum('Basti sieht seine Gruppentische (2)', :b, $$select jsonb_array_length(public.tables_mine())$$, 2);
select gnum('Oli (Mitglied der Gruppe) sieht 2', :a, $$select jsonb_array_length(public.tables_mine())$$, 2);
select gnum('Cara sieht ihre eigenen 2', :c, $$select jsonb_array_length(public.tables_mine())$$, 2);
select gtxt('Cara sieht Keller nicht', :c, $$select count(*)::text from jsonb_array_elements(public.tables_mine()) e where e->>'name'='Keller'$$, '0');
select gtxt('Einträge tragen Nutzung', :b, $$select (public.tables_mine()->0->'use'->>'games')$$, '0');
select gtst('Ohne Anmeldung gesperrt', null, $$select public.tables_mine()$$, 'err');

select '-- tables_search';
select gnum('Ohne Suchbegriff: nur gelistete Tische (2)', :a, $$select jsonb_array_length(public.tables_search())$$, 2);
select gtst('Ort ohne Auflisten: Daheim mit Ort, nicht gelistet', :c, $$select public.table_set_place(tbl_id('Daheim'),'Zuhause','Ulm',48.401,9.991,null,false)$$, 'ok');
select gtxt('Tisch mit Ort aber ohne Schalter ist nicht auffindbar', :a, $$select count(*)::text from jsonb_array_elements(public.tables_search('zuhause')) e$$, '0');
select gtxt('Auch nicht per Nähe', :a, $$select count(*)::text from jsonb_array_elements(public.tables_search(null,48.4,9.99)) e where e->>'name'='Daheim'$$, '0');
select gmsg('Auflisten ohne Ort abgelehnt', :c, $$select public.table_set_place(tbl_id('Daheim'),null,null,null,null,null,true)$$, 'Auflisten');
select gtxt('Unverändert (null) lässt Schalter stehen', :b, $$select (public.table_set_place(tbl_id('Keller'),'Büro Ulm','Ulm',48.40,9.99,null)->>'listed')$$, 'true');
select gtxt('Koordinaten werden auf 3 Stellen gerundet', :c, $$select (public.table_set_place(tbl_id('Daheim'),'Zuhause','Ulm',48.40149,9.99151,null,false)->'place'->>'lat')||'/'||(public.table_set_place(tbl_id('Daheim'),'Zuhause','Ulm',48.40149,9.99151,null,false)->'place'->>'lon')$$, '48.401/9.992');
select gtxt('Ort löschen nimmt Tisch aus der Liste', :b, $$select (public.table_set_place(tbl_id('Kantine'),'Kantine X',null,null,null,null,true)->>'listed')||'/'||(public.table_set_place(tbl_id('Kantine'),null,null,null,null,null)->>'listed')$$, 'true/false');
select gtxt('Privater Tisch ohne Ort nicht gelistet', :a, $$select count(*)::text from jsonb_array_elements(public.tables_search()) e where e->>'name' in ('Daheim','Kantine')$$, '0');
select gnum('Fremder Tisch (Berlin) ist für Oli auffindbar', :a, $$select count(*) from jsonb_array_elements(public.tables_search('berlin')) e where e->>'name'='Kneipe Tisch 1'$$, 1);
select gtxt('Treffer nach Ortsname', :a, $$select public.tables_search('rössle')->0->>'name'$$, 'Kneipe Tisch 1');
select gtxt('Treffer nach Tischname (Teilwort, egal ob groß)', :a, $$select public.tables_search('KELL')->0->>'name'$$, 'Keller');
select gnum('Keine Treffer', :a, $$select jsonb_array_length(public.tables_search('gibtesnicht'))$$, 0);
select gnum('Platzhalter % wirkt nicht als Joker', :a, $$select jsonb_array_length(public.tables_search('%'))$$, 0);
select gtxt('Kein QR-Code im Ergebnis', :a, $$select count(*)::text from jsonb_array_elements(public.tables_search()) e where e ? 'code'$$, '0');
select gtxt('Keine Spielernamen im Ergebnis', :a, $$select count(*)::text from jsonb_array_elements(public.tables_search()) e where e ? 'status' or e ? 'players'$$, '0');
select gtxt('Status kommt nur als Wort', :a, $$select public.tables_search('keller')->0->>'state'$$, 'free');
select gtxt('Eigener Tisch ist als gesehen markiert', :b, $$select public.tables_search('keller')->0->>'seen'$$, 'true');
select gtxt('Fremder Tisch ist nicht gesehen', :a, $$select public.tables_search('rössle')->0->>'seen'$$, 'false');
select gtxt('Nach Entfernung sortiert: Nähe Ulm → Keller zuerst', :a, $$select public.tables_search(null, 48.41, 9.98)->0->>'name'$$, 'Keller');
select gtxt('Entfernung Ulm ≈ 1,3 km', :a, $$select public.tables_search(null, 48.41, 9.98)->0->>'dist_km'$$, '1.3');
select gtxt('Nähe Berlin → Kneipe zuerst', :a, $$select public.tables_search(null, 52.5, 13.4)->0->>'name'$$, 'Kneipe Tisch 1');
select gmsg('Nur Breite abgelehnt', :a, $$select public.tables_search(null, 48.4, null)$$, 'ungültig');
select gmsg('Breite 100 abgelehnt', :a, $$select public.tables_search(null, 100, 9)$$, 'ungültig');
select gnum('Limit wird begrenzt (0 → 1)', :a, $$select jsonb_array_length(public.tables_search(null,null,null,0))$$, 1);
select gtst('Ohne Anmeldung gesperrt', null, $$select public.tables_search()$$, 'err');

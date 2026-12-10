-- Prüfung Gruppen finden (v3.68): Opt-in, Liste, Anfrage, Annehmen/Ablehnen, 7-Tage-Sperre, nichts Persönliches vorab.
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

insert into auth.users (id, email) values
  ('aaaa1111-0000-4000-8000-00000000000a','a@example.org'),
  ('bbbb2222-0000-4000-8000-00000000000b','b@example.org'),
  ('cccc3333-0000-4000-8000-00000000000c','c@example.org');
insert into players (id,user_id,nickname,kind) values
  ('a0000000-0000-4000-8000-0000000000aa','aaaa1111-0000-4000-8000-00000000000a','Oli','account'),
  ('b0000000-0000-4000-8000-0000000000bb','bbbb2222-0000-4000-8000-00000000000b','Basti','account'),
  ('c0000000-0000-4000-8000-0000000000cc','cccc3333-0000-4000-8000-00000000000c','Cara','account');
\set a '''aaaa1111-0000-4000-8000-00000000000a'''
\set b '''bbbb2222-0000-4000-8000-00000000000b'''
\set c '''cccc3333-0000-4000-8000-00000000000c'''
create table tg (k text primary key, v uuid);
grant all on tg to authenticated;
create function gid() returns uuid language sql security definer as $$ select v from tg where k = 'g' $$;
grant execute on function gid() to authenticated;

select gtst('Oli legt Gruppe an', :a, $$insert into tg select 'g', (public.create_group('Kickerfreunde')).id$$, 'ok');
select gnum('Standard: nicht auffindbar', 'super', $$select count(*) from public.groups where discoverable$$, 0);
select gnum('Basti findet nichts', :b, $$select jsonb_array_length(public.groups_discover())$$, 0);
select gmsg('Anfrage bei nicht auffindbarer Gruppe geht nicht', :b, $$select public.group_request(gid())$$, 'keine Anfragen');
select gmsg('Basti (Nichtmitglied) darf nicht freischalten', :b, $$select public.group_set_find(gid(), true, 'Köln')$$, 'nur Gründer');
select gtst('Oli macht die Gruppe auffindbar (Ort Köln)', :a, $$select public.group_set_find(gid(), true, 'Köln')$$, 'ok');
select gnum('Basti findet die Gruppe', :b, $$select jsonb_array_length(public.groups_discover())$$, 1);
select gnum('Suche nach Ort „köln“', :b, $$select jsonb_array_length(public.groups_discover('köln'))$$, 1);
select gnum('Suche „nichts“ → leer', :b, $$select jsonb_array_length(public.groups_discover('nichts'))$$, 0);
select gnum('Suche mit Platzhalter % findet nicht alles', :b, $$select jsonb_array_length(public.groups_discover('%'))$$, 0);
select gnum('Eigene Gruppe steht nicht in der Liste', :a, $$select jsonb_array_length(public.groups_discover())$$, 0);
select gtxt('Liste enthält keinen Code', :b, $$select (public.groups_discover()::text like '%invite%' or public.groups_discover()::text like '%code%')::text$$, 'false');
select gmsg('Basti sieht Gruppenansicht nicht', :b, $$select public.group_view(gid())$$, 'nicht Mitglied');
select gmsg('… und keine Rangliste', :b, $$select public.group_leaderboard(gid(), 'single')$$, 'nicht Mitglied');
select gmsg('Basti sieht keine Anfragenliste', :b, $$select public.group_requests_list(gid())$$, 'nur Gründer');

select gtxt('Basti fragt an', :b, $$select public.group_request(gid())$$, 'requested');
select gtxt('Doppelt anfragen ist harmlos', :b, $$select public.group_request(gid())$$, 'requested');
select gtxt('Liste zeigt „angefragt“', :b, $$select (public.groups_discover()->0->>'requested')$$, 'true');
select gnum('Oli sieht 1 Anfrage', :a, $$select jsonb_array_length(public.group_requests_list(gid()))$$, 1);
select gtxt('… in group_view als Zahl', :a, $$select public.group_view(gid())->>'requests'$$, '1');
select gtxt('… in my_groups als Zahl', :a, $$select public.my_groups()->0->>'requests'$$, '1');
select gmsg('Basti kann sich nicht selbst annehmen', :b, $$select public.group_request_answer(gid(), 'b0000000-0000-4000-8000-0000000000bb', true)$$, 'nur Gründer');
select gtxt('Basti zieht zurück', :b, $$select public.group_request_cancel(gid())::text$$, 'null');
select gnum('… keine Anfrage mehr', :a, $$select jsonb_array_length(public.group_requests_list(gid()))$$, 0);
select gtxt('Basti fragt neu', :b, $$select public.group_request(gid())$$, 'requested');

select gtxt('Oli lehnt ab (1. Mal)', :a, $$select public.group_request_answer(gid(), 'b0000000-0000-4000-8000-0000000000bb', false)$$, 'declined');
select gtxt('Basti darf sofort wieder anfragen (keine Sperre nach 1. Ablehnung)', :b, $$select public.group_request(gid())$$, 'requested');
select gtxt('Oli lehnt ab (2. Mal)', :a, $$select public.group_request_answer(gid(), 'b0000000-0000-4000-8000-0000000000bb', false)$$, 'declined');
select gtxt('… Basti darf auch nach der 2. Ablehnung wieder', :b, $$select public.group_request(gid())$$, 'requested');
select gtxt('Liste markiert noch nicht „abgelehnt“', :b, $$select (public.groups_discover()->0->>'declined')$$, 'false');
select gtxt('Oli lehnt ab (3. Mal)', :a, $$select public.group_request_answer(gid(), 'b0000000-0000-4000-8000-0000000000bb', false)$$, 'declined');
select gmsg('Nach der 3. Ablehnung: 7 Tage Sperre', :b, $$select public.group_request(gid())$$, 'nach 7 Tagen');
select gtxt('Liste markiert „abgelehnt“', :b, $$select (public.groups_discover()->0->>'declined')$$, 'true');
select gnum('Abgelehnte stehen nicht in der Anfragenliste', :a, $$select jsonb_array_length(public.group_requests_list(gid()))$$, 0);
update public.group_requests set declined_at = now() - interval '8 days';
select gtxt('Nach 8 Tagen wieder möglich', :b, $$select public.group_request(gid())$$, 'requested');
select gnum('… der Zähler beginnt von vorn', 'super', $$select declines from public.group_requests where player_id = 'b0000000-0000-4000-8000-0000000000bb'$$, 0);

select gmsg('Cara (kein Admin) kann nicht annehmen', :c, $$select public.group_request_answer(gid(), 'b0000000-0000-4000-8000-0000000000bb', true)$$, 'nur Gründer');
select gtxt('Oli nimmt an', :a, $$select public.group_request_answer(gid(), 'b0000000-0000-4000-8000-0000000000bb', true)$$, 'accepted');
select gnum('Basti ist Mitglied', 'super', $$select count(*) from public.group_members where group_id = gid() and player_id = 'b0000000-0000-4000-8000-0000000000bb' and role = 'member'$$, 1);
select gtst('Basti sieht jetzt die Gruppe', :b, $$select public.group_view(gid())$$, 'ok');
select gnum('Anfrage ist weg', 'super', $$select count(*) from public.group_requests$$, 0);
select gmsg('Annehmen ohne Anfrage', :a, $$select public.group_request_answer(gid(), 'c0000000-0000-4000-8000-0000000000cc', true)$$, 'nicht mehr');
select gmsg('Mitglied kann nicht anfragen', :b, $$select public.group_request(gid())$$, 'schon in dieser Gruppe');
select gtxt('Basti (kein Admin) sieht keine Anfragenzahl', :b, $$select coalesce(public.group_view(gid())->>'requests','null')$$, 'null');

select gtst('Oli schaltet Auffindbarkeit wieder aus', :a, $$select public.group_set_find(gid(), false, null)$$, 'ok');
select gnum('Cara findet nichts mehr', :c, $$select jsonb_array_length(public.groups_discover())$$, 0);
select gmsg('Anfrage bei ausgeschalteter Gruppe', :c, $$select public.group_request(gid())$$, 'keine Anfragen');
select gmsg('Ort zu kurz', :a, $$select public.group_set_find(gid(), true, 'K')$$, '2 bis 60');

-- Fünf offene Anfragen höchstens
select gtst('Vier weitere Gruppen auffindbar', :a, $$insert into tg select 'g'||i, (public.create_group('Gruppe '||i)).id from generate_series(1,5) i$$, 'ok');
update public.groups set discoverable = true;
select gtst('Cara fragt 5 Gruppen an', :c, $$select public.group_request(v) from tg where k <> 'g' order by k$$, 'ok');
select gmsg('… die sechste wird abgelehnt', :c, $$select public.group_request(gid())$$, 'schon 5 offene');
select gtst('Direkter Zugriff auf group_requests gesperrt', :c, $$select count(*) from public.group_requests$$, 'err');

-- Prüfung Einladungslink Gruppen (v3.78)
\set QUIET on
\pset tuples_only on
\pset border 0
create function g_role(uid text) returns text language sql immutable as $$
  select case when uid = 'super' then 'postgres' when uid is null then 'anon' else 'authenticated' end
$$;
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
insert into groups (id, name, invite_code) values ('99990000-0000-4000-8000-000000000001','Stammtisch','ABCD2345');
select gtxt('Ohne Anmeldung: Name zum Code', null, $$select public.group_invite_info('ABCD2345')->>'name'$$, 'Stammtisch');
select gtxt('Code mit Leerzeichen und Kleinbuchstaben', null, $$select public.group_invite_info('abcd 2345')->>'name'$$, 'Stammtisch');
select gtxt('Nur der Name, sonst nichts', null, $$select (select count(*) from jsonb_object_keys(public.group_invite_info('ABCD2345')))::text$$, '1');
select gtxt('Unbekannter Code: null, kein Fehler', null, $$select public.group_invite_info('ZZZZZZZZ')::text$$, 'null');
select gtxt('Angemeldet geht auch', 'aaaa1111-0000-4000-8000-00000000000a', $$select public.group_invite_info('ABCD2345')->>'name'$$, 'Stammtisch');

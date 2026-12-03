-- Prüfung legal_accepts / accept_legal (Zustimmung mit Version).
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

insert into auth.users (id, email) values ('aaaa1111-0000-4000-8000-00000000000a','a@example.org'),('bbbb2222-0000-4000-8000-00000000000b','b@example.org');
select gtst('Angemeldet stimmt zu', 'aaaa1111-0000-4000-8000-00000000000a', $$select public.accept_legal('2026-12-04')$$, 'ok');
select gtst('Zweimal ist harmlos', 'aaaa1111-0000-4000-8000-00000000000a', $$select public.accept_legal('2026-12-04')$$, 'ok');
select gnum('Genau eine Zeile', 'super', $$select count(*) from public.legal_accepts$$, 1);
select gtst('Neue Version = neue Zeile', 'aaaa1111-0000-4000-8000-00000000000a', $$select public.accept_legal('2027-01-15')$$, 'ok');
select gnum('Zwei Zeilen für A', 'aaaa1111-0000-4000-8000-00000000000a', $$select count(*) from public.legal_accepts$$, 2);
select gnum('B sieht nichts von A', 'bbbb2222-0000-4000-8000-00000000000b', $$select count(*) from public.legal_accepts$$, 0);
select gtst('Ohne Anmeldung nicht', null, $$select public.accept_legal('2026-12-04')$$, 'err');
select gtst('Unsinnige Version abgelehnt', 'bbbb2222-0000-4000-8000-00000000000b', $$select public.accept_legal('egal')$$, 'err');
select gtst('Direkt einfügen verboten', 'bbbb2222-0000-4000-8000-00000000000b', $$insert into public.legal_accepts (user_id, version) values ('bbbb2222-0000-4000-8000-00000000000b','2026-12-04')$$, 'err');
select gtst('Fremde Zeile ändern verboten', 'bbbb2222-0000-4000-8000-00000000000b', $$update public.legal_accepts set accepted_at = now()$$, 'err');
select gtst('Löschen verboten', 'aaaa1111-0000-4000-8000-00000000000a', $$delete from public.legal_accepts$$, 'err');
delete from auth.users where id = 'aaaa1111-0000-4000-8000-00000000000a';
select gnum('Konto löschen nimmt die Zeilen mit', 'super', $$select count(*) from public.legal_accepts$$, 0);

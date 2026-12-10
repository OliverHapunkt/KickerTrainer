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
  ('bbbb2222-0000-4000-8000-00000000000b','b@example.org');
insert into players (id,user_id,nickname,kind) values
  ('a0000000-0000-4000-8000-0000000000aa','aaaa1111-0000-4000-8000-00000000000a','Oli','account'),
  ('b0000000-0000-4000-8000-0000000000bb','bbbb2222-0000-4000-8000-00000000000b','Basti','account');
insert into admins (user_id) values ('aaaa1111-0000-4000-8000-00000000000a');
\set a '''aaaa1111-0000-4000-8000-00000000000a'''
\set b '''bbbb2222-0000-4000-8000-00000000000b'''
create table t8 (k text primary key, j jsonb);
grant all on t8 to authenticated;

select '-- Senden';
select gtst('Nutzer sendet Idee', :b, $$select public.send_feedback('idee','Bitte einen hellen Modus','{"v":"3.63.0","tab":"play","x":"boese"}')$$, 'ok');
select gtst('Ohne Anmeldung nicht möglich', null, $$select public.send_feedback('idee','Bitte einen hellen Modus','{}')$$, 'err');
select gmsg('Zu kurz abgelehnt', :b, $$select public.send_feedback('idee','ab','{}')$$, 'mehr');
select gmsg('Unbekannte Art abgelehnt', :b, $$select public.send_feedback('spam','Das ist ein Text','{}')$$, 'Art');
select gmsg('Zu lang abgelehnt', :b, $$select public.send_feedback('fehler',repeat('x',2001),'{}')$$, 'lang');
select gnum('Rate-Limit: 5. Eintrag in der Stunde klappt', :b, $$select count(*) from (select public.send_feedback('lob','Gefällt mir sehr gut '||g,'{}') from generate_series(1,4) g) s$$, 4);
select gmsg('Rate-Limit: 6. Eintrag in der Stunde abgelehnt', :b, $$select public.send_feedback('lob','Noch einer','{}')$$, 'Zu viele');

select '-- Sperren und Admin';
select gtst('Tabelle für Nutzer gesperrt', :b, $$select * from public.feedback$$, 'err');
select gtst('Tabelle für Nutzer nicht beschreibbar', :b, $$insert into public.feedback (user_id,nick,kind,body) values ('bbbb2222-0000-4000-8000-00000000000b','x','idee','hallo welt')$$, 'err');
select gtst('Nutzer darf Liste nicht lesen', :b, $$select public.admin_feedback()$$, 'err');
select gtst('Nutzer darf Status nicht ändern', :b, $$select public.admin_feedback_set(gen_random_uuid(),'gelesen')$$, 'err');
select gtst('Nutzer darf nicht löschen', :b, $$select public.admin_feedback_delete(gen_random_uuid())$$, 'err');
select gtst('Anon darf nicht senden', null, $$select public.send_feedback('idee','Hallo Welt hier','{}')$$, 'err');
select gnum('Admin sieht 5 Einträge, davon 5 neu', :a, $$select (public.admin_feedback()->>'neu')::bigint$$, 5);
select gnum('Liste hat 5 Einträge', :a, $$select jsonb_array_length(public.admin_feedback()->'items')$$, 5);
insert into t8 select 'first', (select to_jsonb(x) from (select id, nick, ctx from feedback where kind='idee') x);
select gtxt('Nickname gemerkt', 'super', $$select j->>'nick' from t8 where k='first'$$, 'Basti');
select gtxt('Kontext: bekannte Felder da', 'super', $$select j->'ctx'->>'v' from t8 where k='first'$$, '3.63.0');
select gtxt('Kontext: fremde Felder entfernt', 'super', $$select coalesce(j->'ctx'->>'x','weg') from t8 where k='first'$$, 'weg');
select gtst('Admin setzt Status', :a, $$select public.admin_feedback_set((select (j->>'id')::uuid from t8 where k='first'),'gelesen')$$, 'ok');
select gnum('Neu-Zähler sinkt auf 4', :a, $$select (public.admin_feedback()->>'neu')::bigint$$, 4);
select gnum('Filter nach Status', :a, $$select jsonb_array_length(public.admin_feedback('gelesen')->'items')$$, 1);
select gmsg('Ungültiger Status abgelehnt', :a, $$select public.admin_feedback_set((select (j->>'id')::uuid from t8 where k='first'),'quatsch')$$, 'Status');
select gtst('Admin löscht', :a, $$select public.admin_feedback_delete((select (j->>'id')::uuid from t8 where k='first'))$$, 'ok');
select gnum('Nach Löschen 4 Einträge', :a, $$select (public.admin_feedback()->>'gesamt')::bigint$$, 4);
delete from auth.users where id = 'bbbb2222-0000-4000-8000-00000000000b';
select gnum('Konto löschen entfernt Feedback', :a, $$select (public.admin_feedback()->>'gesamt')::bigint$$, 0);

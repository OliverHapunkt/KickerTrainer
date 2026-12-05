-- Prüfung admin_stats (Betrieb): nur Admins, nur Zahlen.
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
  ('bbbb2222-0000-4000-8000-00000000000b','b@code.kickertrainer.invalid'),
  ('cccc3333-0000-4000-8000-00000000000c','c@code.kickertrainer.invalid');
insert into players (id,user_id,nickname,kind,created_at) values
  ('a0000000-0000-4000-8000-0000000000aa','aaaa1111-0000-4000-8000-00000000000a','Chef','account',now()-interval '40 days'),
  ('b0000000-0000-4000-8000-0000000000bb','bbbb2222-0000-4000-8000-00000000000b','Basti','account',now()-interval '2 days'),
  ('c0000000-0000-4000-8000-0000000000cc','cccc3333-0000-4000-8000-00000000000c','Cara','account',now()-interval '1 day');
insert into players (id,nickname,kind,owner_id) values ('9a000000-0000-4000-8000-0000000000ee','Gast','guest','a0000000-0000-4000-8000-0000000000aa');
insert into admins (user_id) values ('aaaa1111-0000-4000-8000-00000000000a');

insert into matches (id,host_id,mode,detail,goals_per_set,sets_to_win,state,started_at,finished_at,join_code,category,played_ms) values
  ('11111111-0000-4000-8000-000000000001','a0000000-0000-4000-8000-0000000000aa','single','full',5,1,'confirmed',now()-interval '2 hours',now()-interval '1 hour',null,'ranked',600000),
  ('11111111-0000-4000-8000-000000000002','b0000000-0000-4000-8000-0000000000bb','double','simple',5,1,'finished',now()-interval '5 hours',now()-interval '4 hours',null,'casual',0),
  ('11111111-0000-4000-8000-000000000003','a0000000-0000-4000-8000-0000000000aa','single','full',5,1,'cancelled',now()-interval '10 minutes',null,null,'ranked',0);
insert into match_players (match_id,player_id,team,is_host) values
  ('11111111-0000-4000-8000-000000000001','a0000000-0000-4000-8000-0000000000aa',1,true),
  ('11111111-0000-4000-8000-000000000001','b0000000-0000-4000-8000-0000000000bb',2,false),
  ('11111111-0000-4000-8000-000000000002','b0000000-0000-4000-8000-0000000000bb',1,true),
  ('11111111-0000-4000-8000-000000000002','c0000000-0000-4000-8000-0000000000cc',2,false);
insert into sessions (user_id,id,started_at,discipline) values
  ('bbbb2222-0000-4000-8000-00000000000b','s1',now()-interval '1 day','s3'),
  ('bbbb2222-0000-4000-8000-00000000000b','s2',now()-interval '20 days','s3');

create table t6 (j jsonb);
grant all on t6 to authenticated;
select gtst('Admin darf die Zahlen laden', 'aaaa1111-0000-4000-8000-00000000000a', $$insert into t6 select public.admin_stats()$$, 'ok');
select gtst('Normales Konto bekommt nichts', 'bbbb2222-0000-4000-8000-00000000000b', $$select public.admin_stats()$$, 'err');
select gmsg('… Meldung „Kein Zugriff“', 'bbbb2222-0000-4000-8000-00000000000b', $$select public.admin_stats()$$, 'Kein Zugriff');
select gtst('Ohne Anmeldung nichts', null, $$select public.admin_stats()$$, 'err');
select gtst('Admin-Tabelle ist für Nutzer gesperrt', 'bbbb2222-0000-4000-8000-00000000000b', $$select * from public.admins$$, 'err');
select gtst('Nutzer kann sich nicht zum Admin machen', 'bbbb2222-0000-4000-8000-00000000000b', $$insert into public.admins values ('bbbb2222-0000-4000-8000-00000000000b')$$, 'err');
select gtxt('is_admin: Admin', 'aaaa1111-0000-4000-8000-00000000000a', $$select public.is_admin()::text$$, 'true');
select gtxt('is_admin: normal', 'bbbb2222-0000-4000-8000-00000000000b', $$select public.is_admin()::text$$, 'false');
select gtst('is_admin: anonym darf nicht aufrufen', null, $$select public.is_admin()$$, 'err');
select case when (select (j->'konten'->>'gesamt')::int from t6)=3 and (select (j->'konten'->>'tage7')::int from t6)=2 and (select (j->'konten'->>'tage30')::int from t6)=2 then 'PASS  Konten gesamt 3, 7 Tage 2, 30 Tage 2' else 'FAIL  Konten '||(select (j->'konten')::text from t6) end;
select case when (select (j->'konten'->>'code')::int from t6)=2 and (select (j->'konten'->>'email')::int from t6)=1 and (select (j->'konten'->>'gaeste')::int from t6)=1 then 'PASS  Code 2, E-Mail 1, Gäste 1' else 'FAIL  Kontoarten' end;
select case when (select jsonb_array_length(j->'konten'->'verlauf') from t6)=30 then 'PASS  30 Tage Verlauf' else 'FAIL  Verlauf' end;
select case when (select j->'konten'->'neu'->0->>'nick' from t6)='Cara' and (select (j->'konten'->'neu'->0->>'spiele')::int from t6)=1 and not ((select j->'konten'->'neu'->0 from t6) ? 'user_id') then 'PASS  Neueste zuerst, nur Nickname/Datum/Art/Zähler' else 'FAIL  Neue Konten '||(select (j->'konten'->'neu')::text from t6) end;
select case when (select (j->'spiele'->>'gespielt')::int from t6)=2 and (select (j->'spiele'->>'abgebrochen')::int from t6)=1 and (select (j->'spiele'->>'einzel')::int from t6)=1 and (select (j->'spiele'->>'doppel')::int from t6)=1 then 'PASS  Spiele: 2 gespielt, 1 abgebrochen, 1 Einzel, 1 Doppel' else 'FAIL  Spiele '||(select (j->'spiele')::text from t6) end;
select case when (select (j->'spiele'->>'wertung')::int from t6)=1 and (select (j->'spiele'->>'locker')::int from t6)=1 and (select (j->'spiele'->>'mit_toren')::int from t6)=1 and (select (j->'spiele'->>'minuten')::numeric from t6)=10.0 then 'PASS  Wertung/locker, mit Toren, Ø 10 Minuten' else 'FAIL  Spiele-Details' end;
select case when (select (j->'aktiv'->>'spiel7')::int from t6)=3 and (select (j->'aktiv'->>'training7')::int from t6)=1 and (select (j->'aktiv'->>'training30')::int from t6)=1 then 'PASS  Aktive Nutzer' else 'FAIL  Aktiv '||(select (j->'aktiv')::text from t6) end;
select case when (select (j->'training'->>'einheiten')::int from t6)=2 and (select (j->'training'->>'tage7')::int from t6)=1 then 'PASS  Training' else 'FAIL  Training' end;
select case when (select (j->'bindung'->>'ein_spiel')::int from t6)=3 and (select (j->'bindung'->>'training')::int from t6)=1 and (select (j->'bindung'->>'weder')::int from t6)=0 then 'PASS  Bindung' else 'FAIL  Bindung '||(select (j->'bindung')::text from t6) end;

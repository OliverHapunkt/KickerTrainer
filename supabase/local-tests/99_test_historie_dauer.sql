-- Prüfung my_match_history: Feld dur (Spieldauer aus Torzeiten).

\set QUIET on
\pset tuples_only on
\pset border 0

create table t3 (name text primary key, id uuid);
-- Codes getrennt ablegen: Wer beitreten will, darf das Spiel vorher nicht sehen
-- und kann den Code also nicht selbst aus matches lesen. Genau das ist gewollt.
create table t3c (name text primary key, code text);
grant select on t3, t3c to authenticated;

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

create function gjson(label text, uid text, sql text, key text, expect text)
returns text language plpgsql as $$
declare j jsonb; got text;
begin
  perform set_config('request.jwt.claim.sub', coalesce(nullif(uid,'super'), ''), true);
  execute 'set local role ' || g_role(uid);
  execute sql into j;
  reset role;
  got := coalesce(j ->> key, 'null');
  if got = expect then return 'PASS  ' || label || ' (' || key || '=' || got || ')'; end if;
  return 'FAIL  ' || label || '  (' || key || ': erwartet ' || expect || ', war ' || got || ')';
exception when others then
  reset role;
  return 'FAIL  ' || label || '  (Fehler: ' || left(sqlerrm, 95) || ')';
end $$;

insert into auth.users (id, email) values ('aaaa1111-0000-4000-8000-00000000000a', 'h@example.org');
select gtst('Nickname', 'super', $$insert into players (user_id,nickname,kind) values ('aaaa1111-0000-4000-8000-00000000000a','Host','account')$$, 'ok');
insert into t3 select nickname, id from players;
insert into matches (id, host_id, mode, detail, goals_per_set, sets_to_win, state, started_at, finished_at, join_code)
  values ('11111111-0000-4000-8000-000000000001',(select id from t3 where name='Host'),'single','full',5,1,'finished',now() - interval '1 hour', now() - interval '50 minutes', null),
         ('11111111-0000-4000-8000-000000000002',(select id from t3 where name='Host'),'single','simple',5,1,'finished',now() - interval '2 hour', now() - interval '110 minutes', null);
insert into match_players (match_id, player_id, team, is_host) select m, (select id from t3 where name='Host'), 1, true
  from (values ('11111111-0000-4000-8000-000000000001'::uuid),('11111111-0000-4000-8000-000000000002'::uuid)) v(m);
insert into match_sets (match_id, set_no, score1, score2, winner_team) values
  ('11111111-0000-4000-8000-000000000001',1,5,2,1),('11111111-0000-4000-8000-000000000002',1,5,2,1);
insert into goals (match_id, set_no, seq, team, t) values
  ('11111111-0000-4000-8000-000000000001',1,1,1, now() - interval '59 minutes'),
  ('11111111-0000-4000-8000-000000000001',1,2,1, now() - interval '56 minutes 30 seconds'),
  ('11111111-0000-4000-8000-000000000001',1,3,2, now() - interval '52 minutes');
-- (alte Spiele ohne Uhr: direkt als beendet angelegt)
create table t4 (j jsonb);
grant all on t4 to authenticated;
select gtst('Historie liest', 'aaaa1111-0000-4000-8000-00000000000a', $$insert into t4 select public.my_match_history()$$, 'ok');
select case when (select jsonb_array_length(j) from t4)=2 then 'PASS  zwei Spiele' else 'FAIL  zwei Spiele' end;
select case when (select (e->>'dur')::int from t4, jsonb_array_elements(j) e where e->>'id'='11111111-0000-4000-8000-000000000001')=420 then 'PASS  Dauer 7 Minuten aus den Torzeiten' else 'FAIL  Dauer' end;
select case when (select e->'dur' = 'null'::jsonb or not e ? 'dur' from t4, jsonb_array_elements(j) e where e->>'id'='11111111-0000-4000-8000-000000000002') then 'PASS  ohne Torzeiten keine Dauer' else 'FAIL  ohne Torzeiten' end;

-- Spielzeit (v3.37): Uhr läuft ab Start, Pause hält an, Ende friert ein
insert into auth.users (id, email) values ('bbbb2222-0000-4000-8000-00000000000b', 'b@example.org'),('cccc3333-0000-4000-8000-00000000000c','c@example.org');
select gtst('Weitere Nicknames', 'super', $$insert into players (user_id,nickname,kind) values ('bbbb2222-0000-4000-8000-00000000000b','Basti','account'),('cccc3333-0000-4000-8000-00000000000c','Cleo','account')$$, 'ok');
insert into t3 select nickname, id from players where nickname in ('Basti','Cleo');
insert into matches (id, host_id, mode, detail, goals_per_set, sets_to_win, state, started_at, join_code)
  values ('11111111-0000-4000-8000-000000000003',(select id from t3 where name='Host'),'single','full',5,1,'running',now() - interval '10 minutes', null);
insert into match_players (match_id, player_id, team, is_host) values
  ('11111111-0000-4000-8000-000000000003',(select id from t3 where name='Host'),1,true),
  ('11111111-0000-4000-8000-000000000003',(select id from t3 where name='Basti'),2,false);
select case when (select run_since is not null and played_ms = 0 from matches where id='11111111-0000-4000-8000-000000000003') then 'PASS  Uhr läuft ab Start' else 'FAIL  Uhr läuft ab Start' end;
select gtst('Fremder darf nicht pausieren', 'cccc3333-0000-4000-8000-00000000000c', $$select public.match_clock('11111111-0000-4000-8000-000000000003', false)$$, 'err');
select gtst('Mitspieler pausiert', 'bbbb2222-0000-4000-8000-00000000000b', $$select public.match_clock('11111111-0000-4000-8000-000000000003', false)$$, 'ok');
select case when (select run_since is null and played_ms between 595000 and 605000 from matches where id='11111111-0000-4000-8000-000000000003') then 'PASS  Pause: 10 min festgeschrieben' else 'FAIL  Pause' end;
select gtst('Zweimal Pause schadet nicht', 'aaaa1111-0000-4000-8000-00000000000a', $$select public.match_clock('11111111-0000-4000-8000-000000000003', false)$$, 'ok');
select gtst('Host lässt weiterlaufen', 'aaaa1111-0000-4000-8000-00000000000a', $$select public.match_clock('11111111-0000-4000-8000-000000000003', true)$$, 'ok');
update matches set run_since = run_since - interval '2 minutes' where id='11111111-0000-4000-8000-000000000003';
update matches set state='finished', finished_at=now() where id='11111111-0000-4000-8000-000000000003';
select case when (select run_since is null and played_ms between 715000 and 725000 from matches where id='11111111-0000-4000-8000-000000000003') then 'PASS  Ende friert 12 min ein' else 'FAIL  Ende friert ein' end;
select gtst('Nach dem Ende keine Uhr mehr', 'aaaa1111-0000-4000-8000-00000000000a', $$select public.match_clock('11111111-0000-4000-8000-000000000003', true)$$, 'err');
update matches set state='running', finished_at=null where id='11111111-0000-4000-8000-000000000003';
select case when (select run_since is null from matches where id='11111111-0000-4000-8000-000000000003') then 'PASS  Korrektur: Uhr bleibt in Pause' else 'FAIL  Korrektur' end;
update matches set state='finished', finished_at=now() where id='11111111-0000-4000-8000-000000000003';
insert into match_sets (match_id, set_no, score1, score2, winner_team) values ('11111111-0000-4000-8000-000000000003',1,5,1,1);
delete from t4;
select gtst('Historie erneut', 'aaaa1111-0000-4000-8000-00000000000a', $$insert into t4 select public.my_match_history()$$, 'ok');
select case when (select (e->>'dur')::int between 715 and 725 and (e->>'timed')::boolean from t4, jsonb_array_elements(j) e where e->>'id'='11111111-0000-4000-8000-000000000003') then 'PASS  Historie nimmt gemessene Spielzeit' else 'FAIL  Historie Spielzeit' end;
select case when (select (e->>'dur')::int from t4, jsonb_array_elements(j) e where e->>'id'='11111111-0000-4000-8000-000000000001')=420 then 'PASS  Ohne Uhr weiter Torspanne' else 'FAIL  Ohne Uhr Torspanne' end;

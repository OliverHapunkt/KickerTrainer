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
  values ('11111111-0000-4000-8000-000000000001',(select id from t3 where name='Host'),'single','full',5,1,'running',now() - interval '1 hour', null, null),
         ('11111111-0000-4000-8000-000000000002',(select id from t3 where name='Host'),'single','simple',5,1,'running',now() - interval '2 hour', null, null);
insert into match_players (match_id, player_id, team, is_host) select m, (select id from t3 where name='Host'), 1, true
  from (values ('11111111-0000-4000-8000-000000000001'::uuid),('11111111-0000-4000-8000-000000000002'::uuid)) v(m);
insert into match_sets (match_id, set_no, score1, score2, winner_team) values
  ('11111111-0000-4000-8000-000000000001',1,5,2,1),('11111111-0000-4000-8000-000000000002',1,5,2,1);
insert into goals (match_id, set_no, seq, team, t) values
  ('11111111-0000-4000-8000-000000000001',1,1,1, now() - interval '59 minutes'),
  ('11111111-0000-4000-8000-000000000001',1,2,1, now() - interval '56 minutes 30 seconds'),
  ('11111111-0000-4000-8000-000000000001',1,3,2, now() - interval '52 minutes');
update matches set state='finished', finished_at=now()-interval '50 minutes' where id in ('11111111-0000-4000-8000-000000000001','11111111-0000-4000-8000-000000000002');
create table t4 (j jsonb);
grant all on t4 to authenticated;
select gtst('Historie liest', 'aaaa1111-0000-4000-8000-00000000000a', $$insert into t4 select public.my_match_history()$$, 'ok');
select case when (select jsonb_array_length(j) from t4)=2 then 'PASS  zwei Spiele' else 'FAIL  zwei Spiele' end;
select case when (select (e->>'dur')::int from t4, jsonb_array_elements(j) e where e->>'id'='11111111-0000-4000-8000-000000000001')=420 then 'PASS  Dauer 7 Minuten aus den Torzeiten' else 'FAIL  Dauer' end;
select case when (select e->'dur' = 'null'::jsonb or not e ? 'dur' from t4, jsonb_array_elements(j) e where e->>'id'='11111111-0000-4000-8000-000000000002') then 'PASS  ohne Torzeiten keine Dauer' else 'FAIL  ohne Torzeiten' end;

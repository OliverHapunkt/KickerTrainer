-- Prüfung v3.84: Gäste der Gegenseite zählen, Ergebnis sofort gewertet, Anfechten (2 h), direktes Korrigieren.
-- undo_goal mit Mitzählern, swap_positions. Testgerüst wie 30_test_lobby.sql.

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

insert into auth.users (id, email) values
  ('aaaa1111-0000-4000-8000-00000000000a', 'h@example.org'),
  ('bbbb2222-0000-4000-8000-00000000000b', 'b@example.org'),
  ('cccc3333-0000-4000-8000-00000000000c', 'c@example.org');
\set H 'aaaa1111-0000-4000-8000-00000000000a'
\set B 'bbbb2222-0000-4000-8000-00000000000b'
\set C 'cccc3333-0000-4000-8000-00000000000c'
insert into players (id,user_id,nickname,kind) values
  ('a0000000-0000-4000-8000-0000000000aa','aaaa1111-0000-4000-8000-00000000000a','Host','account'),
  ('b0000000-0000-4000-8000-0000000000bb','bbbb2222-0000-4000-8000-00000000000b','Basti','account'),
  ('c0000000-0000-4000-8000-0000000000cc','cccc3333-0000-4000-8000-00000000000c','Chris','account');
insert into players (id,nickname,kind,owner_id) values
  ('90000000-0000-4000-8000-000000000001','GastA','guest','a0000000-0000-4000-8000-0000000000aa'),
  ('90000000-0000-4000-8000-000000000002','GastB','guest','a0000000-0000-4000-8000-0000000000aa'),
  ('90000000-0000-4000-8000-000000000003','GastC','guest','a0000000-0000-4000-8000-0000000000aa');
create table tm (k text primary key, v uuid);
insert into tm values ('m','cccc0000-0000-4000-8000-0000000000a1');
create function mm() returns uuid language sql as $$ select v from tm where k='m' $$;

\echo
select '== Doppel: Host+Basti (eigene Handys) gegen zwei Gäste ==';
insert into matches (id, host_id, mode, detail, goals_per_set, sets_to_win, state, started_at, category, join_code)
  values (mm(), 'a0000000-0000-4000-8000-0000000000aa', 'double', 'full', 9, 1, 'running', now(), 'casual', null);
insert into match_players (match_id, player_id, team, is_host, position, device) values
  (mm(), 'a0000000-0000-4000-8000-0000000000aa', 1, true, 'def', 'own'),
  (mm(), 'b0000000-0000-4000-8000-0000000000bb', 1, false, 'off', 'own'),
  (mm(), '90000000-0000-4000-8000-000000000001', 2, false, 'off', null),
  (mm(), '90000000-0000-4000-8000-000000000002', 2, false, 'def', null);
insert into match_sets (match_id,set_no,started_at) values (mm(),1,now());
select gtxt('Gäste-Team hat niemanden mit Handy: Basti (Sturm) zählt mit', 'super', $$select (public.guest_counter(mm(), 2::smallint) = 'b0000000-0000-4000-8000-0000000000bb')::text$$, 'true');
select gtxt('Das eigene Team hat Handys: niemand extra', 'super', $$select coalesce(public.guest_counter(mm(), 1::smallint)::text,'null')$$, 'null');
select gtst('Basti zählt Tor des Gastes (Gegenseite)', :'B', $$select public.record_goal(mm(), 2::smallint, '90000000-0000-4000-8000-000000000001', 'off')$$, 'ok');
select gmsg('Basti zählt nur Tore von Gästen, nicht von Echten', :'B', $$select public.record_goal(mm(), 2::smallint, 'a0000000-0000-4000-8000-0000000000aa', 'def')$$, 'Gäste');
select gtst('Eigenes Team zählt Basti wie bisher', :'B', $$select public.record_goal(mm(), 1::smallint, 'b0000000-0000-4000-8000-0000000000bb', 'off')$$, 'ok');
select gnum('2 Tore im Spiel', 'super', $$select count(*) from goals where match_id = mm()$$, 2);

\echo
select '== Team ohne Handy-Besitzer, aber Host zählt für alle: niemand extra ==';
insert into tm values ('n','cccc0000-0000-4000-8000-0000000000a2');
insert into matches (id, host_id, mode, detail, goals_per_set, sets_to_win, state, started_at, category, join_code)
  values ('cccc0000-0000-4000-8000-0000000000a2', 'a0000000-0000-4000-8000-0000000000aa', 'double', 'full', 9, 1, 'running', now(), 'casual', null);
insert into match_players (match_id, player_id, team, is_host, position, device) values
  ('cccc0000-0000-4000-8000-0000000000a2', 'a0000000-0000-4000-8000-0000000000aa', 1, true, 'def', null),
  ('cccc0000-0000-4000-8000-0000000000a2', 'b0000000-0000-4000-8000-0000000000bb', 1, false, 'off', 'own'),
  ('cccc0000-0000-4000-8000-0000000000a2', '90000000-0000-4000-8000-000000000003', 2, false, 'off', null);
select gtxt('Host zählt für alle: kein Gäste-Zähler', 'super', $$select coalesce(public.guest_counter('cccc0000-0000-4000-8000-0000000000a2', 2::smallint)::text,'null')$$, 'null');

\echo
select '== Sofort gewertet, Anfechten, Korrigieren ==';
select gtst('Basti zählt bis 9 für Gäste', :'B', $$select public.record_goal(mm(), 2::smallint, '90000000-0000-4000-8000-000000000001', 'off') from generate_series(1,8)$$, 'ok');
select gtxt('Spiel ist beendet und sofort gewertet', 'super', $$select state from matches where id = mm()$$, 'confirmed');
select gtst('Nicht-Mitspieler (Chris) kann nicht anfechten', :'C', $$select public.confirm_match(mm(), 'reject')$$, 'err');
select gtst('Basti ficht an', :'B', $$select public.confirm_match(mm(), 'reject', 'Stand war anders')$$, 'ok');
select gtxt('… strittig', 'super', $$select state from matches where id = mm()$$, 'disputed');
select gtst('Basti zieht zurück', :'B', $$select public.confirm_match(mm(), 'ok')$$, 'ok');
select gtxt('… wieder gewertet', 'super', $$select state from matches where id = mm()$$, 'confirmed');
select gtst('Host korrigiert direkt', :'H', $$select public.reopen_match(mm())$$, 'ok');
select gtxt('… läuft wieder', 'super', $$select state from matches where id = mm()$$, 'running');
select gtst('Spiel wieder beenden', 'super', $$update matches set state='finished', finished_at = now() - interval '121 minutes' where id = mm()$$, 'ok');
select gtxt('Nach Ende gewertet', 'super', $$select public.settle_match(mm())$$, 'confirmed');
select gmsg('Nach 2 h kein Anfechten mehr', :'B', $$select public.confirm_match(mm(), 'reject')$$, 'endgültig');
select gmsg('Nach 2 h kein Korrigieren mehr', :'H', $$select public.reopen_match(mm())$$, '2 Stunden');

-- Prüfung Lobby-Plätze (v3.60): selbst setzen, tauschen, Sperre, Profil mit Form und Rang.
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

-- Konten: Host H(f0), A f1, B f2, C f3, D f4, E f5, F f6; Gast G (gehört H)
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000f0','h@x.org'),('00000000-0000-4000-8000-0000000000f1','a@x.org'),
  ('00000000-0000-4000-8000-0000000000f2','b@x.org'),('00000000-0000-4000-8000-0000000000f3','c@x.org'),
  ('00000000-0000-4000-8000-0000000000f4','d@x.org'),('00000000-0000-4000-8000-0000000000f5','e@x.org'),
  ('00000000-0000-4000-8000-0000000000f6','f@x.org');
insert into players (id,user_id,nickname,kind) values
  ('a0000000-0000-4000-8000-0000000000f0','00000000-0000-4000-8000-0000000000f0','Hal','account'),
  ('a0000000-0000-4000-8000-0000000000f1','00000000-0000-4000-8000-0000000000f1','Ali','account'),
  ('a0000000-0000-4000-8000-0000000000f2','00000000-0000-4000-8000-0000000000f2','Bob','account'),
  ('a0000000-0000-4000-8000-0000000000f3','00000000-0000-4000-8000-0000000000f3','Cyd','account'),
  ('a0000000-0000-4000-8000-0000000000f4','00000000-0000-4000-8000-0000000000f4','Don','account'),
  ('a0000000-0000-4000-8000-0000000000f5','00000000-0000-4000-8000-0000000000f5','Eve','account'),
  ('a0000000-0000-4000-8000-0000000000f6','00000000-0000-4000-8000-0000000000f6','Fay','account');
insert into players (id,nickname,kind,owner_id) values ('a0000000-0000-4000-8000-0000000000aa','Gus','guest','a0000000-0000-4000-8000-0000000000f0');
insert into players (id,nickname,kind,owner_id) values ('a0000000-0000-4000-8000-0000000000ab','Fremdgast','guest','a0000000-0000-4000-8000-0000000000f1');
insert into ratings (player_id,kind,rating,games,wins,draws) values
  ('a0000000-0000-4000-8000-0000000000f1','double',1200,10,5,0),('a0000000-0000-4000-8000-0000000000f2','double',1100,10,5,0),
  ('a0000000-0000-4000-8000-0000000000f3','double',900,10,5,0);

create table tv (k text, v text); grant all on tv to authenticated;
create function nick(p uuid) returns text language sql as $$ select nickname from players where id = p $$;
create function lineup(mid uuid) returns text language sql as $$
  select coalesce((select string_agg(nick(player_id), '' order by nick(player_id)) from match_players where match_id = mid and team = 1), '')
    || '|' || coalesce((select string_agg(nick(player_id), '' order by nick(player_id)) from match_players where match_id = mid and team = 2), '') $$;
create function finish(mid uuid, w int) returns void language plpgsql as $$
begin
  update matches set state = 'running', join_code = null, started_at = now() where id = mid and state = 'lobby';
  insert into match_sets (match_id, set_no, score1, score2, winner_team) values (mid, 1, case when w = 1 then 5 else 2 end, case when w = 2 then 5 else 2 end, w)
    on conflict (match_id, set_no) do update set score1 = excluded.score1, score2 = excluded.score2, winner_team = excluded.winner_team;
  update matches set state = 'finished', finished_at = clock_timestamp() where id = mid;
end $$;
create function lob() returns uuid language sql as $$ select v::uuid from tv where k = 'lobby' $$;
create function cur() returns uuid language sql as $$ select id from matches where lobby_id = lob() and state = 'lobby' order by created_at desc limit 1 $$;
create function run() returns uuid language sql as $$ select id from matches where lobby_id = lob() and state = 'running' order by created_at desc limit 1 $$;
create function qn(i int) returns uuid language sql security definer as $$ select id from lobby_queue where lobby_id = lob() order by ord offset i - 1 limit 1 $$;
create function qtxt() returns text language sql as $$
  select coalesce(string_agg(coalesce(nick(p1),'_') || '+' || coalesce(nick(p2),'_'), ',' order by ord), '') from lobby_queue where lobby_id = lob() $$;
create function aged() returns void language sql as $$ update lobbies set q_since = now() - interval '200 seconds' where id = lob() $$;

select gtst('Lobby anlegen (Doppel, Positionen)', '00000000-0000-4000-8000-0000000000f0',
  $$insert into tv select 'lobby', (public.create_lobby('double','full',5::smallint,1::smallint,null,'ranked','{}'::jsonb)).lobby_id::text$$, 'ok');
insert into tv select 'code', code from lobbies where id = lob();
delete from match_players where match_id = cur() and player_id <> 'a0000000-0000-4000-8000-0000000000f0';
select gtst('A tritt bei', '00000000-0000-4000-8000-0000000000f1', $$select public.join_lobby((select v from tv where k = 'code'))$$, 'ok');
select gtst('B tritt bei', '00000000-0000-4000-8000-0000000000f2', $$select public.join_lobby((select v from tv where k = 'code'))$$, 'ok');
select gtst('C tritt bei', '00000000-0000-4000-8000-0000000000f3', $$select public.join_lobby((select v from tv where k = 'code'))$$, 'ok');
select gtst('F nicht in der Lobby', '00000000-0000-4000-8000-0000000000f6', $$select public.lobby_take_seat(cur(), 2::smallint)$$, 'err');
delete from match_players where match_id = cur() and player_id <> 'a0000000-0000-4000-8000-0000000000f0';
select gtst('A setzt sich in Team 2', '00000000-0000-4000-8000-0000000000f1', $$select public.lobby_take_seat(cur(), 2::smallint)$$, 'ok');
select gtxt('… in den Sturm', 'super', $$select position from match_players where match_id = cur() and player_id = 'a0000000-0000-4000-8000-0000000000f1'$$, 'off');
select gmsg('B will auch in den Sturm', '00000000-0000-4000-8000-0000000000f2', $$select public.lobby_take_seat(cur(), 2::smallint, 'off')$$, 'belegt');
select gtst('B setzt sich in Team 2 (Abwehr)', '00000000-0000-4000-8000-0000000000f2', $$select public.lobby_take_seat(cur(), 2::smallint)$$, 'ok');
select gtxt('… Abwehr', 'super', $$select position from match_players where match_id = cur() and player_id = 'a0000000-0000-4000-8000-0000000000f2'$$, 'def');
select gmsg('Team 2 voll', '00000000-0000-4000-8000-0000000000f3', $$select public.lobby_take_seat(cur(), 2::smallint)$$, 'belegt');
select gtst('B tauscht', '00000000-0000-4000-8000-0000000000f2', $$select public.lobby_swap_pos(cur())$$, 'ok');
select gtxt('A jetzt Abwehr, B Sturm', 'super', $$select string_agg(nick(player_id)||':'||position, ',' order by nick(player_id)) from match_players where match_id = cur() and team = 2$$, 'Ali:def,Bob:off');
select gmsg('C tauscht fremdes Team nicht', '00000000-0000-4000-8000-0000000000f3', $$select public.lobby_swap_pos(cur(), 'a0000000-0000-4000-8000-0000000000f1')$$, 'Team selbst');
select gtst('Host tauscht Team 2', '00000000-0000-4000-8000-0000000000f0', $$select public.lobby_swap_pos(cur(), 'a0000000-0000-4000-8000-0000000000f1')$$, 'ok');
select gtst('A wechselt in Team 1', '00000000-0000-4000-8000-0000000000f1', $$select public.lobby_take_seat(cur(), 1::smallint)$$, 'ok');
select gtxt('Team 1: Hal + Ali', 'super', $$select string_agg(nick(player_id), '+' order by nick(player_id)) from match_players where match_id = cur() and team = 1$$, 'Ali+Hal');
select gtst('Nicht-Host sperrt nicht', '00000000-0000-4000-8000-0000000000f1', $$select public.lobby_set_lock(lob(), true)$$, 'err');
select gtst('Host sperrt', '00000000-0000-4000-8000-0000000000f0', $$select public.lobby_set_lock(lob(), true)$$, 'ok');
select gtxt('lobby_view: gesperrt', '00000000-0000-4000-8000-0000000000f3', $$select public.lobby_view(lob())->>'locked'$$, 'true');
select gmsg('C darf nicht', '00000000-0000-4000-8000-0000000000f3', $$select public.lobby_take_seat(cur(), 2::smallint)$$, 'Host verteilt');
select gtst('Gesperrt: B tauscht trotzdem', '00000000-0000-4000-8000-0000000000f2', $$select public.lobby_swap_pos(cur())$$, 'ok');
select gtst('Host gibt frei', '00000000-0000-4000-8000-0000000000f0', $$select public.lobby_set_lock(lob(), false)$$, 'ok');
select gtst('C fordert heraus', '00000000-0000-4000-8000-0000000000f3', $$select public.queue_join(lob())$$, 'ok');
select gtst('C setzt sich doch', '00000000-0000-4000-8000-0000000000f3', $$select public.lobby_take_seat(cur(), 2::smallint)$$, 'ok');
select gnum('… und ist aus der Schlange', 'super', $$select count(*) from lobby_queue where lobby_id = lob()$$, 0);
select gtst('Spiel startet', '00000000-0000-4000-8000-0000000000f0', $$select public.start_match(cur())$$, 'ok');
select gmsg('Im laufenden Spiel kein Platzwechsel', '00000000-0000-4000-8000-0000000000f3', $$select public.lobby_take_seat(run(), 1::smallint)$$, 'läuft');
-- Abbruch: Lobby bleibt, neues Spiel mit gleicher Aufstellung (Fehler 09.12.)
insert into tv select 'before', lineup(run());
update matches set state = 'cancelled' where id = run();
select gtst('Nach Abbruch: offenes Spiel da', 'super', $$select cur()::text$$, 'ok');
select gtxt('… gleiche Aufstellung', 'super', $$select (lineup(cur()) = (select v from tv where k = 'before'))::text$$, 'true');
select gtxt('my_lobby findet die Lobby', '00000000-0000-4000-8000-0000000000f0', $$select ((public.my_lobby()->>'match') = cur()::text)::text$$, 'true');
select gtst('Weiter: Spiel startet', '00000000-0000-4000-8000-0000000000f0', $$select public.start_match(cur())$$, 'ok');
-- Profil: Form und Rang
select finish(run(), 1);
update matches set state = 'confirmed' where id = (select id from matches where lobby_id = lob() order by created_at desc limit 1);
update players set ranking_opt_in = true where id = 'a0000000-0000-4000-8000-0000000000f1';
update ratings set games = 12 where player_id = 'a0000000-0000-4000-8000-0000000000f1' and kind = 'double';
select gtxt('Profil: Form der letzten Spiele', '00000000-0000-4000-8000-0000000000f2', $$select public.player_profile('a0000000-0000-4000-8000-0000000000f1')->>'form'$$, '["S"]');
select gtxt('Profil: Ranglistenplatz', '00000000-0000-4000-8000-0000000000f2', $$select public.player_profile('a0000000-0000-4000-8000-0000000000f1')->'rank'->'double'->>'pos'$$, '1');
select gtxt('Verlierer: N', '00000000-0000-4000-8000-0000000000f1', $$select public.player_profile('a0000000-0000-4000-8000-0000000000f2')->>'form'$$, '["N"]');

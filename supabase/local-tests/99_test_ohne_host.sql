-- Prüfung Lobby ohne Host (v3.66): alle gleich, „wer zählt“ frei übernehmbar, Hinweis bei Regeländerung, Korrektur und Löschen.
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
create function u(c text) returns text language sql immutable as $$ select '00000000-0000-4000-8000-0000000000' || c $$;
create function pid(c text) returns uuid language sql immutable as $$ select ('a0000000-0000-4000-8000-0000000000' || c)::uuid $$;
create function note() returns text language sql security definer as $$ select coalesce(nick(note_by),'') || ': ' || coalesce(note_text,'') from lobbies where id = lob() $$;
create function host() returns text language sql security definer as $$ select nick(host_id) from lobbies where id = lob() $$;

select gtst('H legt Lobby an (Einzel)', u('f0'),
  $$insert into tv select 'lobby', (public.create_lobby('single','simple',5::smallint,1::smallint,null,'ranked','{}'::jsonb)).lobby_id::text$$, 'ok');
insert into tv select 'code', code from lobbies where id = lob();
select gtst('A tritt bei', u('f1'), $$select public.join_lobby((select v from tv where k = 'code'))$$, 'ok');
select gtst('B tritt bei', u('f2'), $$select public.join_lobby((select v from tv where k = 'code'))$$, 'ok');
select gtxt('lobby_can: A ja', u('f1'), $$select public.lobby_can(lob())::text$$, 'true');
select gtxt('lobby_can: F (draußen) nein', u('f6'), $$select public.lobby_can(lob())::text$$, 'false');
select gtst('lobby_note nicht direkt aufrufbar', u('f1'), $$select public.lobby_note(lob(), 'x')$$, 'err');

-- Regeln: jeder in der Lobby, mit Hinweis
select gtst('A ändert Regeln (3 Gewinnsätze, 7 Tore)', u('f1'), $$select public.update_match_rules(cur(), null, null, 7::smallint, 3::smallint, null, null, null, null, null, false, false)$$, 'ok');
select gtxt('Hinweis für alle', 'super', $$select note()$$, 'Ali: 7 Tore je Satz, 3 Gewinnsätze');
select gtxt('lobby_view zeigt den Hinweis', u('f2'), $$select (public.lobby_view(lob())->'note'->>'nickname') || ' / ' || (public.lobby_view(lob())->'note'->>'text')$$, 'Ali / 7 Tore je Satz, 3 Gewinnsätze');
select gtst('F (draußen) ändert nichts', u('f6'), $$select public.update_match_rules(cur(), null, null, 5::smallint, null, null, null, null, null, null, false, false)$$, 'err');
select gtst('B ändert den Ablauf', u('f2'), $$select public.lobby_set_mode(lob(), 'king', null, null)$$, 'ok');
select gtxt('… Hinweis', 'super', $$select note()$$, 'Bob: Ablauf: Gewinner bleibt');
select gtst('Gleicher Ablauf noch einmal: kein neuer Hinweis', u('f1'), $$select public.lobby_set_mode(lob(), 'king', null, null)$$, 'ok');
select gtxt('… Hinweis bleibt von B', 'super', $$select note()$$, 'Bob: Ablauf: Gewinner bleibt');
select gtst('A erneuert den Code', u('f1'), $$select public.lobby_new_code(lob())$$, 'ok');
update tv set v = (select code from lobbies where id = lob()) where k = 'code';

-- Plätze und Start
delete from match_players where match_id = cur();
select gtst('A setzt B in Team 2', u('f1'), $$select public.lobby_seat(cur(), pid('f2'), 2::smallint)$$, 'ok');
select gtst('A setzt sich in Team 1', u('f1'), $$select public.lobby_take_seat(cur(), 1::smallint)$$, 'ok');
select gtst('B startet', u('f2'), $$select public.start_match(cur())$$, 'ok');
insert into tv select 'm1', run()::text;
create function m1() returns uuid language sql as $$ select v::uuid from tv where k = 'm1' $$;
select gtxt('Zählen bleibt bei H (Start übernimmt nicht)', 'super', $$select nick(host_id) from matches where id = m1()$$, 'Hal');
select gmsg('Im laufenden Spiel ändert nur, wer zählt', u('f1'), $$select public.update_match_rules(m1(), null, null, null, 2::smallint, null, null, null, null, null, false, false)$$, 'wer zählt');
select gmsg('A zählt nicht für das andere Team', u('f1'), $$select public.record_goal(m1(), 2::smallint)$$, 'Nur der Host');

-- „Ich zähle“: sofort, ohne Antrag
select gtxt('A: Ich zähle', u('f1'), $$select public.lobby_claim(lob())$$, 'host');
select gtxt('Lobby: A zählt', 'super', $$select host()$$, 'Ali');
select gtxt('Laufendes Spiel: A zählt', 'super', $$select nick(host_id) from matches where id = m1()$$, 'Ali');
select gtst('A zählt jetzt beide Teams', u('f1'), $$select public.record_goal(m1(), 2::smallint)$$, 'ok');
select gmsg('B übernimmt nicht sofort zurück (2 Minuten Ruhe)', u('f2'), $$select public.lobby_claim(lob())$$, 'wieder möglich');
update lobbies set count_at = now() - interval '3 minutes' where id = lob();
select gmsg('F (draußen) übernimmt nicht', u('f6'), $$select public.lobby_claim(lob())$$, 'Lobby nicht gefunden');
select gtxt('Antwort auf alten Antrag: nichts mehr', u('f0'), $$select public.lobby_claim_answer(lob(), true)$$, 'none');
select gtst('H gibt das Zählen an B', u('f0'), $$select public.lobby_set_host(lob(), pid('f2'))$$, 'ok');
select gtxt('… B zählt', 'super', $$select host()$$, 'Bob');

-- Spielende: B zählt und bestätigt sein Team, A bestätigt; danach korrigiert A
select finish(m1(), 2);
select gtxt('Wartet auf Team 1', 'super', $$select public.settle_match(m1())$$, 'finished');
select gtst('A bestätigt', u('f1'), $$select public.confirm_match(m1(), 'ok')$$, 'ok');
select gtxt('… bestätigt', 'super', $$select state from matches where id = m1()$$, 'confirmed');
select gtst('H (nicht im Spiel) korrigiert nicht', u('f0'), $$select public.reopen_match(m1())$$, 'err');
select gmsg('Bestätigt: A korrigiert nicht direkt', u('f1'), $$select public.reopen_match(m1())$$, 'beantrage');
select gtxt('A beantragt die Korrektur', u('f1'), $$select public.request_end(m1(), 'reopen')$$, 'requested');
select gtst('A kann nicht selbst zustimmen', u('f1'), $$select public.answer_end(m1(), true)$$, 'err');
select gtxt('B stimmt zu', u('f2'), $$select public.answer_end(m1(), true)$$, 'done');
select gtxt('… A zählt dieses Spiel, neue Fassung', 'super', $$select nick(host_id) || ' rev ' || rev from matches where id = m1()$$, 'Ali rev 2');
select gtxt('… is_host folgt', 'super', $$select string_agg(nick(player_id), '' order by nick(player_id)) from match_players where match_id = m1() and is_host$$, 'Ali');
select gtst('A beendet wieder', 'super', $$update matches set state = 'finished', finished_at = now() where id = m1()$$, 'ok');
select gtxt('Jetzt muss B die neue Fassung bestätigen', 'super', $$select public.settle_match(m1())$$, 'finished');
select gtst('B bestätigt', u('f2'), $$select public.confirm_match(m1(), 'ok')$$, 'ok');
select gtxt('… bestätigt', 'super', $$select state from matches where id = m1()$$, 'confirmed');

-- Löschen: auch wer zählt, nur mit Zustimmung
select gtxt('A (zählt) will löschen: Antrag', u('f1'), $$select public.host_end(m1(), 'delete')$$, 'requested');
select gtxt('B stimmt zu', u('f2'), $$select public.answer_end(m1(), true)$$, 'done');
select gnum('… weg', 'super', $$select count(*) from matches where id = m1()$$, 0);

-- 2 Stunden: danach ist alles endgültig; unbestätigt korrigiert jeder Mitspieler direkt
insert into tv values ('m2', 'cccc0000-0000-4000-8000-000000000002');
create function m2() returns uuid language sql as $$ select v::uuid from tv where k = 'm2' $$;
insert into matches (id, host_id, mode, detail, goals_per_set, sets_to_win, state, started_at, category, join_code)
  values (m2(), pid('f0'), 'single', 'simple', 5, 1, 'running', now(), 'ranked', null);
insert into match_players (match_id, player_id, team, is_host) values (m2(), pid('f0'), 1, true), (m2(), pid('f2'), 2, false);
select finish(m2(), 1);
select gtxt('Unbestätigt: B korrigiert direkt', u('f2'), $$select (public.reopen_match(m2())).state$$, 'running');
select gtxt('… B zählt jetzt', 'super', $$select nick(host_id) from matches where id = m2()$$, 'Bob');
select finish(m2(), 1);
update matches set finished_at = now() - interval '121 minutes' where id = m2();
select gmsg('Nach 2 h: Korrigieren geht nicht mehr', u('f2'), $$select public.reopen_match(m2())$$, '2 Stunden');
select gmsg('Nach 2 h: Löschen beantragen geht nicht mehr', u('f0'), $$select public.request_end(m2(), 'delete')$$, 'endgültig');
update matches set state = 'confirmed' where id = m2();
select gmsg('Nach 2 h: Korrektur beantragen geht nicht mehr', u('f0'), $$select public.request_end(m2(), 'reopen')$$, 'endgültig');
update matches set finished_at = now() - interval '110 minutes', end_req = 'delete', end_req_by = pid('f0'), end_req_at = now() where id = m2();
update matches set finished_at = now() - interval '125 minutes' where id = m2();
select gmsg('Alter Antrag: Zustimmen nach 2 h löscht nicht', u('f2'), $$select public.answer_end(m2(), true)$$, 'endgültig');
select gnum('… Spiel bleibt', 'super', $$select count(*) from matches where id = m2()$$, 1);

-- Herausnehmen ohne Sperre, Gast hinzufügen, Lobby schließen
select gtst('B nimmt A heraus', u('f2'), $$select public.lobby_remove(lob(), pid('f1'), true)$$, 'ok');
select gnum('… nicht gesperrt', 'super', $$select count(*) from lobby_members where lobby_id = lob() and banned$$, 0);
select gtst('A kommt wieder', u('f1'), $$select public.join_lobby((select v from tv where k = 'code'))$$, 'ok');
select gmsg('A schließt nicht für alle', u('f1'), $$select public.lobby_close(lob())$$, 'Ich bin weg');
select gtst('H geht', u('f0'), $$select public.lobby_remove(lob())$$, 'ok');
select gtst('B geht', u('f2'), $$select public.lobby_remove(lob())$$, 'ok');
select gtst('A ist allein und schließt', u('f1'), $$select public.lobby_close(lob())$$, 'ok');
select gtxt('… geschlossen', 'super', $$select state from lobbies where id = lob()$$, 'closed');

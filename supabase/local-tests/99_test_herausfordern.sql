-- Prüfung Herausfordern (v3.59): Schlange, Platz ergänzen, Gast, automatisch nächstes Spiel, Nicht da (Tausch/Ende),
-- Platz machen, Los durch Mitspieler, Verlassen, Rechte.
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

select gtst('Lobby anlegen', '00000000-0000-4000-8000-0000000000f0',
  $$insert into tv select 'lobby', (public.create_lobby('double','simple',5::smallint,1::smallint,null,'ranked','{}'::jsonb)).lobby_id::text$$, 'ok');
insert into tv select 'code', code from lobbies where id = lob();
select gtst('A tritt bei', '00000000-0000-4000-8000-0000000000f1', $$select public.join_lobby((select v from tv where k = 'code'))$$, 'ok');
select gtst('B tritt bei', '00000000-0000-4000-8000-0000000000f2', $$select public.join_lobby((select v from tv where k = 'code'))$$, 'ok');
select gtst('C tritt bei', '00000000-0000-4000-8000-0000000000f3', $$select public.join_lobby((select v from tv where k = 'code'))$$, 'ok');
select gtst('Vorschlag', '00000000-0000-4000-8000-0000000000f0', $$select public.lobby_suggest(cur())$$, 'ok');
select gtxt('Spiel 1: BH gegen AC', 'super', $$select lineup(cur())$$, 'BobHal|AliCyd');
select gtst('Spiel 1 startet (Host)', '00000000-0000-4000-8000-0000000000f0', $$select public.start_match(cur())$$, 'ok');

-- Während Spiel 1 kommen D, E, F
select gtst('D tritt bei', '00000000-0000-4000-8000-0000000000f4', $$select public.join_lobby((select v from tv where k = 'code'))$$, 'ok');
select gtst('E tritt bei', '00000000-0000-4000-8000-0000000000f5', $$select public.join_lobby((select v from tv where k = 'code'))$$, 'ok');
select gtst('F tritt bei', '00000000-0000-4000-8000-0000000000f6', $$select public.join_lobby((select v from tv where k = 'code'))$$, 'ok');
select gtst('D fordert heraus', '00000000-0000-4000-8000-0000000000f4', $$select public.queue_join(lob())$$, 'ok');
select gmsg('D nicht doppelt', '00000000-0000-4000-8000-0000000000f4', $$select public.queue_join(lob())$$, 'schon in der Schlange');
select gmsg('A spielt gerade', '00000000-0000-4000-8000-0000000000f1', $$select public.queue_join(lob())$$, 'spielst gerade');
select gtst('E ergänzt D', '00000000-0000-4000-8000-0000000000f5', $$select public.queue_join(lob(), qn(1))$$, 'ok');
select gmsg('Team voll', '00000000-0000-4000-8000-0000000000f6', $$select public.queue_join(lob(), qn(1))$$, 'Kein Platz');
select gtst('F fordert allein heraus', '00000000-0000-4000-8000-0000000000f6', $$select public.queue_join(lob())$$, 'ok');
select gtst('Nicht-Host setzt keinen Gast', '00000000-0000-4000-8000-0000000000f4', $$select public.queue_join(lob(), qn(2), 'a0000000-0000-4000-8000-0000000000aa')$$, 'err');
select gtst('Host setzt nur eigene Gäste', '00000000-0000-4000-8000-0000000000f0', $$select public.queue_join(lob(), qn(2), 'a0000000-0000-4000-8000-0000000000ab')$$, 'err');
select gtst('Host setzt Gast Gus zu F', '00000000-0000-4000-8000-0000000000f0', $$select public.queue_join(lob(), qn(2), 'a0000000-0000-4000-8000-0000000000aa')$$, 'ok');
select gtxt('Schlange: DE, FG', 'super', $$select qtxt()$$, 'Don+Eve,Fay+Gus');
select gtxt('lobby_view zeigt die Schlange', '00000000-0000-4000-8000-0000000000f1', $$select jsonb_array_length(public.lobby_view(lob())->'queue')::text$$, '2');
select gtst('Tabelle nicht direkt lesbar', '00000000-0000-4000-8000-0000000000f1', $$select count(*) from lobby_queue$$, 'err');

-- Spiel 1 endet, BH gewinnt → nächstes Spiel steht sofort: BH bleiben, DE fordern
select finish(run(), 1);
select gtxt('Nächstes Spiel automatisch: BH gegen DE', 'super', $$select lineup(cur())$$, 'BobHal|DonEve');
select gtxt('Gesetzt: Team DE', 'super', $$select (q_entry = qn(1))::text from lobbies where id = lob()$$, 'true');
select gtxt('Countdown läuft', '00000000-0000-4000-8000-0000000000f1', $$select ((public.lobby_view(lob())->>'q_left')::int between 170 and 180)::text$$, 'true');
select gmsg('Überspringen erst nach 3 Minuten', '00000000-0000-4000-8000-0000000000f1', $$select public.queue_skip(lob())$$, 'warten');
select gtst('A (Verlierer) fordert neu heraus', '00000000-0000-4000-8000-0000000000f1', $$select public.queue_join(lob())$$, 'ok');
select gtst('C ergänzt A', '00000000-0000-4000-8000-0000000000f3', $$select public.queue_join(lob(), qn(3))$$, 'ok');
select gmsg('Sieger B fordert nicht', '00000000-0000-4000-8000-0000000000f2', $$select public.queue_join(lob())$$, 'nächsten Spiel');
select gtst('Bank (A) startet nicht', '00000000-0000-4000-8000-0000000000f1', $$select public.start_match(cur())$$, 'err');

-- DE sind draußen: nach 3 Minuten überspringt A → FG rücken vor, DE tauschen auf Platz 2
select aged();
select gtst('A überspringt', '00000000-0000-4000-8000-0000000000f1', $$select public.queue_skip(lob())$$, 'ok');
select gtxt('Jetzt BH gegen FG', 'super', $$select lineup(cur())$$, 'BobHal|FayGus');
select gtxt('Schlange: FG, DE, AC', 'super', $$select qtxt()$$, 'Fay+Gus,Don+Eve,Ali+Cyd');
select gtxt('Frist neu', 'super', $$select (q_since > now() - interval '5 seconds')::text from lobbies where id = lob()$$, 'true');
select gmsg('Herausforderer machen nicht Platz', '00000000-0000-4000-8000-0000000000f6', $$select public.queue_yield(lob())$$, 'am Tisch bleibt');
select gtst('F (Herausforderer) drückt Los', '00000000-0000-4000-8000-0000000000f6', $$select public.start_match(cur())$$, 'ok');
select gtxt('FG aus der Schlange', 'super', $$select qtxt()$$, 'Don+Eve,Ali+Cyd');

-- FG gewinnen; DE wieder gesetzt. Sieger F macht Platz → DE gegen AC
select finish(run(), 2);
select gtxt('FG bleiben (Team 2), DE fordern', 'super', $$select lineup(cur())$$, 'DonEve|FayGus');
select gtst('F macht Platz', '00000000-0000-4000-8000-0000000000f6', $$select public.queue_yield(lob())$$, 'ok');
select gtxt('DE gegen AC', 'super', $$select lineup(cur())$$, 'DonEve|AliCyd');
select gtxt('lobby_view: Platz gemacht', '00000000-0000-4000-8000-0000000000f1', $$select public.lobby_view(lob())->>'q_yield'$$, 'true');
-- DE schon einmal übersprungen: nochmal nicht da → ans Ende; mit nur AC übrig spielen wieder die Sieger
select aged();
select gtst('E überspringt (Bank)', '00000000-0000-4000-8000-0000000000f2', $$select public.queue_skip(lob())$$, 'ok');
select gtxt('Sieger wieder dran: AC gegen FG', 'super', $$select lineup(cur())$$, 'AliCyd|FayGus');
select gtxt('DE am Ende', 'super', $$select qtxt()$$, 'Ali+Cyd,Don+Eve');
select gtxt('… Zähler zurückgesetzt', 'super', $$select skips::text from lobby_queue where lobby_id = lob() and p1 = 'a0000000-0000-4000-8000-0000000000f4'$$, '0');

-- C geht: AC unvollständig → wird übersprungen; DE stehen für dieses Spiel aus → normaler Ablauf
select gtst('C verlässt die Lobby', '00000000-0000-4000-8000-0000000000f3', $$select public.lobby_remove(lob())$$, 'ok');
select gtxt('A allein in der Schlange', 'super', $$select qtxt()$$, 'Ali+_,Don+Eve');
select gtxt('Keine Herausforderung gesetzt', 'super', $$select coalesce(q_entry::text,'null') from lobbies where id = lob()$$, 'null');
select gnum('Übersprungene (D, E) nicht eingeplant', 'super',
  $$select count(*) from match_players where match_id = cur() and player_id in ('a0000000-0000-4000-8000-0000000000f4','a0000000-0000-4000-8000-0000000000f5')$$, 0);
select gtst('Ohne Herausforderung startet nur der Host', '00000000-0000-4000-8000-0000000000f6', $$select public.start_match(cur())$$, 'err');
select gtst('Nicht-Host nimmt niemanden raus', '00000000-0000-4000-8000-0000000000f2', $$select public.queue_leave(lob(), 'a0000000-0000-4000-8000-0000000000f4')$$, 'err');
select gtst('Host nimmt A raus', '00000000-0000-4000-8000-0000000000f0', $$select public.queue_leave(lob(), 'a0000000-0000-4000-8000-0000000000f1')$$, 'ok');
select gtst('E geht selbst', '00000000-0000-4000-8000-0000000000f5', $$select public.queue_leave(lob())$$, 'ok');
select gtxt('Bleibt: D allein', 'super', $$select qtxt()$$, 'Don+_');
select gtst('D geht auch', '00000000-0000-4000-8000-0000000000f4', $$select public.queue_leave(lob())$$, 'ok');

-- Host stellt von Hand auf; ein einzelner Herausforderer wirft das nicht um
update matches set state = 'cancelled' where id = cur();
select gtst('Lobby-Spiel für Handprobe', 'super', $$insert into matches (host_id,mode,detail,goals_per_set,sets_to_win,state,lobby_id,category,join_code) values ('a0000000-0000-4000-8000-0000000000f0','double','simple',5,1,'lobby',lob(),'ranked',null)$$, 'ok');
delete from match_players where match_id = cur();
insert into match_players (match_id,player_id,team) values (cur(),'a0000000-0000-4000-8000-0000000000f0',1),(cur(),'a0000000-0000-4000-8000-0000000000f2',1),(cur(),'a0000000-0000-4000-8000-0000000000f6',2),(cur(),'a0000000-0000-4000-8000-0000000000f1',2);
select gtst('D fordert allein', '00000000-0000-4000-8000-0000000000f4', $$select public.queue_join(lob())$$, 'ok');
select gtxt('Handaufstellung bleibt', 'super', $$select lineup(cur())$$, 'BobHal|AliFay');
select gtst('D geht wieder', '00000000-0000-4000-8000-0000000000f4', $$select public.queue_leave(lob())$$, 'ok');

-- Ohne Schlange: Spielende legt kein Spiel an; erst eine Herausforderung tut das
update matches set state = 'cancelled' where id = cur();
insert into tv values ('m', (select id::text from matches where lobby_id = lob() order by created_at desc limit 1));
select gtst('Host legt ein Spiel an', 'super', $$insert into matches (host_id,mode,detail,goals_per_set,sets_to_win,state,lobby_id,category,join_code) values ('a0000000-0000-4000-8000-0000000000f0','double','simple',5,1,'lobby',lob(),'ranked',null)$$, 'ok');
select gtst('Vorschlag', '00000000-0000-4000-8000-0000000000f0', $$select public.lobby_suggest(cur())$$, 'ok');
select finish(cur(), 1);
select gnum('Ohne Schlange kein neues Spiel', 'super', $$select count(*) from matches where lobby_id = lob() and state = 'lobby'$$, 0);
select gtst('D fordert heraus', '00000000-0000-4000-8000-0000000000f4', $$select public.queue_join(lob())$$, 'ok');
select gnum('… allein: noch kein Spiel', 'super', $$select count(*) from matches where lobby_id = lob() and state = 'lobby'$$, 0);
select gtst('E ergänzt', '00000000-0000-4000-8000-0000000000f5', $$select public.queue_join(lob(), qn(1))$$, 'ok');
select gnum('… vollständig: Spiel steht bereit', 'super', $$select count(*) from matches where lobby_id = lob() and state = 'lobby'$$, 1);
select gtxt('… mit DE als Herausforderer', 'super', $$select (position('DonEve' in lineup(cur())) > 0)::text$$, 'true');

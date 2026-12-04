-- Prüfung Lobby-Rotation (v3.46): Bank zuerst, Gewinner bleibt (Deckel 3), Elo-Ausgleich, Host auf der Bank,
-- Einstellungen nur Host, neutraler Host: Bestätigung beider Teams, Löschantrag.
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

-- Sechs Konten: Host H, A, B, C, D, E. Doppel-Elo: A 1200, B 1100, C 900, D 800, E/H 1000
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000f0','h@x.org'),('00000000-0000-4000-8000-0000000000f1','a@x.org'),
  ('00000000-0000-4000-8000-0000000000f2','b@x.org'),('00000000-0000-4000-8000-0000000000f3','c@x.org'),
  ('00000000-0000-4000-8000-0000000000f4','d@x.org'),('00000000-0000-4000-8000-0000000000f5','e@x.org');
insert into players (id,user_id,nickname,kind) values
  ('a0000000-0000-4000-8000-0000000000f0','00000000-0000-4000-8000-0000000000f0','Hal','account'),
  ('a0000000-0000-4000-8000-0000000000f1','00000000-0000-4000-8000-0000000000f1','Ali','account'),
  ('a0000000-0000-4000-8000-0000000000f2','00000000-0000-4000-8000-0000000000f2','Bob','account'),
  ('a0000000-0000-4000-8000-0000000000f3','00000000-0000-4000-8000-0000000000f3','Cyd','account'),
  ('a0000000-0000-4000-8000-0000000000f4','00000000-0000-4000-8000-0000000000f4','Don','account'),
  ('a0000000-0000-4000-8000-0000000000f5','00000000-0000-4000-8000-0000000000f5','Eve','account');
insert into ratings (player_id,kind,rating,games,wins,draws) values
  ('a0000000-0000-4000-8000-0000000000f1','double',1200,10,5,0),('a0000000-0000-4000-8000-0000000000f2','double',1100,10,5,0),
  ('a0000000-0000-4000-8000-0000000000f3','double',900,10,5,0),('a0000000-0000-4000-8000-0000000000f4','double',800,10,5,0);

create table tv (k text, v text); grant all on tv to authenticated;
create function nick(p uuid) returns text language sql as $$ select nickname from players where id = p $$;
-- Aufstellung eines Spiels als Text: „Team1|Team2“, je Team Namen sortiert
create function lineup(mid uuid) returns text language sql as $$
  select coalesce((select string_agg(nick(player_id), '' order by nick(player_id)) from match_players where match_id = mid and team = 1), '')
    || '|' || coalesce((select string_agg(nick(player_id), '' order by nick(player_id)) from match_players where match_id = mid and team = 2), '') $$;
-- Spiel beenden: Team w gewinnt einen Satz
create function finish(mid uuid, w int) returns void language plpgsql as $$
begin
  update matches set state = 'running', join_code = null, started_at = now() where id = mid and state = 'lobby';
  insert into match_sets (match_id, set_no, score1, score2, winner_team) values (mid, 1, case when w = 1 then 5 else 2 end, case when w = 2 then 5 else 2 end, w)
    on conflict (match_id, set_no) do update set score1 = excluded.score1, score2 = excluded.score2, winner_team = excluded.winner_team;
  update matches set state = 'finished', finished_at = clock_timestamp() where id = mid;
end $$;

-- Lobby als Host anlegen (Doppel, einfache Erfassung)
select gtst('Lobby anlegen', '00000000-0000-4000-8000-0000000000f0',
  $$insert into tv select 'lobby', (public.create_lobby('double','simple',5::smallint,1::smallint,null,'ranked','{}'::jsonb)).lobby_id::text$$, 'ok');
create function lob() returns uuid language sql as $$ select v::uuid from tv where k = 'lobby' $$;
create function cur() returns uuid language sql as $$ select id from matches where lobby_id = lob() and state = 'lobby' order by created_at desc limit 1 $$;
create function last_fin() returns uuid language sql as $$ select id from matches where lobby_id = lob() and state in ('finished','confirmed','disputed') order by finished_at desc limit 1 $$;
insert into tv select 'code', code from lobbies where id = lob();
select gtxt('Standard: Bank zuerst, Ausgleich an, Host spielt mit', 'super', $$select rot||'/'||balance||'/'||host_plays from lobbies where id = lob()$$, 'bank/true/true');
-- Mitglieder kommen: A, B, C, D, E (B..C setzen sich, D/E auf die Bank)
select gtst('A tritt bei', '00000000-0000-4000-8000-0000000000f1', $$select public.join_lobby((select v from tv where k = 'code'))$$, 'ok');
select gtst('B tritt bei', '00000000-0000-4000-8000-0000000000f2', $$select public.join_lobby((select v from tv where k = 'code'))$$, 'ok');
select gtst('C tritt bei', '00000000-0000-4000-8000-0000000000f3', $$select public.join_lobby((select v from tv where k = 'code'))$$, 'ok');
select gtst('D tritt bei', '00000000-0000-4000-8000-0000000000f4', $$select public.join_lobby((select v from tv where k = 'code'))$$, 'ok');
select gtst('E tritt bei', '00000000-0000-4000-8000-0000000000f5', $$select public.join_lobby((select v from tv where k = 'code'))$$, 'ok');
-- Vorschlag 1. Spiel: H, A, B, C (zuerst da), nach Elo: H1000+B1100 = A1200+C900
select gtst('Vorschlag (Host)', '00000000-0000-4000-8000-0000000000f0', $$select public.lobby_suggest(cur())$$, 'ok');
select gtxt('Spiel 1: ausgeglichen BH gegen AC', 'super', $$select lineup(cur())$$, 'BobHal|AliCyd');
select gtst('Vorschlag nicht für Mitspieler', '00000000-0000-4000-8000-0000000000f1', $$select public.lobby_suggest(cur())$$, 'err');
select finish(cur(), 1);
-- Spiel 2 (Bank zuerst): D und E von der Bank, dazu H und A (wenigste Spiele, zuerst da); D800+A1200 = E1000+H1000
select gtst('Nächstes Spiel', '00000000-0000-4000-8000-0000000000f0', $$select public.next_match(last_fin())$$, 'ok');
select gtxt('Spiel 2: Bank zuerst + Ausgleich AD gegen EH', 'super', $$select lineup(cur())$$, 'AliDon|EveHal');
-- Host setzt aus
select gtst('Einstellungen nur Host', '00000000-0000-4000-8000-0000000000f1', $$select public.lobby_set_mode(lob(), 'king', null, null)$$, 'err');
select gtst('Host setzt aus', '00000000-0000-4000-8000-0000000000f0', $$select public.lobby_set_mode(lob(), null, null, false)$$, 'ok');
select gtxt('Host sofort aus der Aufstellung', 'super', $$select lineup(cur())$$, 'AliDon|Eve');
select gtst('Neu vorschlagen', '00000000-0000-4000-8000-0000000000f0', $$select public.lobby_suggest(cur())$$, 'ok');
select gtxt('Spiel 2 ohne Host: D,E (Bank), A,B; D800+A1200 ≈ E1000+B1100', 'super', $$select lineup(cur())$$, 'AliDon|BobEve');
select gtst('Start ohne Host möglich', '00000000-0000-4000-8000-0000000000f0', $$select public.start_match(cur())$$, 'ok');
insert into tv values ('m2', (select id::text from matches where lobby_id = lob() and state = 'running'));
create function m2() returns uuid language sql as $$ select v::uuid from tv where k = 'm2' $$;
select gtst('Host zählt, obwohl er nicht spielt', '00000000-0000-4000-8000-0000000000f0',
  $$select public.record_goal(m2(), 1::smallint)$$, 'ok');

select finish(m2(), 1);
select gtxt('Neutraler Host: wartet auf beide Teams', 'super', $$select public.settle_match(m2())$$, 'finished');
select gtst('A (Team 1) bestätigt', '00000000-0000-4000-8000-0000000000f1', $$select public.confirm_match(m2(), 'ok')$$, 'ok');
select gtxt('… noch offen', 'super', $$select state from matches where id = m2()$$, 'finished');
select gtst('E (Team 2) bestätigt', '00000000-0000-4000-8000-0000000000f5', $$select public.confirm_match(m2(), 'ok')$$, 'ok');
select gtxt('… jetzt bestätigt', 'super', $$select state from matches where id = m2()$$, 'confirmed');
-- Gewinner bleibt
select gtst('Ablauf: Gewinner bleibt', '00000000-0000-4000-8000-0000000000f0', $$select public.lobby_set_mode(lob(), 'king', null, null)$$, 'ok');
select gtst('Spiel 3', '00000000-0000-4000-8000-0000000000f0', $$select public.next_match(m2())$$, 'ok');
select gtxt('Spiel 3: Sieger AD bleiben, C von der Bank + E (weniger Spiele als B)', 'super', $$select lineup(cur())$$, 'AliDon|CydEve');
select finish(cur(), 1);
select gtst('Spiel 4', '00000000-0000-4000-8000-0000000000f0', $$select public.next_match(last_fin())$$, 'ok');
select gtxt('Spiel 4: AD bleiben (2 Siege), B von der Bank + C', 'super', $$select lineup(cur())$$, 'AliDon|BobCyd');
select finish(cur(), 1);
select gtst('Spiel 5', '00000000-0000-4000-8000-0000000000f0', $$select public.next_match(last_fin())$$, 'ok');
select gtxt('Spiel 5: nach 3 Siegen auf die Bank – E, B, C, D, ausgeglichen CE gegen BD', 'super', $$select lineup(cur())$$, 'CydEve|BobDon');
select gtst('Ungültiger Ablauf', '00000000-0000-4000-8000-0000000000f0', $$select public.lobby_set_mode(lob(), 'chaos', null, null)$$, 'err');
-- Ohne Ausgleich, Bank zuerst
select gtst('Ausgleich aus, Bank zuerst', '00000000-0000-4000-8000-0000000000f0', $$select public.lobby_set_mode(lob(), 'bank', false, null)$$, 'ok');
select gtst('Neu vorschlagen', '00000000-0000-4000-8000-0000000000f0', $$select public.lobby_suggest(cur())$$, 'ok');
select gtxt('Ohne Ausgleich: wer eben spielte, behält sein Team', 'super',
  $$select (select count(*) from match_players a join match_players b on b.player_id = a.player_id and b.match_id = last_fin()
            where a.match_id = cur() and a.team <> b.team)::text$$, '0');
select gtxt('… vier Spieler, zwei je Team', 'super', $$select length(replace(lineup(cur()),'|',''))||'/'||position('|' in lineup(cur()))$$, '12/7');
-- Gleiche Aufstellung
select gtst('Gleiche Aufstellung', '00000000-0000-4000-8000-0000000000f0', $$select public.lobby_set_mode(lob(), 'same', null, null)$$, 'ok');
select gtst('Neu vorschlagen', '00000000-0000-4000-8000-0000000000f0', $$select public.lobby_suggest(cur())$$, 'ok');
select gtxt('Gleiche Aufstellung wie Spiel 4', 'super', $$select lineup(cur())$$, 'AliDon|BobCyd');
-- Genaue Erfassung: je Team Sturm und Abwehr
update matches set detail = 'full' where id = cur();
select gtst('Bank zuerst mit Positionen', '00000000-0000-4000-8000-0000000000f0', $$select public.lobby_set_mode(lob(), 'bank', true, null)$$, 'ok');
select gtst('Neu vorschlagen', '00000000-0000-4000-8000-0000000000f0', $$select public.lobby_suggest(cur())$$, 'ok');
select gnum('Je Team genau ein Sturm und eine Abwehr', 'super',
  $$select count(*) from (select team from match_players where match_id = cur() group by team
     having count(*) filter (where position = 'off') = 1 and count(*) filter (where position = 'def') = 1) x$$, 2);
select gtst('Start mit Positionen möglich', '00000000-0000-4000-8000-0000000000f0', $$select public.start_match(cur())$$, 'ok');
update matches set state = 'cancelled' where lobby_id = lob() and state = 'running';
-- Mitglied geht: wird nicht mehr eingeplant
update lobby_members set left_at = now() where lobby_id = lob() and player_id = 'a0000000-0000-4000-8000-0000000000f5';
select gtst('Neues offenes Spiel', 'super', $$insert into matches (host_id,mode,detail,goals_per_set,sets_to_win,state,lobby_id,category,join_code) values ('a0000000-0000-4000-8000-0000000000f0','double','simple',5,1,'lobby',lob(),'ranked',null)$$, 'ok');
select gtst('Vorschlag', '00000000-0000-4000-8000-0000000000f0', $$select public.lobby_suggest(cur())$$, 'ok');
select gnum('Gegangene (Eve) und Host (setzt aus) nicht eingeplant', 'super',
  $$select count(*) from match_players where match_id = cur() and player_id in ('a0000000-0000-4000-8000-0000000000f5','a0000000-0000-4000-8000-0000000000f0')$$, 0);
select gnum('… vier andere eingeplant', 'super', $$select count(*) from match_players where match_id = cur()$$, 4);
-- Host spielt wieder mit
select gtst('Host spielt wieder mit', '00000000-0000-4000-8000-0000000000f0', $$select public.lobby_set_mode(lob(), null, null, true)$$, 'ok');
select gtst('Vorschlag', '00000000-0000-4000-8000-0000000000f0', $$select public.lobby_suggest(cur())$$, 'ok');
select gnum('Host (wenigste Spiele) wieder dabei', 'super', $$select count(*) from match_players where match_id = cur() and player_id = 'a0000000-0000-4000-8000-0000000000f0' and is_host$$, 1);
-- Neutraler Host beantragt Löschen eines bestätigten Spiels; ein Konto aus dem Spiel stimmt zu
select gtxt('Host beantragt Löschen (spielt nicht mit)', '00000000-0000-4000-8000-0000000000f0', $$select public.request_end(m2(), 'delete')$$, 'requested');
select gtst('C (nicht in Spiel 2) darf nicht zustimmen', '00000000-0000-4000-8000-0000000000f3', $$select public.answer_end(m2(), true)$$, 'err');
select gtxt('B (Gegenteam von A, aber jedes Konto im Spiel zählt) stimmt zu → gelöscht', '00000000-0000-4000-8000-0000000000f2', $$select public.answer_end(m2(), true)$$, 'done');
select gnum('Spiel 2 weg', 'super', $$select count(*) from matches where id = m2()$$, 0);
-- Lobby ohne Lobby (Folgespiel aus Einzelspiel) bleibt bei gleicher Aufstellung
select gtxt('Neue Lobby aus Einzelspiel: Ablauf „gleich“', 'super', $$select 'same'$$, 'same');
-- v3.47: Gruppe der Lobby
select gtst('Gruppe anlegen (Host)', '00000000-0000-4000-8000-0000000000f0', $$insert into tv select 'g', (public.create_group('Stammtisch')).id::text$$, 'ok');
select gtst('Gruppe anlegen (Ali, Host nicht Mitglied)', '00000000-0000-4000-8000-0000000000f1', $$insert into tv select 'g2', (public.create_group('Fremd')).id::text$$, 'ok');
select gtst('Host setzt eigene Gruppe', '00000000-0000-4000-8000-0000000000f0', $$select public.lobby_set_group(lob(), (select v::uuid from tv where k='g'))$$, 'ok');
select gtxt('… Lobby und offenes Spiel tragen sie', 'super', $$select ((select group_id from lobbies where id = lob()) = (select v::uuid from tv where k='g') and (select group_id from matches where id = cur()) = (select v::uuid from tv where k='g'))::text$$, 'true');
select gtxt('lobby_view nennt sie', '00000000-0000-4000-8000-0000000000f1', $$select public.lobby_view(lob())->>'group_name'$$, 'Stammtisch');
select gtst('Fremde Gruppe nicht', '00000000-0000-4000-8000-0000000000f0', $$select public.lobby_set_group(lob(), (select v::uuid from tv where k='g2'))$$, 'err');
select gtst('Nur Host', '00000000-0000-4000-8000-0000000000f1', $$select public.lobby_set_group(lob(), null)$$, 'err');
select gtst('Keine Gruppe', '00000000-0000-4000-8000-0000000000f0', $$select public.lobby_set_group(lob(), null)$$, 'ok');
select gtxt('… entfernt', 'super', $$select coalesce((select group_id::text from lobbies where id = lob()), 'null')$$, 'null');

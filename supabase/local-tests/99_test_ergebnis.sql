-- Prüfung Ergebnis eintragen (enter_result, record_result).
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
insert into players (id,nickname,kind,owner_id) values
  ('9a000000-0000-4000-8000-000000000001','GastEins','guest','a0000000-0000-4000-8000-0000000000aa'),
  ('9a000000-0000-4000-8000-000000000002','GastZwei','guest','a0000000-0000-4000-8000-0000000000aa'),
  ('9a000000-0000-4000-8000-000000000003','GastDrei','guest','a0000000-0000-4000-8000-0000000000aa');

\set me '''aaaa1111-0000-4000-8000-00000000000a'''
\set ba '''bbbb2222-0000-4000-8000-00000000000b'''

create table t7 (k text primary key, j jsonb);
grant all on t7 to authenticated;
-- Hilfsaufruf: Einzel gegen GastEins
create function r1(id uuid, sets jsonb, cat text default 'ranked', rules jsonb default null, ev text default null, at timestamptz default null) returns jsonb language sql as $$
  select public.record_result(id, 'single', 5::smallint, 1::smallint,
    '[{"player_id":"a0000000-0000-4000-8000-0000000000aa","team":1},{"player_id":"9a000000-0000-4000-8000-000000000001","team":2}]'::jsonb,
    cat, rules, sets, ev, at) $$;
grant execute on function r1(uuid, jsonb, text, jsonb, text, timestamptz) to authenticated;

select gtst('Einzel gegen Gast eintragen (5:3)', :me, $$insert into t7 select 'e1', r1('11110000-0000-4000-8000-000000000001','[[5,3]]','ranked',null,'  Betriebssport-Cup  ', now() - interval '30 days')$$, 'ok');
select gtxt('… Spiel ist zu Ende (Gast bestätigt automatisch)', :me, $$select state from public.matches where id='11110000-0000-4000-8000-000000000001'$$, 'confirmed');
select gtxt('… mit Gast erzwingt der Server „locker“', :me, $$select category from public.matches where id='11110000-0000-4000-8000-000000000001'$$, 'casual');
select gtxt('… als „nur Ergebnis“ markiert, Bezeichnung getrimmt', :me, $$select result_only::text||'|'||event from public.matches where id='11110000-0000-4000-8000-000000000001'$$, 'true|Betriebssport-Cup');
select gtxt('… Satzstand gespeichert', :me, $$select score1||':'||score2||':'||winner_team from public.match_sets where match_id='11110000-0000-4000-8000-000000000001'$$, '5:3:1');
select gnum('… Datum vor 30 Tagen übernommen', :me, $$select (finished_at < now() - interval '29 days' and finished_at > now() - interval '31 days' and started_at = finished_at and created_at = finished_at)::int from public.matches where id='11110000-0000-4000-8000-000000000001'$$, 1);
select gnum('… keine Tor-Zeilen', :me, $$select count(*) from public.goals where match_id='11110000-0000-4000-8000-000000000001'$$, 0);
select gnum('… keine Spielzeit', :me, $$select played_ms from public.matches where id='11110000-0000-4000-8000-000000000001'$$, 0);
select gnum('… kein Elo gegen Gäste', :me, $$select count(*) from public.rating_history where match_id='11110000-0000-4000-8000-000000000001'$$, 0);

select gtst('Zweite Eintragung mit gleicher Nummer ändert nichts', :me, $$insert into t7 select 'e1b', r1('11110000-0000-4000-8000-000000000001','[[1,5]]')$$, 'ok');
select gtxt('… Ergebnis bleibt 5:3', :me, $$select score1||':'||score2 from public.match_sets where match_id='11110000-0000-4000-8000-000000000001'$$, '5:3');

select gtst('Stand nicht regelkonform (4:3 bei „bis 5“)', :me, $$select r1(gen_random_uuid(),'[[4,3]]')$$, 'err');
select gmsg('… Meldung nennt die Regeln', :me, $$select r1(gen_random_uuid(),'[[4,3]]')$$, 'passt nicht zu den Regeln');
select gtst('Zu viele Sätze (2 bei „1 Satz“)', :me, $$select r1(gen_random_uuid(),'[[5,0],[5,0]]')$$, 'err');
select gtst('Ungültiger Stand (negativ)', :me, $$select r1(gen_random_uuid(),'[[-1,5]]')$$, 'err');
select gtst('Ohne Sätze', :me, $$select r1(gen_random_uuid(),'[]')$$, 'err');
select gnum('… nach Fehlern nichts angelegt (nur das erste Spiel)', 'super', $$select count(*) from public.matches$$, 1);

select gtst('Datum über ein Jahr zurück', :me, $$select r1(gen_random_uuid(),'[[5,1]]','casual',null,null, now() - interval '400 days')$$, 'err');
select gtst('Datum in der Zukunft', :me, $$select r1(gen_random_uuid(),'[[5,1]]','casual',null,null, now() + interval '2 days')$$, 'err');
select gtst('Datum vor 300 Tagen geht', :me, $$select r1(gen_random_uuid(),'[[5,1]]','casual',null,null, now() - interval '300 days')$$, 'ok');
select gtst('Bezeichnung über 40 Zeichen', :me, $$select r1(gen_random_uuid(),'[[5,1]]','casual',null, repeat('x',41))$$, 'err');

-- Regeln: 2 Tore Vorsprung, Obergrenze 8
select gtst('„+2, max 8“: 7:5 ist gültig', :me, $$select r1(gen_random_uuid(),'[[7,5]]','casual','{"win_by":2,"scope":"all","cap":8}')$$, 'ok');
select gtst('„+2, max 8“: 8:7 ist gültig (Obergrenze)', :me, $$select r1(gen_random_uuid(),'[[8,7]]','casual','{"win_by":2,"scope":"all","cap":8}')$$, 'ok');
select gtst('„+2, max 8“: 6:5 ist noch nicht entschieden', :me, $$select r1(gen_random_uuid(),'[[6,5]]','casual','{"win_by":2,"scope":"all","cap":8}')$$, 'err');
select gtst('„+2, max 8“: 5:4 ist noch nicht entschieden', :me, $$select r1(gen_random_uuid(),'[[5,4]]','casual','{"win_by":2,"scope":"all","cap":8}')$$, 'err');

-- Doppel, Best-of-3, drei Sätze
select gtst('Doppel mit 3 Sätzen eintragen', :me, $$insert into t7 select 'e3', public.record_result('22220000-0000-4000-8000-000000000002','double',5::smallint,2::smallint,
  '[{"player_id":"a0000000-0000-4000-8000-0000000000aa","team":1},{"player_id":"9a000000-0000-4000-8000-000000000001","team":1},{"player_id":"9a000000-0000-4000-8000-000000000002","team":2},{"player_id":"9a000000-0000-4000-8000-000000000003","team":2}]'::jsonb,
  'casual', null, '[[5,3],[4,5],[5,2]]'::jsonb, 'Turnier A')$$, 'ok');
select gtxt('… Sätze 5:3, 4:5, 5:2', :me, $$select string_agg(score1||':'||score2||'/'||winner_team, ' ' order by set_no) from public.match_sets where match_id='22220000-0000-4000-8000-000000000002'$$, '5:3/1 4:5/2 5:2/1');
select gtxt('… Spiel zu Ende', :me, $$select state from public.matches where id='22220000-0000-4000-8000-000000000002'$$, 'confirmed');
select gtst('Doppel: dritter Satz fehlt (1:1 nach Sätzen)', :me, $$select public.record_result(gen_random_uuid(),'double',5::smallint,2::smallint,
  '[{"player_id":"a0000000-0000-4000-8000-0000000000aa","team":1},{"player_id":"9a000000-0000-4000-8000-000000000001","team":1},{"player_id":"9a000000-0000-4000-8000-000000000002","team":2},{"player_id":"9a000000-0000-4000-8000-000000000003","team":2}]'::jsonb,
  'casual', null, '[[5,3],[4,5]]'::jsonb)$$, 'err');
select gtst('Zwei Sätze, obwohl nach 2:0 Schluss ist', :me, $$select public.record_result(gen_random_uuid(),'double',5::smallint,2::smallint,
  '[{"player_id":"a0000000-0000-4000-8000-0000000000aa","team":1},{"player_id":"9a000000-0000-4000-8000-000000000001","team":1},{"player_id":"9a000000-0000-4000-8000-000000000002","team":2},{"player_id":"9a000000-0000-4000-8000-000000000003","team":2}]'::jsonb,
  'casual', null, '[[5,3],[5,2],[5,1]]'::jsonb)$$, 'err');

-- Lobby-Weg: laufendes Spiel mit zwei Konten (Wertung) – Host trägt ein, Gegner bestätigt
insert into matches (id,host_id,mode,detail,goals_per_set,sets_to_win,state,join_code,category,started_at) values
  ('33330000-0000-4000-8000-000000000003','a0000000-0000-4000-8000-0000000000aa','single','full',5,1,'running',null,'ranked',now());
insert into match_players (match_id,player_id,team,is_host) values
  ('33330000-0000-4000-8000-000000000003','a0000000-0000-4000-8000-0000000000aa',1,true),
  ('33330000-0000-4000-8000-000000000003','b0000000-0000-4000-8000-0000000000bb',2,false);
insert into match_sets (match_id,set_no,started_at) values ('33330000-0000-4000-8000-000000000003',1,now());
select gtst('Nicht-Host darf nicht eintragen', :ba, $$select public.enter_result('33330000-0000-4000-8000-000000000003','[[5,2]]')$$, 'err');
select gtst('Host trägt Wertungsspiel mit Konto ein', :me, $$select public.enter_result('33330000-0000-4000-8000-000000000003','[[5,2]]','Ligaspiel')$$, 'ok');
select gtxt('… wartet auf Bestätigung des Gegners', :me, $$select state from public.matches where id='33330000-0000-4000-8000-000000000003'$$, 'finished');
select gtxt('… bleibt Wertung, ohne Positionen, ohne Tore', :me, $$select category||'|'||detail||'|'||result_only::text from public.matches where id='33330000-0000-4000-8000-000000000003'$$, 'ranked|simple|true');
select gnum('… noch kein Elo vor der Bestätigung', 'super', $$select count(*) from public.rating_history where match_id='33330000-0000-4000-8000-000000000003'$$, 0);
select gtst('Gegner bestätigt', :ba, $$select public.confirm_match('33330000-0000-4000-8000-000000000003','ok')$$, 'ok');
select gtxt('… bestätigt', :me, $$select state from public.matches where id='33330000-0000-4000-8000-000000000003'$$, 'confirmed');
select gnum('… jetzt Elo für beide', 'super', $$select count(*) from public.rating_history where match_id='33330000-0000-4000-8000-000000000003'$$, 2);
select gtst('Zweites Eintragen in dasselbe Spiel geht nicht mehr', :me, $$select public.enter_result('33330000-0000-4000-8000-000000000003','[[5,2]]')$$, 'err');

-- Spiel mit bereits gezählten Toren
insert into matches (id,host_id,mode,detail,goals_per_set,sets_to_win,state,join_code,category,started_at) values
  ('44440000-0000-4000-8000-000000000004','a0000000-0000-4000-8000-0000000000aa','single','simple',5,1,'running',null,'casual',now());
insert into match_players (match_id,player_id,team,is_host) values
  ('44440000-0000-4000-8000-000000000004','a0000000-0000-4000-8000-0000000000aa',1,true),
  ('44440000-0000-4000-8000-000000000004','9a000000-0000-4000-8000-000000000001',2,false);
insert into match_sets (match_id,set_no,started_at,score1,score2) values ('44440000-0000-4000-8000-000000000004',1,now(),1,0);
select gtst('Schon gezähltes Spiel: Eintragen verweigert', :me, $$select public.enter_result('44440000-0000-4000-8000-000000000004','[[5,0]]')$$, 'err');

-- Bilanz-Liste
select gtxt('Spielliste enthält Bezeichnung und Kennzeichen', :me, $$select e->>'event'||'|'||(e->>'result_only') from jsonb_array_elements(public.my_match_history()) e where e->>'id'='11110000-0000-4000-8000-000000000001'$$, 'Betriebssport-Cup|true');
select gtst('Fremdes Konto darf keine Nummer klauen', :ba, $$select public.record_result('11110000-0000-4000-8000-000000000001','single',5::smallint,1::smallint,'[]'::jsonb,'casual',null,'[[5,1]]')$$, 'err');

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
  ('bbbb2222-0000-4000-8000-00000000000b','b@example.org'),
  ('cccc3333-0000-4000-8000-00000000000c','c@example.org');
insert into players (id,user_id,nickname,kind) values
  ('a0000000-0000-4000-8000-0000000000aa','aaaa1111-0000-4000-8000-00000000000a','Oli','account'),
  ('b0000000-0000-4000-8000-0000000000bb','bbbb2222-0000-4000-8000-00000000000b','Basti','account'),
  ('c0000000-0000-4000-8000-0000000000cc','cccc3333-0000-4000-8000-00000000000c','Cara','account');
insert into groups (id, name) values ('99990000-0000-4000-8000-000000000001','Büro');
insert into group_members (group_id, player_id, role) values
  ('99990000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-0000000000aa','owner'),
  ('99990000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-0000000000bb','member');

\set a '''aaaa1111-0000-4000-8000-00000000000a'''
\set b '''bbbb2222-0000-4000-8000-00000000000b'''
\set c '''cccc3333-0000-4000-8000-00000000000c'''
create table t8 (k text primary key, j jsonb);
grant all on t8 to authenticated;
create function tcode() returns text language sql security definer as $$ select code from public.kicker_tables where name = 'Keller' $$;
grant execute on function tcode() to authenticated;
create function tid() returns uuid language sql security definer as $$ select id from public.kicker_tables where name = 'Keller' $$;
grant execute on function tid() to authenticated;
create function tlob() returns uuid language sql security definer as $$ select id from public.lobbies where table_id = tid() and state = 'open' $$;
grant execute on function tlob() to authenticated;

select gtst('Mitglied legt Tisch in der Gruppe an', :a, $$insert into t8 select 'k', public.table_create('Keller', '99990000-0000-4000-8000-000000000001', 'leonhart', null)$$, 'ok');
select gnum('… Code hat 8 Zeichen', 'super', $$select char_length(tcode())$$, 8);
select gmsg('Nicht-Mitglied kann keinen Tisch in der Gruppe anlegen', :c, $$select public.table_create('Xyz', '99990000-0000-4000-8000-000000000001')$$, 'nicht in dieser Gruppe');
select gtst('Tisch ohne Gruppe geht', :c, $$select public.table_create('Daheim')$$, 'ok');
select gnum('… erscheint nur in der eigenen Liste ohne Gruppe', :c, $$select jsonb_array_length(public.tables_list(null))$$, 1);
select gnum('… nicht bei anderen', :a, $$select jsonb_array_length(public.tables_list(null))$$, 0);
select gmsg('Kein Zugriff auf die Tabelle direkt', :b, $$select count(*) from public.kicker_tables$$, 'permission');
select gtxt('Gruppenmitglied sieht den Tisch frei', :b, $$select (public.tables_list('99990000-0000-4000-8000-000000000001'))->0->'status'->>'state'$$, 'free');
select gtxt('… Mitglied darf nicht verwalten', :b, $$select (public.tables_list('99990000-0000-4000-8000-000000000001'))->0->>'manage'$$, 'false');
select gtxt('… Ersteller darf verwalten', :a, $$select (public.tables_list('99990000-0000-4000-8000-000000000001'))->0->>'manage'$$, 'true');
select gmsg('Nicht-Mitglied sieht die Tischliste nicht', :c, $$select public.tables_list('99990000-0000-4000-8000-000000000001')$$, 'nicht in dieser Gruppe');

select gtxt('Scan Nicht-Mitglied: legt Lobby an', :c, $$select (public.table_enter(tcode(), 'single', 'simple', 5::smallint, 1::smallint, 'ranked', null))->>'created'$$, 'true');
select gnum('… Scanner ist Host', 'super', $$select count(*) from public.lobbies where id = tlob() and host_id = 'c0000000-0000-4000-8000-0000000000cc'$$, 1);
select gtxt('… Tischmodell übernommen', 'super', $$select tbl from public.matches where lobby_id = tlob() and state = 'lobby'$$, 'leonhart');
select gnum('… keine Gruppe (Scanner nicht Mitglied)', 'super', $$select count(*) from public.lobbies where id = tlob() and group_id is null$$, 1);
select gtxt('Zweiter Scan: tritt bei', :b, $$select (public.table_enter(tcode()))->>'created'$$, 'false');
select gnum('… v3.86: sitzt auf der Bank, nicht in einem Team', 'super', $$select count(*) from public.match_players where match_id = (select id from public.matches where lobby_id = tlob() and state = 'lobby') and player_id = (select id from public.players where user_id = 'bbbb2222-0000-4000-8000-00000000000b')$$, 0);
select gnum('… gleiche Lobby, Host unverändert', 'super', $$select count(*) from public.lobbies where table_id = tid() and state = 'open' and host_id = 'c0000000-0000-4000-8000-0000000000cc'$$, 1);
select gtxt('… Code klein geschrieben geht auch', :a, $$select (public.table_enter(lower(tcode())))->>'created'$$, 'false');
select gtxt('Gruppe sieht „Lobby offen“', :b, $$select (public.tables_list('99990000-0000-4000-8000-000000000001'))->0->'status'->>'state'$$, 'lobby');
select gnum('… mit drei Spielern', :b, $$select jsonb_array_length((public.tables_list('99990000-0000-4000-8000-000000000001'))->0->'status'->'players')$$, 3);
select gtxt('lobby_view nennt den Tisch', :b, $$select public.lobby_view(tlob())->>'table_name'$$, 'Keller');
select gtst('Zweite offene Lobby am selben Tisch unmöglich', 'super', $$insert into public.lobbies (host_id, table_id) values ('a0000000-0000-4000-8000-0000000000aa', tid())$$, 'err');

-- laufendes Spiel
update public.matches set state = 'running', started_at = now(), join_code = null where lobby_id = (select id from public.lobbies where table_id = (select id from public.kicker_tables where name='Keller') and state='open') and state = 'lobby';
select gtxt('Gruppe sieht „Spiel läuft“', :b, $$select (public.tables_list('99990000-0000-4000-8000-000000000001'))->0->'status'->>'state'$$, 'playing');
select gtxt('… mit Teams', :b, $$select ((public.tables_list('99990000-0000-4000-8000-000000000001'))->0->'status'->'team1')::text$$, '["Cara"]');
-- Spieltag vorbei (Lobby von gestern): Lobby tot, nächster Scan legt neu an (v3.67)
update public.lobbies set last_at = now() - interval '30 hours', created_at = now() - interval '30 hours' where table_id = (select id from public.kicker_tables where name='Keller') and state='open';
update public.matches set state = 'cancelled', finished_at = null, started_at = now() - interval '30 hours', created_at = now() - interval '30 hours' where lobby_id = (select id from public.lobbies where table_id = (select id from public.kicker_tables where name='Keller') and state='open');
select gtxt('Neuer Spieltag: Tisch frei', :b, $$select (public.tables_list('99990000-0000-4000-8000-000000000001'))->0->'status'->>'state'$$, 'free');
select gtxt('… Scan legt neue Lobby an', :b, $$select (public.table_enter(tcode(), 'single', 'simple', 5::smallint, 1::smallint, 'ranked', null))->>'created'$$, 'true');
select gnum('… alte Lobby geschlossen, genau eine offen', 'super', $$select count(*) from public.lobbies where table_id = tid() and state = 'open'$$, 1);
select gnum('… neuer Host ist der Scanner', 'super', $$select count(*) from public.lobbies where id = tlob() and host_id = 'b0000000-0000-4000-8000-0000000000bb'$$, 1);
select gnum('… Gruppe gesetzt (Scanner ist Mitglied)', 'super', $$select count(*) from public.lobbies where id = tlob() and group_id = '99990000-0000-4000-8000-000000000001'$$, 1);
-- Ohne Spiel und ohne Aktivität bleibt die Lobby offen (v3.67): kein Verfall mehr nach 30 min
insert into t8 select 'lc', to_jsonb(code) from public.lobbies where table_id = (select id from public.kicker_tables where name='Keller') and state='open';
update public.lobbies set last_at = now() - interval '31 minutes' where table_id = (select id from public.kicker_tables where name='Keller') and state='open';
select gtxt('Ohne Spiel nach 31 min: Lobby lebt noch', 'super', $$select public.lobby_live(tlob())::text$$, 'true');
-- normale Lobby bleibt bei 12 h
insert into public.lobbies (id, host_id, last_at) values ('77770000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-0000000000aa', now() - interval '2 hours');
select gtxt('Normale Lobby: nach 2 h noch offen', 'super', $$select public.lobby_live('77770000-0000-4000-8000-000000000001')::text$$, 'true');

-- Tischbuch (v3.51)
insert into public.matches (id, host_id, mode, detail, goals_per_set, sets_to_win, state, category, lobby_id, finished_at, join_code)
  select '55550000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-0000000000bb', 'single', 'simple', 5, 1, 'confirmed', 'ranked', l.id, now(), null
    from public.lobbies l where l.table_id = (select id from public.kicker_tables where name='Keller') and l.state = 'open';
insert into public.match_players (match_id, player_id, team, is_host) values
  ('55550000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-0000000000bb',1,true),
  ('55550000-0000-4000-8000-000000000001','c0000000-0000-4000-8000-0000000000cc',2,false);
insert into public.match_sets (match_id, set_no, score1, score2, winner_team) values ('55550000-0000-4000-8000-000000000001',1,5,3,1);
select gnum('Tischbuch: ein Spiel am Tisch', :b, $$select (public.table_book(tid())->>'games')::int$$, 1);
select gtxt('… Sieger Basti oben', :b, $$select public.table_book(tid())->'top'->0->>'nick'$$, 'Basti');
select gtxt('… Basti mit 1 Sieg', :b, $$select public.table_book(tid())->'top'->0->>'wins'$$, '1');
select gtxt('… letztes Spiel mit Teams', :b, $$select public.table_book(tid())->'last'->0->'team2'->>0$$, 'Cara');
select gtst('… Mitspielerin ohne Gruppe sieht es (v3.57)', :c, $$select public.table_book(tid())$$, 'ok');

-- Zuschauen (v3.52): laufendes Spiel am Tisch
insert into public.matches (id, host_id, mode, detail, goals_per_set, sets_to_win, state, category, lobby_id, started_at, join_code)
  select '55550000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-0000000000bb', 'single', 'full', 5, 1, 'running', 'ranked', l.id, now(), null
    from public.lobbies l where l.table_id = (select id from public.kicker_tables where name='Keller') and l.state = 'open';
insert into public.match_players (match_id, player_id, team, is_host) values
  ('55550000-0000-4000-8000-000000000002','b0000000-0000-4000-8000-0000000000bb',1,true),
  ('55550000-0000-4000-8000-000000000002','c0000000-0000-4000-8000-0000000000cc',2,false);
insert into public.match_sets (match_id, set_no, score1, score2) values ('55550000-0000-4000-8000-000000000002',1,1,0);
insert into public.goals (match_id, set_no, seq, team, scorer_id) values ('55550000-0000-4000-8000-000000000002',1,1,1,'b0000000-0000-4000-8000-0000000000bb');
select gtxt('Zuschauen: Spiel läuft', :a, $$select public.table_watch(tid())->>'state'$$, 'playing');
select gtxt('… Stand 1:0', :a, $$select (public.table_watch(tid())->'st'->>'score1')||':'||(public.table_watch(tid())->'st'->>'score2')$$, '1:0');
select gtxt('… Torschütze sichtbar', :a, $$select public.table_watch(tid())->'goals'->0->>'nick'$$, 'Basti');
select gtxt('… Teams', :a, $$select public.table_watch(tid())->'team2'->0->>'nick'$$, 'Cara');
select gtst('… Mitspielerin ohne Gruppe darf zuschauen (v3.57)', :c, $$select public.table_watch(tid())$$, 'ok');
update public.matches set state = 'finished', finished_at = now() where id = '55550000-0000-4000-8000-000000000002';
select gtxt('… danach: letztes Spiel als beendet', :a, $$select public.table_watch(tid())->>'state'$$, 'done');

-- Hausregeln (v3.53)
select gmsg('Mitglied darf keine Hausregeln setzen', :c, $$select public.table_set_house(tid(), '{"mode":"double","gps":7,"stw":2,"cat":"casual","rules":{"win_by":2,"scope":"all","cap":10}}')$$, 'nicht ändern');
select gtst('Ersteller setzt Hausregeln', :a, $$select public.table_set_house(tid(), '{"mode":"double","gps":7,"stw":2,"cat":"casual","rules":{"win_by":2,"scope":"all","cap":10}}')$$, 'ok');
select gnum('… Probe hat keine Lobby hinterlassen', 'super', $$select count(*) from public.lobbies where host_id = 'a0000000-0000-4000-8000-0000000000aa' and state = 'open' and table_id is null and id <> '77770000-0000-4000-8000-000000000001'$$, 0);
select gmsg('Unsinnige Hausregeln abgelehnt', :a, $$select public.table_set_house(tid(), '{"mode":"double","gps":0,"stw":2}')$$, 'gehen nicht');
select gtxt('Hausregeln in der Tischliste', :b, $$select (public.tables_list('99990000-0000-4000-8000-000000000001'))->0->'house'->>'gps'$$, '7');
update public.lobbies set state = 'closed', code = null where table_id = (select id from public.kicker_tables where name='Keller') and state = 'open';
select gtxt('Scan übernimmt die Hausregeln (statt Einzel bis 5)', :c, $$select (public.table_enter(tcode(), 'single', 'simple', 5::smallint, 1::smallint, 'ranked', null))->>'created'$$, 'true');
select gtxt('… Doppel bis 7, 2 Gewinnsätze, locker, max 10', 'super', $$select mode||' '||goals_per_set||' '||sets_to_win||' '||category||' '||goal_cap from public.matches where lobby_id = tlob() and state = 'lobby'$$, 'double 7 2 casual 10');
select gtst('Hausregeln entfernen', :a, $$select public.table_set_house(tid(), null)$$, 'ok');

-- Verwalten
select gmsg('Mitglied kann nicht sperren', :b, $$select public.table_edit(tid(), 'Keller', '99990000-0000-4000-8000-000000000001', 'leonhart', null, true)$$, 'nicht ändern');
select gtst('Ersteller sperrt', :a, $$select public.table_edit(tid(), 'Keller', '99990000-0000-4000-8000-000000000001', 'leonhart', null, true)$$, 'ok');
select gmsg('… Scan am gesperrten Tisch abgelehnt', :c, $$select public.table_enter(tcode())$$, 'gesperrt');
insert into t8 select 'old', to_jsonb(tcode());
select gtst('Ersteller erneuert den Code (und entsperrt)', :a, $$select public.table_edit(tid(), 'Keller', '99990000-0000-4000-8000-000000000001', 'leonhart', null, false, true)$$, 'ok');
select gmsg('… alter Code geht nicht mehr', :c, $$select public.table_enter((select j #>> '{}' from t8 where k = 'old'))$$, 'gibt es nicht');
select gtst('… neuer Code geht', :c, $$select public.table_enter(tcode())$$, 'ok');
update group_members set role = 'admin' where player_id = 'b0000000-0000-4000-8000-0000000000bb';
select gtst('Gruppen-Admin darf umbenennen', :b, $$select public.table_edit(tid(), 'Keller', '99990000-0000-4000-8000-000000000001', 'bonzini', null, false)$$, 'ok');
select gmsg('Fremder darf nicht löschen', :c, $$select public.table_delete(tid())$$, 'nicht löschen');
select gtst('Ersteller löscht', :a, $$select public.table_delete(tid())$$, 'ok');
select gnum('… Tisch weg, Lobby geschlossen', 'super', $$select (select count(*) from public.kicker_tables where name='Keller') + (select count(*) from public.lobbies where table_id is not null and state='open' and table_id not in (select id from public.kicker_tables))$$, 0);

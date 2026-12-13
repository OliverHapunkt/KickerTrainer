-- Prüfung v3.83: games_feed (alle Spiele, Namen nur wenn sichtbar), Admin liest alles, admin_delete_match.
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
  ('cccc3333-0000-4000-8000-00000000000c','c@code.kickertrainer.invalid'),
  ('dddd4444-0000-4000-8000-00000000000d','d@code.kickertrainer.invalid');
insert into players (id,user_id,nickname,kind,ranking_opt_in) values
  ('a0000000-0000-4000-8000-0000000000aa','aaaa1111-0000-4000-8000-00000000000a','Chef','account',false),
  ('b0000000-0000-4000-8000-0000000000bb','bbbb2222-0000-4000-8000-00000000000b','Basti','account',false),
  ('c0000000-0000-4000-8000-0000000000cc','cccc3333-0000-4000-8000-00000000000c','Cara','account',true),
  ('d0000000-0000-4000-8000-0000000000dd','dddd4444-0000-4000-8000-00000000000d','Dora','account',false);
insert into players (id,nickname,kind,owner_id) values ('9a000000-0000-4000-8000-0000000000ee','Papa','guest','b0000000-0000-4000-8000-0000000000bb');
insert into admins (user_id) values ('aaaa1111-0000-4000-8000-00000000000a');

-- M1: Basti gegen Cara (bestätigt, 3 Tage alt), M2: Basti gegen seinen Gast (beendet), M3: abgebrochen
insert into matches (id,host_id,mode,detail,goals_per_set,sets_to_win,state,started_at,finished_at,category,join_code) values
  ('11111111-0000-4000-8000-000000000001','b0000000-0000-4000-8000-0000000000bb','single','full',5,1,'confirmed',now()-interval '3 days',now()-interval '3 days','ranked',null),
  ('11111111-0000-4000-8000-000000000002','b0000000-0000-4000-8000-0000000000bb','single','full',5,1,'finished',now()-interval '2 hours',now()-interval '1 hour','casual',null),
  ('11111111-0000-4000-8000-000000000003','b0000000-0000-4000-8000-0000000000bb','single','full',5,1,'cancelled',now()-interval '10 minutes',null,'ranked',null);
insert into match_players (match_id,player_id,team,is_host) values
  ('11111111-0000-4000-8000-000000000001','b0000000-0000-4000-8000-0000000000bb',1,true),
  ('11111111-0000-4000-8000-000000000001','c0000000-0000-4000-8000-0000000000cc',2,false),
  ('11111111-0000-4000-8000-000000000002','b0000000-0000-4000-8000-0000000000bb',1,true),
  ('11111111-0000-4000-8000-000000000002','9a000000-0000-4000-8000-0000000000ee',2,false),
  ('11111111-0000-4000-8000-000000000003','b0000000-0000-4000-8000-0000000000bb',1,true);
insert into match_sets (match_id,set_no,score1,score2,winner_team) values
  ('11111111-0000-4000-8000-000000000001',1,5,3,1), ('11111111-0000-4000-8000-000000000002',1,2,5,2);

\echo
select '== Feed ==';
select gnum('Dora (fremd) sieht beide beendeten Spiele', 'dddd4444-0000-4000-8000-00000000000d', $$select jsonb_array_length(public.games_feed())$$, 2);
select gtxt('… neueste zuerst', 'dddd4444-0000-4000-8000-00000000000d', $$select public.games_feed()->0->>'id'$$, '11111111-0000-4000-8000-000000000002');
select gtxt('… Basti (nicht in Rangliste) als „Spieler“, Gast als „Gast“', 'dddd4444-0000-4000-8000-00000000000d', $$select (public.games_feed()->0->'t1'->>0)||'/'||(public.games_feed()->0->'t2'->>0)$$, 'Spieler/Gast');
select gtxt('… Cara (in Rangliste) mit Namen', 'dddd4444-0000-4000-8000-00000000000d', $$select public.games_feed()->1->'t2'->>0$$, 'Cara');
select gtxt('… Details nicht öffnen, nicht meins', 'dddd4444-0000-4000-8000-00000000000d', $$select (public.games_feed()->0->>'can_open')||(public.games_feed()->0->>'mine')$$, 'falsefalse');
select gtxt('Cara sieht Basti (gemeinsames Spiel) mit Namen', 'cccc3333-0000-4000-8000-00000000000c', $$select public.games_feed()->1->'t1'->>0$$, 'Basti');
select gtxt('Basti sieht seinen Gast mit Namen, kann öffnen, meins', 'bbbb2222-0000-4000-8000-00000000000b', $$select (public.games_feed()->0->'t2'->>0)||(public.games_feed()->0->>'can_open')||(public.games_feed()->0->>'mine')$$, 'Papatruetrue');
select gtxt('Admin sieht alle Namen und kann öffnen', 'aaaa1111-0000-4000-8000-00000000000a', $$select (public.games_feed()->0->'t1'->>0)||(public.games_feed()->0->>'can_open')$$, 'Bastitrue');
select gnum('Seitenweise: vor M2 nur M1', 'dddd4444-0000-4000-8000-00000000000d', $$select jsonb_array_length(public.games_feed(now()-interval '2 hours', 30))$$, 1);
select gnum('Limit 1', 'dddd4444-0000-4000-8000-00000000000d', $$select jsonb_array_length(public.games_feed(null, 1))$$, 1);
select gnum('Nur meine: Cara hat 1', 'cccc3333-0000-4000-8000-00000000000c', $$select jsonb_array_length(public.games_feed(null, 30, true))$$, 1);
select gnum('Nur meine: Dora hat 0', 'dddd4444-0000-4000-8000-00000000000d', $$select jsonb_array_length(public.games_feed(null, 30, true))$$, 0);
select gtst('Ohne Anmeldung kein Feed', null, $$select public.games_feed()$$, 'err');
select gtst('feed_name nicht direkt aufrufbar', 'dddd4444-0000-4000-8000-00000000000d', $$select public.feed_name('b0000000-0000-4000-8000-0000000000bb')$$, 'err');

\echo
select '== Admin liest ==';
select gnum('Dora liest fremdes Spiel nicht', 'dddd4444-0000-4000-8000-00000000000d', $$select count(*) from matches$$, 0);
select gnum('Admin liest alle Spiele', 'aaaa1111-0000-4000-8000-00000000000a', $$select count(*) from matches$$, 3);
select gnum('… Aufstellung', 'aaaa1111-0000-4000-8000-00000000000a', $$select count(*) from match_players$$, 5);
select gnum('… Sätze', 'aaaa1111-0000-4000-8000-00000000000a', $$select count(*) from match_sets$$, 2);
select gnum('… Spieler (auch Gäste)', 'aaaa1111-0000-4000-8000-00000000000a', $$select count(*) from players$$, 5);
select gtst('Admin darf trotzdem nichts direkt ändern', 'aaaa1111-0000-4000-8000-00000000000a', $$update matches set category='casual' where id='11111111-0000-4000-8000-000000000001' returning 1$$, 'ok');
select gtxt('… Änderung wirkt nicht', 'super', $$select category from matches where id='11111111-0000-4000-8000-000000000001'$$, 'ranked');

\echo
select '== Admin löscht ==';
select gtst('Basti (Host) darf nach 2 Stunden nicht mehr löschen', 'bbbb2222-0000-4000-8000-00000000000b', $$select request_end('11111111-0000-4000-8000-000000000001','delete')$$, 'err');
select gtst('Normales Konto darf admin_delete_match nicht', 'bbbb2222-0000-4000-8000-00000000000b', $$select admin_delete_match('11111111-0000-4000-8000-000000000001')$$, 'err');
select gtst('Anonym auch nicht', null, $$select admin_delete_match('11111111-0000-4000-8000-000000000001')$$, 'err');
select gmsg('Abgebrochenes Spiel: nein', 'aaaa1111-0000-4000-8000-00000000000a', $$select admin_delete_match('11111111-0000-4000-8000-000000000003')$$, 'beendeten');
select gtst('Admin löscht das 3 Tage alte bestätigte Spiel', 'aaaa1111-0000-4000-8000-00000000000a', $$select admin_delete_match('11111111-0000-4000-8000-000000000001')$$, 'ok');
select gnum('… weg, Sätze mit', 'super', $$select count(*) from match_sets where match_id='11111111-0000-4000-8000-000000000001'$$, 0);
select gnum('… Feed hat nur noch 1', 'dddd4444-0000-4000-8000-00000000000d', $$select jsonb_array_length(public.games_feed())$$, 1);

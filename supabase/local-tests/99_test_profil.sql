-- Prüfung player_profile (Spielerprofile, Sichtbarkeit).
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
  ('aaaa1111-0000-4000-8000-00000000000a','a@example.org'),('bbbb2222-0000-4000-8000-00000000000b','b@example.org'),
  ('cccc3333-0000-4000-8000-00000000000c','c@example.org'),('dddd4444-0000-4000-8000-00000000000d','d@example.org');
insert into players (id,user_id,nickname,kind) values
  ('a0000000-0000-4000-8000-0000000000aa','aaaa1111-0000-4000-8000-00000000000a','Ich','account'),
  ('b0000000-0000-4000-8000-0000000000bb','bbbb2222-0000-4000-8000-00000000000b','Basti','account'),
  ('c0000000-0000-4000-8000-0000000000cc','cccc3333-0000-4000-8000-00000000000c','Fremd','account'),
  ('d0000000-0000-4000-8000-0000000000dd','dddd4444-0000-4000-8000-00000000000d','Dora','account');
insert into players (id,nickname,kind,owner_id) values ('9a000000-0000-4000-8000-0000000000ee','Gast','guest','a0000000-0000-4000-8000-0000000000aa');

-- Ein bestätigtes Spiel Ich gegen Basti (mit Torschützen), ein zweites Basti gegen Dora (Ich nicht dabei)
insert into matches (id,host_id,mode,detail,goals_per_set,sets_to_win,state,started_at,finished_at,join_code) values
  ('11111111-0000-4000-8000-000000000001','a0000000-0000-4000-8000-0000000000aa','single','full',5,1,'confirmed',now()-interval '2 hours',now()-interval '1 hour',null),
  ('11111111-0000-4000-8000-000000000002','b0000000-0000-4000-8000-0000000000bb','single','full',5,1,'confirmed',now()-interval '5 hours',now()-interval '4 hours',null),
  ('11111111-0000-4000-8000-000000000003','a0000000-0000-4000-8000-0000000000aa','single','full',5,1,'running',now()-interval '10 minutes',null,null);
insert into match_players (match_id,player_id,team,is_host) values
  ('11111111-0000-4000-8000-000000000001','a0000000-0000-4000-8000-0000000000aa',1,true),
  ('11111111-0000-4000-8000-000000000001','b0000000-0000-4000-8000-0000000000bb',2,false),
  ('11111111-0000-4000-8000-000000000002','b0000000-0000-4000-8000-0000000000bb',1,true),
  ('11111111-0000-4000-8000-000000000002','d0000000-0000-4000-8000-0000000000dd',2,false),
  ('11111111-0000-4000-8000-000000000003','a0000000-0000-4000-8000-0000000000aa',1,true),
  ('11111111-0000-4000-8000-000000000003','b0000000-0000-4000-8000-0000000000bb',2,false);
insert into match_sets (match_id,set_no,score1,score2,winner_team) values
  ('11111111-0000-4000-8000-000000000001',1,1,5,2),('11111111-0000-4000-8000-000000000002',1,5,0,1),('11111111-0000-4000-8000-000000000003',1,0,0,null);
-- Bastis Tore: im ersten Spiel 3 aus dem Sturm, 1 aus der Abwehr, 1 Eigentor; im zweiten 2 Sturm. Im laufenden Spiel 5 Sturm (zählt nicht).
insert into goals (match_id,set_no,seq,team,scorer_id,scorer_position,own_goal) values
  ('11111111-0000-4000-8000-000000000001',1,1,2,'b0000000-0000-4000-8000-0000000000bb','off',false),
  ('11111111-0000-4000-8000-000000000001',1,2,2,'b0000000-0000-4000-8000-0000000000bb','off',false),
  ('11111111-0000-4000-8000-000000000001',1,3,2,'b0000000-0000-4000-8000-0000000000bb','off',false),
  ('11111111-0000-4000-8000-000000000001',1,4,2,'b0000000-0000-4000-8000-0000000000bb','def',false),
  ('11111111-0000-4000-8000-000000000001',1,5,1,'b0000000-0000-4000-8000-0000000000bb','def',true),
  ('11111111-0000-4000-8000-000000000002',1,1,1,'b0000000-0000-4000-8000-0000000000bb','off',false),
  ('11111111-0000-4000-8000-000000000002',1,2,1,'b0000000-0000-4000-8000-0000000000bb','off',false),
  ('11111111-0000-4000-8000-000000000003',1,1,2,'b0000000-0000-4000-8000-0000000000bb','off',false);
insert into ratings (player_id,kind,rating,games,wins,draws) values
  ('b0000000-0000-4000-8000-0000000000bb','single',1042.4,2,1,0);
insert into rating_history (match_id,player_id,kind,before,after,at) values
  ('11111111-0000-4000-8000-000000000002','b0000000-0000-4000-8000-0000000000bb','single',1000,1021,now()-interval '4 hours'),
  ('11111111-0000-4000-8000-000000000001','b0000000-0000-4000-8000-0000000000bb','single',1021,1042.4,now()-interval '1 hour');

create table t5 (j jsonb);
grant all on t5 to authenticated;
-- Sichtbarkeit
select gtst('Mitspieler sieht Bastis Profil', 'aaaa1111-0000-4000-8000-00000000000a', $$select public.player_profile('b0000000-0000-4000-8000-0000000000bb')$$, 'ok');
select gtst('Fremder sieht Bastis Profil nicht', 'cccc3333-0000-4000-8000-00000000000c', $$select public.player_profile('b0000000-0000-4000-8000-0000000000bb')$$, 'err');
select gmsg('… mit passender Meldung', 'cccc3333-0000-4000-8000-00000000000c', $$select public.player_profile('b0000000-0000-4000-8000-0000000000bb')$$, 'nicht sichtbar');
select gtst('Eigenes Profil immer', 'cccc3333-0000-4000-8000-00000000000c', $$select public.player_profile('c0000000-0000-4000-8000-0000000000cc')$$, 'ok');
select gtst('Gast hat kein Profil', 'aaaa1111-0000-4000-8000-00000000000a', $$select public.player_profile('9a000000-0000-4000-8000-0000000000ee')$$, 'err');
select gtst('Unbekannte Kennung', 'aaaa1111-0000-4000-8000-00000000000a', $$select public.player_profile('00000000-0000-4000-8000-000000000000')$$, 'err');
select gtst('Ohne Anmeldung nicht', null, $$select public.player_profile('b0000000-0000-4000-8000-0000000000bb')$$, 'err');
select gtst('Dora (kein gemeinsames Spiel mit mir) nicht sichtbar', 'aaaa1111-0000-4000-8000-00000000000a', $$select public.player_profile('d0000000-0000-4000-8000-0000000000dd')$$, 'err');
-- Inhalt
select gtst('Profil laden', 'aaaa1111-0000-4000-8000-00000000000a', $$insert into t5 select public.player_profile('b0000000-0000-4000-8000-0000000000bb')$$, 'ok');
select case when (select j->>'nick' from t5)='Basti' and (select (j->'ratings'->'single'->>'rating')::int from t5)=1042 then 'PASS  Nick und Wertung' else 'FAIL  Nick und Wertung' end;
select case when (select (j->'goals'->>'off')::int from t5)=5 and (select (j->'goals'->>'def')::int from t5)=1 and (select (j->'goals'->>'own')::int from t5)=1 then 'PASS  Tore: 5 Sturm, 1 Abwehr, 1 Eigentor (laufendes Spiel zählt nicht)' else 'FAIL  Tore '||(select (j->'goals')::text from t5) end;
select case when (select (j->'goals'->>'games')::int from t5)=2 then 'PASS  Zwei bestätigte Spiele mit Torerfassung' else 'FAIL  Spiele mit Torerfassung' end;
select case when (select jsonb_array_length(j->'history') from t5)=2 and (select j->'history'->1->>1 from t5)='1042' then 'PASS  Verlauf aufsteigend, letzter Wert 1042' else 'FAIL  Verlauf '||(select (j->'history')::text from t5) end;
select case when (select j->>'since' from t5) is not null and (select (j->>'me')::boolean from t5)=false then 'PASS  Seit-Datum, nicht ich' else 'FAIL  Seit/me' end;
-- Privat schalten
update players set profile_vis='private' where id='b0000000-0000-4000-8000-0000000000bb';
select gtst('Auf „privat“: Mitspieler sieht nichts mehr', 'aaaa1111-0000-4000-8000-00000000000a', $$select public.player_profile('b0000000-0000-4000-8000-0000000000bb')$$, 'err');
select gtst('Auf „privat“: Basti selbst schon', 'bbbb2222-0000-4000-8000-00000000000b', $$select public.player_profile('b0000000-0000-4000-8000-0000000000bb')$$, 'ok');
select gtst('Ungültiger Wert abgelehnt', 'super', $$update players set profile_vis='alle' where id='b0000000-0000-4000-8000-0000000000bb'$$, 'err');
-- Gelöscht
update players set profile_vis='mates', deleted_at=now() where id='b0000000-0000-4000-8000-0000000000bb';
select gtst('Gelöschtes Konto: kein Profil', 'aaaa1111-0000-4000-8000-00000000000a', $$select public.player_profile('b0000000-0000-4000-8000-0000000000bb')$$, 'err');

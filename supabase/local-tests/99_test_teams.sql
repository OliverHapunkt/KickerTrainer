-- Prüfung Teams: my_teams, set_team_name (ab 6 Spielen, jeder darf, 24 Zeichen), Ranglisten-Namen, Löschen.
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
  ('cccc3333-0000-4000-8000-00000000000c','c@example.org'),('dddd4444-0000-4000-8000-00000000000d','d@example.org'),
  ('eeee5555-0000-4000-8000-00000000000e','e@example.org');
insert into players (id,user_id,nickname,kind,ranking_opt_in) values
  ('a0000000-0000-4000-8000-0000000000aa','aaaa1111-0000-4000-8000-00000000000a','Ich','account',true),
  ('b0000000-0000-4000-8000-0000000000bb','bbbb2222-0000-4000-8000-00000000000b','Basti','account',true),
  ('c0000000-0000-4000-8000-0000000000cc','cccc3333-0000-4000-8000-00000000000c','Cara','account',true),
  ('d0000000-0000-4000-8000-0000000000dd','dddd4444-0000-4000-8000-00000000000d','Dani','account',true),
  ('e0000000-0000-4000-8000-0000000000ee','eeee5555-0000-4000-8000-00000000000e','Fremd','account',true);
insert into players (id,nickname,kind,owner_id) values ('9a000000-0000-4000-8000-0000000000ee','Gast','guest','a0000000-0000-4000-8000-0000000000aa');

-- 7 Doppel Ich+Basti gegen Cara+Dani: 5 gewonnen (davon 1 locker), 1 verloren, 1 strittig (zählt nicht). 1 Einzel (zählt nicht). 1 laufend (zählt nicht).
-- Dazu 2 Doppel Ich+Gast (Gast-Team gibt es nicht).
do $$
declare i int; mid uuid; st text; w int;
begin
  for i in 1..11 loop
    mid := ('11111111-0000-4000-8000-0000000000' || lpad(i::text, 2, '0'))::uuid;
    st := case when i = 6 then 'disputed' when i = 8 then 'running' else 'confirmed' end;
    insert into matches (id,host_id,mode,detail,goals_per_set,sets_to_win,state,started_at,finished_at,category,join_code)
    values (mid,'a0000000-0000-4000-8000-0000000000aa', case when i = 9 then 'single' else 'double' end,'simple',5,1,st,
            now() - (i || ' hours')::interval, case when st = 'running' then null else now() - (i || ' hours')::interval + interval '10 minutes' end,
            case when i = 2 then 'casual' else 'ranked' end, null);
    if i = 9 then
      insert into match_players (match_id,player_id,team,is_host) values (mid,'a0000000-0000-4000-8000-0000000000aa',1,true),(mid,'b0000000-0000-4000-8000-0000000000bb',2,false);
    elsif i >= 10 then
      insert into match_players (match_id,player_id,team,is_host) values (mid,'a0000000-0000-4000-8000-0000000000aa',1,true),(mid,'9a000000-0000-4000-8000-0000000000ee',1,false),
        (mid,'c0000000-0000-4000-8000-0000000000cc',2,false),(mid,'d0000000-0000-4000-8000-0000000000dd',2,false);
    else
      insert into match_players (match_id,player_id,team,is_host) values (mid,'a0000000-0000-4000-8000-0000000000aa',1,true),(mid,'b0000000-0000-4000-8000-0000000000bb',1,false),
        (mid,'c0000000-0000-4000-8000-0000000000cc',2,false),(mid,'d0000000-0000-4000-8000-0000000000dd',2,false);
    end if;
    w := case when i = 7 then 2 when st = 'running' then null else 1 end;
    insert into match_sets (match_id,set_no,score1,score2,winner_team) values (mid,1,case when w = 1 then 5 else 2 end,case when w = 2 then 5 else 2 end,w);
  end loop;
end $$;
insert into team_ratings (p1,p2,rating,games,wins,draws) values ('a0000000-0000-4000-8000-0000000000aa','b0000000-0000-4000-8000-0000000000bb',1040,12,8,0);

create table t6 (j jsonb); grant all on t6 to authenticated;
select gtst('my_teams laden', 'aaaa1111-0000-4000-8000-00000000000a', $$insert into t6 select public.my_teams()$$, 'ok');
select case when (select jsonb_array_length(j) from t6) = 1 then 'PASS  Nur Basti als Team (Gast nicht, Gegner nicht)' else 'FAIL  Teams '||(select j::text from t6) end;
select case when (select (j->0->>'games')::int from t6) = 6 and (select (j->0->>'wins')::int from t6) = 5 then 'PASS  6 Spiele (strittig/laufend/Einzel nicht), 5 Siege' else 'FAIL  Zahlen '||(select (j->0)::text from t6) end;
select case when (select (j->0->>'rating')::int from t6) = 1040 then 'PASS  Team-Elo dabei' else 'FAIL  Team-Elo' end;
truncate t6;
select gtst('Cara sieht ihr Team mit Dani (6 Spiele, 1 Sieg)', 'cccc3333-0000-4000-8000-00000000000c', $$insert into t6 select public.my_teams()$$, 'ok');
select case when (select j->0->>'nick' from t6) = 'Dani' and (select (j->0->>'wins')::int from t6) = 1 then 'PASS  Cara+Dani: Bilanz aus ihrer Sicht' else 'FAIL  Cara '||(select j::text from t6) end;
-- Namen
select gtst('Ich benenne das Team', 'aaaa1111-0000-4000-8000-00000000000a', $$select public.set_team_name('b0000000-0000-4000-8000-0000000000bb', '  Die Kurbler  ')$$, 'ok');
select gtxt('Name getrimmt', 'super', $$select name from teams$$, 'Die Kurbler');
select gtst('Basti ändert ihn', 'bbbb2222-0000-4000-8000-00000000000b', $$select public.set_team_name('a0000000-0000-4000-8000-0000000000aa', 'Kurbelkönige')$$, 'ok');
select gtxt('Letzter Stand gilt, Basti als Namensgeber', 'super', $$select name || '/' || (select nickname from players where id = named_by) from teams$$, 'Kurbelkönige/Basti');
select gtst('Zu lang (25 Zeichen)', 'aaaa1111-0000-4000-8000-00000000000a', $$select public.set_team_name('b0000000-0000-4000-8000-0000000000bb', repeat('x', 25))$$, 'err');
select gtst('Mit Gast nicht', 'aaaa1111-0000-4000-8000-00000000000a', $$select public.set_team_name('9a000000-0000-4000-8000-0000000000ee', 'Wir')$$, 'err');
select gtst('Mit mir selbst nicht', 'aaaa1111-0000-4000-8000-00000000000a', $$select public.set_team_name('a0000000-0000-4000-8000-0000000000aa', 'Ich')$$, 'err');
select gtst('Unter 6 Spielen nicht (Ich+Cara: 0)', 'aaaa1111-0000-4000-8000-00000000000a', $$select public.set_team_name('c0000000-0000-4000-8000-0000000000cc', 'Neu')$$, 'err');
select gmsg('… mit Meldung „ab 6“', 'aaaa1111-0000-4000-8000-00000000000a', $$select public.set_team_name('c0000000-0000-4000-8000-0000000000cc', 'Neu')$$, 'ab 6');
select gtst('Fremder kann unseren Namen nicht setzen (kein gemeinsames Spiel)', 'eeee5555-0000-4000-8000-00000000000e', $$select public.set_team_name('b0000000-0000-4000-8000-0000000000bb', 'Gekapert')$$, 'err');
select gtst('Direktes Schreiben gesperrt', 'aaaa1111-0000-4000-8000-00000000000a', $$update teams set name = 'Hack'$$, 'err');
select gnum('Lesen für Mitspieler', 'cccc3333-0000-4000-8000-00000000000c', $$select count(*) from teams$$, 1);
update players set ranking_opt_in = false where id in ('a0000000-0000-4000-8000-0000000000aa','b0000000-0000-4000-8000-0000000000bb');
select gnum('Fremder sieht den Namen nicht (ohne Rangliste unsichtbar)', 'eeee5555-0000-4000-8000-00000000000e', $$select count(*) from teams$$, 0);
update players set ranking_opt_in = true where id in ('a0000000-0000-4000-8000-0000000000aa','b0000000-0000-4000-8000-0000000000bb');
select gtst('team_games nicht direkt aufrufbar', 'aaaa1111-0000-4000-8000-00000000000a', $$select * from public.team_games('a0000000-0000-4000-8000-0000000000aa','b0000000-0000-4000-8000-0000000000bb')$$, 'err');
-- Rangliste
select gtxt('Rangliste Paarungen mit Teamnamen', 'eeee5555-0000-4000-8000-00000000000e', $$select public.leaderboard('team')->0->>'tname'$$, 'Kurbelkönige');
truncate t6;
select gtst('my_teams mit Namen', 'aaaa1111-0000-4000-8000-00000000000a', $$insert into t6 select public.my_teams()$$, 'ok');
select case when (select j->0->>'name' from t6) = 'Kurbelkönige' and (select j->0->>'named_by' from t6) = 'Basti' then 'PASS  my_teams: Name und Namensgeber' else 'FAIL  my_teams Name' end;
-- Leeren
select gtst('Leerer Name löscht', 'aaaa1111-0000-4000-8000-00000000000a', $$select public.set_team_name('b0000000-0000-4000-8000-0000000000bb', '   ')$$, 'ok');
select gnum('… weg', 'super', $$select count(*) from teams$$, 0);
-- Konto löschen
select gtst('Neu benennen', 'aaaa1111-0000-4000-8000-00000000000a', $$select public.set_team_name('b0000000-0000-4000-8000-0000000000bb', 'Zwei')$$, 'ok');
update players set deleted_at = now() where id = 'b0000000-0000-4000-8000-0000000000bb';
select gnum('Konto gelöscht → Teamname weg', 'super', $$select count(*) from teams$$, 0);

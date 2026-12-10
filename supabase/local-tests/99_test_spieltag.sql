-- Prüfung Spieltag (v3.67): Tisch-Lobby lebt 6:00–6:00, schließt nicht, Geister fliegen raus, Zähler weg → Neuer zählt.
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
\set a '''aaaa1111-0000-4000-8000-00000000000a'''
\set b '''bbbb2222-0000-4000-8000-00000000000b'''
\set c '''cccc3333-0000-4000-8000-00000000000c'''
create function tcode() returns text language sql security definer as $$ select code from public.kicker_tables where name = 'Keller' $$;
grant execute on function tcode() to authenticated;
create function tid() returns uuid language sql security definer as $$ select id from public.kicker_tables where name = 'Keller' $$;
grant execute on function tid() to authenticated;
create function tlob() returns uuid language sql security definer as $$ select id from public.lobbies where table_id = tid() and state = 'open' $$;
grant execute on function tlob() to authenticated;
create table t9 (k text primary key, j jsonb);
grant all on t9 to authenticated;

select gtst('Tisch anlegen', :a, $$select public.table_create('Keller', null, 'leonhart', null)$$, 'ok');
select gtxt('Oli scannt: Lobby neu', :a, $$select (public.table_enter(tcode(), 'single', 'simple', 5::smallint, 1::smallint, 'ranked', null))->>'created'$$, 'true');
insert into t9 select 'L', to_jsonb(tlob());
select gtst('Oli kann die Tisch-Lobby nicht schließen (auch nicht allein)', :a, $$select public.lobby_close(tlob())$$, 'err');
select gtst('Oli geht (Ich bin weg)', :a, $$select public.lobby_remove(tlob())$$, 'ok');
select gtxt('Lobby lebt trotzdem noch', 'super', $$select public.lobby_live(tlob())::text$$, 'true');
select gnum('… und ist noch offen', 'super', $$select count(*) from public.lobbies where table_id = tid() and state = 'open'$$, 1);
select gtxt('Tisch gilt als frei (niemand da)', :a, $$select (public.tables_list(null))->0->'status'->>'state'$$, 'free');
select gtxt('Basti scannt: tritt der alten Lobby bei', :b, $$select (public.table_enter(tcode()))->>'created'$$, 'false');
select gnum('… Basti zählt jetzt (Zähler war weg)', 'super', $$select count(*) from public.lobbies where id = tlob() and host_id = 'b0000000-0000-4000-8000-0000000000bb'$$, 1);
select gtxt('Tisch zeigt Lobby offen', :a, $$select (public.tables_list(null))->0->'status'->>'state'$$, 'lobby');

-- Geister: Cara kommt, Basti ist seit einer Stunde untätig
update public.lobbies set last_at = now() - interval '61 minutes' where id = tlob();
update public.matches set created_at = now() - interval '61 minutes' where lobby_id = tlob();
update public.lobby_members set joined_at = now() - interval '2 hours' where lobby_id = tlob();
select gtxt('Cara scannt nach Stunde Ruhe', :c, $$select (public.table_enter(tcode()))->>'created'$$, 'false');
select gnum('… Basti ist als Geist raus', 'super', $$select count(*) from public.lobby_members where lobby_id = tlob() and player_id = 'b0000000-0000-4000-8000-0000000000bb' and left_at is not null$$, 1);
select gnum('… nur Cara ist da', 'super', $$select count(*) from public.lobby_members where lobby_id = tlob() and left_at is null$$, 1);
select gnum('… Cara zählt', 'super', $$select count(*) from public.lobbies where id = tlob() and host_id = 'c0000000-0000-4000-8000-0000000000cc'$$, 1);

-- Aktive bleiben: Cara war gerade aktiv, Oli scannt
update public.lobbies set last_at = now() where id = tlob();
select gtxt('Oli scannt bei frischer Aktivität', :a, $$select (public.table_enter(tcode()))->>'created'$$, 'false');
select gnum('… Cara bleibt drin', 'super', $$select count(*) from public.lobby_members where lobby_id = tlob() and player_id = 'c0000000-0000-4000-8000-0000000000cc' and left_at is null$$, 1);

-- Laufendes Spiel schützt vor dem Wegräumen
update public.matches set state = 'running', join_code = null, started_at = now() - interval '2 hours' where lobby_id = tlob() and state = 'lobby';
update public.lobbies set last_at = now() - interval '3 hours' where id = tlob();
select gtxt('Basti scannt, Spiel läuft schon lange', :b, $$select (public.table_enter(tcode()))->>'created'$$, 'false');
select gnum('… Cara bleibt (kein Aufräumen bei laufendem Spiel)', 'super', $$select count(*) from public.lobby_members where lobby_id = tlob() and player_id = 'c0000000-0000-4000-8000-0000000000cc' and left_at is null$$, 1);

-- Spieltag: Lobby von gestern ist tot, auch mit leerer Schlange – nur ein laufendes Spiel verlängert
update public.lobbies set created_at = now() - interval '30 hours' where id = tlob();
select gtxt('Lobby von gestern mit laufendem Spiel lebt noch', 'super', $$select public.lobby_live(tlob())::text$$, 'true');
update public.matches set state = 'cancelled', join_code = null where lobby_id = tlob();
select gtxt('… ohne laufendes Spiel ist sie tot', 'super', $$select public.lobby_live(tlob())::text$$, 'false') ;
select gtxt('Spieltag-Wechsel um 6:00 Berlin', 'super', $$select (public.spieltag('2026-12-10 04:59:00+01'::timestamptz) <> public.spieltag('2026-12-10 06:00:00+01'::timestamptz))::text$$, 'true');
select gtxt('… 5:59 und 0:30 gehören zum selben Spieltag', 'super', $$select (public.spieltag('2026-12-10 05:59:00+01'::timestamptz) = public.spieltag('2026-12-09 20:30:00+01'::timestamptz))::text$$, 'true');


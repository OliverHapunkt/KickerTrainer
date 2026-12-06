-- Herausfordern: Warteschlange in der Lobby (v3.59)
--
-- Entscheidungen Oliver (06.12.2026):
-- - Wer auf der Bank sitzt, fordert heraus und kommt als Team in die Schlange. Ein unvollständiges
--   Team ergänzt man, indem man auf seinen freien Platz tippt. Format wie das laufende Spiel.
-- - Gewinner bleibt (darf den Tisch ruhig halten), kann freiwillig „Platz machen“ – dann spielen die
--   nächsten zwei Teams; nur, wenn mindestens zwei vollständige Teams warten.
-- - Verlierer gehen auf die Bank und müssen selbst wieder herausfordern.
-- - Aufstellung wird automatisch gesetzt; jeder im Spiel darf „Los“ drücken, der Host ändert vorher.
-- - 3 Minuten nach dem Setzen darf jeder „Nicht da“ drücken: Beim ersten Mal tauscht das Team mit dem
--   nächsten, beim zweiten Mal geht es ans Ende.
-- - Ein unvollständiges Team vorn wird ohne Strafe übersprungen.
-- - Host setzt Gäste auf freie Plätze und nimmt Leute heraus. Wer die Lobby verlässt, fliegt raus.
-- - Wartet jemand in der Schlange, gilt die Schlange; ist sie leer, der bisherige Ablauf (rot).

create table public.lobby_queue (
  id         uuid primary key default gen_random_uuid(),
  lobby_id   uuid not null references public.lobbies(id) on delete cascade,
  ord        double precision not null,
  need       smallint not null check (need in (1, 2)),
  p1         uuid references public.players(id) on delete cascade,
  p2         uuid references public.players(id) on delete cascade,
  skips      smallint not null default 0,
  skip_match uuid,                                   -- bei diesem Spiel als „nicht da“ übersprungen
  created_at timestamptz not null default now()
);
create index lobby_queue_lobby_idx on public.lobby_queue (lobby_id, ord);
alter table public.lobby_queue enable row level security;
revoke all on public.lobby_queue from anon, authenticated;

alter table public.lobbies
  add column q_entry uuid,                           -- gesetztes Herausforderer-Team des offenen Spiels
  add column q_since timestamptz,                    -- seit wann gesetzt (3-Minuten-Frist)
  add column q_yield uuid;                           -- Spiel, für das die Sieger Platz gemacht haben

-- Türklingel: jede Änderung an der Schlange meldet die Lobby und das laufende Spiel
create function public.rt_trg_queue()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare lid uuid := case when tg_op = 'DELETE' then old.lobby_id else new.lobby_id end; r uuid;
begin
  perform public.rt_ring('lobby:' || lid);
  for r in select id from public.matches where lobby_id = lid and state = 'running' loop
    perform public.rt_ring('match:' || r);
  end loop;
  return null;
end;
$$;
create trigger rt_lobby_queue after insert or update or delete on public.lobby_queue
  for each row execute function public.rt_trg_queue();

-- ---------------------------------------------------------------------------
-- Nächstes Spiel ohne Host-Knopf anlegen (intern; Regeln wie das vorige Spiel)
-- ---------------------------------------------------------------------------
create function public.lobby_spawn(p_prev uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare p public.matches; m public.matches; lh uuid;
begin
  select * into p from public.matches where id = p_prev;
  if p.id is null or p.lobby_id is null or not public.lobby_live(p.lobby_id) then return null; end if;
  if exists (select 1 from public.matches where lobby_id = p.lobby_id and state in ('lobby', 'running')) then return null; end if;
  if exists (select 1 from public.matches where prev_match_id = p_prev and state <> 'cancelled') then return null; end if;
  select host_id into lh from public.lobbies where id = p.lobby_id;
  insert into public.matches
    (host_id, mode, detail, goals_per_set, sets_to_win, group_id, state, join_code, category,
     win_by, win_by_scope, goal_cap, draw_at, tbl, tbl_name, prev_match_id, lobby_id)
  values
    (lh, p.mode, p.detail, p.goals_per_set, p.sets_to_win, p.group_id, 'lobby', null, p.category,
     p.win_by, p.win_by_scope, p.goal_cap, p.draw_at, p.tbl, p.tbl_name, p_prev, p.lobby_id)
  returning * into m;
  perform public.lobby_lineup(m.id);
  update public.lobbies set last_at = now() where id = p.lobby_id;
  return m.id;
exception when unique_violation then
  return null;
end;
$$;
revoke execute on function public.lobby_spawn(uuid) from public, anon, authenticated;

-- Schlange aufräumen und anwenden: offenes Spiel neu aufstellen bzw. nach einem beendeten Spiel
-- das nächste anlegen, sobald ein vollständiges Team wartet (intern)
create function public.lobby_q_apply(p_lobby uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare cur public.matches; last public.matches;
begin
  -- Wer nicht mehr da ist, raus; Lücke vorn schließen; leere Teams weg
  update public.lobby_queue q set p1 = null
   where q.lobby_id = p_lobby and q.p1 is not null and not exists (select 1 from public.lobby_members lm
         where lm.lobby_id = p_lobby and lm.player_id = q.p1 and lm.left_at is null and not lm.banned);
  update public.lobby_queue q set p2 = null
   where q.lobby_id = p_lobby and q.p2 is not null and not exists (select 1 from public.lobby_members lm
         where lm.lobby_id = p_lobby and lm.player_id = q.p2 and lm.left_at is null and not lm.banned);
  update public.lobby_queue set p1 = p2, p2 = null where lobby_id = p_lobby and p1 is null and p2 is not null;
  delete from public.lobby_queue where lobby_id = p_lobby and p1 is null;

  select * into cur from public.matches where lobby_id = p_lobby and state in ('lobby', 'running')
   order by created_at desc limit 1;
  if cur.id is not null then
    -- Neu aufstellen nur, wenn die Schlange etwas zu sagen hat (sonst bleibt die Aufstellung des Hosts)
    if cur.state = 'lobby' and (exists (select 1 from public.lobbies where id = p_lobby and q_entry is not null)
       or exists (select 1 from public.lobby_queue where lobby_id = p_lobby and p1 is not null and (need = 1 or p2 is not null))) then
      perform public.lobby_lineup(cur.id);
    end if;
    return;
  end if;
  select * into last from public.matches where lobby_id = p_lobby order by created_at desc limit 1;
  if last.id is not null and last.state in ('finished', 'confirmed', 'disputed', 'cancelled')
     and exists (select 1 from public.lobby_queue where lobby_id = p_lobby and p1 is not null and (need = 1 or p2 is not null)) then
    perform public.lobby_spawn(last.id);
  end if;
end;
$$;
revoke execute on function public.lobby_q_apply(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Aufstellung: zuerst die Schlange, sonst wie bisher (rot)
-- ---------------------------------------------------------------------------
create or replace function public.lobby_lineup(p_match uuid)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  m    public.matches;
  l    public.lobbies;
  pv   public.matches;
  need int;
  pw   smallint;
  win  uuid[];
  ids  uuid[] := '{}';
  tms  smallint[] := '{}';
  r    record;
  streak int := 0;
  g    record;
  ws   uuid[];
  best int; d int; s int;
  a uuid; b uuid; c uuid; e uuid;
  split int := 0;
  n1 int; n2 int; t smallint; i int;
  qe   uuid[];                         -- vollständige, anwesende Teams der Schlange
  q1   public.lobby_queue;
  q2   public.lobby_queue;
  ch   uuid[];
  side smallint;
  prevp uuid[];
begin
  select * into m from public.matches where id = p_match;
  if m.id is null or m.lobby_id is null or m.state <> 'lobby' then return 0; end if;
  select * into l from public.lobbies where id = m.lobby_id;
  need := case when m.mode = 'single' then 1 else 2 end;

  select * into pv from public.matches
   where lobby_id = l.id and id <> p_match and state in ('finished', 'confirmed', 'disputed')
   order by coalesce(finished_at, created_at) desc limit 1;

  create temp table if not exists _ll (pid uuid, joined timestamptz, games int, last_at timestamptz,
    pteam smallint, ppos text, pdev text, elo double precision, ord int) on commit drop;
  truncate _ll;
  insert into _ll
  select lm.player_id, lm.joined_at,
         (select count(*) from public.match_players x join public.matches gg on gg.id = x.match_id
           where gg.lobby_id = l.id and gg.state in ('finished', 'confirmed', 'disputed') and x.player_id = lm.player_id),
         (select max(coalesce(gg.finished_at, gg.created_at)) from public.match_players x join public.matches gg on gg.id = x.match_id
           where gg.lobby_id = l.id and gg.state in ('finished', 'confirmed', 'disputed') and x.player_id = lm.player_id),
         pmp.team, pmp.position, pmp.device,
         coalesce((select rt.rating from public.ratings rt where rt.player_id = lm.player_id and rt.kind = m.mode), 1000),
         null
    from public.lobby_members lm
    join public.players p on p.id = lm.player_id
    left join public.match_players pmp on pmp.match_id = pv.id and pmp.player_id = lm.player_id
   where lm.lobby_id = l.id and lm.left_at is null and not lm.banned and p.deleted_at is null
     and (l.host_plays or lm.player_id <> l.host_id);

  -- Wer für dieses Spiel als „nicht da“ übersprungen wurde, wird gar nicht eingeplant
  delete from _ll where pid in (select unnest(array[q.p1, q.p2]) from public.lobby_queue q
                                 where q.lobby_id = l.id and q.skip_match = p_match);

  if pv.id is not null then
    select case when count(*) filter (where winner_team = 1) > count(*) filter (where winner_team = 2) then 1
                when count(*) filter (where winner_team = 2) > count(*) filter (where winner_team = 1) then 2 end
      into pw from public.match_sets where match_id = pv.id;
  end if;

  -- ---- Schlange (v3.59) ----
  select array_agg(q.id order by q.ord) into qe from public.lobby_queue q
   where q.lobby_id = l.id and q.need = (case when m.mode = 'single' then 1 else 2 end) and q.p1 is not null and (q.need = 1 or q.p2 is not null)
     and q.skip_match is distinct from p_match
     and exists (select 1 from _ll where pid = q.p1)
     and (q.need = 1 or exists (select 1 from _ll where pid = q.p2));

  if qe is not null then
    select * into q1 from public.lobby_queue where id = qe[1];
    ch := array_remove(array[q1.p1, q1.p2], null);
    if l.q_yield = p_match and cardinality(qe) >= 2 then
      -- Sieger machen Platz: die ersten zwei Teams der Schlange gegeneinander
      select * into q2 from public.lobby_queue where id = qe[2];
      ids := ch || array_remove(array[q2.p1, q2.p2], null);
      tms := array_fill(1::smallint, array[need]) || array_fill(2::smallint, array[need]);
    else
      -- Sieger bleiben auf ihrer Seite, sonst wer zuletzt am Tisch war
      if pw is not null then
        select array_agg(pid order by pid) into win from _ll where pteam = pw and not (pid = any(ch));
      end if;
      if win is not null and cardinality(win) = need then
        side := pw; ids := win;
      else
        side := 1; ids := '{}';
        select array_agg(x.player_id) into prevp from public.match_players x join public.matches gg on gg.id = x.match_id
         where gg.id = m.prev_match_id;
        for r in select * from _ll where not (pid = any(ch))
                  and not exists (select 1 from public.lobby_queue q where q.lobby_id = l.id and _ll.pid in (q.p1, q.p2))
                  order by (pid = any(coalesce(prevp, '{}'))) desc, (pteam is not null) desc, games, last_at nulls first, joined loop
          exit when cardinality(ids) >= need;
          ids := ids || r.pid;
        end loop;
        -- reicht die Bank nicht, dürfen auch Wartende aus späteren Teams einspringen
        if cardinality(ids) < need then
          for r in select * from _ll where not (pid = any(ch)) and not (pid = any(ids)) order by joined loop
            exit when cardinality(ids) >= need;
            ids := ids || r.pid;
          end loop;
        end if;
      end if;
      tms := array_fill(side, array[coalesce(cardinality(ids), 0)]);
      ids := ids || ch;
      tms := tms || array_fill(case when side = 1 then 2 else 1 end::smallint, array[cardinality(ch)]);
    end if;
    update public.lobbies
       set q_since = case when q_entry is distinct from q1.id then now() else q_since end, q_entry = q1.id
     where id = l.id;
  else
    update public.lobbies set q_entry = null, q_since = null where id = l.id and q_entry is not null;

  if l.rot = 'same' then
    for r in select * from _ll where pteam is not null order by pteam, ppos nulls last loop
      ids := ids || r.pid; tms := tms || r.pteam;
    end loop;
  else
    if l.rot = 'king' and pw is not null then
      select array_agg(pid order by pid) into win from _ll where pteam = pw;
      for g in select gg.id from public.matches gg
                where gg.lobby_id = l.id and gg.state in ('finished', 'confirmed', 'disputed') and gg.id <> p_match
                order by coalesce(gg.finished_at, gg.created_at) desc loop
        select array_agg(x.player_id order by x.player_id) into ws
          from public.match_players x
         where x.match_id = g.id and x.team = (select case when count(*) filter (where winner_team = 1) > count(*) filter (where winner_team = 2) then 1
                                                          when count(*) filter (where winner_team = 2) > count(*) filter (where winner_team = 1) then 2 end
                                                 from public.match_sets where match_id = g.id);
        exit when ws is null or ws <> win;
        streak := streak + 1;
      end loop;
      if win is not null and cardinality(win) = need and streak < 3 then
        foreach a in array win loop ids := ids || a; tms := tms || pw; end loop;
      end if;
    end if;
    for r in select * from _ll where not (pid = any(ids))
              order by (pteam is not null), games, last_at nulls first, joined loop
      exit when cardinality(ids) >= 2 * need;
      ids := ids || r.pid; tms := tms || 0::smallint;
    end loop;

    if cardinality(ids) = 4 and need = 2 and l.balance and 0 = all(tms) then
      a := ids[1]; b := ids[2]; c := ids[3]; e := ids[4];
      best := null;
      for s in 1..3 loop
        d := abs(round(
               (select sum(elo) from _ll where pid in (a, case s when 1 then b when 2 then c else e end))
             - (select sum(elo) from _ll where pid in (case s when 1 then c else b end, case s when 3 then c else e end))));
        if best is null or d < best then best := d; split := s; end if;
      end loop;
      tms := array[1, case when split = 1 then 1 else 2 end, case when split = 2 then 1 else 2 end, case when split = 3 then 1 else 2 end]::smallint[];
    else
      for i in 1..coalesce(cardinality(ids), 0) loop
        continue when tms[i] <> 0;
        select count(*) filter (where tt = 1), count(*) filter (where tt = 2) into n1, n2 from unnest(tms) tt;
        select pteam into t from _ll where pid = ids[i];
        if pw is not null and l.rot = 'king' and tms[1] = pw then t := case when pw = 1 then 2 else 1 end; end if;
        if t is null or (t = 1 and n1 >= need) or (t = 2 and n2 >= need) then
          t := case when n1 <= n2 then 1 else 2 end;
        end if;
        tms[i] := t;
      end loop;
    end if;
  end if;
  end if;

  delete from public.match_players where match_id = p_match;
  for r in
    select x.pid, x.tm, ll.ppos, ll.pdev,
           row_number() over (partition by x.tm order by (ll.ppos = 'off' and ll.pteam is not null) desc nulls last,
                                                        (ll.ppos = 'def') nulls first, x.k) as rk
      from unnest(ids, tms) with ordinality as x(pid, tm, k)
      join _ll ll on ll.pid = x.pid
  loop
    insert into public.match_players (match_id, player_id, team, position, is_host, device)
    values (p_match, r.pid, r.tm,
            case when m.mode = 'double' and m.detail = 'full' then case when r.rk = 1 then 'off' else 'def' end end,
            r.pid = m.host_id, r.pdev);
  end loop;
  return coalesce(cardinality(ids), 0);
end;
$$;
revoke execute on function public.lobby_lineup(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Spielstart, Spielende, Lobby verlassen: Schlange mitführen
-- ---------------------------------------------------------------------------
create function public.lobby_q_match()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.lobby_id is null or new.state is not distinct from old.state then return null; end if;
  if old.state = 'lobby' and new.state = 'running' then
    -- Wer jetzt spielt, ist aus der Schlange raus
    delete from public.lobby_queue q where q.lobby_id = new.lobby_id
       and exists (select 1 from public.match_players mp where mp.match_id = new.id and mp.player_id in (q.p1, q.p2));
    update public.lobby_queue set skip_match = null where lobby_id = new.lobby_id and skip_match is not null;
    update public.lobbies set q_entry = null, q_since = null, q_yield = null where id = new.lobby_id;
  elsif old.state = 'running' and new.state in ('finished', 'confirmed', 'disputed', 'cancelled') then
    -- Wartet ein vollständiges Team, steht das nächste Spiel sofort bereit
    if exists (select 1 from public.lobby_queue where lobby_id = new.lobby_id and p1 is not null and (need = 1 or p2 is not null)) then
      perform public.lobby_spawn(new.id);
    end if;
  end if;
  return null;
end;
$$;
create trigger lobby_q_match after update of state on public.matches
  for each row execute function public.lobby_q_match();

create function public.lobby_q_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (new.left_at is not null and old.left_at is null) or (new.banned and not old.banned) then
    if exists (select 1 from public.lobby_queue where lobby_id = new.lobby_id and new.player_id in (p1, p2)) then
      perform public.lobby_q_apply(new.lobby_id);
    end if;
  end if;
  return null;
end;
$$;
create trigger lobby_q_member after update on public.lobby_members
  for each row execute function public.lobby_q_member();

-- ---------------------------------------------------------------------------
-- Öffentliche Funktionen
-- ---------------------------------------------------------------------------

-- Herausfordern: neues Team (p_entry null) oder freien Platz in einem Team belegen.
-- p_player: der Host setzt jemanden (z. B. einen Gast) ein.
create function public.queue_join(p_lobby uuid, p_entry uuid default null, p_player uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me  uuid := public.my_player_id();
  l   public.lobbies;
  who uuid := coalesce(p_player, me);
  cur public.matches;
  q   public.lobby_queue;
  nd  smallint;
  md  text;
begin
  select * into l from public.lobbies where id = p_lobby for update;
  if l.id is null or not public.is_lobby_member(p_lobby) then
    raise exception 'Lobby nicht gefunden' using errcode = 'P0001';
  end if;
  if not public.lobby_live(p_lobby) then
    raise exception 'Die Lobby ist geschlossen' using errcode = 'P0001';
  end if;
  if who <> me then
    if l.host_id <> me then raise exception 'Das entscheidet der Host' using errcode = '42501'; end if;
    if not exists (select 1 from public.lobby_members where lobby_id = p_lobby and player_id = who and left_at is null and not banned) then
      -- Gast, der noch nicht in der Lobby ist: dazuholen
      if not exists (select 1 from public.players pg where pg.id = who and pg.kind = 'guest' and pg.deleted_at is null
                      and (pg.owner_id = me or (pg.group_id is not null and public.is_group_member(pg.group_id)))) then
        raise exception 'Nicht in der Lobby' using errcode = 'P0001';
      end if;
      if exists (select 1 from public.lobby_members where lobby_id = p_lobby and player_id = who and banned) then
        raise exception 'Nicht in der Lobby' using errcode = 'P0001';
      end if;
      insert into public.lobby_members (lobby_id, player_id) values (p_lobby, who)
      on conflict (lobby_id, player_id) do update set left_at = null;
    end if;
  elsif not exists (select 1 from public.lobby_members where lobby_id = p_lobby and player_id = me and left_at is null and not banned) then
    raise exception 'Du bist nicht mehr in der Lobby' using errcode = 'P0001';
  end if;

  select * into cur from public.matches where lobby_id = p_lobby and state in ('lobby', 'running')
   order by created_at desc limit 1;
  if cur.state = 'running' and exists (select 1 from public.match_players where match_id = cur.id and player_id = who) then
    raise exception 'Du spielst gerade – fordern können nur die auf der Bank' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.lobby_queue where lobby_id = p_lobby and who in (p1, p2)) then
    raise exception 'Steht schon in der Schlange' using errcode = 'P0001';
  end if;
  if cur.state = 'lobby' and exists (select 1 from public.match_players where match_id = cur.id and player_id = who)
     and l.q_entry is not null then
    raise exception 'Steht schon im nächsten Spiel' using errcode = 'P0001';
  end if;

  if p_entry is null then
    select mode into md from public.matches where id = coalesce(cur.id, public.lobby_current(p_lobby));
    nd := case when md = 'single' then 1 else 2 end;
    insert into public.lobby_queue (lobby_id, ord, need, p1)
    values (p_lobby, coalesce((select max(ord) from public.lobby_queue where lobby_id = p_lobby), 0) + 1, nd, who)
    returning * into q;
  else
    select * into q from public.lobby_queue where id = p_entry and lobby_id = p_lobby;
    if q.id is null then raise exception 'Das Team gibt es nicht mehr' using errcode = 'P0001'; end if;
    if q.need = 1 or q.p2 is not null then raise exception 'Kein Platz frei' using errcode = 'P0001'; end if;
    update public.lobby_queue set p2 = who where id = q.id returning * into q;
  end if;
  update public.lobbies set last_at = now() where id = p_lobby;
  perform public.lobby_q_apply(p_lobby);
  return q.id;
end;
$$;
revoke execute on function public.queue_join(uuid, uuid, uuid) from public, anon;
grant execute on function public.queue_join(uuid, uuid, uuid) to authenticated;

-- Aus der Schlange gehen (selbst) oder herausnehmen (Host)
create function public.queue_leave(p_lobby uuid, p_player uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare me uuid := public.my_player_id(); l public.lobbies; who uuid := coalesce(p_player, me);
begin
  select * into l from public.lobbies where id = p_lobby for update;
  if l.id is null or not public.is_lobby_member(p_lobby) then
    raise exception 'Lobby nicht gefunden' using errcode = 'P0001';
  end if;
  if who <> me and l.host_id <> me then
    raise exception 'Das entscheidet der Host' using errcode = '42501';
  end if;
  update public.lobby_queue set p1 = null where lobby_id = p_lobby and p1 = who;
  update public.lobby_queue set p2 = null where lobby_id = p_lobby and p2 = who;
  perform public.lobby_q_apply(p_lobby);
end;
$$;
revoke execute on function public.queue_leave(uuid, uuid) from public, anon;
grant execute on function public.queue_leave(uuid, uuid) to authenticated;

-- „Nicht da – nächstes Team“: erst nach 3 Minuten; 1. Mal Tausch mit dem nächsten Team, 2. Mal ans Ende
create function public.queue_skip(p_lobby uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  l   public.lobbies;
  cur public.matches;
  q   public.lobby_queue;
  nx  double precision;
  nx2 double precision;
  w   int;
begin
  select * into l from public.lobbies where id = p_lobby for update;
  if l.id is null or not public.is_lobby_member(p_lobby) then
    raise exception 'Lobby nicht gefunden' using errcode = 'P0001';
  end if;
  select * into cur from public.matches where lobby_id = p_lobby and state = 'lobby' order by created_at desc limit 1;
  select * into q from public.lobby_queue where id = l.q_entry;
  if cur.id is null or q.id is null then
    raise exception 'Gerade wartet niemand auf ein Herausforderer-Team' using errcode = 'P0001';
  end if;
  w := 180 - extract(epoch from now() - l.q_since)::int;
  if w > 0 then
    raise exception 'Noch % s warten – dann darf übersprungen werden', w using errcode = 'P0001';
  end if;
  if q.skips >= 1 then
    update public.lobby_queue set skips = 0, skip_match = cur.id,
           ord = (select max(ord) from public.lobby_queue where lobby_id = p_lobby) + 1
     where id = q.id;
  else
    -- hinter das nächste vollständige Team
    select ord into nx from public.lobby_queue
     where lobby_id = p_lobby and ord > q.ord and p1 is not null and (need = 1 or p2 is not null)
     order by ord limit 1;
    if nx is not null then
      select ord into nx2 from public.lobby_queue where lobby_id = p_lobby and ord > nx order by ord limit 1;
      update public.lobby_queue set skips = 1, skip_match = cur.id, ord = case when nx2 is null then nx + 1 else (nx + nx2) / 2 end
       where id = q.id;
    else
      update public.lobby_queue set skips = 1, skip_match = cur.id where id = q.id;
    end if;
  end if;
  perform public.lobby_lineup(cur.id);
end;
$$;
revoke execute on function public.queue_skip(uuid) from public, anon;
grant execute on function public.queue_skip(uuid) to authenticated;

-- Sieger machen Platz: die nächsten zwei Teams spielen gegeneinander
create function public.queue_yield(p_lobby uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me  uuid := public.my_player_id();
  l   public.lobbies;
  cur public.matches;
  q   public.lobby_queue;
  n   int;
begin
  select * into l from public.lobbies where id = p_lobby for update;
  if l.id is null or not public.is_lobby_member(p_lobby) then
    raise exception 'Lobby nicht gefunden' using errcode = 'P0001';
  end if;
  select * into cur from public.matches where lobby_id = p_lobby and state = 'lobby' order by created_at desc limit 1;
  select * into q from public.lobby_queue where id = l.q_entry;
  if cur.id is null or q.id is null then
    raise exception 'Gerade gibt es keine Herausforderung' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.match_players where match_id = cur.id and player_id = me)
     or me in (q.p1, q.p2) then
    raise exception 'Platz machen kann nur, wer am Tisch bleibt' using errcode = '42501';
  end if;
  select count(*) into n from public.lobby_queue
   where lobby_id = p_lobby and need = q.need and p1 is not null and (need = 1 or p2 is not null)
     and skip_match is distinct from cur.id;
  if n < 2 then
    raise exception 'Platz machen geht, wenn mindestens zwei Teams warten' using errcode = 'P0001';
  end if;
  update public.lobbies set q_yield = cur.id where id = p_lobby;
  perform public.lobby_lineup(cur.id);
end;
$$;
revoke execute on function public.queue_yield(uuid) from public, anon;
grant execute on function public.queue_yield(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- „Los“: bei einer Herausforderung darf jeder aus dem Spiel starten
-- ---------------------------------------------------------------------------
create or replace function public.start_match(p_match uuid)
returns public.matches
language plpgsql
security definer
set search_path = ''
as $$
declare
  m    public.matches;
  need int;
  n1   int;
  n2   int;
  me   uuid := public.my_player_id();
begin
  select * into m from public.matches where id = p_match;
  if m.id is null then
    raise exception 'Spiel nicht gefunden' using errcode = 'P0001';
  end if;
  if m.host_id <> me and not (
       m.lobby_id is not null
       and exists (select 1 from public.lobbies where id = m.lobby_id and q_entry is not null)
       and exists (select 1 from public.match_players where match_id = p_match and player_id = me)) then
    raise exception 'Nur der Host startet das Spiel' using errcode = '42501';
  end if;
  if m.state <> 'lobby' then
    raise exception 'Das Spiel läuft schon' using errcode = 'P0001';
  end if;

  need := case when m.mode = 'single' then 1 else 2 end;
  select count(*) filter (where team = 1), count(*) filter (where team = 2)
    into n1, n2 from public.match_players where match_id = p_match;
  if n1 <> need or n2 <> need then
    raise exception 'Es fehlen noch Spieler (% und % von je %)', n1, n2, need
      using errcode = 'P0001';
  end if;

  if m.mode = 'double' and m.detail = 'full' then
    if exists (select 1 from public.match_players
                where match_id = p_match
                group by team
               having count(*) filter (where position = 'off') <> 1
                   or count(*) filter (where position = 'def') <> 1) then
      raise exception 'Je Team werden Sturm und Abwehr gebraucht' using errcode = 'P0001';
    end if;
  end if;

  update public.matches
     set state = 'running', join_code = null, started_at = now()
   where id = p_match
  returning * into m;

  insert into public.match_sets (match_id, set_no, started_at)
  values (p_match, 1, now())
  on conflict do nothing;

  return m;
end;
$$;

-- ---------------------------------------------------------------------------
-- lobby_view: zusätzlich die Schlange
-- ---------------------------------------------------------------------------
create or replace function public.lobby_view(p_lobby uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  l public.lobbies;
begin
  if not public.is_lobby_member(p_lobby) then
    raise exception 'Lobby nicht gefunden' using errcode = 'P0001';
  end if;
  perform public.lobby_settle(p_lobby);
  select * into l from public.lobbies where id = p_lobby;
  return jsonb_build_object(
    'id', l.id, 'host', l.host_id,
    'open', public.lobby_live(l.id),
    'code', case when public.lobby_live(l.id) then l.code end,
    'current', public.lobby_current(l.id),
    'created_at', l.created_at,
    'rot', l.rot, 'balance', l.balance, 'host_plays', l.host_plays,
    'group', l.group_id, 'group_name', (select g.name from public.groups g where g.id = l.group_id),
    'table', l.table_id, 'table_name', (select t.name from public.kicker_tables t where t.id = l.table_id),
    'claim', case when l.claim_by is not null then jsonb_build_object(
        'by', l.claim_by,
        'nickname', (select nickname from public.players where id = l.claim_by),
        'left', greatest(0, 60 - extract(epoch from now() - l.claim_at))::int) end,
    'members', coalesce((select jsonb_agg(jsonb_build_object(
        'player_id', p.id, 'nickname', p.nickname, 'kind', p.kind,
        'present', lm.left_at is null and p.deleted_at is null) order by lm.joined_at)
      from public.lobby_members lm join public.players p on p.id = lm.player_id
      where lm.lobby_id = l.id and not lm.banned), '[]'::jsonb),
    'queue', coalesce((select jsonb_agg(jsonb_build_object(
        'id', q.id, 'need', q.need, 'skips', q.skips, 'out', q.skip_match is not null,
        'players', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'nickname', p.nickname, 'kind', p.kind) order by x.k), '[]'::jsonb)
                      from unnest(array[q.p1, q.p2]) with ordinality as x(pid, k) join public.players p on p.id = x.pid)) order by q.ord)
      from public.lobby_queue q where q.lobby_id = l.id), '[]'::jsonb),
    'q_entry', l.q_entry,
    'q_left', case when l.q_entry is not null then greatest(0, 180 - extract(epoch from now() - l.q_since))::int end,
    'q_yield', l.q_yield is not null and l.q_yield = (select id from public.matches where lobby_id = l.id and state = 'lobby' order by created_at desc limit 1),
    'games', coalesce((select jsonb_agg(jsonb_build_object(
        'id', m.id, 'state', m.state, 'mode', m.mode, 'at', coalesce(m.finished_at, m.created_at),
        'sets', (select coalesce(jsonb_agg(jsonb_build_object('s1', s.score1, 's2', s.score2, 'w', s.winner_team) order by s.set_no), '[]'::jsonb)
                   from public.match_sets s where s.match_id = m.id),
        'players', (select coalesce(jsonb_agg(jsonb_build_object('id', mp.player_id, 'team', mp.team)), '[]'::jsonb)
                      from public.match_players mp where mp.match_id = m.id)) order by m.created_at)
      from public.matches m where m.lobby_id = l.id and m.state in ('finished', 'confirmed', 'disputed')), '[]'::jsonb)
  );
end;
$$;

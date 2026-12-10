-- Spieltag (v3.67), Entscheidung Oliver 10.12.:
-- * Die Lobby eines Tisches lebt einen Spieltag lang: von 6:00 bis 6:00 (Berlin). Kein Schließen per Knopf, kein Verfall
--   zwischendurch, auch nicht wenn alle gehen. Der erste Scan nach 6:00 öffnet eine frische Lobby (neuer Code, leere Schlange).
-- * Die „Abend“-Tabelle ist damit die Tagesstatistik (die Lobby sammelt alle Spiele des Spieltags).
-- * Geister: Beim nächsten Betreten fliegen alle raus, die seit 45 Minuten nichts mehr getan haben.
-- * Lobbys ohne Tisch bleiben wie bisher (schließen, wenn der Letzte geht; 12 h Verfall).

-- Letzte Aktivität der Lobby (Lobby, Spiele, Tore)
create function public.lobby_activity(p_lobby uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(l.last_at,
           coalesce((select max(greatest(m.created_at, coalesce(m.started_at, m.created_at), coalesce(m.finished_at, m.created_at)))
                       from public.matches m where m.lobby_id = l.id), l.last_at),
           coalesce((select max(g.t) from public.goals g join public.matches m on m.id = g.match_id where m.lobby_id = l.id), l.last_at))
    from public.lobbies l where l.id = p_lobby
$$;
revoke execute on function public.lobby_activity(uuid) from public, anon, authenticated;

-- Spieltag-Schlüssel (Berlin, Tageswechsel 6:00)
create function public.spieltag(p_ts timestamptz)
returns date
language sql
immutable
set search_path = ''
as $$ select ((p_ts at time zone 'Europe/Berlin') - interval '6 hours')::date $$;
revoke execute on function public.spieltag(timestamptz) from public, anon;
grant execute on function public.spieltag(timestamptz) to authenticated;

create or replace function public.lobby_live(p_lobby uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.lobbies l
    where l.id = p_lobby and l.state = 'open'
      and case when l.table_id is null then
            greatest(l.last_at,
              coalesce((select max(greatest(m.created_at, coalesce(m.started_at, m.created_at), coalesce(m.finished_at, m.created_at)))
                          from public.matches m where m.lobby_id = l.id), l.last_at)) > now() - interval '12 hours'
          else
            -- Tisch: den ganzen Spieltag; ein Spiel, das über 6:00 hinaus läuft, wird noch zu Ende gespielt
            public.spieltag(l.created_at) = public.spieltag(now())
            or exists (select 1 from public.matches m where m.lobby_id = l.id and m.state = 'running')
          end)
$$;

-- Geister aus der Tisch-Lobby nehmen: wer seit 45 Minuten nichts getan hat (nur wenn niemand spielt)
create function public.lobby_idle_sweep(p_lobby uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare l public.lobbies; gone uuid[];
begin
  select * into l from public.lobbies where id = p_lobby for update;
  if l.id is null or l.state <> 'open' or l.table_id is null then return; end if;
  if exists (select 1 from public.matches where lobby_id = p_lobby and state = 'running') then return; end if;
  if public.lobby_activity(p_lobby) > now() - interval '45 minutes' then return; end if;
  select coalesce(array_agg(player_id), '{}') into gone from public.lobby_members
   where lobby_id = p_lobby and left_at is null and not banned;
  if cardinality(gone) = 0 then return; end if;
  update public.lobby_members set left_at = now() where lobby_id = p_lobby and player_id = any(gone);
  delete from public.match_players mp using public.matches m
   where mp.match_id = m.id and m.lobby_id = p_lobby and m.state = 'lobby' and mp.player_id = any(gone);
  update public.lobby_queue set p1 = null where lobby_id = p_lobby and p1 = any(gone);
  update public.lobby_queue set p2 = null where lobby_id = p_lobby and p2 = any(gone);
  perform public.lobby_q_apply(p_lobby);
end;
$$;
revoke execute on function public.lobby_idle_sweep(uuid) from public, anon, authenticated;

-- Gehen: in einer Tisch-Lobby schließt auch der Letzte sie nicht (sie lebt bis 6:00)
create or replace function public.lobby_leave_as(p_lobby uuid, p_who uuid, p_ban boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare l public.lobbies; nx uuid;
begin
  select * into l from public.lobbies where id = p_lobby for update;
  if l.id is null then return; end if;
  if exists (select 1 from public.matches m join public.match_players mp on mp.match_id = m.id
              where m.lobby_id = p_lobby and m.state = 'running' and mp.player_id = p_who) then
    raise exception 'Spielt gerade – erst nach dem Spiel' using errcode = 'P0001';
  end if;
  delete from public.match_players mp using public.matches m
   where mp.match_id = m.id and m.lobby_id = p_lobby and m.state = 'lobby' and mp.player_id = p_who;
  update public.lobby_members set left_at = now(), banned = coalesce(p_ban, false)
   where lobby_id = p_lobby and player_id = p_who;
  if l.claim_by = p_who then update public.lobbies set claim_by = null, claim_at = null where id = p_lobby; end if;
  if l.state <> 'open' then return; end if;
  if l.host_id = p_who then
    nx := public.lobby_next_host(p_lobby, p_who);
    if nx is not null then perform public.lobby_transfer(p_lobby, nx);
    elsif l.table_id is null then perform public.lobby_shut(p_lobby); end if;
  elsif l.table_id is null and not exists (select 1 from public.lobby_members where lobby_id = p_lobby and left_at is null and not banned) then
    perform public.lobby_shut(p_lobby);
  end if;
end;
$$;

create or replace function public.lobby_close(p_lobby uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare l public.lobbies;
begin
  select * into l from public.lobbies where id = p_lobby for update;
  if l.id is null or not public.lobby_can(p_lobby) then
    raise exception 'Nur wer in der Lobby ist, schließt sie' using errcode = '42501';
  end if;
  if l.table_id is not null then
    raise exception 'Die Lobby eines Tisches läuft den ganzen Spieltag (bis 6:00). Tippe „Ich bin weg“' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.lobby_members where lobby_id = p_lobby and left_at is null and not banned
              and player_id <> public.my_player_id()) then
    raise exception 'Solange noch andere da sind, bleibt die Lobby offen. Tippe „Ich bin weg“ – mit dem Letzten schließt sie' using errcode = 'P0001';
  end if;
  perform public.lobby_shut(p_lobby);
end;
$$;

create or replace function public.table_enter(p_code text, p_mode text DEFAULT 'double'::text, p_detail text DEFAULT 'simple'::text, p_goals_per_set smallint DEFAULT 5, p_sets_to_win smallint DEFAULT 2, p_category text DEFAULT 'ranked'::text, p_rules jsonb DEFAULT NULL::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  me  uuid := public.my_player_id();
  t   public.kicker_tables;
  l   public.lobbies;
  m   public.matches;
  cur uuid;
  seated boolean := false;
begin
  if me is null then
    raise exception 'Zum Mitspielen wird erst ein Nickname benötigt' using errcode = 'P0001';
  end if;
  select * into t from public.kicker_tables where code = upper(btrim(coalesce(p_code, ''))) for update;
  if t.id is null then
    select k.* into t from public.kicker_table_codes a join public.kicker_tables k on k.id = a.table_id
     where a.code = upper(btrim(coalesce(p_code, ''))) for update of k;
  end if;
  if t.id is null then
    raise exception 'Diesen Tisch gibt es nicht (mehr). Der Code wurde vielleicht erneuert.' using errcode = 'P0001';
  end if;
  if t.locked then
    raise exception 'Dieser Tisch ist gerade gesperrt' using errcode = 'P0001';
  end if;
  if t.house is not null then
    p_mode := coalesce(t.house->>'mode', p_mode);
    p_detail := coalesce(t.house->>'detail', p_detail);
    p_goals_per_set := coalesce((t.house->>'gps')::smallint, p_goals_per_set);
    p_sets_to_win := coalesce((t.house->>'stw')::smallint, p_sets_to_win);
    p_category := coalesce(t.house->>'cat', p_category);
    p_rules := coalesce(t.house->'rules', p_rules);
  end if;

  select * into l from public.lobbies where table_id = t.id and state = 'open';
  if l.id is not null and not public.lobby_live(l.id) then
    perform public.lobby_shut(l.id);
    l := null;
  end if;

  if l.id is not null then
    if exists (select 1 from public.lobby_members where lobby_id = l.id and player_id = me and banned) then
      raise exception 'Du wurdest aus dieser Lobby genommen' using errcode = 'P0001';
    end if;
    perform public.lobby_leave_others(l.id);
    perform public.lobby_idle_sweep(l.id);
    insert into public.lobby_members (lobby_id, player_id) values (l.id, me)
    on conflict (lobby_id, player_id) do update set left_at = null where public.lobby_members.banned = false;
    -- Zählt gerade niemand mehr (Zähler gegangen), übernimmt der Neue
    if not exists (select 1 from public.lobby_members lm where lm.lobby_id = l.id and lm.player_id = l.host_id and lm.left_at is null and not lm.banned)
       and exists (select 1 from public.players where id = me and kind = 'account') then
      perform public.lobby_transfer(l.id, me);
    end if;
    cur := public.lobby_current(l.id);
    if cur is not null then seated := public.lobby_put(cur, me, null); end if;
    update public.lobbies set last_at = now() where id = l.id;
    return jsonb_build_object('lobby', l.id, 'match', cur, 'seated', seated, 'created', false,
      'table', jsonb_build_object('id', t.id, 'name', t.name));
  end if;

  m := public.create_lobby(p_mode, p_detail, p_goals_per_set, p_sets_to_win,
         case when t.group_id is not null and public.is_group_member(t.group_id) then t.group_id end,
         p_category, p_rules);
  update public.lobbies set table_id = t.id where id = m.lobby_id;
  if t.model is not null then
    perform public.set_match_table(m.id, t.model, t.model_name);
  end if;
  return jsonb_build_object('lobby', m.lobby_id, 'match', m.id, 'seated', true, 'created', true,
    'table', jsonb_build_object('id', t.id, 'name', t.name));
end;
$function$;

-- Tisch-Status: die Lobby bleibt den Spieltag über offen – ist niemand da und läuft nichts, gilt der Tisch als frei
create or replace function public.table_status(p_table uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare l public.lobbies; m public.matches; st jsonb;
begin
  select * into l from public.lobbies where table_id = p_table and state = 'open';
  if l.id is null or not public.lobby_live(l.id) then
    return jsonb_build_object('state', 'free');
  end if;
  select * into m from public.matches where lobby_id = l.id and state = 'running' order by created_at desc limit 1;
  if m.id is not null then
    st := public.match_state(m.id);
    return jsonb_build_object('state', 'playing', 'since', m.started_at,
      'mode', m.mode, 'gps', m.goals_per_set, 'stw', m.sets_to_win,
      'sets1', st->'sets1', 'sets2', st->'sets2', 'score1', st->'score1', 'score2', st->'score2',
      'team1', (select coalesce(jsonb_agg(p.nickname order by p.nickname), '[]'::jsonb) from public.match_players mp
                  join public.players p on p.id = mp.player_id where mp.match_id = m.id and mp.team = 1),
      'team2', (select coalesce(jsonb_agg(p.nickname order by p.nickname), '[]'::jsonb) from public.match_players mp
                  join public.players p on p.id = mp.player_id where mp.match_id = m.id and mp.team = 2),
      'present', (select count(*) from public.lobby_members lm where lm.lobby_id = l.id and lm.left_at is null and not lm.banned));
  end if;
  if not exists (select 1 from public.lobby_members lm join public.players p on p.id = lm.player_id
                  where lm.lobby_id = l.id and lm.left_at is null and not lm.banned and p.deleted_at is null) then
    return jsonb_build_object('state', 'free');
  end if;
  return jsonb_build_object('state', 'lobby',
    'host', (select nickname from public.players where id = l.host_id),
    'players', (select coalesce(jsonb_agg(p.nickname order by lm.joined_at), '[]'::jsonb)
                  from public.lobby_members lm join public.players p on p.id = lm.player_id
                 where lm.lobby_id = l.id and lm.left_at is null and not lm.banned and p.deleted_at is null));
end;
$$;

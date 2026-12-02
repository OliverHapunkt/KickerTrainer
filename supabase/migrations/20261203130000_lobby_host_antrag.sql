-- Host-Antrag und Lobby-Regeln (v3.34), Entscheidung Oliver 02.12.:
-- * Ein Mitglied mit Konto beantragt „Host übernehmen“. Lehnt der Host nicht binnen 60 s ab, wechselt die Rolle.
--   Auch mitten im Spiel (sonst bliebe ein Spiel hängen, wenn der Host geht); der neue Host zählt weiter.
-- * Host geht bewusst: Rolle sofort an das Konto, das am längsten in der Lobby ist; ist keins da, schließt die Lobby.
-- * Letzter geht: Lobby schließt.
-- * Eine Lobby pro Person: neue Lobby öffnen oder einer anderen beitreten verlässt die alte.

alter table public.lobbies
  add column claim_by uuid references public.players (id) on delete set null,
  add column claim_at timestamptz;

-- Rolle übergeben (intern): Lobby, offenes und laufendes Spiel
create function public.lobby_transfer(p_lobby uuid, p_to uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare cur uuid;
begin
  update public.lobbies set host_id = p_to, claim_by = null, claim_at = null, last_at = now() where id = p_lobby;
  for cur in select id from public.matches where lobby_id = p_lobby and state in ('lobby', 'running') loop
    update public.matches set host_id = p_to, end_req = null, end_req_by = null, end_req_at = null where id = cur;
    update public.match_players set is_host = (player_id = p_to) where match_id = cur;
  end loop;
end;
$$;
revoke execute on function public.lobby_transfer(uuid, uuid) from public, anon, authenticated;

-- Nachfolger: das Konto, das am längsten (anwesend) in der Lobby ist
create function public.lobby_next_host(p_lobby uuid, p_not uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select lm.player_id from public.lobby_members lm join public.players p on p.id = lm.player_id
   where lm.lobby_id = p_lobby and lm.left_at is null and not lm.banned and lm.player_id <> p_not
     and p.kind = 'account' and p.deleted_at is null
   order by lm.joined_at limit 1
$$;
revoke execute on function public.lobby_next_host(uuid, uuid) from public, anon, authenticated;

-- Schließen (intern)
create function public.lobby_shut(p_lobby uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.lobbies set state = 'closed', code = null, closed_at = now(), claim_by = null, claim_at = null where id = p_lobby;
  update public.matches set state = 'cancelled', join_code = null, end_req = null, end_req_by = null, end_req_at = null
   where lobby_id = p_lobby and state = 'lobby';
end;
$$;
revoke execute on function public.lobby_shut(uuid) from public, anon, authenticated;

-- Abgelaufenen Antrag erledigen (intern; bei jedem Blick auf die Lobby)
create function public.lobby_settle(p_lobby uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare l public.lobbies;
begin
  select * into l from public.lobbies where id = p_lobby for update;
  if l.id is null or l.claim_by is null then return; end if;
  if l.state <> 'open' or not exists (select 1 from public.lobby_members where lobby_id = p_lobby and player_id = l.claim_by
                                       and left_at is null and not banned) then
    update public.lobbies set claim_by = null, claim_at = null where id = p_lobby;
  elsif l.claim_at < now() - interval '60 seconds' then
    perform public.lobby_transfer(p_lobby, l.claim_by);
  end if;
end;
$$;
revoke execute on function public.lobby_settle(uuid) from public, anon, authenticated;

-- Gehen (intern): Host gibt ab bzw. Lobby schließt, wenn niemand mehr da ist
create function public.lobby_leave_as(p_lobby uuid, p_who uuid, p_ban boolean)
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
    else perform public.lobby_shut(p_lobby); end if;
  elsif not exists (select 1 from public.lobby_members where lobby_id = p_lobby and left_at is null and not banned) then
    perform public.lobby_shut(p_lobby);
  end if;
end;
$$;
revoke execute on function public.lobby_leave_as(uuid, uuid, boolean) from public, anon, authenticated;

-- Alle anderen offenen Lobbys verlassen (eine Lobby pro Person)
create function public.lobby_leave_others(p_keep uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare me uuid := public.my_player_id(); x uuid;
begin
  for x in select lm.lobby_id from public.lobby_members lm join public.lobbies l on l.id = lm.lobby_id
            where lm.player_id = me and lm.left_at is null and not lm.banned and l.state = 'open'
              and lm.lobby_id is distinct from p_keep loop
    begin
      perform public.lobby_leave_as(x, me, false);
    exception when others then
      null;   -- dort läuft gerade ein Spiel mit mir: bleibt bis nach dem Spiel
    end;
  end loop;
end;
$$;
revoke execute on function public.lobby_leave_others(uuid) from public, anon, authenticated;

-- Gehen / rausnehmen (ersetzt v3.32): der Host darf jetzt auch selbst gehen
create or replace function public.lobby_remove(p_lobby uuid, p_player uuid default null, p_ban boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.my_player_id();
  l  public.lobbies;
  who uuid := coalesce(p_player, me);
begin
  select * into l from public.lobbies where id = p_lobby;
  if l.id is null or not public.is_lobby_member(p_lobby) then
    raise exception 'Lobby nicht gefunden' using errcode = 'P0001';
  end if;
  if who <> me and l.host_id <> me then
    raise exception 'Das entscheidet der Host' using errcode = '42501';
  end if;
  perform public.lobby_leave_as(p_lobby, who, coalesce(p_ban, false) and who <> me);
end;
$$;

-- Host beantragen
create function public.lobby_claim(p_lobby uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare me uuid := public.my_player_id(); l public.lobbies;
begin
  perform public.lobby_settle(p_lobby);
  select * into l from public.lobbies where id = p_lobby for update;
  if l.id is null or not public.is_lobby_member(p_lobby) or not public.lobby_live(p_lobby) then
    raise exception 'Lobby nicht gefunden' using errcode = 'P0001';
  end if;
  if l.host_id = me then return 'host'; end if;
  if not exists (select 1 from public.lobby_members lm join public.players p on p.id = lm.player_id
                  where lm.lobby_id = p_lobby and lm.player_id = me and lm.left_at is null and p.kind = 'account') then
    raise exception 'Host kann nur werden, wer mit Konto in der Lobby ist' using errcode = 'P0001';
  end if;
  if l.claim_by is not null and l.claim_by <> me then
    raise exception 'Jemand anderes hat schon beantragt' using errcode = 'P0001';
  end if;
  if l.claim_by = me then return 'requested'; end if;
  update public.lobbies set claim_by = me, claim_at = now() where id = p_lobby;
  return 'requested';
end;
$$;
revoke execute on function public.lobby_claim(uuid) from public, anon;
grant execute on function public.lobby_claim(uuid) to authenticated;

-- Antworten: Host übergibt oder lehnt ab; der Antragsteller kann zurückziehen
create function public.lobby_claim_answer(p_lobby uuid, p_ok boolean)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare me uuid := public.my_player_id(); l public.lobbies;
begin
  perform public.lobby_settle(p_lobby);
  select * into l from public.lobbies where id = p_lobby for update;
  if l.id is null or l.claim_by is null then return 'none'; end if;
  if me = l.claim_by then
    update public.lobbies set claim_by = null, claim_at = null where id = p_lobby;
    return 'withdrawn';
  end if;
  if me <> l.host_id then
    raise exception 'Das entscheidet der Host' using errcode = '42501';
  end if;
  if coalesce(p_ok, false) then
    perform public.lobby_transfer(p_lobby, l.claim_by);
    return 'done';
  end if;
  update public.lobbies set claim_by = null, claim_at = null where id = p_lobby;
  return 'rejected';
end;
$$;
revoke execute on function public.lobby_claim_answer(uuid, boolean) from public, anon;
grant execute on function public.lobby_claim_answer(uuid, boolean) to authenticated;

-- Freiwillig übergeben: jetzt auch während eines Spiels
create or replace function public.lobby_set_host(p_lobby uuid, p_player uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare l public.lobbies;
begin
  select * into l from public.lobbies where id = p_lobby for update;
  if l.id is null or l.host_id <> public.my_player_id() then
    raise exception 'Das entscheidet der Host' using errcode = '42501';
  end if;
  if not exists (select 1 from public.lobby_members lm join public.players p on p.id = lm.player_id
                  where lm.lobby_id = p_lobby and lm.player_id = p_player and lm.left_at is null
                    and not lm.banned and p.kind = 'account' and p.deleted_at is null) then
    raise exception 'Host kann nur werden, wer mit Konto in der Lobby ist' using errcode = 'P0001';
  end if;
  perform public.lobby_transfer(p_lobby, p_player);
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
  if l.id is null or l.host_id <> public.my_player_id() then
    raise exception 'Das entscheidet der Host' using errcode = '42501';
  end if;
  perform public.lobby_shut(p_lobby);
end;
$$;

-- Ansicht: erledigt fällige Anträge und liefert den offenen Antrag mit
drop function public.lobby_view(uuid);
create function public.lobby_view(p_lobby uuid)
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
    'claim', case when l.claim_by is not null then jsonb_build_object(
        'by', l.claim_by,
        'nickname', (select nickname from public.players where id = l.claim_by),
        'left', greatest(0, 60 - extract(epoch from now() - l.claim_at))::int) end,
    'members', coalesce((select jsonb_agg(jsonb_build_object(
        'player_id', p.id, 'nickname', p.nickname, 'kind', p.kind,
        'present', lm.left_at is null and p.deleted_at is null) order by lm.joined_at)
      from public.lobby_members lm join public.players p on p.id = lm.player_id
      where lm.lobby_id = l.id and not lm.banned), '[]'::jsonb),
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
revoke execute on function public.lobby_view(uuid) from public, anon;
grant execute on function public.lobby_view(uuid) to authenticated;

-- Eine Lobby pro Person: beim Beitreten die alte verlassen
create or replace function public.join_lobby(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.my_player_id();
  l  public.lobbies;
  cur uuid;
  seated boolean := false;
begin
  if me is null then
    raise exception 'Zum Mitspielen wird erst ein Nickname benötigt' using errcode = 'P0001';
  end if;
  select * into l from public.lobbies where code = btrim(coalesce(p_code, '')) and state = 'open';
  if l.id is null then
    return jsonb_build_object('match', public.join_match_by_code(p_code));
  end if;
  if not public.lobby_live(l.id)
     or exists (select 1 from public.lobby_members where lobby_id = l.id and player_id = me and banned) then
    raise exception 'Kein offenes Spiel mit diesem Code' using errcode = 'P0001';
  end if;
  perform public.lobby_leave_others(l.id);
  insert into public.lobby_members (lobby_id, player_id) values (l.id, me)
  on conflict (lobby_id, player_id) do update set left_at = null where public.lobby_members.banned = false;
  cur := public.lobby_current(l.id);
  if cur is not null then seated := public.lobby_put(cur, me, null); end if;
  update public.lobbies set last_at = now() where id = l.id;
  return jsonb_build_object('lobby', l.id, 'match', cur, 'seated', seated);
end;
$$;

-- … und beim Öffnen einer neuen Lobby
create or replace function public.create_lobby(
  p_mode          text,
  p_detail        text,
  p_goals_per_set smallint,
  p_sets_to_win   smallint,
  p_group_id      uuid,
  p_category      text default 'ranked',
  p_rules         jsonb default null
)
returns public.matches
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.my_player_id();
  m  public.matches;
  l  uuid;
begin
  if me is null then
    raise exception 'Zum Spielen wird erst ein Nickname benötigt' using errcode = 'P0001';
  end if;
  if p_mode not in ('single', 'double') or p_detail not in ('simple', 'full') then
    raise exception 'Unbekannte Einstellung' using errcode = 'P0001';
  end if;
  if p_category is null or p_category not in ('casual', 'ranked') then
    raise exception 'Unbekannte Kategorie' using errcode = 'P0001';
  end if;
  if p_group_id is not null and not public.is_group_member(p_group_id) then
    raise exception 'Du bist nicht in dieser Gruppe' using errcode = 'P0001';
  end if;

  perform public.lobby_leave_others(null);

  insert into public.lobbies (host_id, code, group_id) values (me, public.lobby_code(), p_group_id)
  returning id into l;
  insert into public.lobby_members (lobby_id, player_id) values (l, me);

  insert into public.matches
    (host_id, mode, detail, goals_per_set, sets_to_win, group_id, state, join_code, category, lobby_id)
  values
    (me, p_mode, p_detail,
     greatest(1, least(50, coalesce(p_goals_per_set, 5))),
     greatest(1, least(5,  coalesce(p_sets_to_win, 2))),
     p_group_id, 'lobby', (select code from public.lobbies where id = l), p_category, l)
  returning * into m;

  insert into public.match_players (match_id, player_id, team, position, is_host)
  values (m.id, me, 1, case when p_detail = 'full' and p_mode = 'double' then 'off' end, true);

  if p_rules is not null and p_rules <> '{}'::jsonb then
    m := public.update_match_rules(m.id,
      p_win_by  => (p_rules->>'win_by')::smallint,
      p_scope   => p_rules->>'scope',
      p_cap     => (p_rules->>'cap')::smallint,
      p_draw_at => (p_rules->>'draw_at')::smallint);
  end if;

  return m;
end;
$$;

-- Lobby-Abend (v3.32): Eine Lobby läuft den ganzen Abend. Fester Code, Mitglieder kommen und gehen
-- (Bank), die Spiele hängen an der Lobby, eigene Abend-Statistik.
-- Entscheidungen Oliver (02.12.): Lobby lebt bis der Host schließt, sonst 12 h nach dem letzten Spiel;
-- nur der Host stellt zusammen und startet; der Host kann die Rolle übergeben.
-- Zugriff auf lobbies/lobby_members nur über Funktionen (RLS an, keine Regeln).

create table public.lobbies (
  id         uuid primary key default gen_random_uuid(),
  host_id    uuid not null references public.players (id),
  code       text,
  state      text not null default 'open' check (state in ('open', 'closed')),
  group_id   uuid references public.groups (id) on delete set null,
  created_at timestamptz not null default now(),
  last_at    timestamptz not null default now(),
  closed_at  timestamptz,
  constraint lobbies_code_open check (code is null or state = 'open')
);
create unique index lobbies_code_key on public.lobbies (code) where code is not null;

create table public.lobby_members (
  lobby_id  uuid not null references public.lobbies (id) on delete cascade,
  player_id uuid not null references public.players (id) on delete cascade,
  joined_at timestamptz not null default now(),
  left_at   timestamptz,                 -- null = anwesend
  banned    boolean not null default false,
  primary key (lobby_id, player_id)
);
create index lobby_members_player_idx on public.lobby_members (player_id);

alter table public.lobbies enable row level security;
alter table public.lobby_members enable row level security;
revoke all on public.lobbies, public.lobby_members from anon, authenticated;

alter table public.matches
  add column lobby_id uuid references public.lobbies (id) on delete set null;
create index matches_lobby_idx on public.matches (lobby_id) where lobby_id is not null;

-- Hilfsfunktionen --------------------------------------------------------------
create function public.is_lobby_member(p_lobby uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select exists (select 1 from public.lobby_members
                      where lobby_id = p_lobby and player_id = public.my_player_id() and not banned) $$;
revoke execute on function public.is_lobby_member(uuid) from public, anon;
grant execute on function public.is_lobby_member(uuid) to authenticated;

-- Offen und nicht vergessen (12 h nach dem letzten Spiel bzw. der letzten Aktion)
create function public.lobby_live(p_lobby uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.lobbies l
    where l.id = p_lobby and l.state = 'open'
      and greatest(l.last_at,
            coalesce((select max(greatest(m.created_at, coalesce(m.started_at, m.created_at), coalesce(m.finished_at, m.created_at)))
                        from public.matches m where m.lobby_id = l.id), l.last_at)) > now() - interval '12 hours')
$$;
revoke execute on function public.lobby_live(uuid) from public, anon;
grant execute on function public.lobby_live(uuid) to authenticated;

-- Freier 6-stelliger Code (weder in einer Lobby noch an einem alten Spiel vergeben)
create function public.lobby_code()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare c text;
begin
  for i in 1..20 loop
    c := public.gen_code(6, '0123456789');
    if not exists (select 1 from public.lobbies where code = c)
       and not exists (select 1 from public.matches where join_code = c) then
      return c;
    end if;
  end loop;
  raise exception 'Kein freier Code gefunden' using errcode = 'P0001';
end;
$$;
revoke execute on function public.lobby_code() from public, anon, authenticated;

-- Wer in ein Lobby-Spiel kommt, ist Mitglied der Lobby (Beitritt, Gast einsetzen, Folgespiel)
create function public.lobby_member_sync()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare l uuid;
begin
  select lobby_id into l from public.matches where id = new.match_id;
  if l is not null then
    if exists (select 1 from public.lobby_members where lobby_id = l and player_id = new.player_id and banned) then
      raise exception 'Kein offenes Spiel mit diesem Code' using errcode = 'P0001';
    end if;
    insert into public.lobby_members (lobby_id, player_id) values (l, new.player_id)
    on conflict (lobby_id, player_id) do update set left_at = null
      where public.lobby_members.banned = false;
  end if;
  return new;
end;
$$;
create trigger match_players_lobby after insert on public.match_players
  for each row execute function public.lobby_member_sync();

-- Sichtbarkeit: Mitglieder sehen die Spiele und Namen ihrer Lobby (wie bei Gruppen)
create or replace function public.can_see_match(m uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.matches mm
                  where mm.id = m
                    and ( mm.host_id = public.my_player_id()
                       or (mm.group_id is not null and public.is_group_member(mm.group_id))
                       or (mm.lobby_id is not null and public.is_lobby_member(mm.lobby_id))))
      or public.plays_in_match(m)
$$;

create function public.shares_lobby_with(p uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.lobby_members a
                   join public.lobby_members b on b.lobby_id = a.lobby_id
                  where a.player_id = p and b.player_id = public.my_player_id() and not b.banned)
$$;
revoke execute on function public.shares_lobby_with(uuid) from public, anon;
grant execute on function public.shares_lobby_with(uuid) to authenticated;

drop policy matches_select on public.matches;
create policy matches_select on public.matches
  for select to authenticated using (
    host_id = public.my_player_id()
    or (group_id is not null and public.is_group_member(group_id))
    or (lobby_id is not null and public.is_lobby_member(lobby_id))
    or public.plays_in_match(id)
  );

drop policy players_select on public.players;
create policy players_select on public.players
  for select to authenticated using (
    user_id = (select auth.uid())
    or owner_id = public.my_player_id()
    or (group_id is not null and public.is_group_member(group_id))
    or ranking_opt_in
    or public.shares_match_with(id)
    or public.shares_group_with(id)
    or public.shares_lobby_with(id)
  );

-- Lobby anlegen: Lobby mit festem Code und erstes Spiel in einem Zug ----------------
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

  insert into public.lobbies (host_id, code, group_id) values (me, public.lobby_code(), p_group_id)
  returning id into l;
  insert into public.lobby_members (lobby_id, player_id) values (l, me);
  -- Das erste Spiel trägt denselben Code (ältere App-Stände treten über das Spiel bei)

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

-- Aktuelles Spiel der Lobby: das offene (Lobby/läuft), sonst das letzte
create function public.lobby_current(p_lobby uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select id from public.matches where lobby_id = p_lobby and state <> 'cancelled'
   order by (state in ('lobby', 'running')) desc, created_at desc limit 1
$$;
revoke execute on function public.lobby_current(uuid) from public, anon, authenticated;

-- In einen freien Platz setzen (intern)
create function public.lobby_put(p_match uuid, p_player uuid, p_team smallint)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.matches;
  cap int; n int; t smallint := p_team;
begin
  select * into m from public.matches where id = p_match;
  if m.id is null or m.state <> 'lobby' then return false; end if;
  if exists (select 1 from public.match_players where match_id = p_match and player_id = p_player) then return true; end if;
  cap := case when m.mode = 'single' then 1 else 2 end;
  if t is null then
    select case when count(*) filter (where team = 1) <= count(*) filter (where team = 2) then 1 else 2 end
      into t from public.match_players where match_id = p_match;
  end if;
  select count(*) into n from public.match_players where match_id = p_match and team = t;
  if n >= cap then
    t := case when t = 1 then 2 else 1 end;
    select count(*) into n from public.match_players where match_id = p_match and team = t;
    if n >= cap then return false; end if;
  end if;
  insert into public.match_players (match_id, player_id, team, position, is_host)
  values (p_match, p_player, t,
          case when m.detail = 'full' and m.mode = 'double' then
            case when exists (select 1 from public.match_players mp
                               where mp.match_id = p_match and mp.team = t and mp.position = 'off')
                 then 'def' else 'off' end end,
          p_player = m.host_id);
  return true;
end;
$$;
revoke execute on function public.lobby_put(uuid, uuid, smallint) from public, anon, authenticated;

-- Beitreten per Code: Mitglied werden, wenn Platz frei gleich mitspielen, sonst auf die Bank.
-- Ohne passende Lobby: altes Verfahren (Code am Spiel).
create function public.join_lobby(p_code text)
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
  -- Gesperrt oder abgelaufen: dieselbe Meldung wie „gibt es nicht“
  if not public.lobby_live(l.id)
     or exists (select 1 from public.lobby_members where lobby_id = l.id and player_id = me and banned) then
    raise exception 'Kein offenes Spiel mit diesem Code' using errcode = 'P0001';
  end if;
  insert into public.lobby_members (lobby_id, player_id) values (l.id, me)
  on conflict (lobby_id, player_id) do update set left_at = null where public.lobby_members.banned = false;
  cur := public.lobby_current(l.id);
  if cur is not null then seated := public.lobby_put(cur, me, null); end if;
  update public.lobbies set last_at = now() where id = l.id;
  return jsonb_build_object('lobby', l.id, 'match', cur, 'seated', seated);
end;
$$;
revoke execute on function public.join_lobby(text) from public, anon;
grant execute on function public.join_lobby(text) to authenticated;

-- Alles für die Lobby-Ansicht in einem Aufruf
create function public.lobby_view(p_lobby uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  l public.lobbies;
begin
  select * into l from public.lobbies where id = p_lobby;
  if l.id is null or not public.is_lobby_member(p_lobby) then
    raise exception 'Lobby nicht gefunden' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'id', l.id, 'host', l.host_id,
    'open', public.lobby_live(l.id),
    'code', case when public.lobby_live(l.id) then l.code end,
    'current', public.lobby_current(l.id),
    'created_at', l.created_at,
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

-- Meine offene Lobby (für „Zur Lobby“ auf der Startseite)
create function public.my_lobby()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('lobby', l.id, 'match', public.lobby_current(l.id), 'host', l.host_id)
    from public.lobbies l join public.lobby_members lm on lm.lobby_id = l.id
   where lm.player_id = public.my_player_id() and lm.left_at is null and not lm.banned
     and public.lobby_live(l.id)
   order by l.created_at desc limit 1
$$;
revoke execute on function public.my_lobby() from public, anon;
grant execute on function public.my_lobby() to authenticated;

-- Host: Spieler von der Bank in einen Platz setzen
create function public.lobby_seat(p_match uuid, p_player uuid, p_team smallint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare m public.matches;
begin
  select * into m from public.matches where id = p_match;
  if m.id is null or m.lobby_id is null then
    raise exception 'Spiel nicht gefunden' using errcode = 'P0001';
  end if;
  if m.host_id <> public.my_player_id() then
    raise exception 'Das entscheidet der Host' using errcode = '42501';
  end if;
  if m.state <> 'lobby' then
    raise exception 'Das Spiel läuft schon' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.lobby_members where lobby_id = m.lobby_id and player_id = p_player
                  and left_at is null and not banned) then
    raise exception 'Nicht in der Lobby' using errcode = 'P0001';
  end if;
  if not public.lobby_put(p_match, p_player, p_team) then
    raise exception 'Kein Platz frei' using errcode = 'P0001';
  end if;
end;
$$;
revoke execute on function public.lobby_seat(uuid, uuid, smallint) from public, anon;
grant execute on function public.lobby_seat(uuid, uuid, smallint) to authenticated;

-- Gehen: ich selbst (p_player null) oder der Host nimmt jemanden raus (p_ban = sperren)
create function public.lobby_remove(p_lobby uuid, p_player uuid default null, p_ban boolean default false)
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
  select * into l from public.lobbies where id = p_lobby for update;
  if l.id is null or not public.is_lobby_member(p_lobby) then
    raise exception 'Lobby nicht gefunden' using errcode = 'P0001';
  end if;
  if who <> me and l.host_id <> me then
    raise exception 'Das entscheidet der Host' using errcode = '42501';
  end if;
  if who = l.host_id then
    raise exception 'Der Host übergibt erst die Rolle oder schließt die Lobby' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.matches m join public.match_players mp on mp.match_id = m.id
              where m.lobby_id = p_lobby and m.state = 'running' and mp.player_id = who) then
    raise exception 'Spielt gerade – erst nach dem Spiel' using errcode = 'P0001';
  end if;
  delete from public.match_players mp using public.matches m
   where mp.match_id = m.id and m.lobby_id = p_lobby and m.state = 'lobby' and mp.player_id = who;
  update public.lobby_members
     set left_at = now(), banned = (coalesce(p_ban, false) and who <> me)
   where lobby_id = p_lobby and player_id = who;
end;
$$;
revoke execute on function public.lobby_remove(uuid, uuid, boolean) from public, anon;
grant execute on function public.lobby_remove(uuid, uuid, boolean) to authenticated;

-- Neuer Code (z. B. wenn jemand trollt); der alte gilt sofort nicht mehr
create function public.lobby_new_code(p_lobby uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare l public.lobbies; c text;
begin
  select * into l from public.lobbies where id = p_lobby for update;
  if l.id is null or l.host_id <> public.my_player_id() then
    raise exception 'Das entscheidet der Host' using errcode = '42501';
  end if;
  if not public.lobby_live(p_lobby) then
    raise exception 'Die Lobby ist geschlossen' using errcode = 'P0001';
  end if;
  c := public.lobby_code();
  update public.lobbies set code = c, last_at = now() where id = p_lobby;
  update public.matches set join_code = null where lobby_id = p_lobby and join_code is not null;
  return c;
end;
$$;
revoke execute on function public.lobby_new_code(uuid) from public, anon;
grant execute on function public.lobby_new_code(uuid) to authenticated;

-- Host-Rolle übergeben (nur zwischen den Spielen)
create function public.lobby_set_host(p_lobby uuid, p_player uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare l public.lobbies; cur uuid;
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
  if exists (select 1 from public.matches where lobby_id = p_lobby and state = 'running') then
    raise exception 'Erst das laufende Spiel beenden' using errcode = 'P0001';
  end if;
  update public.lobbies set host_id = p_player, last_at = now() where id = p_lobby;
  -- Das offene Spiel gehört ab jetzt dem neuen Host
  for cur in select id from public.matches where lobby_id = p_lobby and state = 'lobby' loop
    update public.matches set host_id = p_player, end_req = null, end_req_by = null, end_req_at = null where id = cur;
    update public.match_players set is_host = (player_id = p_player) where match_id = cur;
  end loop;
end;
$$;
revoke execute on function public.lobby_set_host(uuid, uuid) from public, anon;
grant execute on function public.lobby_set_host(uuid, uuid) to authenticated;

-- Lobby schließen: Code ungültig, offenes Spiel weg. Laufende und gespielte Spiele bleiben.
create function public.lobby_close(p_lobby uuid)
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
  update public.lobbies set state = 'closed', code = null, closed_at = now() where id = p_lobby;
  update public.matches set state = 'cancelled', join_code = null, end_req = null, end_req_by = null, end_req_at = null
   where lobby_id = p_lobby and state = 'lobby';
end;
$$;
revoke execute on function public.lobby_close(uuid) from public, anon;
grant execute on function public.lobby_close(uuid) to authenticated;

-- Nächstes Spiel: jetzt Teil der Lobby. Wer gegangen ist, fällt aus der Aufstellung;
-- ein Spiel ohne Lobby wird damit zur Lobby.
create or replace function public.next_match(p_prev uuid)
returns public.matches
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.my_player_id();
  p  public.matches;
  m  public.matches;
  l  uuid;
  lh uuid;
begin
  select * into p from public.matches where id = p_prev;
  if p.id is null then
    raise exception 'Spiel nicht gefunden' using errcode = 'P0001';
  end if;
  if p.lobby_id is not null then
    select host_id into lh from public.lobbies where id = p.lobby_id;
    if lh <> me then
      raise exception 'Nur der Host startet das nächste Spiel' using errcode = '42501';
    end if;
    if not public.lobby_live(p.lobby_id) then
      raise exception 'Die Lobby ist geschlossen' using errcode = 'P0001';
    end if;
  elsif p.host_id <> me then
    raise exception 'Nur der Host startet das nächste Spiel' using errcode = '42501';
  end if;
  if p.state not in ('finished', 'confirmed', 'disputed') then
    raise exception 'Das Spiel ist noch nicht beendet' using errcode = 'P0001';
  end if;

  -- Doppeltipp oder schon ein offenes Spiel in der Lobby: das zurückgeben
  select * into m from public.matches where prev_match_id = p_prev and state <> 'cancelled';
  if m.id is not null then return m; end if;
  if p.lobby_id is not null then
    select * into m from public.matches where lobby_id = p.lobby_id and state in ('lobby', 'running')
     order by created_at desc limit 1;
    if m.id is not null then return m; end if;
  end if;

  -- Spiel ohne Lobby: jetzt eine anlegen, alle Spieler sind Mitglieder
  l := p.lobby_id;
  if l is null then
    insert into public.lobbies (host_id, code, group_id) values (me, public.lobby_code(), p.group_id)
    returning id into l;
    insert into public.lobby_members (lobby_id, player_id)
    select l, mp.player_id from public.match_players mp join public.players pl on pl.id = mp.player_id
     where mp.match_id = p_prev and pl.deleted_at is null
    on conflict do nothing;
    insert into public.lobby_members (lobby_id, player_id) values (l, me) on conflict do nothing;
    update public.matches set lobby_id = l where id = p_prev;
  end if;

  begin
    insert into public.matches
      (host_id, mode, detail, goals_per_set, sets_to_win, group_id, state, join_code, category,
       win_by, win_by_scope, goal_cap, draw_at, tbl, tbl_name, prev_match_id, lobby_id)
    values
      (me, p.mode, p.detail, p.goals_per_set, p.sets_to_win, p.group_id, 'lobby', null, p.category,
       p.win_by, p.win_by_scope, p.goal_cap, p.draw_at, p.tbl, p.tbl_name, p_prev, l)
    returning * into m;
  exception when unique_violation then
    select * into m from public.matches where prev_match_id = p_prev and state <> 'cancelled';
    return m;
  end;

  -- Dieselbe Aufstellung, soweit noch da
  insert into public.match_players (match_id, player_id, team, position, is_host, device)
  select m.id, mp.player_id, mp.team, mp.position, mp.player_id = me, mp.device
    from public.match_players mp
    join public.players pl on pl.id = mp.player_id
    join public.lobby_members lm on lm.lobby_id = l and lm.player_id = mp.player_id
   where mp.match_id = p_prev and pl.deleted_at is null and lm.left_at is null and not lm.banned;

  update public.lobbies set last_at = now() where id = l;
  return m;
end;
$$;

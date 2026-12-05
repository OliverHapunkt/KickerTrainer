-- v3.50: Tische mit festem QR-Code (Stufe 1)
-- Ein Tisch ist der physische Tisch mit Aufkleber (≠ Tischmodell matches.tbl).
-- Scan …/?t=CODE → table_enter(): offene Lobby am Tisch → beitreten (nie Host), sonst neue Lobby, Scanner ist Host.
-- Tisch-Lobbys gelten schneller als beendet: 30 min ohne Spiel bzw. 3 h ohne Aktivität (lobby_live).
-- Gruppenmitglieder sehen die Tische ihrer Gruppe mit Status (frei, Lobby offen, Spiel läuft) und den Spielern.

create table public.kicker_tables (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(btrim(name)) between 2 and 40),
  code        text not null unique default public.gen_code(8, 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'),
  group_id    uuid references public.groups (id) on delete set null,
  model       text check (model in ('leonhart','bonzini','garlando','roberto','tornado',
                                    'fireball','warrior','rosengart','ullrich','other')),
  model_name  text check (char_length(model_name) <= 40),
  created_by  uuid references public.players (id) on delete set null,
  locked      boolean not null default false,
  created_at  timestamptz not null default now()
);
create index kicker_tables_group_idx on public.kicker_tables (group_id);
create index kicker_tables_owner_idx on public.kicker_tables (created_by);
alter table public.kicker_tables enable row level security;
revoke all on public.kicker_tables from anon, authenticated;   -- nur über die Funktionen unten

alter table public.lobbies add column table_id uuid references public.kicker_tables (id) on delete set null;
create unique index lobbies_table_open_key on public.lobbies (table_id) where table_id is not null and state = 'open';

-- Lebt die Lobby? Normal: 12 h nach der letzten Aktion. Am Tisch: 3 h (Tore zählen als Aktion),
-- und ohne ein einziges begonnenes Spiel nur 30 min – sonst blockiert eine vergessene Lobby den Tisch.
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
          when not exists (select 1 from public.matches m where m.lobby_id = l.id and m.state <> 'lobby' and m.state <> 'cancelled') then
            l.last_at > now() - interval '30 minutes'
          else
            greatest(l.last_at,
              coalesce((select max(greatest(m.created_at, coalesce(m.started_at, m.created_at), coalesce(m.finished_at, m.created_at)))
                          from public.matches m where m.lobby_id = l.id), l.last_at),
              coalesce((select max(g.t) from public.goals g join public.matches m on m.id = g.match_id where m.lobby_id = l.id), l.last_at))
              > now() - interval '3 hours'
          end)
$$;

-- Wer darf den Tisch verwalten: Ersteller oder Owner/Admin seiner Gruppe
create function public.table_manager(p_table uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.kicker_tables t where t.id = p_table
    and (t.created_by = public.my_player_id() or (t.group_id is not null and public.is_group_admin(t.group_id))))
$$;
revoke execute on function public.table_manager(uuid) from public, anon, authenticated;

-- Status eines Tisches (intern): frei / Lobby offen / Spiel läuft, mit Spielern und Stand
create function public.table_status(p_table uuid)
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
  return jsonb_build_object('state', 'lobby',
    'host', (select nickname from public.players where id = l.host_id),
    'players', (select coalesce(jsonb_agg(p.nickname order by lm.joined_at), '[]'::jsonb)
                  from public.lobby_members lm join public.players p on p.id = lm.player_id
                 where lm.lobby_id = l.id and lm.left_at is null and not lm.banned and p.deleted_at is null));
end;
$$;
revoke execute on function public.table_status(uuid) from public, anon, authenticated;

create function public.table_json(t public.kicker_tables)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('id', t.id, 'name', t.name, 'code', t.code, 'group', t.group_id,
    'group_name', (select g.name from public.groups g where g.id = t.group_id),
    'model', t.model, 'model_name', t.model_name, 'locked', t.locked,
    'manage', public.table_manager(t.id), 'mine', t.created_by = public.my_player_id(),
    'status', public.table_status(t.id))
$$;
revoke execute on function public.table_json(public.kicker_tables) from public, anon, authenticated;

-- Tische einer Gruppe (Mitglieder) bzw. ohne Gruppe: die eigenen
create function public.tables_list(p_group uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare me uuid := public.my_player_id();
begin
  if me is null then return '[]'::jsonb; end if;
  if p_group is not null and not public.is_group_member(p_group) then
    raise exception 'Du bist nicht in dieser Gruppe' using errcode = 'P0001';
  end if;
  return coalesce((select jsonb_agg(public.table_json(t) order by lower(t.name))
    from public.kicker_tables t
    where (p_group is not null and t.group_id = p_group)
       or (p_group is null and t.group_id is null and t.created_by = me)), '[]'::jsonb);
end;
$$;
revoke execute on function public.tables_list(uuid) from public, anon;
grant execute on function public.tables_list(uuid) to authenticated;

create function public.table_create(p_name text, p_group uuid default null, p_model text default null, p_model_name text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare me uuid := public.my_player_id(); t public.kicker_tables;
begin
  if me is null or not exists (select 1 from public.players where id = me and kind = 'account') then
    raise exception 'Zum Anlegen eines Tisches brauchst du ein Konto' using errcode = 'P0001';
  end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 2 and 40 then
    raise exception 'Der Name braucht 2 bis 40 Zeichen' using errcode = 'P0001';
  end if;
  if p_group is not null and not public.is_group_member(p_group) then
    raise exception 'Du bist nicht in dieser Gruppe' using errcode = 'P0001';
  end if;
  if (select count(*) from public.kicker_tables where created_by = me) >= 20 then
    raise exception 'Mehr als 20 Tische pro Konto gehen nicht' using errcode = 'P0001';
  end if;
  insert into public.kicker_tables (name, group_id, model, model_name, created_by)
  values (btrim(p_name), p_group, p_model,
          case when p_model = 'other' then nullif(left(btrim(coalesce(p_model_name, '')), 40), '') end, me)
  returning * into t;
  return public.table_json(t);
end;
$$;
revoke execute on function public.table_create(text, uuid, text, text) from public, anon;
grant execute on function public.table_create(text, uuid, text, text) to authenticated;

-- Ändern: Name, Gruppe, Modell, Sperre; p_new_code erneuert den Code (alter Aufkleber ungültig)
create function public.table_edit(p_table uuid, p_name text, p_group uuid, p_model text, p_model_name text,
                                  p_locked boolean, p_new_code boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare t public.kicker_tables;
begin
  select * into t from public.kicker_tables where id = p_table for update;
  if t.id is null or not public.table_manager(p_table) then
    raise exception 'Diesen Tisch kannst du nicht ändern' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 2 and 40 then
    raise exception 'Der Name braucht 2 bis 40 Zeichen' using errcode = 'P0001';
  end if;
  if p_group is distinct from t.group_id and p_group is not null and not public.is_group_member(p_group) then
    raise exception 'Du bist nicht in dieser Gruppe' using errcode = 'P0001';
  end if;
  update public.kicker_tables set
    name = btrim(p_name), group_id = p_group, model = p_model,
    model_name = case when p_model = 'other' then nullif(left(btrim(coalesce(p_model_name, '')), 40), '') end,
    locked = coalesce(p_locked, false),
    code = case when p_new_code then public.gen_code(8, 'ABCDEFGHJKMNPQRSTUVWXYZ23456789') else code end
  where id = p_table returning * into t;
  return public.table_json(t);
end;
$$;
revoke execute on function public.table_edit(uuid, text, uuid, text, text, boolean, boolean) from public, anon;
grant execute on function public.table_edit(uuid, text, uuid, text, text, boolean, boolean) to authenticated;

create function public.table_delete(p_table uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare l uuid;
begin
  if not public.table_manager(p_table) then
    raise exception 'Diesen Tisch kannst du nicht löschen' using errcode = '42501';
  end if;
  for l in select id from public.lobbies where table_id = p_table and state = 'open' loop
    perform public.lobby_shut(l);   -- laufende Spiele bleiben, nur die Lobby schließt
  end loop;
  delete from public.kicker_tables where id = p_table;
end;
$$;
revoke execute on function public.table_delete(uuid) from public, anon;
grant execute on function public.table_delete(uuid) to authenticated;

-- Scan: offene Lobby → beitreten, sonst anlegen (Scanner = Host). Atomar über die Zeilensperre am Tisch.
create function public.table_enter(
  p_code          text,
  p_mode          text default 'double',
  p_detail        text default 'simple',
  p_goals_per_set smallint default 5,
  p_sets_to_win   smallint default 2,
  p_category      text default 'ranked',
  p_rules         jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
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
    raise exception 'Diesen Tisch gibt es nicht (mehr). Der Code wurde vielleicht erneuert.' using errcode = 'P0001';
  end if;
  if t.locked then
    raise exception 'Dieser Tisch ist gerade gesperrt' using errcode = 'P0001';
  end if;

  select * into l from public.lobbies where table_id = t.id and state = 'open';
  if l.id is not null and not public.lobby_live(l.id) then
    perform public.lobby_shut(l.id);
    l := null;
  end if;

  if l.id is not null then
    if exists (select 1 from public.lobby_members where lobby_id = l.id and player_id = me and banned) then
      raise exception 'Der Host hat dich aus dieser Lobby genommen' using errcode = 'P0001';
    end if;
    perform public.lobby_leave_others(l.id);
    insert into public.lobby_members (lobby_id, player_id) values (l.id, me)
    on conflict (lobby_id, player_id) do update set left_at = null where public.lobby_members.banned = false;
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
$$;
revoke execute on function public.table_enter(text, text, text, smallint, smallint, text, jsonb) from public, anon;
grant execute on function public.table_enter(text, text, text, smallint, smallint, text, jsonb) to authenticated;

-- lobby_view: zusätzlich der Tisch (Name), sonst wie 20261204180000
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

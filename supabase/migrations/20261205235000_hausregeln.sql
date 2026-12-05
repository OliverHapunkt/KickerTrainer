-- v3.53: Hausregeln je Tisch. Wer den Tisch verwaltet, legt Modus, Satzziel, Gewinnsätze, Wertung und Regeln fest;
-- jede neue Lobby, die per Scan an diesem Tisch entsteht, startet damit (der Host kann sie in der Lobby noch ändern).
alter table public.kicker_tables add column house jsonb;

create or replace function public.table_json(t public.kicker_tables)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('id', t.id, 'name', t.name, 'code', t.code, 'group', t.group_id,
    'group_name', (select g.name from public.groups g where g.id = t.group_id),
    'model', t.model, 'model_name', t.model_name, 'locked', t.locked, 'house', t.house,
    'manage', public.table_manager(t.id), 'mine', t.created_by = public.my_player_id(),
    'status', public.table_status(t.id))
$$;

create or replace function public.table_enter(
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
  -- Hausregeln des Tisches gehen vor den eigenen Einstellungen des Scanners (v3.53)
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

-- Hausregeln setzen (null = keine). Geprüft wird, indem probeweise eine Lobby damit angelegt und sofort zurückgerollt wird:
-- so gelten exakt die Regeln von create_lobby, ohne sie hier ein zweites Mal aufzuschreiben.
create function public.table_set_house(p_table uuid, p_house jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare t public.kicker_tables; h jsonb;
begin
  select * into t from public.kicker_tables where id = p_table for update;
  if t.id is null or not public.table_manager(p_table) then
    raise exception 'Diesen Tisch kannst du nicht ändern' using errcode = '42501';
  end if;
  if p_house is not null then
    h := jsonb_build_object('mode', p_house->>'mode', 'detail', coalesce(p_house->>'detail', 'simple'),
      'gps', (p_house->>'gps')::int, 'stw', (p_house->>'stw')::int, 'cat', coalesce(p_house->>'cat', 'ranked'),
      'rules', jsonb_build_object('win_by', p_house->'rules'->'win_by', 'scope', p_house->'rules'->'scope',
                                  'cap', p_house->'rules'->'cap', 'draw_at', p_house->'rules'->'draw_at'));
    if h->>'mode' not in ('single', 'double') or (h->>'gps') is null or (h->>'stw') is null then
      raise exception 'Hausregeln unvollständig' using errcode = 'P0001';
    end if;
    -- create_lobby klemmt Satzziel und Gewinnsätze still ein; hier lieber klar ablehnen
    if (h->>'gps')::int not between 1 and 50 or (h->>'stw')::int not between 1 and 5
       or h->>'cat' not in ('ranked', 'casual') or h->>'detail' not in ('simple', 'full') then
      raise exception 'Diese Regeln gehen nicht: Satzziel 1–50, Gewinnsätze 1–5' using errcode = 'P0001';
    end if;
    begin
      perform public.create_lobby(h->>'mode', h->>'detail', (h->>'gps')::smallint, (h->>'stw')::smallint, null, h->>'cat', h->'rules');
      raise exception using errcode = 'KTPRB';
    exception
      when sqlstate 'KTPRB' then null;   -- Probe gelungen, alles zurückgerollt
      when others then raise exception 'Diese Regeln gehen nicht: %', sqlerrm using errcode = 'P0001';
    end;
  end if;
  update public.kicker_tables set house = h where id = p_table returning * into t;
  return public.table_json(t);
end;
$$;
revoke execute on function public.table_set_house(uuid, jsonb) from public, anon;
grant execute on function public.table_set_house(uuid, jsonb) to authenticated;

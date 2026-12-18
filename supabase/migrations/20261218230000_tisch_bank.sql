-- v3.86 (18.12.2026, Oliver): Wer am Tisch in eine bestehende Lobby scannt oder mit Code beitritt, sitzt zuerst auf der Bank und wählt Team und Position selbst.
-- (sonst landet er zufällig in einem Team und muss den falsch gesetzten Partner rausschmeißen). Sonst unverändert gegenüber 20261210210000_spieltag.sql.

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
    -- v3.86: nicht automatisch setzen, der Neue wählt auf der Bank selbst (seated bleibt false)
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


-- Beitritt per Lobby-Code: auf Wunsch (p_bank) ebenfalls erst auf die Bank (v3.86). Ohne p_bank wie bisher.
drop function if exists public.join_lobby(text);
create function public.join_lobby(p_code text, p_bank boolean default false)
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
  if cur is not null and not coalesce(p_bank, false) then seated := public.lobby_put(cur, me, null); end if;
  update public.lobbies set last_at = now() where id = l.id;
  return jsonb_build_object('lobby', l.id, 'match', cur, 'seated', seated);
end;
$$;
revoke execute on function public.join_lobby(text, boolean) from public, anon;
grant execute on function public.join_lobby(text, boolean) to authenticated;

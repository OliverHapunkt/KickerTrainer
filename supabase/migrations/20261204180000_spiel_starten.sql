-- „Spiel starten“ = Lobby (v3.47)
--
-- Entscheidung Oliver (04.12.): Der Reiter „Spiel“ hat nur noch „Spiel starten“ und „Spiel beitreten“.
-- „Spiel starten“ öffnet sofort eine Lobby; Modus, Regeln, Art, Tisch – und jetzt auch die Gruppe –
-- stellt der Host in der Lobby ein. Die App merkt sich die zuletzt benutzten Einstellungen.
-- Ohne Netz bleibt das direkte Spiel nur mit Gästen (wird später hochgeladen).

-- Gruppe der Lobby ändern (nur Host, nur eigene Gruppen; null = keine Gruppe).
-- Gilt für die Lobby und das offene Spiel; Folgespiele übernehmen sie (next_match kopiert group_id).
create function public.lobby_set_group(p_lobby uuid, p_group uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare l public.lobbies;
begin
  select * into l from public.lobbies where id = p_lobby for update;
  if l.id is null or not public.is_lobby_member(p_lobby) then
    raise exception 'Lobby nicht gefunden' using errcode = 'P0001';
  end if;
  if l.host_id <> public.my_player_id() then
    raise exception 'Das entscheidet der Host' using errcode = '42501';
  end if;
  if p_group is not null and not public.is_group_member(p_group) then
    raise exception 'Du bist in dieser Gruppe nicht Mitglied' using errcode = '42501';
  end if;
  update public.lobbies set group_id = p_group where id = p_lobby;
  update public.matches set group_id = p_group where lobby_id = p_lobby and state = 'lobby';
  return jsonb_build_object('group', p_group);
end;
$$;
revoke execute on function public.lobby_set_group(uuid, uuid) from public, anon;
grant execute on function public.lobby_set_group(uuid, uuid) to authenticated;

-- lobby_view: zusätzlich Gruppe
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

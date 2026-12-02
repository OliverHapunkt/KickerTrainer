-- Nächstes Spiel: Die Lobby bleibt bestehen. Aus einem beendeten Spiel entsteht mit einem Tipp
-- eine neue Lobby mit denselben Spielern, Teams, Regeln, Tisch und Gruppe. Der Host tauscht dort
-- wie gewohnt Plätze (entfernen, Gast einsetzen, neuer Spieler per Code, Team/Position).

alter table public.matches
  add column prev_match_id uuid references public.matches (id) on delete set null;

-- Höchstens ein offenes Folgespiel je Spiel (abgebrochene zählen nicht)
create unique index matches_prev_key on public.matches (prev_match_id)
  where prev_match_id is not null and state <> 'cancelled';

create function public.next_match(p_prev uuid)
returns public.matches
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.my_player_id();
  p  public.matches;
  m  public.matches;
begin
  select * into p from public.matches where id = p_prev;
  if p.id is null then
    raise exception 'Spiel nicht gefunden' using errcode = 'P0001';
  end if;
  if p.host_id <> me then
    raise exception 'Nur der Host startet das nächste Spiel' using errcode = '42501';
  end if;
  if p.state not in ('finished', 'confirmed', 'disputed') then
    raise exception 'Das Spiel ist noch nicht beendet' using errcode = 'P0001';
  end if;

  -- Doppeltipp oder zweites Gerät: das vorhandene Folgespiel zurückgeben
  select * into m from public.matches where prev_match_id = p_prev and state <> 'cancelled';
  if m.id is not null then
    return m;
  end if;

  for i in 1..5 loop
    begin
      insert into public.matches
        (host_id, mode, detail, goals_per_set, sets_to_win, group_id, state, join_code, category,
         win_by, win_by_scope, goal_cap, draw_at, tbl, tbl_name, prev_match_id)
      values
        (p.host_id, p.mode, p.detail, p.goals_per_set, p.sets_to_win, p.group_id, 'lobby',
         public.gen_code(6, '0123456789'), p.category,
         p.win_by, p.win_by_scope, p.goal_cap, p.draw_at, p.tbl, p.tbl_name, p_prev)
      returning * into m;
      exit;
    exception when unique_violation then
      -- entweder Code gerade vergeben (neu ziehen) oder jemand war schneller
      select * into m from public.matches where prev_match_id = p_prev and state <> 'cancelled';
      if m.id is not null then return m; end if;
      if i = 5 then raise; end if;
    end;
  end loop;

  -- Dieselbe Aufstellung. Gelöschte Konten fallen weg, der Platz ist dann frei.
  insert into public.match_players (match_id, player_id, team, position, is_host, device)
  select m.id, mp.player_id, mp.team, mp.position, mp.is_host, mp.device
    from public.match_players mp
    join public.players pl on pl.id = mp.player_id
   where mp.match_id = p_prev and pl.deleted_at is null;

  return m;
end;
$$;
revoke execute on function public.next_match(uuid) from public, anon;
grant execute on function public.next_match(uuid) to authenticated;

-- Welches Folgespiel hat mein Spiel? (für die anderen Handys in der beendeten Lobby)
create function public.successor_of(p_match uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.id
    from public.matches m
    join public.match_players mp on mp.match_id = m.id and mp.player_id = public.my_player_id()
   where m.prev_match_id = p_match and m.state in ('lobby', 'running')
   limit 1;
$$;
revoke execute on function public.successor_of(uuid) from public, anon;
grant execute on function public.successor_of(uuid) to authenticated;

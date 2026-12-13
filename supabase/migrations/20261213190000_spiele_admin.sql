-- v3.83: Alle Spiele der App im Spielmenü, Admin darf jedes beendete Spiel löschen
-- * games_feed: alle (oder mit p_mine nur meine) beendeten Spiele, neueste zuerst, seitenweise. Namen nur, wenn ich die Person ohnehin sehen darf
--   (wie players_select: ich selbst, meine Gäste, Gruppe, Rangliste, gemeinsames Spiel/Gruppe/Lobby); sonst „Spieler“ bzw. „Gast“.
--   Admin sieht alle Namen. can_open sagt, ob ich die Details öffnen darf.
-- * Admin (public.admins) darf alle Spiele lesen (eigene, zusätzliche Policies) und mit admin_delete_match löschen:
--   jedes beendete Spiel, ohne Zeitlimit und ohne Zustimmung; Elo rechnet per Trigger neu.
--   Ausgenommen: Spiele eines noch laufenden Turniers (dort korrigiert die Leitung).

create function public.feed_name(p uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when public.is_admin() or x.user_id = auth.uid() or x.owner_id = public.my_player_id()
      or (x.group_id is not null and public.is_group_member(x.group_id)) or (x.kind = 'account' and x.ranking_opt_in)
      or public.shares_match_with(x.id) or public.shares_group_with(x.id) or public.shares_lobby_with(x.id)
    then x.nickname
    when x.kind = 'guest' then 'Gast'
    else 'Spieler' end
  from public.players x where x.id = p
$$;

create function public.games_feed(p_before timestamptz default null, p_limit int default 30, p_mine boolean default false) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', m.id, 'mode', m.mode, 'category', m.category, 'state', m.state, 'finished_at', m.finished_at,
           'tbl', m.tbl, 'tbl_name', m.tbl_name, 'tour', m.edition_id is not null,
           'mine', public.plays_in_match(m.id) or m.host_id = public.my_player_id(),
           'can_open', public.is_admin() or public.can_see_match(m.id),
           't1', (select jsonb_agg(public.feed_name(mp.player_id) order by mp.position nulls last, mp.player_id)
                    from public.match_players mp where mp.match_id = m.id and mp.team = 1),
           't2', (select jsonb_agg(public.feed_name(mp.player_id) order by mp.position nulls last, mp.player_id)
                    from public.match_players mp where mp.match_id = m.id and mp.team = 2),
           'sets', (select jsonb_agg(jsonb_build_array(s.score1, s.score2, s.winner_team) order by s.set_no)
                      from public.match_sets s where s.match_id = m.id))
         order by m.finished_at desc, m.id), '[]'::jsonb)
    from (select * from public.matches
           where state in ('finished', 'confirmed', 'disputed') and finished_at is not null
             and (p_before is null or finished_at < p_before)
             and (not coalesce(p_mine, false) or host_id = public.my_player_id() or public.plays_in_match(id))
           order by finished_at desc, id
           limit least(greatest(coalesce(p_limit, 30), 1), 100)) m
$$;

-- Admin liest alles (zusätzliche Policies, die bestehenden bleiben unverändert)
create policy matches_admin_select on public.matches for select to authenticated using (public.is_admin());
create policy mp_admin_select on public.match_players for select to authenticated using (public.is_admin());
create policy ms_admin_select on public.match_sets for select to authenticated using (public.is_admin());
create policy goals_admin_select on public.goals for select to authenticated using (public.is_admin());
create policy players_admin_select on public.players for select to authenticated using (public.is_admin());

create function public.admin_delete_match(p_match uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.matches; st text;
begin
  if not public.is_admin() then raise exception 'Nur für Admins' using errcode = '42501'; end if;
  select * into m from public.matches where id = p_match for update;
  if m.id is null then raise exception 'Spiel nicht gefunden' using errcode = 'P0001'; end if;
  if m.state not in ('finished', 'confirmed', 'disputed') then
    raise exception 'Löschen geht nur bei beendeten Spielen' using errcode = 'P0001';
  end if;
  if m.edition_id is not null then
    select state into st from public.tournament_editions where id = m.edition_id;
    if st in ('open', 'prelim', 'ko') then
      raise exception 'Das Turnier läuft noch – Ergebnisse korrigiert die Turnierleitung' using errcode = 'P0001';
    end if;
    perform set_config('kt.tour', '1', true);
  end if;
  delete from public.matches where id = p_match;   -- Tore, Sätze, Bestätigungen per Kaskade; Elo per Trigger
end $$;

revoke execute on function public.feed_name(uuid) from public, anon, authenticated;
revoke execute on function public.games_feed(timestamptz, int, boolean) from public, anon;
grant execute on function public.games_feed(timestamptz, int, boolean) to authenticated;
revoke execute on function public.admin_delete_match(uuid) from public, anon;
grant execute on function public.admin_delete_match(uuid) to authenticated;

-- Spielerprofile (v3.42)
--
-- Wer ein Profil sieht, entscheidet die Person selbst über players.profile_vis:
--   'mates'   (Standard) Mitspieler, Mitglieder gemeinsamer Gruppen und Lobbys
--   'private' nur ich selbst
-- „Öffentlich“ für alle Konten kommt später (braucht den fertigen rechtlichen Rahmen).
--
-- player_profile() liefert nur fertige Zahlen. Fremde Spiele-Tabellen bleiben gesperrt:
-- das Profil verrät weder einzelne Spiele noch Mitspieler, nur Wertung, Verlauf und Torverteilung.
-- Gäste und gelöschte Konten haben kein Profil. Es zählen nur bestätigte Spiele.

alter table public.players
  add column profile_vis text not null default 'mates' check (profile_vis in ('private', 'mates'));

create function public.player_profile(p_player uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := public.my_player_id();
  pl public.players%rowtype;
  j jsonb;
begin
  if me is null then raise exception 'Kein Spielerprofil' using errcode = '28000'; end if;
  select * into pl from public.players where id = p_player;
  if not found or pl.kind <> 'account' or pl.deleted_at is not null then
    raise exception 'Kein Profil' using errcode = 'P0002';
  end if;
  if pl.id <> me and not (
       pl.profile_vis = 'mates'
       and (public.shares_match_with(pl.id) or public.shares_group_with(pl.id) or public.shares_lobby_with(pl.id))
     ) then
    raise exception 'Profil nicht sichtbar' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'id', pl.id,
    'nick', pl.nickname,
    'me', pl.id = me,
    'vis', pl.profile_vis,
    'ratings', coalesce((
      select jsonb_object_agg(r.kind, jsonb_build_object(
               'rating', round(r.rating)::int, 'games', r.games, 'wins', r.wins, 'draws', r.draws))
        from public.ratings r where r.player_id = pl.id), '{}'::jsonb),
    'since', (select min(m.finished_at)
                from public.match_players mp join public.matches m on m.id = mp.match_id
               where mp.player_id = pl.id and m.state = 'confirmed'),
    'history', coalesce((
      select jsonb_agg(jsonb_build_array(h.kind, round(h.after)::int, h.at) order by h.at)
        from (select kind, after, at from public.rating_history
               where player_id = pl.id order by at desc limit 40) h), '[]'::jsonb),
    'goals', jsonb_build_object(
      'off', (select count(*) from public.goals g join public.matches m on m.id = g.match_id
               where g.scorer_id = pl.id and m.state = 'confirmed' and g.scorer_position = 'off' and not g.own_goal),
      'def', (select count(*) from public.goals g join public.matches m on m.id = g.match_id
               where g.scorer_id = pl.id and m.state = 'confirmed' and g.scorer_position = 'def' and not g.own_goal),
      'own', (select count(*) from public.goals g join public.matches m on m.id = g.match_id
               where g.scorer_id = pl.id and m.state = 'confirmed' and g.own_goal),
      'games', (select count(distinct mp.match_id)
                  from public.match_players mp join public.matches m on m.id = mp.match_id
                 where mp.player_id = pl.id and m.state = 'confirmed' and m.detail = 'full'))
  ) into j;
  return j;
end $$;

revoke execute on function public.player_profile(uuid) from public, anon;
grant execute on function public.player_profile(uuid) to authenticated;

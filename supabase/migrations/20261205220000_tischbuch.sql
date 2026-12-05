-- v3.51: Tischbuch – Auswertung je Tisch (Spiele, Siege, letzte Spiele). Sichtbar für Mitglieder der Tisch-Gruppe
-- (Tisch ohne Gruppe: nur der Ersteller). Gezählt werden Spiele in Lobbys am Tisch (lobbies.table_id).
create function public.table_book(p_table uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := public.my_player_id();
  t  public.kicker_tables;
begin
  select * into t from public.kicker_tables where id = p_table;
  if t.id is null or me is null
     or not (case when t.group_id is not null then public.is_group_member(t.group_id) else t.created_by = me end) then
    raise exception 'Tisch nicht gefunden' using errcode = 'P0001';
  end if;
  return (
    with g as (
      select m.id, m.mode, m.state, coalesce(m.finished_at, m.created_at) as at,
             (select count(*) filter (where s.winner_team = 1) from public.match_sets s where s.match_id = m.id) as w1,
             (select count(*) filter (where s.winner_team = 2) from public.match_sets s where s.match_id = m.id) as w2
        from public.matches m join public.lobbies l on l.id = m.lobby_id
       where l.table_id = t.id and m.state in ('finished', 'confirmed')
    ), gp as (
      select g.*, mp.player_id, mp.team,
             case when g.w1 = g.w2 then null when (g.w1 > g.w2) = (mp.team = 1) then true else false end as won
        from g join public.match_players mp on mp.match_id = g.id
    )
    select jsonb_build_object(
      'games', (select count(*) from g),
      'players', (select count(distinct gp.player_id) from gp join public.players p on p.id = gp.player_id where p.kind = 'account' and p.deleted_at is null),
      'first', (select min(at) from g),
      'top', coalesce((select jsonb_agg(x order by (x->>'wins')::int desc, (x->>'games')::int, x->>'nick') from (
          select jsonb_build_object('id', p.id, 'nick', p.nickname, 'games', count(*), 'wins', count(*) filter (where gp.won)) as x
            from gp join public.players p on p.id = gp.player_id
           where p.kind = 'account' and p.deleted_at is null
           group by p.id, p.nickname order by count(*) filter (where gp.won) desc, count(*), p.nickname limit 5) q), '[]'::jsonb),
      'last', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'at', r.at, 'mode', r.mode, 'w1', r.w1, 'w2', r.w2,
          'team1', (select coalesce(jsonb_agg(p.nickname order by p.nickname), '[]'::jsonb) from public.match_players mp join public.players p on p.id = mp.player_id where mp.match_id = r.id and mp.team = 1),
          'team2', (select coalesce(jsonb_agg(p.nickname order by p.nickname), '[]'::jsonb) from public.match_players mp join public.players p on p.id = mp.player_id where mp.match_id = r.id and mp.team = 2))
          order by r.at desc) from (select * from g order by at desc limit 8) r), '[]'::jsonb)
    )
  );
end;
$$;
revoke execute on function public.table_book(uuid) from public, anon;
grant execute on function public.table_book(uuid) to authenticated;

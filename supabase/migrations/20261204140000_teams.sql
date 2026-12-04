-- Teams (v3.43)
--
-- Ein Team ist eine feste Doppel-Paarung aus zwei Konten. Es entsteht von selbst durch
-- gemeinsame Spiele – es gibt nichts anzulegen. Neu ist nur der Name:
--   - setzbar ab 6 gemeinsam beendeten Doppeln (Wertung und locker; strittige zählen nicht)
--   - jeder der beiden darf ihn setzen oder ändern, ohne Zustimmung; der letzte Stand gilt
--   - höchstens 24 Zeichen; leerer Name löscht ihn
-- Gäste bilden keine Teams (gehören niemandem fest). Team-Elo bleibt team_ratings (nur Wertungsspiele).
-- Stufen (Abzeichen) rechnet die App aus der Spielzahl: 6 Team · 25 Eingespielt · 50 Veteranen · 100 Legenden.

create table public.teams (
  p1         uuid not null references public.players (id),
  p2         uuid not null references public.players (id),
  name       text not null check (char_length(name) between 1 and 24),
  named_by   uuid references public.players (id),
  named_at   timestamptz not null default now(),
  primary key (p1, p2),
  check (p1 < p2)
);
alter table public.teams enable row level security;
-- Sichtbar wie die beiden Spieler (wie team_ratings). Schreiben nur über set_team_name().
create policy teams_select on public.teams for select to authenticated
  using (exists (select 1 from public.players p where p.id = teams.p1)
     and exists (select 1 from public.players p where p.id = teams.p2));
revoke all on public.teams from anon, authenticated;
grant select on public.teams to authenticated;

-- Gemeinsame Doppel zweier Spieler: Anzahl und Bilanz aus Sicht von a
create function public.team_games(a uuid, b uuid)
returns table (games int, wins int, draws int, last_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  with g as (
    select m.id, x.team,
           (select count(*) from public.match_sets s where s.match_id = m.id and s.winner_team = x.team) as w,
           (select count(*) from public.match_sets s where s.match_id = m.id and s.winner_team in (1, 2) and s.winner_team <> x.team) as l,
           coalesce(m.finished_at, m.started_at) as at
      from public.matches m
      join public.match_players x on x.match_id = m.id and x.player_id = a
      join public.match_players y on y.match_id = m.id and y.player_id = b and y.team = x.team
     where m.mode = 'double' and m.state in ('finished', 'confirmed')
  )
  select count(*)::int, count(*) filter (where w > l)::int, count(*) filter (where w = l)::int, max(at) from g
$$;
revoke execute on function public.team_games(uuid, uuid) from public, anon, authenticated;

-- Meine Teams: jeder Konto-Partner mit mindestens einem gemeinsamen beendeten Doppel
create function public.my_teams()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare me uuid := public.my_player_id();
begin
  if me is null then raise exception 'Kein Spielerprofil' using errcode = '28000'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'partner', p.id, 'nick', p.nickname,
             'games', tg.games, 'wins', tg.wins, 'draws', tg.draws, 'last', tg.last_at,
             'name', t.name, 'named_by', nb.nickname, 'named_at', t.named_at,
             'rating', round(tr.rating)::int, 'rgames', tr.games)
           order by tg.games desc, tg.last_at desc)
      from (select distinct y.player_id as pid
              from public.match_players x
              join public.matches m on m.id = x.match_id and m.mode = 'double' and m.state in ('finished', 'confirmed')
              join public.match_players y on y.match_id = x.match_id and y.team = x.team and y.player_id <> me
             where x.player_id = me) c
      join public.players p on p.id = c.pid and p.kind = 'account' and p.deleted_at is null
      cross join lateral public.team_games(me, p.id) tg
      left join public.teams t on t.p1 = least(me, p.id) and t.p2 = greatest(me, p.id)
      left join public.players nb on nb.id = t.named_by
      left join public.team_ratings tr on tr.p1 = least(me, p.id) and tr.p2 = greatest(me, p.id)
     where tg.games > 0), '[]'::jsonb);
end;
$$;
revoke execute on function public.my_teams() from public, anon;
grant execute on function public.my_teams() to authenticated;

-- Namen setzen/ändern/löschen
create function public.set_team_name(p_partner uuid, p_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.my_player_id();
  pa public.players%rowtype;
  n int;
  nm text := btrim(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]]', '', 'g'));
begin
  if me is null then raise exception 'Kein Spielerprofil' using errcode = '28000'; end if;
  select * into pa from public.players where id = p_partner;
  if not found or pa.id = me or pa.kind <> 'account' or pa.deleted_at is not null then
    raise exception 'Teams gibt es nur mit einem anderen Konto' using errcode = 'P0002';
  end if;
  select games into n from public.team_games(me, pa.id);
  if n < 6 then
    raise exception 'Einen Teamnamen gibt es ab 6 gemeinsamen Spielen (bisher %)', n using errcode = 'P0001';
  end if;
  if char_length(nm) > 24 then
    raise exception 'Höchstens 24 Zeichen' using errcode = '22023';
  end if;
  if nm = '' then
    delete from public.teams where p1 = least(me, pa.id) and p2 = greatest(me, pa.id);
    return jsonb_build_object('name', null);
  end if;
  insert into public.teams (p1, p2, name, named_by, named_at)
  values (least(me, pa.id), greatest(me, pa.id), nm, me, now())
  on conflict (p1, p2) do update set name = excluded.name, named_by = excluded.named_by, named_at = excluded.named_at;
  return jsonb_build_object('name', nm);
end;
$$;
revoke execute on function public.set_team_name(uuid, text) from public, anon;
grant execute on function public.set_team_name(uuid, text) to authenticated;

-- Ranglisten: Paarungen mit Teamnamen (Feld tname, sonst null)
create or replace function public.leaderboard(p_kind text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_kind in ('single', 'double') then coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'nick', p.nickname,
               'rating', round(r.rating)::int, 'games', r.games, 'wins', r.wins, 'draws', r.draws,
               'me', p.id = public.my_player_id()) order by r.rating desc, p.nickname)
        from public.ratings r join public.players p on p.id = r.player_id
       where r.kind = p_kind and r.games >= 10
         and p.kind = 'account' and p.ranking_opt_in and p.deleted_at is null), '[]'::jsonb)
    when p_kind = 'team' then coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id || '+' || b.id,
               'nick', a.nickname || ' & ' || b.nickname, 'tname', tm.name,
               'rating', round(t.rating)::int, 'games', t.games, 'wins', t.wins, 'draws', t.draws,
               'me', public.my_player_id() in (a.id, b.id)) order by t.rating desc)
        from public.team_ratings t
        join public.players a on a.id = t.p1 join public.players b on b.id = t.p2
        left join public.teams tm on tm.p1 = t.p1 and tm.p2 = t.p2
       where t.games >= 10
         and a.kind = 'account' and a.ranking_opt_in and a.deleted_at is null
         and b.kind = 'account' and b.ranking_opt_in and b.deleted_at is null), '[]'::jsonb)
  end
$$;

create or replace function public.group_leaderboard(p_group uuid, p_kind text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_group_member(p_group) then
    raise exception 'Du bist in dieser Gruppe nicht Mitglied' using errcode = '42501';
  end if;
  if p_kind in ('single', 'double') then
    return coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'nick', p.nickname,
               'rating', round(r.rating)::int, 'games', r.games, 'wins', r.wins, 'draws', r.draws,
               'me', p.id = public.my_player_id()) order by r.rating desc, p.nickname)
        from public.ratings r
        join public.players p on p.id = r.player_id
        join public.group_members gm on gm.player_id = p.id and gm.group_id = p_group
       where r.kind = p_kind and r.games >= 1 and p.kind = 'account' and p.deleted_at is null), '[]'::jsonb);
  elsif p_kind = 'team' then
    return coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id || '+' || b.id,
               'nick', a.nickname || ' & ' || b.nickname, 'tname', tm.name,
               'rating', round(t.rating)::int, 'games', t.games, 'wins', t.wins, 'draws', t.draws,
               'me', public.my_player_id() in (a.id, b.id)) order by t.rating desc)
        from public.team_ratings t
        join public.players a on a.id = t.p1 join public.players b on b.id = t.p2
        left join public.teams tm on tm.p1 = t.p1 and tm.p2 = t.p2
       where t.games >= 1
         and a.kind = 'account' and a.deleted_at is null
         and b.kind = 'account' and b.deleted_at is null
         and exists (select 1 from public.group_members x where x.group_id = p_group and x.player_id = a.id)
         and exists (select 1 from public.group_members x where x.group_id = p_group and x.player_id = b.id)), '[]'::jsonb);
  end if;
  raise exception 'Unbekannte Wertung' using errcode = 'P0001';
end;
$$;

-- Konto gelöscht (anonymisiert) → Teamnamen weg
create function public.teams_on_player_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.teams where p1 = new.id or p2 = new.id;
  return new;
end;
$$;
create trigger players_teams_delete after update of deleted_at on public.players
  for each row when (new.deleted_at is not null and old.deleted_at is null)
  execute function public.teams_on_player_delete();

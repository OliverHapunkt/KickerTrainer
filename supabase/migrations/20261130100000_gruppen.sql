-- ---------------------------------------------------------------------------
-- Gruppen: Beitritt per Code, Austritt, Ansicht, Gruppen-Rangliste (v3.28)
--
-- Tabellen, Rollen und Zugriffsregeln gibt es seit Paket 4 (groups, group_members,
-- create_group). Neu sind die Funktionen, mit denen man tatsächlich hineinkommt:
--   group_preview(code)  Name und Größe ansehen, ohne beizutreten (für den Dialog
--                        „Dieser Gruppe beitreten?“ – Beitritt heißt: Mitglieder
--                        sehen Nickname, Wertung und Bilanz)
--   join_group(code)     beitreten, wiederholbar
--   leave_group(id)      austreten; der Gründer nicht (Besitz übertragen folgt)
--   my_groups()          meine Gruppen mit Rolle und Größe
--   group_view(id)       Name, Code, Mitglieder, Gäste – nur für Mitglieder
--   group_leaderboard()  Elo der Mitglieder, nur für Mitglieder. Beitritt gilt als
--                        Zustimmung; die allgemeine Rangliste bleibt davon getrennt.
-- import_match nimmt zusätzlich die Gruppe, damit ein Offline-Spiel sie behält.
-- ---------------------------------------------------------------------------

create function public.norm_group_code(p text)
returns text
language sql
immutable
set search_path = ''
as $$ select upper(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9]', '', 'g')) $$;

create function public.group_preview(p_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  g public.groups;
begin
  select * into g from public.groups where invite_code = public.norm_group_code(p_code);
  if g.id is null then
    raise exception 'Keine Gruppe mit diesem Code' using errcode = 'P0001';
  end if;
  return jsonb_build_object('name', g.name,
    'members', (select count(*) from public.group_members gm join public.players p on p.id = gm.player_id
                 where gm.group_id = g.id and p.deleted_at is null),
    'already', public.is_group_member(g.id));
end;
$$;
revoke execute on function public.group_preview(text) from public, anon;
grant execute on function public.group_preview(text) to authenticated;

create function public.join_group(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.my_player_id();
  g  public.groups;
begin
  if me is null then
    raise exception 'Zum Beitreten wird erst ein Nickname benötigt' using errcode = 'P0001';
  end if;
  select * into g from public.groups where invite_code = public.norm_group_code(p_code);
  if g.id is null then
    raise exception 'Keine Gruppe mit diesem Code' using errcode = 'P0001';
  end if;
  insert into public.group_members (group_id, player_id, role, added_by)
  values (g.id, me, 'member', me)
  on conflict (group_id, player_id) do nothing;
  return jsonb_build_object('id', g.id, 'name', g.name);
end;
$$;
revoke execute on function public.join_group(text) from public, anon;
grant execute on function public.join_group(text) to authenticated;

create function public.leave_group(p_group uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me   uuid := public.my_player_id();
  mine public.group_members;
begin
  select * into mine from public.group_members where group_id = p_group and player_id = me;
  if mine.player_id is null then
    raise exception 'Du bist in dieser Gruppe nicht Mitglied' using errcode = 'P0001';
  end if;
  if mine.role = 'owner' then
    raise exception 'Als Gründer kannst du nicht austreten. Du kannst die Gruppe löschen, sobald keine Gäste mehr drin sind'
      using errcode = 'P0001';
  end if;
  delete from public.group_members where group_id = p_group and player_id = me;
end;
$$;
revoke execute on function public.leave_group(uuid) from public, anon;
grant execute on function public.leave_group(uuid) to authenticated;

create function public.my_groups()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'role', mine.role,
           'members', (select count(*) from public.group_members gm join public.players p on p.id = gm.player_id
                        where gm.group_id = g.id and p.deleted_at is null)) order by g.name), '[]'::jsonb)
    from public.group_members mine join public.groups g on g.id = mine.group_id
   where mine.player_id = public.my_player_id()
$$;
revoke execute on function public.my_groups() from public, anon;
grant execute on function public.my_groups() to authenticated;

create function public.group_view(p_group uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  g  public.groups;
  me uuid := public.my_player_id();
begin
  if not public.is_group_member(p_group) then
    raise exception 'Du bist in dieser Gruppe nicht Mitglied' using errcode = '42501';
  end if;
  select * into g from public.groups where id = p_group;
  return jsonb_build_object('id', g.id, 'name', g.name, 'code', g.invite_code,
    'role', (select role from public.group_members where group_id = p_group and player_id = me),
    'members', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'nick', p.nickname, 'role', gm.role,
                  'me', p.id = me)
                  order by (gm.role = 'owner') desc, (gm.role = 'admin') desc, p.nickname)
                from public.group_members gm join public.players p on p.id = gm.player_id
               where gm.group_id = p_group and p.deleted_at is null), '[]'::jsonb),
    'guests', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'nick', p.nickname) order by p.nickname)
                from public.players p
               where p.group_id = p_group and p.kind = 'guest' and p.deleted_at is null), '[]'::jsonb));
end;
$$;
revoke execute on function public.group_view(uuid) from public, anon;
grant execute on function public.group_view(uuid) to authenticated;

create function public.group_leaderboard(p_group uuid, p_kind text)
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
               'nick', a.nickname || ' & ' || b.nickname,
               'rating', round(t.rating)::int, 'games', t.games, 'wins', t.wins, 'draws', t.draws,
               'me', public.my_player_id() in (a.id, b.id)) order by t.rating desc)
        from public.team_ratings t
        join public.players a on a.id = t.p1 join public.players b on b.id = t.p2
       where t.games >= 1
         and a.kind = 'account' and a.deleted_at is null
         and b.kind = 'account' and b.deleted_at is null
         and exists (select 1 from public.group_members x where x.group_id = p_group and x.player_id = a.id)
         and exists (select 1 from public.group_members x where x.group_id = p_group and x.player_id = b.id)), '[]'::jsonb);
  end if;
  raise exception 'Unbekannte Wertung' using errcode = 'P0001';
end;
$$;
revoke execute on function public.group_leaderboard(uuid, text) from public, anon;
grant execute on function public.group_leaderboard(uuid, text) to authenticated;

-- import_match mit Gruppe -----------------------------------------------------
drop function public.import_match(uuid, text, text, smallint, smallint, jsonb, text, jsonb, jsonb, timestamptz);

create function public.import_match(
  p_id            uuid,
  p_mode          text,
  p_detail        text,
  p_goals_per_set smallint,
  p_sets_to_win   smallint,
  p_players       jsonb,
  p_category      text,
  p_rules         jsonb,
  p_goals         jsonb,
  p_started_at    timestamptz default null,
  p_group_id      uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  me     uuid := public.my_player_id();
  m      public.matches;
  g      jsonb;
  t0     timestamptz;
  gt     timestamptz;
  lastt  timestamptz;
begin
  if me is null then
    raise exception 'Zum Spielen wird erst ein Nickname benötigt' using errcode = 'P0001';
  end if;
  if p_id is null then
    raise exception 'Spiel-Nummer fehlt' using errcode = 'P0001';
  end if;
  if p_goals is null or jsonb_typeof(p_goals) <> 'array' then
    raise exception 'Tore fehlen' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_goals) > 1000 then
    raise exception 'Zu viele Tore' using errcode = 'P0001';
  end if;

  -- Zeitangaben vom Gerät nur in vernünftigen Grenzen übernehmen
  t0 := least(now(), greatest(now() - interval '60 days', coalesce(p_started_at, now())));

  select * into m from public.matches where id = p_id;
  if m.id is not null then
    if m.host_id <> me then
      raise exception 'Diese Spiel-Nummer ist schon vergeben' using errcode = 'P0001';
    end if;
    -- Schon hochgeladen (Tore da oder nicht mehr laufend): nichts doppelt eintragen
    if m.state <> 'running'
       or exists (select 1 from public.goals where match_id = p_id) then
      return public.match_state(p_id);
    end if;
    -- Sonst: Anlegen klappte noch online, die Tore kamen offline dazu → einspielen
  else
    perform public.create_match(p_mode, p_detail, p_goals_per_set, p_sets_to_win,
      p_group_id, p_players, p_category, p_rules, p_id);
  end if;

  lastt := t0;
  for g in select value from jsonb_array_elements(p_goals) loop
    perform public.record_goal(p_id, (g->>'team')::smallint,
      nullif(g->>'scorer', '')::uuid, g->>'position', coalesce((g->>'own')::boolean, false));
    -- Zeit des Tors: aufsteigend, nicht vor dem Spielbeginn, nicht in der Zukunft
    gt := least(now(), greatest(lastt, coalesce(to_timestamp((g->>'t')::double precision / 1000), lastt)));
    lastt := gt;
    update public.goals set t = gt
     where match_id = p_id
       and (set_no, seq) = (select set_no, seq from public.goals
                             where match_id = p_id order by set_no desc, seq desc limit 1);
  end loop;

  -- Zeiten von Sätzen und Spiel aus den Toren ableiten
  update public.match_sets s
     set started_at = coalesce((select min(x.t) from public.goals x
                                 where x.match_id = s.match_id and x.set_no = s.set_no), lastt),
         finished_at = case when s.winner_team is not null then
                         (select max(x.t) from public.goals x
                           where x.match_id = s.match_id and x.set_no = s.set_no) end
   where s.match_id = p_id;
  update public.matches
     set started_at = t0, created_at = t0,
         finished_at = case when finished_at is not null then lastt end
   where id = p_id;

  return public.match_state(p_id);
end;
$$;
revoke execute on function public.import_match(uuid, text, text, smallint, smallint, jsonb, text, jsonb, jsonb, timestamptz, uuid) from public, anon;
grant execute on function public.import_match(uuid, text, text, smallint, smallint, jsonb, text, jsonb, jsonb, timestamptz, uuid) to authenticated;

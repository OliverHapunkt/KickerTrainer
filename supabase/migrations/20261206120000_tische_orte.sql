-- v3.57: Tische für Kneipen und Vereine
-- 1. Tischbuch und Zuschauen sieht, wer an dem Tisch gespielt hat (Mitglied einer Lobby am Tisch),
--    dazu wie bisher die Gruppe des Tisches und der Ersteller. Nicht abschaltbar: Wer nicht ins Tischbuch will, scannt nicht.
-- 2. Doppelt angelegte Tische zusammenführen: Lobbys/Spiele wandern mit, der alte Code bleibt als Weiterleitung gültig.
-- 3. Eine Gruppe mit Tischen ist nicht löschbar (wie bei Gästen) – sonst würden ihre Tische still privat.

create table public.kicker_table_codes (
  code       text primary key,
  table_id   uuid not null references public.kicker_tables (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index kicker_table_codes_table_idx on public.kicker_table_codes (table_id);
alter table public.kicker_table_codes enable row level security;
revoke all on public.kicker_table_codes from anon, authenticated;

-- Darf ich den Tisch sehen (Tischbuch, Zuschauen)?
create function public.table_seen(p_table uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.kicker_tables t where t.id = p_table and (
      t.created_by = public.my_player_id()
   or (t.group_id is not null and public.is_group_member(t.group_id))
   or exists (select 1 from public.lobbies l join public.lobby_members lm on lm.lobby_id = l.id
               where l.table_id = t.id and lm.player_id = public.my_player_id() and not lm.banned)))
$$;
revoke execute on function public.table_seen(uuid) from public, anon, authenticated;

-- Tische, an denen ich gespielt habe, die aber weder mir noch meinen Gruppen gehören (neueste zuerst, max. 20)
create function public.tables_played()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare me uuid := public.my_player_id();
begin
  if me is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(public.table_json(t) order by x.last desc)
    from (select l.table_id, max(greatest(l.last_at, lm.joined_at)) as last
            from public.lobbies l join public.lobby_members lm on lm.lobby_id = l.id
           where lm.player_id = me and not lm.banned and l.table_id is not null
           group by l.table_id order by 2 desc limit 20) x
    join public.kicker_tables t on t.id = x.table_id
   where t.created_by is distinct from me
     and not (t.group_id is not null and public.is_group_member(t.group_id))), '[]'::jsonb);
end;
$$;
revoke execute on function public.tables_played() from public, anon;
grant execute on function public.tables_played() to authenticated;

-- Alle Tische, die ich verwalte (Ziel-Auswahl beim Zusammenführen)
create function public.tables_managed()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if public.my_player_id() is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(public.table_json(t) order by lower(t.name))
    from public.kicker_tables t where public.table_manager(t.id)), '[]'::jsonb);
end;
$$;
revoke execute on function public.tables_managed() from public, anon;
grant execute on function public.tables_managed() to authenticated;

-- p_from geht in p_into auf: Lobbys (und damit Spiele und Tischbuch) wandern mit, der Code von p_from führt künftig zu p_into.
-- Name, Gruppe, Modell und Hausregeln von p_into bleiben. Wer beide Tische verwaltet, darf das.
create function public.table_merge(p_from uuid, p_into uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare f public.kicker_tables; i public.kicker_tables; lf uuid; li uuid;
begin
  if p_from is null or p_into is null or p_from = p_into then
    raise exception 'Bitte zwei verschiedene Tische wählen' using errcode = 'P0001';
  end if;
  perform 1 from public.kicker_tables where id in (p_from, p_into) order by id for update;
  select * into f from public.kicker_tables where id = p_from;
  select * into i from public.kicker_tables where id = p_into;
  if f.id is null or i.id is null or not public.table_manager(p_from) or not public.table_manager(p_into) then
    raise exception 'Zusammenführen geht nur mit zwei Tischen, die du verwaltest' using errcode = '42501';
  end if;
  -- Je Tisch nur eine offene Lobby: Ist an beiden eine offen, schließt die des aufgelösten Tisches (laufende Spiele bleiben)
  select id into lf from public.lobbies where table_id = p_from and state = 'open';
  select id into li from public.lobbies where table_id = p_into and state = 'open';
  if lf is not null and li is not null then
    if not public.lobby_live(li) then perform public.lobby_shut(li);
    else perform public.lobby_shut(lf); end if;
  end if;
  update public.lobbies set table_id = p_into where table_id = p_from;
  update public.kicker_table_codes set table_id = p_into where table_id = p_from;
  insert into public.kicker_table_codes (code, table_id) values (f.code, p_into) on conflict (code) do nothing;
  delete from public.kicker_tables where id = p_from;
  return public.table_json(i);
end;
$$;
revoke execute on function public.table_merge(uuid, uuid) from public, anon;
grant execute on function public.table_merge(uuid, uuid) to authenticated;

-- Gruppe mit Gästen oder Tischen nicht löschbar
create or replace function public.guard_group_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from public.players
              where group_id = old.id and deleted_at is null) then
    raise exception 'Die Gruppe hat noch Gäste. Diese zuerst übernehmen oder löschen.'
      using errcode = 'P0001';
  end if;
  if exists (select 1 from public.kicker_tables where group_id = old.id) then
    raise exception 'Die Gruppe hat noch Tische. Diese zuerst einer anderen Gruppe geben oder löschen.'
      using errcode = 'P0001';
  end if;
  return old;
end;
$$;

create or replace function public.table_book(p_table uuid)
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
     or not public.table_seen(t.id) then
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

create or replace function public.table_watch(p_table uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := public.my_player_id();
  t  public.kicker_tables;
  l  public.lobbies;
  m  public.matches;
  live boolean := false;
begin
  select * into t from public.kicker_tables where id = p_table;
  if t.id is null or me is null
     or not public.table_seen(t.id) then
    raise exception 'Tisch nicht gefunden' using errcode = 'P0001';
  end if;
  select * into l from public.lobbies where table_id = t.id and state = 'open';
  if l.id is null or not public.lobby_live(l.id) then
    return jsonb_build_object('table', t.name, 'state', 'free');
  end if;
  select * into m from public.matches where lobby_id = l.id and state = 'running' order by created_at desc limit 1;
  live := m.id is not null;
  if not live then
    select * into m from public.matches where lobby_id = l.id and state in ('finished', 'confirmed', 'disputed')
     order by coalesce(finished_at, created_at) desc limit 1;
  end if;
  if m.id is null then
    return jsonb_build_object('table', t.name, 'state', 'lobby',
      'players', (select coalesce(jsonb_agg(p.nickname order by lm.joined_at), '[]'::jsonb)
                    from public.lobby_members lm join public.players p on p.id = lm.player_id
                   where lm.lobby_id = l.id and lm.left_at is null and not lm.banned and p.deleted_at is null));
  end if;
  return jsonb_build_object('table', t.name, 'state', case when live then 'playing' else 'done' end,
    'match', m.id, 'mode', m.mode, 'detail', m.detail, 'cat', m.category,
    'gps', m.goals_per_set, 'stw', m.sets_to_win, 'win_by', m.win_by, 'scope', m.win_by_scope, 'cap', m.goal_cap, 'draw_at', m.draw_at,
    'started_at', m.started_at, 'finished_at', m.finished_at, 'played_ms', m.played_ms, 'run_since', m.run_since,
    'st', public.match_state(m.id),
    'sets', (select coalesce(jsonb_agg(jsonb_build_array(s.score1, s.score2, s.winner_team) order by s.set_no), '[]'::jsonb)
               from public.match_sets s where s.match_id = m.id),
    'team1', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'nick', p.nickname, 'pos', mp.position) order by mp.position nulls last, p.nickname), '[]'::jsonb)
                from public.match_players mp join public.players p on p.id = mp.player_id where mp.match_id = m.id and mp.team = 1),
    'team2', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'nick', p.nickname, 'pos', mp.position) order by mp.position nulls last, p.nickname), '[]'::jsonb)
                from public.match_players mp join public.players p on p.id = mp.player_id where mp.match_id = m.id and mp.team = 2),
    'goals', case when m.result_only then '[]'::jsonb else
       (select coalesce(jsonb_agg(jsonb_build_object('set', g.set_no, 'team', g.team, 't', g.t, 'own', g.own_goal,
           'nick', case when m.detail = 'full' then (select nickname from public.players where id = g.scorer_id) end,
           'pos', case when m.detail = 'full' then g.scorer_position end) order by g.set_no, g.seq), '[]'::jsonb)
          from public.goals g where g.match_id = m.id) end);
end;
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
  if t.id is null then   -- Code eines zusammengeführten Tisches → weiter zum übernehmenden (v3.57)
    select k.* into t from public.kicker_table_codes a join public.kicker_tables k on k.id = a.table_id
     where a.code = upper(btrim(coalesce(p_code, ''))) for update of k;
  end if;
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

create or replace function public.table_edit(p_table uuid, p_name text, p_group uuid, p_model text, p_model_name text,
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
  if p_new_code then   -- neuer Code: auch alte Aufkleber zusammengeführter Tische gelten nicht mehr (v3.57)
    delete from public.kicker_table_codes where table_id = p_table;
  end if;
  return public.table_json(t);
end;
$$;

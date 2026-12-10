-- ===========================================================================
-- Tischliste mit Nutzung (v3.62.0)
-- Jeder Tisch in der Gruppen-Liste und in „Hier hast du gespielt“ bekommt
-- 'use' = {games, last, wd[7]}: beendete Spiele aus Lobbys am Tisch, zuletzt
-- gespielt, Spiele je Wochentag (Mo..So, Europe/Berlin). Dieselben Spiele wie auf
-- der Tischseite (table_stats), keine Namen – nur Zahlen.
-- ===========================================================================

create or replace function public.table_usage(p_table uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with g as (
    select coalesce(m.finished_at, m.created_at) as at
      from public.matches m join public.lobbies l on l.id = m.lobby_id
     where l.table_id = p_table and m.state in ('finished', 'confirmed')
  )
  select jsonb_build_object(
    'games', (select count(*) from g),
    'last', (select max(at) from g),
    'wd', (select jsonb_agg(coalesce(c.n, 0) order by d.d)
             from generate_series(1, 7) d(d)
             left join (select extract(isodow from at at time zone 'Europe/Berlin')::int as d, count(*)::int as n from g group by 1) c on c.d = d.d))
$$;
revoke execute on function public.table_usage(uuid) from public, anon, authenticated;

create or replace function public.tables_list(p_group uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare me uuid := public.my_player_id();
begin
  if me is null then return '[]'::jsonb; end if;
  if p_group is not null and not public.is_group_member(p_group) then
    raise exception 'Du bist nicht in dieser Gruppe' using errcode = 'P0001';
  end if;
  return coalesce((select jsonb_agg(public.table_json(t) || jsonb_build_object('use', public.table_usage(t.id)) order by lower(t.name))
    from public.kicker_tables t
    where (p_group is not null and t.group_id = p_group)
       or (p_group is null and t.group_id is null and t.created_by = me)), '[]'::jsonb);
end;
$$;

create or replace function public.tables_played()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare me uuid := public.my_player_id();
begin
  if me is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(public.table_json(t) || jsonb_build_object('use', public.table_usage(t.id)) order by x.last desc)
    from (select l.table_id, max(greatest(l.last_at, lm.joined_at)) as last
            from public.lobbies l join public.lobby_members lm on lm.lobby_id = l.id
           where lm.player_id = me and not lm.banned and l.table_id is not null
           group by l.table_id order by 2 desc limit 20) x
    join public.kicker_tables t on t.id = x.table_id
   where t.created_by is distinct from me
     and not (t.group_id is not null and public.is_group_member(t.group_id))), '[]'::jsonb);
end;
$$;

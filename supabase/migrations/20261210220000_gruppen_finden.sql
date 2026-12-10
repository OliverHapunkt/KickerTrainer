-- Gruppen finden (v3.68), Entscheidung Oliver 10.12.:
-- * Opt-in: Ein Admin macht die Gruppe „auffindbar“ (Standard: aus). Sichtbar sind dann nur Name, Ort und Mitgliederzahl.
-- * Beitritt per Anfrage: Ein Admin bestätigt oder lehnt ab. Erst nach der dritten Ablehnung gilt eine Sperre von 7 Tagen.
-- * Nichts Persönliches (Rangliste, Mitglieder, Spiele) ist vor der Bestätigung sichtbar.

alter table public.groups
  add column discoverable boolean not null default false,
  add column place text check (place is null or char_length(btrim(place)) between 2 and 60);

create table public.group_requests (
  group_id    uuid not null references public.groups (id) on delete cascade,
  player_id   uuid not null references public.players (id) on delete cascade,
  created_at  timestamptz not null default now(),
  declined_at timestamptz,
  declines    smallint not null default 0,
  primary key (group_id, player_id)
);
alter table public.group_requests enable row level security;
revoke all on public.group_requests from public, anon, authenticated;

-- Admin schaltet Auffindbarkeit und Ort
create function public.group_set_find(p_group uuid, p_on boolean, p_place text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_place text := nullif(btrim(coalesce(p_place, '')), '');
begin
  if not public.is_group_admin(p_group) then
    raise exception 'Das dürfen nur Gründer und Stellvertreter' using errcode = '42501';
  end if;
  if v_place is not null and char_length(v_place) not between 2 and 60 then
    raise exception 'Der Ort braucht 2 bis 60 Zeichen' using errcode = 'P0001';
  end if;
  update public.groups set discoverable = coalesce(p_on, false), place = v_place, updated_at = now() where id = p_group;
end;
$$;
revoke execute on function public.group_set_find(uuid, boolean, text) from public, anon;
grant execute on function public.group_set_find(uuid, boolean, text) to authenticated;

-- Liste auffindbarer Gruppen (ohne die eigenen). Nie Code, Mitglieder oder Ergebnisse.
create function public.groups_discover(p_q text default null, p_limit integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := public.my_player_id();
  q  text := nullif(btrim(coalesce(p_q, '')), '');
begin
  if me is null then
    raise exception 'Zum Suchen wird erst ein Nickname benötigt' using errcode = 'P0001';
  end if;
  return coalesce((
    select jsonb_agg(s.x order by s.members desc, s.name) from (
      select jsonb_build_object('id', g.id, 'name', g.name, 'place', g.place,
               'members', (select count(*) from public.group_members gm join public.players p on p.id = gm.player_id
                            where gm.group_id = g.id and p.deleted_at is null),
               'requested', exists (select 1 from public.group_requests r where r.group_id = g.id and r.player_id = me and r.declined_at is null),
               'declined', exists (select 1 from public.group_requests r where r.group_id = g.id and r.player_id = me
                                    and r.declines >= 3 and r.declined_at > now() - interval '7 days')) as x,
             (select count(*) from public.group_members gm join public.players p on p.id = gm.player_id
               where gm.group_id = g.id and p.deleted_at is null) as members, g.name
        from public.groups g
       where g.discoverable
         and not public.is_group_member(g.id)
         and (q is null or g.name ilike '%' || replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_') || '%'
              or g.place ilike '%' || replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_') || '%')
       order by 3 desc, g.name
       limit greatest(1, least(coalesce(p_limit, 30), 50))) s
  ), '[]'::jsonb);
end;
$$;
revoke execute on function public.groups_discover(text, integer) from public, anon;
grant execute on function public.groups_discover(text, integer) to authenticated;

-- Anfrage stellen
create function public.group_request(p_group uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.my_player_id();
  r  public.group_requests;
begin
  if me is null or not exists (select 1 from public.players where id = me and kind = 'account') then
    raise exception 'Zum Anfragen wird ein Konto mit Nickname benötigt' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.groups where id = p_group and discoverable) then
    raise exception 'Diese Gruppe nimmt keine Anfragen an' using errcode = 'P0001';
  end if;
  if public.is_group_member(p_group) then
    raise exception 'Du bist schon in dieser Gruppe' using errcode = 'P0001';
  end if;
  select * into r from public.group_requests where group_id = p_group and player_id = me;
  if r.group_id is not null and r.declined_at is null then return 'requested'; end if;
  if r.declines >= 3 and r.declined_at > now() - interval '7 days' then
    raise exception 'Die Gruppe hat deine Anfrage dreimal abgelehnt. Eine neue ist nach 7 Tagen möglich' using errcode = 'P0001';
  end if;
  if (select count(*) from public.group_requests where player_id = me and declined_at is null) >= 5 then
    raise exception 'Du hast schon 5 offene Anfragen. Ziehe eine zurück oder warte auf die Antwort' using errcode = 'P0001';
  end if;
  insert into public.group_requests (group_id, player_id) values (p_group, me)
  on conflict (group_id, player_id) do update set created_at = now(), declined_at = null,
    declines = case when public.group_requests.declines >= 3 then 0 else public.group_requests.declines end;
  return 'requested';
end;
$$;
revoke execute on function public.group_request(uuid) from public, anon;
grant execute on function public.group_request(uuid) to authenticated;

create function public.group_request_cancel(p_group uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.group_requests where group_id = p_group and player_id = public.my_player_id() and declined_at is null
$$;
revoke execute on function public.group_request_cancel(uuid) from public, anon;
grant execute on function public.group_request_cancel(uuid) to authenticated;

-- Admin: offene Anfragen
create function public.group_requests_list(p_group uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_group_admin(p_group) then
    raise exception 'Das dürfen nur Gründer und Stellvertreter' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'nick', p.nickname, 'at', r.created_at) order by r.created_at)
                     from public.group_requests r join public.players p on p.id = r.player_id
                    where r.group_id = p_group and r.declined_at is null and p.deleted_at is null), '[]'::jsonb);
end;
$$;
revoke execute on function public.group_requests_list(uuid) from public, anon;
grant execute on function public.group_requests_list(uuid) to authenticated;

-- Admin: annehmen oder ablehnen
create function public.group_request_answer(p_group uuid, p_player uuid, p_ok boolean)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_group_admin(p_group) then
    raise exception 'Das dürfen nur Gründer und Stellvertreter' using errcode = '42501';
  end if;
  if not exists (select 1 from public.group_requests where group_id = p_group and player_id = p_player and declined_at is null) then
    raise exception 'Die Anfrage gibt es nicht mehr' using errcode = 'P0001';
  end if;
  if coalesce(p_ok, false) then
    insert into public.group_members (group_id, player_id, role, added_by)
    values (p_group, p_player, 'member', public.my_player_id()) on conflict do nothing;
    delete from public.group_requests where group_id = p_group and player_id = p_player;
    return 'accepted';
  end if;
  update public.group_requests set declined_at = now(), declines = declines + 1 where group_id = p_group and player_id = p_player;
  return 'declined';
end;
$$;
revoke execute on function public.group_request_answer(uuid, uuid, boolean) from public, anon;
grant execute on function public.group_request_answer(uuid, uuid, boolean) to authenticated;

-- Ansicht: Auffindbarkeit, Ort und Zahl offener Anfragen (nur für Admins)
create or replace function public.group_view(p_group uuid)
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
    'discoverable', g.discoverable, 'place', g.place,
    'requests', case when public.is_group_admin(p_group) then
        (select count(*) from public.group_requests r join public.players p on p.id = r.player_id
          where r.group_id = p_group and r.declined_at is null and p.deleted_at is null) end,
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

-- Meine Gruppen: offene Anfragen als Zahl (nur Admins)
create or replace function public.my_groups()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'role', mine.role,
           'members', (select count(*) from public.group_members gm join public.players p on p.id = gm.player_id
                        where gm.group_id = g.id and p.deleted_at is null),
           'requests', case when mine.role in ('owner', 'admin') then
              (select count(*) from public.group_requests r join public.players p on p.id = r.player_id
                where r.group_id = g.id and r.declined_at is null and p.deleted_at is null) end) order by g.name), '[]'::jsonb)
    from public.group_members mine join public.groups g on g.id = mine.group_id
   where mine.player_id = public.my_player_id()
$$;

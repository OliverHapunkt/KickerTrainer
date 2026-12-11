-- v3.71: Ort der Gruppe, den ihre Tische übernehmen können.
--
-- In einem Verein stehen oft viele Tische am selben Ort. Der Admin trägt Ortsname, Stadt und Standort einmal an der Gruppe ein
-- (group_set_place); ein Tisch mit place_from_group übernimmt die Werte und folgt späteren Änderungen. Technisch schreiben
-- Trigger die Gruppenwerte in die eigenen Ortsfelder des Tisches – alle Abfragen (Suche, Nähe, Tischseite) bleiben unverändert.
-- Ob ein Tisch öffentlich auffindbar ist (listed), bleibt je Tisch eine eigene Entscheidung.
-- Neue Tische einer Gruppe mit Ort übernehmen ihn von selbst, solange sie keinen eigenen Ort haben.

alter table public.groups
  add column loc_name text check (char_length(loc_name) <= 60),
  add column loc_city text check (char_length(loc_city) <= 60),
  add column loc_lat double precision check (loc_lat between -90 and 90),
  add column loc_lon double precision check (loc_lon between -180 and 180),
  add constraint groups_loc_geo_both check ((loc_lat is null) = (loc_lon is null));

alter table public.kicker_tables add column place_from_group boolean not null default false;

create function public.kt_apply_group_place()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare g public.groups;
begin
  if new.group_id is null then
    new.place_from_group := false;
  else
    select * into g from public.groups where id = new.group_id;
    if not new.place_from_group
       and (tg_op = 'INSERT' or new.group_id is distinct from old.group_id)
       and new.place_name is null and new.place_city is null and new.lat is null
       and (g.loc_name is not null or g.loc_city is not null or g.loc_lat is not null) then
      new.place_from_group := true;
    end if;
    if new.place_from_group then
      new.place_name := g.loc_name; new.place_city := g.loc_city; new.lat := g.loc_lat; new.lon := g.loc_lon;
    end if;
  end if;
  if new.place_name is null and new.place_city is null and new.lat is null then new.listed := false; end if;
  return new;
end;
$$;
revoke execute on function public.kt_apply_group_place() from public, anon, authenticated;
create trigger kicker_tables_group_place before insert or update on public.kicker_tables
  for each row execute function public.kt_apply_group_place();

-- Ändert sich der Ort der Gruppe, ziehen die folgenden Tische nach (ein leeres Update löst den Trigger oben aus)
create function public.kt_group_place_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.kicker_tables set place_from_group = place_from_group where group_id = new.id and place_from_group;
  return null;
end;
$$;
revoke execute on function public.kt_group_place_changed() from public, anon, authenticated;
create trigger groups_loc_changed after update of loc_name, loc_city, loc_lat, loc_lon on public.groups
  for each row execute function public.kt_group_place_changed();

-- Ort der Gruppe setzen (Gründer und Stellvertreter); alles leer löscht ihn. Standort auf ca. 100 m gerundet.
create function public.group_set_place(p_group uuid, p_name text, p_city text, p_lat double precision, p_lon double precision)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  pn text := nullif(btrim(coalesce(p_name, '')), '');
  pc text := nullif(btrim(coalesce(p_city, '')), '');
  g public.groups;
begin
  if not public.is_group_admin(p_group) then
    raise exception 'Das dürfen nur Gründer und Stellvertreter' using errcode = '42501';
  end if;
  if char_length(coalesce(pn, '')) > 60 or char_length(coalesce(pc, '')) > 60 then
    raise exception 'Name und Stadt höchstens 60 Zeichen' using errcode = 'P0001';
  end if;
  if (p_lat is null) <> (p_lon is null) then
    raise exception 'Standort unvollständig' using errcode = 'P0001';
  end if;
  if p_lat is not null and (p_lat not between -90 and 90 or p_lon not between -180 and 180) then
    raise exception 'Standort ungültig' using errcode = 'P0001';
  end if;
  update public.groups set loc_name = pn, loc_city = pc,
         loc_lat = case when p_lat is null then null else round(p_lat::numeric, 3)::double precision end,
         loc_lon = case when p_lon is null then null else round(p_lon::numeric, 3)::double precision end,
         updated_at = now()
   where id = p_group returning * into g;
  -- Tische der Gruppe ohne eigenen Ort übernehmen ihn gleich
  if pn is not null or pc is not null or p_lat is not null then
    update public.kicker_tables set place_from_group = true
     where group_id = p_group and not place_from_group
       and place_name is null and place_city is null and lat is null;
  end if;
  return jsonb_build_object('name', g.loc_name, 'city', g.loc_city, 'lat', g.loc_lat, 'lon', g.loc_lon,
    'tables', (select count(*) from public.kicker_tables where group_id = p_group and place_from_group));
end;
$$;
revoke execute on function public.group_set_place(uuid, text, text, double precision, double precision) from public, anon;
grant execute on function public.group_set_place(uuid, text, text, double precision, double precision) to authenticated;

-- Gruppenansicht: dazu der Ort der Gruppe (für Mitglieder)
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
    'loc', case when g.loc_name is null and g.loc_city is null and g.loc_lat is null then null
                else jsonb_build_object('name', g.loc_name, 'city', g.loc_city, 'lat', g.loc_lat, 'lon', g.loc_lon) end,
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

-- Tisch als JSON: dazu „übernimmt den Ort der Gruppe“ und der Ort der Gruppe (nur für deren Mitglieder)
create or replace function public.table_json(t public.kicker_tables)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('id', t.id, 'name', t.name, 'code', t.code, 'group', t.group_id,
    'group_name', (select g.name from public.groups g where g.id = t.group_id),
    'model', t.model, 'model_name', t.model_name, 'locked', t.locked, 'house', t.house,
    'manage', public.table_manager(t.id), 'mine', t.created_by = public.my_player_id(),
    'status', public.table_status(t.id),
    'place', case when t.place_name is null and t.place_city is null and t.lat is null then null
                  else jsonb_build_object('name', t.place_name, 'city', t.place_city, 'lat', t.lat, 'lon', t.lon) end,
    'listed', t.listed,
    'place_from_group', t.place_from_group,
    'group_loc', (select case when g.loc_name is null and g.loc_city is null and g.loc_lat is null then null
                              else jsonb_build_object('name', g.loc_name, 'city', g.loc_city, 'lat', g.loc_lat, 'lon', g.loc_lon) end
                    from public.groups g where g.id = t.group_id and public.is_group_member(g.id)),
    'serial', t.serial)
$$;

-- Tisch-Ort setzen: neu p_from_group (true = Ort der Gruppe übernehmen, false = eigener Ort, null = unverändert)
drop function public.table_set_place(uuid, text, text, double precision, double precision, text, boolean);
create function public.table_set_place(p_table uuid, p_place_name text, p_place_city text,
                                       p_lat double precision, p_lon double precision, p_serial text,
                                       p_listed boolean default null, p_from_group boolean default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.kicker_tables;
  pn text := nullif(btrim(coalesce(p_place_name, '')), '');
  pc text := nullif(btrim(coalesce(p_place_city, '')), '');
  sn text := nullif(btrim(coalesce(p_serial, '')), '');
  want boolean;
  ffg boolean;
  dup boolean := false;
begin
  select * into t from public.kicker_tables where id = p_table for update;
  if t.id is null or not public.table_manager(p_table) then
    raise exception 'Diesen Tisch kannst du nicht ändern' using errcode = '42501';
  end if;
  if char_length(coalesce(pn, '')) > 60 or char_length(coalesce(pc, '')) > 60 then
    raise exception 'Name und Stadt höchstens 60 Zeichen' using errcode = 'P0001';
  end if;
  if char_length(coalesce(sn, '')) > 40 then
    raise exception 'Seriennummer höchstens 40 Zeichen' using errcode = 'P0001';
  end if;
  if (p_lat is null) <> (p_lon is null) then
    raise exception 'Standort unvollständig' using errcode = 'P0001';
  end if;
  if p_lat is not null and (p_lat not between -90 and 90 or p_lon not between -180 and 180) then
    raise exception 'Standort ungültig' using errcode = 'P0001';
  end if;
  ffg := coalesce(p_from_group, t.place_from_group);
  if p_from_group is true and not exists (select 1 from public.groups g where g.id = t.group_id
       and (g.loc_name is not null or g.loc_city is not null or g.loc_lat is not null)) then
    raise exception 'Die Gruppe hat noch keinen Ort' using errcode = 'P0001';
  end if;
  want := coalesce(p_listed, t.listed);
  -- Der Trigger setzt bei place_from_group die Werte der Gruppe ein und nimmt einen Tisch ohne Ort aus der Liste
  update public.kicker_tables set
    place_name = pn, place_city = pc,
    lat = case when p_lat is null then null else round(p_lat::numeric, 3)::double precision end,
    lon = case when p_lon is null then null else round(p_lon::numeric, 3)::double precision end,
    serial = sn, place_from_group = ffg, listed = want
  where id = p_table returning * into t;
  if p_listed is true and not t.listed then
    raise exception 'Zum Auflisten brauchst du einen Ortsnamen, eine Stadt oder einen Standort' using errcode = 'P0001';
  end if;
  if sn is not null then
    dup := exists (select 1 from public.kicker_tables o
                    where o.id <> t.id and o.serial is not null
                      and lower(regexp_replace(o.serial, '\s', '', 'g')) = lower(regexp_replace(sn, '\s', '', 'g'))
                      and o.model is not distinct from t.model);
  end if;
  return public.table_json(t) || jsonb_build_object('serial_dup', dup);
end;
$$;
revoke execute on function public.table_set_place(uuid, text, text, double precision, double precision, text, boolean, boolean) from public, anon;
grant execute on function public.table_set_place(uuid, text, text, double precision, double precision, text, boolean, boolean) to authenticated;

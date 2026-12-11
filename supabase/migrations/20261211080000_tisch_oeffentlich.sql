-- v3.70: Tische sind nur öffentlich auffindbar, wenn der Verwalter es ausdrücklich einschaltet.
--
-- Bisher galt ein Tisch automatisch als öffentlich, sobald Ortsname, Stadt oder Standort gesetzt war.
-- Jetzt gibt es einen eigenen Schalter (kicker_tables.listed, Standard: aus). Nur Tische mit Schalter erscheinen in
-- „Tische suchen“, „In der Nähe“ und später auf der Karte. Alle bestehenden Tische sind danach nicht gelistet.
-- Koordinaten werden auf 3 Nachkommastellen gerundet (≈ 70–110 m): genau genug für „in der Nähe“ und einen Pin,
-- zu grob für eine Hausadresse. Das gilt für alle gespeicherten Standorte, auch für nicht gelistete Tische.

alter table public.kicker_tables add column listed boolean not null default false;

update public.kicker_tables
   set lat = round(lat::numeric, 3)::double precision,
       lon = round(lon::numeric, 3)::double precision
 where lat is not null;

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
    'serial', t.serial)
$$;

-- Ort, Seriennummer und Auffindbarkeit setzen (Ersteller und Admins der Gruppe).
-- p_listed: true = öffentlich auffindbar, false = nicht, null = unverändert. Ohne Ort kann ein Tisch nicht gelistet sein.
drop function public.table_set_place(uuid, text, text, double precision, double precision, text);
create function public.table_set_place(p_table uuid, p_place_name text, p_place_city text,
                                       p_lat double precision, p_lon double precision, p_serial text,
                                       p_listed boolean default null)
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
  has_place boolean;
  want boolean;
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
  has_place := pn is not null or pc is not null or p_lat is not null;
  want := coalesce(p_listed, t.listed);
  if p_listed is true and not has_place then
    raise exception 'Zum Auflisten brauchst du einen Ortsnamen, eine Stadt oder einen Standort' using errcode = 'P0001';
  end if;
  update public.kicker_tables set
    place_name = pn, place_city = pc,
    lat = case when p_lat is null then null else round(p_lat::numeric, 3)::double precision end,
    lon = case when p_lon is null then null else round(p_lon::numeric, 3)::double precision end,
    serial = sn,
    listed = want and has_place
  where id = p_table returning * into t;
  -- gleiche Seriennummer (Leerzeichen und Groß-/Kleinschreibung egal) an einem anderen Tisch gleichen Modells?
  if sn is not null then
    dup := exists (select 1 from public.kicker_tables o
                    where o.id <> t.id and o.serial is not null
                      and lower(regexp_replace(o.serial, '\s', '', 'g')) = lower(regexp_replace(sn, '\s', '', 'g'))
                      and o.model is not distinct from t.model);
  end if;
  return public.table_json(t) || jsonb_build_object('serial_dup', dup);
end;
$$;
revoke execute on function public.table_set_place(uuid, text, text, double precision, double precision, text, boolean) from public, anon;
grant execute on function public.table_set_place(uuid, text, text, double precision, double precision, text, boolean) to authenticated;

-- Suche: nur gelistete Tische
create or replace function public.tables_search(p_q text default null, p_lat double precision default null,
                                                p_lon double precision default null, p_limit integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := public.my_player_id();
  q text := nullif(btrim(coalesce(p_q, '')), '');
  pat text;
  lim integer := least(greatest(coalesce(p_limit, 30), 1), 50);
begin
  if me is null then return '[]'::jsonb; end if;
  if (p_lat is null) <> (p_lon is null) or p_lat not between -90 and 90 or p_lon not between -180 and 180 then
    raise exception 'Standort ungültig' using errcode = 'P0001';
  end if;
  if q is not null then
    pat := '%' || replace(replace(replace(left(q, 60), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;
  return coalesce((
    select jsonb_agg(r.j order by r.d nulls last, lower(r.nm))
      from (select t.name as nm,
                   case when p_lat is null or t.lat is null then null else
                     round((2 * 6371 * asin(least(1, sqrt(
                       power(sin(radians(t.lat - p_lat) / 2), 2)
                       + cos(radians(p_lat)) * cos(radians(t.lat)) * power(sin(radians(t.lon - p_lon) / 2), 2)))))::numeric, 1) end as d,
                   jsonb_build_object('id', t.id, 'name', t.name, 'model', t.model, 'model_name', t.model_name,
                     'place', jsonb_build_object('name', t.place_name, 'city', t.place_city, 'lat', t.lat, 'lon', t.lon),
                     'state', coalesce(public.table_status(t.id)->>'state', 'free'), 'locked', t.locked,
                     'seen', public.table_seen(t.id),
                     'dist_km', case when p_lat is null or t.lat is null then null else
                       round((2 * 6371 * asin(least(1, sqrt(
                         power(sin(radians(t.lat - p_lat) / 2), 2)
                         + cos(radians(p_lat)) * cos(radians(t.lat)) * power(sin(radians(t.lon - p_lon) / 2), 2)))))::numeric, 1) end) as j
              from public.kicker_tables t
             where t.listed
               and (pat is null or t.name ilike pat or t.place_name ilike pat or t.place_city ilike pat or t.model_name ilike pat)
             order by 2 nulls last, lower(t.name) limit lim) r), '[]'::jsonb);
end;
$$;
revoke execute on function public.tables_search(text, double precision, double precision, integer) from public, anon;
grant execute on function public.tables_search(text, double precision, double precision, integer) to authenticated;

-- Am Tisch einsteigen ohne QR-Code (v3.70): „Tischlobby“ beim Spielstart wählt einen Tisch aus Meine Tische, Nähe oder Suche.
-- Erlaubt sind gelistete Tische sowie Tische, die ich ohnehin sehe (selbst angelegt, Gruppentisch, schon dort gespielt).
-- Alles Weitere (gesperrt, Hausregeln, offene Lobby beitreten oder neue eröffnen) macht table_enter. Der QR-Code bleibt
-- der Weg für nicht gelistete Tische. Der Code selbst verlässt den Server nie.
create function public.table_enter_id(p_table uuid, p_mode text default 'double', p_detail text default 'simple',
                                      p_goals_per_set smallint default 5, p_sets_to_win smallint default 2,
                                      p_category text default 'ranked', p_rules jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare c text;
begin
  select t.code into c from public.kicker_tables t
   where t.id = p_table and (t.listed or public.table_seen(t.id));
  if c is null then
    raise exception 'Diesen Tisch gibt es nicht (mehr).' using errcode = 'P0001';
  end if;
  return public.table_enter(c, p_mode, p_detail, p_goals_per_set, p_sets_to_win, p_category, p_rules);
end;
$$;
revoke execute on function public.table_enter_id(uuid, text, text, smallint, smallint, text, jsonb) from public, anon;
grant execute on function public.table_enter_id(uuid, text, text, smallint, smallint, text, jsonb) to authenticated;

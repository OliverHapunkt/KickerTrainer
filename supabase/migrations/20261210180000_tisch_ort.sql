-- Tisch-Ort und Seriennummer (v3.64)
--
-- Jeder Tisch kann einen Ort bekommen (Name, Stadt, Koordinaten) und eine Seriennummer des echten Tisches.
-- Gedacht für eine spätere Karte: Ein Tisch mit Koordinaten gilt dort als öffentlich; wer keinen Ort einträgt, bleibt privat.
-- Heute sehen den Ort alle, die den Tisch auch sonst sehen (Tischseite, Tischliste). Eine öffentliche Kartenabfrage gibt es noch nicht.
-- Die Seriennummer ist nur ein Hinweis (kein Unique-Schlüssel – Tippfehler, gleiche Nummern bei verschiedenen Herstellern);
-- sie hilft, doppelt angelegte Tische zu erkennen.

alter table public.kicker_tables
  add column place_name text check (char_length(place_name) <= 60),
  add column place_city text check (char_length(place_city) <= 60),
  add column lat double precision check (lat between -90 and 90),
  add column lon double precision check (lon between -180 and 180),
  add column serial text check (char_length(serial) <= 40),
  add constraint kicker_tables_geo_both check ((lat is null) = (lon is null));

-- Tisch als JSON: wie bisher, dazu Ort und Seriennummer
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
    'serial', t.serial)
$$;

-- Ort und Seriennummer setzen (Ersteller und Admins der Gruppe). Leere Werte löschen das Feld.
create function public.table_set_place(p_table uuid, p_place_name text, p_place_city text,
                                       p_lat double precision, p_lon double precision, p_serial text)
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
  update public.kicker_tables set
    place_name = pn, place_city = pc,
    lat = case when p_lat is null then null else round(p_lat::numeric, 5)::double precision end,
    lon = case when p_lon is null then null else round(p_lon::numeric, 5)::double precision end,
    serial = sn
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
revoke execute on function public.table_set_place(uuid, text, text, double precision, double precision, text) from public, anon;
grant execute on function public.table_set_place(uuid, text, text, double precision, double precision, text) to authenticated;

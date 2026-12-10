-- Entdecken (v3.65): Tischübersicht unabhängig von Gruppen und öffentliche Tischsuche
--
-- tables_mine():  alle Tische, die ich sehen darf (selbst angelegt, Tische meiner Gruppen, Tische, an denen ich gespielt habe), mit Nutzung.
-- tables_search(): Tische mit Ort sind öffentlich auffindbar (Entscheidung 10.12.: wer einen Ort einträgt, will gefunden werden).
--   Die Suche liefert NIE den QR-Code, keine Namen von Spielern und keine Statistik – nur Name, Ort, Modell, Status (frei/Lobby/Spiel)
--   und die Entfernung. Mitspielen geht weiter nur über den QR-Code am Tisch.

create function public.tables_mine()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare me uuid := public.my_player_id();
begin
  if me is null then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(x.j order by x.last desc nulls last, lower(x.nm))
      from (select public.table_json(t) || jsonb_build_object('use', public.table_usage(t.id)) as j,
                   t.name as nm,
                   (select max(m.finished_at) from public.matches m join public.lobbies l on l.id = m.lobby_id
                     where l.table_id = t.id and m.state = 'finished') as last
              from public.kicker_tables t
             where public.table_seen(t.id)
             order by 3 desc nulls last limit 100) x), '[]'::jsonb);
end;
$$;
revoke execute on function public.tables_mine() from public, anon;
grant execute on function public.tables_mine() to authenticated;

create function public.tables_search(p_q text default null, p_lat double precision default null,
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
             where (t.place_name is not null or t.place_city is not null or t.lat is not null)
               and (pat is null or t.name ilike pat or t.place_name ilike pat or t.place_city ilike pat or t.model_name ilike pat)
             order by 2 nulls last, lower(t.name) limit lim) r), '[]'::jsonb);
end;
$$;
revoke execute on function public.tables_search(text, double precision, double precision, integer) from public, anon;
grant execute on function public.tables_search(text, double precision, double precision, integer) to authenticated;

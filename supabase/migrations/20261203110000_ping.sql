-- Wachhalten: Der kostenlose Supabase-Plan pausiert ein Projekt nach 7 Tagen ohne Nutzung.
-- Eine GitHub Action ruft zweimal pro Woche ping() auf. Liest nichts, schreibt nichts.
create function public.ping()
returns text
language sql
stable
set search_path = ''
as $$ select 'ok'::text $$;
revoke execute on function public.ping() from public;
grant execute on function public.ping() to anon, authenticated;

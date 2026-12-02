-- Realtime als Türklingel (v3.33): Bei jeder Änderung an Spiel oder Lobby schickt die Datenbank eine
-- leere Nachricht „chg“ an den privaten Kanal match:<id> bzw. lobby:<id>. Die App lädt dann mit den
-- vorhandenen Funktionen neu. Inhalte gehen nicht über den Kanal; wer läuten hört, braucht trotzdem
-- Leserechte. Empfehlung von Supabase: Broadcast aus der Datenbank statt Postgres Changes.
-- Lokal (ohne Schema realtime) bleibt alles ohne Wirkung.

-- Klingeln: nie einen Fehler nach außen geben – ein Tor darf daran nicht scheitern
create function public.rt_ring(p_topic text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_topic is null or to_regprocedure('realtime.send(jsonb,text,text,boolean)') is null then return; end if;
  execute 'select realtime.send($1, $2, $3, true)' using '{}'::jsonb, 'chg', p_topic;
exception when others then
  null;
end;
$$;
revoke execute on function public.rt_ring(text) from public, anon, authenticated;

create function public.rt_ring_match(p_match uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare l uuid;
begin
  if p_match is null then return; end if;
  perform public.rt_ring('match:' || p_match);
  select lobby_id into l from public.matches where id = p_match;
  if l is not null then perform public.rt_ring('lobby:' || l); end if;
end;
$$;
revoke execute on function public.rt_ring_match(uuid) from public, anon, authenticated;

-- Trigger für Tabellen mit match_id
create function public.rt_trg_match_child()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then perform public.rt_ring_match(old.match_id); else perform public.rt_ring_match(new.match_id); end if;
  return null;
end;
$$;

create function public.rt_trg_matches()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.rt_ring('match:' || new.id);
  if new.lobby_id is not null then perform public.rt_ring('lobby:' || new.lobby_id); end if;
  return null;
end;
$$;

create function public.rt_trg_lobby()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'lobbies' then
    perform public.rt_ring('lobby:' || new.id);
  elsif tg_op = 'DELETE' then
    perform public.rt_ring('lobby:' || old.lobby_id);
  else
    perform public.rt_ring('lobby:' || new.lobby_id);
  end if;
  return null;
end;
$$;

create trigger rt_matches after insert or update on public.matches
  for each row execute function public.rt_trg_matches();
create trigger rt_match_sets after insert or update or delete on public.match_sets
  for each row execute function public.rt_trg_match_child();
create trigger rt_goals after insert or delete on public.goals
  for each row execute function public.rt_trg_match_child();
create trigger rt_match_players after insert or update or delete on public.match_players
  for each row execute function public.rt_trg_match_child();
create trigger rt_match_conf after insert or update or delete on public.match_confirmations
  for each row execute function public.rt_trg_match_child();
create trigger rt_lobbies after insert or update on public.lobbies
  for each row execute function public.rt_trg_lobby();
create trigger rt_lobby_members after insert or update or delete on public.lobby_members
  for each row execute function public.rt_trg_lobby();

-- Wer darf welchen Kanal hören? Nur wer das Spiel sieht bzw. in der Lobby ist.
create function public.rt_can(p_topic text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare k text := split_part(coalesce(p_topic, ''), ':', 1); v text := split_part(coalesce(p_topic, ''), ':', 2);
begin
  if v !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;
  if k = 'match' then return public.can_see_match(v::uuid); end if;
  if k = 'lobby' then return public.is_lobby_member(v::uuid); end if;
  return false;
end;
$$;
revoke execute on function public.rt_can(text) from public, anon;
grant execute on function public.rt_can(text) to authenticated;

do $$
begin
  if to_regclass('realtime.messages') is not null then
    execute $p$create policy kt_rt_read on realtime.messages for select to authenticated
      using (realtime.messages.extension = 'broadcast' and public.rt_can(realtime.topic()))$p$;
  end if;
end $$;

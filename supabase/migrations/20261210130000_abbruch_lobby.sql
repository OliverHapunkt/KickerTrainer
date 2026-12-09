-- Fehler 09.12.2026 (Oliver): Nach dem Abbruch eines Lobby-Spiels war die Lobby weg.
-- Ursache: lobby_current() überspringt abgebrochene Spiele. War das abgebrochene Spiel das einzige
-- (oder gab es danach kein offenes), hatte die Lobby kein „aktuelles Spiel“ mehr – my_lobby() lieferte
-- keins, die App zeigte die Lobby nicht mehr an.
-- Lösung: Bricht ein laufendes Lobby-Spiel ab, steht sofort ein neues offenes Spiel bereit –
-- mit denselben Regeln und derselben Aufstellung (außer eine Herausforderung wartet, dann gilt die Schlange).

create function public.lobby_after_cancel(p_prev uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare m uuid; p public.matches; qe uuid;
begin
  m := public.lobby_spawn(p_prev);
  if m is null then return null; end if;
  select * into p from public.matches where id = p_prev;
  select q_entry into qe from public.lobbies where id = p.lobby_id;
  if qe is null then
    -- Gleiche Aufstellung wie im abgebrochenen Spiel (wer noch da ist)
    delete from public.match_players where match_id = m;
    insert into public.match_players (match_id, player_id, team, position, is_host, device)
    select m, mp.player_id, mp.team, mp.position, mp.player_id = (select host_id from public.matches where id = m), mp.device
      from public.match_players mp
      join public.lobby_members lm on lm.lobby_id = p.lobby_id and lm.player_id = mp.player_id
     where mp.match_id = p_prev and lm.left_at is null and not lm.banned;
  end if;
  return m;
end;
$$;
revoke execute on function public.lobby_after_cancel(uuid) from public, anon, authenticated;

create or replace function public.lobby_q_match()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.lobby_id is null or new.state is not distinct from old.state then return null; end if;
  if old.state = 'lobby' and new.state = 'running' then
    delete from public.lobby_queue q where q.lobby_id = new.lobby_id
       and exists (select 1 from public.match_players mp where mp.match_id = new.id and mp.player_id in (q.p1, q.p2));
    update public.lobby_queue set skip_match = null where lobby_id = new.lobby_id and skip_match is not null;
    update public.lobbies set q_entry = null, q_since = null, q_yield = null where id = new.lobby_id;
  elsif old.state = 'running' and new.state = 'cancelled' then
    perform public.lobby_after_cancel(new.id);
  elsif old.state = 'running' and new.state in ('finished', 'confirmed', 'disputed') then
    if exists (select 1 from public.lobby_queue where lobby_id = new.lobby_id and p1 is not null and (need = 1 or p2 is not null)) then
      perform public.lobby_spawn(new.id);
    end if;
  end if;
  return null;
end;
$$;

-- Lobbys, die schon so hängen: abgebrochenes letztes Spiel, kein offenes → neues anlegen
do $$
declare r record;
begin
  for r in
    select distinct on (l.id) l.id as lobby, m.id as match
      from public.lobbies l join public.matches m on m.lobby_id = l.id
     where public.lobby_live(l.id)
       and not exists (select 1 from public.matches x where x.lobby_id = l.id and x.state in ('lobby', 'running'))
     order by l.id, m.created_at desc
  loop
    if (select state from public.matches where id = r.match) = 'cancelled' then
      perform public.lobby_after_cancel(r.match);
    end if;
  end loop;
end $$;

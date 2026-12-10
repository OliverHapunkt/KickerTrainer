-- Lobby ohne Host (v3.66), Entscheidung Oliver 10.12.:
-- * Alle anwesenden Mitglieder mit Konto dürfen dasselbe: Regeln, Ablauf, Gruppe, Tisch, Code, Gäste, Plätze, Start,
--   nächstes Spiel, Lobby schließen, andere herausnehmen (ohne Sperre).
-- * lobbies.host_id / matches.host_id bleiben als „wer zählt“: das Handy, das beide Teams zählt (wichtig für Gäste).
--   Jeder in der Lobby übernimmt das Zählen sofort (lobby_claim), ohne Antrag und ohne Übergabe.
-- * Wer zählt, bestätigt sein Team mit; die Gegenseite bestätigt wie bisher. Korrigieren nach Spielende darf jeder
--   Mitspieler mit Konto (er zählt dann dieses Spiel, rev steigt, die andere Seite bestätigt neu).
-- * Abbrechen und Löschen: immer über die Zustimmung der Gegenseite (host_end = request_end). Ohne Gegenseite mit Konto sofort.
-- * Regeländerungen in der Lobby: Hinweis für alle (lobbies.note_*), kein Popup.
-- * Plätze sperren und „Host spielt mit“ gibt es nicht mehr.

alter table public.lobbies add column if not exists note_by uuid references public.players(id) on delete set null,
  add column if not exists note_text text, add column if not exists note_at timestamptz,
  add column if not exists count_at timestamptz;
alter table public.matches drop constraint matches_end_req_check;
alter table public.matches add constraint matches_end_req_check check (end_req is null or end_req in ('cancel', 'delete', 'reopen'));
update public.lobbies set seats_locked = false, host_plays = true, claim_by = null, claim_at = null
 where seats_locked or not host_plays or claim_by is not null;

create function public.lobby_can(p_lobby uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.lobby_members lm join public.players p on p.id = lm.player_id
                  where lm.lobby_id = p_lobby and lm.player_id = public.my_player_id()
                    and lm.left_at is null and not lm.banned and p.kind = 'account' and p.deleted_at is null)
$$;
revoke execute on function public.lobby_can(uuid) from public, anon;
grant execute on function public.lobby_can(uuid) to authenticated;

create function public.lobby_note(p_lobby uuid, p_text text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.lobbies set note_by = public.my_player_id(), note_text = left(p_text, 200), note_at = now(), last_at = now()
   where id = p_lobby and nullif(btrim(coalesce(p_text, '')), '') is not null
$$;
revoke execute on function public.lobby_note(uuid, text) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lobby_set_mode(p_lobby uuid, p_rot text, p_balance boolean, p_host_plays boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  l public.lobbies;
  cur uuid;
  cur_rot text;
  cur_bal boolean;
begin
  select * into l from public.lobbies where id = p_lobby for update;
  cur_rot := l.rot; cur_bal := l.balance;
  if l.id is null or not public.is_lobby_member(p_lobby) then
    raise exception 'Lobby nicht gefunden' using errcode = 'P0001';
  end if;
  if not public.lobby_can(p_lobby) then
    raise exception 'Nur wer in der Lobby ist, ändert den Ablauf' using errcode = '42501';
  end if;
  if p_rot is not null and p_rot not in ('same', 'bank', 'king') then
    raise exception 'Unbekannter Ablauf' using errcode = 'P0001';
  end if;
  update public.lobbies
     set rot = coalesce(p_rot, rot), balance = coalesce(p_balance, balance), host_plays = coalesce(p_host_plays, host_plays)
   where id = p_lobby returning * into l;
  if p_rot is not null and p_rot <> cur_rot then
    perform public.lobby_note(p_lobby, 'Ablauf: ' || case l.rot when 'same' then 'gleiche Aufstellung' when 'bank' then 'Bank zuerst' else 'Gewinner bleibt' end);
  end if;
  if p_balance is not null and p_balance <> cur_bal then
    perform public.lobby_note(p_lobby, case when l.balance then 'Teams werden ausgeglichen' else 'Teams werden nicht ausgeglichen' end);
  end if;
  -- Wer zählt, setzt aus (die App bietet das seit v3.66 nicht mehr an): aus der offenen Aufstellung nehmen
  if not l.host_plays then
    select id into cur from public.matches where lobby_id = p_lobby and state = 'lobby' order by created_at desc limit 1;
    if cur is not null then delete from public.match_players where match_id = cur and player_id = l.host_id; end if;
  end if;
  return jsonb_build_object('rot', l.rot, 'balance', l.balance, 'host_plays', l.host_plays);
end;
$function$;

CREATE OR REPLACE FUNCTION public.lobby_set_group(p_lobby uuid, p_group uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare l public.lobbies;
begin
  select * into l from public.lobbies where id = p_lobby for update;
  if l.id is null or not public.is_lobby_member(p_lobby) then
    raise exception 'Lobby nicht gefunden' using errcode = 'P0001';
  end if;
  if not public.lobby_can(p_lobby) then
    raise exception 'Nur wer in der Lobby ist, wählt die Gruppe' using errcode = '42501';
  end if;
  if p_group is not null and not public.is_group_member(p_group) then
    raise exception 'Du bist in dieser Gruppe nicht Mitglied' using errcode = '42501';
  end if;
  update public.lobbies set group_id = p_group where id = p_lobby;
  update public.matches set group_id = p_group where lobby_id = p_lobby and state = 'lobby';
  if p_group is distinct from l.group_id then
    perform public.lobby_note(p_lobby, coalesce('Gruppe: ' || (select g.name from public.groups g where g.id = p_group), 'Ohne Gruppe'));
  end if;
  return jsonb_build_object('group', p_group);
end;
$function$;

CREATE OR REPLACE FUNCTION public.lobby_new_code(p_lobby uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare l public.lobbies; c text;
begin
  select * into l from public.lobbies where id = p_lobby for update;
  if l.id is null or not public.lobby_can(p_lobby) then
    raise exception 'Nur wer in der Lobby ist, erneuert den Code' using errcode = '42501';
  end if;
  if not public.lobby_live(p_lobby) then
    raise exception 'Die Lobby ist geschlossen' using errcode = 'P0001';
  end if;
  c := public.lobby_code();
  update public.lobbies set code = c, last_at = now() where id = p_lobby;
  update public.matches set join_code = null where lobby_id = p_lobby and join_code is not null;
  return c;
end;
$function$;

CREATE OR REPLACE FUNCTION public.lobby_close(p_lobby uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare l public.lobbies;
begin
  select * into l from public.lobbies where id = p_lobby for update;
  if l.id is null or not public.lobby_can(p_lobby) then
    raise exception 'Nur wer in der Lobby ist, schließt sie' using errcode = '42501';
  end if;
  -- Leitplanke 10.12.: niemand beendet den Abend für alle. Die Lobby schließt, wenn der Letzte geht oder sie verfällt.
  if exists (select 1 from public.lobby_members where lobby_id = p_lobby and left_at is null and not banned
              and player_id <> public.my_player_id()) then
    raise exception 'Solange noch andere da sind, bleibt die Lobby offen. Tippe „Ich bin weg“ – mit dem Letzten schließt sie' using errcode = 'P0001';
  end if;
  perform public.lobby_shut(p_lobby);
end;
$function$;

CREATE OR REPLACE FUNCTION public.lobby_remove(p_lobby uuid, p_player uuid DEFAULT NULL::uuid, p_ban boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me uuid := public.my_player_id();
  l  public.lobbies;
  who uuid := coalesce(p_player, me);
begin
  select * into l from public.lobbies where id = p_lobby;
  if l.id is null or not public.is_lobby_member(p_lobby) then
    raise exception 'Lobby nicht gefunden' using errcode = 'P0001';
  end if;
  if who <> me and not public.lobby_can(p_lobby) then
    raise exception 'Nur wer in der Lobby ist, nimmt andere heraus' using errcode = '42501';
  end if;
  perform public.lobby_leave_as(p_lobby, who, false);
end;
$function$;

CREATE OR REPLACE FUNCTION public.lobby_seat(p_match uuid, p_player uuid, p_team smallint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare m public.matches;
begin
  select * into m from public.matches where id = p_match;
  if m.id is null or m.lobby_id is null then
    raise exception 'Spiel nicht gefunden' using errcode = 'P0001';
  end if;
  if not public.lobby_can(m.lobby_id) then
    raise exception 'Nur wer in der Lobby ist, verteilt Plätze' using errcode = '42501';
  end if;
  if m.state <> 'lobby' then
    raise exception 'Das Spiel läuft schon' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.lobby_members where lobby_id = m.lobby_id and player_id = p_player
                  and left_at is null and not banned) then
    raise exception 'Nicht in der Lobby' using errcode = 'P0001';
  end if;
  if not public.lobby_put(p_match, p_player, p_team) then
    raise exception 'Kein Platz frei' using errcode = 'P0001';
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.lobby_swap_pos(p_match uuid, p_player uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me  uuid := public.my_player_id();
  who uuid := coalesce(p_player, me);
  m   public.matches;
  t   smallint;
begin
  select * into m from public.matches where id = p_match;
  if m.id is null or m.state <> 'lobby' then
    raise exception 'Das Spiel läuft schon' using errcode = 'P0001';
  end if;
  if not (m.mode = 'double' and m.detail = 'full') then
    raise exception 'In diesem Spiel gibt es kein Sturm und Abwehr' using errcode = 'P0001';
  end if;
  select team into t from public.match_players where match_id = p_match and player_id = who;
  if t is null then raise exception 'Nicht im Spiel' using errcode = 'P0001'; end if;
  if not public.lobby_can(m.lobby_id) and not exists (select 1 from public.match_players where match_id = p_match and player_id = me and team = t) then
    raise exception 'Tauschen kann nur, wer in der Lobby ist' using errcode = '42501';
  end if;
  update public.match_players set position = case when position = 'off' then 'def' else 'off' end
   where match_id = p_match and team = t;
end;
$function$;

CREATE OR REPLACE FUNCTION public.queue_leave(p_lobby uuid, p_player uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare me uuid := public.my_player_id(); l public.lobbies; who uuid := coalesce(p_player, me);
begin
  select * into l from public.lobbies where id = p_lobby for update;
  if l.id is null or not public.is_lobby_member(p_lobby) then
    raise exception 'Lobby nicht gefunden' using errcode = 'P0001';
  end if;
  if who <> me and not public.lobby_can(p_lobby) then
    raise exception 'Nur wer in der Lobby ist, ändert die Schlange' using errcode = '42501';
  end if;
  update public.lobby_queue set p1 = null where lobby_id = p_lobby and p1 = who;
  update public.lobby_queue set p2 = null where lobby_id = p_lobby and p2 = who;
  perform public.lobby_q_apply(p_lobby);
end;
$function$;

CREATE OR REPLACE FUNCTION public.queue_join(p_lobby uuid, p_entry uuid DEFAULT NULL::uuid, p_player uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me  uuid := public.my_player_id();
  l   public.lobbies;
  who uuid := coalesce(p_player, me);
  cur public.matches;
  q   public.lobby_queue;
  nd  smallint;
  md  text;
begin
  select * into l from public.lobbies where id = p_lobby for update;
  if l.id is null or not public.is_lobby_member(p_lobby) then
    raise exception 'Lobby nicht gefunden' using errcode = 'P0001';
  end if;
  if not public.lobby_live(p_lobby) then
    raise exception 'Die Lobby ist geschlossen' using errcode = 'P0001';
  end if;
  if who <> me then
    if not public.lobby_can(p_lobby) then raise exception 'Nur wer in der Lobby ist, stellt andere an' using errcode = '42501'; end if;
    if not exists (select 1 from public.lobby_members where lobby_id = p_lobby and player_id = who and left_at is null and not banned) then
      -- Gast, der noch nicht in der Lobby ist: dazuholen
      if not exists (select 1 from public.players pg where pg.id = who and pg.kind = 'guest' and pg.deleted_at is null
                      and (pg.owner_id = me or (pg.group_id is not null and public.is_group_member(pg.group_id)))) then
        raise exception 'Nicht in der Lobby' using errcode = 'P0001';
      end if;
      if exists (select 1 from public.lobby_members where lobby_id = p_lobby and player_id = who and banned) then
        raise exception 'Nicht in der Lobby' using errcode = 'P0001';
      end if;
      insert into public.lobby_members (lobby_id, player_id) values (p_lobby, who)
      on conflict (lobby_id, player_id) do update set left_at = null;
    end if;
  elsif not exists (select 1 from public.lobby_members where lobby_id = p_lobby and player_id = me and left_at is null and not banned) then
    raise exception 'Du bist nicht mehr in der Lobby' using errcode = 'P0001';
  end if;

  select * into cur from public.matches where lobby_id = p_lobby and state in ('lobby', 'running')
   order by created_at desc limit 1;
  if cur.state = 'running' and exists (select 1 from public.match_players where match_id = cur.id and player_id = who) then
    raise exception 'Du spielst gerade – fordern können nur die auf der Bank' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.lobby_queue where lobby_id = p_lobby and who in (p1, p2)) then
    raise exception 'Steht schon in der Schlange' using errcode = 'P0001';
  end if;
  if cur.state = 'lobby' and exists (select 1 from public.match_players where match_id = cur.id and player_id = who)
     and l.q_entry is not null then
    raise exception 'Steht schon im nächsten Spiel' using errcode = 'P0001';
  end if;

  if p_entry is null then
    select mode into md from public.matches where id = coalesce(cur.id, public.lobby_current(p_lobby));
    nd := case when md = 'single' then 1 else 2 end;
    insert into public.lobby_queue (lobby_id, ord, need, p1)
    values (p_lobby, coalesce((select max(ord) from public.lobby_queue where lobby_id = p_lobby), 0) + 1, nd, who)
    returning * into q;
  else
    select * into q from public.lobby_queue where id = p_entry and lobby_id = p_lobby;
    if q.id is null then raise exception 'Das Team gibt es nicht mehr' using errcode = 'P0001'; end if;
    if q.need = 1 or q.p2 is not null then raise exception 'Kein Platz frei' using errcode = 'P0001'; end if;
    update public.lobby_queue set p2 = who where id = q.id returning * into q;
  end if;
  update public.lobbies set last_at = now() where id = p_lobby;
  perform public.lobby_q_apply(p_lobby);
  return q.id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_match_table(p_match uuid, p_table text, p_name text DEFAULT NULL::text)
 RETURNS matches
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  m public.matches;
begin
  select * into m from public.matches where id = p_match for update;
  if m.id is null then
    raise exception 'Spiel nicht gefunden' using errcode = 'P0001';
  end if;
  if m.host_id <> public.my_player_id() and not public.plays_in_match(p_match)
     and not (m.lobby_id is not null and public.lobby_can(m.lobby_id)) then
    raise exception 'Nur wer mitspielt, legt den Tisch fest' using errcode = '42501';
  end if;
  if m.state not in ('lobby', 'running', 'finished') then
    raise exception 'Das Spiel ist schon bestätigt' using errcode = 'P0001';
  end if;
  if p_table is not null and p_table not in ('leonhart','bonzini','garlando','roberto','tornado',
                                             'fireball','warrior','rosengart','ullrich','other') then
    raise exception 'Unbekannter Tisch' using errcode = 'P0001';
  end if;
  update public.matches
     set tbl = p_table,
         tbl_name = case when p_table = 'other' then nullif(left(btrim(coalesce(p_name, '')), 40), '') else null end
   where id = m.id
  returning * into m;
  if m.lobby_id is not null and m.state = 'lobby' then
    perform public.lobby_note(m.lobby_id, 'Tischmodell geändert');
  end if;
  return m;
end;
$function$;

CREATE OR REPLACE FUNCTION public.match_clock(p_match uuid, p_run boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare m public.matches;
begin
  select * into m from public.matches where id = p_match for update;
  if not found then raise exception 'Spiel nicht gefunden' using errcode = 'P0002'; end if;
  if not (m.host_id = public.my_player_id() or public.plays_in_match(p_match) or (m.lobby_id is not null and public.lobby_can(m.lobby_id))) then
    raise exception 'Nur Mitspieler können die Uhr anhalten' using errcode = '42501';
  end if;
  if m.state <> 'running' then raise exception 'Das Spiel läuft nicht' using errcode = 'P0001'; end if;
  if p_run and m.run_since is null then
    update public.matches set run_since = now() where id = p_match;
  elsif not p_run and m.run_since is not null then
    update public.matches
       set played_ms = played_ms + greatest(0, (extract(epoch from (now() - run_since)) * 1000)::bigint),
           run_since = null
     where id = p_match;
  end if;
  select * into m from public.matches where id = p_match;
  return jsonb_build_object('played_ms', m.played_ms, 'run_since', m.run_since, 'now', now());
end $function$;

CREATE OR REPLACE FUNCTION public.swap_positions(p_match uuid, p_team smallint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me uuid := public.my_player_id();
  m  public.matches;
begin
  select * into m from public.matches where id = p_match for update;
  if m.id is null then
    raise exception 'Spiel nicht gefunden' using errcode = 'P0001';
  end if;
  if m.host_id <> me and not (m.state = 'lobby' and m.lobby_id is not null and public.lobby_can(m.lobby_id)) and not exists (select 1 from public.match_players
       where match_id = p_match and player_id = me and team = p_team) then
    raise exception 'Nur das eigene Team tauscht seine Positionen' using errcode = '42501';
  end if;
  if m.state not in ('lobby', 'running') then
    raise exception 'Das Spiel läuft nicht mehr' using errcode = 'P0001';
  end if;
  if m.mode <> 'double' or m.detail <> 'full' then
    raise exception 'Positionen gibt es nur im Doppel mit Erfassung „Erweitert“' using errcode = 'P0001';
  end if;
  update public.match_players
     set position = case position when 'off' then 'def' when 'def' then 'off' end
   where match_id = p_match and team = p_team and position is not null;
end;
$function$;

CREATE OR REPLACE FUNCTION public.leave_match(p_match uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me uuid := public.my_player_id();
  m  public.matches;
begin
  select * into m from public.matches where id = p_match;
  if m.id is null then return; end if;
  if m.state <> 'lobby' then
    raise exception 'Das Spiel läuft schon' using errcode = 'P0001';
  end if;
  if m.host_id = me and m.lobby_id is null then
    raise exception 'Wer zählt, kann nicht austreten – nur abbrechen oder das Zählen abgeben' using errcode = 'P0001';
  end if;
  delete from public.match_players where match_id = p_match and player_id = me;
end;
$function$;

CREATE OR REPLACE FUNCTION public.lobby_claim(p_lobby uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare me uuid := public.my_player_id(); l public.lobbies;
begin
  perform public.lobby_settle(p_lobby);
  select * into l from public.lobbies where id = p_lobby for update;
  if l.id is null or not public.is_lobby_member(p_lobby) or not public.lobby_live(p_lobby) then
    raise exception 'Lobby nicht gefunden' using errcode = 'P0001';
  end if;
  if l.host_id = me then return 'host'; end if;
  if not exists (select 1 from public.lobby_members lm join public.players p on p.id = lm.player_id
                  where lm.lobby_id = p_lobby and lm.player_id = me and lm.left_at is null and p.kind = 'account') then
    raise exception 'Zählen kann nur, wer mit Konto in der Lobby ist' using errcode = 'P0001';
  end if;
  -- v3.66: kein Antrag mehr – „Ich zähle“ übernimmt sofort. Im laufenden Spiel danach 2 Minuten Ruhe (kein Hin und Her).
  if l.count_at is not null and l.count_at > now() - interval '2 minutes'
     and exists (select 1 from public.matches where lobby_id = p_lobby and state = 'running') then
    raise exception 'Gerade hat jemand übernommen – in % s wieder möglich',
      ceil(120 - extract(epoch from now() - l.count_at))::int using errcode = 'P0001';
  end if;
  perform public.lobby_transfer(p_lobby, me);
  -- Ruhezeit nur, wenn gerade gespielt wird
  update public.lobbies set count_at = case when exists (select 1 from public.matches where lobby_id = p_lobby and state = 'running') then now() end
   where id = p_lobby;
  return 'host';
end;
$function$;

CREATE OR REPLACE FUNCTION public.lobby_claim_answer(p_lobby uuid, p_ok boolean)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare me uuid := public.my_player_id(); l public.lobbies;
begin
  perform public.lobby_settle(p_lobby);
  select * into l from public.lobbies where id = p_lobby for update;
  if l.id is null or l.claim_by is null then return 'none'; end if;
  update public.lobbies set claim_by = null, claim_at = null where id = p_lobby;
  return 'none';
  if me = l.claim_by then
    update public.lobbies set claim_by = null, claim_at = null where id = p_lobby;
    return 'withdrawn';
  end if;
  if me <> l.host_id then
    raise exception 'Das entscheidet der Host' using errcode = '42501';
  end if;
  if coalesce(p_ok, false) then
    perform public.lobby_transfer(p_lobby, l.claim_by);
    return 'done';
  end if;
  update public.lobbies set claim_by = null, claim_at = null where id = p_lobby;
  return 'rejected';
end;
$function$;

CREATE OR REPLACE FUNCTION public.lobby_set_host(p_lobby uuid, p_player uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare l public.lobbies;
begin
  select * into l from public.lobbies where id = p_lobby for update;
  if l.id is null or not public.lobby_can(p_lobby) then
    raise exception 'Nur wer in der Lobby ist, gibt das Zählen weiter' using errcode = '42501';
  end if;
  if not exists (select 1 from public.lobby_members lm join public.players p on p.id = lm.player_id
                  where lm.lobby_id = p_lobby and lm.player_id = p_player and lm.left_at is null
                    and not lm.banned and p.kind = 'account' and p.deleted_at is null) then
    raise exception 'Zählen kann nur, wer mit Konto in der Lobby ist' using errcode = 'P0001';
  end if;
  perform public.lobby_transfer(p_lobby, p_player);
end;
$function$;

CREATE OR REPLACE FUNCTION public.lobby_set_lock(p_lobby uuid, p_locked boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  -- v3.66: Plätze sperren gibt es nicht mehr (kein Host)
  if not public.lobby_can(p_lobby) then
    raise exception 'Lobby nicht gefunden' using errcode = 'P0001';
  end if;
  update public.lobbies set seats_locked = false where id = p_lobby;
end;
$function$;

CREATE OR REPLACE FUNCTION public.lobby_suggest(p_match uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare m public.matches; lh uuid;
begin
  select * into m from public.matches where id = p_match;
  if m.id is null or m.lobby_id is null then
    raise exception 'Spiel nicht gefunden' using errcode = 'P0001';
  end if;
  select host_id into lh from public.lobbies where id = m.lobby_id;
  if not public.lobby_can(m.lobby_id) then
    raise exception 'Nur wer in der Lobby ist, stellt auf' using errcode = '42501';
  end if;
  if m.state <> 'lobby' then
    raise exception 'Das Spiel läuft schon' using errcode = 'P0001';
  end if;
  return public.lobby_lineup(p_match);
end;
$function$;

CREATE OR REPLACE FUNCTION public.update_match_rules(p_match uuid, p_mode text DEFAULT NULL::text, p_detail text DEFAULT NULL::text, p_gps smallint DEFAULT NULL::smallint, p_stw smallint DEFAULT NULL::smallint, p_win_by smallint DEFAULT NULL::smallint, p_scope text DEFAULT NULL::text, p_cap smallint DEFAULT NULL::smallint, p_draw_at smallint DEFAULT NULL::smallint, p_category text DEFAULT NULL::text, p_clear_cap boolean DEFAULT false, p_clear_draw boolean DEFAULT false)
 RETURNS matches
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  m   public.matches;
  n   public.matches;
  o   public.matches;
  cur public.match_sets;
  w1  int; w2 int; need int;
begin
  select * into m from public.matches where id = p_match for update;
  if m.id is null then
    raise exception 'Spiel nicht gefunden' using errcode = 'P0001';
  end if;
  if m.host_id <> public.my_player_id()
     and not (m.state = 'lobby' and (public.plays_in_match(p_match) or (m.lobby_id is not null and public.lobby_can(m.lobby_id)))) then
    raise exception '%', case when m.state = 'lobby' then 'Nur wer in der Lobby ist, ändert die Regeln'
      else 'Im laufenden Spiel ändert die Regeln nur, wer zählt' end using errcode = '42501';
  end if;
  if m.state not in ('lobby', 'running') then
    raise exception 'Das Spiel ist schon vorbei' using errcode = 'P0001';
  end if;
  if m.state = 'running' and (p_mode is not null and p_mode <> m.mode) then
    raise exception 'Einzel oder Doppel nur in der Lobby' using errcode = 'P0001';
  end if;
  if m.state = 'running' and (p_category is not null and p_category <> m.category) then
    raise exception 'Die Art wird vor dem Spiel festgelegt' using errcode = 'P0001';
  end if;

  n := m;
  o := m;
  n.mode          := coalesce(p_mode, m.mode);
  n.detail        := coalesce(p_detail, m.detail);
  n.goals_per_set := coalesce(p_gps, m.goals_per_set);
  n.sets_to_win   := coalesce(p_stw, m.sets_to_win);
  n.win_by        := coalesce(p_win_by, m.win_by);
  n.win_by_scope  := coalesce(p_scope, m.win_by_scope);
  n.goal_cap      := case when p_clear_cap then null else coalesce(p_cap, m.goal_cap) end;
  n.draw_at       := case when p_clear_draw then null else coalesce(p_draw_at, m.draw_at) end;
  n.category      := coalesce(p_category, m.category);

  if n.mode not in ('single', 'double') or n.detail not in ('simple', 'full')
     or n.win_by not in (1, 2) or n.win_by_scope not in ('decider', 'all')
     or n.category not in ('casual', 'ranked') then
    raise exception 'Unbekannte Einstellung' using errcode = 'P0001';
  end if;
  if n.goals_per_set not between 1 and 50 or n.sets_to_win not between 1 and 5 then
    raise exception 'Unzulässige Tor- oder Satzzahl' using errcode = 'P0001';
  end if;
  if n.goal_cap is not null and n.goal_cap <= n.goals_per_set then
    raise exception 'Die Obergrenze muss über dem Satzziel liegen' using errcode = 'P0001';
  end if;
  if n.draw_at is not null and n.draw_at >= n.goals_per_set then
    raise exception 'Unentschieden muss unter dem Satzziel liegen' using errcode = 'P0001';
  end if;

  -- Einzel/Doppel: Aufstellung muss passen
  if n.mode <> m.mode then
    need := case when n.mode = 'single' then 1 else 2 end;
    if exists (select 1 from public.match_players where match_id = p_match
                group by team having count(*) > need) then
      raise exception 'Für Einzel erst einen Spieler je Team entfernen' using errcode = 'P0001';
    end if;
  end if;

  -- Laufend: nichts darf rückwirkend entschieden sein
  if m.state = 'running' then
    select count(*) filter (where winner_team = 1), count(*) filter (where winner_team = 2)
      into w1, w2 from public.match_sets where match_id = p_match;
    if greatest(w1, w2) >= n.sets_to_win then
      raise exception 'So wäre das Spiel schon entschieden (Sätze % : %)', w1, w2 using errcode = 'P0001';
    end if;
    select * into cur from public.match_sets
     where match_id = p_match and winner_team is null order by set_no limit 1;
    if cur.set_no is not null and public.set_end(n, cur.set_no, cur.score1, cur.score2) is not null then
      raise exception 'So wäre der laufende Satz (% : %) schon entschieden', cur.score1, cur.score2
        using errcode = 'P0001';
    end if;
  end if;

  update public.matches
     set mode = n.mode, detail = n.detail, goals_per_set = n.goals_per_set,
         sets_to_win = n.sets_to_win, win_by = n.win_by, win_by_scope = n.win_by_scope,
         goal_cap = n.goal_cap, draw_at = n.draw_at, category = n.category
   where id = p_match
  returning * into m;

  if m.lobby_id is not null then
    perform public.lobby_note(m.lobby_id, nullif(concat_ws(', ',
      case when n.mode <> o.mode then case n.mode when 'single' then 'Einzel' else 'Doppel' end end,
      case when n.goals_per_set <> o.goals_per_set then n.goals_per_set || ' Tore je Satz' end,
      case when n.sets_to_win <> o.sets_to_win then n.sets_to_win || case when n.sets_to_win = 1 then ' Gewinnsatz' else ' Gewinnsätze' end end,
      case when n.category <> o.category then case n.category when 'ranked' then 'Wertungsspiel' else 'Freundschaftsspiel' end end,
      case when n.detail <> o.detail then case n.detail when 'full' then 'Erfassung erweitert' else 'Erfassung einfach' end end,
      case when n.win_by <> o.win_by or n.win_by_scope <> o.win_by_scope then case when n.win_by = 2 then '2 Tore Vorsprung' || case when n.win_by_scope = 'decider' then ' im Entscheidungssatz' else '' end else 'ohne Vorsprungregel' end end,
      case when n.goal_cap is distinct from o.goal_cap then coalesce('Obergrenze ' || n.goal_cap, 'ohne Obergrenze') end,
      case when n.draw_at is distinct from o.draw_at then coalesce('Unentschieden bei ' || n.draw_at, 'ohne Unentschieden') end), ''));
  end if;

  -- Positionen nachziehen: nur bei Doppel + Erweitert, je Team Sturm vor Abwehr
  if m.mode = 'double' and m.detail = 'full' then
    update public.match_players mp
       set position = x.pos
      from (select player_id, team,
                   case when row_number() over (partition by team
                          order by (position = 'def') nulls last, is_host desc, player_id) = 1
                        then 'off' else 'def' end as pos
              from public.match_players where match_id = p_match) x
     where mp.match_id = p_match and mp.player_id = x.player_id and mp.position is distinct from x.pos
       and (mp.position is null or exists (select 1 from public.match_players y
              where y.match_id = p_match and y.team = mp.team and y.player_id <> mp.player_id
                and y.position is not distinct from mp.position));
  elsif m.mode = 'single' then
    update public.match_players set position = null where match_id = p_match and position is not null;
  end if;

  return m;
end;
$function$;

CREATE OR REPLACE FUNCTION public.next_match(p_prev uuid)
 RETURNS matches
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me uuid := public.my_player_id();
  p  public.matches;
  m  public.matches;
  l  uuid;
  lh uuid;
begin
  select * into p from public.matches where id = p_prev;
  if p.id is null then
    raise exception 'Spiel nicht gefunden' using errcode = 'P0001';
  end if;
  if p.lobby_id is not null then
    select host_id into lh from public.lobbies where id = p.lobby_id;
    if not public.lobby_can(p.lobby_id) then
      raise exception 'Nur wer in der Lobby ist, startet das nächste Spiel' using errcode = '42501';
    end if;
    if not public.lobby_live(p.lobby_id) then
      raise exception 'Die Lobby ist geschlossen' using errcode = 'P0001';
    end if;
  elsif p.host_id <> me and not public.plays_in_match(p_prev) then
    raise exception 'Nur wer mitgespielt hat, startet das nächste Spiel' using errcode = '42501';
  end if;
  if p.state not in ('finished', 'confirmed', 'disputed') then
    raise exception 'Das Spiel ist noch nicht beendet' using errcode = 'P0001';
  end if;

  select * into m from public.matches where prev_match_id = p_prev and state <> 'cancelled';
  if m.id is not null then return m; end if;
  if p.lobby_id is not null then
    select * into m from public.matches where lobby_id = p.lobby_id and state in ('lobby', 'running')
     order by created_at desc limit 1;
    if m.id is not null then return m; end if;
  end if;

  -- Spiel ohne Lobby: jetzt eine anlegen, alle Spieler sind Mitglieder. Ablauf wie bisher (gleiche Aufstellung).
  l := p.lobby_id;
  if l is null then
    insert into public.lobbies (host_id, code, group_id, rot) values (p.host_id, public.lobby_code(), p.group_id, 'same')
    returning id into l;
    insert into public.lobby_members (lobby_id, player_id)
    select l, mp.player_id from public.match_players mp join public.players pl on pl.id = mp.player_id
     where mp.match_id = p_prev and pl.deleted_at is null
    on conflict do nothing;
    insert into public.lobby_members (lobby_id, player_id) values (l, me) on conflict do nothing;
    update public.matches set lobby_id = l where id = p_prev;
  end if;

  begin
    insert into public.matches
      (host_id, mode, detail, goals_per_set, sets_to_win, group_id, state, join_code, category,
       win_by, win_by_scope, goal_cap, draw_at, tbl, tbl_name, prev_match_id, lobby_id)
    values
      (coalesce(lh, p.host_id), p.mode, p.detail, p.goals_per_set, p.sets_to_win, p.group_id, 'lobby', null, p.category,
       p.win_by, p.win_by_scope, p.goal_cap, p.draw_at, p.tbl, p.tbl_name, p_prev, l)
    returning * into m;
  exception when unique_violation then
    select * into m from public.matches where prev_match_id = p_prev and state <> 'cancelled';
    return m;
  end;

  perform public.lobby_lineup(m.id);
  update public.lobbies set last_at = now() where id = l;
  return m;
end;
$function$;

CREATE OR REPLACE FUNCTION public.start_match(p_match uuid)
 RETURNS matches
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  m    public.matches;
  need int;
  n1   int;
  n2   int;
  me   uuid := public.my_player_id();
begin
  select * into m from public.matches where id = p_match;
  if m.id is null then
    raise exception 'Spiel nicht gefunden' using errcode = 'P0001';
  end if;
  -- Ohne Herausforderung startet jeder in der Lobby; bei einer Herausforderung starten die, die spielen (und wer zählt)
  if m.host_id <> me and not (m.lobby_id is not null and public.lobby_can(m.lobby_id)
       and not exists (select 1 from public.lobbies where id = m.lobby_id and q_entry is not null)) and not (
       m.lobby_id is not null
       and exists (select 1 from public.lobbies where id = m.lobby_id and q_entry is not null)
       and exists (select 1 from public.match_players where match_id = p_match and player_id = me)) then
    raise exception 'Nur wer in der Lobby ist, startet das Spiel' using errcode = '42501';
  end if;
  if m.state <> 'lobby' then
    raise exception 'Das Spiel läuft schon' using errcode = 'P0001';
  end if;

  need := case when m.mode = 'single' then 1 else 2 end;
  select count(*) filter (where team = 1), count(*) filter (where team = 2)
    into n1, n2 from public.match_players where match_id = p_match;
  if n1 <> need or n2 <> need then
    raise exception 'Es fehlen noch Spieler (% und % von je %)', n1, n2, need
      using errcode = 'P0001';
  end if;

  if m.mode = 'double' and m.detail = 'full' then
    if exists (select 1 from public.match_players
                where match_id = p_match
                group by team
               having count(*) filter (where position = 'off') <> 1
                   or count(*) filter (where position = 'def') <> 1) then
      raise exception 'Je Team werden Sturm und Abwehr gebraucht' using errcode = 'P0001';
    end if;
  end if;

  update public.matches
     set state = 'running', join_code = null, started_at = now()
   where id = p_match
  returning * into m;

  insert into public.match_sets (match_id, set_no, started_at)
  values (p_match, 1, now())
  on conflict do nothing;

  return m;
end;
$function$;

CREATE OR REPLACE FUNCTION public.host_end(p_match uuid, p_kind text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  -- v3.66: kein Host mehr – Abbrechen und Löschen laufen immer über die Zustimmung der Gegenseite
  return public.request_end(p_match, p_kind);
end;
$function$;

CREATE OR REPLACE FUNCTION public.request_end(p_match uuid, p_kind text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me uuid := public.my_player_id();
  m  public.matches;
begin
  select * into m from public.matches where id = p_match for update;
  if m.id is null then
    raise exception 'Spiel nicht gefunden' using errcode = 'P0001';
  end if;
  if m.host_id <> me and not exists (select 1 from public.match_players where match_id = p_match and player_id = me)
     and not (m.state = 'lobby' and m.lobby_id is not null and public.lobby_can(m.lobby_id)) then
    raise exception 'Du spielst in diesem Spiel nicht mit' using errcode = '42501';
  end if;
  if p_kind not in ('cancel', 'delete', 'reopen') then
    raise exception 'Unbekannte Anfrage' using errcode = 'P0001';
  end if;
  if not public.end_fits(m.state, p_kind) then
    raise exception '%', case p_kind
      when 'cancel' then 'Abbrechen geht nur, solange das Spiel läuft. Ein beendetes Spiel kannst du löschen'
      when 'reopen' then 'Beantragen musst du nur bei einem bestätigten Spiel. Sonst korrigierst du direkt'
      else 'Löschen geht erst, wenn das Spiel beendet ist. Ein laufendes Spiel brichst du ab' end
      using errcode = 'P0001';
  end if;
  -- Leitplanke 10.12.: 2 Stunden nach Spielende ist alles endgültig
  if p_kind in ('delete', 'reopen') and (m.finished_at is null or m.finished_at < now() - interval '2 hours') then
    raise exception 'Nach 2 Stunden ist das Spiel endgültig – ändern und löschen geht nicht mehr' using errcode = 'P0001';
  end if;
  if m.state = 'lobby' then
    perform public.end_execute(p_match, 'cancel');
    return 'done';
  end if;

  if m.end_req = p_kind and m.end_req_by is not null
     and me in (select public.end_approvers(p_match, m.end_req_by)) then
    perform public.end_execute(p_match, p_kind);
    return 'done';
  end if;

  if not exists (select 1 from public.end_approvers(p_match, me)) then
    perform public.end_execute(p_match, p_kind);
    return 'done';
  end if;

  update public.matches set end_req = p_kind, end_req_by = me, end_req_at = now() where id = p_match;
  return 'requested';
end;
$function$;

-- Korrigieren (Leitplanke 10.12.): höchstens 2 h nach Spielende. Nicht bestätigt: jeder Mitspieler direkt.
-- Bestätigt: nur per Antrag, die Gegenseite stimmt zu (request_end 'reopen'), außer es gibt dort niemanden mit Konto.
create function public.match_reopen_do(p_match uuid, p_by uuid)
returns public.matches
language plpgsql
security definer
set search_path = ''
as $$
declare m public.matches;
begin
  select * into m from public.matches where id = p_match for update;
  if m.state not in ('finished', 'confirmed', 'disputed') then
    raise exception 'In diesem Zustand nicht möglich' using errcode = 'P0001';
  end if;
  if m.finished_at is null or m.finished_at < now() - interval '2 hours' then
    raise exception 'Die Korrekturzeit von 2 Stunden ist abgelaufen' using errcode = 'P0001';
  end if;
  -- Der letzte Satz wird wieder der laufende (sonst Satz null und 0:0); der Stand bleibt stehen.
  delete from public.match_sets
   where match_id = p_match and winner_team is null and score1 = 0 and score2 = 0 and set_no > 1;
  update public.match_sets set winner_team = null, finished_at = null
   where match_id = p_match and set_no = (select max(set_no) from public.match_sets where match_id = p_match);
  -- Wer korrigiert, zählt dieses Spiel weiter; alle Bestätigungen verfallen (rev)
  update public.matches
     set state = 'running', finished_at = null, rated = false, rev = rev + 1, host_id = p_by,
         end_req = null, end_req_by = null, end_req_at = null
   where id = p_match
  returning * into m;
  update public.match_players set is_host = (player_id = p_by) where match_id = p_match;
  return m;
end;
$$;
revoke execute on function public.match_reopen_do(uuid, uuid) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.reopen_match(p_match uuid)
 RETURNS matches
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me uuid := public.my_player_id();
  m  public.matches;
begin
  select * into m from public.matches where id = p_match;
  if m.id is null then
    raise exception 'Spiel nicht gefunden' using errcode = 'P0001';
  end if;
  if m.host_id <> me and not exists (select 1 from public.match_players mp join public.players p on p.id = mp.player_id
       where mp.match_id = p_match and mp.player_id = me and p.kind = 'account') then
    raise exception 'Korrigieren kann nur, wer mitgespielt hat' using errcode = '42501';
  end if;
  if m.state not in ('finished', 'confirmed', 'disputed') then
    raise exception 'In diesem Zustand nicht möglich' using errcode = 'P0001';
  end if;
  if m.finished_at is null or m.finished_at < now() - interval '2 hours' then
    raise exception 'Die Korrekturzeit von 2 Stunden ist abgelaufen' using errcode = 'P0001';
  end if;
  if m.state = 'confirmed' and exists (select 1 from public.end_approvers(p_match, me)) then
    raise exception 'Bestätigt: Korrigieren geht nur mit Zustimmung der Gegenseite – beantrage es' using errcode = '42501';
  end if;
  return public.match_reopen_do(p_match, me);
end;
$function$;

CREATE OR REPLACE FUNCTION public.lobby_view(p_lobby uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  l public.lobbies;
begin
  if not public.is_lobby_member(p_lobby) then
    raise exception 'Lobby nicht gefunden' using errcode = 'P0001';
  end if;
  perform public.lobby_settle(p_lobby);
  select * into l from public.lobbies where id = p_lobby;
  return jsonb_build_object(
    'id', l.id, 'host', l.host_id,
    'open', public.lobby_live(l.id),
    'code', case when public.lobby_live(l.id) then l.code end,
    'current', public.lobby_current(l.id),
    'created_at', l.created_at,
    'rot', l.rot, 'balance', l.balance, 'host_plays', l.host_plays, 'locked', l.seats_locked,
    'group', l.group_id, 'group_name', (select g.name from public.groups g where g.id = l.group_id),
    'table', l.table_id, 'table_name', (select t.name from public.kicker_tables t where t.id = l.table_id),
    'note', case when l.note_at is not null and l.note_at > now() - interval '30 minutes' then jsonb_build_object(
        'by', l.note_by, 'nickname', (select nickname from public.players where id = l.note_by),
        'text', l.note_text, 'at', l.note_at) end,
    'claim', case when l.claim_by is not null then jsonb_build_object(
        'by', l.claim_by,
        'nickname', (select nickname from public.players where id = l.claim_by),
        'left', greatest(0, 60 - extract(epoch from now() - l.claim_at))::int) end,
    'members', coalesce((select jsonb_agg(jsonb_build_object(
        'player_id', p.id, 'nickname', p.nickname, 'kind', p.kind,
        'present', lm.left_at is null and p.deleted_at is null) order by lm.joined_at)
      from public.lobby_members lm join public.players p on p.id = lm.player_id
      where lm.lobby_id = l.id and not lm.banned), '[]'::jsonb),
    'queue', coalesce((select jsonb_agg(jsonb_build_object(
        'id', q.id, 'need', q.need, 'skips', q.skips, 'out', q.skip_match is not null,
        'players', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'nickname', p.nickname, 'kind', p.kind) order by x.k), '[]'::jsonb)
                      from unnest(array[q.p1, q.p2]) with ordinality as x(pid, k) join public.players p on p.id = x.pid)) order by q.ord)
      from public.lobby_queue q where q.lobby_id = l.id), '[]'::jsonb),
    'q_entry', l.q_entry,
    'q_left', case when l.q_entry is not null then greatest(0, 180 - extract(epoch from now() - l.q_since))::int end,
    'q_yield', l.q_yield is not null and l.q_yield = (select id from public.matches where lobby_id = l.id and state = 'lobby' order by created_at desc limit 1),
    'games', coalesce((select jsonb_agg(jsonb_build_object(
        'id', m.id, 'state', m.state, 'mode', m.mode, 'at', coalesce(m.finished_at, m.created_at),
        'sets', (select coalesce(jsonb_agg(jsonb_build_object('s1', s.score1, 's2', s.score2, 'w', s.winner_team) order by s.set_no), '[]'::jsonb)
                   from public.match_sets s where s.match_id = m.id),
        'players', (select coalesce(jsonb_agg(jsonb_build_object('id', mp.player_id, 'team', mp.team)), '[]'::jsonb)
                      from public.match_players mp where mp.match_id = m.id)) order by m.created_at)
      from public.matches m where m.lobby_id = l.id and m.state in ('finished', 'confirmed', 'disputed')), '[]'::jsonb)
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.table_enter(p_code text, p_mode text DEFAULT 'double'::text, p_detail text DEFAULT 'simple'::text, p_goals_per_set smallint DEFAULT 5, p_sets_to_win smallint DEFAULT 2, p_category text DEFAULT 'ranked'::text, p_rules jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      raise exception 'Du wurdest aus dieser Lobby genommen' using errcode = 'P0001';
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
$function$;

-- Aufstellung direkt in match_players (Plätze tauschen, Gast setzen, auf die Bank): jeder in der Lobby, nicht nur wer zählt
create function public.can_edit_lineup(m uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_match_host(m)
      or exists (select 1 from public.matches x where x.id = m and x.lobby_id is not null and public.lobby_can(x.lobby_id))
$$;
revoke execute on function public.can_edit_lineup(uuid) from public, anon;
grant execute on function public.can_edit_lineup(uuid) to authenticated;
alter policy mp_insert on public.match_players with check (public.can_edit_lineup(match_id) and public.in_lobby(match_id));
alter policy mp_update on public.match_players using (public.can_edit_lineup(match_id) and public.in_lobby(match_id))
  with check (public.can_edit_lineup(match_id) and public.in_lobby(match_id));
alter policy mp_delete on public.match_players using (public.can_edit_lineup(match_id) and public.in_lobby(match_id));

-- Antrag „korrigieren“ (bestätigtes Spiel, höchstens 2 h nach Spielende); Löschen ebenfalls nur bis 2 h
CREATE OR REPLACE FUNCTION public.end_fits(p_state text, p_kind text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$ select case p_kind when 'cancel' then p_state in ('lobby', 'running')
                         when 'delete' then p_state in ('finished', 'confirmed', 'disputed')
                         when 'reopen' then p_state = 'confirmed'
                         else false end $function$;

CREATE OR REPLACE FUNCTION public.end_execute(p_match uuid, p_kind text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_by uuid;
begin
  if p_kind = 'cancel' then
    update public.matches
       set state = 'cancelled', join_code = null, end_req = null, end_req_by = null, end_req_at = null
     where id = p_match;
  elsif p_kind = 'reopen' then
    select coalesce(end_req_by, public.my_player_id()) into v_by from public.matches where id = p_match;
    perform public.match_reopen_do(p_match, v_by);
  else
    if exists (select 1 from public.matches where id = p_match and (finished_at is null or finished_at < now() - interval '2 hours')) then
      raise exception 'Nach 2 Stunden ist das Spiel endgültig – ändern und löschen geht nicht mehr' using errcode = 'P0001';
    end if;
    delete from public.matches where id = p_match;   -- Tore, Sätze, Bestätigungen per Kaskade
  end if;
end;
$function$;

-- Härtung: direkt dürfen nur Team und Position geändert werden (Zählweise per set_device, „zählt“ per lobby_claim).
-- Eintragen nur für Gäste oder für Leute, die gerade in der Lobby sind.
revoke insert, update on public.match_players from authenticated;
grant insert (match_id, player_id, team, position) on public.match_players to authenticated;
grant update (team, position) on public.match_players to authenticated;
create function public.lineup_player_ok(m uuid, p uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.players x where x.id = p and x.kind = 'guest' and x.deleted_at is null)
      or exists (select 1 from public.matches mm join public.lobby_members lm on lm.lobby_id = mm.lobby_id
                  where mm.id = m and lm.player_id = p and lm.left_at is null and not lm.banned)
      or exists (select 1 from public.matches mm where mm.id = m and mm.lobby_id is null and mm.host_id = public.my_player_id())
$$;
revoke execute on function public.lineup_player_ok(uuid, uuid) from public, anon;
grant execute on function public.lineup_player_ok(uuid, uuid) to authenticated;
alter policy mp_insert on public.match_players
  with check (public.can_edit_lineup(match_id) and public.in_lobby(match_id) and public.lineup_player_ok(match_id, player_id));

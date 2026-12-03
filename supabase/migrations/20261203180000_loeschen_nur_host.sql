-- Spiele löschen: nur der Host des Spiels (v3.38)
-- Vorher konnte jeder Mitspieler das Löschen beantragen, und ein Konto der Gegenseite konnte zustimmen – ohne den Host.
-- Jetzt: Löschen (sofort oder als Antrag) nur durch den Host. Abbrechen laufender Spiele bleibt beantragbar.

create or replace function public.request_end(p_match uuid, p_kind text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.my_player_id();
  m  public.matches;
begin
  select * into m from public.matches where id = p_match for update;
  if m.id is null then
    raise exception 'Spiel nicht gefunden' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.match_players where match_id = p_match and player_id = me) then
    raise exception 'Du spielst in diesem Spiel nicht mit' using errcode = '42501';
  end if;
  if p_kind not in ('cancel', 'delete') then
    raise exception 'Unbekannte Anfrage' using errcode = 'P0001';
  end if;
  if not public.end_fits(m.state, p_kind) then
    raise exception '%', case p_kind
      when 'cancel' then 'Abbrechen geht nur, solange das Spiel läuft. Ein beendetes Spiel kannst du löschen'
      else 'Löschen geht erst, wenn das Spiel beendet ist. Ein laufendes Spiel brichst du ab' end
      using errcode = 'P0001';
  end if;

  -- Löschen entscheidet der Host des Spiels. Mitspieler widersprechen dem Ergebnis (confirm_match), statt zu löschen;
  -- die Gegenseite stimmt nur zu, wenn der Host ein bestätigtes Wertungsspiel löschen will (answer_end).
  if p_kind = 'delete' and m.host_id <> me then
    raise exception 'Löschen kann nur der Host. Stimmt das Ergebnis nicht, widersprich ihm' using errcode = '42501';
  end if;

  -- Lobby: noch nichts gespielt. Der Host schließt sie, alle anderen steigen aus.
  if m.state = 'lobby' then
    if m.host_id <> me then
      raise exception 'Die Lobby schließt der Host. Du kannst aussteigen' using errcode = '42501';
    end if;
    perform public.end_execute(p_match, 'cancel');
    return 'done';
  end if;

  -- Die Gegenseite hat dasselbe schon beantragt: Das ist die Zustimmung
  if m.end_req = p_kind and m.end_req_by is not null
     and me in (select public.end_approvers(p_match, m.end_req_by)) then
    perform public.end_execute(p_match, p_kind);
    return 'done';
  end if;

  -- Niemand muss zustimmen (Host gegen reine Gäste)
  if not exists (select 1 from public.end_approvers(p_match, me)) then
    perform public.end_execute(p_match, p_kind);
    return 'done';
  end if;

  update public.matches set end_req = p_kind, end_req_by = me, end_req_at = now() where id = p_match;
  return 'requested';
end;
$$;
revoke execute on function public.request_end(uuid, text) from public, anon;
grant execute on function public.request_end(uuid, text) to authenticated;

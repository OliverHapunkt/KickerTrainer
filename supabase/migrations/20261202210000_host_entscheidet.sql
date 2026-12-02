-- Der Host entscheidet: Abbrechen und Löschen kann er allein ausführen, ohne die Gegenseite zu fragen.
-- Beantragen (request_end) bleibt als Option. Einzige Ausnahme: ein bestätigtes Spiel, das schon in die
-- Wertung eingegangen ist, ändert die Elo anderer – das Löschen braucht dort weiter die Zustimmung.
create function public.host_end(p_match uuid, p_kind text)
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
  if m.host_id <> me then
    raise exception 'Das entscheidet der Host' using errcode = '42501';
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
  if p_kind = 'delete' and m.state = 'confirmed' and m.rated then
    raise exception 'Ein bestätigtes Wertungsspiel ändert die Wertung der anderen: Hier muss die Gegenseite zustimmen. Beantrage das Löschen'
      using errcode = 'P0001';
  end if;
  perform public.end_execute(p_match, p_kind);
  return 'done';
end;
$$;
revoke execute on function public.host_end(uuid, text) from public, anon;
grant execute on function public.host_end(uuid, text) to authenticated;

-- Einladungslink für Gruppen (v3.78):
-- group_invite_info(code) liefert nur den Gruppennamen, auch ohne Anmeldung. Damit kann die
-- Begrüßungsseite für Neue schreiben „Du wurdest in die Gruppe X eingeladen“, bevor sie ein Konto haben.
-- Bewusst ohne Mitgliederzahl, Mitglieder oder Ort. Der Code hat 8 Zeichen (36^8 Möglichkeiten);
-- ein unbekannter Code liefert null statt eines Fehlers.

create function public.group_invite_info(p_code text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('name', g.name)
    from public.groups g
   where g.invite_code = public.norm_group_code(p_code)
$$;
revoke execute on function public.group_invite_info(text) from public;
grant execute on function public.group_invite_info(text) to anon, authenticated;

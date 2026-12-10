-- Feedback (v3.63): Rückmeldungen aus der App an den Betreiber
--
-- Jedes Konto kann Feedback senden (send_feedback). Lesen, Status ändern und Löschen dürfen nur Admins
-- (admin_feedback, admin_feedback_set, admin_feedback_delete); die Prüfung läuft in der Datenbank.
-- Die Tabelle selbst ist für die App gesperrt. Wird das Konto gelöscht, verschwinden auch die Rückmeldungen.

create table public.feedback (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  nick       text not null,
  kind       text not null check (kind in ('idee', 'fehler', 'lob', 'frage')),
  body       text not null check (char_length(body) between 5 and 2000),
  ctx        jsonb not null default '{}'::jsonb,
  status     text not null default 'neu' check (status in ('neu', 'gelesen', 'erledigt')),
  created_at timestamptz not null default now()
);
create index feedback_status_idx on public.feedback (status, created_at desc);
alter table public.feedback enable row level security;
revoke all on public.feedback from anon, authenticated;

-- Senden: nur mit Konto, höchstens 5 pro Stunde und 20 pro Tag
create function public.send_feedback(p_kind text, p_body text, p_ctx jsonb default '{}'::jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  nick text;
  b text := btrim(coalesce(p_body, ''));
  c jsonb := '{}'::jsonb;
  k text;
  new_id uuid;
begin
  if uid is null then
    raise exception 'Bitte zuerst anmelden' using errcode = 'P0001';
  end if;
  if p_kind is null or p_kind not in ('idee', 'fehler', 'lob', 'frage') then
    raise exception 'Unbekannte Art' using errcode = 'P0001';
  end if;
  if char_length(b) < 5 then
    raise exception 'Bitte schreib etwas mehr' using errcode = 'P0001';
  end if;
  if char_length(b) > 2000 then
    raise exception 'Zu lang (höchstens 2000 Zeichen)' using errcode = 'P0001';
  end if;
  if (select count(*) from public.feedback where user_id = uid and created_at > now() - interval '1 hour') >= 5
     or (select count(*) from public.feedback where user_id = uid and created_at > now() - interval '1 day') >= 20 then
    raise exception 'Zu viele Rückmeldungen, bitte später noch einmal' using errcode = 'P0001';
  end if;

  -- nur bekannte, kurze Kontextfelder übernehmen
  if jsonb_typeof(p_ctx) = 'object' then
    foreach k in array array['v', 'tab', 'ua', 'lang', 'pwa', 'screen'] loop
      if p_ctx ? k and jsonb_typeof(p_ctx -> k) in ('string', 'number', 'boolean') then
        c := c || jsonb_build_object(k, left(p_ctx ->> k, 200));
      end if;
    end loop;
  end if;

  select p.nickname into nick from public.players p
   where p.user_id = uid and p.kind = 'account' and p.deleted_at is null limit 1;

  insert into public.feedback (user_id, nick, kind, body, ctx)
  values (uid, coalesce(nick, 'Unbekannt'), p_kind, b, c)
  returning id into new_id;
  return new_id;
end;
$$;
revoke execute on function public.send_feedback(text, text, jsonb) from public, anon;
grant execute on function public.send_feedback(text, text, jsonb) to authenticated;

-- Admin: Liste (neueste zuerst) mit Zahl der neuen
create function public.admin_feedback(p_status text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Kein Zugriff' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'neu', (select count(*) from public.feedback where status = 'neu'),
    'gesamt', (select count(*) from public.feedback),
    'items', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
        select f.id, f.nick, f.kind, f.body, f.ctx, f.status, f.created_at
          from public.feedback f
         where p_status is null or f.status = p_status
         order by f.created_at desc limit 100) x), '[]'::jsonb));
end;
$$;
revoke execute on function public.admin_feedback(text) from public, anon;
grant execute on function public.admin_feedback(text) to authenticated;

create function public.admin_feedback_set(p_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Kein Zugriff' using errcode = '42501';
  end if;
  if p_status not in ('neu', 'gelesen', 'erledigt') then
    raise exception 'Unbekannter Status' using errcode = 'P0001';
  end if;
  update public.feedback set status = p_status where id = p_id;
end;
$$;
revoke execute on function public.admin_feedback_set(uuid, text) from public, anon;
grant execute on function public.admin_feedback_set(uuid, text) to authenticated;

create function public.admin_feedback_delete(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Kein Zugriff' using errcode = '42501';
  end if;
  delete from public.feedback where id = p_id;
end;
$$;
revoke execute on function public.admin_feedback_delete(uuid) from public, anon;
grant execute on function public.admin_feedback_delete(uuid) to authenticated;

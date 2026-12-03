-- Nachweis der Zustimmung zu Datenschutz-Kenntnisnahme und Nutzungsregeln (v3.41)
--
-- Je Konto und Textversion eine Zeile. Die Version ist das Datum der Textfassung (JJJJ-MM-TT).
-- Geschrieben wird nur über accept_legal() – ein Konto kann nur für sich selbst zustimmen,
-- und eine Zeile lässt sich weder ändern noch nachträglich verfälschen.
-- Beim Löschen des Kontos verschwinden die Zeilen mit (on delete cascade).

create table public.legal_accepts (
  user_id     uuid not null references auth.users (id) on delete cascade,
  version     text not null check (version ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  accepted_at timestamptz not null default now(),
  primary key (user_id, version)
);

alter table public.legal_accepts enable row level security;
revoke all on public.legal_accepts from anon, authenticated;
grant select on public.legal_accepts to authenticated;
create policy legal_accepts_select on public.legal_accepts
  for select to authenticated using (user_id = auth.uid());

create function public.accept_legal(p_version text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet' using errcode = '28000'; end if;
  if p_version is null or p_version !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    raise exception 'Ungültige Version' using errcode = '22023';
  end if;
  insert into public.legal_accepts (user_id, version) values (auth.uid(), p_version)
    on conflict (user_id, version) do nothing;
end $$;

revoke execute on function public.accept_legal(text) from public, anon;
grant execute on function public.accept_legal(text) to authenticated;

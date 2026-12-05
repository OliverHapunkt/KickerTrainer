-- Betrieb (v3.48): Zahlen für den Betreiber
--
-- Nur Konten in public.admins dürfen admin_stats() aufrufen; die Prüfung läuft in der Datenbank.
-- Es kommen ausschließlich Zahlen, Verläufe und bei den neuen Registrierungen Nickname, Datum und
-- Kontoart zurück. Einzelne Spiele, Tore oder Trainingsdaten einzelner Personen gibt die Funktion nicht heraus.

create table public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);
alter table public.admins enable row level security;
revoke all on public.admins from anon, authenticated;

-- Betreiber: Konto „OliverH“
insert into public.admins (user_id)
select user_id from public.players
 where id = 'aa3683ec-2b48-4706-834e-28ccaa2c2320' and kind = 'account' and user_id is not null
on conflict do nothing;

create function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select exists (select 1 from public.admins where user_id = auth.uid()) $$;

create function public.admin_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  j jsonb;
  tz constant text := 'Europe/Berlin';
begin
  if not public.is_admin() then
    raise exception 'Kein Zugriff' using errcode = '42501';
  end if;

  with
  days as (select d::date as d from generate_series((now() at time zone tz)::date - 29, (now() at time zone tz)::date, interval '1 day') d),
  acc as (
    select p.id, p.user_id, p.nickname, p.created_at, p.ranking_opt_in, p.profile_vis,
           (u.email like '%@code.kickertrainer.invalid') as is_code
      from public.players p left join auth.users u on u.id = p.user_id
     where p.kind = 'account' and p.deleted_at is null
  ),
  played as (  -- gespielte (nicht abgebrochene) Spiele
    select m.* from public.matches m where m.state in ('finished', 'confirmed', 'disputed')
  ),
  act_match as (
    select mp.player_id, m.created_at from public.match_players mp join played m on m.id = mp.match_id
  ),
  per_acc as (
    select a.id,
           (select count(*) from act_match x where x.player_id = a.id) as games,
           (select count(*) from public.sessions s where s.user_id = a.user_id) as trainings
      from acc a
  )
  select jsonb_build_object(
    'stand', now(),
    'konten', jsonb_build_object(
      'gesamt', (select count(*) from acc),
      'tage7',  (select count(*) from acc where created_at > now() - interval '7 days'),
      'tage30', (select count(*) from acc where created_at > now() - interval '30 days'),
      'code',   (select count(*) from acc where is_code),
      'email',  (select count(*) from acc where not coalesce(is_code, false)),
      'gaeste', (select count(*) from public.players where kind = 'guest' and deleted_at is null),
      'verlauf', (select jsonb_agg(jsonb_build_array(days.d, (select count(*) from acc where (created_at at time zone tz)::date = days.d)) order by days.d) from days),
      'neu', coalesce((select jsonb_agg(jsonb_build_object('nick', n.nickname, 'at', n.created_at, 'art', case when n.is_code then 'Code' else 'E-Mail' end,
                                                           'spiele', pa.games, 'training', pa.trainings) order by n.created_at desc)
                         from (select * from acc order by created_at desc limit 15) n join per_acc pa on pa.id = n.id), '[]'::jsonb)
    ),
    'aktiv', jsonb_build_object(
      'spiel7',  (select count(distinct player_id) from act_match x join acc a on a.id = x.player_id where x.created_at > now() - interval '7 days'),
      'spiel30', (select count(distinct player_id) from act_match x join acc a on a.id = x.player_id where x.created_at > now() - interval '30 days'),
      'training7',  (select count(distinct user_id) from public.sessions where started_at > now() - interval '7 days'),
      'training30', (select count(distinct user_id) from public.sessions where started_at > now() - interval '30 days')
    ),
    'spiele', jsonb_build_object(
      'gespielt', (select count(*) from played),
      'tage7',  (select count(*) from played where created_at > now() - interval '7 days'),
      'tage30', (select count(*) from played where created_at > now() - interval '30 days'),
      'verlauf', (select jsonb_agg(jsonb_build_array(days.d, (select count(*) from played where (created_at at time zone tz)::date = days.d)) order by days.d) from days),
      'abgebrochen', (select count(*) from public.matches where state = 'cancelled'),
      'offen', (select count(*) from public.matches where state in ('lobby', 'running')),
      'einzel', (select count(*) from played where mode = 'single'),
      'doppel', (select count(*) from played where mode = 'double'),
      'wertung', (select count(*) from played where category = 'ranked'),
      'locker', (select count(*) from played where category = 'casual'),
      'mit_toren', (select count(*) from played where detail = 'full'),
      'bestaetigt', (select count(*) from played where state = 'confirmed'),
      'strittig', (select count(*) from played where state = 'disputed'),
      'minuten', (select round(avg(played_ms) / 60000.0, 1) from played where played_ms > 0)
    ),
    'lobbys', jsonb_build_object(
      'gesamt', (select count(*) from public.lobbies),
      'tage30', (select count(*) from public.lobbies where created_at > now() - interval '30 days'),
      'spieler', (select round(avg(c), 1) from (select count(*) c from public.lobby_members group by lobby_id) q),
      'spiele', (select round(avg(c), 1) from (select count(*) c from public.matches where lobby_id is not null group by lobby_id) q),
      'mehrere', (select count(*) from (select 1 from public.matches where lobby_id is not null group by lobby_id having count(*) >= 2) q),
      'ohne_spiel', (select count(*) from public.lobbies l where not exists (select 1 from public.matches m where m.lobby_id = l.id))
    ),
    'gruppen', jsonb_build_object(
      'gruppen', (select count(*) from public.groups),
      'mitglieder', (select count(*) from public.group_members),
      'teams_benannt', (select count(*) from public.teams)
    ),
    'training', jsonb_build_object(
      'einheiten', (select count(*) from public.sessions),
      'tage7',  (select count(*) from public.sessions where started_at > now() - interval '7 days'),
      'tage30', (select count(*) from public.sessions where started_at > now() - interval '30 days'),
      'schuesse', (select count(*) from public.shots),
      'verlauf', (select jsonb_agg(jsonb_build_array(days.d, (select count(*) from public.sessions where (started_at at time zone tz)::date = days.d)) order by days.d) from days)
    ),
    'bindung', jsonb_build_object(
      'konten', (select count(*) from per_acc),
      'ein_spiel', (select count(*) from per_acc where games >= 1),
      'drei_spiele', (select count(*) from per_acc where games >= 3),
      'training', (select count(*) from per_acc where trainings >= 1),
      'beides', (select count(*) from per_acc where trainings >= 1 and games >= 1),
      'weder', (select count(*) from per_acc where trainings = 0 and games = 0)
    ),
    'zustimmung', jsonb_build_object(
      'rangliste', (select count(*) from acc where ranking_opt_in),
      'profil_privat', (select count(*) from acc where profile_vis = 'private'),
      'rechtliches', (select count(distinct user_id) from public.legal_accepts)
    )
  ) into j;
  return j;
end $$;

revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;
revoke execute on function public.admin_stats() from public, anon;
grant execute on function public.admin_stats() to authenticated;

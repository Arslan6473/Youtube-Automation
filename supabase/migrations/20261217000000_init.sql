-- AI Cartoon Factory schema.
-- Access model: signed-in users may READ their own rows. They may write only the tables that hold their own
-- preferences (profiles, characters). Pipeline state, jobs, provider settings and YouTube data are written by
-- the server with the service role after it has checked ownership, so a browser cannot forge a status or skip approval.
-- Secrets live in user_secrets, which no browser role can touch at all.

create or replace function public.touch_updated_at() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end $$;

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (char_length(display_name) <= 60),
  seeded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.characters (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  slug text not null check (slug ~ '^[a-z][a-z0-9_]{1,23}$'),
  name text not null check (char_length(name) between 1 and 30),
  personality text not null,
  description text not null,
  appearance jsonb not null,
  voice jsonb not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, slug)
);

create table public.episodes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','generating','ready_to_render','rendering','awaiting_approval','uploading','published','failed','rejected')),
  failed_stage text check (failed_stage in ('story','scenes','audio','render','validation','upload')),
  error text,
  origin text not null default 'manual' check (origin in ('manual','scheduled')),
  slot_date date,
  publish_at timestamptz,
  category text not null,
  language text not null,
  duration_sec int not null check (duration_sec between 30 and 60),
  premise text,
  requested_characters text[] not null default '{}',
  title text,
  summary text,
  story jsonb,
  cast_snapshot jsonb,
  metadata jsonb,
  ai_provider text,
  seed int not null default (floor(random() * 1000000000))::int,
  video_path text,
  thumbnail_path text,
  video_report jsonb,
  rendered_at timestamptz,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- One scheduled episode per calendar day, however many times the scheduler fires.
  constraint one_scheduled_episode_per_day unique (user_id, slot_date),
  constraint slot_matches_origin check ((origin = 'scheduled') = (slot_date is not null))
);
create index episodes_user_created on public.episodes (user_id, created_at desc);
create index episodes_user_status on public.episodes (user_id, status);

create table public.episode_scenes (
  id uuid primary key default gen_random_uuid(),
  episode_id uuid not null references public.episodes (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  idx int not null check (idx >= 0),
  background text not null,
  description text not null,
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (episode_id, idx)
);
create index episode_scenes_user on public.episode_scenes (user_id);

create table public.generated_assets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  episode_id uuid not null references public.episodes (id) on delete cascade,
  kind text not null check (kind in ('video','thumbnail')),
  path text not null unique,
  mime text not null,
  size_bytes bigint not null default 0,
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);
create index generated_assets_episode on public.generated_assets (episode_id, created_at desc);
create index generated_assets_user on public.generated_assets (user_id);

create table public.audio_assets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  episode_id uuid not null references public.episodes (id) on delete cascade,
  beat_id text not null check (beat_id ~ '^s[0-9]+b[0-9]+$'),
  source text not null check (source in ('generated','recorded')),
  provider text,
  -- Hash of text, voice and provider. A mismatch means the line changed and the take is stale.
  fingerprint text not null,
  duration_sec real not null check (duration_sec > 0),
  path text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (episode_id, beat_id)
);
create index audio_assets_user on public.audio_assets (user_id);

create table public.ai_providers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('gemini','groq','openrouter','openai_compatible','mock')),
  label text not null check (char_length(label) between 1 and 60),
  base_url text,
  model text not null,
  priority int not null default 100,
  enabled boolean not null default true,
  has_key boolean not null default false,
  last_test_at timestamptz,
  last_test_ok boolean,
  last_test_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index ai_providers_user on public.ai_providers (user_id, priority);

create table public.youtube_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users (id) on delete cascade,
  channel_id text not null,
  channel_title text not null,
  thumbnail_url text,
  status text not null default 'connected' check (status in ('connected','reauth_required')),
  public_enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.publishing_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  episode_id uuid not null references public.episodes (id) on delete cascade,
  status text not null default 'queued' check (status in ('queued','uploading','published','failed')),
  privacy text not null default 'private' check (privacy in ('private','unlisted','public')),
  publish_at timestamptz,
  bytes_total bigint,
  bytes_sent bigint not null default 0,
  attempts int not null default 0,
  lease_until timestamptz,
  error text,
  youtube_video_id text unique,
  youtube_url text,
  actual_privacy text,
  youtube_status text,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- An episode can have at most one upload that is active or finished. Retrying reuses the failed row.
create unique index one_live_upload_per_episode on public.publishing_jobs (episode_id) where status in ('queued','uploading','published');
create index publishing_jobs_user on public.publishing_jobs (user_id, created_at desc);
create index publishing_jobs_open on public.publishing_jobs (status, lease_until) where status in ('queued','uploading');

create table public.generation_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  episode_id uuid not null references public.episodes (id) on delete cascade,
  kind text not null check (kind in ('story','render')),
  status text not null default 'queued' check (status in ('queued','running','succeeded','failed')),
  stage text,
  progress real not null default 0 check (progress between 0 and 1),
  note text,
  attempts int not null default 0,
  max_attempts int not null default 3,
  runner text check (runner in ('browser','worker','server')),
  lease_token uuid,
  lease_until timestamptz,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index one_open_job_per_kind on public.generation_jobs (episode_id, kind) where status in ('queued','running');
create index generation_jobs_open on public.generation_jobs (kind, status, created_at) where status in ('queued','running');
create index generation_jobs_user on public.generation_jobs (user_id);

create table public.automation_settings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users (id) on delete cascade,
  enabled boolean not null default false,
  mode text not null default 'approval' check (mode in ('approval','automatic')),
  publish_time time not null default '18:00',
  timezone text not null default 'UTC',
  category text not null default 'mix',
  language text not null default 'en',
  duration_sec int not null default 40 check (duration_sec between 30 and 60),
  character_slugs text[] not null default '{}',
  tts_provider text not null default 'kokoro' check (tts_provider in ('kokoro','gemini','babble')),
  privacy text not null default 'private' check (privacy in ('private','unlisted','public')),
  made_for_kids boolean not null default false,
  subtitles boolean not null default true,
  voice_volume real not null default 1 check (voice_volume between 0 and 1.5),
  music_volume real not null default 0.5 check (music_volume between 0 and 1),
  sfx_volume real not null default 0.7 check (sfx_volume between 0 and 1),
  retention_days int not null default 7 check (retention_days between 1 and 60),
  last_run_at timestamptz,
  last_run_result text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.generation_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  episode_id uuid references public.episodes (id) on delete cascade,
  stage text,
  level text not null default 'info' check (level in ('info','warn','error')),
  message text not null,
  created_at timestamptz not null default now()
);
create index generation_logs_episode on public.generation_logs (episode_id, created_at desc);
create index generation_logs_user on public.generation_logs (user_id, created_at desc);

-- AES-256-GCM ciphertext only. The key is in the server environment, never in the database.
create table public.user_secrets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('youtube_refresh_token','ai_api_key','upload_session')),
  ref text not null default '',
  ciphertext text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, kind, ref)
);

-- One row per unattended renderer. Automatic mode is only allowed while a healthy one has checked in recently.
create table public.worker_status (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  healthy boolean not null,
  detail text not null,
  last_seen_at timestamptz not null default now()
);

create table public.rate_limits (
  key text primary key,
  window_start timestamptz not null default now(),
  count int not null default 0
);

do $$ declare t text; begin
  foreach t in array array['profiles','characters','episodes','episode_scenes','audio_assets','ai_providers','youtube_accounts','publishing_jobs','generation_jobs','automation_settings','user_secrets'] loop
    execute format('create trigger touch before update on public.%I for each row execute function public.touch_updated_at()', t);
  end loop;
end $$;

-- ------------------------------------------------------------------ new accounts
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id) values (new.id) on conflict do nothing;
  insert into public.automation_settings (user_id) values (new.id) on conflict do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- ------------------------------------------------------------------ job leasing
-- Hands out one render job. SKIP LOCKED plus the lease means two renderers can never hold the same job,
-- and a job whose renderer vanished becomes available again when its lease expires.
create or replace function public.claim_render_job(p_runner text, p_user uuid default null, p_episode uuid default null, p_lease_seconds int default 180)
returns setof public.generation_jobs language plpgsql set search_path = '' as $$
declare j public.generation_jobs;
begin
  select * into j from public.generation_jobs g
   where g.kind = 'render' and g.attempts < g.max_attempts
     and (g.status = 'queued' or (g.status = 'running' and g.lease_until < now()))
     and (p_user is null or g.user_id = p_user) and (p_episode is null or g.episode_id = p_episode)
   order by g.created_at for update skip locked limit 1;
  if not found then return; end if;
  update public.generation_jobs set status = 'running', attempts = attempts + 1, runner = p_runner, lease_token = gen_random_uuid(),
         lease_until = now() + make_interval(secs => p_lease_seconds), stage = 'audio', progress = 0, note = null, error = null
   where id = j.id returning * into j;
  update public.episodes set status = 'rendering', error = null, failed_stage = null where id = j.episode_id;
  return next j;
end $$;

-- Fails jobs that ran out of attempts after their lease expired, so nothing stays "Rendering" forever.
create or replace function public.sweep_stale_jobs() returns int language plpgsql set search_path = '' as $$
declare n int;
begin
  with dead as (
    update public.generation_jobs set status = 'failed', error = coalesce(error, 'The renderer stopped responding')
     where status = 'running' and lease_until < now() and attempts >= max_attempts returning episode_id, kind, error)
  update public.episodes e set status = 'failed', failed_stage = case when d.kind = 'story' then 'story' else 'render' end, error = d.error from dead d where e.id = d.episode_id;
  get diagnostics n = row_count;
  -- Also recover episodes whose job ended but whose own status was never advanced, for example after a server crash.
  update public.episodes e set status = 'failed', failed_stage = case when e.status = 'generating' then 'story' else 'render' end, error = 'Production stopped unexpectedly. Retry to continue.'
   where e.status in ('generating','rendering') and e.updated_at < now() - interval '6 minutes'
     and not exists (select 1 from public.generation_jobs g where g.episode_id = e.id and g.status in ('queued','running'));
  return n;
end $$;

create or replace function public.claim_publishing_job(p_id uuid, p_lease_seconds int default 120)
returns setof public.publishing_jobs language sql set search_path = '' as $$
  update public.publishing_jobs set status = 'uploading', lease_until = now() + make_interval(secs => p_lease_seconds)
   where id = p_id and status in ('queued','uploading') and (lease_until is null or lease_until < now()) returning *;
$$;

create or replace function public.hit_rate_limit(p_key text, p_limit int, p_window_seconds int) returns boolean language plpgsql set search_path = '' as $$
declare c int;
begin
  insert into public.rate_limits as r (key, window_start, count) values (p_key, now(), 1)
  on conflict (key) do update set
    count = case when r.window_start < now() - make_interval(secs => p_window_seconds) then 1 else r.count + 1 end,
    window_start = case when r.window_start < now() - make_interval(secs => p_window_seconds) then now() else r.window_start end
  returning count into c;
  return c <= p_limit;
end $$;

-- ------------------------------------------------------------------ privileges and RLS
-- Explicit grants: newer Supabase projects no longer expose public tables to the Data API by default.
revoke all on all tables in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;
grant usage on schema public to authenticated, service_role;
grant all on all tables in schema public to service_role;
grant execute on all functions in schema public to service_role;

do $$ declare t text; begin
  foreach t in array array['profiles','characters','episodes','episode_scenes','generated_assets','audio_assets','ai_providers','youtube_accounts','publishing_jobs','generation_jobs','automation_settings','generation_logs','user_secrets','worker_status','rate_limits'] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
  foreach t in array array['characters','episodes','episode_scenes','generated_assets','audio_assets','ai_providers','youtube_accounts','publishing_jobs','generation_jobs','automation_settings','generation_logs'] loop
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy "read own" on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t);
  end loop;
end $$;

grant select on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;
create policy "read own" on public.profiles for select to authenticated using ((select auth.uid()) = id);
create policy "update own" on public.profiles for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

grant insert, update, delete on public.characters to authenticated;
create policy "insert own" on public.characters for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "update own" on public.characters for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "delete own" on public.characters for delete to authenticated using ((select auth.uid()) = user_id);

grant select on public.worker_status to authenticated;
create policy "signed in users can see renderer health" on public.worker_status for select to authenticated using (true);
-- user_secrets and rate_limits: RLS on, no policies, no grants. Service role only.

-- ------------------------------------------------------------------ storage
-- Private bucket with no policies: every read and write goes through short-lived signed URLs issued by the server.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', false, 52428800, array['video/mp4','image/jpeg','audio/wav','audio/mpeg','audio/webm','audio/mp4','audio/ogg'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Several YouTube channels per user. The settings row becomes a channel; the YouTube connection and episodes hang off a channel.
-- Runs as one transaction: if any step fails, nothing is applied.
begin;

alter table public.automation_settings rename to channels;
alter table public.channels
  add column name text not null default 'My channel' check (char_length(name) between 1 and 60),
  add column kind text not null default 'comedy' check (kind in ('comedy','tech','city','trending')),
  add column google_client_id text;
alter table public.channels drop constraint automation_settings_user_id_key;
create index channels_user on public.channels (user_id);

-- Safety net for accounts that have data but no settings row, so the backfills below always find a channel.
insert into public.channels (user_id)
select u.user_id from (select user_id from public.youtube_accounts union select user_id from public.episodes) u
where not exists (select 1 from public.channels c where c.user_id = u.user_id);

-- YouTube connection: the YouTube channel id gets its own name, the new channel_id points at our channel.
alter table public.youtube_accounts rename column channel_id to youtube_channel_id;
alter table public.youtube_accounts drop constraint youtube_accounts_user_id_key;
alter table public.youtube_accounts add constraint youtube_accounts_youtube_channel_id_key unique (youtube_channel_id);
alter table public.youtube_accounts add column channel_id uuid references public.channels (id) on delete cascade;
update public.youtube_accounts y set channel_id = (select c.id from public.channels c where c.user_id = y.user_id order by c.created_at, c.id limit 1);
alter table public.youtube_accounts alter column channel_id set not null;
-- A channel that already has a YouTube connection is named after that YouTube channel (clipped to the 60-character limit); the rest keep 'My channel'.
update public.channels c set name = left(btrim(y.channel_title), 60) from public.youtube_accounts y where y.channel_id = c.id and btrim(y.channel_title) <> '';
alter table public.youtube_accounts add constraint youtube_accounts_channel_id_key unique (channel_id);

-- Episodes belong to a channel; one scheduled episode per channel per day.
alter table public.episodes add column channel_id uuid references public.channels (id) on delete restrict;
update public.episodes e set channel_id = (select c.id from public.channels c where c.user_id = e.user_id order by c.created_at, c.id limit 1);
alter table public.episodes alter column channel_id set not null;
alter table public.episodes drop constraint one_scheduled_episode_per_day;
alter table public.episodes add constraint one_scheduled_episode_per_channel_day unique (channel_id, slot_date);
create index episodes_channel_created on public.episodes (channel_id, created_at desc);

alter table public.user_secrets drop constraint user_secrets_kind_check;
alter table public.user_secrets add constraint user_secrets_kind_check
  check (kind in ('youtube_refresh_token','ai_api_key','upload_session','google_client_secret'));

create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id) values (new.id) on conflict do nothing;
  insert into public.channels (user_id, name) values (new.id, 'My channel');
  return new;
end $$;

commit;

-- Per-channel AI providers. A provider with a channel_id belongs to that channel only; a null channel_id is shared by every channel.
-- Existing providers stay shared. Runs as one transaction and can be run again safely.
begin;

-- The pair (id, user_id) lets the foreign key below check that a provider's channel belongs to the provider's owner.
create unique index if not exists channels_id_user on public.channels (id, user_id);

alter table public.ai_providers add column if not exists channel_id uuid;
alter table public.ai_providers drop constraint if exists ai_providers_channel_fkey;
-- Deleting a channel deletes its own providers. A null channel_id is not checked, so shared providers are untouched.
alter table public.ai_providers add constraint ai_providers_channel_fkey foreign key (channel_id, user_id) references public.channels (id, user_id) on delete cascade;
create index if not exists ai_providers_channel on public.ai_providers (channel_id, priority);

commit;

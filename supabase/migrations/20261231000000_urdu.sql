-- Urdu. The language itself needs no schema change (languages are checked by the app), but Kokoro, the in-browser voice,
-- cannot speak Urdu, so a channel may not be set to both. Runs as one transaction and can be run again safely.
-- No live channel uses Urdu yet; the update only matters if this is run after one was set to Urdu with Kokoro.
begin;

update public.channels set tts_provider = 'gemini' where language = 'ur' and tts_provider = 'kokoro';
alter table public.channels drop constraint if exists channels_urdu_voice;
alter table public.channels add constraint channels_urdu_voice check (language <> 'ur' or tts_provider <> 'kokoro');

commit;

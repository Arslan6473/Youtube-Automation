# Four channels, Urdu first: design

Status: draft, waiting for the owner's approval.

## Why

The owner wants one free app to run four YouTube channels, each posting one original video a day, all in Urdu (Hindi when Urdu is not available). More channels on the same free stack means more chances to grow and reach monetization.

## The four channels

| Channel | Google account | Daily video |
|---|---|---|
| Cocabora (exists) | the current account | Comedy cartoon with the existing cast, now in Urdu |
| Tech | hamibro6473 | Animated tech explainer: the cast explains one tech idea or gadget |
| City explorer | arslansarwar6473 | One city in the world: its story, landmarks and food, narrated in Urdu over real photos |
| Trending | arslanhasilpur6473 | An original take on something trending in Pakistan that day |

## Goals

- One login; a channel switcher; each channel has its own YouTube connection, its own Google API keys, schedule, publish mode and privacy.
- Every channel posts one video a day without the owner, as Cocabora does now.
- Urdu by default: script, title, description, voice and subtitles.
- Stays free: Vercel Hobby, Supabase Free, GitHub Actions, free Gemini.

## Non-goals

- More than four channels at first (the design allows more, but limits are tested for four).
- Paid voices, paid stock footage or paid video APIs.
- Live news or videos about real people's private lives.

## Anti-goals (would be a failure even if it works)

- Anything YouTube's monetization rules call mass-produced, slideshow-without-narrative, or reused content.
- One channel's failure (expired login, quota) stopping the others.
- Breaking Cocabora's working daily automation during the change.

## Constraints found in the code

- Today everything is keyed by user: one `youtube_accounts` row, one `automation_settings` row, one scheduled episode per day (`unique (user_id, slot_date)`), and one Google client from Vercel env vars.
- Vercel functions stop after 300 s; one story takes up to about 4 minutes, so a daily run cannot write four stories in one call.
- The renderer draws only the cartoon cast in 12 sets. Kokoro, the in-browser voice, has no Urdu or Hindi.
- Each Google Cloud project in "Testing" expires its login after 7 days: four projects means four reconnects a week until each app is published.

## Approaches considered

1. **Channels inside one app (chosen).** Add a `channels` table and hang settings, connections and episodes off it. One deploy, one worker, one place to look.
2. Four copies of the app, one per channel. No code change, but four Vercel projects, four Supabase projects, four sets of secrets, and every fix deployed four times.
3. One app, but the channel picked only by an env var at deploy time. Same cost as 2 with less clarity.

Chosen: 1. The owner wants them run together, and copies multiply the weekly upkeep.

## Design

### Channels

- New `channels` table: name, kind (`comedy`, `tech`, `city`, `trending`), language, and the settings that today live in `automation_settings`.
- `youtube_accounts`, `episodes`, `publishing_jobs`, `generation_jobs` and logs get a `channel_id`. The daily slot becomes `unique (channel_id, slot_date)`.
- A migration turns today's settings and YouTube connection into a first channel, "Cocabora", so the live automation keeps working.
- Characters stay shared; each channel picks which ones it uses.

### Google keys per channel

- Each channel stores its own Google client ID and secret, encrypted like other secrets. The Vercel env vars stay as the fallback for Cocabora.
- The connect flow carries the channel in its signed `state`, so the callback saves the token on the right channel.
- The YouTube page shows each project's redirect URI to paste into Google Cloud, and each channel's own quota.

### Daily run

- The daily run handles one channel per call and is called again until every channel's day is done, so no call passes 300 s.
- An expired login or a failure on one channel is logged on that channel only.

### Urdu

- Language `ur` added. Stories are written in Urdu script; titles and descriptions in Urdu with a few English keywords for search.
- Voice: Gemini TTS asked for Urdu (`ur-PK`). If a line fails or Urdu is refused, it is retried as Hindi. Kokoro is hidden for Urdu.
- Subtitles: Noto Nastaliq Urdu (free, served from `public/vendor`), drawn right to left.
- Cocabora switches its language to Urdu in its settings.

### Video formats

- **Comedy:** unchanged engine.
- **Characters are Cocabora's only (owner decision, 2026-12-30).** The cartoon cast (Bilal, Sana, Uncle Rafiq, Ammi, Zoya, Mr. Whiskers, Captain Oops) appears only on the comedy channel. Tech, City and Trending show no characters and no people at all.
- **Tech:** an animated explainer made of motion graphics: icons, devices, diagrams, arrows and on-screen Urdu labels that build up scene by scene, with Urdu narration. One idea per video and a correct explanation. No money, investing, crypto or health advice.
- **City:** a photo story: 6 to 10 freely licensed photos from Wikimedia Commons (no key needed), slow pan and zoom, an animated map pin card, Urdu narration and subtitles. Photos of crowds are skipped so no identifiable people are shown. Photo credits go in the description, as the licences require. The script carries real narration (history, facts, food) so it is not a slideshow.
- **Trending:** the YouTube API's most-popular list for Pakistan picks a topic; the video is an original animated explainer in the Tech style (icons, kinetic text, charts), never clips or thumbnails from the source videos. Topics about real people, politics, religion or tragedy are skipped.

### Per-channel AI keys and choosing a kind now (added 2026-12-30, owner request)

- Each channel can have its own AI providers (for example its own Gemini API key), so each channel spends its own free quota. `ai_providers.channel_id` is nullable: null means shared by every channel (all existing rows stay shared). A channel uses its own enabled providers first, in priority order, then the shared ones. The Gemini voice key follows the same rule.
- The AI Providers page lists the current channel's keys and the shared keys separately; a new key can be added to "this channel only" (the default when the user has more than one channel) or "all channels".
- Every kind can be chosen when a channel is created, and the kind can be changed later on the Automation page. A kind that is not built yet makes no daily videos; its pages say "Daily videos start when this format is ready" instead of failing.
- The owner signs in with one login and runs all four channels from it; each channel connects its own Gmail's YouTube channel.

### Order of work

1. Channels and per-channel Google keys, with Cocabora migrated. Ship and check that daily runs still work. (Shipped.)
1b. Per-channel AI keys; every kind selectable now.
2. Urdu (writing, Gemini voice with Hindi fallback, Nastaliq subtitles). Switch Cocabora to Urdu.
3. Tech channel.
4. City channel (the new photo renderer).
5. Trending channel.

Each step ships on its own with tests.

## Calls made by Claude, for the owner to check

- City videos use real photos with narration, not drawn cities.
- Tech and Trending use the existing cartoon cast.
- Trending looks at Pakistan's chart.
- Urdu script, not Roman Urdu, for subtitles and titles.

## Left to the builder

- Exact prompts and props, the photo pan timing, and how many photos per city.
- How the channel switcher looks.
- Checking Gemini's free daily voice limit for four videos; if it is too low, report it before step 2 ships.

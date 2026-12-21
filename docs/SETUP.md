# Setup

Follow the steps in order. Steps 1 to 4 give you a working studio. Steps 5 and 6 add YouTube and unattended rendering.

## 1. Supabase

1. Create a free project at [supabase.com](https://supabase.com/dashboard).
2. Open **SQL Editor**, paste all of `supabase/migrations/20261217000000_init.sql` and run it. It creates the tables, security rules, functions and a private storage bucket named `media`. With the CLI: `supabase link`, then `supabase db push`.
3. Open **Authentication > URL Configuration** and set **Site URL** to your app's address.
4. Copy the project URL, the publishable (or anon) key and the secret (or service_role) key from **Project Settings > API Keys**.

After you create your own account in step 3, turn off **Allow new users to sign up** in Supabase's sign-in settings. `ALLOWED_EMAILS` blocks strangers inside this app. This setting blocks them at Supabase too.

## 2. AI key

Create a free key at [aistudio.google.com/apikey](https://aistudio.google.com/apikey). Use a project without billing, so it can never charge you. [Groq](https://console.groq.com/keys) and [OpenRouter](https://openrouter.ai/keys) also work. Any OpenAI-compatible API can be added on the **AI Providers** page.

The same Gemini key enables Gemini voices.

## 3. Vercel

1. Push this repository to GitHub, then import it at [vercel.com/new](https://vercel.com/new). Keep the detected Next.js settings.
2. Add the variables from the table below for **Production**.
3. Deploy. Open the address, create your account with an email listed in `ALLOWED_EMAILS`, and generate an episode.

`NEXT_PUBLIC_` variables are fixed at build time. Redeploy after you change any of them.

| Variable | Needed for | Value |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Everything | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Everything | Publishable or anon key. Safe in the browser |
| `SUPABASE_SECRET_KEY` | Everything | Secret or service_role key. **Server only** |
| `APP_URL` | YouTube | For example `https://your-app.vercel.app` |
| `TOKEN_ENCRYPTION_KEY` | Saving keys and tokens | `openssl rand -base64 32` |
| `ALLOWED_EMAILS` | Keeping strangers out | Comma-separated emails |
| `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY` | Stories | At least one, or add it in the app |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | YouTube | Step 5 |
| `CRON_SECRET` | Daily schedule | `openssl rand -hex 32` |
| `WORKER_SECRET` | Cloud renderer | `openssl rand -hex 32`, a different value |
| `GITHUB_REPO`, `GITHUB_DISPATCH_TOKEN` | "Start it now" button | Optional, step 6 |
| `GEMINI_TTS_MODEL` | Another Gemini voice model | Optional |

## 4. Daily schedule

`vercel.json` calls `/api/cron/daily` at 01:00 UTC. Vercel adds `CRON_SECRET` to the request by itself, and the app rejects calls without it. Turn on **Make one episode every day** in **Automation Settings**, and set the publishing time and time zone.

The job only starts an episode for a publishing time at least one hour away. To leave enough time for rendering, move the cron and renderer hours to suit your time zone. To test it now:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" https://your-app.vercel.app/api/cron/daily
```

Running it again on the same day does not create a second episode.

## 5. Google Cloud and YouTube

1. Create a project at [console.cloud.google.com](https://console.cloud.google.com).
2. In **APIs & Services > Library**, enable **YouTube Data API v3**.
3. Open **Google Auth Platform** (the OAuth consent screen). Choose **External** and fill in the app name and your email address. Under **Data access**, add the scopes `youtube.upload` and `youtube.readonly`.
4. Under **Audience**, choose **Publish app** so the status is **In production**. In "Testing", Google expires the connection after 7 days.
5. Under **Clients**, create an **OAuth client ID** of type **Web application**. Add this authorised redirect URI, exactly:
   `https://your-app.vercel.app/api/youtube/callback`
   For local work, also add `http://localhost:3000/api/youtube/callback`.
6. Put the client ID and secret in Vercel and redeploy.
7. In the app, open **YouTube Publishing** and choose **Connect YouTube channel**. Because the app is yours and unverified, Google shows a warning. Choose **Advanced**, then continue, and leave both permission boxes ticked.
8. Approve one episode. It uploads as **private**. Check it in YouTube Studio.
9. Turn on **Public publishing**, then choose the privacy in **Automation Settings**. Read [Publishing publicly](../README.md#publishing-publicly) first.

Follow YouTube's rules on original content and on disclosing altered or synthetic content. Set **Made for kids** truthfully: it is a legal declaration.

### Staying monetizable

YouTube's "inauthentic content" policy refuses money to channels that look mass-produced: template stories with little variation, "characters put in the same situation over and over again with the same outcome", distressing or shock content, and AI personas giving health, legal, financial or political advice. The app is built around it:

- Every story is new, and one too close to any of the last 120 episodes is refused and rewritten.
- The premise, the object and the **kind of ending** rotate, so the same character does not fail the same way every day.
- The story rules forbid distress, real danger, and real-world expert advice.
- Uploads answer YouTube's altered or synthetic content question with **no**. YouTube lists fully animated videos as not needing that label, which is for realistic content that could pass for a real person, place or event.

What only you can add: watch videos before or after they go out, delete weak ones, edit scripts, and record your own voice for some lines. The policy can change, so read YouTube's current [channel monetization policies](https://support.google.com/youtube/answer/1311392) before you apply.

## 6. Cloud renderer (optional)

This lets episodes render while your computer is off, and unlocks automatic publishing.

1. In GitHub, open **Settings > Secrets and variables > Actions** and add two repository secrets:
   - `APP_URL`: the same address as in Vercel
   - `WORKER_SECRET`: the same value as in Vercel
2. Open **Actions > Cloud renderer > Run workflow**. The workflow must be on the default branch.
3. When it finishes, **Automation Settings** shows **Cloud renderer ready**. You can now choose **Publish automatically**.

The app treats the renderer as ready for 48 hours after each successful check-in. If it stops, new videos wait for your approval instead of being published unseen.

**Start it from the dashboard.** Create a fine-grained GitHub token limited to this repository, with **Actions: Read and write**. Set `GITHUB_DISPATCH_TOKEN` to the token and `GITHUB_REPO` to `owner/name`. This expects the default branch to be `main`.

**Deployment protection.** The production address must be public. If Vercel protection covers it, create an automation bypass secret in Vercel and save it in GitHub as `VERCEL_BYPASS_SECRET`.

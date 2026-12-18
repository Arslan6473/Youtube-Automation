# Architecture

```
Vercel cron ──> /api/cron/daily ──> AI provider ──> story saved, render job queued
                                                             │
Dashboard tab ───────┐                                       ▼
GitHub Actions ──────┴──> same render code in Chrome ──> MP4 in Supabase Storage
                                                             │
                     server re-checks the file <─────────────┘
                              │
             approval (A) or automatic (B) ──> /api/publishing/[job]/step ──> YouTube
```

| Folder | Contents |
|---|---|
| `src/core` | Pure rules: story schema, timeline, schedule, metadata, statuses, MP4 checks |
| `src/engine` | Drawing, poses, lip sync, voices, sound, export. Runs only in the browser |
| `src/server` | Database, encryption, AI, OAuth, uploads and the daily job |
| `src/app`, `src/components` | Pages and API routes |
| `worker` | Starts Chrome for unattended rendering |
| `supabase/migrations` | Tables, row level security and job-claim functions |

## Decisions

- **One render path.** The dashboard and the cloud renderer run the same function, so a video looks the same from either.
- **Leases.** A renderer claims a job with a token and renews it with a heartbeat. When it disappears, the job returns to the queue, and the old token stops working. Each job gets three attempts.
- **No duplicates.** A unique slot date allows one scheduled episode a day. A unique index allows one upload per episode. Before starting over after a lost upload session, the app searches the channel for a video it may already have created.
- **Uploads through the server.** The browser never receives a Google token. Each call sends one 8 MB piece, which keeps it well inside Vercel's time limit.

## Security

- Google refresh tokens, AI keys and upload session addresses are encrypted with AES-256-GCM and tied to their owner and purpose. They sit in a table that browser roles cannot read.
- Row level security covers every table. Browser roles can only read their own rows, and all changes go through checked API routes.
- The OAuth `state` is signed, expires after ten minutes and is bound to the user and browser.
- Cron and renderer routes need separate secrets, compared in constant time. Dashboard writes must come from the app's own origin.
- Inputs are validated with Zod, and costly routes are rate limited. Custom AI addresses may not point at private networks.
- `WORKER_SECRET` can claim any queued job and run the daily task. It cannot read credentials. Treat it like a password.
- The content security policy allows `'unsafe-inline'` scripts, which Next.js needs for static pages. Nothing in the app inserts user text as HTML.

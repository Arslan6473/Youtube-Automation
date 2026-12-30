# Tech Format Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A channel of kind `tech` makes one narrated motion-graphics explainer a day (Urdu voice, English title), with no characters or people, through the same generate → render → approve → publish flow as comedy.

**Architecture:** The writer returns a small *explainer* JSON (scenes of a layout, icons, short on-screen labels and narration lines). The server converts it into the existing `Story` shape with one virtual cast member, `narrator`, so voices (batched Gemini per speaker), timeline, captions, mixing, encoding, validation, storage, approval and upload all work unchanged. Each converted scene carries an optional `graphic` object; `buildTimeline` copies it onto the timeline scene, and `renderFrame` draws the motion graphic instead of a background and actors whenever a scene has one.

**Tech Stack:** Next 16 App Router, TypeScript, Zod 4, Canvas 2D (OffscreenCanvas-safe), vitest, the e2e suite in `tests/e2e`.

**Spec:** `docs/superpowers/specs/2026-12-29-multi-channel-urdu-design.md` (sections "Video formats" and "Order of work", step 3).

## Global Constraints

- Tech videos show **no characters and no people**: no faces, bodies, hands or human silhouettes, and the cartoon cast never appears. Icons are objects only (devices, symbols, diagrams).
- One idea per video, explained correctly. **No money, investing, crypto, trading, loans or health/medical advice**, no real people, politics or religion, no brand logos or brand names on screen.
- Title, summary, metadata.description, tags and hashtags are plain English (Latin letters); `checkStory` already rejects other scripts — keep it applying to tech stories.
- Narration and on-screen labels follow the episode language (Urdu script for `ur`), and Urdu labels render with the Nastaliq font that `loadFonts(base, true)` loads.
- Length 30–60 s (`VIDEO.minSec`..`VIDEO.maxSec`); the existing re-timing and `LengthError` rules apply unchanged.
- Gemini free voice limit is 10 requests a day per project: narration lines all belong to `narrator`, so the existing per-speaker batching (≤6 lines / ~25 s per request) gives 2–3 requests a video. Do not add per-line requests.
- Comedy behaviour must not change: every existing unit and e2e test keeps passing.
- Icons are lucide icon node data (ISC licence; `lucide-react` 1.94 is installed and each `node_modules/lucide-react/dist/esm/icons/<name>.mjs` holds `__iconData.node`). Copy the 32 icons' node arrays into `ICON_NODES` in `src/engine/graphics/icons.ts` once (a throwaway script is fine), with the ISC licence notice in the file header; do not import from lucide's dist paths at runtime. Where a list id differs from lucide's file name use the closest lucide icon (e.g. `chart` → `chart-column`, `gamepad` → `gamepad-2`, `router` → `router`).
- Do not read or edit `.env*`. Commit with explicit paths; never `git add .`/`-A`.

## Review Focus

- A tech story whose scene has a layout needing more labels/icons than given (e.g. `steps` with 1 label) must still render without throwing or drawing `undefined`.
- An Urdu label longer than the slot must wrap or shrink inside the frame, not overflow off-canvas; right-to-left labels must be drawn right to left.
- A tech channel whose settings still hold a comedy category (`office`) or character slugs from before must still generate (category resolves to a tech topic; characters are ignored).
- Re-rendering / Audio Studio on a tech episode must find the `narrator` cast member (from `cast_snapshot`) — never "Missing characters: narrator".
- The comedy renderer path must be untouched for stories with no `graphic` (pixel-identical frames for an existing comedy timeline).

---

### Task 1: Explainer story, prompt, conversion and server flow

**Files:**
- Create: `src/core/explainer.ts` (schema, topics, prompt, conversion, narrator)
- Modify: `src/core/vocab.ts` (add `TECH_TOPICS`, `TECH_TOPIC_LABELS`, `GRAPHIC_LAYOUTS`, `GRAPHIC_ICONS`, `ACCENTS`)
- Modify: `src/core/story.ts` (optional `graphic` on `sceneSchema`; story `category` accepts tech topics)
- Modify: `src/core/timeline.ts` (copy `graphic` onto `TimelineScene`)
- Modify: `src/core/mock-stories.ts` (a mock explainer for the mock writer, en and ur)
- Modify: `src/server/ai/write-story.ts`, `src/server/ai/providers.ts` (writer picks prompt/parser by format)
- Modify: `src/server/services/episodes.ts` (tech branch in `generateStory` and `createEpisode` "mix")
- Modify: `src/core/channels.ts` (`BUILT_KINDS = ["comedy", "tech"]`), `src/app/api/episodes/generate/route.ts` (category enum accepts tech topics; message no longer says "comedy")
- Test: `tests/unit/explainer.test.ts`

**Interfaces:**
- Produces (in `src/core/vocab.ts`):
  - `TECH_TOPICS = ["how_it_works", "gadgets", "internet", "ai", "phone_tips", "online_safety", "space_tech", "future_tech"] as const`, `TechTopic`, `TECH_TOPIC_LABELS: Record<TechTopic, string>`
  - `GRAPHIC_LAYOUTS = ["hero", "steps", "compare", "cycle", "stat", "list"] as const`, `GraphicLayout`
  - `GRAPHIC_ICONS` — 32 object-only icon ids, exactly: `smartphone, laptop, cpu, wifi, cloud, battery, lock, key, camera, globe, signal, settings, lightbulb, zap, satellite, server, database, mouse, keyboard, headphones, watch, rocket, shield, eye, bug, code, chart, clock, bluetooth, gamepad, monitor, router`
  - `ACCENTS = ["blue", "green", "orange", "pink", "purple", "teal"] as const`
- Produces (in `src/core/story.ts`): `graphicSchema = z.object({ layout: z.enum(GRAPHIC_LAYOUTS), heading: text(48), icons: z.array(z.enum(GRAPHIC_ICONS)).min(1).max(4), labels: z.array(text(40)).max(4), stat: z.string().trim().max(12).nullable(), accent: z.enum(ACCENTS) })`, `type Graphic`; `sceneSchema` gains `graphic: graphicSchema.optional()`.
- Produces (in `src/core/timeline.ts`): `TimelineScene` gains `graphic?: Graphic`.
- Produces (in `src/core/explainer.ts`):
  - `explainerSchema`: `{ title, summary, topic: z.enum(TECH_TOPICS), hook, musicMood, scenes: [{ graphic: graphicSchema, lines: [{ text: string ≤160, pauseAfterMs: int 0..1500 }] 1..4 }] 3..6, metadata: { description, tags, hashtags } }`
  - `NARRATOR = "narrator"`; `narratorCast(language: Language): CastMember` — slug `narrator`, name `Narrator`, voice `{ geminiVoice: "Charon", kokoroVoice: <existing default male Kokoro voice>, pitch: 1, speed: 1 }`, neutral appearance (never drawn).
  - `buildExplainerPrompt(r: ExplainerRequest): { system: string; user: string }` with `ExplainerRequest = { topic: TechTopic; language: Language; durationSec: number; premise?: string; recent: { title: string; summary: string }[]; seed: number }`
  - `parseExplainer(raw: unknown, r: ExplainerRequest): Story` — parses JSON (same tolerance as `parseStory`), validates `explainerSchema`, converts, then runs `checkStory(story, [narratorCast(r.language)])`; throws `StoryError` with paths on failure.
  - `explainerToStory(e, r): Story` — `characters: ["narrator"]`; each scene → `{ background: "office", backgroundDescription: "motion graphics", description: heading, transition: "slide", camera: { move: "static", focus: null }, staging: [{ character: "narrator", position: "offscreen_left", facing: "right", expression: "neutral" }], beats: lines → { text, character: "narrator", expression: "neutral", action: "idle", moveTo: null, sfx: null, pauseAfterMs }, graphic }`; `punchline` = last line's text; `category` = topic; `hook` from the explainer.
- Consumes: `checkStory`, `StoryError`, `findRepeat`, `metadataFromStory`, `writeStory` retry/repair loop.

Writer change: `writeStory` takes an optional `format: "comedy" | "explainer"` in `WriteOptions` (default comedy). For `explainer` it uses `buildExplainerPrompt`/`parseExplainer` and the same repair, repeat and provider-fallback loop. The mock provider returns `mockExplainer(request)` when the request is an explainer request.

Prompt rules the explainer prompt must state (exact intent, wording free): narrator explains ONE idea from the topic for a curious Pakistani teen; first line is a question or surprising fact (hook within 3 s); 3–6 scenes that build the idea step by step; each scene's `graphic.heading` and `labels` are 1–4 word on-screen labels in the episode language; icons only from the list; `stat` only for a real, well-known number (else null); facts must be accurate and timeless (no prices, no dates of releases, no "latest model"); no money/investing/crypto/health advice, real people, politics, religion, brands; title/summary/metadata in plain English; Urdu rules (script, punctuation, natural spoken Urdu, English tech words written in Urdu script) when language is `ur`; about `round((durationSec - 4) * 2.3)` spoken words in total; JSON matching the schema only.

`generateStory` tech branch: skip the cast pick and the "at least two characters" check; resolve `topic` from `ep.category` (a tech topic) — when it is not a tech topic (old comedy setting, or "mix" already resolved to a comedy category) pick a tech topic not used in the channel's last 4 episodes; write with `format: "explainer"`; save `cast_snapshot = [narratorCast(language)]` and `requested_characters = []` so `getCast` returns the narrator. `createEpisode` with category `"mix"` on a tech channel picks from `TECH_TOPICS` (not comedy categories). The log line says "Wrote "<title>" … : N scenes, M lines" as today.

- [ ] **Step 1: Write the failing tests** in `tests/unit/explainer.test.ts`:
  - `mockExplainer` for `ur` and `en` parses with `parseExplainer`, gives `characters: ["narrator"]`, every scene has `graphic`, every beat's character is `narrator`, `checkStory(story, [narratorCast("ur")])` is `[]`, and the Urdu one's beat texts match `/[\u0600-\u06FF]/` while title/description/tags do not.
  - `parseExplainer` rejects an icon not in `GRAPHIC_ICONS` (path contains `icons`), a scene with 0 lines, and an Urdu title (path `title`).
  - `buildExplainerPrompt` for `ur` mentions `Urdu script`, `no money`/`investing`/`crypto` and `health`, `plain English` for title, lists every icon id, and stays under 3800 tokens by the existing `/ 3.6` estimate.
  - `buildTimeline(story)` keeps each scene's `graphic` on `timeline.scenes[i].graphic`; a comedy mock story's timeline scenes have `graphic === undefined`.
  - `writeStory({ format: "explainer", providers: [mockProvider], request })` returns a story whose `category` is the requested topic.
- [ ] **Step 2: Run** `npx vitest run tests/unit/explainer.test.ts` — expect FAIL (module missing).
- [ ] **Step 3: Implement** the files above.
- [ ] **Step 4: Run** `npx tsc --noEmit && npx eslint src tests --quiet && npx vitest run` — all pass (existing 156 + new).
- [ ] **Step 5: Commit** `git add <each file> && git commit -m "Tech format: explainer script, narrator, tech topics and the server flow"`.

### Task 2: Motion-graphics renderer

**Files:**
- Create: `src/engine/graphics/icons.ts` (lucide node data → `Path2D`, cached per icon)
- Create: `src/engine/graphics/explainer.ts` (`drawGraphicScene`)
- Modify: `src/engine/renderer.ts` (dispatch per scene; RTL font check includes graphic text)
- Test: `tests/unit/graphics.test.ts` (pure layout math), plus a browser screenshot check

**Interfaces:**
- Consumes: `TimelineScene.graphic`, `Graphic`, `GRAPHIC_ICONS`, text helpers in `src/engine/text-layout.ts` (`isRtl`, `textFont`, `wrapWords`, `lineHeight`).
- Produces:
  - `iconPath(id: GraphicIcon): Path2D[]` — converts lucide `__iconNode`-style elements (`path`, `circle`, `rect` incl. `rx`, `line`, `polyline`, `polygon`, `ellipse`) on a 24×24 grid into Path2D (stroke-drawn, round caps/joins).
  - `graphicSlots(layout: GraphicLayout, n: number): { x: number; y: number; size: number }[]` — pure positions in the 1080×1920 frame for `n` icons/labels per layout (exported for tests).
  - `drawGraphicScene(ctx: Ctx, g: Graphic, local: number, duration: number, t: number): void` — draws the whole frame for a graphic scene at scene-local time `local` (seconds) of `duration`.
  - `needsRtlFont` also returns true when any scene's `graphic.heading`/`labels` is RTL.

Look (decided): dark navy gradient background (`#0b1530` → `#152a5c`) with a faint animated circuit/grid pattern drifting slowly; accent colour from `graphic.accent` used for icon tiles, arrows and the heading underline; heading at top (y ≈ 300) in the caption font, ≤2 lines, sized to fit 900 px; elements enter staggered over the first 40% of the scene (scale-pop with ease-out-back for icon tiles, draw-on for arrows/lines, fade-up for labels); after entry a gentle idle motion (float ±6 px, slow glow pulse) so no frame is static. Layouts: `hero` one big icon tile centred with orbiting small dots; `steps` 2–4 tiles in a vertical chain joined by drawing arrows, label right of each (left for RTL); `compare` two columns with a "VS" badge; `cycle` 3–4 tiles on a circle with curved arrows; `stat` big animated count-up of `stat` (or the heading if null) with an icon; `list` checklist rows ticking in one by one. Missing labels draw nothing for that slot (never "undefined"); extra icons beyond the layout's capacity are ignored. All drawing stays inside y 180–1480 so the caption area (`CAPTION_Y` 1532) and the Shorts UI stay clear. Scene transitions reuse the renderer's existing transition handling. The title card and captions are drawn on top exactly as for comedy.

- [ ] **Step 1: Write failing tests** in `tests/unit/graphics.test.ts`: `graphicSlots` for every layout and n = 1..4 returns n slots all inside x 60–1020, y 180–1480, with no two slot centres closer than `size`; `iconPath` is not tested in node (Path2D is browser-only) — instead assert every id in `GRAPHIC_ICONS` has node data (export `ICON_NODES` and check keys).
- [ ] **Step 2: Run** `npx vitest run tests/unit/graphics.test.ts` — FAIL.
- [ ] **Step 3: Implement** icons, layouts and the renderer dispatch. A scene without `graphic` takes the existing comedy path unchanged.
- [ ] **Step 4: Browser check:** render frames of `mockExplainer` (ur and en) at 4 times per scene to PNG with the project's existing browser test rig (`tests/browser`), save to `tests/output/tech-*.png`, and look at them: Urdu labels readable and right-to-left, nothing off-frame, no characters drawn. Also render one comedy mock frame and confirm it is unchanged.
- [ ] **Step 5: Run** `npx tsc --noEmit && npx eslint src tests --quiet && npx vitest run` — pass.
- [ ] **Step 6: Commit** with explicit paths: "Tech format: motion-graphics scenes with icons, labels and animated layouts".

### Task 3: Pages and end-to-end

**Files:**
- Modify: `src/components/generate-form.tsx`, `src/app/(app)/generate/page.tsx` (tech form: topic select incl. "Surprise me", language, length, optional idea; no cast picker, no "needs a second character" rule)
- Modify: `src/components/automation-form.tsx`, `src/app/(app)/automation/page.tsx`, `src/app/api/automation/route.ts` (tech channel: "Topic" select over `mix` + `TECH_TOPICS` instead of comedy category; character picker hidden; API accepts tech topics)
- Modify: `tests/e2e/run.mjs`, `tests/e2e/services.mjs` (fake AI returns a valid explainer for explainer prompts)
- Modify: `docs/SETUP.md` (one short paragraph: what a Tech channel makes)

**Interfaces:**
- Consumes: `isBuilt`, `TECH_TOPICS`, `TECH_TOPIC_LABELS`, `/api/episodes/generate` accepting tech topics (Task 1).

- [ ] **Step 1: e2e step** "a tech channel makes a narrated explainer with no characters": create a channel of kind `tech` with its own Gemini key in the fake, set language `ur`/voice `gemini`, open Generate (assert no cast picker, a "Topic" select), generate, wait for render, assert the episode reaches `awaiting_approval`, its story has `characters = ["narrator"]` and every scene has `graphic`, the title has no Urdu letters, and the voice requests for it are ≤ 3 and all `ur`/`hi` with the channel's key; save a screenshot `tech-episode`.
- [ ] **Step 2:** implement the page changes.
- [ ] **Step 3: Run** `npx tsc --noEmit && npx eslint src tests --quiet && npx vitest run && node tests/e2e/run.mjs` — all pass; then `rm -rf .next`.
- [ ] **Step 4: Commit** with explicit paths: "Tech format: generate and automation pages for tech channels, end-to-end test".

import type { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it } from "vitest";
import { A, B, as, freshDb } from "./pg";

let db: PGlite;
const ep = async (user: string, extra = "", channel = `(select id from channels where user_id='${user}' order by created_at, id limit 1)`) => (await db.query<{ id: string }>(`insert into episodes (user_id, channel_id, category, language, duration_sec${extra ? ", origin, slot_date" : ""}) values ('${user}',${channel},'office','en',40${extra}) returning id`)).rows[0]!.id;
const job = async (user: string, e: string) => (await db.query<{ id: string }>(`insert into generation_jobs (user_id, episode_id, kind) values ('${user}','${e}','render') returning id`)).rows[0]!.id;
beforeEach(async () => { db = await freshDb(); });

describe("row level security", () => {
  it("creates a profile and settings for each new account", async () => {
    expect((await db.query("select * from profiles")).rows).toHaveLength(2);
    expect((await db.query("select * from channels where mode = 'approval' and enabled = false and privacy = 'private'")).rows).toHaveLength(2);
  });
  it("shows users only their own rows", async () => {
    await ep(A); const e = await ep(B); await job(B, e);
    await as(db, "authenticated", A, async () => {
      expect((await db.query("select * from episodes")).rows).toHaveLength(1);
      expect((await db.query("select * from generation_jobs")).rows).toHaveLength(0);
      expect((await db.query("select * from channels")).rows).toHaveLength(1);
      expect((await db.query("select * from profiles")).rows).toHaveLength(1);
    });
  });
  it("blocks anonymous access to every table", async () => {
    const tables = (await db.query<{ tablename: string }>("select tablename from pg_tables where schemaname='public'")).rows;
    expect(tables.length).toBe(15);
    await as(db, "anon", null, async () => { for (const t of tables) await expect(db.query(`select * from ${t.tablename}`)).rejects.toThrow(/permission denied/); });
  });
  it("has RLS enabled on every table", async () => {
    expect((await db.query("select relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where nspname='public' and relkind='r' and not relrowsecurity")).rows).toEqual([]);
  });
  it("hides secrets and rate limits from signed-in users, including the owner", async () => {
    await db.exec(`insert into user_secrets (user_id, kind, ciphertext) values ('${A}','youtube_refresh_token','x')`);
    await as(db, "authenticated", A, async () => { await expect(db.query("select * from user_secrets")).rejects.toThrow(/permission denied/); await expect(db.query("select * from rate_limits")).rejects.toThrow(/permission denied/); });
  });
  it("stops users from forging pipeline state or calling job functions", async () => {
    const e = await ep(A);
    await as(db, "authenticated", A, async () => {
      for (const q of [`update episodes set status='published' where id='${e}'`, `insert into publishing_jobs (user_id, episode_id) values ('${A}','${e}')`, "update channels set mode='automatic'", "update youtube_accounts set public_enabled=true", "select claim_render_job('browser')", "select hit_rate_limit('x',1,1)", "select sweep_stale_jobs()"])
        await expect(db.query(q), q).rejects.toThrow(/permission denied/);
    });
  });
  it("lets users manage their own characters and nobody else's", async () => {
    const ins = (u: string) => db.query(`insert into characters (user_id, slug, name, personality, description, appearance, voice) values ('${u}','bob','Bob','p','d','{}','{}')`);
    await as(db, "authenticated", A, async () => { await ins(A); await expect(ins(B)).rejects.toThrow(/row-level security/); });
    await as(db, "authenticated", B, async () => { expect((await db.query("update characters set name='X' returning id")).rows).toHaveLength(0); expect((await db.query("delete from characters returning id")).rows).toHaveLength(0); });
    await as(db, "authenticated", A, async () => { await expect(db.query(`update characters set user_id='${B}'`)).rejects.toThrow(/row-level security/); });
  });
});

describe("channels", () => {
  it("moves existing settings, connection and episodes onto a first channel", async () => {
    const old = await freshDb({ before: "20261229000000_channels.sql" });
    await old.exec(`update automation_settings set language='hinglish' where user_id='${A}';
      insert into youtube_accounts (user_id, channel_id, channel_title) values ('${A}','UC1',' Cocabora ${"x".repeat(70)}');
      insert into episodes (user_id, category, language, duration_sec) values ('${A}','office','en',40),('${A}','office','en',40)`);
    await old.migrate("20261229000000_channels.sql");
    const ch = (await old.query<{ id: string; language: string }>(`select id, language from channels where user_id='${A}'`)).rows;
    expect(ch).toHaveLength(1); expect(ch[0]!.language).toBe("hinglish");
    // Named after the connected YouTube channel, clipped to 60 characters; an account with no connection keeps the default name.
    expect((await old.query<{ name: string }>(`select name from channels where user_id='${A}'`)).rows[0]!.name).toBe(`Cocabora ${"x".repeat(51)}`);
    expect((await old.query<{ name: string }>(`select name from channels where user_id='${B}'`)).rows.map((r) => r.name)).toEqual(["My channel"]);
    const yt = (await old.query<{ youtube_channel_id: string; channel_id: string }>("select youtube_channel_id, channel_id from youtube_accounts")).rows;
    expect(yt).toEqual([{ youtube_channel_id: "UC1", channel_id: ch[0]!.id }]);
    expect((await old.query<{ channel_id: string }>(`select channel_id from episodes where user_id='${A}'`)).rows.map((r) => r.channel_id)).toEqual([ch[0]!.id, ch[0]!.id]);
  });
  it("allows several channels per user, one scheduled episode per channel per day", async () => {
    const c2 = (await db.query<{ id: string }>(`insert into channels (user_id, name, kind) values ('${A}','Tech','tech') returning id`)).rows[0]!.id;
    await ep(A, ",'scheduled','2026-12-18'"); await ep(A, ",'scheduled','2026-12-18'", `'${c2}'`);
    await expect(ep(A, ",'scheduled','2026-12-18'", `'${c2}'`)).rejects.toThrow(/one_scheduled_episode_per_channel_day/);
  });
  it("refuses one YouTube channel on two channels", async () => {
    const c2 = (await db.query<{ id: string }>(`insert into channels (user_id) values ('${A}') returning id`)).rows[0]!.id;
    const c1 = (await db.query<{ id: string }>(`select id from channels where user_id='${A}' and id<>'${c2}'`)).rows[0]!.id;
    const yt = (c: string) => db.query(`insert into youtube_accounts (user_id, channel_id, youtube_channel_id, channel_title) values ('${A}','${c}','UC1','T')`);
    await yt(c1); await expect(yt(c2)).rejects.toThrow(/youtube_channel_id/);
  });
});

describe("Urdu", () => {
  it("refuses Kokoro on an Urdu channel, and the upgrade moves such a channel to Gemini", async () => {
    await db.exec(`update channels set language='ur', tts_provider='gemini' where user_id='${A}'`);
    await expect(db.exec(`update channels set tts_provider='kokoro' where user_id='${A}'`)).rejects.toThrow(/channels_urdu_voice/);
    await db.exec(`update channels set tts_provider='babble' where user_id='${A}'`);
    const old = await freshDb({ before: "20261231000000_urdu.sql" });
    await old.exec(`update channels set language='ur', tts_provider='kokoro' where user_id='${A}'; update channels set language='en', tts_provider='kokoro' where user_id='${B}'`);
    await old.migrate("20261231000000_urdu.sql"); await old.migrate("20261231000000_urdu.sql"); // safe to run twice
    expect((await old.query("select language, tts_provider from channels order by language")).rows).toEqual([{ language: "en", tts_provider: "kokoro" }, { language: "ur", tts_provider: "gemini" }]);
  });
});

describe("per-channel AI providers", () => {
  const channel = async (user: string) => (await db.query<{ id: string }>(`insert into channels (user_id, name, kind) values ('${user}','Extra','tech') returning id`)).rows[0]!.id;
  const provider = (user: string, ch: string | null) => db.query<{ id: string }>(`insert into ai_providers (user_id, channel_id, kind, label, model) values ('${user}',${ch ? `'${ch}'` : "null"},'gemini','G','m') returning id`).then((r) => r.rows[0]!.id);
  it("keeps providers made before the upgrade shared by every channel", async () => {
    const old = await freshDb({ before: "20261230000000_channel_ai_keys.sql" });
    await old.exec(`insert into ai_providers (user_id, kind, label, model) values ('${A}','gemini','G','m')`);
    await old.migrate("20261230000000_channel_ai_keys.sql"); await old.migrate("20261230000000_channel_ai_keys.sql"); // safe to run twice
    expect((await old.query("select channel_id from ai_providers")).rows).toEqual([{ channel_id: null }]);
  });
  it("lets a provider belong to its owner's channel, never another user's", async () => {
    const mine = await channel(A), theirs = await channel(B);
    await provider(A, null); await provider(A, mine);
    await expect(provider(A, theirs)).rejects.toThrow(/ai_providers_channel_fkey/);
    await expect(db.query(`update ai_providers set channel_id='${theirs}' where channel_id='${mine}'`)).rejects.toThrow(/ai_providers_channel_fkey/);
  });
  it("removes a channel's own providers with the channel and keeps the shared ones", async () => {
    const ch = await channel(A), own = await provider(A, ch), shared = await provider(A, null);
    await db.exec(`delete from channels where id='${ch}'`);
    expect((await db.query<{ id: string }>("select id from ai_providers order by id")).rows.map((r) => r.id)).toEqual([shared]); expect(own).not.toBe(shared);
  });
});

describe("duplicate prevention", () => {
  it("allows one scheduled episode per channel per day", async () => {
    await ep(A, ",'scheduled','2026-12-18'");
    await expect(ep(A, ",'scheduled','2026-12-18'")).rejects.toThrow(/one_scheduled_episode_per_channel_day/);
    await ep(B, ",'scheduled','2026-12-18'"); await ep(A); await ep(A);
  });
  it("allows one open render job per episode", async () => {
    const e = await ep(A); const j = await job(A, e);
    await expect(job(A, e)).rejects.toThrow(/one_open_job_per_kind/);
    await db.exec(`update generation_jobs set status='failed' where id='${j}'`); await job(A, e);
  });
  it("allows one live or finished upload per episode, and unique video ids", async () => {
    const e = await ep(A), e2 = await ep(A), pub = (x: string) => db.query(`insert into publishing_jobs (user_id, episode_id) values ('${A}','${x}')`);
    await pub(e); await expect(pub(e)).rejects.toThrow(/one_live_upload_per_episode/);
    await db.exec("update publishing_jobs set status='published', youtube_video_id='abc'"); await expect(pub(e)).rejects.toThrow(/one_live_upload_per_episode/);
    await pub(e2); await expect(db.query(`update publishing_jobs set youtube_video_id='abc' where episode_id='${e2}'`)).rejects.toThrow(/youtube_video_id/);
  });
});

describe("job leasing", () => {
  const claim = (args = "'worker'") => db.query<{ id: string; attempts: number; lease_token: string }>(`select * from claim_render_job(${args})`).then((r) => r.rows);
  it("gives a job to exactly one renderer and marks the episode", async () => {
    const e = await ep(A); await job(A, e);
    expect(await claim()).toHaveLength(1); expect(await claim()).toHaveLength(0);
    expect((await db.query(`select status from episodes where id='${e}'`)).rows[0]).toEqual({ status: "rendering" });
  });
  it("scopes browser claims to their user", async () => { await job(B, await ep(B)); expect(await claim(`'browser','${A}'`)).toHaveLength(0); expect(await claim(`'browser','${B}'`)).toHaveLength(1); });
  it("re-issues expired leases with a new token, then gives up after max attempts", async () => {
    const e = await ep(A); await job(A, e); const tokens = new Set<string>();
    for (let i = 1; i <= 3; i++) { const [j] = await claim(); expect(j!.attempts).toBe(i); tokens.add(j!.lease_token); await db.exec("update generation_jobs set lease_until = now() - interval '1 second'"); }
    expect(tokens.size).toBe(3); expect(await claim()).toHaveLength(0);
    expect((await db.query<{ n: number }>("select sweep_stale_jobs() n")).rows[0]!.n).toBe(1);
    expect((await db.query(`select status, failed_stage from episodes where id='${e}'`)).rows[0]).toEqual({ status: "failed", failed_stage: "render" });
  });
  it("recovers episodes orphaned by a crash, but not ones still in progress", async () => {
    const e = await ep(A), busy = await ep(A); await job(A, busy); await db.exec(`alter table episodes disable trigger touch; update episodes set status='rendering', updated_at = now() - interval '10 minutes'`);
    await db.query("select sweep_stale_jobs()"); const st = async (id: string) => (await db.query<{ status: string }>(`select status from episodes where id='${id}'`)).rows[0]!.status;
    expect(await st(e)).toBe("failed"); expect(await st(busy)).toBe("rendering");
  });
  it("serialises upload steps", async () => {
    const e = await ep(A), id = (await db.query<{ id: string }>(`insert into publishing_jobs (user_id, episode_id) values ('${A}','${e}') returning id`)).rows[0]!.id;
    const c = () => db.query(`select * from claim_publishing_job('${id}')`).then((r) => r.rows.length);
    expect(await c()).toBe(1); expect(await c()).toBe(0);
  });
  it("rate limits within a window and resets after it", async () => {
    const hit = () => db.query<{ ok: boolean }>("select hit_rate_limit('k',2,60) ok").then((r) => r.rows[0]!.ok);
    expect([await hit(), await hit(), await hit()]).toEqual([true, true, false]);
    await db.exec("update rate_limits set window_start = now() - interval '2 minutes'"); expect(await hit()).toBe(true);
  });
});

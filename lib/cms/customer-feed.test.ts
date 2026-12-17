import { afterEach, beforeEach, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { STUDIO_SUPABASE_URL, loadCustomerFeed, tokenFromAuthorization, type CustomerFeed } from "./customer-feed";

const TOKEN = "0123456789abcdef".repeat(4);
const RPC_URL = `${STUDIO_SUPABASE_URL}/rest/v1/rpc/studio_delivery`;
const ENV_KEYS = ["TIGER_STUDIO_ENV", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"] as const;

const hubSource = () => ({
  branches: [{ id: 1, slug: "tp-hcm", name: "Tiger Quận 1", status: "verified" }],
  promotions: [{ id: 10, slug: "combo-6h", name: "Combo 6h", valid_until: "2026-12-31", promotion_branches: [1] }],
  promotionTiers: [{ id: 100, promotion_id: 10, pay_amount: 50000, receive_amount: 60000 }],
  tournaments: [],
  members: [{ id: 7, display_name: "An", tier: "gold" }],
  leaderboard: [{ id: 8, branch_slug: "tp-hcm", rank: 1, display_name: "Bình", points: 900 }],
  gear: [{ id: 3, name: "Chuột", price: 5000 }],
  qrCodes: [{ id: 4, title: "QR Wifi", image_url: "https://x.supabase.co/storage/v1/object/public/a.png" }],
  studioItems: [
    { id: 20, kind: "slides", title: "Slide 1", body: "Hi", image_url: null, duration_seconds: 8, internal_note: "secret" },
    { id: 21, kind: "announcements", title: "Thông báo", body: "Mở cửa", image_url: null, duration_seconds: null },
  ],
});

const cskhSource = () => ({
  branches: [{ id: 1, slug: "tp-hcm", name: "Tiger Quận 1" }],
  promotions: [{ id: 10, slug: "combo-6h", name: "Combo 6h" }],
  promotionTiers: [{ id: 100, promotion_id: 10, pay_amount: 50000, receive_amount: 60000 }],
  tournaments: [],
  gear: [{ id: 3, name: "Chuột", price: 5000 }],
  faq: [{ id: 5, question: "Giờ mở cửa?", answer: "8h-24h", sort_order: 1 }],
  announcements: [{ id: 6, title: "Bảo trì", body: "Tối nay" }],
  pcTiers: [{ id: 2, slug: "vip", name: "VIP", hourly_price: 20000 }],
});

/** Fake DB state: the RPC reads whatever is in `db`, so tests can hide/restore rows between calls. */
let db: Record<string, unknown>;
let nextResponse: (body: Record<string, unknown>) => Response;

/** Mock CSKH consumer: each sync replaces its whole snapshot, never merges. */
class CskhConsumer {
  snapshot: CustomerFeed["source"] | null = null;
  version: string | null = null;
  async sync(branch: string) {
    const result = await loadCustomerFeed("cskh", branch, TOKEN);
    if (result.ok) {
      this.snapshot = result.feed.source;
      this.version = result.feed.version;
    }
    return result;
  }
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const savedEnv: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const key of ENV_KEYS) savedEnv[key] = process.env[key];
  process.env.TIGER_STUDIO_ENV = "staging";
  process.env.NEXT_PUBLIC_SUPABASE_URL = STUDIO_SUPABASE_URL;
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "test-publishable-key";
  db = { hub: hubSource(), cskh: cskhSource() };
  nextResponse = (body) => jsonResponse({ channel: body.p_channel, branch: body.p_branch, source: db[body.p_channel as string] });
  mock.method(globalThis, "fetch", async (_url: unknown, init?: RequestInit) => nextResponse(JSON.parse(String(init?.body))));
});

afterEach(() => {
  mock.restoreAll();
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
});

const fetchMock = () => globalThis.fetch as unknown as ReturnType<typeof mock.fn>;

describe("tokenFromAuthorization", () => {
  it("accepts only Bearer followed by 64 lowercase hex", () => {
    assert.equal(tokenFromAuthorization(`Bearer ${TOKEN}`), TOKEN);
    assert.equal(tokenFromAuthorization(`bearer ${TOKEN}`), null);
    assert.equal(tokenFromAuthorization(`Bearer  ${TOKEN}`), null);
    assert.equal(tokenFromAuthorization(`Bearer ${TOKEN.toUpperCase()}`), null);
    assert.equal(tokenFromAuthorization(`Bearer ${TOKEN.slice(1)}`), null);
    assert.equal(tokenFromAuthorization(null), null);
  });
});

describe("loadCustomerFeed hub", () => {
  it("POSTs the RPC with only the publishable apikey and the three params", async () => {
    const result = await loadCustomerFeed("hub", "tp-hcm", TOKEN);
    assert.equal(result.ok, true);
    const [url, init] = fetchMock().mock.calls[0].arguments as [string, RequestInit];
    assert.equal(url, RPC_URL);
    assert.equal(init.method, "POST");
    assert.equal(init.redirect, "error");
    assert.equal(init.cache, "no-store");
    assert.ok(init.signal);
    assert.deepEqual(init.headers, {
      apikey: "test-publishable-key",
      "Content-Type": "application/json",
      Accept: "application/json",
    });
    assert.deepEqual(JSON.parse(String(init.body)), { p_channel: "hub", p_branch: "tp-hcm", p_token: TOKEN });
  });

  it("returns the envelope with a sha256 version and projects studio items to public fields", async () => {
    const result = await loadCustomerFeed("hub", "tp-hcm", TOKEN);
    assert.ok(result.ok);
    assert.equal(result.feed.channel, "hub");
    assert.equal(result.feed.branch, "tp-hcm");
    assert.match(result.feed.version, /^[0-9a-f]{64}$/);
    assert.deepEqual(Object.keys(result.feed.source).sort(), [...Object.keys(hubSource())].sort());
    assert.deepEqual(result.feed.source.studioItems[0], {
      id: 20,
      kind: "slides",
      title: "Slide 1",
      body: "Hi",
      image_url: null,
      duration_seconds: 8,
    });
  });

  it("gives the same version for the same source regardless of key order, and a new one when content changes", async () => {
    const first = await loadCustomerFeed("hub", "tp-hcm", TOKEN);
    const reordered = hubSource();
    db.hub = Object.fromEntries(Object.entries(reordered).reverse());
    const second = await loadCustomerFeed("hub", "tp-hcm", TOKEN);
    assert.ok(first.ok && second.ok);
    assert.equal(first.feed.version, second.feed.version);

    const changed = hubSource();
    changed.gear[0].price = 6000;
    db.hub = changed;
    const third = await loadCustomerFeed("hub", "tp-hcm", TOKEN);
    assert.ok(third.ok);
    assert.notEqual(first.feed.version, third.feed.version);
  });

  it("rejects an unexpected source group, a missing group, and non-object rows", async () => {
    db.hub = { ...hubSource(), secret_table: [] };
    assert.deepEqual(await loadCustomerFeed("hub", "tp-hcm", TOKEN), { ok: false, reason: "invalid-response" });

    const missing = hubSource() as Record<string, unknown>;
    delete missing.qrCodes;
    db.hub = missing;
    assert.deepEqual(await loadCustomerFeed("hub", "tp-hcm", TOKEN), { ok: false, reason: "invalid-response" });

    db.hub = { ...hubSource(), gear: ["not-an-object"] };
    assert.deepEqual(await loadCustomerFeed("hub", "tp-hcm", TOKEN), { ok: false, reason: "invalid-response" });
  });

  it("rejects studio items of any kind other than slides or announcements", async () => {
    db.hub = { ...hubSource(), studioItems: [{ id: 30, kind: "air", title: "Air" }] };
    assert.deepEqual(await loadCustomerFeed("hub", "tp-hcm", TOKEN), { ok: false, reason: "invalid-response" });
  });
});

describe("mock CSKH consumer replaces snapshots on hide and restore", () => {
  it("drops a hidden promotion, then restores the original snapshot and version", async () => {
    const consumer = new CskhConsumer();
    assert.deepEqual((await consumer.sync("tp-hcm")).ok, true);
    const original = consumer.snapshot;
    const originalVersion = consumer.version;
    assert.ok(original && originalVersion);
    assert.equal(original.promotions.length, 1);

    // Hide: SQL no longer returns the promotion.
    db.cskh = { ...cskhSource(), promotions: [], promotionTiers: [] };
    assert.equal((await consumer.sync("tp-hcm")).ok, true);
    assert.deepEqual(consumer.snapshot?.promotions, []);
    assert.deepEqual(consumer.snapshot?.promotionTiers, []);
    assert.notEqual(consumer.version, originalVersion);

    // Restore: the promotion comes back and the snapshot equals the original.
    db.cskh = cskhSource();
    assert.equal((await consumer.sync("tp-hcm")).ok, true);
    assert.deepEqual(consumer.snapshot, original);
    assert.equal(consumer.version, originalVersion);
  });

  it("keeps the previous snapshot when the sync fails closed", async () => {
    const consumer = new CskhConsumer();
    await consumer.sync("tp-hcm");
    const before = consumer.snapshot;
    nextResponse = () => jsonResponse(null);
    assert.deepEqual(await consumer.sync("tp-hcm"), { ok: false, reason: "unauthorized" });
    assert.equal(consumer.snapshot, before);
  });

  it("accepts only the CSKH source groups", async () => {
    db.cskh = { ...cskhSource(), members: [], studioItems: [] };
    assert.deepEqual(await loadCustomerFeed("cskh", "tp-hcm", TOKEN), { ok: false, reason: "invalid-response" });
  });
});

describe("loadCustomerFeed negatives", () => {
  it("rejects invalid channel and branch slugs without calling the RPC", async () => {
    assert.deepEqual(await loadCustomerFeed("admin", "tp-hcm", TOKEN), { ok: false, reason: "invalid-input" });
    assert.deepEqual(await loadCustomerFeed("hub", "../etc", TOKEN), { ok: false, reason: "invalid-input" });
    assert.deepEqual(await loadCustomerFeed("hub", "", TOKEN), { ok: false, reason: "invalid-input" });
    assert.equal(fetchMock().mock.callCount(), 0);
  });

  it("rejects missing or malformed tokens without calling the RPC", async () => {
    for (const token of [null, "", TOKEN.toUpperCase(), TOKEN.slice(1), `${TOKEN}0`, "z".repeat(64)]) {
      assert.deepEqual(await loadCustomerFeed("hub", "tp-hcm", token), { ok: false, reason: "unauthorized" });
    }
    assert.equal(fetchMock().mock.callCount(), 0);
  });

  it("maps a null RPC result (unknown or unauthorized token) to unauthorized", async () => {
    nextResponse = () => jsonResponse(null);
    assert.deepEqual(await loadCustomerFeed("hub", "tp-hcm", TOKEN), { ok: false, reason: "unauthorized" });
  });

  it("rejects a response whose channel or branch does not match the request", async () => {
    nextResponse = (body) => jsonResponse({ channel: "cskh", branch: body.p_branch, source: db.hub });
    assert.deepEqual(await loadCustomerFeed("hub", "tp-hcm", TOKEN), { ok: false, reason: "invalid-response" });
    nextResponse = (body) => jsonResponse({ channel: body.p_channel, branch: "tp-q1", source: db.hub });
    assert.deepEqual(await loadCustomerFeed("hub", "tp-hcm", TOKEN), { ok: false, reason: "invalid-response" });
  });

  it("rejects non-JSON bodies", async () => {
    nextResponse = () => new Response("<html>oops</html>", { status: 200 });
    assert.deepEqual(await loadCustomerFeed("hub", "tp-hcm", TOKEN), { ok: false, reason: "invalid-response" });
  });

  it("fails closed on non-2xx responses", async () => {
    nextResponse = () => jsonResponse({ message: "boom" }, 500);
    assert.deepEqual(await loadCustomerFeed("hub", "tp-hcm", TOKEN), { ok: false, reason: "upstream" });
  });

  it("fails closed when fetch rejects, including redirects blocked by redirect: error", async () => {
    mock.restoreAll();
    mock.method(globalThis, "fetch", async () => {
      throw new TypeError("fetch failed: redirect mode is set to error");
    });
    assert.deepEqual(await loadCustomerFeed("hub", "tp-hcm", TOKEN), { ok: false, reason: "upstream" });
  });

  it("does not call the RPC unless the staging env gate matches exactly", async () => {
    const gates: Array<[string, string | undefined, string | undefined]> = [
      ["production env", "production", STUDIO_SUPABASE_URL],
      ["unset env", undefined, STUDIO_SUPABASE_URL],
      ["other project URL", "staging", "https://example.supabase.co"],
      ["URL with trailing slash", "staging", `${STUDIO_SUPABASE_URL}/`],
    ];
    for (const [, envValue, urlValue] of gates) {
      if (envValue === undefined) delete process.env.TIGER_STUDIO_ENV;
      else process.env.TIGER_STUDIO_ENV = envValue;
      if (urlValue === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
      else process.env.NEXT_PUBLIC_SUPABASE_URL = urlValue;
      assert.deepEqual(await loadCustomerFeed("hub", "tp-hcm", TOKEN), { ok: false, reason: "disabled" });
    }
    assert.equal(fetchMock().mock.callCount(), 0);
  });
});

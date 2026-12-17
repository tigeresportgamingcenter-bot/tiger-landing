import { createHash } from "node:crypto";

// Staging only. The gate below fails closed unless the configured Supabase URL is exactly this project.
export const STUDIO_SUPABASE_URL = "https://kstvtiakoaljskbajmbt.supabase.co";
const RPC_URL = `${STUDIO_SUPABASE_URL}/rest/v1/rpc/studio_delivery`;
const TIMEOUT_MS = 5000;
const MAX_CHARS = 2_000_000;
const BRANCH_SLUG = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;
const TOKEN = /^[0-9a-f]{64}$/;

export const feedChannels = ["hub", "cskh"] as const;
export type FeedChannel = (typeof feedChannels)[number];

export type FeedRow = Record<string, unknown>;
export type FeedSource = Record<string, FeedRow[]>;
export type CustomerFeed = { channel: FeedChannel; branch: string; version: string; source: FeedSource };
export type FeedFailure = "invalid-input" | "unauthorized" | "disabled" | "upstream" | "invalid-response";
export type FeedResult = { ok: true; feed: CustomerFeed } | { ok: false; reason: FeedFailure };

const sourceGroups: Record<FeedChannel, readonly string[]> = {
  hub: ["branches", "promotions", "promotionTiers", "tournaments", "members", "leaderboard", "gear", "qrCodes", "studioItems"],
  cskh: ["branches", "promotions", "promotionTiers", "tournaments", "gear", "faq", "announcements", "pcTiers"],
};
// Only slides and announcements may leave through the hub feed, and only these public fields.
const studioKinds = ["slides", "announcements"];
const studioFields = ["id", "kind", "title", "body", "image_url", "duration_seconds"];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isChannel(value: unknown): value is FeedChannel {
  return typeof value === "string" && (feedChannels as readonly string[]).includes(value);
}

/** Lấy token từ header "Authorization: Bearer <64 hex>". Trả null nếu sai định dạng. */
export function tokenFromAuthorization(header: string | null): string | null {
  const match = /^Bearer ([0-9a-f]{64})$/.exec(header ?? "");
  return match ? match[1] : null;
}

function stagingEnabled() {
  return (
    process.env.TIGER_STUDIO_ENV === "staging" &&
    process.env.NEXT_PUBLIC_SUPABASE_URL === STUDIO_SUPABASE_URL &&
    Boolean(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY)
  );
}

// Stable JSON: sorted keys at every level, so the same source always hashes the same.
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (isPlainObject(value))
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
      .join(",")}}`;
  return JSON.stringify(value);
}

function studioRows(rows: FeedRow[]): FeedRow[] | null {
  const out: FeedRow[] = [];
  for (const row of rows) {
    if (!studioKinds.includes(String(row.kind))) return null;
    out.push(Object.fromEntries(studioFields.filter((field) => field in row).map((field) => [field, row[field]])));
  }
  return out;
}

function validSource(channel: FeedChannel, value: unknown): FeedSource | null {
  if (!isPlainObject(value)) return null;
  const want = [...sourceGroups[channel]].sort();
  const got = Object.keys(value).sort();
  if (got.length !== want.length || got.some((key, index) => key !== want[index])) return null;
  const source: FeedSource = {};
  for (const group of sourceGroups[channel]) {
    const rows = value[group];
    if (!Array.isArray(rows) || !rows.every(isPlainObject)) return null;
    const typed = rows as FeedRow[];
    const safe = channel === "hub" && group === "studioItems" ? studioRows(typed) : typed;
    if (!safe) return null;
    source[group] = safe;
  }
  return source;
}

export function feedVersion(source: FeedSource) {
  return createHash("sha256").update(canonical(source)).digest("hex");
}

/**
 * Đọc snapshot khách hàng qua RPC studio_delivery (chỉ staging).
 * Mọi lỗi đều đóng: không có dữ liệu thì trả lý do, không trả dữ liệu một phần.
 */
export async function loadCustomerFeed(channel: unknown, branch: unknown, token: string | null): Promise<FeedResult> {
  if (!isChannel(channel) || typeof branch !== "string" || !BRANCH_SLUG.test(branch)) return { ok: false, reason: "invalid-input" };
  if (!token || !TOKEN.test(token)) return { ok: false, reason: "unauthorized" };
  if (!stagingEnabled()) return { ok: false, reason: "disabled" };

  let response: Response;
  try {
    response = await fetch(RPC_URL, {
      method: "POST",
      headers: {
        apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "",
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ p_channel: channel, p_branch: branch, p_token: token }),
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    return { ok: false, reason: "upstream" };
  }
  if (!response.ok) return { ok: false, reason: "upstream" };

  let payload: unknown;
  try {
    const text = await response.text();
    if (text.length > MAX_CHARS) return { ok: false, reason: "invalid-response" };
    payload = JSON.parse(text);
  } catch {
    return { ok: false, reason: "invalid-response" };
  }
  // DB returns null for an unknown or unauthorized token/channel/branch.
  if (payload === null) return { ok: false, reason: "unauthorized" };
  if (!isPlainObject(payload) || payload.channel !== channel || payload.branch !== branch) return { ok: false, reason: "invalid-response" };

  const source = validSource(channel, payload.source);
  if (!source) return { ok: false, reason: "invalid-response" };
  return { ok: true, feed: { channel, branch, version: feedVersion(source), source } };
}

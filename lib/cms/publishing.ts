import { createClient } from "@supabase/supabase-js";
import { modules } from "@/lib/admin/config";
import { normalizeRecord } from "@/lib/admin/data";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { verifyCommand } from "./command";
import { localTime } from "./scheduling";
import { buildPayload, resources, promotionTierPayload, type Resource } from "./validation";
type Row = Record<string, unknown>;
const uuid = (v: unknown) => typeof v === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(v);
function check(ok: unknown): asserts ok {
  if (!ok) throw Error("clarify");
}
function prepare(resource: Resource, module: string, row: Row | null, fields: Row) {
  check(fields && typeof fields === "object" && !Array.isArray(fields) && Object.keys(fields).length);
  const form = new FormData();
  const base = normalizeRecord(resource, row ?? {}, (row?._tiers ?? []) as Row[]);
  if (resource === "studio_items") base.kind = module;
  for (const [k, v] of Object.entries({ ...base, ...fields })) {
    if (v == null || typeof v === "object") continue;
    form.set(
      k,
      typeof v === "boolean"
        ? v
          ? "on"
          : ""
        : !(k in fields) && ["starts_at", "ends_at", "registration_closes_at"].includes(k)
          ? localTime(v)
          : String(v),
    );
  }
  if ("album_image" in fields) {
    check(Array.isArray(fields.album_image) && fields.album_image.every((x) => typeof x === "string"));
    for (const x of fields.album_image) form.append("album_image", x);
  }
  const all = buildPayload(resource, form);
  if (module === "recaps") check(row?.status === "completed" && all.status === "completed");
  if (row?.promotion_type === "topup_bonus" && all.promotion_type !== "topup_bonus") throw Error("clarify");
  if (resource === "promotions" && "extend" in fields) check(!("valid_until" in fields || "branch_ids" in fields));
  if (resource === "tournaments" && all.status === "registration_open") check(Boolean(all.registration_url));
  if (resource === "faq_items") check(all.question && all.answer);
  if (resource === "studio_items") check(all.title);
  if (["branches", "promotions", "tournaments", "gear_items", "pc_tiers"].includes(resource)) check(all.name);
  if (["branches", "promotions", "tournaments", "pc_tiers"].includes(resource))
    check(typeof all.slug === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(all.slug));
  const data: Row = row ? {} : { ...all };
  const out: Row = { data };
  const target = (k: string) => {
    check(Object.hasOwn(all, k));
    data[k] = all[k];
  };
  for (const [k, v] of Object.entries(fields)) {
    if (resource === "promotions") {
      if (k === "branch_ids") {
        check(Array.isArray(v) && v.every(uuid));
        data.branch_ids = v.length ? v : null;
        if (!v.length) data.branch_scope = null;
        continue;
      }
      if (k === "extend") {
        const { branch_id, valid_until } = v as Row;
        check(row && uuid(branch_id) && typeof valid_until === "string" && /^\d{4}-\d\d-\d\d$/.test(valid_until));
        const dates = row._dates as Row[];
        check(valid_until > String(dates.find((x) => x.branch_id === branch_id)?.valid_until ?? row.valid_until));
        out.dates = [...dates.filter((x) => x.branch_id !== branch_id), { branch_id, valid_until }];
        data.valid_until = all.valid_until;
        continue;
      }
      if (/^tier_[1-9]\d{0,2}_(pay_amount|receive_amount|bonus_amount|sort_order|note)$/.test(k)) {
        check(all.promotion_type === "topup_bonus");
        out.tiers = promotionTierPayload(form);
        data.promotion_type = all.promotion_type;
        continue;
      }
    }
    if (k === "album_image") {
      target("recap_album");
      continue;
    }
    check(typeof v === "boolean" || typeof v === "string" || typeof v === "number" || v === null);
    if (/^top_[123](_image)?$/.test(k)) {
      target("placements");
      continue;
    }
    if (/^highlight_[1-5]$/.test(k)) {
      target("highlights");
      continue;
    }
    if (/^spec_[1-5]$/.test(k)) {
      target("specs");
      continue;
    }
    check(
      !["kind", "registration_open", "placements", "specs", "highlights", "recap_album", "period_label", "branch_scope"].includes(k) ||
        (k === "branch_scope" && resource !== "promotions"),
    );
    target(k);
    if (typeof all[k] === "boolean") check(v === all[k]);
    if (["category", "promotion_type", "display_group", "price_unit", "period_type", "media_type", "video_provider"].includes(k))
      check(v === all[k]);
    if (k === "status" && resource === "tournaments") target("registration_open");
    if (k === "honor_month") target("period_label");
    if (k === "video_url" && "video_provider" in all) target("video_provider");
    if (k === "video_url" && resource === "gear_items" && v && !all.video_url) target("youtube_url");
  }
  if (!row) check("published" in fields && "verified" in fields);
  if (resource === "promotions" && all.promotion_type === "topup_bonus") check(((out.tiers ?? row?._tiers) as Row[])?.length);
  if (resource === "promotions" && "promotion_type" in fields && all.promotion_type === "topup_bonus") data.price = null;
  for (const v of Object.values(data)) check(typeof v !== "number" || Number.isFinite(v));
  return out;
}
const instant = (s: unknown) => typeof s === "string" && /(Z|\+07:00)$/.test(s) && Number.isFinite(Date.parse(s));
let worker: ReturnType<typeof connect> | undefined;
async function connect() {
  const config = getSupabaseConfig();
  const db = createClient(config.url, config.key, { auth: { autoRefreshToken: false, persistSession: false } });
  const email = process.env.STUDIO_WORKER_EMAIL,
    password = process.env.STUDIO_WORKER_PASSWORD;
  if (!email || !password || (await db.auth.signInWithPassword({ email, password })).error) return null;
  return db;
}
export async function dispatch(request: Request, module: string) {
  const fail = (error: string, status = 403) => Response.json({ error }, { status });
  if (process.env.TIGER_STUDIO_ENV !== "staging" || process.env.NEXT_PUBLIC_SUPABASE_URL !== "https://kstvtiakoaljskbajmbt.supabase.co")
    return fail("disabled");
  const signed = verifyCommand(request, await request.text(), module);
  const resource = modules.find((m) => m.key === module)?.resource as Resource;
  if (!signed || !resources.includes(resource)) return fail("forbidden");
  const { instruction, ...identity } = signed;
  const { action, target, version, due, until, reference, revision, fields } = instruction;
  const ref = ["approve", "restore", "cancel"].includes(action);
  try {
    check(ref || ["apply", "schedule", "propose"].includes(action));
    const allowed = ref ? ["reference", "revision"] : ["target", "version", "fields", ...(action === "schedule" ? ["due", "until"] : [])];
    check(Object.keys(instruction).every((k) => ["module", "action", ...allowed].includes(k)));
    if (ref) check(typeof reference === "string" && /^[a-f0-9]{64}$/.test(revision));
    else
      check(
        (target === undefined && version === undefined) ||
          (uuid(target) && typeof version === "string" && Number.isFinite(Date.parse(version))),
      );
    if (action === "schedule")
      check(
        target &&
          instant(due) &&
          Object.keys(fields).length === 1 &&
          typeof fields.published === "boolean" &&
          (until === undefined || (fields.published && instant(until))),
      );
    const db = await (worker ??= connect());
    if (!db) {
      worker = undefined;
      return fail("unavailable", 503);
    }
    const connection = db;
    const req = { ...identity, module, resource, action, target, version, due, reference, revision };
    async function rpc(extra: Row) {
      const { data, error } = await connection.rpc("studio_command", { req: { ...req, ...extra } });
      if (error) throw Error(error.message);
      return data;
    }
    const current = ref ? {} : await rpc({ op: "inspect" });
    const result = current.state
      ? current
      : await rpc({ op: "execute", payload: ref ? {} : { ...prepare(resource, module, current.snapshot, fields), until } });
    const link =
      "/admin/dashboard?module=" +
      (result.state === "proposed" ? "drafts" : result.state === "scheduled" ? "jobs" : module) +
      (result.target && result.state === "done" ? "&edit=" + result.target : "");
    return Response.json({ ...result, link }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    const reason = e instanceof Error ? e.message : "";
    if (["studio-conflict", "wrong-revision", "replay", "promotion-overlap", "wrong-module"].includes(reason)) return fail(reason, 409);
    return fail("clarify", 422);
  }
}

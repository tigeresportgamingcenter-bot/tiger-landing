import { dispatch } from "@/lib/cms/publishing";
import { verifyRead } from "@/lib/cms/command";
import { createClient } from "@supabase/supabase-js";
import { getSupabaseConfig, isSupabaseConfigured } from "@/lib/supabase/config";
import { adminSession } from "@/lib/cms/authorization";
import { modules } from "@/lib/admin/config";
import { loadModule } from "@/lib/admin/data";
import { registrationState } from "@/lib/cms/scheduling";
export const dynamic = "force-dynamic";
const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
export async function POST(request: Request, { params }: { params: Promise<{ module: string }> }) {
  return dispatch(request, (await params).module);
}
export async function GET(request: Request, { params }: { params: Promise<{ module: string }> }) {
  const { module: key } = await params;
  const machine = request.headers.has("x-tiger-signature");
  if (machine && (!isSupabaseConfigured() || !verifyRead(request, process.env.TIGER_STUDIO_READ_PUBLIC_KEY, process.env.TIGER_ZALO_OWNER)))
    return json({ error: "forbidden" }, 403);
  const db = machine
    ? createClient(getSupabaseConfig().url, getSupabaseConfig().key, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
    : await adminSession();
  if (!db || (machine && ["drafts", "revisions", "jobs", "air", "slides", "announcements"].includes(key)))
    return json({ error: "forbidden" }, 403);
  const own = modules.find((m) => m.key === key && m.resource);
  // A signed read never borrows the admin browser session. PostgREST sees only anon.
  if (machine && own?.resource === "studio_items") return json({ error: "forbidden" }, 403);
  const id = new URL(request.url).searchParams.get("id");
  if (key === "drafts" || key === "revisions") {
    const q = db
      .from(key === "drafts" ? "cms_drafts" : "cms_revisions")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(100);
    const { data, error } = await (id ? q.eq("id", id) : q);
    return error ? json({ error: "read-failed" }, 503) : json({ records: data });
  }
  if (!own) return json({ error: "unknown-module" }, 404);
  const result = await loadModule(db, own, id ?? undefined);
  if (result.error) return json({ error: "read-failed" }, 503);
  if (id && !result.selected) return json({ error: "not-found" }, 404);
  const map = (row: Record<string, unknown>) =>
    own.resource === "tournaments" ? { ...row, effective_status: registrationState(row) } : row;
  return id ? json({ record: map(result.selected!) }) : json({ records: result.records.map(map), truncated: result.truncated });
}

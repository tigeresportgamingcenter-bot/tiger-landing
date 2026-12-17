import { registrationState } from "@/lib/cms/scheduling";
import type { createClient } from "@/lib/supabase/server";
import { modules } from "./config";
import type { AdminModuleConfig, AdminRecord } from "./types";

type Supabase = Awaited<ReturnType<typeof createClient>>;

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const listLimit = 200;

/** Row counts for the overview only. Head requests return no rows, so this stays fast. */
export async function loadCounts(supabase: Supabase) {
  const tracked = modules.filter((module) => module.resource && !["recaps", "calendar"].includes(module.key));
  const results = await Promise.all(
    tracked.map((module) => {
      const q = supabase.from(module.resource as string).select("id", { count: "exact", head: true });
      return module.resource === "studio_items" ? q.eq("kind", module.key) : q;
    }),
  );
  return Object.fromEntries(tracked.map((module, index) => [module.key, results[index].error ? null : (results[index].count ?? 0)])) as Record<
    string,
    number | null
  >;
}

export interface ModuleData {
  records: AdminRecord[];
  selected?: AdminRecord;
  branches: Array<{ id: string; slug: string; name: string }>;
  error?: string;
  truncated: boolean;
}

export async function loadModule(supabase: Supabase, module: AdminModuleConfig, edit?: string): Promise<ModuleData> {
  const resource = module.resource as string;
  const editId = edit && uuidPattern.test(edit) ? edit : undefined;
  const isLeaderboard = resource === "leaderboard_entries";

  const base = supabase.from(resource).select(module.listColumns ?? "*");
  if (resource === "studio_items") base.eq("kind", module.key);
  if (module.key === "recaps") base.eq("status", "completed");
  const listQuery = (
    isLeaderboard ? base.order("period_start", { ascending: false }).order("rank") : base.order("created_at", { ascending: false })
  ).limit(listLimit);

  const [list, detail, tiers, branches, dates] = await Promise.all([
    listQuery,
    editId ? supabase.from(resource).select("*").eq("id", editId).maybeSingle() : Promise.resolve(null),
    editId && resource === "promotions"
      ? supabase.from("promotion_tiers").select("*").eq("promotion_id", editId).order("sort_order")
      : Promise.resolve(null),
    isLeaderboard || resource === "promotions" || resource === "studio_items"
      ? supabase.from("branches").select("id, slug, name").order("sort_order")
      : Promise.resolve(null),
    editId && resource === "promotions"
      ? supabase.from("promotion_branches").select("branch_id,valid_until").eq("promotion_id", editId)
      : Promise.resolve(null),
  ]);

  const records = (list.data ?? []) as unknown as AdminRecord[];
  const failed = list.error || detail?.error || tiers?.error || branches?.error || dates?.error;
  const detailRecord = failed ? undefined : ((detail?.data ?? undefined) as AdminRecord | undefined);
  if (detailRecord && resource === "promotions") {
    detailRecord.branch_dates = dates?.data ?? [];
    detailRecord.saved_tiers = tiers?.data ?? [];
  }
  return {
    records,
    selected:
      detailRecord &&
      (module.key !== "recaps" || detailRecord.status === "completed") &&
      (resource !== "studio_items" || detailRecord.kind === module.key)
        ? normalizeRecord(resource, detailRecord, (tiers?.data ?? []) as AdminRecord[])
        : undefined,
    branches: (branches?.data ?? []) as unknown as Array<{ id: string; slug: string; name: string }>,
    error: failed?.message,
    truncated: records.length >= listLimit,
  };
}

function strings(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

/** Turns a stored row into the flat shape the edit form expects. */
export function normalizeRecord(resource: string, record: AdminRecord, promotionTiers: AdminRecord[]): AdminRecord {
  if (resource === "promotions") {
    const highlights = strings(record.highlights);
    const tierFields = Object.fromEntries(
      promotionTiers.flatMap((tier, index) => {
        const row = index + 1;
        return [
          [`tier_${row}_pay_amount`, tier.pay_amount ?? ""],
          [`tier_${row}_receive_amount`, tier.receive_amount ?? ""],
          [`tier_${row}_bonus_amount`, tier.bonus_amount ?? ""],
          [`tier_${row}_note`, tier.note ?? ""],
          [`tier_${row}_sort_order`, tier.sort_order ?? index],
        ];
      }),
    );
    return {
      ...record,
      promotion_type: record.promotion_type ?? "combo",
      ...tierFields,
      ...Object.fromEntries([0, 1, 2, 3, 4].map((index) => [`highlight_${index + 1}`, highlights[index] ?? ""])),
    };
  }
  if (resource === "tournaments") {
    const placements = Array.isArray(record.placements) ? (record.placements as Array<Record<string, unknown>>) : [];
    const highlights = strings(record.highlights);
    return {
      ...record,
      ...Object.fromEntries(
        [1, 2, 3].map((position) => [`top_${position}_image`, placements.find((item) => item.position === position)?.imageUrl ?? ""]),
      ),
      ...Object.fromEntries(
        [1, 2, 3].map((position) => [`top_${position}`, placements.find((placement) => placement.position === position)?.displayName ?? ""]),
      ),
      ...Object.fromEntries([0, 1, 2, 3, 4].map((index) => [`highlight_${index + 1}`, highlights[index] ?? ""])),
    };
  }
  if (resource === "gear_items") {
    const specs = strings(record.specs);
    return { ...record, ...Object.fromEntries([0, 1, 2, 3, 4].map((index) => [`spec_${index + 1}`, specs[index] ?? ""])) };
  }
  if (resource === "hall_of_fame_members") {
    return { ...record, honor_month: typeof record.honor_month === "string" ? record.honor_month.slice(0, 7) : "" };
  }
  return record;
}

export interface ListFilter {
  value: string;
  label: string;
}

export function filtersFor(resource: string): ListFilter[] {
  if (resource === "tournaments")
    return [
      { value: "all", label: "Tất cả" },
      { value: "registration_open", label: "Mở đăng ký" },
      { value: "completed", label: "Đã kết thúc" },
      { value: "draft", label: "Nháp" },
    ];
  return [
    { value: "all", label: "Tất cả" },
    { value: "published", label: "Đang hiển thị" },
    { value: "draft", label: "Nháp" },
  ];
}

function matchesFilter(record: AdminRecord, resource: string, filter: string) {
  if (filter === "all") return true;
  const live = Boolean(record.published && record.verified);
  if (filter === "published") return live;
  if (filter === "draft") return !live;
  if (filter === "registration_open") return registrationState(record) === "registration_open";
  return record.status === filter;
}

export function filterRecords(records: AdminRecord[], resource: string, q: string, filter: string) {
  const needle = q.trim().toLowerCase();
  return records.filter((record) => {
    const haystack = [record.name, record.title, record.display_name, record.question, record.slug, record.image_key, record.branch_slug]
      .map((item) => String(item ?? "").toLowerCase())
      .join(" ");
    return (!needle || haystack.includes(needle)) && matchesFilter(record, resource, filter);
  });
}

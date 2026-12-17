import type { createClient } from "@/lib/supabase/server";
export type Tier = { pay_amount: number; receive_amount: number; bonus_amount: number; note: string | null; sort_order: number };
export async function savePromotion(
  db: Awaited<ReturnType<typeof createClient>>,
  id: string | null,
  payload: Record<string, unknown>,
  form: FormData,
  tiers: Tier[],
) {
  const dates = Array.from(form.entries()).flatMap(([key, d]) =>
    key.startsWith("until_") && typeof d === "string" && d ? [{ branch_id: key.slice(6), valid_until: d }] : [],
  );
  if (form.has("branch_editor")) {
    const ids = Array.from(form.keys())
      .filter((k) => k.startsWith("scope_"))
      .map((k) => k.slice(6));
    payload.branch_ids = ids.length ? ids : null;
    if (!ids.length && form.get("was_scoped") === "1") payload.branch_scope = null;
  }
  const replace = form.get("replace_tiers") === "on" || !id;
  if (id && form.get("previous_type") === "topup_bonus" && payload.promotion_type !== "topup_bonus" && !replace)
    return "Xác nhận thay bảng mốc khi đổi loại ưu đãi.";
  const { error } = await db.rpc("studio_save_promotion", {
    target_id: id,
    expected_at: form.get("expected_at") || null,
    changes: payload,
    tiers: replace ? tiers : null,
    dates: form.has("branch_editor") ? dates : null,
  });
  return error?.message;
}

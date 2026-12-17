"use server";

import {
  resources,
  buckets,
  type Resource,
  text,
  checked,
  normalizePeriodStart,
  promotionType,
  promotionTierPayload,
  buildPayload,
  isPrivateResultField,
  privateMediaBucket,
  studioMediaUrl,
} from "@/lib/cms/validation";
import { adminSession } from "@/lib/cms/authorization";
import { savePromotion } from "@/services/promotionAdminService";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isSupabaseConfigured } from "@/lib/supabase/config";

import { createClient } from "@/lib/supabase/server";

const allowedImageTypes = ["image/jpeg", "image/png", "image/webp"] as const;

function imageBucket(resource: Resource, formData: FormData) {
  if (resource === "branches") return "branches";
  if (resource === "tournaments") return "hall-of-fame";
  if (resource === "hall_of_fame_members") return "members";
  if (resource === "studio_items" || resource === "promotions" || resource === "gear_items" || resource === "hub_qr_codes") return "community";
  if (resource === "gallery_items") return text(formData, "bucket");
  if (resource === "site_images") return "hero";
  return null;
}

async function publishUploads(
  db: Awaited<ReturnType<typeof requireAdmin>>,
  resource: Resource,
  form: FormData,
  uploaded: Array<{ bucket: string; objectPath: string }>,
) {
  const fields = [
    "image_url",
    "public_url",
    "poster_url",
    "video_url",
    "top_1_image",
    "top_2_image",
    "top_3_image",
    "album_image",
    "recap_cover",
  ];
  for (const field of fields) {
    const values = form.getAll(field);
    if (!values.some((v) => typeof v === "string" && v.startsWith("studio:"))) continue;
    form.delete(field);
    for (const value of values) {
      if (typeof value !== "string" || !value.startsWith("studio:")) {
        form.append(field, value);
        continue;
      }
      const path = value.slice(7);
      const [owner, bucket, kind, key, file, ...rest] = path.split("/");
      const isVideo = field === "video_url";
      if (
        !owner ||
        !bucket ||
        rest.length ||
        kind !== resource ||
        key !== field ||
        bucket !== (isVideo ? "videos" : imageBucket(resource, form)) ||
        !(isVideo ? /^[a-z0-9-]+\.(mp4|webm)$/ : /^[a-z0-9-]+\.(jpg|webp|png)$/).test(file)
      )
        throw new Error("invalid-media-bucket");
      const objectPath = resource + "/" + field + "/" + randomUUID() + "." + file.split(".").pop();
      // Tournament result images go to the private bucket: they are served only while the tournament is public.
      const target = isPrivateResultField(resource, field) ? privateMediaBucket : bucket;
      const { error } = await db.storage.from("studio-drafts").copy(path, objectPath, { destinationBucket: target });
      if (error) throw new Error("Không chuyển được tệp nháp. Kiểm tra quyền lưu trữ.");
      uploaded.push({ bucket: target, objectPath });
      form.append(field, target === privateMediaBucket ? studioMediaUrl(objectPath) : db.storage.from(target).getPublicUrl(objectPath).data.publicUrl);
    }
  }
}

function slugify(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

const slugResources: Resource[] = ["branches", "promotions", "tournaments", "pc_tiers"];

async function uniqueSlug(supabase: Awaited<ReturnType<typeof requireAdmin>>, resource: Resource, name: string) {
  const base = slugify(name) || "muc";
  const { data } = await supabase.from(resource).select("slug").like("slug", `${base}%`);
  const taken = new Set((data ?? []).map((row) => String(row.slug)));
  if (!taken.has(base)) return base;
  let index = 2;
  while (taken.has(`${base}-${index}`)) index += 1;
  return `${base}-${index}`;
}

function withAltFallback(resource: Resource, payload: Record<string, unknown>) {
  const label = resource === "hall_of_fame_members" ? payload.display_name : resource === "gallery_items" ? payload.title : payload.name;
  if (typeof label === "string" && payload.image_url && !payload.image_alt && resource !== "promotions") payload.image_alt = label;
  return payload;
}

function dashboardReturn(formData: FormData, status: "saved" | "deleted" | "uploaded", error?: string) {
  const raw = text(formData, "return_to") ?? "";
  const returnTo = raw.startsWith("/admin/dashboard?") ? raw : "/admin/dashboard";
  const separator = returnTo.includes("?") ? "&" : "?";
  return `${returnTo}${separator}${error ? `error=${encodeURIComponent(error)}` : `status=${status}`}`;
}

async function requireAdmin() {
  if (!isSupabaseConfigured()) redirect("/admin/login?error=config");
  const supabase = await adminSession();
  if (!supabase) redirect("/admin/login?error=permission");
  return supabase;
}

export async function login(formData: FormData) {
  if (!isSupabaseConfigured()) redirect("/admin/login?error=config");
  const email = text(formData, "email");
  const password = text(formData, "password");
  if (!email || !password) redirect("/admin/login?error=credentials");
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  // Only a rejected email or password is "credentials". A network or key problem is a different message, so it is not mistaken for a typo.
  if (error) redirect(`/admin/login?error=${error.status === 400 || error.code === "invalid_credentials" ? "credentials" : "unavailable"}`);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { data: membership } = await supabase
    .from("admin_users")
    .select("user_id")
    .eq("user_id", user?.id ?? "")
    .maybeSingle();
  if (!membership) {
    await supabase.auth.signOut();
    redirect("/admin/login?error=permission");
  }
  revalidatePath("/admin", "layout");
  redirect("/admin/dashboard");
}

export async function logout() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/admin/login");
}

export async function saveDraft(formData: FormData) {
  const resource = text(formData, "resource") as Resource | null;
  if (!resource || !resources.includes(resource)) return;
  const supabase = await requireAdmin();
  const id = text(formData, "id");
  const content = Object.fromEntries(
    Array.from(formData.entries()).filter(
      ([key, value]) =>
        typeof value === "string" && !key.startsWith("$") && !["id", "intent", "resource", "return_to", "expected_at"].includes(key),
    ),
  );
  const { error } = await supabase
    .from("cms_drafts")
    .insert({
      resource,
      record_id: id,
      base_version: text(formData, "expected_at"),
      content: { ...content, recap_album: formData.getAll("album_image").filter(Boolean) },
    });
  if (error) redirect(dashboardReturn(formData, "saved", error.message));
  redirect("/admin/dashboard?module=drafts&status=saved");
}

export async function saveContent(formData: FormData) {
  const resource = text(formData, "resource") as Resource | null;
  if (!resource || !resources.includes(resource)) return;
  const supabase = await requireAdmin();
  const id = text(formData, "id");
  const uploadedMedia: Array<{ bucket: string; objectPath: string }> = [];
  let payload: Record<string, unknown>;
  let promotionTiers: ReturnType<typeof promotionTierPayload> = [];
  try {
    await publishUploads(supabase, resource, formData, uploadedMedia);
    payload = withAltFallback(resource, buildPayload(resource, formData));
    if (slugResources.includes(resource) && !id && !payload.slug && typeof payload.name === "string")
      payload.slug = await uniqueSlug(supabase, resource, payload.name);
    if (slugResources.includes(resource) && id && !payload.slug) delete payload.slug;
    promotionTiers = resource === "promotions" && promotionType(formData) === "topup_bonus" ? promotionTierPayload(formData) : [];
  } catch (error) {
    await Promise.all(uploadedMedia.map((item) => supabase.storage.from(item.bucket).remove([item.objectPath])));
    redirect(dashboardReturn(formData, "saved", error instanceof Error ? error.message : "validation"));
  }
  if (resource === "promotions") {
    const issue = await savePromotion(supabase, id, payload, formData, promotionTiers);
    if (issue) {
      await Promise.all(uploadedMedia.map((item) => supabase.storage.from(item.bucket).remove([item.objectPath])));
      redirect(dashboardReturn(formData, "saved", issue));
    }
    revalidatePath("/", "layout");
    redirect(dashboardReturn(formData, "saved"));
  }

  if (resource === "site_images") {
    const imageKey = typeof payload.image_key === "string" ? payload.image_key : null;
    if (!imageKey) redirect(dashboardReturn(formData, "saved", "missing-image-key"));

    const { data: existing, error: lookupError } = await supabase
      .from("site_images")
      .select("id, object_path, public_url")
      .eq("image_key", imageKey)
      .maybeSingle();
    if (lookupError) {
      await Promise.all(uploadedMedia.map((item) => supabase.storage.from(item.bucket).remove([item.objectPath])));
      redirect(dashboardReturn(formData, "saved", lookupError.message));
    }

    const mergedPayload = {
      ...payload,
      object_path: payload.object_path ?? existing?.object_path ?? null,
      public_url: payload.public_url ?? existing?.public_url ?? null,
    };
    if (existing && existing.id !== id) {
      await Promise.all(uploadedMedia.map((item) => supabase.storage.from(item.bucket).remove([item.objectPath])));
      redirect(dashboardReturn(formData, "saved", "studio-conflict"));
    }
    const targetId = id;
    const { error } = targetId
      ? await supabase
          .from("site_images")
          .update(mergedPayload)
          .eq("id", targetId)
          .eq("updated_at", text(formData, "expected_at"))
          .select("id")
          .single()
      : await supabase.from("site_images").insert(mergedPayload);
    if (error) {
      await Promise.all(uploadedMedia.map((item) => supabase.storage.from(item.bucket).remove([item.objectPath])));
      redirect(dashboardReturn(formData, "saved", error.message));
    }
    revalidatePath("/");
    revalidatePath("/admin/dashboard");
    redirect(dashboardReturn(formData, "saved"));
  }

  const query = id
    ? supabase.from(resource).update(payload).eq("id", id).eq("updated_at", text(formData, "expected_at")).select("id").single()
    : supabase.from(resource).insert(payload);
  const { error } = await query;
  if (error) {
    await Promise.all(uploadedMedia.map((item) => supabase.storage.from(item.bucket).remove([item.objectPath])));
    redirect(dashboardReturn(formData, "saved", error.code === "PGRST116" ? "studio-conflict" : error.message));
  }
  revalidatePath("/", "layout");
  revalidatePath("/admin/dashboard");
  redirect(dashboardReturn(formData, "saved"));
}

export async function deleteContent(formData: FormData) {
  const resource = text(formData, "resource") as Resource | null;
  const id = text(formData, "id");
  if (!resource || !resources.includes(resource) || !id) return;
  const supabase = await requireAdmin();
  const { error } = await supabase.from(resource).delete().eq("id", id);
  if (error) redirect(dashboardReturn(formData, "deleted", error.message));
  revalidatePath("/");
  revalidatePath("/admin/dashboard");
  redirect(dashboardReturn(formData, "deleted"));
}

export async function uploadImage(formData: FormData) {
  const supabase = await requireAdmin();
  const bucket = text(formData, "bucket");
  const imageKey = text(formData, "image_key");
  const altText = text(formData, "alt_text");
  const file = formData.get("file");
  if (!bucket || !buckets.includes(bucket as (typeof buckets)[number]) || !imageKey || !altText || !(file instanceof File)) return;
  if (!allowedImageTypes.includes(file.type as (typeof allowedImageTypes)[number]) || file.size === 0 || file.size > 5 * 1024 * 1024)
    redirect(dashboardReturn(formData, "uploaded", "invalid-image"));
  const extension = file.type === "image/png" ? "png" : file.type === "image/jpeg" ? "jpg" : "webp";
  const objectPath = `${Date.now()}-${randomUUID()}.${extension}`;

  const { error: uploadError } = await supabase.storage.from(bucket).upload(objectPath, file, { contentType: file.type, upsert: false });
  if (uploadError) redirect(dashboardReturn(formData, "uploaded", uploadError.message));
  const { data: publicUrl } = supabase.storage.from(bucket).getPublicUrl(objectPath);
  const { error } = await supabase
    .from("site_images")
    .insert({
      image_key: imageKey,
      bucket,
      object_path: objectPath,
      public_url: publicUrl.publicUrl,
      alt_text: altText,
      published: false,
      verified: false,
    });
  if (error) {
    await supabase.storage.from(bucket).remove([objectPath]);
    redirect(dashboardReturn(formData, "uploaded", error.code === "23505" ? "Vị trí đã có ảnh. Hãy mở bản ghi để thay ảnh." : error.message));
  }
  revalidatePath("/");
  revalidatePath("/admin/dashboard");
  redirect(dashboardReturn(formData, "uploaded"));
}

export async function saveLeaderboardBulk(formData: FormData) {
  const supabase = await requireAdmin();
  const fail: (error: string) => never = (error) => redirect(dashboardReturn(formData, "saved", error));
  const branchSlug = text(formData, "branch_slug");
  const period = text(formData, "period_type") === "week" ? "week" : "month";
  const periodStart = normalizePeriodStart(text(formData, "period_start"), period);
  if (!branchSlug) fail("invalid-leaderboard-branch");
  if (!periodStart) fail("invalid-period-start");
  const publish = checked(formData, "published");
  const consent = checked(formData, "consent_confirmed");
  if (publish && !consent) fail("member-consent-required");

  const rows: Array<Record<string, unknown>> = [];
  const emptyRanks: number[] = [];
  for (let rank = 1; rank <= 5; rank += 1) {
    const name = text(formData, `name_${rank}`);
    if (!name) {
      emptyRanks.push(rank);
      continue;
    }
    if (name.length > 40) fail("invalid-leaderboard-name");
    const points = Number(text(formData, `points_${rank}`) ?? 0);
    if (!Number.isFinite(points) || points < 0) fail("invalid-leaderboard-points");
    rows.push({
      branch_slug: branchSlug,
      period_type: period,
      period_start: periodStart,
      rank,
      display_name: name,
      points: Math.round(points),
      consent_confirmed: consent,
      published: publish,
      verified: publish,
      source: "manual",
    });
  }
  if (!rows.length) fail("leaderboard-empty");

  const { error } = await supabase.from("leaderboard_entries").upsert(rows, { onConflict: "branch_slug,period_type,period_start,rank" });
  if (error) fail(error.message);
  if (emptyRanks.length) {
    const { error: deleteError } = await supabase
      .from("leaderboard_entries")
      .delete()
      .eq("branch_slug", branchSlug)
      .eq("period_type", period)
      .eq("period_start", periodStart)
      .in("rank", emptyRanks);
    if (deleteError) fail(deleteError.message);
  }
  revalidatePath("/");
  revalidatePath("/admin/dashboard");
  redirect(dashboardReturn(formData, "saved"));
}

import { gearCategories, gearPriceUnits } from "../gear";
import { vietnamTime } from "./scheduling";
export function readSchedule(form: FormData) {
  const get = (key: string) => String(form.get(key) ?? "").trim() || null;
  const starts_at = vietnamTime(get("starts_at")),
    ends_at = vietnamTime(get("ends_at"));
  if (starts_at && ends_at && ends_at < starts_at) throw new Error("invalid-date-range");
  return { starts_at, ends_at };
}
export function readResults(form: FormData, validate: (s: string) => boolean) {
  const image = (key: string, raw = form.get(key)) => {
    const s = String(raw ?? "").trim();
    if (s && !validate(s)) throw new Error("invalid-image-url");
    return s || null;
  };
  const placements = [1, 2, 3].flatMap((position) => {
    const displayName = String(form.get("top_" + position) ?? "").trim();
    const imageUrl = image("top_" + position + "_image");
    if (!displayName && imageUrl) throw new Error("invalid-placement");
    return displayName ? [{ position, displayName, imageUrl }] : [];
  });
  const recap_album = form
    .getAll("album_image")
    .map((v) => image("album_image", v))
    .filter(Boolean);
  return { placements, recap_album, recap_cover: image("recap_cover") };
}

export const resources = [
  "branches",
  "promotions",
  "tournaments",
  "hall_of_fame_members",
  "site_images",
  "gallery_items",
  "pc_tiers",
  "faq_items",
  "leaderboard_entries",
  "gear_items",
  "hub_qr_codes",
  "studio_items",
] as const;
export type Resource = (typeof resources)[number];
export const buckets = ["hero", "branches", "community", "hall-of-fame", "members"] as const;

export function text(formData: FormData, name: string) {
  const value = formData.get(name);
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function checked(formData: FormData, name: string) {
  return formData.get(name) === "on";
}

function repeatedText(formData: FormData, prefix: string, count: number) {
  return Array.from({ length: count }, (_, index) => text(formData, `${prefix}_${index + 1}`)).filter((item): item is string => Boolean(item));
}

export function promotionType(formData: FormData) {
  const value = text(formData, "promotion_type");
  return value === "topup_bonus" || value === "gift" || value === "event" || value === "discount" || value === "other" ? value : "combo";
}

function numberOrNull(formData: FormData, name: string) {
  const value = text(formData, name);
  return value ? Number(value) : null;
}

export function promotionTierPayload(formData: FormData) {
  const rows = Array.from(formData.keys()).flatMap((k) => {
    const found = /^tier_(\d+)_pay_amount$/.exec(k);
    return found ? [Number(found[1])] : [];
  });
  if (rows.some((n) => n > 1000)) throw new Error("invalid-promotion-tier");
  return Array.from({ length: Math.max(8, ...rows) }, (_, index) => {
    const row = index + 1;
    const payAmount = numberOrNull(formData, `tier_${row}_pay_amount`);
    const receiveAmount = numberOrNull(formData, `tier_${row}_receive_amount`);
    const enteredBonusAmount = numberOrNull(formData, `tier_${row}_bonus_amount`);
    const note = text(formData, `tier_${row}_note`);
    const sortOrder = Number(text(formData, `tier_${row}_sort_order`) ?? index);
    if (!payAmount && !receiveAmount && !enteredBonusAmount && !note) return null;
    if (!payAmount || payAmount <= 0 || !receiveAmount || receiveAmount <= 0 || receiveAmount < payAmount)
      throw new Error("invalid-promotion-tier");
    const bonusAmount = enteredBonusAmount !== null ? enteredBonusAmount : receiveAmount - payAmount;
    return { pay_amount: payAmount, receive_amount: receiveAmount, bonus_amount: bonusAmount, note, sort_order: sortOrder };
  }).filter((item): item is { pay_amount: number; receive_amount: number; bonus_amount: number; note: string | null; sort_order: number } =>
    Boolean(item),
  );
}

export function normalizePeriodStart(value: string | null, period: "week" | "month") {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.valueOf())) return null;
  if (period === "month") date.setUTCDate(1);
  else date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
}

function isValidWebUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

function isValidImageUrl(value: string) {
  if (value.startsWith("/images/")) return true;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname.endsWith(".supabase.co") && url.pathname.startsWith("/storage/v1/object/public/");
  } catch {
    return false;
  }
}

/** Private bucket for tournament result images (Top 1-3, recap poster, album). Read only through /api/studio-media. */
export const privateMediaBucket = "studio-media";
export const studioMediaPrefix = "/api/studio-media/";
const studioMediaObject = /^tournaments\/(top_[123]_image|recap_cover|album_image)\/[0-9a-f-]{36}\.(jpg|png|webp)$/;

export function isPrivateResultField(resource: string, field: string) {
  return resource === "tournaments" && /^(top_[123]_image|recap_cover|album_image)$/.test(field);
}

export function studioMediaUrl(objectPath: string) {
  return studioMediaPrefix + objectPath;
}

/** Private images must skip the Next image cache, otherwise a hidden image would stay reachable until that cache expires. */
export function isStudioMediaSrc(src: string) {
  return src.startsWith(studioMediaPrefix);
}

/** Object name inside the private bucket, or null when the value is not a valid studio-media path. */
export function studioMediaObjectName(value: string) {
  const name = value.startsWith(studioMediaPrefix) ? value.slice(studioMediaPrefix.length) : "";
  return studioMediaObject.test(name) ? name : null;
}

function isResultImageUrl(value: string) {
  return studioMediaObjectName(value) !== null || isValidImageUrl(value);
}

/** Link Supabase Storage công khai (ảnh/video tải lên). Hub trong quán chỉ dùng loại này vì phải phát được khi mất internet. */
function isStorageUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname.endsWith(".supabase.co") && url.pathname.startsWith("/storage/v1/object/public/");
  } catch {
    return false;
  }
}

/** Link YouTube dạng watch, youtu.be, embed, shorts có mã video 11 ký tự. */
function isYoutubeUrl(value: string) {
  try {
    const url = new URL(value);
    const host = url.hostname.replace(/^www\.|^m\./, "");
    const id =
      host === "youtu.be"
        ? url.pathname.slice(1).split("/")[0]
        : host === "youtube.com" || host === "youtube-nocookie.com"
          ? (url.searchParams.get("v") ?? /^\/(?:embed|shorts|live)\/([^/?]+)/.exec(url.pathname)?.[1])
          : null;
    return (url.protocol === "https:" || url.protocol === "http:") && Boolean(id && /^[A-Za-z0-9_-]{11}$/.test(id));
  } catch {
    return false;
  }
}

function gearVideoFields(formData: FormData) {
  let videoUrl = text(formData, "video_url");
  let youtubeUrl = text(formData, "youtube_url");
  // Dán link YouTube vào ô Video thì tự chuyển sang ô Link YouTube.
  if (videoUrl && isYoutubeUrl(videoUrl)) {
    youtubeUrl = youtubeUrl ?? videoUrl;
    videoUrl = null;
  }
  if (videoUrl && !isStorageUrl(videoUrl)) throw new Error("invalid-gear-video");
  if (youtubeUrl && !isYoutubeUrl(youtubeUrl)) throw new Error("invalid-youtube-url");
  return { video_url: videoUrl, youtube_url: youtubeUrl };
}

function hubQrPayload(formData: FormData) {
  const title = text(formData, "title");
  if (!title || title.length < 2 || title.length > 80) throw new Error("invalid-hub-qr-title");
  const subtitle = text(formData, "subtitle");
  if (subtitle && subtitle.length > 120) throw new Error("invalid-hub-qr-subtitle");
  const imageUrl = text(formData, "image_url");
  if (!imageUrl) throw new Error("hub-qr-image-required");
  if (!isStorageUrl(imageUrl)) throw new Error("invalid-hub-qr-image");
  const validFrom = text(formData, "valid_from");
  const validUntil = text(formData, "valid_until");
  if (validFrom && validUntil && validUntil < validFrom) throw new Error("invalid-date-range");
  return {
    title,
    subtitle,
    image_url: imageUrl,
    image_alt: `Mã QR ${title}`,
    valid_from: validFrom,
    valid_until: validUntil,
    branch_scope: text(formData, "branch_scope"),
    sort_order: Number(text(formData, "sort_order") ?? 0),
  };
}

function videoProvider(formData: FormData) {
  const value = text(formData, "video_provider");
  return value === "upload" || value === "youtube" || value === "facebook" || value === "external" ? value : "external";
}

function validateCommon(formData: FormData) {
  if (checked(formData, "published") && !checked(formData, "verified")) throw new Error("publish-requires-verified");
  const imageUrl = text(formData, "image_url");
  if (imageUrl && !isValidImageUrl(imageUrl)) throw new Error("invalid-image-url");
  const publicUrl = text(formData, "public_url");
  if (publicUrl && !isValidImageUrl(publicUrl)) throw new Error("invalid-image-url");
  const posterUrl = text(formData, "poster_url");
  if (posterUrl && !isValidImageUrl(posterUrl)) throw new Error("invalid-poster-url");
  const videoUrl = text(formData, "video_url");
  if (videoUrl && !isValidWebUrl(videoUrl)) throw new Error("invalid-video-url");
}

export function buildPayload(resource: Resource, formData: FormData): Record<string, unknown> {
  validateCommon(formData);
  if (resource === "site_images" && !text(formData, "image_key")) throw new Error("missing-image-key");
  const common = { published: checked(formData, "published"), verified: checked(formData, "verified") };
  if (resource === "studio_items") {
    const kind = text(formData, "kind");
    if (!kind || !["announcements", "slides", "air", "jobs"].includes(kind)) throw new Error("validation");
    return {
      ...common,
      ...readSchedule(formData),
      kind,
      title: text(formData, "title"),
      body: text(formData, "body"),
      branch_id: text(formData, "branch_id"),
      duration_seconds: numberOrNull(formData, "duration_seconds"),
      image_url: text(formData, "image_url"),
      sort_order: Number(text(formData, "sort_order") ?? 0),
    };
  }
  if (resource === "branches")
    return {
      ...common,
      slug: text(formData, "slug"),
      name: text(formData, "name"),
      area: text(formData, "area"),
      address: text(formData, "address"),
      map_url: text(formData, "map_url"),
      phone: text(formData, "phone"),
      hub_hide_hotline: checked(formData, "hub_hide_hotline"),
      opening_hours: text(formData, "opening_hours"),
      status: text(formData, "status") ?? "unverified",
      description: text(formData, "description") ?? "",
      image_url: text(formData, "image_url"),
      image_alt: text(formData, "image_alt"),
      sort_order: Number(text(formData, "sort_order") ?? 0),
    };
  if (resource === "promotions") {
    const type = promotionType(formData);
    const price = Number(text(formData, "price") ?? 0);
    if (type === "combo" && price <= 0) throw new Error("invalid-combo-price");
    return {
      ...common,
      slug: text(formData, "slug"),
      name: text(formData, "name"),
      promotion_type: type,
      display_group: text(formData, "display_group") === "dodonew" ? "dodonew" : "month",
      price: type === "topup_bonus" ? null : price,
      highlights: repeatedText(formData, "highlight", 5),
      note: text(formData, "note") ?? "",
      image_url: text(formData, "image_url"),
      branch_scope: text(formData, "branch_scope"),
      valid_from: text(formData, "valid_from"),
      valid_until: text(formData, "valid_until"),
      featured: checked(formData, "featured"),
    };
  }
  if (resource === "tournaments") {
    const registrationUrl = text(formData, "registration_url");
    const registrationOpen = text(formData, "status") === "registration_open";
    if (registrationUrl && !isValidWebUrl(registrationUrl)) throw new Error("invalid-registration-url");
    if (registrationOpen && !registrationUrl) throw new Error("registration-url-required");
    const registrationClosesAt = vietnamTime(text(formData, "registration_closes_at"));
    const startsAt = readSchedule(formData).starts_at;
    if (registrationClosesAt && startsAt && registrationClosesAt > startsAt) throw new Error("registration-deadline-after-start");
    const facebookPostUrl = text(formData, "facebook_post_url");
    if (facebookPostUrl && !isValidWebUrl(facebookPostUrl)) throw new Error("invalid-facebook-post-url");
    const highlights = repeatedText(formData, "highlight", 5);
    return {
      ...common,
      slug: text(formData, "slug"),
      name: text(formData, "name"),
      game: text(formData, "game"),
      description: text(formData, "description") ?? "",
      held_on: text(formData, "held_on"),
      ...readSchedule(formData),
      branch_name: text(formData, "branch_name"),
      format: text(formData, "format"),
      prize_pool: text(formData, "prize_pool"),
      prize_first: text(formData, "prize_first"),
      prize_second: text(formData, "prize_second"),
      prize_third: text(formData, "prize_third"),
      ...readResults(formData, isResultImageUrl),
      image_url: text(formData, "image_url"),
      image_alt: text(formData, "image_alt"),
      video_url: text(formData, "video_url"),
      video_provider: text(formData, "video_url") ? videoProvider(formData) : null,
      poster_url: text(formData, "poster_url"),
      status: registrationOpen ? "registration_open" : (text(formData, "status") ?? "upcoming"),
      registration_url: registrationUrl,
      registration_open: registrationOpen,
      registration_closes_at: registrationClosesAt,
      entry_fee: text(formData, "entry_fee") ? Number(text(formData, "entry_fee")) : null,
      rules: text(formData, "rules"),
      show_in_hall_of_fame: checked(formData, "show_in_hall_of_fame"),
      featured: checked(formData, "featured"),
      sort_order: Number(text(formData, "sort_order") ?? 0),
      summary_title: text(formData, "summary_title"),
      summary_content: text(formData, "summary_content"),
      highlights,
      facebook_post_url: facebookPostUrl,
    };
  }
  if (resource === "hall_of_fame_members") {
    if (checked(formData, "published") && !checked(formData, "consent_confirmed")) throw new Error("member-consent-required");
    const honorMonth = text(formData, "honor_month");
    return {
      ...common,
      display_name: text(formData, "display_name"),
      tier: text(formData, "tier"),
      period_label: honorMonth ? `Tháng ${honorMonth.slice(5, 7)}/${honorMonth.slice(0, 4)}` : null,
      honor_month: honorMonth ? `${honorMonth}-01` : null,
      member_points: Math.max(0, Number(text(formData, "member_points") ?? 0)),
      note: text(formData, "note"),
      sort_order: Number(text(formData, "sort_order") ?? 0),
      image_url: text(formData, "image_url"),
      image_alt: text(formData, "image_alt"),
      consent_confirmed: checked(formData, "consent_confirmed"),
    };
  }
  if (resource === "gear_items") {
    const price = numberOrNull(formData, "price");
    if (price !== null && (!Number.isFinite(price) || price < 0)) throw new Error("invalid-gear-price");
    const category = text(formData, "category");
    const priceUnit = text(formData, "price_unit");
    const gearVideo = gearVideoFields(formData);
    return {
      ...common,
      ...gearVideo,
      name: text(formData, "name"),
      category: gearCategories.some((item) => item.value === category) ? category : "other",
      price: price === null ? null : Math.round(price),
      price_unit: gearPriceUnits.some((item) => item.value === priceUnit) ? priceUnit : "hour",
      out_of_stock: checked(formData, "out_of_stock"),
      description: text(formData, "description"),
      specs: repeatedText(formData, "spec", 5),
      note: text(formData, "note"),
      branch_scope: text(formData, "branch_scope"),
      image_url: text(formData, "image_url"),
      image_alt: text(formData, "image_alt"),
      sort_order: Number(text(formData, "sort_order") ?? 0),
    };
  }
  if (resource === "hub_qr_codes") return { ...common, ...hubQrPayload(formData) };
  if (resource === "leaderboard_entries") {
    if (checked(formData, "published") && !checked(formData, "consent_confirmed")) throw new Error("member-consent-required");
    const period = text(formData, "period_type") === "week" ? "week" : "month";
    const periodStart = normalizePeriodStart(text(formData, "period_start"), period);
    if (!periodStart) throw new Error("invalid-period-start");
    const rank = Number(text(formData, "rank"));
    if (!Number.isInteger(rank) || rank < 1 || rank > 5) throw new Error("invalid-leaderboard-rank");
    return {
      ...common,
      branch_slug: text(formData, "branch_slug"),
      period_type: period,
      period_start: periodStart,
      rank,
      display_name: text(formData, "display_name"),
      points: Math.max(0, Number(text(formData, "points") ?? 0)),
      consent_confirmed: checked(formData, "consent_confirmed"),
      source: "manual",
    };
  }
  if (resource === "site_images")
    return {
      ...common,
      image_key: text(formData, "image_key"),
      media_type: text(formData, "media_type") === "video" ? "video" : "image",
      bucket: text(formData, "bucket") ?? "hero",
      object_path: text(formData, "object_path"),
      public_url: text(formData, "public_url"),
      video_url: text(formData, "video_url"),
      video_provider: text(formData, "video_url") ? videoProvider(formData) : null,
      poster_url: text(formData, "poster_url"),
      alt_text: text(formData, "alt_text"),
    };
  if (resource === "pc_tiers")
    return {
      hourly_price: numberOrNull(formData, "hourly_price"),
      ...common,
      slug: text(formData, "slug"),
      name: text(formData, "name"),
      subtitle: text(formData, "subtitle"),
      cpu: text(formData, "cpu"),
      gpu: text(formData, "gpu"),
      ram: text(formData, "ram"),
      monitor: text(formData, "monitor"),
      mainboard: text(formData, "mainboard"),
      storage: text(formData, "storage"),
      peripherals: text(formData, "peripherals"),
      note: text(formData, "note"),
      branch_scope: text(formData, "branch_scope"),
      sort_order: Number(text(formData, "sort_order") ?? 0),
      featured: checked(formData, "featured"),
    };
  if (resource === "faq_items")
    return {
      ...common,
      question: text(formData, "question"),
      answer: text(formData, "answer"),
      sort_order: Number(text(formData, "sort_order") ?? 0),
    };
  const mediaType = text(formData, "media_type") === "video" ? "video" : "image";
  const imageUrl = text(formData, "image_url");
  const videoUrl = text(formData, "video_url");
  if (mediaType === "image" && !imageUrl) throw new Error("gallery-image-required");
  if (mediaType === "video" && !videoUrl) throw new Error("gallery-video-required");
  return {
    ...common,
    title: text(formData, "title"),
    caption: text(formData, "caption"),
    media_type: mediaType,
    image_url: imageUrl,
    image_alt: text(formData, "image_alt"),
    video_url: videoUrl,
    video_provider: videoUrl ? videoProvider(formData) : null,
    poster_url: text(formData, "poster_url"),
    bucket: text(formData, "bucket"),
    sort_order: Number(text(formData, "sort_order") ?? 0),
  };
}

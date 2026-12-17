import {registrationState} from "@/lib/cms/scheduling";
import { studioMediaObjectName } from "@/lib/cms/validation";
import { createClient } from "@supabase/supabase-js";
import { gearCategories, gearPriceUnits } from "@/lib/gear";
import { supportedGames } from "@/lib/games";
import { getSupabaseConfig, isSupabaseConfigured } from "@/lib/supabase/config";
import type { Branch, LeaderboardEntry, ChampionPlacement, ContentImage, ContentVideo, FaqItem, GalleryItem, GearItem, HallOfFameContent, HallOfFameTournament, HonoredMember, MediaProvider, MemberTier, PcTier, Promotion, PromotionTier, SupportedGame, Tournament, TournamentEvent, TournamentStatus } from "@/types";

export interface SupabaseContent {
  branches?: Branch[];
  promotions?: Promotion[];
  upcomingPromotions?: Promotion[];
  tournaments?: Tournament[];
  hallOfFame?: HallOfFameContent;
  leaderboard?: LeaderboardEntry[];
  heroImage?: ContentImage;
  heroMediaType?: "image" | "video";
  heroVideo?: ContentVideo;
  communityImage?: ContentImage;
  galleryItems?: GalleryItem[];
  featuredPromotion?: Promotion;
  pcTiers?: PcTier[];
  tournamentEvents?: TournamentEvent[];
  completedTournamentEvents?: TournamentEvent[];
  faqItems?: FaqItem[];
  gearItems?: GearItem[];
}

const games = supportedGames;
const communityGameDescriptions: Record<SupportedGame, string> = {
  "FC Online": "Sân chơi bóng đá điện tử cho những trận giao hữu, leo rank và giải đấu cộng đồng.",
  Valorant: "Không gian đấu đội, phối hợp chiến thuật và rèn kỹ năng FPS cùng đồng đội.",
  TFT: "Cộng đồng chiến thuật dành cho người chơi Đấu Trường Chân Lý tại Tiger.",
  AOE: "Kết nối những game thủ chiến thuật yêu thích AOE và các kèo giao lưu địa phương.",
  LoL: "Cộng đồng Liên Minh Huyền Thoại: ghép đội, luyện tập và tranh tài ngay tại quán.",
};
const memberTiers: MemberTier[] = ["Diamond", "Platinum", "Gold"];
const tournamentStatuses: TournamentStatus[] = ["upcoming", "registration_open", "ongoing", "completed"];
const mediaProviders: MediaProvider[] = ["upload", "youtube", "facebook", "external"];
const promotionTypes: Promotion["promotionType"][] = ["combo", "topup_bonus", "gift", "event", "discount", "other"];

const stagingSupabaseUrl = "https://kstvtiakoaljskbajmbt.supabase.co";
const stagingPreflightTimeoutMs = 2000;

export function isStagingSupabase() {
  return process.env.TIGER_STUDIO_ENV === "staging" && process.env.NEXT_PUBLIC_SUPABASE_URL === stagingSupabaseUrl;
}

function stagingFetch(timeoutMs?: number) {
  return (input: RequestInfo | URL, init?: RequestInit) => fetch(input, { ...init, redirect: "error", cache: "no-store", ...(timeoutMs ? { signal: AbortSignal.timeout(timeoutMs) } : {}) });
}

function createSupabaseClient(url: string, key: string, timeoutMs?: number) {
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    ...(isStagingSupabase() ? { global: { fetch: stagingFetch(timeoutMs) } } : {}),
  });
}

function todayInVietnam() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

function safeImage(src: unknown, alt: unknown): ContentImage | null {
  if (typeof src !== "string" || typeof alt !== "string" || !alt.trim()) return null;
  if (src.startsWith("/images/") || studioMediaObjectName(src)) return { src, alt };
  try {
    const url = new URL(src);
    if (url.protocol === "https:" && url.hostname.endsWith(".supabase.co") && url.pathname.startsWith("/storage/v1/object/public/")) return { src, alt };
  } catch {
    return null;
  }
  return null;
}

function safePlacements(value: unknown): ChampionPlacement[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is ChampionPlacement => {
    if (!item || typeof item !== "object") return false;
    const row = item as Record<string, unknown>;
    return (row.position === 1 || row.position === 2 || row.position === 3) && typeof row.displayName === "string" && Boolean(row.displayName.trim());
  }).slice(0,3).map(item=>({position:item.position,displayName:item.displayName,imageUrl:safeImage(item.imageUrl,item.displayName)?.src??null}));
}

function safeUrl(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? value : null;
  } catch {
    return null;
  }
}

function safeTextList(value: unknown, maxItems = 6): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && Boolean(item.trim())).map((item) => item.trim()).slice(0, maxItems);
}

function safeVideo(src: unknown, provider: unknown, posterUrl: unknown, alt: string): ContentVideo | null {
  const url = safeUrl(src);
  if (!url || !mediaProviders.includes(provider as MediaProvider)) return null;
  return { src: url, provider: provider as MediaProvider, poster: safeImage(posterUrl, alt) };
}

function mapPromotion(row: Record<string, unknown>, tiersByPromotionId: Map<string, PromotionTier[]> = new Map()): Promotion | null {
  if (typeof row.slug !== "string" || typeof row.name !== "string") return null;
  const promotionId = typeof row.id === "string" ? row.id : "";
  const promotionType = promotionTypes.includes(row.promotion_type as Promotion["promotionType"]) ? row.promotion_type as Promotion["promotionType"] : "combo";
  return {
    id: row.slug,
    name: row.name,
    promotionType,
    price: row.price === null || row.price === undefined || row.price === "" ? null : Number(row.price),
    highlights: safeTextList(row.highlights, 5),
    note: typeof row.note === "string" ? row.note : "",
    featured: Boolean(row.featured),
    image: safeImage(row.image_url, `Ảnh khuyến mãi ${row.name}`),
    branchScope: typeof row.branch_scope === "string" && row.branch_scope.trim() ? row.branch_scope : null,
    validFrom: typeof row.valid_from === "string" ? row.valid_from : null,
    validUntil: typeof row.valid_until === "string" ? row.valid_until : null,
    tiers: tiersByPromotionId.get(promotionId) ?? [],
  };
}

function mapPromotionTier(row: Record<string, unknown>): PromotionTier | null {
  const payAmount = Number(row.pay_amount ?? 0);
  const receiveAmount = Number(row.receive_amount ?? 0);
  if (payAmount <= 0 || receiveAmount <= 0) return null;
  return {
    payAmount,
    receiveAmount,
    bonusAmount: Number(row.bonus_amount ?? Math.max(receiveAmount - payAmount, 0)),
    note: typeof row.note === "string" && row.note.trim() ? row.note : null,
    sortOrder: Number(row.sort_order ?? 0),
  };
}

function mapTournament(row: Record<string, unknown>): TournamentEvent | null {
  if (typeof row.slug !== "string" || typeof row.name !== "string" || !games.includes(row.game as SupportedGame)) return null;
  const storedStatus = tournamentStatuses.includes(row.status as TournamentStatus) ? row.status as TournamentStatus : "completed";
  const status=registrationState({...row,status:storedStatus});
 const registrationOpen=status==="registration_open";
  return {
    id: typeof row.id === "string" ? row.id : row.slug,
    slug: row.slug,
    name: row.name,
    game: row.game as SupportedGame,
    description: typeof row.description === "string" ? row.description : "",
    heldOn: typeof row.held_on === "string" ? row.held_on : null,
    startsAt: typeof row.starts_at === "string" ? row.starts_at : null,
    endsAt: typeof row.ends_at === "string" ? row.ends_at : null,
    branchName: typeof row.branch_name === "string" ? row.branch_name : null,
    placements: safePlacements(row.placements),
 recapCover:safeImage(row.recap_cover,"Tổng kết "+row.name),
 recapAlbum:Array.isArray(row.recap_album)?row.recap_album.flatMap((url:unknown,index:number)=>{const image=safeImage(url,"Khoảnh khắc "+(index+1)+" · "+row.name);return image?[image]:[]}):[],
    image: safeImage(row.image_url, typeof row.image_alt === "string" ? row.image_alt : `Giải đấu ${row.name}`),
    video: safeVideo(row.video_url, row.video_provider, row.poster_url, `Ảnh đại diện video ${row.name}`),
    rules: typeof row.rules === "string" ? row.rules : null,
    entryFee: typeof row.entry_fee === "number" ? row.entry_fee : null,
    format: typeof row.format === "string" && row.format.trim() ? row.format : null,
    prizePool: row.prize_pool === null || row.prize_pool === undefined ? null : String(row.prize_pool),
    prizeFirst: typeof row.prize_first === "string" && row.prize_first.trim() ? row.prize_first : null,
    prizeSecond: typeof row.prize_second === "string" && row.prize_second.trim() ? row.prize_second : null,
    prizeThird: typeof row.prize_third === "string" && row.prize_third.trim() ? row.prize_third : null,
    status,
    registrationUrl: safeUrl(row.registration_url),
    registrationOpen,
    registrationClosesAt: typeof row.registration_closes_at === "string" ? row.registration_closes_at : null,
    showInHallOfFame: row.show_in_hall_of_fame === true,
    summaryTitle: typeof row.summary_title === "string" && row.summary_title.trim() ? row.summary_title : null,
    summaryContent: typeof row.summary_content === "string" && row.summary_content.trim() ? row.summary_content : null,
    highlights: safeTextList(row.highlights, 5),
    facebookPostUrl: safeUrl(row.facebook_post_url),
  };
}

export async function getSupabaseContent(): Promise<SupabaseContent | null> {
  if (!isSupabaseConfigured()) return null;
  const { url, key } = getSupabaseConfig();
  const supabase = createSupabaseClient(url, key);
  const today = todayInVietnam();

  const [branchResult, activePromotionResult, upcomingPromotionResult, tournamentResult, memberResult, imageResult, galleryResult, pcTierResult, faqResult, leaderboardResult, gearResult, extensionResult] = await Promise.all([
    supabase.from("branches").select("*").eq("published", true).eq("verified", true).order("sort_order"),
    supabase.from("promotions").select("*").eq("published", true).eq("verified", true).or(`valid_from.is.null,valid_from.lte.${today}`).order("featured", { ascending: false }).order("created_at", { ascending: false }),
    supabase.from("promotions").select("*").eq("published", true).eq("verified", true).gt("valid_from", today).order("valid_from", { ascending: true }),
    supabase.from("tournaments").select("*").eq("published", true).eq("verified", true).order("held_on", { ascending: false }),
    supabase.from("hall_of_fame_members").select("*").eq("published", true).eq("verified", true).eq("consent_confirmed", true).order("created_at", { ascending: false }),
    supabase.from("site_images").select("*").eq("published", true).eq("verified", true),
    supabase.from("gallery_items").select("*").eq("published", true).eq("verified", true).order("sort_order"),
    supabase.from("pc_tiers").select("*").eq("published", true).eq("verified", true).order("sort_order"),
    supabase.from("faq_items").select("*").eq("published", true).eq("verified", true).order("sort_order", { ascending: true }).order("created_at", { ascending: true }),
    supabase.from("leaderboard_entries").select("*").eq("published", true).eq("verified", true).eq("consent_confirmed", true).order("period_start", { ascending: false }).order("rank", { ascending: true }),
    supabase.from("gear_items").select("*").eq("published", true).eq("verified", true).order("sort_order", { ascending: true }).order("created_at", { ascending: true }),
    supabase.from("promotion_branches").select("promotion_id,branch_id,valid_until").gte("valid_until",today),
  ]);

  const branches: Branch[] = (branchResult.error ? [] : branchResult.data ?? []).map((row) => ({
    id: row.slug,
    name: row.name,
    area: row.area,
    address: row.address,
    mapUrl: row.map_url,
    phone: row.phone,
    openingHours: row.opening_hours,
    status: row.status,
    description: row.description,
    image: safeImage(row.image_url, row.image_alt || `Không gian tại ${row.name}`),
  }));

  const promotionRows=(activePromotionResult.error?[]:activePromotionResult.data??[]).flatMap(row=>{
 const dates=(extensionResult.data??[]).filter(x=>x.promotion_id===row.id).flatMap(d=>{
 const branch=branchResult.data?.find(b=>b.id===d.branch_id);
 return branch?[{name:String(branch.name),end:String(d.valid_until)}]:[];
 });
 const expired=row.valid_until&&row.valid_until<today;
 if(!dates.length)return expired?[]:[row];
 const text=dates.map(d=>d.name+" đến "+d.end.split("-").reverse().join("/")).join(", ");
 return [{...row,branch_scope:expired?"Chỉ "+text:[row.branch_scope,"Gia hạn "+text].filter(Boolean).join(" · "),valid_until:expired?null:row.valid_until,valid_from:expired?null:row.valid_from}];
 });
  const upcomingPromotionRows = upcomingPromotionResult.error ? [] : upcomingPromotionResult.data ?? [];
  const promotionIds = [...promotionRows, ...upcomingPromotionRows].flatMap((row) => typeof row.id === "string" ? [row.id] : []);
  const tiersByPromotionId = new Map<string, PromotionTier[]>();
  if (promotionIds.length) {
    const { data: tierRows } = await supabase.from("promotion_tiers").select("*").in("promotion_id", promotionIds).order("sort_order");
    for (const row of tierRows ?? []) {
      if (typeof row.promotion_id !== "string") continue;
      const tier = mapPromotionTier(row);
      if (!tier) continue;
      tiersByPromotionId.set(row.promotion_id, [...(tiersByPromotionId.get(row.promotion_id) ?? []), tier]);
    }
  }

  const promotions = promotionRows.flatMap((row) => {
    const promotion = mapPromotion(row, tiersByPromotionId);
    return promotion ? [promotion] : [];
  });
  const upcomingPromotions = upcomingPromotionRows.flatMap((row) => {
    const promotion = mapPromotion(row, tiersByPromotionId);
    return promotion ? [promotion] : [];
  });

  const tournamentRows = (tournamentResult.error ? [] : tournamentResult.data ?? []).filter((row) => games.includes(row.game as SupportedGame));
  const mappedEvents = tournamentRows.map((row) => mapTournament(row)).filter((event): event is TournamentEvent => Boolean(event));
  const tournaments: Tournament[] = games.map((game) => ({ id: game.toLowerCase().replaceAll(" ", "-"), game, description: communityGameDescriptions[game] }));
  const hallTournaments: HallOfFameTournament[] = mappedEvents.filter((event) => event.status === "completed" && event.showInHallOfFame).map((event) => ({ id: event.slug, slug: event.slug, status: "verified", name: event.name, game: event.game, heldOn: event.heldOn ?? event.startsAt, branchName: event.branchName, placements: event.placements, image: event.image, video: event.video, showInHallOfFame: true }));
  const allMembers: HonoredMember[] = (memberResult.error ? [] : memberResult.data ?? []).filter((row) => memberTiers.includes(row.tier as MemberTier)).map((row) => ({
    id: row.id,
    status: "verified",
    displayName: row.display_name,
    tier: row.tier as MemberTier,
    periodLabel: typeof row.period_label === "string" ? row.period_label : null,
    honorMonth: typeof row.honor_month === "string" ? row.honor_month : null,
    memberPoints: Math.max(0, Number(row.member_points ?? 0)),
    sortOrder: Number(row.sort_order ?? 0),
    note: typeof row.note === "string" && row.note.trim() ? row.note : null,
    consentConfirmed: true,
    image: safeImage(row.image_url, row.image_alt || `Hội viên ${row.display_name}`),
  }));
  const newestHonorMonth = allMembers.map((member) => member.honorMonth).filter((value): value is string => Boolean(value)).sort().at(-1) ?? null;
  const members = allMembers
    .filter((member) => !newestHonorMonth || member.honorMonth === newestHonorMonth)
    .sort((a, b) => b.memberPoints - a.memberPoints || a.sortOrder - b.sortOrder || String(a.displayName).localeCompare(String(b.displayName), "vi"));

  const images = new Map<string, ContentImage>();
  for (const row of imageResult.error ? [] : imageResult.data ?? []) {
    const image = safeImage(row.public_url, row.alt_text);
    if (image) images.set(row.image_key, image);
  }
  const heroRow = (imageResult.error ? [] : imageResult.data ?? []).find((row) => row.image_key === "hero-main");
  const heroVideo = heroRow ? safeVideo(heroRow.video_url, heroRow.video_provider, heroRow.poster_url, typeof heroRow.alt_text === "string" ? heroRow.alt_text : "Video không gian Tiger Esports") : null;
  const heroMediaType = heroRow ? (heroRow.media_type === "video" && heroVideo ? "video" : "image") : undefined;

  const galleryItems: GalleryItem[] = (galleryResult.error ? [] : galleryResult.data ?? []).flatMap((row) => {
    const mediaType = row.media_type === "video" ? "video" : "image";
    const image = safeImage(row.image_url, row.image_alt || row.title);
    const video = safeVideo(row.video_url, row.video_provider, row.poster_url, `Ảnh đại diện video ${row.title}`);
    if ((mediaType === "image" && !image) || (mediaType === "video" && !video)) return [];
    return [{ id: row.id, title: row.title, caption: typeof row.caption === "string" ? row.caption : null, mediaType, image, video }];
  });

  const pcTiers: PcTier[] = (pcTierResult.error ? [] : pcTierResult.data ?? []).map((row) => ({
    id: row.slug,
    name: row.name,
    hourlyPrice:typeof row.hourly_price==="number"?row.hourly_price:null,
    subtitle: row.subtitle,
    cpu: row.cpu,
    gpu: row.gpu,
    ram: row.ram,
    monitor: row.monitor,
    mainboard: row.mainboard,
    storage: row.storage,
    peripherals: row.peripherals,
    note: row.note,
    branchScope: row.branch_scope,
    featured: Boolean(row.featured),
    description: row.subtitle || row.note || "",
  }));
  const faqItems: FaqItem[] = (faqResult.error ? [] : faqResult.data ?? []).flatMap((row) => {
    if (typeof row.id !== "string" || typeof row.question !== "string" || typeof row.answer !== "string" || !row.question.trim() || !row.answer.trim()) return [];
    return [{ id: row.id, question: row.question.trim(), answer: row.answer.trim() }];
  });

  const leaderboard: LeaderboardEntry[] = (leaderboardResult.error ? [] : leaderboardResult.data ?? []).flatMap((row) => {
    const rank = Number(row.rank);
    if ((row.period_type !== "week" && row.period_type !== "month") || typeof row.id !== "string" || typeof row.branch_slug !== "string" || typeof row.period_start !== "string" || typeof row.display_name !== "string" || !row.display_name.trim() || !Number.isInteger(rank) || rank < 1 || rank > 5) return [];
    return [{ id: row.id, branchId: row.branch_slug, period: row.period_type, periodStart: row.period_start.slice(0, 10), rank, displayName: row.display_name.trim(), points: Math.max(0, Number(row.points ?? 0)) }];
  });

  const gearItems: GearItem[] = (gearResult.error ? [] : gearResult.data ?? []).flatMap((row) => {
    if (typeof row.id !== "string" || typeof row.name !== "string" || !row.name.trim()) return [];
    const category = gearCategories.some((item) => item.value === row.category) ? row.category as GearItem["category"] : "other";
    const priceUnit = gearPriceUnits.some((item) => item.value === row.price_unit) ? row.price_unit as GearItem["priceUnit"] : "hour";
    const price = row.price === null || row.price === undefined ? null : Number(row.price);
    return [{
      id: row.id,
      name: row.name.trim(),
      category,
      description: typeof row.description === "string" && row.description.trim() ? row.description.trim() : null,
      specs: safeTextList(row.specs, 5),
      price: price !== null && Number.isFinite(price) && price >= 0 ? price : null,
      priceUnit,
      note: typeof row.note === "string" && row.note.trim() ? row.note.trim() : null,
      branchScope: typeof row.branch_scope === "string" && row.branch_scope.trim() ? row.branch_scope.trim() : null,
      image: safeImage(row.image_url, typeof row.image_alt === "string" && row.image_alt.trim() ? row.image_alt : row.name),
      available: row.out_of_stock !== true,
    }];
  });

  const statusPriority: Record<TournamentStatus, number> = { registration_open: 0, ongoing: 1, upcoming: 2, completed: 3 };
  const tournamentEvents = mappedEvents.filter((event) => event.status !== "completed").sort((a, b) => statusPriority[a.status] - statusPriority[b.status] || String(a.startsAt ?? a.heldOn ?? "").localeCompare(String(b.startsAt ?? b.heldOn ?? "")));
  const completedTournamentEvents = mappedEvents.filter((event) => event.status === "completed").sort((a, b) => String(b.heldOn ?? b.startsAt ?? "").localeCompare(String(a.heldOn ?? a.startsAt ?? "")));

  return {
    branches: branches.length ? branches : undefined,
    promotions: promotions.length ? promotions : undefined,
    upcomingPromotions: upcomingPromotions.length ? upcomingPromotions : undefined,
    tournaments: tournaments.length ? tournaments : undefined,
    hallOfFame: { tournaments: hallTournaments, members, consentNotice: "Danh sách vinh danh theo từng tháng và chỉ hiển thị khi khách hàng đồng ý." },
    leaderboard: leaderboard.length ? leaderboard : undefined,
    heroImage: images.get("hero-main"),
    heroMediaType,
    heroVideo: heroVideo ?? undefined,
    communityImage: images.get("community-tournament"),
    galleryItems: galleryItems.length ? galleryItems : undefined,
    featuredPromotion: promotions.find((promotion) => promotion.featured) ?? promotions[0],
    pcTiers: pcTiers.length ? pcTiers : undefined,
    tournamentEvents: tournamentEvents.length ? tournamentEvents : undefined,
    completedTournamentEvents: completedTournamentEvents.length ? completedTournamentEvents : undefined,
    faqItems: faqItems.length ? faqItems : undefined,
    gearItems: gearItems.length ? gearItems : undefined,
  };
}

export async function getSupabaseTournamentBySlug(slug: string): Promise<TournamentEvent | null> {
  if (!isSupabaseConfigured()) return null;
  const { url, key } = getSupabaseConfig();
  const supabase = createSupabaseClient(url, key);
  const { data, error } = await supabase.from("tournaments").select("*").eq("slug", slug).eq("published", true).eq("verified", true).maybeSingle();
  if (error || !data) return null;
  return mapTournament(data);
}

export async function getStagingPublicTournamentStatus(slug: string): Promise<"found" | "missing"> {
  if (!isStagingSupabase()) throw new Error("Preflight giải đấu chỉ dùng cho staging.");
  const { url, key } = getSupabaseConfig();
  const supabase = createSupabaseClient(url, key, stagingPreflightTimeoutMs);
  const { data, error } = await supabase.from("tournaments").select("id").eq("slug", slug).eq("published", true).eq("verified", true).maybeSingle();
  if (error) throw new Error("Supabase preflight giải đấu thất bại.");
  return data ? "found" : "missing";
}

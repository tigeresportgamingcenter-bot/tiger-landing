export interface ContentImage {
  src: string;
  alt: string;
}

export type MediaProvider = "upload" | "youtube" | "facebook" | "external";

export interface ContentVideo {
  src: string;
  provider: MediaProvider;
  poster: ContentImage | null;
}

export interface GalleryItem {
  id: string;
  title: string;
  caption: string | null;
  mediaType: "image" | "video";
  image: ContentImage | null;
  video: ContentVideo | null;
}

export interface Branch {
  id: string;
  name: string;
  area: string;
  address: string;
  mapUrl: string | null;
  phone: string | null;
  openingHours: string | null;
  status: "active" | "temporarily-closed" | "unverified";
  description: string;
  image: ContentImage | null;
}

export interface PcTier {
  hourlyPrice?:number|null;
  id: string;
  name: string;
  subtitle: string | null;
  cpu: string;
  gpu: string;
  ram: string;
  monitor: string;
  mainboard: string | null;
  storage: string | null;
  peripherals: string | null;
  note: string | null;
  branchScope: string | null;
  featured: boolean;
  description: string;
}

export interface PricingPlan {
  tierId: string;
  tier: string;
  pricePerHour: number;
  note: string;
  featured?: boolean;
  branchIds: string[];
  validFrom: string | null;
  validUntil: string | null;
  promotionStatus: "standard" | "promotional" | "unverified";
}

export interface Promotion {
  id: string;
  name: string;
  promotionType: "combo" | "topup_bonus" | "gift" | "event" | "discount" | "other";
  price: number | null;
  highlights: string[];
  note: string;
  featured: boolean;
  image: ContentImage | null;
  branchScope: string | null;
  validFrom: string | null;
  validUntil: string | null;
  tiers: PromotionTier[];
}

export interface PromotionTier {
  payAmount: number;
  receiveAmount: number;
  bonusAmount: number;
  note: string | null;
  sortOrder: number;
}

export type GearCategory = "mouse" | "keyboard" | "headset" | "controller" | "mousepad" | "combo" | "other";
export type GearPriceUnit = "hour" | "day" | "turn";

export interface GearItem {
  id: string;
  name: string;
  category: GearCategory;
  /** Why a customer should rent it, in plain words. */
  description: string | null;
  /** Short spec lines, for example "Nhẹ chỉ 60 g". */
  specs: string[];
  /** Price in VND for one price unit. Null means "ask at the counter". */
  price: number | null;
  priceUnit: GearPriceUnit;
  note: string | null;
  branchScope: string | null;
  image: ContentImage | null;
  available: boolean;
}

export interface Tournament {
  id: string;
  game: string;
  description: string;
}

export type SupportedGame = "FC Online" | "Valorant" | "TFT" | "AOE" | "LoL";
export type LeaderboardPeriod = "week" | "month";
export type TournamentStatus = "upcoming" | "registration_open" | "ongoing" | "completed";
export type HallOfFameStatus = "verified" | "placeholder";
export type MemberTier = "Diamond" | "Platinum" | "Gold";

export interface ChampionPlacement {
  imageUrl?:string|null;
  position: 1 | 2 | 3;
  displayName: string;
}

export interface HallOfFameTournament {
  id: string;
  slug: string;
  status: HallOfFameStatus;
  name: string | null;
  game: SupportedGame;
  heldOn: string | null;
  branchName: string | null;
  placements: ChampionPlacement[];
  image: ContentImage | null;
  video: ContentVideo | null;
  showInHallOfFame: boolean;
}

export interface LeaderboardEntry {
  id: string;
  branchId: string;
  period: LeaderboardPeriod;
  periodStart: string;
  rank: number;
  displayName: string;
  points: number;
}

export interface HonoredMember {
  id: string;
  status: HallOfFameStatus;
  displayName: string | null;
  tier: MemberTier | null;
  periodLabel: string | null;
  honorMonth: string | null;
  memberPoints: number;
  sortOrder: number;
  note: string | null;
  consentConfirmed: boolean;
  image: ContentImage | null;
}

export interface HallOfFameContent {
  tournaments: HallOfFameTournament[];
  members: HonoredMember[];
  consentNotice: string;
}

export interface TournamentEvent {
  recapAlbum?:ContentImage[];
  recapCover?:ContentImage|null;
  id: string;
  slug: string;
  name: string;
  game: SupportedGame;
  description: string;
  heldOn: string | null;
  startsAt: string | null;
  endsAt: string | null;
  branchName: string | null;
  placements: ChampionPlacement[];
  image: ContentImage | null;
  video: ContentVideo | null;
  rules: string | null;
  entryFee: number | null;
  format: string | null;
  prizePool: string | null;
  prizeFirst: string | null;
  prizeSecond: string | null;
  prizeThird: string | null;
  status: TournamentStatus;
  registrationUrl: string | null;
  registrationOpen: boolean;
  /** When registration closes; null means there is no deadline. */
  registrationClosesAt: string | null;
  showInHallOfFame: boolean;
  summaryTitle: string | null;
  summaryContent: string | null;
  highlights: string[];
  facebookPostUrl: string | null;
}

export interface SocialLinks {
  facebook: string;
  zalo: string | null;
  hotline: string | null;
  googleMaps: string | null;
  /** Public Google Form for complaints. Null until the shop publishes one. */
  complaintForm: string | null;
}

export interface SiteSettings {
  brandName: string;
  locale: string;
  primaryActionLabel: string;
}

export interface NavigationItem {
  label: string;
  href: string;
}

export interface HeroStat {
  value: string;
  label: string;
}

export interface HeroContent {
  eyebrow: string;
  title: string;
  highlightedTitle: string;
  description: string;
  supportingText: string;
  readinessLabel: string;
  facts: string[];
  image: ContentImage | null;
  mediaType: "image" | "video";
  video: ContentVideo | null;
}

export interface CommunityHighlight {
  id: string;
  title: string;
  description: string;
  icon: "trophy" | "users";
}

export interface ContactContent {
  eyebrow: string;
  titleLines: string[];
  facebookLabel: string;
  zaloLabel: string;
  mapsLabel: string;
  hotlineLabel: string;
}

export interface FaqItem {
  id: string;
  question: string;
  answer: string;
}

export interface SiteContent {
  branches: Branch[];
  pcTiers: PcTier[];
  pricing: PricingPlan[];
  promotions: Promotion[];
  upcomingPromotions: Promotion[];
  tournaments: Tournament[];
  socialLinks: SocialLinks;
  siteSettings: SiteSettings;
  navigation: NavigationItem[];
  heroContent: HeroContent;
  communityHighlights: CommunityHighlight[];
  contactContent: ContactContent;
  featuredPromotion: Promotion | null;
  communityImage: ContentImage | null;
  hallOfFame: HallOfFameContent;
  leaderboard: LeaderboardEntry[];
  galleryItems: GalleryItem[];
  tournamentEvents: TournamentEvent[];
  completedTournamentEvents: TournamentEvent[];
  faqItems: FaqItem[];
  gearItems: GearItem[];
}

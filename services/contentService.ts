import { existsSync } from "node:fs";
import { join } from "node:path";
import { branches } from "@/data/branches";
import { hallOfFame } from "@/data/hallOfFame";
import { pcTiers } from "@/data/pcTiers";
import { pricing } from "@/data/pricing";
import { promotions } from "@/data/promotions";
import { socialLinks } from "@/data/socialLinks";
import { tournaments } from "@/data/tournaments";
import { communityHighlights, communityImage, contactContent, faqItems, heroContent, navigation, siteSettings } from "@/data/siteContent";
import { isDemoEnabled } from "@/lib/demo";
import type { ContentImage, SiteContent } from "@/types";
import { connection } from "next/server";
import { isStagingSupabase, getSupabaseContent, getSupabaseTournamentBySlug } from "./supabaseContentService";
import type { TournamentEvent } from "@/types";

function getAvailableImage(image: ContentImage | null): ContentImage | null {
  if (!image) return null;
  const publicPath = join(process.cwd(), "public", image.src.replace(/^\//, ""));
  return existsSync(publicPath) ? image : null;
}

async function withOptionalDemo(content: SiteContent): Promise<SiteContent> {
  if (!isDemoEnabled()) return content;
  const { withDemoContent } = await import("@/data/demo");
  return withDemoContent(content);
}

export async function getSiteContent(): Promise<SiteContent> {
  if (isStagingSupabase()) await connection();
  const fallback: SiteContent = {
    branches: branches.map((branch) => ({ ...branch, image: getAvailableImage(branch.image) })),
    pcTiers,
    pricing,
    promotions,
    upcomingPromotions: [],
    tournaments,
    socialLinks,
    siteSettings,
    navigation,
    heroContent: { ...heroContent, image: getAvailableImage(heroContent.image) },
    communityHighlights,
    contactContent,
    featuredPromotion: promotions.find((promotion) => promotion.id === "combo-chien-than") ?? null,
    communityImage: getAvailableImage(communityImage),
    hallOfFame: {
      ...hallOfFame,
      tournaments: hallOfFame.tournaments.map((tournament) => ({ ...tournament, image: getAvailableImage(tournament.image) })),
      members: hallOfFame.members.map((member) => ({ ...member, image: getAvailableImage(member.image) })),
    },
    leaderboard: [],
    galleryItems: [],
    tournamentEvents: [],
    completedTournamentEvents: [],
    faqItems,
    gearItems: [],
  };

  try {
    const remote = await getSupabaseContent();
    if (!remote) return withOptionalDemo(fallback);
    const remotePromotions = remote.promotions ?? fallback.promotions;
    return {
      ...fallback,
      branches: remote.branches ?? fallback.branches,
      promotions: remotePromotions,
      upcomingPromotions: remote.upcomingPromotions ?? fallback.upcomingPromotions,
      tournaments: remote.tournaments ?? fallback.tournaments,
      heroContent: {
        ...fallback.heroContent,
        image: remote.heroImage ?? fallback.heroContent.image,
        mediaType: remote.heroMediaType ?? fallback.heroContent.mediaType,
        video: remote.heroVideo ?? fallback.heroContent.video,
      },
      communityImage: remote.communityImage ?? fallback.communityImage,
      hallOfFame: remote.hallOfFame ?? fallback.hallOfFame,
      featuredPromotion: remote.featuredPromotion ?? remotePromotions.find((promotion) => promotion.featured) ?? fallback.featuredPromotion,
      leaderboard: remote.leaderboard ?? fallback.leaderboard,
      galleryItems: remote.galleryItems ?? fallback.galleryItems,
      pcTiers: remote.pcTiers ?? fallback.pcTiers,
 pricing: [...(remote.pcTiers??[]).flatMap(t=>t.hourlyPrice!=null?[{tierId:t.id,tier:t.name,pricePerHour:t.hourlyPrice,note:t.note??"",featured:t.featured,branchIds:[],validFrom:null,validUntil:null,promotionStatus:"standard" as const}]:[]),...fallback.pricing.filter(p=>!remote.pcTiers?.some(t=>t.hourlyPrice!=null&&(t.id===p.tierId||t.name===p.tier)))],
      tournamentEvents: remote.tournamentEvents ?? fallback.tournamentEvents,
      completedTournamentEvents: remote.completedTournamentEvents ?? fallback.completedTournamentEvents,
      faqItems: remote.faqItems ?? fallback.faqItems,
      gearItems: remote.gearItems ?? fallback.gearItems,
    };
  } catch {
    return withOptionalDemo(fallback);
  }
}

export async function getPublishedTournamentBySlug(slug: string): Promise<TournamentEvent | null> {
  if (isStagingSupabase()) await connection();
  try {
    const remote = await getSupabaseTournamentBySlug(slug);
    if (remote) return remote;
  } catch {
    // Static fallback below keeps public pages available.
  }
  if (isDemoEnabled()) {
    const { demoTournaments } = await import("@/data/demo");
    const demoTournament = demoTournaments.find((item) => item.slug === slug);
    if (demoTournament) return demoTournament;
  }
  const staticTournament = hallOfFame.tournaments.find((item) => item.status === "verified" && item.id === slug);
  if (!staticTournament || !staticTournament.name) return null;
  return {
    id: staticTournament.id,
    slug: staticTournament.id,
    name: staticTournament.name,
    game: staticTournament.game,
    description: "",
    heldOn: staticTournament.heldOn,
    startsAt: null,
    endsAt: null,
    branchName: staticTournament.branchName,
    placements: staticTournament.placements,
    image: getAvailableImage(staticTournament.image),
    video: staticTournament.video,
    rules: null,
    entryFee: null,
    format: null,
    prizePool: null,
    prizeFirst: null,
    prizeSecond: null,
    prizeThird: null,
    status: "completed",
    registrationUrl: null,
    registrationOpen: false,
    registrationClosesAt: null,
    showInHallOfFame: staticTournament.showInHallOfFame,
    summaryTitle: null,
    summaryContent: null,
    highlights: [],
    facebookPostUrl: null,
  };
}

import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";
import { getStagingPublicTournamentStatus, isStagingSupabase } from "@/services/supabaseContentService";

const privateNoStore = "private, no-store";
const tournamentPathPattern = /^\/giai-dau\/([^/]+)$/;
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/i;

function isUnder(pathname: string, base: string) {
  return pathname === base || pathname.startsWith(`${base}/`);
}

function htmlResponse(status: number, title: string, body: string, headers: Record<string, string> = {}) {
  return new NextResponse(`<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>${title}</title></head><body><h1>${title}</h1>${body}</body></html>`, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex", ...headers },
  });
}

function tournamentNotFound() {
  return htmlResponse(404, "Không tìm thấy giải đấu", `<p>Giải đấu bạn tìm không tồn tại hoặc chưa được công bố. <a href="/giai-dau">Xem danh sách giải đấu</a></p>`);
}

function tournamentUnavailable() {
  return htmlResponse(503, "Tạm thời không tải được giải đấu", `<p>Vui lòng thử lại sau ít phút.</p>`, { "Retry-After": "30" });
}

async function tournamentPreflight(slug: string) {
  if (slug.length > 120 || !slugPattern.test(slug)) return tournamentNotFound();
  try {
    const status = await getStagingPublicTournamentStatus(slug);
    return status === "found" ? NextResponse.next() : tournamentNotFound();
  } catch {
    return tournamentUnavailable();
  }
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (!isStagingSupabase()) {
    return isUnder(pathname, "/admin") ? updateSession(request) : NextResponse.next();
  }

  if (isUnder(pathname, "/admin")) {
    const response = await updateSession(request);
    response.headers.set("Cache-Control", privateNoStore);
    return response;
  }
  if (isUnder(pathname, "/api/admin") || isUnder(pathname, "/api/cms")) {
    const response = NextResponse.next();
    response.headers.set("Cache-Control", privateNoStore);
    return response;
  }
  const tournamentMatch = tournamentPathPattern.exec(pathname);
  if (tournamentMatch) return tournamentPreflight(tournamentMatch[1]);
  return NextResponse.next();
}

export const config = {
  matcher: ["/admin/:path*", "/api/admin/:path*", "/api/cms/:path*", "/giai-dau/:slug"],
  runtime: "nodejs",
};

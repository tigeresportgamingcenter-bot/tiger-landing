import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { privateMediaBucket, studioMediaObjectName, studioMediaPrefix } from "@/lib/cms/validation";

export const dynamic = "force-dynamic";

// Never cached: when a tournament is hidden, the next request must already get 404.
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex" };
const types: Record<string, string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };

const empty = (status: number) => new Response(null, { status, headers });

/**
 * Serves one image from the private studio-media bucket. Access is decided by storage RLS
 * (media_private.visible): visitors read it only while a published and verified tournament references it,
 * and a signed-in admin can read it for previews. Hidden, missing or malformed paths all answer 404.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  const name = studioMediaObjectName(studioMediaPrefix + path.join("/"));
  if (!name || !isSupabaseConfigured()) return empty(404);

  const supabase = await createClient();
  const { data, error } = await supabase.storage.from(privateMediaBucket).download(name);
  if (error || !data) {
    // A refused or missing object is a plain 404; an outage is not.
    const status = (error as { status?: number } | null)?.status;
    return empty(status && status >= 400 && status < 500 ? 404 : 503);
  }
  return new Response(data, {
    status: 200,
    headers: { ...headers, "Content-Type": types[name.split(".").pop() ?? ""] ?? "application/octet-stream", "Content-Length": String(data.size) },
  });
}

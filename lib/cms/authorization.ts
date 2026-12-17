import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
export async function adminSession() {
  if (!isSupabaseConfigured()) return null;
  const db = await createClient();
  const {
    data: { user },
    error,
  } = await db.auth.getUser();
  if (!user || error) return null;
  const permission = await db.rpc("is_admin");
  return permission.data === true && !permission.error ? db : null;
}

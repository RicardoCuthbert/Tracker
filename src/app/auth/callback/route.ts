import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { authConfig } from "@/lib/supabase/config";

export async function GET(request: NextRequest) {
  const config = authConfig();
  if (!config) return new NextResponse("Authentication unavailable", { status: 503, headers: { "Cache-Control": "no-store" } });
  const code = request.nextUrl.searchParams.get("code");
  const tokenHash = request.nextUrl.searchParams.get('token_hash');
  // Only the recovery email link carries type=recovery; it chooses between two fixed local pages, never a caller URL.
  const recovery = Boolean(tokenHash) && request.nextUrl.searchParams.get('type') === 'recovery';
  try {
    const supabase = await createClient();
    if (code || tokenHash) {
      const { error } = code ? await supabase.auth.exchangeCodeForSession(code)
        : await supabase.auth.verifyOtp({ token_hash: tokenHash!, type: recovery ? 'recovery' : 'email' });
      if (!error) {
        const { data: { user }, error: identityError } = await supabase.auth.getUser();
        if (!identityError && user?.email_confirmed_at) {
          // Home provisions the personal workspace and shows its own error when that fails.
          return NextResponse.redirect(`${config.site}${recovery ? '/auth/reset' : '/'}`, { headers: { "Cache-Control": "private, no-store" } });
        }
        await supabase.auth.signOut();
      }
    }
  } catch { /* Provider errors never expose details or grant access. */ }
  // Fixed local destination. Never trust forwarded hosts or a caller's next URL.
  return NextResponse.redirect(`${config.site}/sign-in?status=failed`, { headers: { "Cache-Control": "private, no-store" } });
}

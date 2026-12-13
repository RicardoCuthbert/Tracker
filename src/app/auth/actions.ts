"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { authConfig } from "@/lib/supabase/config";
import { credentials, emailAddress } from "@/lib/supabase/credentials";
import { verifiedSession } from "@/lib/supabase/session";
import { financeReader } from "@/lib/supabase/finance";
import { searchCookie } from "@/features/transactions/ledger-days";

export async function signInPassword(_state: { message: string }, form: FormData) {
  const input = credentials(form);
  if (!input) return { message: 'Enter a valid email and password.' };
  if (!authConfig()) return { message: 'Sign-in isn’t set up on this server yet.' };
  try {
    const client = await createClient();
    const { error } = await client.auth.signInWithPassword(input);
    if (error) return { message: 'That email and password didn’t work. If you just signed up, confirm your email first.' };
  } catch { return { message: 'We couldn’t reach the sign-in service. Try again.' }; }
  revalidatePath('/', 'layout');
  redirect('/auth/ready');
}

export async function signUp(_state: { message: string }, form: FormData) {
  const input = credentials(form);
  if (!input || input.password.length < 8) return { message: 'Enter a valid email and a password of at least 8 characters.' };
  const config = authConfig();
  if (!config) return { message: 'Sign-in isn’t set up on this server yet.' };
  let authenticated = false;
  try {
    const client = await createClient();
    const { data, error } = await client.auth.signUp({ ...input, options: { emailRedirectTo: `${config.site}/auth/callback` } });
    if (error) return { message: 'Signup could not be completed. Try again or sign in with an existing account.' };
    authenticated = Boolean(data.session);
  } catch { return { message: 'We couldn’t reach the sign-in service. Try again.' }; }
  if (authenticated) {
    revalidatePath('/', 'layout');
    redirect('/auth/ready');
  }
  return { message: 'Check your inbox to confirm your email. Already have an account? Sign in instead.' };
}

export async function requestPasswordReset(_state: { message: string }, form: FormData) {
  const email = emailAddress(form);
  if (!email) return { message: 'Enter a valid email.' };
  const config = authConfig();
  if (!config) return { message: 'Sign-in isn’t set up on this server yet.' };
  try {
    const client = await createClient();
    // Supabase answers the same for unknown emails, so this never reveals who has an account.
    const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: `${config.site}/auth/callback` });
    if (error) return { message: 'We couldn’t send a reset link right now. Wait a minute and try again.' };
  } catch { return { message: 'We couldn’t reach the sign-in service. Try again.' }; }
  return { message: 'If that email has an account, a reset link is on its way. Open it in this or any browser.' };
}

export async function updatePassword(_state: { message: string }, form: FormData) {
  const session = await verifiedSession();
  if (!session.ok) {
    if (session.reason !== 'unavailable') redirect('/sign-in');
    return { message: 'We couldn’t confirm you’re signed in. Try again.' };
  }
  const password = form instanceof FormData ? form.get('password') : null;
  if (typeof password !== 'string' || password.length < 8 || password.length > 1024) return { message: 'Enter a password of at least 8 characters.' };
  try {
    const { error } = await session.client.auth.updateUser({ password });
    if (error) return { message: error.code === 'same_password' ? 'Choose a password different from your current one.'
      : error.code === 'reauthentication_needed' ? 'For safety, sign in again (or open a fresh reset link), then set the new password.'
      : 'That password couldn’t be saved. Try a longer or less common one.' };
  } catch { return { message: 'We couldn’t confirm the new password was saved. Try again.' }; }
  // Password is already changed; failing to end other sessions must not report the change as failed.
  try { await session.client.auth.signOut({ scope: 'others' }); } catch { /* best effort */ }
  revalidatePath('/', 'layout');
  redirect('/auth/ready?status=password-updated');
}

export async function signInGoogle() {
  const config = authConfig();
  if (!config) redirect("/sign-in?status=unavailable");
  let destination: string | undefined;
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${config.site}/auth/callback`, queryParams: { prompt: "select_account" } },
    });
    if (!error && data.url) destination = data.url;
  } catch { /* Show only a safe provider failure. */ }
  redirect(destination ?? '/sign-in?status=failed');
}

export async function signOut() {
  let failed = false;
  try {
    const supabase = await createClient();
    // D4: the saved search is path-scoped to the personal workspace's Transactions page; delete it there while still signed in.
    const list = await financeReader(supabase).listWorkspaces();
    const personal = list.ok ? list.data.find(w => w.kind === 'personal') : undefined;
    if (personal) (await cookies()).set(searchCookie, '', { httpOnly: true, secure: true, sameSite: 'lax', path: `/w/${personal.id}/transactions`, maxAge: 0 });
    const { error } = await supabase.auth.signOut();
    failed = Boolean(error);
  } catch { failed = true; }
  if (failed) redirect("/auth/ready?status=signout-failed");
  revalidatePath("/", "layout");
  redirect("/sign-in");
}

import Link from 'next/link';
import { redirect } from 'next/navigation';
import { verifiedSession } from '@/lib/supabase/session';
import { financialError } from '@/lib/supabase/errors';
import { AuthForm } from '@/features/workspaces/auth-form';
import { AuthLayout } from '@/features/workspaces/auth-layout';
import { SessionChanged } from '@/features/workspaces/session-controls';
import { FinancialNotice } from '@/features/workspaces/views';

export const dynamic = 'force-dynamic';

/** Reached from the recovery link (which signs the person in), the account menu or /auth/ready. */
export default async function ResetPasswordPage() {
  const session = await verifiedSession();
  if (!session.ok) {
    if (session.reason !== 'unavailable') redirect('/sign-in');
    return <main className="content"><FinancialNotice error={financialError(null)} retry="/auth/reset" /></main>;
  }
  return <AuthLayout><SessionChanged />
    <h1>Choose a new password</h1><p className="muted break-all">For {session.user.email}</p>
    <AuthForm mode="reset" configured />
    <Link className="text-link" href="/" prefetch={false}>Back to my finances</Link>
  </AuthLayout>;
}

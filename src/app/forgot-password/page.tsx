import Link from 'next/link';
import { authConfig } from '@/lib/supabase/config';
import { AuthForm } from '@/features/workspaces/auth-form';
import { AuthLayout } from '@/features/workspaces/auth-layout';

export const dynamic = 'force-dynamic';

export default function ForgotPasswordPage() {
  return <AuthLayout>
    <h1>Reset your password</h1><p className="muted">We’ll email you a link to choose a new one.</p>
    <AuthForm mode="forgot" configured={Boolean(authConfig())} />
    <p className="small">Remembered it? <Link className="text-link" href="/sign-in">Sign in</Link></p>
  </AuthLayout>;
}

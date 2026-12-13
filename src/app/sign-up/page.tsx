import Link from 'next/link';
import { authConfig } from '@/lib/supabase/config';
import { AuthForm } from '@/features/workspaces/auth-form';
import { AuthLayout } from '@/features/workspaces/auth-layout';
import { SessionChanged } from '@/features/workspaces/session-controls';

export const dynamic = 'force-dynamic';

export default function SignUpPage() {
  return <AuthLayout><SessionChanged />
    <h1>Create your account</h1><p className="muted">Confirm your email and your private workspace is ready.</p>
    <AuthForm mode="sign-up" configured={Boolean(authConfig())} />
    <p className="small">Already have an account? <Link className="text-link" href="/sign-in">Sign in</Link></p>
  </AuthLayout>;
}

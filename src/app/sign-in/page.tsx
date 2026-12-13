import Link from "next/link";
import { ArrowRight, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { authConfig } from "@/lib/supabase/config";
import { signInGoogle } from "../auth/actions";
import { SessionChanged } from "@/features/workspaces/session-controls";
import { AuthForm } from "@/features/workspaces/auth-form";
import { AuthLayout } from "@/features/workspaces/auth-layout";

export const dynamic = "force-dynamic";

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const configured = Boolean(authConfig());
  const { status } = await searchParams;
  return <AuthLayout>
    <h1>Welcome back</h1><p className="muted">Sign in to see this month’s money.</p>
    <SessionChanged />{status === "failed" && <p role="alert" className="field-error mt-6">Sign-in or email confirmation didn’t go through. Try again.</p>}
    <AuthForm configured={configured} />
    <p className="auth-divider small muted"><span>or</span></p>
    <form action={signInGoogle}><Button type="submit" variant="outline" disabled={!configured} className="w-full">Continue with Google</Button></form>
    <p className="small mt-6">New here? <Link href="/sign-up" className="text-link">Create an account</Link></p>
    <div className="notice"><Info size={18} aria-hidden="true" /><p>{configured ? "Confirm your email to open your private workspace. Shared workspaces need an invitation." : "Sign-in isn’t set up on this server yet."}</p></div>
    <Link href="/budgets" prefetch={false} className="text-link mt-2">Preview with sample data<ArrowRight size={16} aria-hidden="true" /></Link>
  </AuthLayout>;
}

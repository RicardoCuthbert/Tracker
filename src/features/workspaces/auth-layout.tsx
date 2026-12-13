import Image from 'next/image';
import { BrandLogo } from '@/components/brand/brand-logo';

/** One layout for sign-in and sign-up: the supplied welcome artwork beside the form. */
export function AuthLayout({ children }: { children: React.ReactNode }) {
  return <main className="auth-page">
    <section className="auth-story"><BrandLogo href="/sign-in" />
      <Image src="/illustrations/welcome-together.webp" alt="" width={3420} height={2437} sizes="50vw" className="auth-hero enter" />
      <div><p className="auth-lede">A calmer way to keep track of money, yours and shared.</p><p>Record what comes in and goes out, one month at a time.</p></div>
    </section>
    <section className="auth-form-side"><div className="auth-form enter-late">{children}</div></section>
  </main>;
}

import { BrandLogo } from '@/components/brand/brand-logo';
import { EmptyState } from '@/components/brand/empty-state';
import type { FinancialFailure } from '@/lib/supabase/errors';
import { AccountMenu } from './account-menu';

export function FinancialNotice({ error, retry }: { error: FinancialFailure; retry: string }) {
  return <section className="panel" role="alert"><EmptyState illustration="comfort" heading="h2"
    title={error.kind === 'denied' ? 'You don’t have access to this' : 'We couldn’t load your workspace'}
    description={`${error.message} Nothing was changed.`} action={<a className="text-link" href={retry}>Try again</a>} /></section>;
}

export function LiveHeading({ email, children }: { email?: string; children?: React.ReactNode }) {
  return <>
    <div className="discovery-top"><BrandLogo /><AccountMenu email={email} /></div>
    <header className="page-heading"><div><h1>Your workspaces</h1><p>Record your money in Personal. Shared is view only.</p></div>{children}</header>
  </>;
}

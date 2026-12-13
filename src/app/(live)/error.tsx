'use client';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/brand/empty-state';

export default function ErrorPage({ reset }: { reset: () => void }) {
  return <main className="live-discovery"><section className="panel" role="alert"><EmptyState illustration="comfort" heading="h1" title="We couldn’t load this workspace"
    description="Nothing was changed, and no sample numbers are shown in place of yours. Try again in a moment." action={<Button onClick={reset}>Try again</Button>} /></section></main>;
}

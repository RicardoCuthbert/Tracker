'use client';

import type { ComponentProps } from 'react';
import Link, { useLinkStatus } from 'next/link';

function Pending() {
  const { pending } = useLinkStatus();
  return <span className="nav-pending" data-pending={pending || undefined} aria-hidden="true" />;
}

/** In-app link: the shell stays, only the page is fetched, and the tapped link shows it is loading. Never prefetched, so private pages load only on a tap. */
export function NavLink({ children, ...props }: Omit<ComponentProps<typeof Link>, 'prefetch'>) {
  return <Link {...props} prefetch={false}>{children}<Pending /></Link>;
}

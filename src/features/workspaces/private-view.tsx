'use client';

import { useCallback, useState, useSyncExternalStore } from 'react';
import Image from 'next/image';
import { usePathname, useRouter } from 'next/navigation';
import { toast, Toaster } from 'sonner';
import { sessionChannel, watchPrivateView } from './privacy';
import { PortalContainer, PortalConcealed } from '@/components/ui/portal-container';
import { Button } from '@/components/ui/button';
import { AppIcon } from '@/components/brand/brand-logo';
import { recheckPrivateAccess } from './recheck';

export function PrivateView({ children, verification, actor }: { children: React.ReactNode; verification: string; actor: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const [hidden, setHidden] = useState(false);
  const [discarded, setDiscarded] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [stale, setStale] = useState(false);
  const [lastVerification, setLastVerification] = useState(verification);
  // A new server render has rechecked the identity and workspace permissions.
  if (lastVerification !== verification) {
    setLastVerification(verification); setHidden(false); setDiscarded(false); setUnavailable(false); setStale(false);
  }
  const resume = useCallback(async () => {
    if (!container?.querySelector('[role="dialog"]')) { router.refresh(); return; }
    // Reauthorize without replacing a live draft with an error/loading page.
    let result: Awaited<ReturnType<typeof recheckPrivateAccess>>;
    try { result = await recheckPrivateAccess(actor, pathname.split('/')[2] ?? ''); }
    catch { result = 'unavailable'; }
    if (result === 'allowed') { setHidden(false); setUnavailable(false); setStale(true); }
    else if (result === 'unavailable') setUnavailable(true);
    else { setDiscarded(true); toast.dismiss(); router.refresh(); }
  }, [actor, container, pathname, router]);
  const subscribe = useCallback((notify: () => void) => {
    const hide = () => { setHidden(true); notify(); };
    const recheck = () => { setDiscarded(true); toast.dismiss(); hide(); router.refresh(); };
    const cleanup = watchPrivateView(window, document, hide, () => { void resume(); });
    const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(sessionChannel) : null;
    if (channel) channel.onmessage = recheck;
    return () => { cleanup(); channel?.close(); };
  }, [router, resume]);
  // SSR starts hidden; the browser must have focus before revealing a verified view.
  const active = useSyncExternalStore(subscribe,
    () => document.hasFocus() && document.visibilityState === 'visible', () => false);
  const concealed = hidden || !active;
  return <>{concealed && <div className="privacy-curtain">
      <Image src="/illustrations/cat-at-rest.svg" alt="" width={200} height={150} unoptimized />
      <div role="status" className="grid gap-2">
        <p className="curtain-title">{unavailable ? 'We couldn’t confirm your access' : 'Your finances are hidden'}</p>
        <p>{unavailable ? 'Your draft stays hidden until we can check again.' : 'Finance Planner hides your money while this window is in the background.'}</p>
      </div>
      <Button onClick={() => { void resume(); }}>{unavailable ? 'Try again' : 'Show my finances'}</Button>
      <span className="inline-flex items-center gap-2 small muted mt-4"><AppIcon />Finance Planner</span>
    </div>}
    {!concealed && stale && <p role="status" className="stale-banner">Welcome back. Records may have changed while you were away; saves still check for conflicts. Reload after finishing your draft.</p>}
    <PortalConcealed.Provider value={concealed}><PortalContainer.Provider value={container ?? undefined}><div ref={setContainer} hidden={concealed} inert={concealed}>
      {discarded ? null : <>{children}<Toaster position="top-center" offset={16} mobileOffset={16} closeButton={false} /></>}
    </div></PortalContainer.Provider></PortalConcealed.Provider></>;
}

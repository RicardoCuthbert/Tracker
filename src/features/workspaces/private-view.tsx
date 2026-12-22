'use client';

import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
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
  const [offline, setOffline] = useState(false);
  const checking = useRef(false);
  const focused = useRef<Element | null>(null);
  const [lastVerification, setLastVerification] = useState(verification);
  // A new server render has rechecked the identity and workspace permissions.
  if (lastVerification !== verification) {
    setLastVerification(verification); setHidden(false); setDiscarded(false); setUnavailable(false);
  }
  const resume = useCallback(async () => {
    // One return fires focus and visibilitychange together; one check covers both.
    if (checking.current) return;
    checking.current = true;
    // Check first and refresh second: refreshing without a connection would replace the app with the browser's error page.
    let result: Awaited<ReturnType<typeof recheckPrivateAccess>>;
    try { result = await recheckPrivateAccess(actor, pathname.split('/')[2] ?? ''); }
    catch { result = 'unavailable'; }
    checking.current = false;
    if (result === 'allowed') {
      setHidden(false); setUnavailable(false);
      // An open draft keeps its page; saves still check for conflicts.
      if (container?.querySelector('[role="dialog"]')) toast('Your draft is still here', { description: 'Saving still checks for changes made while you were away.' });
      else router.refresh();
    } else if (result === 'unavailable') { setOffline(!navigator.onLine); setUnavailable(true); }
    else { setDiscarded(true); toast.dismiss(); router.refresh(); }
  }, [actor, container, pathname, router]);
  const subscribe = useCallback((notify: () => void) => {
    const hide = () => {
      if (container?.contains(document.activeElement)) focused.current = document.activeElement;
      setHidden(true); notify();
    };
    const online = () => { if (document.visibilityState === 'visible') void resume(); };
    const recheck = () => { setDiscarded(true); toast.dismiss(); hide(); router.refresh(); };
    const cleanup = watchPrivateView(window, document, hide, () => { void resume(); });
    const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(sessionChannel) : null;
    // Another window signed out (`recheck`) or opened as someone else (their id): drop this identity's page.
    if (channel) { channel.onmessage = event => { if (event.data !== actor) recheck(); }; if (actor) channel.postMessage(actor); }
    window.addEventListener('online', online);
    return () => { cleanup(); window.removeEventListener('online', online); channel?.close(); };
  }, [actor, container, router, resume]);
  // SSR starts hidden; the browser must have focus before revealing a verified view.
  const active = useSyncExternalStore(subscribe,
    () => document.hasFocus() && document.visibilityState === 'visible', () => false);
  const concealed = hidden || !active;
  // Hiding the view drops focus; give it back so typing continues in the same field.
  useLayoutEffect(() => {
    if (concealed) return;
    if (focused.current instanceof HTMLElement && focused.current.isConnected) focused.current.focus();
    focused.current = null;
  }, [concealed]);
  return <>{concealed && <div className="privacy-curtain">
      <Image src="/illustrations/cat-at-rest.svg" alt="" width={200} height={150} unoptimized />
      <div role="status" className="grid gap-2">
        <p className="curtain-title">{!unavailable ? 'Your finances are hidden' : offline ? 'You’re offline' : 'We couldn’t confirm your access'}</p>
        <p>{unavailable ? `Your page and any draft are kept. ${offline ? 'They come back when you’re connected.' : 'Try again in a moment.'}` : 'Finance Planner hides your money while this window is in the background.'}</p>
      </div>
      <Button onClick={() => { void resume(); }}>{unavailable ? 'Try again' : 'Show my finances'}</Button>
      <span className="inline-flex items-center gap-2 small muted mt-4"><AppIcon />Finance Planner</span>
    </div>}
    <PortalConcealed.Provider value={concealed}><PortalContainer.Provider value={container ?? undefined}><div ref={setContainer} hidden={concealed} inert={concealed}>
      {discarded ? null : <>{children}<Toaster position="top-center" offset={16} mobileOffset={16} closeButton={false} /></>}
    </div></PortalContainer.Provider></PortalConcealed.Provider></>;
}

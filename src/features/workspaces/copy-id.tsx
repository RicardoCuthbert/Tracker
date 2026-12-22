'use client';

import { useState } from 'react';
import { Check, Copy, Share2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function CopyId({ id }: { id: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(id); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setCopied(false); }
  };
  return <div className="copy-id">
    <code title={id}><span aria-hidden="true">{id.slice(0, 8)}…{id.slice(-4)}</span><span className="sr-only">{id}</span></code>
    <Button type="button" variant="outline" onClick={copy}>{copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}{copied ? 'Copied' : 'Copy ID'}</Button>
    <Button type="button" variant="outline" onClick={() => {
      // Phones send it straight to the chat; the partner can paste the whole message.
      if (!('share' in navigator)) void copy();
      else navigator.share({ text: `My Finance Planner invite ID: ${id}` }).catch(() => { /* closed without sharing */ });
    }}><Share2 size={16} aria-hidden="true" />Share</Button>
    <span role="status" className="sr-only">{copied ? 'Invite ID copied' : ''}</span>
  </div>;
}

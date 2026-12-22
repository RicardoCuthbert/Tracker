'use client';

import { useId, useState } from 'react';
import { History } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { readTransactionHistory } from './actions';
import type { describeHistory } from './history';

type HistoryLine = ReturnType<typeof describeHistory>[number];

/** D11: who changed this transaction, when (Jakarta) and what; oldest first, 50 at a time. */
export function RecordHistory({ workspace, item }: { workspace: string; item: string }) {
  const [history, setHistory] = useState<{ lines: HistoryLine[]; next: string | null; status: 'idle' | 'loading' | 'ready' | 'failed' }>({ lines: [], next: '0', status: 'idle' });
  const load = async () => {
    setHistory(h => ({ ...h, status: 'loading' }));
    const r = await readTransactionHistory(workspace, item, history.next ?? '0').catch(() => null);
    setHistory(h => r?.ok ? { lines: [...h.lines, ...r.data.lines], next: r.data.next, status: 'ready' } : { ...h, status: 'failed' });
  };
  const heading = useId();
  return <section className="record-history" aria-labelledby={heading}>
    <h3 id={heading} className="field-label">History</h3>
    {history.lines.length > 0 && <ol>{history.lines.map(line => <li key={line.id}>
      <p className="entry-meta"><strong>{line.who}</strong> · {line.when}</p>
      <ul>{line.changes.map((change, i) => <li key={i}>{change}</li>)}</ul></li>)}</ol>}
    <p role="status" className="form-hint">{history.status === 'loading' ? 'Loading history…' : history.status === 'failed' ? 'History couldn’t be loaded.'
      : history.status === 'ready' && !history.lines.length ? 'No history recorded.' : ''}</p>
    {history.status !== 'loading' && (history.status !== 'ready' || history.next) && <Button type="button" variant="outline" className="justify-self-start" onClick={load}>
      <History size={16} aria-hidden="true" />{history.status === 'idle' ? 'Show history' : history.status === 'failed' ? 'Try again' : 'Show more'}</Button>}
  </section>;
}

'use client';

import { useActionState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import type { SaveState } from '@/features/transactions/write';

/** One button for several audited saves (starter categories, last month's plans); success is shown only after the server confirmed every one. */
export function OneTapForm({ save, fields, label, busy, done }: {
  save: (previous: SaveState, form: FormData) => Promise<SaveState>; fields: Record<string, string>; label: string; busy: string; done?: string;
}) {
  const [state, action, pending] = useActionState(async (previous: SaveState, data: FormData): Promise<SaveState> => {
    let result: SaveState;
    try { result = await save(previous, data); }
    catch { result = { status: 'uncertain', message: 'We couldn’t confirm every save. Try again; nothing will be added twice.' }; }
    if (result.status === 'saved') toast.success(result.message, { description: done });
    return result;
  }, { status: 'idle', message: '' });
  return <form action={action} className="grid gap-2">
    {Object.entries(fields).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
    <Button type="submit" variant="outline" className="justify-self-start" disabled={pending}>{pending ? busy : state.status === 'uncertain' ? 'Try again' : label}</Button>
    <p role={state.status === 'idle' || state.status === 'saved' ? 'status' : 'alert'} aria-live="polite" className="form-hint">{state.status === 'saved' ? '' : state.message}</p>
  </form>;
}

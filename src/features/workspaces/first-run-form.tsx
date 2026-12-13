'use client';

import { useActionState, useEffect } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { addStarterCategories } from '@/features/transactions/actions';
import type { SaveState } from '@/features/transactions/write';

/** D10: one button for the suggested categories; success is shown only after the server confirmed every save. */
export function StarterCategories({ workspace, actor }: { workspace: string; actor: string }) {
  const [state, action, pending] = useActionState(async (previous: SaveState, data: FormData) => {
    try { return await addStarterCategories(previous, data); }
    catch { return { status: 'uncertain', message: 'We couldn’t confirm the categories. Try again; none will be added twice.' } satisfies SaveState; }
  }, { status: 'idle', message: '' });
  useEffect(() => { if (state.status === 'saved') toast.success('Categories added', { description: 'Rename or archive any of them on the Accounts page.' }); }, [state]);
  return <form action={action} className="grid gap-2">
    <input type="hidden" name="workspace" value={workspace} /><input type="hidden" name="actor" value={actor} />
    <Button type="submit" variant="outline" className="justify-self-start" disabled={pending}>{pending ? 'Adding…' : state.status === 'uncertain' ? 'Try again' : 'Add starter categories'}</Button>
    <p role={state.status === 'idle' || state.status === 'saved' ? 'status' : 'alert'} aria-live="polite" className="form-hint">{state.status === 'saved' ? '' : state.message}</p>
  </form>;
}

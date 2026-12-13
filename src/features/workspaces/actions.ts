'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { verifiedSession } from '@/lib/supabase/session';
import { validWorkspaceId } from '@/lib/supabase/finance';

export async function manageWorkspace(_state: { message: string }, form: FormData) {
  const session = await verifiedSession();
  if (!session.ok) {
    if (session.reason === 'signed_out' || session.reason === 'configuration') redirect('/sign-in');
    return { message: 'We couldn’t confirm you’re signed in. Try again.' };
  }
  if (!(form instanceof FormData)) return { message: 'That action isn’t available.' };
  const operation = form.get('operation');
  const w = form.get('workspace');
  const recipient = form.get('recipient');
  const invitation = form.get('invitation');
  let message: string;
  try {
    if (operation === 'create') {
      const { error } = await session.client.rpc('create_shared_workspace');
      if (error) return { message: 'We couldn’t confirm the shared workspace was created. Reload and check before trying again.' };
      message = 'Shared workspace created.';
    } else if (operation === 'invite') {
      if (typeof w !== 'string' || !validWorkspaceId(w) || typeof recipient !== 'string' || !validWorkspaceId(recipient))
        return { message: 'Enter their full invite ID.' };
      // User-scoped RPC checks shared ownership and capacity again under a row lock.
      const { error } = await session.client.rpc('invite_member', { w, recipient });
      if (error) return { message: 'That invitation couldn’t be created. Check the invite ID, and that they aren’t already a member and a seat is free.' };
      message = 'Invitation created. They can accept it from their workspaces page.';
    } else if (operation === 'accept') {
      if (typeof invitation !== 'string' || !validWorkspaceId(invitation)) return { message: 'That invitation isn’t valid.' };
      const { error } = await session.client.rpc('accept_invite', { invitation });
      if (error) return { message: 'That invitation is no longer available. It may have expired or the workspace is full. Reload to check.' };
      message = 'Invitation accepted. You can open the shared workspace now.';
    } else return { message: 'That action isn’t available.' };
  } catch { return { message: 'We couldn’t reach the server. Reload to check whether it went through.' }; }
  revalidatePath('/workspaces');
  return { message };
}

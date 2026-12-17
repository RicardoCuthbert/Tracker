import { redirect } from 'next/navigation';
import { financeReader } from '@/lib/supabase/finance';
import { verifiedSession } from '@/lib/supabase/session';

export const dynamic = 'force-dynamic';

/** Home opens the personal workspace; the workspace list handles everything else: sign-in, errors and a waiting invitation. */
export default async function Page() {
  const session = await verifiedSession();
  if (session.ok) {
    const reader = financeReader(session.client);
    const [personal, invitations] = await Promise.all([reader.provisionPersonal(), reader.invitations()]);
    const invited = invitations.ok && invitations.data.some(i => i.recipient_id === session.user.id);
    if (personal.ok && !invited) redirect(`/w/${personal.data}`);
  }
  redirect('/workspaces');
}

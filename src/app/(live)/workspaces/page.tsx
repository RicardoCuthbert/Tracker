import Image from 'next/image';
import { redirect } from 'next/navigation';
import { ArrowRight, ChevronDown, LockKeyhole, Users } from 'lucide-react';
import { verifiedSession } from '@/lib/supabase/session';
import { financeReader } from '@/lib/supabase/finance';
import { financialError } from '@/lib/supabase/errors';
import { FinancialNotice, LiveHeading } from '@/features/workspaces/views';
import { NavLink } from '@/features/workspaces/nav-link';
import { ManagementForm } from '@/features/workspaces/management-form';
import { CopyId } from '@/features/workspaces/copy-id';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const expires = (value: string) => `${new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }).format(new Date(value))} WIB`;

export default async function WorkspacesPage() {
  const session = await verifiedSession();
  if (!session.ok) {
    if (session.reason !== 'unavailable') redirect('/sign-in');
    return <main className="live-discovery"><FinancialNotice error={financialError(null)} retry="/workspaces" /></main>;
  }
  const reader = financeReader(session.client);
  const provision = await reader.provisionPersonal();
  if (!provision.ok) return <main className="live-discovery"><LiveHeading email={session.user.email} /><FinancialNotice error={provision.error} retry="/workspaces" /></main>;
  const [result, invitations] = await Promise.all([reader.listWorkspaces(), reader.invitations()]);
  const pending = invitations.ok ? invitations.data : [];
  return <main className="live-discovery"><LiveHeading email={session.user.email} />
    {!result.ok ? <FinancialNotice error={result.error} retry="/workspaces" /> :
      result.data.length === 0 ? <section className="panel grid gap-4"><h2>No workspaces yet</h2><p>Your personal workspace hasn’t been set up.</p><a className="text-link" href="/workspaces">Try again</a></section> :
      <section className="live-workspace-cards enter" aria-label="Your workspaces">{result.data.map(w => <NavLink key={w.id} className="panel live-workspace-card" href={`/w/${w.id}`}>
        <span className="card-art"><Image src={`/illustrations/${w.kind === 'personal' ? 'care-for-the-cat.svg' : 'walking-together.svg'}`} alt="" width={180} height={120} unoptimized /></span>
        <span className="card-body"><h2>{w.name}</h2><span className="small muted inline-flex items-center gap-2">{w.kind === 'personal' ? <LockKeyhole size={14} aria-hidden="true" /> : <Users size={14} aria-hidden="true" />}{w.kind === 'personal' ? 'Personal · Private to you' : `Shared · View only · ${w.role === 'owner' ? 'You own it' : 'You’re a member'}`}</span></span>
        <span className="text-link">Open<ArrowRight size={16} aria-hidden="true" /></span></NavLink>)}</section>}
    {!invitations.ok ? <FinancialNotice error={invitations.error} retry="/workspaces" /> : pending.length > 0 && <section className="panel grid gap-4 mt-6" aria-label="Workspace invitations">
      <h2>Invitations <span className="badge">{pending.length}</span></h2>
      {pending.map(i => <div key={i.id} className="grid gap-2 border-t pt-4"><h3>{i.name}</h3>
        <p className="small muted">Expires {expires(i.expires_at)}</p>
        {i.recipient_id === session.user.id ? <><p>Your partner sees only the accounts each of you marks as visible.</p>
          <ManagementForm operation="accept" label="Accept invitation"><input type="hidden" name="invitation" value={i.id} /></ManagementForm></>
          : <p className="small muted">Waiting for <code title={i.recipient_id}>{i.recipient_id.slice(0, 8)}…</code> to accept.</p>}
        <ManagementForm operation="cancel" label={i.recipient_id === session.user.id ? 'Decline' : 'Cancel invitation'}><input type="hidden" name="invitation" value={i.id} /></ManagementForm>
      </div>)}
    </section>}
    {result.ok && <details className="panel live-sharing mt-6"><summary>Manage sharing<ChevronDown size={16} aria-hidden="true" /></summary><section className="grid gap-6 mt-4" aria-label="Workspace management">
      <p className="muted">Your partner sees only the accounts each of you marks as visible. A shared workspace has room for two people, including you, and is view only.</p>
      <div className="grid gap-2"><h2>Your invite ID</h2><p className="small muted">Give it to the person who will invite you. It only identifies you; it doesn’t give access.</p><CopyId id={session.user.id} /></div>
      {!result.data.some(w => w.kind === 'shared') && <ManagementForm operation="create" label="Create shared workspace" />}
      {result.data.filter(w => w.kind === 'shared' && w.role === 'owner').map(w => <div className="grid gap-3" key={w.id}>
        <h3>Invite someone to {w.name}</h3><p className="small muted">They need a verified account. The invitation holds a seat for seven days.</p>
        <ManagementForm operation="invite" label="Create invitation"><input type="hidden" name="workspace" value={w.id} />
          <Label htmlFor={`recipient-${w.id}`}>Their invite ID</Label><Input id={`recipient-${w.id}`} name="recipient" required maxLength={1000} autoComplete="off" spellCheck={false} placeholder="Paste the ID or their message" />
        </ManagementForm></div>)}
    </section></details>}
  </main>;
}

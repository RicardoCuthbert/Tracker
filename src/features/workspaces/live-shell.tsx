import { BrandLogo } from '@/components/brand/brand-logo';
import { ArrowDownUp, ChevronDown, LayoutDashboard, LockKeyhole, PiggyBank, Target, Users, Wallet } from 'lucide-react';
import type { Workspace } from '@/lib/supabase/finance';
import { AccountMenu } from './account-menu';
import { NavLink } from './nav-link';
import { WorkspaceSwitcher } from './workspace-switcher';

export type LiveSection = 'overview' | 'transactions' | 'budgets' | 'goals' | 'accounts';

export type ShellProps = { workspace: Workspace; workspaces: Workspace[]; email?: string; month: string };

export function LiveShell({ workspace, workspaces, email, current, month, children }: ShellProps & { current: LiveSection; children: React.ReactNode }) {
  const Icon = workspace.kind === 'personal' ? LockKeyhole : Users;
  // Every tab keeps the chosen month, also the two that show today's balances.
  const query = `?month=${month}`;
  const all = [
    { id: 'overview', href: `/w/${workspace.id}${query}`, label: 'Overview', icon: LayoutDashboard },
    { id: 'transactions', href: `/w/${workspace.id}/transactions${query}`, label: 'Transactions', icon: ArrowDownUp },
    { id: 'budgets', href: `/w/${workspace.id}/budgets${query}`, label: 'Budgets', icon: PiggyBank },
    { id: 'goals', href: `/w/${workspace.id}/goals${query}`, label: 'Goals', icon: Target },
    { id: 'accounts', href: `/w/${workspace.id}/accounts${query}`, label: 'Accounts', icon: Wallet },
  ] as const;
  // The shared workspace is a read-only monitor: its overview is the only page.
  const sections = workspace.kind === 'shared' ? all.slice(0, 1) : all;
  const privacy = workspace.kind === 'personal' ? 'Private to you' : 'Shared · view only';
  return <div className="live-app">
    <a href="#main-content" className="skip-link">Skip to content</a>
    <aside className="sidebar" aria-label="Application sidebar">
      <BrandLogo />
      <WorkspaceSwitcher current={workspace} workspaces={workspaces} className="workspace-control">
        <Icon size={18} aria-hidden="true" /><span className="workspace-copy"><span>{workspace.kind === 'personal' ? 'Personal' : 'Shared'}</span><strong>{workspace.name}</strong></span><ChevronDown size={16} aria-hidden="true" />
      </WorkspaceSwitcher>
      <nav aria-label="Main navigation">{sections.map(({ id, href, label, icon: SectionIcon }) => <NavLink key={id} href={href} className="nav-link" aria-current={current === id ? 'page' : undefined}><SectionIcon size={18} aria-hidden="true" />{label}</NavLink>)}</nav>
      <div className="sidebar-bottom"><NavLink href="/workspaces" className="nav-link"><Users size={18} aria-hidden="true" />Workspaces and sharing</NavLink></div>
    </aside>
    <div className="app-main">
      <header className="topbar">
        <BrandLogo />
        <div className="topbar-left">
          <span className="privacy-badge"><Icon size={14} aria-hidden="true" />{privacy}</span>
          <WorkspaceSwitcher current={workspace} workspaces={workspaces} className="workspace-chip mobile-only"><Icon size={14} aria-hidden="true" /><span>{workspace.name}</span><ChevronDown size={14} aria-hidden="true" /></WorkspaceSwitcher>
        </div>
        <AccountMenu email={email} exportHref={workspace.kind === 'personal' ? `/w/${workspace.id}/transactions/export` : undefined} />
      </header>
      <main id="main-content" className="content" tabIndex={-1}>
        {/* Phones keep four tabs; Goals sits under the Budgets tab with this switch. */}
        {(current === 'budgets' || current === 'goals') && <nav className="plan-tabs" aria-label="Budgets and goals">
          {all.filter(s => s.id === 'budgets' || s.id === 'goals').map(({ id, href, label }) => <NavLink key={id} href={href} aria-current={current === id ? 'page' : undefined}>{label}</NavLink>)}</nav>}
        {children}</main>
    </div>
    {/* Four tabs fit 320px; the topbar chip and account menu switch workspaces, so only the one-page shared monitor keeps a Workspaces tab. */}
    <nav className="mobile-nav" aria-label="Mobile navigation">{sections.filter(s => s.id !== 'goals').map(({ id, href, label, icon: SectionIcon }) => <NavLink key={id} href={href}
      aria-current={current === id ? 'page' : id === 'budgets' && current === 'goals' ? 'true' : undefined}><SectionIcon size={20} aria-hidden="true" />{label}</NavLink>)}
      {workspace.kind === 'shared' && <NavLink href="/workspaces"><Users size={20} aria-hidden="true" />Workspaces</NavLink>}</nav>
  </div>;
}

import { BrandLogo } from '@/components/brand/brand-logo';
import { ArrowDownUp, ChevronDown, LayoutDashboard, LockKeyhole, Users, Wallet } from 'lucide-react';
import type { Workspace } from '@/lib/supabase/finance';
import { AccountMenu } from './account-menu';

export type LiveSection = 'overview' | 'transactions' | 'accounts';

export function LiveShell({ workspace, email, current, month, children }: {
  workspace: Workspace; email?: string; current: LiveSection; month?: string; children: React.ReactNode;
}) {
  const Icon = workspace.kind === 'personal' ? LockKeyhole : Users;
  const query = month ? `?month=${month}` : '';
  const all = [
    { id: 'overview', href: `/w/${workspace.id}${query}`, label: 'Overview', icon: LayoutDashboard },
    { id: 'transactions', href: `/w/${workspace.id}/transactions${query}`, label: 'Transactions', icon: ArrowDownUp },
    { id: 'accounts', href: `/w/${workspace.id}/accounts`, label: 'Accounts', icon: Wallet },
  ] as const;
  // The shared workspace is a read-only monitor: its overview is the only page.
  const sections = workspace.kind === 'shared' ? all.slice(0, 1) : all;
  const privacy = workspace.kind === 'personal' ? 'Private to you' : 'Shared · view only';
  return <div className="live-app">
    <a href="#main-content" className="skip-link">Skip to content</a>
    <aside className="sidebar" aria-label="Application sidebar">
      <BrandLogo />
      <a href="/workspaces" className="workspace-control" aria-label={`Switch workspace: ${workspace.name}, ${workspace.kind}`}>
        <Icon size={18} aria-hidden="true" /><span className="workspace-copy"><span>{workspace.kind === 'personal' ? 'Personal' : 'Shared'}</span><strong>{workspace.name}</strong></span><ChevronDown size={16} aria-hidden="true" />
      </a>
      <nav aria-label="Main navigation">{sections.map(({ id, href, label, icon: SectionIcon }) => <a key={id} href={href} className="nav-link" aria-current={current === id ? 'page' : undefined}><SectionIcon size={18} aria-hidden="true" />{label}</a>)}</nav>
      <div className="sidebar-bottom"><a href="/workspaces" className="nav-link"><Users size={18} aria-hidden="true" />All workspaces</a></div>
    </aside>
    <div className="app-main">
      <header className="topbar">
        <BrandLogo />
        <div className="topbar-left">
          <span className="privacy-badge"><Icon size={14} aria-hidden="true" />{privacy}</span>
          <a href="/workspaces" className="workspace-chip mobile-only" aria-label={`Switch workspace: ${workspace.name}, ${workspace.kind}`}><Icon size={14} aria-hidden="true" /><span>{workspace.name}</span><ChevronDown size={14} aria-hidden="true" /></a>
        </div>
        <AccountMenu email={email} />
      </header>
      <main id="main-content" className="content" tabIndex={-1}>{children}</main>
    </div>
    <nav className="mobile-nav" aria-label="Mobile navigation">{sections.map(({ id, href, label, icon: SectionIcon }) => <a key={id} href={href} aria-current={current === id ? 'page' : undefined}><SectionIcon size={20} aria-hidden="true" />{label}</a>)}<a href="/workspaces"><Users size={20} aria-hidden="true" />Workspaces</a></nav>
  </div>;
}

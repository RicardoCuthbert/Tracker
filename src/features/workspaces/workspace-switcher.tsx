'use client';

import type { ReactNode } from 'react';
import { Check, LockKeyhole, Users } from 'lucide-react';
import type { Workspace } from '@/lib/supabase/finance';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { NavLink } from './nav-link';

/** Switches workspace in place; managing and sharing keep their own page. */
export function WorkspaceSwitcher({ current, workspaces, className, children }: { current: Workspace; workspaces: Workspace[]; className: string; children: ReactNode }) {
  return <DropdownMenu>
    <DropdownMenuTrigger asChild><button type="button" className={className} aria-label={`Switch workspace: ${current.name}, ${current.kind}`}>{children}</button></DropdownMenuTrigger>
    <DropdownMenuContent align="start" className="min-w-64">
      {workspaces.map(w => { const Icon = w.kind === 'personal' ? LockKeyhole : Users;
        return <DropdownMenuItem asChild key={w.id}><NavLink href={`/w/${w.id}`} aria-current={w.id === current.id ? 'true' : undefined}><Icon size={16} aria-hidden="true" />
          <span className="flex-1">{w.name}<span className="block small muted">{w.kind === 'personal' ? 'Private to you' : 'Shared · view only'}</span></span>
          {w.id === current.id && <Check size={16} aria-hidden="true" />}</NavLink></DropdownMenuItem>; })}
      <DropdownMenuSeparator />
      <DropdownMenuItem asChild><NavLink href="/workspaces"><Users size={16} aria-hidden="true" />Manage workspaces and sharing</NavLink></DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>;
}

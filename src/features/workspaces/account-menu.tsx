'use client';

import { ChevronDown, Download, KeyRound, LogOut, Users } from 'lucide-react';
import { signOut } from '@/app/auth/actions';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { invalidateOtherWindows } from './session-controls';
import { NavLink } from './nav-link';

/** `exportHref` is set inside a personal workspace: the whole ledger as CSV. */
export function AccountMenu({ email, exportHref }: { email?: string; exportHref?: string }) {
  return <>
    {/* The menu portals away from this form; the item submits it by id so sign-out stays a session action. */}
    <form id="account-sign-out" action={signOut} onSubmit={invalidateOtherWindows} data-session-action hidden />
    <DropdownMenu>
      <DropdownMenuTrigger asChild><Button variant="ghost" className="account-trigger" aria-label={`Account: ${email ?? 'signed in'}`}>
        <span className="avatar" aria-hidden="true">{(email?.[0] ?? '?').toUpperCase()}</span><span className="account-email">{email}</span><ChevronDown size={16} aria-hidden="true" />
      </Button></DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-64">
        <DropdownMenuLabel className="font-normal"><span className="block small muted">Signed in as</span><span className="block break-all">{email}</span></DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild><NavLink href="/workspaces"><Users size={16} aria-hidden="true" />Manage workspaces</NavLink></DropdownMenuItem>
        {/* D9: every month and every removed entry, oldest first; the file name holds only today's date. */}
        {exportHref && <DropdownMenuItem asChild><a href={exportHref} download><Download size={16} aria-hidden="true" />Export all transactions (CSV)</a></DropdownMenuItem>}
        <DropdownMenuItem asChild><a href="/auth/reset"><KeyRound size={16} aria-hidden="true" />Change password</a></DropdownMenuItem>
        <DropdownMenuItem asChild><button type="submit" form="account-sign-out" className="w-full"><LogOut size={16} aria-hidden="true" />Sign out</button></DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  </>;
}

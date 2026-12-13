'use client';

import { ChevronDown, LogOut, Users } from 'lucide-react';
import { signOut } from '@/app/auth/actions';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { invalidateOtherWindows } from './session-controls';

export function AccountMenu({ email }: { email?: string }) {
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
        <DropdownMenuItem asChild><a href="/workspaces"><Users size={16} aria-hidden="true" />Manage workspaces</a></DropdownMenuItem>
        <DropdownMenuItem asChild><button type="submit" form="account-sign-out" className="w-full"><LogOut size={16} aria-hidden="true" />Sign out</button></DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  </>;
}

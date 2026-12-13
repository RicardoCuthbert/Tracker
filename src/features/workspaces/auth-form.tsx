'use client';

import { useActionState, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { signInPassword, signUp } from '@/app/auth/actions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export function AuthForm({ signup = false, configured }: { signup?: boolean; configured: boolean }) {
  const [state, action, pending] = useActionState(signup ? signUp : signInPassword, { message: '' });
  const [visible, setVisible] = useState(false);
  return <form action={action} className="grid gap-4 my-6">
    <div className="grid gap-2"><Label htmlFor="email">Email</Label><Input id="email" name="email" type="email" autoComplete="email" required maxLength={320} /></div>
    <div className="grid gap-2"><Label htmlFor="password">Password</Label>
      <div className="password-field"><Input id="password" name="password" type={visible ? 'text' : 'password'} autoComplete={signup ? 'new-password' : 'current-password'} required minLength={signup ? 8 : 1} maxLength={1024}
        aria-describedby={signup ? 'password-hint' : undefined} />
        <Button type="button" variant="ghost" size="icon" aria-label={visible ? 'Hide password' : 'Show password'} aria-pressed={visible} onClick={() => setVisible(v => !v)}>
          {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}</Button></div>
      {signup && <p id="password-hint" className="form-hint">At least 8 characters</p>}</div>
    <Button disabled={!configured || pending}>{pending ? 'Please wait…' : signup ? 'Create account' : 'Sign in'}</Button>
    <p role="status" aria-live="polite" className="form-status">{state.message}</p>
  </form>;
}

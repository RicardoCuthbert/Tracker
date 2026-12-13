'use client';

import { useActionState, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { requestPasswordReset, signInPassword, signUp, updatePassword } from '@/app/auth/actions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const modes = {
  'sign-in': { action: signInPassword, submit: 'Sign in' },
  'sign-up': { action: signUp, submit: 'Create account' },
  forgot: { action: requestPasswordReset, submit: 'Send reset link' },
  reset: { action: updatePassword, submit: 'Save new password' },
};

export function AuthForm({ mode = 'sign-in', configured }: { mode?: keyof typeof modes; configured: boolean }) {
  const [state, action, pending] = useActionState(modes[mode].action, { message: '' });
  const [visible, setVisible] = useState(false);
  const fresh = mode === 'sign-up' || mode === 'reset';
  return <form action={action} className="grid gap-4 my-6">
    {mode !== 'reset' && <div className="grid gap-2"><Label htmlFor="email">Email</Label><Input id="email" name="email" type="email" autoComplete="email" required maxLength={320} /></div>}
    {mode !== 'forgot' && <div className="grid gap-2"><Label htmlFor="password">{mode === 'reset' ? 'New password' : 'Password'}</Label>
      <div className="password-field"><Input id="password" name="password" type={visible ? 'text' : 'password'} autoComplete={fresh ? 'new-password' : 'current-password'} required minLength={fresh ? 8 : 1} maxLength={1024}
        aria-describedby={fresh ? 'password-hint' : undefined} />
        <Button type="button" variant="ghost" size="icon" aria-label={visible ? 'Hide password' : 'Show password'} aria-pressed={visible} onClick={() => setVisible(v => !v)}>
          {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}</Button></div>
      {fresh && <p id="password-hint" className="form-hint">At least 8 characters</p>}</div>}
    <Button disabled={!configured || pending}>{pending ? 'Please wait…' : modes[mode].submit}</Button>
    <p role="status" aria-live="polite" className="form-status">{state.message}</p>
  </form>;
}

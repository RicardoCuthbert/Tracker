import { cache } from 'react';
import { authConfig } from './config';
import { createClient } from './server';

/** Verified with Auth once per page render; layout and page share the answer. Server actions and routes always ask again. */
export const verifiedSession = cache(async () => {
  if (!authConfig()) return { ok: false, reason: 'configuration' } as const;
  try {
    const client = await createClient();
    const { data: { user }, error } = await client.auth.getUser();
    if (error) return { ok: false, reason: error.name === 'AuthSessionMissingError' || error.status === 401 || error.status === 403 ? 'signed_out' : 'unavailable' } as const;
    if (!user?.email_confirmed_at) return { ok: false, reason: 'signed_out' } as const;
    return { ok: true, client, user } as const;
  } catch { return { ok: false, reason: 'unavailable' } as const; }
});

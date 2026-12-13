export function emailAddress(form: unknown) {
  if (!(form instanceof FormData)) return null;
  const email = form.get('email');
  if (typeof email !== 'string') return null;
  const address = email.trim();
  return address.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) ? null : address;
}

export function credentials(form: unknown) {
  const email = emailAddress(form);
  const password = form instanceof FormData ? form.get('password') : null;
  if (!email || typeof password !== 'string' || !password || password.length > 1024) return null;
  return { email, password };
}

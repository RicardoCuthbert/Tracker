import assert from 'node:assert/strict';
import { test } from 'node:test';
import { credentials, emailAddress } from '../../src/lib/supabase/credentials.ts';

test('credentials validate untrusted forms without trimming passwords or accepting files', () => {
  for (const value of [null, undefined, {}, 'invalid']) assert.equal(credentials(value),null);
  const form = new FormData();
  form.set('email',' member@example.test '); form.set('password',' secret password ');
  assert.deepEqual(credentials(form),{email:'member@example.test',password:' secret password '});
  for (const email of ['', 'invalid', 'a@b\n.test', 'a'.repeat(321)+'@example.test']) {
    form.set('email',email); assert.equal(credentials(form),null);
  }
  form.set('email','member@example.test'); form.set('password','');
  assert.equal(credentials(form),null);
  form.set('password',new Blob(['secret']),'secret.txt'); assert.equal(credentials(form),null);
});

test('reset requests accept only one well-formed email and ignore any password', () => {
  for (const value of [null, {}, 'member@example.test']) assert.equal(emailAddress(value), null);
  const form = new FormData();
  form.set('email', ' member@example.test '); assert.equal(emailAddress(form), 'member@example.test');
  for (const email of ['', 'invalid', 'a@b\n.test', 'a'.repeat(321) + '@example.test']) { form.set('email', email); assert.equal(emailAddress(form), null); }
  form.set('email', new Blob(['member@example.test']), 'email.txt'); assert.equal(emailAddress(form), null);
});

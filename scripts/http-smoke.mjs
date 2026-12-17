import assert from 'node:assert/strict';
import nextEnv from '@next/env';
import { readFile } from 'node:fs/promises';
import { authConfig } from '../src/lib/supabase/config.ts';

nextEnv.loadEnvConfig(process.cwd(), false, { info() {}, error() {} });
const base = new URL(process.argv[2] ?? 'http://127.0.0.1:3131');
assert.ok(['127.0.0.1','localhost','[::1]'].includes(base.hostname), 'Smoke target must be loopback');
const config = authConfig();
const request = path => fetch(new URL(path,base), { redirect:'manual', signal:AbortSignal.timeout(15000) });
// B1: every route, including redirects, carries the security headers from next.config.ts.
const secured = (response, path) => {
  const h = name => response.headers.get(name) ?? '';
  assert.match(h('content-security-policy-report-only'),/frame-ancestors 'none'/,`${path} CSP`);
  assert.match(h('content-security-policy-report-only'),/object-src 'none'/,`${path} CSP`);
  assert.equal(h('x-frame-options'),'DENY',`${path} X-Frame-Options`);
  assert.equal(h('referrer-policy'),'strict-origin-when-cross-origin',`${path} Referrer-Policy`);
  assert.equal(h('x-content-type-options'),'nosniff',`${path} nosniff`);
  assert.match(h('permissions-policy'),/camera=\(\), microphone=\(\), geolocation=\(\)/,`${path} Permissions-Policy`);
  assert.match(h('strict-transport-security'),/^max-age=\d+; includeSubDomains$/,`${path} HSTS`);
};
for (const path of ['/', '/accounts', '/transactions']) {
  const response = await request(path);
  assert.equal(response.status,307); assert.equal(response.headers.get('location'),'/workspaces'); secured(response,path);
}
const login = await request('/sign-in');
assert.equal(login.status,200); assert.match(login.headers.get('cache-control'),/no-store/); secured(login,'/sign-in');
const body = await login.text(); assert.match(body,/Continue with Google/);
assert.match(body,/href="\/forgot-password"/); assert.doesNotMatch(body,/href="\/budgets"/);
assert.match(body,/<link rel="manifest" href="\/manifest.webmanifest"/); assert.match(body,/<meta name="theme-color" content="#e0f2fe"/);
assert.match(body,/<meta name="(apple-)?mobile-web-app-capable" content="yes"/);
const manifestResponse = await request('/manifest.webmanifest');
assert.equal(manifestResponse.status,200); secured(manifestResponse,'/manifest.webmanifest');
const webManifest = await manifestResponse.json();
assert.equal(webManifest.display,'standalone'); assert.equal(webManifest.start_url,'/'); assert.equal(webManifest.id,'/workspaces','Existing installs keep their identity');
for (const icon of webManifest.icons) assert.equal((await request(icon.src)).status,200,`${icon.src} must be served`);
const forgot = await request('/forgot-password');
assert.equal(forgot.status,200); assert.match(forgot.headers.get('cache-control'),/no-store/);
const forgotBody = await forgot.text();
assert.match(forgotBody,/Reset your password/); assert.match(forgotBody,/name="email"/); assert.doesNotMatch(forgotBody,/name="password"/);
assert.match(body,/name="email"/); assert.match(body,/name="password"/);
const signup = await request('/sign-up');
assert.equal(signup.status,200); assert.match(signup.headers.get('cache-control'),/no-store/);
const signupBody = await signup.text();
assert.match(signupBody,/Create your account/); assert.match(signupBody,/autocomplete="new-password"/i);
assert.equal(/<button\b[^>]*\sdisabled(?:[=\s>])[^>]*>Continue with Google/.test(body),!config);
// Production closes the prototype screens: they redirect into the guarded live app.
for (const path of ['/budgets','/settings']) {
  const response = await request(path);
  if (response.status === 307) assert.equal(response.headers.get('location'),'/workspaces');
  else {
    const html = await response.text();
    assert.ok(/NEXT_REDIRECT;replace;\/workspaces;307;|http-equiv="refresh"[^>]*\/workspaces/i.test(html), `${path} must redirect to /workspaces`);
    assert.doesNotMatch(html,/mock-note|Preview with sample data/);
  }
}
// G5: the goals sample is deleted now that /w/<id>/goals is live.
assert.equal((await request('/goals')).status,404);
for (const path of ['/auth/ready','/auth/reset','/workspaces','/w/00000000-0000-4000-8000-000000000000']) {
  const response = await request(path);
  if (response.status === 307) assert.match(response.headers.get('location'),/^\/sign-in/);
  else {
    // App Router loading boundaries stream a meta redirect after sending 200.
    assert.equal(response.status,200);
    const html = await response.text();
    const streamed = /<meta\b[^>]*http-equiv="refresh"[^>]*content="[^\"]*\/sign-in[^\"]*"[^>]*>/i.test(html)
      || /NEXT_REDIRECT;replace;\/sign-in(?:\?[^;]*)?;307;/.test(html);
    assert.ok(streamed, 'Protected streamed response must contain a sign-in redirect');
    assert.ok(!/<h1[^>]*>Your workspaces|<h1[^>]*>Authentication confirmed/.test(html), 'Signed-out response must contain no authenticated view');
  }
  assert.match(response.headers.get('cache-control'),/no-store/); secured(response,path);
}
// Invoke the built action endpoint directly, bypassing all rendered UI guards.
const manifest = JSON.parse(await readFile('.next/server/server-reference-manifest.json','utf8'));
const actionId = Object.entries(manifest.node).find(([,entry]) => entry.exportedName === 'manageWorkspace')?.[0];
assert.ok(actionId, 'Workspace server action must exist in the production build');
for (const operation of ['create','invite','accept']) {
  const form = new FormData();
  form.set(`$ACTION_ID_${actionId}`,''); form.set('operation',operation);
  form.set('workspace','00000000-0000-4000-8000-000000000000');
  form.set('recipient','00000000-0000-4000-8000-000000000000');
  form.set('invitation','00000000-0000-4000-8000-000000000000');
  const response = await fetch(new URL('/workspaces',base), {
    method:'POST',body:form,headers:{Origin:base.origin},redirect:'manual',signal:AbortSignal.timeout(15000),
  });
  assert.equal(response.status,303); assert.match(response.headers.get('location'),/^\/sign-in/);
}
const passwordActionId = Object.entries(manifest.node).find(([,entry]) => entry.exportedName === 'updatePassword')?.[0];
assert.ok(passwordActionId, 'Password update action must exist in the production build');
{
  const form = new FormData(); form.set(`$ACTION_ID_${passwordActionId}`,''); form.set('password','fixture-password-123');
  const response = await fetch(new URL('/auth/reset',base), {
    method:'POST',body:form,headers:{Origin:base.origin},redirect:'manual',signal:AbortSignal.timeout(15000),
  });
  assert.equal(response.status,303); assert.match(response.headers.get('location'),/^\/sign-in/);
}
const financialActionId = Object.entries(manifest.node).find(([,entry]) => entry.exportedName === 'saveFinancial')?.[0];
assert.ok(financialActionId, 'Financial server action must exist in the production build');
for (const operation of ['account','category','transaction','void']) {
  const form = new FormData(); form.set(`$ACTION_ID_${financialActionId}`,''); form.set('operation',operation);
  form.set('workspace','00000000-0000-4000-8000-000000000000');
  const response = await fetch(new URL('/w/00000000-0000-4000-8000-000000000000',base), {
    method:'POST',body:form,headers:{Origin:base.origin},redirect:'manual',signal:AbortSignal.timeout(15000),
  });
  assert.equal(response.status,303); assert.match(response.headers.get('location'),/^\/sign-in/);
}
// D4: the search POST never echoes its text into a redirect, is never cached, and sets nothing without a verified session.
for (const [workspace, destination] of [['00000000-0000-4000-8000-000000000000','/sign-in'],['not-a-workspace','/workspaces']]) {
  const form = new URLSearchParams({ month:'2026-12', q:'private grab note', account:'00000000-0000-4000-8000-000000000000' });
  const response = await fetch(new URL(`/w/${workspace}/transactions/search`,base), { method:'POST', body:form, redirect:'manual', signal:AbortSignal.timeout(15000) });
  assert.equal(response.status,303); assert.equal(response.headers.get('location'),destination);
  assert.equal(response.headers.get('cache-control'),'private, no-store'); assert.equal(response.headers.get('set-cookie'),null);
  secured(response,'/w/<id>/transactions/search');
}
const callback = await request('/auth/callback?next=https://untrusted.example');
assert.match(callback.headers.get('cache-control'),/no-store/);
if (config) {
  assert.equal(callback.status,307);
  assert.equal(callback.headers.get('location'),`${config.site}/sign-in?status=failed`);
} else assert.equal(callback.status,503);
console.log('PASS local production HTTP: live entry redirects, sign-in/signup forms, signed-out routes and forgot-password form, PWA manifest/icons, closed sample routes, direct workspace/financial/password action POSTs, search POST without text in Location or cookie, no-store and security headers (/, /sign-in, /w/<id>, manifest) and fixed callback destination. No hosted authenticated or OAuth-consent claim.');

// Local HTTP/Auth adapter only. Real ledger SQL/RLS; no hosted Supabase claim.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { jakartaDate } from '../../src/lib/prototype.ts';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const db = new PGlite();
const users = [randomUUID(), randomUUID()];
const today = jakartaDate(new Date());
const month = today.slice(0, 7);
const appPort = 3142, providerPort = 3143;
const origin = `http://127.0.0.1:${appPort}`;
await db.exec(`create role anon nologin; create role authenticated nologin;
  create schema auth; create table auth.users(id uuid primary key,email_confirmed_at timestamptz);
  create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
  grant usage on schema auth to authenticated,anon; grant execute on function auth.uid() to authenticated,anon;`);
for (const f of (await readdir('supabase/migrations')).filter(f => f.endsWith('.sql')).sort()) await db.exec(await readFile(`supabase/migrations/${f}`, 'utf8'));
for (const u of users) await db.query('insert into auth.users values($1,now())', [u]);
const signatures = new Map((await db.query(`select p.proname,p.proargnames from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prosecdef`)).rows.map(r => [r.proname, r.proargnames ?? []]));
let queue = Promise.resolve();
const rpcAs = (actor, name, args = []) => {
  const run = queue.then(async () => {
    await db.exec('reset role; set role authenticated');
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [actor]);
    return (await db.query(`select public.${name}(${args.map((_, i) => `$${i + 1}`).join(',')}) result`, args)).rows[0].result;
  });
  queue = run.catch(() => {}); return run;
};
let loseNextSave = false;
let failNextAccess = false;
const fixtureUser = id => ({ id, email: `${users.indexOf(id)}@fixture.invalid`, email_confirmed_at: '2026-01-01T00:00:00Z',
  aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' });
const provider = createServer(async (req, res) => {
  const send = (status, value) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(value)); };
  try {
    const token = (req.headers.authorization ?? '').replace('Bearer ', '');
    let actor;
    try { actor = JSON.parse(Buffer.from(token.split('.')[1], 'base64url')).sub; } catch { /* anonymous */ }
    if (!users.includes(actor)) return send(401, { code: '42501', message: 'Fixture authentication required' });
    if (req.url === '/auth/v1/user') return send(200, fixtureUser(actor));
    if (req.url.startsWith('/auth/v1/logout')) { res.writeHead(204); return res.end(); }
    const name = req.url.split('/rest/v1/rpc/')[1];
    if (!signatures.has(name)) return send(404, { code: 'PGRST202' });
    if (name === 'read_workspace' && failNextAccess) { failNextAccess = false; return send(500, { code: 'XX000' }); }
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    const args = JSON.parse(Buffer.concat(chunks).toString() || '{}');
    const keys = signatures.get(name).filter(key => Object.hasOwn(args, key));
    const run = queue.then(async () => {
      await db.exec('reset role; set role authenticated');
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [actor]);
      const result = (await db.query(`select public.${name}(${keys.map((key, i) => `${key} => $${i + 1}`).join(',')}) result`, keys.map(key => typeof args[key] === 'object' && args[key] !== null ? JSON.stringify(args[key]) : args[key]))).rows[0].result;
      return result;
    });
    queue = run.catch(() => {});
    const result = await run;
    if (loseNextSave && name === 'save_transaction') { loseNextSave = false; return send(500, { code: 'XX000', message: 'Fixture lost response after commit' }); }
    send(200, result);
  } catch (error) { send(400, { code: error.code ?? 'XX000', message: 'Fixture request rejected' }); }
});
await new Promise(resolve => provider.listen(providerPort, '127.0.0.1', resolve));
const app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', String(appPort)], {
  env: { ...process.env, NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${providerPort}`, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_local_fixture', SITE_URL: origin },
  stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
});
let appOutput = ''; app.stdout.on('data', d => { appOutput += d; }); app.stderr.on('data', d => { appOutput += d; });
let browser;
try {
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(`${origin}/sign-in`)).ok) break; } catch { /* starting */ }
    if (app.exitCode !== null) throw new Error(appOutput);
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  browser = await chromium.launch({ headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
  const errors = [];
  const contexts = [];
  for (const id of users) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } }); contexts.push(context);
    const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
    const access_token = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: id, aud: 'authenticated', role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })}.fixture`;
    const session = { access_token, refresh_token: 'local-fixture', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: fixtureUser(id) };
    await context.addCookies([{ name: 'sb-127-auth-token', value: `base64-${encode(session)}`, url: origin, sameSite: 'Lax' }]);
  }
  const page = await contexts[0].newPage(); page.on('pageerror', e => errors.push(e.message));
  await page.goto(`${origin}/workspaces`); await page.bringToFront();
  const sharing = page.locator('summary:visible').filter({ hasText: /^Manage sharing$/ });
  await sharing.focus(); await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Create shared workspace', exact: true }).waitFor();
  await sharing.focus(); await page.keyboard.press('Enter');
  assert.equal(await page.getByRole('button', { name: 'Create shared workspace', exact: true }).isVisible(), false);
  await mkdir('test-results', { recursive: true });
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 900 });
    const choice = await page.getByRole('link', { name: /Personal · Private to you/ }).boundingBox();
    assert.ok(choice && choice.y + choice.height < 900, 'Workspace choice precedes sharing administration');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.evaluate(() => Promise.all(document.getAnimations().map(animation => animation.finished)));
    await page.screenshot({ path: `test-results/ux-workspaces-${width}.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole('link', { name: /Personal · Private to you/ }).click();
  await page.getByRole('heading', { name: 'Accounts', exact: true }).waitFor();
  assert.equal(await page.getByRole('heading', { name: 'No spending to show', exact: true }).isVisible(), true);
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.locator('.empty-illustration').evaluateAll(images => Promise.all(images.map(image => image.decode())));
    assert.equal(await page.locator('.empty-illustration').count(), 3);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: `test-results/branding-empty-${width}.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  const workspaceURL = page.url();
  const w = new URL(workspaceURL).pathname.split('/').at(-1);
  await page.getByRole('link', { name: 'Finance Planner', exact: true }).click();
  await page.getByRole('heading', { name: 'Your workspaces', exact: true }).waitFor();
  await page.getByRole('link', { name: /Personal · Private to you/ }).click();
  await page.getByRole('heading', { name: 'Accounts', exact: true }).waitFor();
  assert.equal(page.url(), workspaceURL, 'Brand navigation preserves the authorized personal workspace');
  const pick = async (label, option) => {
    const dialog = page.getByRole('dialog').last();
    if (label === 'Transaction type') {
      await dialog.getByRole('group', { name: label, exact: true }).getByRole('button', { name: option, exact: false }).click(); return;
    }
    await dialog.getByRole('group', { name: label, exact: true }).getByRole('radio', { name: option, exact: true }).check();
  };
  const toast = page.locator('[data-sonner-toast]');
  // Success is only announced after the server confirmed the save: the dialog closes, then a toast appears.
  const closesWithToast = async (action, text = /saved|added|updated|removed/i) => {
    const dialog = await page.getByRole('dialog').last().elementHandle();
    await action();
    await dialog.waitForElementState('hidden');
    await toast.filter({ hasText: text }).last().waitFor();
  };
  const save = async text => {
    if (page.viewportSize().width < 768) {
      await page.waitForFunction(() => document.getAnimations().every(animation => animation.playState !== 'running'));
      const sheet = await page.getByRole('dialog').last().boundingBox();
      assert.ok(sheet && sheet.x === 0 && sheet.y === 0 && sheet.width === page.viewportSize().width && sheet.height === page.viewportSize().height,
        'Mobile entry stays inside its full-screen sheet');
    }
    await closesWithToast(() => page.getByRole('dialog').last().getByRole('button', { name: 'Save', exact: true }).click(), text);
  };
  for (const [name, opening] of [['Fixture Cash', '1.000.000'], ['Fixture Savings', '0']]) {
    await page.getByRole('button', { name: 'Add account', exact: true }).click();
    await page.getByLabel('Account name', { exact: true }).fill(name);
    await page.getByLabel('Opening date', { exact: true }).fill('2026-01-01');
    await page.getByLabel('Opening balance', { exact: false }).fill(opening); await save();
  }
  assert.match(await page.locator('.live-account-list').innerText(), /Fixture Savings\s+Private\s+Rp\s?0/);
  assert.equal(await page.getByRole('heading', { name: 'Add your first account', exact: true }).count(), 0);
  await page.getByRole('button', { name: 'Add transaction', exact: true }).click();
  await pick('Transaction type', 'income');
  await page.getByLabel('Amount', { exact: true }).pressSequentially('2600000');
  assert.equal(await page.getByLabel('Amount', { exact: true }).inputValue(), 'Rp2.600.000', 'Input uses the same format as displayed amounts');
  await page.getByLabel('Amount', { exact: true }).evaluate(e => e.setSelectionRange(5, 5));
  await page.keyboard.type('5');
  assert.equal(await page.getByLabel('Amount', { exact: true }).inputValue(), 'Rp26.500.000');
  await page.keyboard.press('Backspace');
  assert.equal(await page.getByLabel('Amount', { exact: true }).inputValue(), 'Rp2.600.000');
  await page.getByLabel('Notes (optional)').fill('Category setup preserves this draft');
  assert.equal(await page.getByRole('dialog').getByRole('group', { name: 'Category', exact: true }).getByRole('radio').count(), 0);
  await page.getByText('No income categories yet.', { exact: false }).waitFor();
  await page.getByRole('button', { name: 'New income category', exact: true }).click();
  await page.getByLabel('Category name', { exact: true }).fill('Fixture Salary'); await save();
  assert.equal(await page.getByLabel('Amount', { exact: true }).inputValue(), 'Rp2.600.000');
  assert.equal(await page.getByLabel('Notes (optional)').inputValue(), 'Category setup preserves this draft');
  await page.getByRole('radio', { name: 'Fixture Salary', checked: true }).waitFor();
  await pick('Category', 'Fixture Salary');
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'Add transaction', exact: true }).click();
  assert.equal(await page.getByRole('group', { name: 'Transaction type', exact: true }).getByRole('button', { name: 'Expense', exact: true }).getAttribute('aria-pressed'), 'true');
  await page.getByLabel('Amount', { exact: true }).fill('1.5');
  await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByText('Enter an amount above Rp0', { exact: false }).waitFor();
  assert.equal(await page.getByLabel('Amount', { exact: true }).inputValue(), '1.5');
  await page.getByLabel('Amount', { exact: true }).fill('300.000');
  await page.getByLabel('Notes (optional)').fill('Fixture groceries');
  loseNextSave = true;
  await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('button', { name: 'Try saving again' }).waitFor();
  assert.equal(await page.getByLabel('Amount', { exact: true }).isDisabled(), true);
  const background = await contexts[0].newPage(); await background.goto('about:blank'); await background.bringToFront();
  await page.bringToFront();
  // Headless focus behavior varies; exercise the same browser lifecycle events explicitly.
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.getByText('Your finances are hidden', { exact: true }).waitFor();
  assert.equal(await page.getByRole('dialog').count(), 0, 'Financial portals must be concealed during revalidation');
  assert.equal(await page.locator('.privacy-curtain > img').getAttribute('src'), '/illustrations/cat-at-rest.svg', 'Branded curtain, not plain text');
  failNextAccess = true;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.getByRole('button', { name: 'Try again', exact: true }).waitFor();
  assert.equal(await page.getByRole('dialog').count(), 0);
  await page.getByRole('button', { name: 'Try again', exact: true }).focus();
  assert.equal(await page.getByRole('button', { name: 'Try again', exact: true }).evaluate(e => document.activeElement === e), true);
  await page.getByRole('button', { name: 'Try again', exact: true }).click();
  await page.getByRole('button', { name: 'Try saving again' }).waitFor();
  assert.equal(await page.getByLabel('Amount', { exact: true }).inputValue(), 'Rp300.000');
  await background.close();
  await closesWithToast(() => page.getByRole('button', { name: 'Try saving again' }).click(), /Expense saved/);
  assert.equal(await page.locator('.ledger-rows .ledger-row').count(), 1);
  await page.locator('button.ledger-row').filter({ hasText: 'Fixture groceries' }).click();
  await page.getByLabel('Amount', { exact: true }).fill('250.000');
  const current = (await rpcAs(users[0], 'read_transactions', [w, `${month}-01`, `${Number(month.slice(0, 4)) + 1}-01-01`]))[0];
  await rpcAs(users[0], 'save_transaction', [w, randomUUID(), JSON.stringify({ id: current.id, amount: '290000', account_id: current.postings[0].account_id,
    economic_date: today, category_id: current.category_id, description: current.description }), Number(current.version)]);
  await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('link', { name: 'Reload and compare' }).waitFor();
  assert.equal(await page.getByLabel('Amount', { exact: true }).inputValue(), 'Rp250.000');
  await page.getByRole('link', { name: 'Reload and compare' }).click();
  await page.getByRole('button', { name: 'Add transaction', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Add transaction', exact: true }).click();
  await pick('Transaction type', 'income'); await pick('Category', 'Fixture Salary');
  await page.getByLabel('Amount', { exact: true }).fill('2.000.000'); await save();
  await page.getByRole('button', { name: 'Add transaction', exact: true }).click(); await pick('Transaction type', 'transfer');
  await pick('From', 'Fixture Cash'); await pick('To', 'Fixture Savings');
  await page.getByLabel('Amount', { exact: true }).fill('200.000'); await save();
  const expense = page.locator('.ledger-row').filter({ hasText: 'Fixture groceries' });
  await expense.click();
  await page.getByLabel('Amount', { exact: true }).fill('250.000');
  await page.getByRole('button', { name: 'Other date', exact: true }).click();
  await page.getByLabel('Choose date', { exact: true }).fill(`${month}-01`); await save();
  assert.ok(await page.locator('.ledger-days > li').filter({ has: page.locator(`time[datetime="${month}-01"]`) }).filter({ hasText: 'Fixture groceries' }).count() > 0);
  await expense.click();
  await page.getByRole('button', { name: 'Remove this transaction', exact: true }).click();
  const confirm = page.getByRole('button', { name: 'Remove transaction', exact: true });
  assert.equal(await confirm.getAttribute('data-variant'), 'destructive', 'Destructive action is styled apart from the primary action');
  await page.getByRole('button', { name: 'Duplicate', exact: true }).click();
  assert.equal(await page.getByLabel('Reason', { exact: true }).inputValue(), 'Duplicate');
  await page.getByLabel('Reason', { exact: true }).fill('Fixture duplicate');
  await closesWithToast(() => confirm.click(), /Transaction removed/);
  await expense.getByText('Removed', { exact: true }).waitFor();
  assert.equal(await page.getByRole('dialog').count(), 0);
  await page.getByLabel('Choose month').fill('2020-01');
  await page.getByText('Nothing recorded this month').waitFor();
  assert.equal(await page.getByRole('link', { name: /^Next month/ }).count(), 1, 'Past months can move forward');
  await page.goto(`${workspaceURL}?month=${month}`);
  await page.keyboard.press('Tab');
  assert.equal(await page.getByRole('link', { name: 'Skip to content', exact: true }).evaluate(e => e === document.activeElement), true);
  assert.equal(await page.locator('.month-nav [aria-disabled="true"]').count(), 1, 'The current month cannot move into the future');
  await page.getByRole('button', { name: 'Add transaction', exact: true }).click();
  assert.equal(await page.getByLabel('Amount', { exact: true }).evaluate(e => e === document.activeElement), true, 'Entry starts at the amount');
  await page.getByLabel('Amount', { exact: true }).fill('25.000');
  await page.getByLabel('Notes (optional)').fill('Fixture coffee'); await save();
  await page.locator('.live-category-table').getByText('Rp25.000', { exact: true }).waitFor();
  await page.getByRole('img', { name: /Spending proportions by category/ }).waitFor();
  await page.setViewportSize({ width: 320, height: 800 });
  await page.getByRole('button', { name: 'Add transaction', exact: true }).click();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab');
    assert.equal(await page.getByRole('dialog').evaluate(e => e.contains(document.activeElement)), true, 'Keyboard focus stays in the entry sheet');
  }
  await page.getByRole('dialog').evaluate(dialog => Promise.all(dialog.getAnimations().map(animation => animation.finished)));
  await page.screenshot({ path: 'test-results/ux-entry-320.png', fullPage: false });
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
  await mkdir('test-results', { recursive: true });
  const ux = [];
  for (const width of [1440, 1024, 820, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForFunction(() => document.getAnimations().every(animation => animation.playState !== 'running'));
    await page.screenshot({ path: `test-results/ux-current-${width}.png`, fullPage: true });
    assert.equal(await page.getByRole('navigation', { name: width >= 1024 ? 'Main navigation' : 'Mobile navigation', exact: true }).isVisible(), true,
      'The live workspace retains the reference app navigation');
    const add = await page.getByRole('button', { name: 'Add transaction', exact: true }).boundingBox();
    assert.ok(add && add.y >= 0 && add.y + add.height <= 900, 'Everyday entry is reachable on the first screen');
    assert.equal(await page.locator('.ledger-row').evaluateAll(rows => rows.every(row => row.getBoundingClientRect().height <= 64)), true,
      'Ordinary transactions stay within 64px rows');
    ux.push({ width, entryTop: add.y, rowHeights: await page.locator('.ledger-row').evaluateAll(rows => rows.map(row => row.getBoundingClientRect().height)) });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `Page reflows at ${width}px`);
    assert.equal(await page.locator('.ledger-row').evaluateAll(rows => rows.every(row => row.getBoundingClientRect().right <= innerWidth)), true,
      `Transaction details and actions fit without horizontal scrolling at ${width}px`);
    await page.screenshot({ path: `test-results/transactions-${width}.png`, fullPage: true });
    if (width === 1440) await page.screenshot({ path: 'test-results/ux-desktop-viewport.png', fullPage: false });
    const navigation = page.getByRole('navigation', { name: width >= 1024 ? 'Main navigation' : 'Mobile navigation', exact: true });
    await navigation.getByRole('link', { name: 'Transactions', exact: true }).click();
    await page.getByRole('heading', { name: 'Transactions', exact: true, level: 1 }).waitFor();
    const ledger = await page.locator('.ledger-days').boundingBox();
    assert.ok(ledger && ledger.y >= 0 && ledger.y < 900, 'Navigation reaches the transaction list');
    assert.equal(await navigation.getByRole('link', { name: 'Transactions', exact: true }).getAttribute('aria-current'), 'page', 'Navigation marks the current page');
    await navigation.getByRole('link', { name: 'Overview', exact: true }).click();
    await page.getByRole('heading', { name: 'Where your money went', exact: true }).waitFor();
  }
  await writeFile('test-results/ux-metrics.json', JSON.stringify(ux, null, 2));
  await page.setViewportSize({ width: 320, height: 800 });
  await mkdir('test-results', { recursive: true }); await page.screenshot({ path: 'test-results/transactions-mobile.png', fullPage: true });
  const second = await contexts[1].newPage(); await second.goto(`${origin}/w/${w}`); await second.bringToFront();
  await second.getByRole('heading', { name: 'You don’t have access to this', exact: true }).waitFor();
  assert.doesNotMatch(await second.locator('body').innerText(), /Fixture Cash|Fixture groceries|Fixture Salary/);
  await queue; await db.exec('reset role');
  const rows = (await db.query('select kind,count(*)::int n from ledger.transactions where workspace_id=$1 group by kind', [w])).rows;
  assert.deepEqual(Object.fromEntries(rows.map(r => [r.kind, r.n])), { expense: 2, income: 1, transfer: 1 });
  const shared = await rpcAs(users[0], 'create_shared_workspace');
  const invite = await rpcAs(users[0], 'invite_member', [shared, users[1]]);
  await rpcAs(users[1], 'accept_invite', [invite]);
  // SHARED_VISIBILITY: shared is a read-only monitor of accounts each person marks visible.
  await page.bringToFront(); await page.goto(`${origin}/w/${shared}`);
  await page.getByRole('heading', { name: 'No accounts shown yet.', exact: true }).waitFor();
  await page.locator('.empty-illustration').first().evaluate(image => image.decode());
  await page.screenshot({ path: 'test-results/branding-shared-empty-mobile.png', fullPage: true });
  const writeControls = target => target.getByRole('button', { name: /^(Add|Save|Remove)/ }).count();
  assert.equal(await writeControls(page), 0, 'Shared monitor has no add/edit/remove controls');
  await page.goto(`${origin}/w/${shared}/transactions`); await page.waitForURL(new RegExp(`/w/${shared}\\?month=`));
  await page.goto(`${origin}/w/${w}/accounts`);
  const toggleVisibility = async () => {
    await page.getByRole('button', { name: /^Fixture Cash, .*Edit account$/ }).click();
    await page.getByRole('switch', { name: 'Show to partner' }).click(); await save(/partner can see this account|private again/);
  };
  await toggleVisibility();
  await page.getByText('Shown to partner', { exact: true }).waitFor();
  await second.bringToFront(); await second.goto(`${origin}/w/${shared}`);
  await second.getByText('Only accounts marked visible', { exact: true }).first().waitFor();
  const partnerView = await second.locator('body').innerText();
  assert.match(partnerView, /Fixture Cash/); assert.doesNotMatch(partnerView, /Fixture Savings/);
  assert.equal(await writeControls(second), 0);
  await second.setViewportSize({ width: 320, height: 800 });
  assert.equal(await second.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true, 'Shared monitor reflows at 320px');
  await second.screenshot({ path: 'test-results/shared-monitor-320.png', fullPage: true });
  await assert.rejects(() => rpcAs(users[1], 'save_transaction', [shared, randomUUID(), JSON.stringify({ amount: '1', account_id: randomUUID() }), 0]), e => e.code === '42501');
  await page.bringToFront(); await toggleVisibility();
  await second.reload(); await second.getByText('Only accounts marked visible', { exact: true }).first().waitFor();
  assert.doesNotMatch(await second.locator('body').innerText(), /Fixture Cash/, 'Unflagging hides the account immediately');
  // Demo Day step 4 (REMEDIATION_PLAN §6): fix a typo, archive an empty account, refuse one that still holds money.
  await page.getByRole('button', { name: 'Add account', exact: true }).click();
  await page.getByLabel('Account name', { exact: true }).fill('BCA Tabungn');
  await page.getByLabel('Opening date', { exact: true }).fill('2026-01-01'); await save();
  await page.getByRole('button', { name: /^BCA Tabungn, .*Edit account$/ }).click();
  await page.getByLabel('Account name', { exact: true }).fill('BCA Tabungan'); await save(/Account updated/);
  await page.getByRole('button', { name: /^BCA Tabungan, Rp\s?0, private\. Edit account$/ }).click();
  await page.getByRole('switch', { name: 'Archive this account' }).click(); await save(/Account archived/);
  await page.getByRole('button', { name: /^BCA Tabungan, .*, archived\. Edit account$/ }).waitFor();
  await page.getByRole('button', { name: /^Fixture Cash, .*Edit account$/ }).click();
  assert.equal(await page.getByRole('switch', { name: 'Archive this account' }).isDisabled(), true, 'An account holding money cannot be archived');
  await page.getByRole('dialog').getByText(/^Move or correct the remaining balance first\. Balance: Rp[\d.]+\.$/).waitFor();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'Fixture Salary. Edit category', exact: true }).click();
  await page.getByRole('switch', { name: 'Archive this category' }).click(); await save(/Category archived/);
  await page.getByRole('button', { name: 'Fixture Salary, archived. Edit category', exact: true }).waitFor();
  await page.goto(`${origin}/w/${w}`);
  await page.getByRole('button', { name: 'Add transaction', exact: true }).click(); await pick('Transaction type', 'income');
  const dialogText = await page.getByRole('dialog').innerText();
  assert.doesNotMatch(dialogText, /BCA Tabungan|Fixture Salary/, 'Archived account and category leave the pickers');
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.goto(`${origin}/w/${w}/accounts`);
  await page.getByRole('button', { name: 'Fixture Salary, archived. Edit category', exact: true }).click();
  await page.getByRole('switch', { name: 'Archive this category' }).click(); await save(/Category restored/);
  // Demo Day step 3: an account's history shows its exact running balance; search finds notes case-insensitively.
  await page.getByRole('link', { name: 'History of Fixture Cash', exact: true }).click();
  await page.waitForURL(/\/transactions\?month=\d{4}-\d{2}&account=/);
  assert.equal(await page.getByLabel('Account', { exact: true }).inputValue(), await page.evaluate(() => new URL(location.href).searchParams.get('account')));
  assert.ok(await page.locator('.ledger-rows .entry-tag', { hasText: /^Balance Rp/ }).count() > 0, 'Account view shows running balances');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true, 'Filters reflow at 320px');
  await page.waitForFunction(() => document.getAnimations().every(animation => animation.playState !== 'running'));
  await page.screenshot({ path: 'test-results/transactions-account-history-320.png' });
  await page.getByRole('link', { name: 'Clear filters', exact: true }).click();
  // D4: 50 more matching notes, so the search spans two pages.
  const seed = (await rpcAs(users[0], 'read_transaction_page', [w, `${month}-01`, `${Number(month.slice(0, 4)) + 1}-01-01`, null, 1, JSON.stringify({ q: 'Fixture groceries' })]))[0];
  for (let i = 0; i < 50; i++) await rpcAs(users[0], 'save_transaction', [w, randomUUID(), JSON.stringify({ kind: 'expense', amount: '1000',
    account_id: seed.postings[0].account_id, category_id: seed.category_id, economic_date: today, description: `Bulk groceries ${i}` }), 0]);
  await page.reload();
  await page.getByRole('searchbox', { name: 'Search notes' }).fill('GROCERIES');
  const posted = page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === `/w/${w}/transactions/search`);
  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  const postResponse = await posted, postHeaders = await postResponse.allHeaders();
  assert.equal(postResponse.status(), 303);
  assert.doesNotMatch(postHeaders.location, /groceries|q=/i, 'Search text never enters the redirect URL');
  assert.equal(postHeaders['cache-control'], 'private, no-store');
  await page.getByRole('button', { name: 'Clear search', exact: true }).waitFor();
  assert.doesNotMatch(page.url(), /groceries|q=/i);
  const searchCookie = (await contexts[0].cookies(page.url())).find(c => c.name === 'fp_search');
  assert.ok(searchCookie && searchCookie.httpOnly && searchCookie.secure && searchCookie.sameSite === 'Lax' && searchCookie.path === `/w/${w}/transactions` && searchCookie.expires === -1,
    `search cookie must be httpOnly, Secure, Lax, path-scoped, session-only: ${JSON.stringify({ ...searchCookie, value: undefined })}`);
  const matching = async () => { const titles = await page.locator('.ledger-rows .entry-title').allInnerTexts(); assert.ok(titles.length > 0 && titles.every(t => /groceries/i.test(t)), `search results: ${titles}`); return titles; };
  assert.equal((await matching()).length, 50);
  assert.equal(await page.locator('.ledger-rows .entry-tag', { hasText: /^Balance/ }).count(), 0, 'No running balance outside an account view');
  await page.getByRole('link', { name: 'Next page', exact: true }).click();
  await page.waitForURL(/afterId=/);
  assert.doesNotMatch(page.url(), /groceries|q=/i);
  assert.equal((await matching()).length, 1, 'Next page stays filtered');
  assert.equal(await page.getByRole('searchbox', { name: 'Search notes' }).inputValue(), 'GROCERIES');
  await page.goto(`${origin}/w/${w}/transactions?month=${month}&q=Salary`);
  await page.getByRole('button', { name: 'Clear search', exact: true }).waitFor();
  await matching(); // A URL q from an old link is ignored; the saved search still applies.
  await page.getByRole('link', { name: /^Previous month/ }).click();
  await page.getByRole('heading', { name: 'No matching transactions', exact: true }).waitFor();
  assert.equal(await page.getByRole('searchbox', { name: 'Search notes' }).inputValue(), 'GROCERIES', 'Search survives month changes');
  const authCookie = (await contexts[0].cookies()).find(c => c.name === 'sb-127-auth-token');
  await page.getByRole('button', { name: /^Account: / }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await page.waitForURL(`${origin}/sign-in`);
  assert.equal((await contexts[0].cookies(`${origin}/w/${w}/transactions`)).some(c => c.name === 'fp_search'), false, 'Sign-out deletes the saved search');
  await contexts[0].addCookies([authCookie]);
  await page.goto(`${origin}/w/${w}/transactions?month=${month}`);
  await page.getByRole('heading', { name: 'Transactions', exact: true }).waitFor();
  assert.equal(await page.getByRole('searchbox', { name: 'Search notes' }).inputValue(), '', 'Signing back in starts without the old search');
  assert.equal(await page.getByRole('button', { name: 'Clear search', exact: true }).count(), 0);
  await page.goto(`${origin}/w/${w}`);
  await page.getByRole('button', { name: 'Add transaction', exact: true }).click();
  await page.getByLabel('Notes (optional)').fill('Draft belonging to the old identity');
  const otherCookie = (await contexts[1].cookies()).find(c => c.name === 'sb-127-auth-token');
  await contexts[0].addCookies([otherCookie]);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.getByText('Your finances are hidden', { exact: true }).waitFor();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.getByRole('button', { name: 'Account: 1@fixture.invalid', exact: true }).waitFor();
  assert.equal(await page.getByRole('dialog').count(), 0);
  assert.doesNotMatch(await page.locator('body').innerText(), /Draft belonging to the old identity/);
  const sample = await contexts[1].newPage(); sample.on('pageerror', e => errors.push(e.message));
  await sample.setViewportSize({ width: 375, height: 812 });
  for (const route of ['/budgets', '/goals', '/settings']) {
    await sample.goto(`${origin}${route}`); await sample.bringToFront();
    await sample.waitForURL(`${origin}/workspaces`);
    assert.equal(await sample.locator('.mock-note').count(), 0, 'Production build never shows prototype sample balances');
  }
  assert.deepEqual(errors, []);
  console.log('PASS local browser: id-ID Rp/dot input identical to display and caret editing, empty income category recovery/selection with retained draft, account/category creation, expense default, validation/draft, committed-lost retry across blur/access failure, concealed portals, conflict, income, transfer, edit/date/void, month empty state, 320px reflow, identity-change draft clearing, two isolated identities, private denial, read-only shared monitor with partner visibility toggle, account rename/archive (Rp0 rule) and category archive leaving pickers, account history with running balance, notes search kept out of URLs (cookie attributes, paging, month change, cleared on sign-out), and sample routes closed in production. Real SQL/RLS; fixture Auth adapter only.');
} catch (error) {
  console.error(appOutput);
  for (const context of browser?.contexts() ?? []) for (const p of context.pages()) {
    console.error('Fixture browser:', p.url(), await p.locator('body').innerText().catch(() => 'Unavailable'));
    await p.screenshot({ path: 'test-results/ux-failure.png', fullPage: true }).catch(() => {});
    console.error('Dialog geometry:', await p.locator('[role="dialog"]').evaluateAll(dialogs => dialogs.map(dialog => ({ rect: dialog.getBoundingClientRect().toJSON(), scrollTop: dialog.scrollTop,
      buttons: [...dialog.querySelectorAll('button')].map(button => ({ text: button.textContent, rect: button.getBoundingClientRect().toJSON() })) }))).catch(() => []));
  }
  throw error;
}
finally { await browser?.close(); app.kill(); await new Promise(resolve => provider.close(resolve)); await db.close(); }

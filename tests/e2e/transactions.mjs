// Local HTTP/Auth adapter only. Real ledger SQL/RLS; no hosted Supabase claim.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { formatIDR, jakartaDate } from '../../src/lib/prototype.ts';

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
  // Right after a load, React may still hold a hidden streamed copy (S:…) and the privacy curtain is still up.
  // Reading, counting or typing then gives random results on slow machines, so every load waits for the finished page.
  const settled = target => target.waitForFunction(() => !window.oldPage && document.readyState === 'complete' && !document.querySelector('[id^="S:"], main[aria-busy="true"], .privacy-curtain'));
  const openPage = async context => {
    const target = await context.newPage();
    for (const name of ['goto', 'reload']) {
      const load = target[name].bind(target);
      target[name] = async (...args) => { const response = await load(...args); await settled(target); return response; };
    }
    return target;
  };
  // The same wait for a click or key press that loads a whole new page.
  const loadsPage = async (target, action) => { await target.evaluate(() => { window.oldPage = true; }); await action(); await settled(target); };
  const tabLabelsFit = async message => {
    const cut = await page.getByRole('navigation', { name: 'Mobile navigation', exact: true }).getByRole('link').evaluateAll(links => links.filter(a => a.scrollWidth > a.clientWidth).map(a => `${a.textContent} ${a.scrollWidth}px in ${a.clientWidth}px`));
    assert.equal(cut.length, 0, `${message}: ${cut}`);
  };
  const errors = [];
  const contexts = [];
  const cspReports = new Set();
  for (const id of users) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } }); contexts.push(context);
    context.on('console', message => { if (/Content Security Policy/i.test(message.text())) cspReports.add(message.text()); });
    const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
    const access_token = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: id, aud: 'authenticated', role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })}.fixture`;
    const session = { access_token, refresh_token: 'local-fixture', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: fixtureUser(id) };
    await context.addCookies([{ name: 'sb-127-auth-token', value: `base64-${encode(session)}`, url: origin, sameSite: 'Lax' }]);
  }
  const page = await openPage(contexts[0]); page.on('pageerror', e => errors.push(e.message));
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
  await page.getByRole('heading', { name: 'Where your money went', exact: true }).waitFor();
  assert.equal(await page.getByRole('heading', { name: 'No spending to show', exact: true }).isVisible(), true);
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.locator('.empty-illustration').evaluateAll(images => Promise.all(images.map(image => image.decode())));
    assert.equal(await page.locator('.empty-illustration').count(), 2);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: `test-results/branding-empty-${width}.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  const workspaceURL = page.url();
  const w = new URL(workspaceURL).pathname.split('/').at(-1);
  await page.getByRole('link', { name: 'Finance Planner', exact: true }).click();
  await page.waitForURL(workspaceURL);
  await page.goto(`${origin}/`);
  assert.equal(page.url(), workspaceURL, 'Opening the app goes straight to the personal workspace');
  await page.getByRole('heading', { name: 'Where your money went', exact: true }).waitFor();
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
  // The sheet's own box can fit while its content still scrolls sideways (17 Dec phone report).
  const staysInside = async () => assert.deepEqual(await page.getByRole('dialog').last().evaluate(e => [e.scrollWidth - e.clientWidth, e.scrollLeft]), [0, 0],
    `Dialog does not scroll sideways at ${page.viewportSize().width}px`);
  const addStaysOnTop = async () => assert.deepEqual(await page.evaluate(async () => {
    const button = document.querySelector('.add-transaction'), covered = [];
    for (let y = 0; y <= document.documentElement.scrollHeight - innerHeight; y += 100) {
      window.scrollTo(0, y); await new Promise(requestAnimationFrame);
      const r = button.getBoundingClientRect();
      if ([0.1, 0.5, 0.9].some(x => !button.contains(document.elementFromPoint(r.x + r.width * x, r.y + r.height / 2)))) covered.push(y);
    }
    window.scrollTo(0, 0); return covered;
  }), [], `Add transaction stays above the page content at ${page.viewportSize().width}px`);
  // The dialog closes a moment before the refreshed page arrives, so reads after a save wait for their row.
  const openFilter = () => page.locator('summary:visible').filter({ hasText: /^Filter$/ }).click();
  const save = async text => {
    if (page.viewportSize().width < 768) {
      await page.waitForFunction(() => document.getAnimations().every(animation => animation.playState !== 'running'));
      const sheet = await page.getByRole('dialog').last().boundingBox();
      assert.ok(sheet && sheet.x === 0 && sheet.y === 0 && sheet.width === page.viewportSize().width && sheet.height === page.viewportSize().height,
        'Mobile entry stays inside its full-screen sheet');
    }
    await closesWithToast(() => page.getByRole('dialog').last().getByRole('button', { name: 'Save', exact: true }).click(), text);
  };
  await page.goto(`${workspaceURL}/accounts`);
  for (const [name, opening] of [['Fixture Cash', '1.000.000'], ['Fixture Savings', '0']]) {
    await page.getByRole('button', { name: 'Add account', exact: true }).click();
    await page.getByLabel('Account name', { exact: true }).fill(name);
    await page.getByLabel('Opening date', { exact: true }).fill('2026-01-01');
    await page.getByLabel('Opening balance', { exact: false }).fill(opening); await save();
  }
  await page.locator('.live-account-list').getByText('Fixture Savings', { exact: true }).first().waitFor();
  assert.match(await page.locator('.live-account-list').innerText(), /Fixture Savings\s+Private\s+Rp\s?0/);
  assert.equal(await page.getByRole('heading', { name: 'Add your first account', exact: true }).count(), 0);
  await page.goto(workspaceURL);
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
  assert.equal(await page.getByLabel('Amount', { exact: true }).evaluate(e => document.activeElement === e), true, 'A refused save moves to the field that needs fixing');
  await page.getByLabel('Amount', { exact: true }).fill('300.000');
  await page.getByLabel('Notes (optional)').fill('Fixture groceries');
  loseNextSave = true;
  await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('button', { name: 'Try saving again' }).waitFor();
  assert.equal(await page.getByLabel('Amount', { exact: true }).isDisabled(), true);
  const background = await openPage(contexts[0]); await background.goto('about:blank'); await background.bringToFront();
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
  await page.locator('.ledger-rows .ledger-row').first().waitFor();
  assert.equal(await page.locator('.ledger-rows .ledger-row').count(), 1);
  await page.locator('button.ledger-row').filter({ hasText: 'Fixture groceries' }).click();
  await page.getByLabel('Amount', { exact: true }).fill('250.000');
  const current = (await rpcAs(users[0], 'read_transactions', [w, `${month}-01`, `${Number(month.slice(0, 4)) + 1}-01-01`]))[0];
  await rpcAs(users[0], 'save_transaction', [w, randomUUID(), JSON.stringify({ id: current.id, amount: '290000', account_id: current.postings[0].account_id,
    economic_date: today, category_id: current.category_id, description: current.description }), Number(current.version)]);
  await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('link', { name: 'Reload and compare' }).waitFor();
  assert.equal(await page.getByLabel('Amount', { exact: true }).inputValue(), 'Rp250.000');
  await loadsPage(page, () => page.getByRole('link', { name: 'Reload and compare' }).click());
  await page.getByRole('button', { name: 'Add transaction', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Add transaction', exact: true }).click();
  await pick('Transaction type', 'income'); await pick('Category', 'Fixture Salary');
  await page.getByLabel('Amount', { exact: true }).fill('2.000.000'); await save();
  await page.getByRole('button', { name: 'Add transaction', exact: true }).click(); await pick('Transaction type', 'transfer');
  await page.getByRole('group', { name: 'To', exact: true }).getByRole('radio', { name: 'Fixture Savings', checked: true }).waitFor(); // the only other account
  await pick('From', 'Fixture Savings');
  await page.getByRole('group', { name: 'To', exact: true }).getByRole('radio', { name: 'Fixture Cash', checked: true }).waitFor();
  await pick('From', 'Fixture Cash');
  await page.getByLabel('Amount', { exact: true }).fill('200.000'); await save();
  const expense = page.locator('.ledger-row').filter({ hasText: 'Fixture groceries' });
  await expense.click();
  await page.getByLabel('Amount', { exact: true }).fill('250.000');
  await page.getByRole('button', { name: 'Other date', exact: true }).click();
  await page.getByLabel('Choose date', { exact: true }).fill(`${month}-01`); await save();
  await page.locator('.ledger-days > li').filter({ has: page.locator(`time[datetime="${month}-01"]`) }).filter({ hasText: 'Fixture groceries' }).waitFor();
  await expense.click();
  await page.getByRole('button', { name: 'Remove this transaction', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Back', exact: true }).click();
  await page.getByRole('heading', { name: 'Edit transaction', exact: true }).waitFor(); // changing one's mind returns to the entry
  await page.getByRole('button', { name: 'Remove this transaction', exact: true }).click();
  await page.evaluate(() => history.back());
  await page.getByRole('heading', { name: 'Edit transaction', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Remove this transaction', exact: true }).click();
  const confirm = page.getByRole('button', { name: 'Remove transaction', exact: true });
  assert.equal(await confirm.getAttribute('data-variant'), 'destructive', 'Destructive action is styled apart from the primary action');
  await page.getByRole('button', { name: 'Duplicate', exact: true }).click();
  assert.equal(await page.getByLabel('Reason', { exact: true }).inputValue(), 'Duplicate');
  await page.getByLabel('Reason', { exact: true }).fill('Fixture duplicate');
  await closesWithToast(() => confirm.click(), /Transaction removed/);
  await expense.waitFor({ state: 'detached' }); // the Overview shows only what counts; Transactions keeps the removed entry
  await page.goto(`${workspaceURL}/transactions?month=${month}`);
  await expense.getByText('Removed', { exact: true }).waitFor();
  assert.equal(await page.getByRole('dialog').count(), 0);
  await expense.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Show history', exact: true }).click();
  await page.getByRole('dialog').getByText(/Fixture duplicate/).waitFor(); // a removed entry still explains itself
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).first().click();
  await page.getByLabel('Choose month').fill('2020-01');
  // While streaming, React briefly keeps a second, hidden copy of the page.
  await page.getByText('Nothing recorded this month').filter({ visible: true }).waitFor();
  assert.equal(await page.getByRole('link', { name: /^Next month/ }).count(), 1, 'Past months can move forward');
  // A past month stays chosen across tabs and new entries start inside it; tabs swap the page without reloading the app.
  await page.evaluate(() => { window.sameApp = true; });
  const tabs = page.getByRole('navigation', { name: 'Main navigation', exact: true });
  for (const [tab, title] of [['Accounts', 'Accounts'], ['Goals', 'Goals'], ['Budgets', 'Budgets'], ['Transactions', 'Transactions']]) {
    await tabs.getByRole('link', { name: tab, exact: true }).click();
    await page.getByRole('heading', { name: title, exact: true, level: 1 }).filter({ visible: true }).waitFor();
    await page.getByRole('button', { name: 'Add transaction', exact: true }).filter({ visible: true }).waitFor(); // the same button on every personal page
  }
  assert.equal(new URL(page.url()).searchParams.get('month'), '2020-01');
  assert.equal(await page.evaluate(() => window.sameApp), true, 'Tabs do not reload the app');
  await page.getByRole('button', { name: 'Add transaction', exact: true }).click();
  assert.equal(await page.getByLabel('Choose date', { exact: true }).inputValue(), '2020-01-31');
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: /^Switch workspace: / }).click();
  await page.getByRole('menuitem', { name: /Private to you/ }).click();
  await page.waitForURL(workspaceURL);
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
    if (width < 1024) {
      await addStaysOnTop();
      assert.equal(await page.locator('.overview-grid').evaluate(e => e.getBoundingClientRect().left), width < 360 ? 12 : width < 768 ? 16 : 24, `One page gutter at ${width}px`);
    }
    await page.getByRole('button', { name: /^Edit Fixture coffee, / }).click();
    assert.equal(await page.getByRole('dialog').getByRole('button', { name: 'Record refund', exact: true }).count(), 0, 'Rare actions stay behind More');
    await page.getByRole('dialog').locator('summary').filter({ hasText: 'More' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Record refund', exact: true }).waitFor();
    await page.getByRole('dialog').evaluate(dialog => Promise.all(dialog.getAnimations().map(animation => animation.finished)));
    await staysInside();
    await page.screenshot({ path: `test-results/edit-transaction-${width}.png` });
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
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
    await page.waitForFunction(() => document.querySelectorAll('.ledger-days').length === 1); // streamed in
    const ledger = await page.locator('.ledger-days').boundingBox();
    assert.ok(ledger && ledger.y >= 0 && ledger.y < 900, 'Navigation reaches the transaction list');
    assert.equal(await navigation.getByRole('link', { name: 'Transactions', exact: true }).getAttribute('aria-current'), 'page', 'Navigation marks the current page');
    if (width < 1024) { await page.waitForFunction(() => document.getAnimations().every(animation => animation.playState !== 'running')); await addStaysOnTop(); }
    await navigation.getByRole('link', { name: 'Overview', exact: true }).click();
    await page.getByRole('heading', { name: 'Where your money went', exact: true }).waitFor();
  }
  await writeFile('test-results/ux-metrics.json', JSON.stringify(ux, null, 2));
  await page.setViewportSize({ width: 320, height: 800 });
  await mkdir('test-results', { recursive: true }); await page.screenshot({ path: 'test-results/transactions-mobile.png', fullPage: true });
  const second = await openPage(contexts[1]); await second.goto(`${origin}/w/${w}`); await second.bringToFront();
  await second.getByRole('heading', { name: 'You don’t have access to this', exact: true }).waitFor();
  assert.doesNotMatch(await second.locator('body').innerText(), /Fixture Cash|Fixture groceries|Fixture Salary/);
  await queue; await db.exec('reset role');
  const rows = (await db.query('select kind,count(*)::int n from ledger.transactions where workspace_id=$1 group by kind', [w])).rows;
  assert.deepEqual(Object.fromEntries(rows.map(r => [r.kind, r.n])), { expense: 2, income: 1, transfer: 1 });
  const shared = await rpcAs(users[0], 'create_shared_workspace');
  await rpcAs(users[0], 'invite_member', [shared, users[1]]);
  // The owner can take an invitation back, then invite again by pasting the partner's whole chat message.
  await page.goto(`${origin}/workspaces`);
  await page.getByRole('button', { name: 'Cancel invitation', exact: true }).click();
  await page.getByRole('button', { name: 'Cancel invitation', exact: true }).waitFor({ state: 'detached' });
  await page.locator('summary:visible').filter({ hasText: /^Manage sharing$/ }).click();
  await page.getByLabel('Their invite ID', { exact: true }).fill(`Hi! My Finance Planner invite ID: ${users[1]} thanks`);
  await page.getByRole('button', { name: 'Create invitation', exact: true }).click();
  await page.getByRole('button', { name: 'Cancel invitation', exact: true }).waitFor();
  const invite = (await rpcAs(users[0], 'list_workspace_invitations'))[0].id;
  await second.goto(`${origin}/`);
  assert.equal(second.url(), `${origin}/workspaces`, 'A waiting invitation is not skipped on launch');
  await second.getByRole('button', { name: 'Accept invitation', exact: true }).waitFor();
  assert.equal(await second.getByRole('button', { name: 'Decline', exact: true }).isVisible(), true);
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
    await page.getByRole('button', { name: 'Edit Fixture Cash', exact: true }).click(); await staysInside();
    await page.getByRole('switch', { name: 'Show to partner' }).click(); await save(/partner can see this account|private again/);
  };
  await toggleVisibility();
  await page.getByText('Shown to partner', { exact: true }).waitFor();
  assert.deepEqual(await page.locator('.live-account-list .entry-title').evaluateAll(names => names.filter(n => n.scrollWidth > n.clientWidth).map(n => n.textContent)), [], 'Account names are never cut off at 320px');
  await page.screenshot({ path: 'test-results/accounts-320.png', fullPage: true });
  await second.bringToFront(); await second.goto(`${origin}/w/${shared}`);
  await second.getByText('Only accounts marked visible', { exact: true }).first().waitFor();
  const partnerView = await second.locator('body').innerText();
  assert.match(partnerView, /Fixture Cash/); assert.doesNotMatch(partnerView, /Fixture Savings/);
  assert.equal(await writeControls(second), 0);
  await second.setViewportSize({ width: 320, height: 800 });
  // The donut keeps its old width for a frame after a resize; let it settle. The check below still fails on real overflow.
  await second.waitForFunction(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth, null, { timeout: 5000 }).catch(() => {});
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
  await page.getByRole('button', { name: 'Edit BCA Tabungn', exact: true }).click();
  await page.getByLabel('Account name', { exact: true }).fill('BCA Tabungan'); await save(/Account updated/);
  await page.getByRole('link', { name: /^BCA Tabungan, Rp\s?0, private\. See transactions$/ }).waitFor();
  await page.getByRole('button', { name: 'Edit BCA Tabungan', exact: true }).click();
  await page.getByRole('dialog').locator('summary').filter({ hasText: 'More' }).click();
  await page.getByRole('switch', { name: 'Archive this account' }).click(); await save(/Account archived/);
  await page.getByRole('link', { name: /^BCA Tabungan, .*, archived\. See transactions$/ }).waitFor();
  await page.getByRole('button', { name: 'Edit Fixture Cash', exact: true }).click();
  await page.getByRole('dialog').locator('summary').filter({ hasText: 'More' }).click();
  assert.equal(await page.getByRole('switch', { name: 'Archive this account' }).isDisabled(), true, 'An account holding money cannot be archived');
  await page.getByRole('dialog').getByText(/^Move or correct the remaining balance first\. Balance: Rp[\d.]+\.$/).waitFor();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
  // An account added by mistake can be deleted with its opening balance; a used one is refused and stays.
  const deleteAccount = async name => {
    await page.getByRole('button', { name: `Edit ${name}`, exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete account', exact: true }).click();
    await page.getByRole('heading', { name: 'Delete this account?', exact: true }).waitFor();
    await staysInside();
  };
  const totalBefore = await page.locator('.account-total').innerText();
  await page.getByRole('button', { name: 'Add account', exact: true }).click();
  await page.getByLabel('Account name', { exact: true }).fill('Salah Input');
  await page.getByLabel('Opening balance', { exact: true }).fill('5000000'); await save();
  await page.getByRole('link', { name: /^Salah Input, Rp\s?5\.000\.000/ }).waitFor();
  await deleteAccount('Salah Input');
  assert.equal(await page.getByRole('switch').count(), 0, 'The confirmation has no archive switch');
  await page.waitForFunction(() => document.getAnimations().every(animation => animation.playState !== 'running'));
  await page.screenshot({ path: 'test-results/delete-account-320.png' });
  await closesWithToast(() => page.getByRole('dialog').getByRole('button', { name: 'Delete account', exact: true }).click(), /Account deleted/);
  await page.getByRole('link', { name: /^Salah Input/ }).waitFor({ state: 'detached' });
  assert.equal(await page.locator('.account-total').innerText(), totalBefore);
  await deleteAccount('Fixture Cash');
  await page.getByRole('dialog').getByRole('button', { name: 'Delete account', exact: true }).click();
  await page.getByRole('dialog').getByText(/This account has been used, so it can’t be deleted/).waitFor();
  await page.getByRole('dialog').getByRole('button', { name: 'Back', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('link', { name: /^Fixture Cash, / }).waitFor();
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
  await page.getByRole('link', { name: /^Fixture Cash, .*See transactions$/ }).click();
  await page.waitForURL(/\/transactions\?month=\d{4}-\d{2}&account=/);
  await page.getByText(/^Showing \d+ entr(y|ies) · Fixture Cash · All months$/).filter({ visible: true }).waitFor();
  await openFilter();
  assert.equal(await page.getByLabel('Account', { exact: true }).inputValue(), await page.evaluate(() => new URL(location.href).searchParams.get('account')));
  assert.ok(await page.locator('.ledger-rows .entry-tag', { hasText: /^Balance Rp/ }).count() > 0, 'Account view shows running balances');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true, 'Filters reflow at 320px');
  await page.waitForFunction(() => document.getAnimations().every(animation => animation.playState !== 'running'));
  await page.screenshot({ path: 'test-results/transactions-account-history-320.png' });
  await loadsPage(page, () => page.getByRole('button', { name: 'Clear filters', exact: true }).click());
  await page.waitForURL(url => !url.searchParams.has('account'));
  // D4: 50 more matching notes, so the search spans two pages.
  const seed = (await rpcAs(users[0], 'read_transaction_page', [w, `${month}-01`, `${Number(month.slice(0, 4)) + 1}-01-01`, null, 1, JSON.stringify({ q: 'Fixture groceries' })]))[0];
  for (let i = 0; i < 50; i++) await rpcAs(users[0], 'save_transaction', [w, randomUUID(), JSON.stringify({ kind: 'expense', amount: '1000',
    account_id: seed.postings[0].account_id, category_id: seed.category_id, economic_date: today, description: `Bulk groceries ${i}` }), 0]);
  await page.reload();
  await page.getByRole('searchbox', { name: 'Search notes' }).fill('GROCERIES');
  const posted = page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === `/w/${w}/transactions/search`);
  await loadsPage(page, () => page.getByRole('searchbox', { name: 'Search notes' }).press('Enter'));
  const postResponse = await posted, postHeaders = await postResponse.allHeaders();
  assert.equal(postResponse.status(), 303);
  assert.doesNotMatch(postHeaders.location, /groceries|[?&]q=/i, 'Search text never enters the redirect URL');
  assert.equal(postHeaders['cache-control'], 'private, no-store');
  await page.getByRole('button', { name: 'Clear filters', exact: true }).waitFor();
  await page.getByText(/^Showing 50 entries · “GROCERIES” · All months$/).filter({ visible: true }).waitFor();
  assert.doesNotMatch(page.url(), /groceries|[?&]q=/i);
  const searchCookie = (await contexts[0].cookies(page.url())).find(c => c.name === 'fp_search');
  assert.ok(searchCookie && searchCookie.httpOnly && searchCookie.secure && searchCookie.sameSite === 'Lax' && searchCookie.path === `/w/${w}/transactions` && searchCookie.expires === -1,
    `search cookie must be httpOnly, Secure, Lax, path-scoped, session-only: ${JSON.stringify({ ...searchCookie, value: undefined })}`);
  const matching = async () => { const titles = await page.locator('.ledger-rows .entry-title').allInnerTexts(); assert.ok(titles.length > 0 && titles.every(t => /groceries/i.test(t)), `search results: ${titles}`); return titles; };
  assert.equal((await matching()).length, 50);
  assert.equal(await page.locator('.ledger-rows .entry-tag', { hasText: /^Balance/ }).count(), 0, 'No running balance outside an account view');
  await page.getByRole('link', { name: 'Next page', exact: true }).click();
  await page.waitForURL(/afterId=/);
  await page.getByRole('link', { name: 'First page', exact: true }).waitFor();
  assert.doesNotMatch(page.url(), /groceries|[?&]q=/i);
  assert.equal((await matching()).length, 1, 'Next page stays filtered');
  assert.equal(await page.getByRole('searchbox', { name: 'Search notes' }).inputValue(), 'GROCERIES');
  await page.goto(`${origin}/w/${w}/transactions?month=${month}&search=1&q=Salary`);
  await page.getByRole('button', { name: 'Clear filters', exact: true }).waitFor();
  await matching(); // A URL q from an old link is ignored; the saved search still applies.
  await page.getByRole('link', { name: 'All months', exact: true }).click();
  await page.waitForURL(/all=1/); await matching();
  await page.getByRole('link', { name: /^Only / }).click();
  await page.getByRole('link', { name: /^Previous month/ }).click();
  await page.getByRole('heading', { name: 'No matching transactions', exact: true }).waitFor();
  assert.equal(await page.getByRole('searchbox', { name: 'Search notes' }).inputValue(), 'GROCERIES', 'Search survives month changes');
  const authCookie = (await contexts[0].cookies()).find(c => c.name === 'sb-127-auth-token');
  await page.getByRole('button', { name: /^Account: / }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await page.waitForURL(`${origin}/sign-in`);
  assert.equal((await contexts[0].cookies(`${origin}/w/${w}/transactions`)).some(c => c.name === 'fp_search'), false, 'Sign-out deletes the saved search');
  await contexts[0].addCookies([authCookie]);
  await page.goto(`${origin}/w/${w}/transactions?month=${month}&search=1`);
  await page.getByRole('heading', { name: 'Transactions', exact: true }).waitFor();
  assert.equal(await page.getByRole('searchbox', { name: 'Search notes' }).inputValue(), '', 'Signing back in starts without the old search');
  assert.equal(await page.getByRole('button', { name: 'Clear filters', exact: true }).count(), 0);
  // An earlier search never shortens an account opened from Accounts.
  await page.getByRole('searchbox', { name: 'Search notes' }).fill('coffee');
  await loadsPage(page, () => page.getByRole('searchbox', { name: 'Search notes' }).press('Enter'));
  await page.getByText(/^Showing 1 entry · “coffee” · All months$/).filter({ visible: true }).waitFor();
  await page.goto(`${origin}/w/${w}/accounts`);
  await page.getByRole('link', { name: /^Fixture Cash, .*See transactions$/ }).click();
  await page.getByText('Showing 50 entries · Fixture Cash · All months', { exact: true }).filter({ visible: true }).waitFor();
  // The installed app on a phone: leaving, losing the connection or pressing Back never costs an entry.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${origin}/w/${w}`);
  const leave = () => page.evaluate(() => window.dispatchEvent(new Event('blur')));
  const back = () => page.evaluate(() => { window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange')); });
  const curtain = title => page.locator('.privacy-curtain').getByText(title, { exact: true });
  await page.getByRole('button', { name: 'Add transaction', exact: true }).click();
  await page.getByLabel('Amount', { exact: true }).fill('75.000');
  await page.getByLabel('Notes (optional)').fill('Typed before checking the bank');
  for (let i = 0; i < 2; i++) {
    await leave(); await curtain('Your finances are hidden').waitFor();
    assert.equal(await page.getByRole('dialog').count(), 0, 'An unfinished entry is hidden with the rest');
    await back(); await curtain('Your finances are hidden').waitFor({ state: 'detached' });
    assert.equal(await page.getByLabel('Amount', { exact: true }).inputValue(), 'Rp75.000', 'An unfinished entry survives leaving the app');
    assert.equal(await page.getByLabel('Notes (optional)').evaluate(e => e === document.activeElement), true, 'Typing continues in the same field');
  }
  const kept = await toast.filter({ hasText: 'Your draft is still here' }).last().boundingBox();
  assert.ok(kept && kept.x >= 0 && kept.x + kept.width <= 390, 'The welcome-back note fits the screen');
  await contexts[0].setOffline(true);
  await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click();
  const offlineNote = page.getByText('You’re offline, so nothing was sent.', { exact: false });
  await offlineNote.waitFor();
  const noteBox = await offlineNote.boundingBox();
  assert.ok(noteBox && noteBox.y >= 0 && noteBox.y + noteBox.height <= 844, 'The offline explanation is on screen, next to Save');
  assert.equal(await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).isVisible(), true, 'An unsent entry can still be edited or cancelled');
  assert.equal(await page.getByLabel('Amount', { exact: true }).isEnabled(), true);
  await leave(); await back(); await curtain('You’re offline').waitFor();
  await contexts[0].setOffline(false);
  await curtain('You’re offline').waitFor({ state: 'detached' });
  assert.equal(await page.getByLabel('Amount', { exact: true }).inputValue(), 'Rp75.000', 'Reconnecting brings the entry back without a tap');
  await save(/Expense saved/);
  await page.getByRole('button', { name: /^Edit Typed before checking the bank, / }).waitFor();
  // Without a draft, coming back offline keeps the page instead of the browser's error screen.
  await contexts[0].setOffline(true);
  await leave(); await back(); await curtain('You’re offline').waitFor();
  assert.equal(new URL(page.url()).origin, origin);
  await contexts[0].setOffline(false);
  await curtain('You’re offline').waitFor({ state: 'detached' });
  await page.getByRole('heading', { name: 'Latest transactions', exact: true }).waitFor();
  // Back closes the top sheet only, stays on the page, and leaves no extra step behind.
  const steps = await page.evaluate(() => history.state && location.href);
  await page.getByRole('button', { name: 'Add transaction', exact: true }).click();
  await page.getByLabel('Amount', { exact: true }).fill('5.000');
  await page.getByRole('button', { name: 'New expense category', exact: true }).click();
  await page.getByLabel('Category name', { exact: true }).waitFor();
  await page.evaluate(() => history.back());
  await page.getByLabel('Category name', { exact: true }).waitFor({ state: 'detached' });
  assert.equal(await page.getByLabel('Amount', { exact: true }).inputValue(), 'Rp5.000', 'Back from a new category returns to the entry');
  const entryCount = async () => (await rpcAs(users[0], 'read_transactions', [w, '0001-01-01', '9999-12-31', null, null, 200])).length;
  const countBefore = await entryCount();
  // Something typed: Back asks once, keeps the draft on "Keep editing", and a second Back leaves.
  await page.evaluate(() => history.back());
  await page.getByRole('button', { name: 'Keep editing', exact: true }).click();
  assert.equal(await page.getByLabel('Amount', { exact: true }).inputValue(), 'Rp5.000');
  await page.evaluate(() => history.back());
  await page.getByText('Leave without saving?', { exact: false }).waitFor();
  await page.evaluate(() => history.back());
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  assert.equal(page.url(), steps, 'Back closes the form and stays on the page');
  assert.equal(await entryCount(), countBefore, 'Keep editing and leaving never save');
  await page.getByRole('button', { name: 'Add transaction', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.waitForTimeout(200);
  await page.evaluate(() => history.back());
  await page.waitForURL(url => url.href !== steps);
  await page.setViewportSize({ width: 320, height: 800 });
  // Demo Day step 5: plan Makan Rp2.000.000; spent and remaining are exact and labelled as a plan, not guaranteed cash.
  const makan = await rpcAs(users[0], 'save_financial_record', [w, randomUUID(), 'category', JSON.stringify({ name: 'Makan', kind: 'expense' }), 0]);
  await page.goto(`${origin}/w/${w}/budgets?month=${month}`);
  await page.getByRole('heading', { name: 'Budgets', exact: true }).waitFor();
  const row = name => page.locator('.budget-row').filter({ has: page.locator('.category-name', { hasText: new RegExp(`^${name}`) }) });
  assert.match(await row('Makan').innerText(), /No budget/, 'An unset plan reads No budget, not Rp0');
  await page.getByRole('button', { name: 'Set budget for Makan', exact: true }).click();
  await page.getByLabel('Monthly budget', { exact: true }).fill('2.000.000'); await save(/Budget saved/);
  await page.getByRole('button', { name: 'Edit budget for Makan', exact: true }).waitFor();
  assert.match(await row('Makan').innerText(), /Rp0 of Rp2\.000\.000[\s\S]*Rp2\.000\.000 left in budget/);
  await rpcAs(users[0], 'save_transaction', [w, randomUUID(), JSON.stringify({ kind: 'expense', amount: '2150000', account_id: seed.postings[0].account_id,
    category_id: makan.id, economic_date: today, description: 'Makan sebulan' }), 0]);
  await page.reload();
  assert.match(await row('Makan').innerText(), /Rp2\.150\.000 of Rp2\.000\.000[\s\S]*Over budget by Rp150\.000/, 'Over budget is stated in text');
  await page.getByText(/Not guaranteed cash/).first().waitFor();
  await page.goto(`${origin}/w/${w}?month=${month}`);
  assert.match(await page.locator('.budget-glance').innerText(), /Budgets[\s\S]*Over budget by Rp150\.000/);
  // Last month's plans start this month in one tap; a plan already set stays.
  const before = new Date(`${month}-01T12:00:00Z`); before.setUTCMonth(before.getUTCMonth() - 1);
  const lastMonth = before.toISOString().slice(0, 7);
  const rent = await rpcAs(users[0], 'save_financial_record', [w, randomUUID(), 'category', JSON.stringify({ name: 'Kos', kind: 'expense' }), 0]);
  for (const [category_id, amount] of [[makan.id, '1'], [rent.id, '900000']])
    await rpcAs(users[0], 'save_financial_record', [w, randomUUID(), 'budget', JSON.stringify({ category_id, month: `${lastMonth}-01`, amount }), 0]);
  await page.goto(`${origin}/w/${w}/budgets?month=${month}`);
  await page.getByRole('button', { name: /^Copy 1 budget from / }).click();
  await toast.filter({ hasText: 'Budgets copied' }).last().waitFor();
  await page.getByRole('button', { name: 'Edit budget for Kos', exact: true }).waitFor();
  assert.match(await row('Kos').innerText(), /Rp0 of Rp900\.000/);
  assert.match(await row('Makan').innerText(), /of Rp2\.000\.000/, 'An existing plan is not replaced');
  assert.equal(await page.getByRole('button', { name: /^Copy \d/ }).count(), 0);
  const copied = (await rpcAs(users[0], 'read_workspace', [w])).budgets.find(b => b.category_id === rent.id && b.month === `${month}-01`);
  await rpcAs(users[0], 'clear_budget', [w, randomUUID(), copied.id, 1]);
  // A plan edited elsewhere conflicts instead of being overwritten; Rp0 is a real plan; clearing returns to unset.
  await page.goto(`${origin}/w/${w}/budgets?month=${month}`);
  await page.getByRole('button', { name: 'Edit budget for Makan', exact: true }).click();
  const stale = (await rpcAs(users[0], 'read_workspace', [w])).budgets.find(b => b.category_id === makan.id && b.month === `${month}-01`);
  await rpcAs(users[0], 'save_financial_record', [w, randomUUID(), 'budget', JSON.stringify({ id: stale.id, category_id: makan.id, month: `${month}-01`, amount: '2100000' }), 1]);
  await page.getByLabel('Monthly budget', { exact: true }).fill('2.500.000');
  await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click();
  await loadsPage(page, () => page.getByRole('link', { name: 'Reload and compare' }).click());
  assert.match(await row('Makan').innerText(), /of Rp2\.100\.000[\s\S]*Over budget by Rp50\.000/);
  await page.getByRole('button', { name: 'Set budget for Uncategorized', exact: true }).click();
  await page.getByLabel('Monthly budget', { exact: true }).fill('0'); await save(/Budget saved/);
  await page.getByRole('button', { name: 'Edit budget for Uncategorized', exact: true }).waitFor();
  assert.doesNotMatch(await row('Uncategorized').innerText(), /No budget/, 'Rp0 is a plan, not unset');
  await page.getByRole('button', { name: 'Edit budget for Uncategorized', exact: true }).click(); await staysInside();
  await page.getByRole('dialog').getByRole('button', { name: 'Clear budget', exact: true }).click();
  await closesWithToast(() => page.getByRole('dialog').last().getByRole('button', { name: 'Clear budget', exact: true }).click(), /Budget cleared/);
  await page.getByRole('button', { name: 'Set budget for Uncategorized', exact: true }).waitFor();
  assert.match(await row('Uncategorized').innerText(), /No budget/);
  // Demo Day step 6: six months of income vs net spending with an exact table; empty months say so instead of Rp0.
  await page.locator('summary:visible').filter({ hasText: /^Exact amounts$/ }).click();
  const trend = page.locator('.trend-table tbody tr');
  assert.equal(await trend.count(), 6);
  const thisMonth = await rpcAs(users[0], 'monthly_report', [w, `${month}-01`]);
  assert.equal(await trend.last().locator('td').first().innerText(), formatIDR(thisMonth.income));
  assert.equal(await trend.last().locator('td').last().innerText(), formatIDR(thisMonth.net_spending));
  for (const text of (await trend.allInnerTexts()).slice(0, 5)) assert.match(text, /No entries\s+No entries/);
  await page.getByRole('img', { name: /Monthly income and spending/ }).waitFor();
  // The exact table may scroll inside its own container (data-table reflow exception); nothing else may be wider than the page.
  const wide = await page.evaluate(() => [...document.querySelectorAll('body *')].filter(e => !e.closest('.trend-table-scroll, [data-sonner-toaster]') && e.getBoundingClientRect().right > document.documentElement.clientWidth + 0.5)
    .map(e => `${e.tagName}.${e.className}`.slice(0, 80)).slice(0, 5));
  assert.deepEqual(wide, [], 'Budgets reflow at 320px');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true, 'Budgets page has no sideways scroll at 320px');
  await tabLabelsFit('Mobile tab labels fit without overlapping at 320px');
  assert.match(await page.locator('.summary-hero').innerText(), /Over budget by\s+Rp50\.000/);
  await page.waitForFunction(() => document.getAnimations().every(animation => animation.playState !== 'running'));
  await page.screenshot({ path: 'test-results/budgets-320.png', fullPage: true });
  // An archived category keeps its plan read-only; the shared monitor has no budgets page.
  await rpcAs(users[0], 'save_financial_record', [w, randomUUID(), 'category', JSON.stringify({ id: makan.id, name: 'Makan', kind: 'expense', archived: true }), 1]);
  await page.reload();
  assert.match(await row('Makan').innerText(), /Archived[\s\S]*Over budget by Rp50\.000[\s\S]*Read-only/);
  assert.equal(await page.getByRole('button', { name: /budget for Makan/ }).count(), 0);
  await page.goto(`${origin}/w/${shared}/budgets?month=${month}`);
  await page.waitForURL(`${origin}/w/${shared}?month=${month}`);
  // C3: a refund against one expense is capped by what is left, lowers net spending and is not income.
  const cash = seed.postings[0].account_id;
  const shoes = await rpcAs(users[0], 'save_transaction', [w, randomUUID(), JSON.stringify({ kind: 'expense', amount: '300000', account_id: cash, economic_date: today, description: 'Sepatu' }), 0]);
  const reportBefore = await rpcAs(users[0], 'monthly_report', [w, `${month}-01`]);
  await page.goto(`${origin}/w/${w}/transactions?month=${month}`);
  await page.getByRole('button', { name: /^Edit Sepatu, / }).click();
  await page.getByRole('dialog').locator('summary').filter({ hasText: 'More' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Record refund', exact: true }).click();
  await page.getByRole('dialog').getByText('Up to Rp300.000 left to refund (Rp0 of Rp300.000 refunded so far).', { exact: true }).waitFor();
  await page.getByLabel('Refund amount', { exact: true }).fill('400.000');
  await page.getByRole('dialog').getByRole('button', { name: 'Save refund', exact: true }).click();
  await page.getByRole('dialog').getByText(/can’t be more than what’s left to refund/).waitFor();
  await page.getByLabel('Refund amount', { exact: true }).fill('100.000');
  await closesWithToast(() => page.getByRole('dialog').getByRole('button', { name: 'Save refund', exact: true }).click(), /Refund saved/);
  const reportAfter = await rpcAs(users[0], 'monthly_report', [w, `${month}-01`]);
  assert.equal(reportAfter.income, reportBefore.income, 'A refund is not income');
  assert.equal(BigInt(reportAfter.net_spending), BigInt(reportBefore.net_spending) - 100000n, 'A refund lowers net spending exactly');
  await page.getByRole('button', { name: /^Open Uncategorized, \+Rp100\.000, / }).click();
  await page.getByRole('heading', { name: 'Refund', exact: true }).waitFor(); // a tap shows the entry; removing stays a separate step
  await page.getByRole('dialog').getByRole('button', { name: 'Remove this transaction', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Back', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).last().click();
  // D11: the edit dialog shows who changed what and when, in sentences.
  await rpcAs(users[0], 'save_transaction', [w, randomUUID(), JSON.stringify({ id: shoes.id, kind: 'expense', amount: '320000', account_id: cash, economic_date: today, description: 'Sepatu' }), 1]);
  await page.reload();
  await page.getByRole('button', { name: /^Edit Sepatu, / }).click();
  await page.getByRole('dialog').locator('summary').filter({ hasText: 'More' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Show history', exact: true }).click();
  const historyText = await page.getByRole('dialog').locator('.record-history ol').innerText();
  assert.match(historyText, /You · \d{1,2} \w{3} \d{4}, \d{2}:\d{2} WIB[\s\S]*Added expense Rp300\.000[\s\S]*Amount Rp300\.000 → Rp320\.000/);
  assert.doesNotMatch(historyText, /[{}]|fixture\.invalid|[0-9a-f]{8}-[0-9a-f]{4}-/, 'No raw JSON, emails or IDs');
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
  // C5: reconcile records the exact signed difference as a correction dated today; a match records nothing.
  const balanceOf = async () => (await rpcAs(users[0], 'read_workspace', [w])).accounts.find(a => a.id === cash).balance;
  const recorded = BigInt(await balanceOf());
  const reportUncorrected = await rpcAs(users[0], 'monthly_report', [w, `${month}-01`]);
  await page.goto(`${origin}/w/${w}/accounts`);
  await page.getByRole('button', { name: 'Edit Fixture Cash', exact: true }).click();
  await page.getByRole('dialog').locator('summary').filter({ hasText: 'More' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Correct balance', exact: true }).click();
  await page.getByLabel('Real balance', { exact: true }).fill(recorded.toString());
  await page.getByRole('dialog').getByText('It matches the recorded balance. Nothing to record.', { exact: true }).waitFor();
  assert.equal(await page.getByRole('dialog').getByRole('button', { name: 'Record correction', exact: true }).isDisabled(), true, 'Zero difference records nothing');
  // Phone number pads have no minus key, so an overdrawn balance is one button away.
  await page.getByRole('button', { name: 'Make it negative', exact: true }).click();
  assert.equal(await page.getByLabel('Real balance', { exact: true }).inputValue(), `−${formatIDR(recorded.toString())}`);
  await page.getByRole('button', { name: 'Make it positive', exact: true }).click();
  await page.getByLabel('Real balance', { exact: true }).fill((recorded - 12345n).toString());
  await page.getByRole('dialog').getByText(/^Difference −Rp12\.345\. Recorded as a correction dated today/).waitFor();
  await page.getByLabel('Reason', { exact: true }).fill('Bank fee');
  await closesWithToast(() => page.getByRole('dialog').getByRole('button', { name: 'Record correction', exact: true }).click(), /Balance corrected/);
  assert.equal(BigInt(await balanceOf()), recorded - 12345n);
  // A correction that was saved but never answered is confirmed by the retry, not reported as someone else's change.
  await page.getByRole('button', { name: 'Edit Fixture Savings', exact: true }).click();
  await page.getByRole('dialog').locator('summary').filter({ hasText: 'More' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Correct balance', exact: true }).click();
  await page.getByLabel('Real balance', { exact: true }).fill('200.500');
  await page.getByLabel('Reason', { exact: true }).fill('Interest');
  loseNextSave = true;
  await page.getByRole('dialog').getByRole('button', { name: 'Record correction', exact: true }).click();
  await closesWithToast(() => page.getByRole('button', { name: 'Try saving again' }).click(), /Balance corrected/);
  assert.equal((await rpcAs(users[0], 'read_workspace', [w])).accounts.find(a => a.name === 'Fixture Savings').balance, '200500', 'Recorded once');
  const reportCorrected = await rpcAs(users[0], 'monthly_report', [w, `${month}-01`]);
  assert.deepEqual([reportCorrected.income, reportCorrected.net_spending], [reportUncorrected.income, reportUncorrected.net_spending], 'A correction is neither income nor spending');
  // M08: a goal sets money aside without spending; reserve and release are capped; a later expense shows underfunding; archive releases.
  await page.setViewportSize({ width: 320, height: 800 });
  const tabungan = await rpcAs(users[0], 'save_financial_record', [w, randomUUID(), 'account', JSON.stringify({ name: 'Tabungan', kind: 'savings', opening_date: today, opening_balance: '200000' }), 0]);
  const reportNoGoal = await rpcAs(users[0], 'monthly_report', [w, `${month}-01`]);
  await page.goto(`${origin}/w/${w}/goals`);
  await page.getByRole('heading', { name: 'No goals yet', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Add goal', exact: true }).click();
  await page.getByLabel('Goal name', { exact: true }).fill('Dana darurat');
  await page.getByLabel('Target', { exact: true }).fill('1.000.000');
  await save(/Goal added/);
  const goalRow = page.locator('.goal-row').filter({ hasText: 'Dana darurat' });
  await page.getByRole('button', { name: 'Set aside for Dana darurat', exact: true }).click();
  await page.getByLabel('Amount to set aside', { exact: true }).fill('250.000');
  await page.getByRole('dialog').getByRole('radio', { name: 'Tabungan · Rp200.000 free', exact: true }).check();
  await page.getByRole('dialog').getByRole('button', { name: 'Set aside', exact: true }).click();
  await page.getByRole('dialog').getByText(/^Not enough unreserved money in this account/).waitFor();
  await page.getByLabel('Amount to set aside', { exact: true }).fill('150.000');
  await closesWithToast(() => page.getByRole('dialog').getByRole('button', { name: 'Set aside', exact: true }).click(), /Set aside/);
  await goalRow.getByText('In Tabungan Rp150.000', { exact: true }).waitFor();
  assert.match(await goalRow.innerText(), /Rp150\.000 of Rp1\.000\.000 · 15%[\s\S]*Rp850\.000 to go/);
  const reportGoal = await rpcAs(users[0], 'monthly_report', [w, `${month}-01`]);
  for (const key of ['income', 'gross_expenses', 'net_spending', 'closing_cash']) assert.equal(reportGoal[key], reportNoGoal[key], `Setting aside changes no ${key}`);
  await page.getByRole('button', { name: 'Release from Dana darurat', exact: true }).click();
  await page.getByLabel('Amount to release', { exact: true }).fill('200.000');
  await page.getByRole('dialog').getByRole('button', { name: 'Release', exact: true }).click();
  await page.getByRole('dialog').getByText('That’s more than this goal holds in this account.', { exact: true }).waitFor();
  await page.getByLabel('Amount to release', { exact: true }).fill('50.000');
  await closesWithToast(() => page.getByRole('dialog').getByRole('button', { name: 'Release', exact: true }).click(), /Released/);
  await goalRow.getByText('In Tabungan Rp100.000', { exact: true }).waitFor();
  // A later expense leaves less in the account than is set aside: underfunded, progress unchanged, nothing reassigned.
  await rpcAs(users[0], 'save_transaction', [w, randomUUID(), JSON.stringify({ kind: 'expense', amount: '150000', account_id: tabungan.id, economic_date: today }), 0]);
  await page.reload();
  await page.getByText(/^Not enough money: Tabungan holds Rp50\.000 less than is set aside in it/).waitFor();
  assert.match(await goalRow.innerText(), /Rp100\.000 of Rp1\.000\.000 · 10%[\s\S]*Not enough money in Tabungan/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true, 'Goals reflow at 320px');
  await tabLabelsFit('Mobile tab labels fit at 320px');
  const mobileNav = page.getByRole('navigation', { name: 'Mobile navigation', exact: true });
  assert.deepEqual(await mobileNav.getByRole('link').allInnerTexts(), ['Overview', 'Transactions', 'Budgets', 'Accounts']);
  assert.equal(await mobileNav.getByRole('link', { name: 'Budgets', exact: true }).getAttribute('aria-current'), 'true', 'Goals live under the Budgets tab on phones');
  const planTabs = page.getByRole('navigation', { name: 'Budgets and goals', exact: true });
  assert.equal(await planTabs.getByRole('link', { name: 'Goals', exact: true }).getAttribute('aria-current'), 'page');
  await planTabs.getByRole('link', { name: 'Budgets', exact: true }).click();
  await page.getByRole('heading', { name: 'Budgets', exact: true }).waitFor();
  await page.getByRole('navigation', { name: 'Budgets and goals', exact: true }).getByRole('link', { name: 'Goals', exact: true }).click();
  await page.getByRole('heading', { name: 'Goals', exact: true, level: 1 }).waitFor();
  await page.waitForFunction(() => document.getAnimations().every(animation => animation.playState !== 'running'));
  await page.screenshot({ path: 'test-results/goals-320.png', fullPage: true });
  // Archive releases everything in one step; renaming the archived goal keeps it archived (N1); restoring sets nothing aside.
  await page.getByRole('button', { name: 'Dana darurat. Edit goal', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Archive goal', exact: true }).click();
  await page.getByRole('dialog').getByText(/The Rp100\.000 set aside for it is released in the same step/).waitFor();
  await closesWithToast(() => page.getByRole('dialog').last().getByRole('button', { name: 'Archive goal', exact: true }).click(), /Goal archived/);
  await page.getByRole('heading', { name: 'Archived goals', exact: true }).waitFor();
  assert.equal(await page.getByText(/^Not enough money:/).count(), 0, 'Releasing clears the shortfall');
  await page.getByRole('button', { name: 'Dana darurat, archived. Edit goal', exact: true }).click();
  await page.getByLabel('Goal name', { exact: true }).fill('Dana darurat lama');
  await save(/Goal updated/);
  await page.getByRole('button', { name: 'Dana darurat lama, archived. Edit goal', exact: true }).click();
  await page.getByRole('dialog').getByRole('switch', { name: 'Archive this goal', exact: true }).uncheck();
  await save(/Goal restored/);
  await page.getByRole('button', { name: 'Set aside for Dana darurat lama', exact: true }).waitFor();
  assert.match(await page.locator('.goal-row').filter({ hasText: 'Dana darurat lama' }).innerText(), /Rp0 of Rp1\.000\.000 · 0%/);
  await page.setViewportSize({ width: 1280, height: 900 });
  // D9: the CSV is the whole personal ledger with exact integer amounts, never cached, named only by date; others get nothing.
  await page.goto(`${origin}/w/${w}/transactions?month=${month}`);
  await page.getByRole('button', { name: /^Account: / }).click();
  assert.equal(await page.getByRole('menuitem', { name: 'Change password', exact: true }).getAttribute('href'), '/auth/reset');
  const exportUrl = await page.getByRole('menuitem', { name: 'Export all transactions (CSV)', exact: true }).getAttribute('href');
  await page.keyboard.press('Escape');
  const exported = await contexts[0].request.get(`${origin}${exportUrl}`, { maxRedirects: 0 });
  assert.equal(exported.status(), 200);
  assert.equal(exported.headers()['cache-control'], 'private, no-store');
  assert.equal(exported.headers()['content-type'], 'text/csv; charset=utf-8');
  assert.equal(exported.headers()['content-disposition'], `attachment; filename="finance-planner-transactions-${today}.csv"`);
  const csv = (await exported.text()).replace(/^\uFEFF/, '');
  const ledgerRows = (await rpcAs(users[0], 'read_transactions', [w, '0001-01-01', '9999-12-31', null, null, 200]));
  assert.equal(csv.trimEnd().split('\r\n').length - 1, ledgerRows.length, 'One CSV row per transaction, removed ones included');
  const csvLines = csv.split('\r\n');
  assert.ok(csvLines.includes(`${today},Expense,150000,Tabungan,,Uncategorized,,Active`), 'An uncategorized expense exports its fallback category');
  assert.ok(csvLines.some(l => /^\d{4}-\d{2}-\d{2},Correction,-12345,Fixture Cash,,,Bank fee,Active$/.test(l)), 'A signed correction stays exact');
  assert.doesNotMatch(csv, /fixture\.invalid|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-/, 'No emails or IDs');
  assert.equal((await contexts[1].request.get(`${origin}${exportUrl}`, { maxRedirects: 0 })).status(), 404, 'Another identity cannot export this workspace');
  assert.equal((await contexts[0].request.get(`${origin}/w/${shared}/transactions/export`, { maxRedirects: 0 })).status(), 404, 'The shared monitor has no ledger export');
  // E2: the dark theme follows the device setting; surfaces, amounts and chart hues resolve to the dark tokens.
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto(`${origin}/w/${w}?month=${month}`);
  assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(11, 22, 32)');
  assert.equal(await page.locator('.summary-hero').evaluate(e => getComputedStyle(e).backgroundColor), 'rgb(31, 59, 82)');
  assert.equal(await page.locator('.summary .stat-amount.out').evaluate(e => getComputedStyle(e).color), 'rgb(255, 143, 128)', 'Spending is red');
  assert.equal(await page.locator('path.recharts-sector').first().evaluate(p => getComputedStyle(p).fill), 'rgb(79, 179, 236)', 'Chart slices take the dark hues');
  assert.equal(await page.locator('.live-category-table .swatch').first().evaluate(e => getComputedStyle(e).backgroundColor), 'rgb(79, 179, 236)', 'The exact table keys match');
  await page.waitForFunction(() => document.getAnimations().every(animation => animation.playState !== 'running'));
  await page.screenshot({ path: 'test-results/overview-dark.png', fullPage: true });
  await page.goto(`${origin}/w/${w}/budgets?month=${month}`);
  assert.equal(await page.locator('.recharts-line-curve').first().evaluate(p => getComputedStyle(p).stroke), 'rgb(95, 211, 154)', 'Trend income line takes the dark green');
  await page.screenshot({ path: 'test-results/budgets-dark.png', fullPage: true });
  await page.goto(`${origin}/w/${w}/goals`);
  await page.screenshot({ path: 'test-results/goals-dark.png', fullPage: true });
  await page.emulateMedia({ colorScheme: 'light' });
  // D10: a new workspace walks through first account (today's balance) → starter categories → first expense, then the checklist goes.
  const fresh = await openPage(contexts[1]); fresh.on('pageerror', e => errors.push(e.message));
  const w1 = await rpcAs(users[1], 'ensure_personal_workspace');
  await fresh.goto(`${origin}/w/${w1}`);
  await fresh.getByRole('heading', { name: 'Get started', exact: true }).waitFor();
  assert.match(await fresh.locator('.first-run-steps:visible').innerText(), /Add your first account · Next[\s\S]*Add categories · After step 1[\s\S]*Record your first expense · After step 2/);
  await fresh.getByRole('button', { name: 'Add first account', exact: true }).click();
  await fresh.getByLabel('Account name', { exact: true }).fill('Dompet');
  assert.equal(await fresh.getByLabel('Opening date', { exact: true }).inputValue(), today, 'The first balance is today’s');
  await fresh.getByLabel('Opening balance', { exact: false }).fill('500.000');
  await fresh.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click();
  await fresh.getByRole('button', { name: 'Add starter categories', exact: true }).click();
  await fresh.getByRole('button', { name: 'Add first expense', exact: true }).waitFor();
  assert.deepEqual((await rpcAs(users[1], 'read_workspace', [w1])).categories.filter(c => !c.is_system).map(c => `${c.name}:${c.kind}`).sort(),
    ['Bills:expense', 'Food:expense', 'Health:expense', 'Salary:income', 'Shopping:expense', 'Transport:expense']);
  await fresh.getByRole('button', { name: 'Add first expense', exact: true }).click();
  await fresh.getByLabel('Amount', { exact: true }).fill('25.000');
  await fresh.getByRole('dialog').getByRole('radio', { name: 'Food', exact: true }).check();
  await fresh.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click();
  await fresh.getByRole('heading', { name: 'Get started', exact: true }).waitFor({ state: 'detached' });
  await fresh.locator('.summary-hero .hero-amount:visible').filter({ hasText: /^Rp475\.000$/ }).waitFor();
  await fresh.close();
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
  assert.deepEqual([...cspReports], [], 'The report-only policy would block nothing the app uses');
  assert.deepEqual(errors, []);
  console.log('PASS local browser: id-ID Rp/dot input identical to display and caret editing, empty income category recovery/selection with retained draft, account/category creation, expense default, validation/draft, committed-lost retry across blur/access failure, concealed portals, conflict, income, transfer, edit/date/void, month empty state, 320px reflow, identity-change draft clearing, two isolated identities, private denial, read-only shared monitor with partner visibility toggle, account rename/archive (Rp0 rule) and category archive leaving pickers, account history with running balance, notes search kept out of URLs (cookie attributes, paging, month change, cleared on sign-out), budgets (set/conflict/Rp0/clear/over-plan text/archived read-only/overview summary), six-month income vs net spending table, capped refund lowering net spending, reconcile correction (exact, zero records nothing), transaction history in sentences, goals (set aside/release caps, report unchanged, underfunding, atomic archive release, archived rename keeps archive, restore, 320px), CSV export (exact amounts, no-store, date-only filename, other identity and shared refused), first run (account at today’s balance, starter categories, first expense, checklist gone), dark theme tokens and chart hues, and sample routes closed in production. Real SQL/RLS; fixture Auth adapter only.');
} catch (error) {
  // Shows the reason and the line on the GitHub run summary; fixture data only.
  if (process.env.GITHUB_ACTIONS) console.log(`::error::${error.message.split('\n')[0]} (${error.stack.match(/transactions\.mjs:\d+/)?.[0]})`);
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

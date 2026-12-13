import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';

// SHARED_VISIBILITY.md §7 fixture and §8 database assertions, under the real authenticated role.
test('shared monitor view shows only visible accounts; shared stays read-only; split income is atomic', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`create role anon; create role authenticated; create schema auth;
    create table auth.users(id uuid primary key,email_confirmed_at timestamptz);
    create function auth.uid() returns uuid language sql stable as
      $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    grant usage on schema auth to authenticated,anon;
    grant execute on function auth.uid() to authenticated,anon;`);
  const folder = new URL('../../supabase/migrations/', import.meta.url);
  for (const file of (await readdir(folder)).filter(f => f.endsWith('.sql')).sort())
    await db.exec(await readFile(new URL(file, folder), 'utf8'));
  const q = async (sql, args = []) => (await db.query(sql, args)).rows;
  const rpc = async (name, args = []) => (await q(`select public.${name}(${args.map((_, i) => `$${i + 1}`).join(',')}) result`, args))[0].result;
  const as = async id => { await db.exec('reset role; set role authenticated'); await q("select set_config('request.jwt.claim.sub',$1,false)", [id]); };
  const admin = () => db.exec('reset role');
  const denied = (fn, code = '42501') => assert.rejects(fn, e => e.code === code, `expected ${code}`);
  const ops = [];
  const op = () => { const id = randomUUID(); ops.push(id); return id; };
  const record = (w, entity, data, version = 0) => rpc('save_financial_record', [w, op(), entity, JSON.stringify(data), version]);
  const tx = (w, data) => rpc('save_transaction', [w, op(), JSON.stringify(data), 0]);
  const split = (w, data, id = op()) => rpc('save_split_income', [w, id, JSON.stringify(data)]);
  const view = (w, month = '2026-12-01') => rpc('read_shared_view', [w, month]);
  const account = (name, visible, opening = '0') => ({ name, kind: 'cash', opening_date: '2026-12-01', opening_balance: opening, visible_to_partner: visible });

  const [cuthbert, valen, stranger] = Array.from({ length: 3 }, () => randomUUID());
  await q('insert into auth.users values ($1,now()),($2,now()),($3,now())', [cuthbert, valen, stranger]);

  // Cuthbert's personal workspace, §7.
  await as(cuthbert);
  const wc = await rpc('ensure_personal_workspace');
  const tabungan = await record(wc, 'account', account('Tabungan', false));
  const harian = await record(wc, 'account', account('Dompet Harian', true));
  assert.equal(tabungan.visible_to_partner, false); assert.equal(harian.visible_to_partner, true);
  const gaji = await record(wc, 'category', { name: 'Gaji', kind: 'income' });
  const makan = await record(wc, 'category', { name: 'Makan', kind: 'expense' });
  const transport = await record(wc, 'category', { name: 'Transport', kind: 'expense' });
  const hadiah = await record(wc, 'category', { name: 'Hadiah', kind: 'expense' });
  const salary = { economic_date: '2026-12-01', category_id: gaji.id, description: 'Gaji Desember', total: '7400000',
    parts: [{ id: randomUUID(), account_id: tabungan.id, amount: '4000000' }, { id: randomUUID(), account_id: harian.id, amount: '3400000' }] };
  const salaryOp = op();
  const parts = await split(wc, salary, salaryOp);
  const meal = await tx(wc, { kind: 'expense', amount: '50000', economic_date: '2026-12-02', account_id: harian.id, category_id: makan.id });
  await tx(wc, { kind: 'expense', amount: '20000', economic_date: '2026-12-05', account_id: harian.id, category_id: transport.id });
  await tx(wc, { kind: 'expense', amount: '600000', economic_date: '2026-12-06', account_id: tabungan.id, category_id: hadiah.id });
  await tx(wc, { kind: 'transfer', amount: '100000', economic_date: '2026-12-07', account_id: tabungan.id, destination_account_id: harian.id });
  await tx(wc, { kind: 'refund', amount: '10000', economic_date: '2026-12-08', account_id: harian.id, original_expense_id: meal.id });
  const shared = await rpc('create_shared_workspace');

  // Valen's personal workspace, §7.
  await as(valen);
  const wv = await rpc('ensure_personal_workspace');
  const harianV = await record(wv, 'account', account('Harian V', true, '1000000'));
  const rahasia = await record(wv, 'account', account('Rahasia', false));
  const makanV = await record(wv, 'category', { name: 'makan', kind: 'expense' });
  const bonus = await record(wv, 'category', { name: 'Bonus', kind: 'income' });
  await tx(wv, { kind: 'expense', amount: '200000', economic_date: '2026-12-03', account_id: harianV.id, category_id: makanV.id });
  await tx(wv, { kind: 'income', amount: '5000000', economic_date: '2026-12-04', account_id: rahasia.id, category_id: bonus.id });

  await t.test('split income: N income rows, retry returns the same result, totals must match', async () => {
    await as(cuthbert);
    assert.equal(parts.length, 2);
    assert.deepEqual(parts.map(p => [p.id, p.amount, p.kind, p.account_id]),
      [[salary.parts[0].id, '4000000', 'income', tabungan.id], [salary.parts[1].id, '3400000', 'income', harian.id]]);
    assert.deepEqual(await split(wc, salary, salaryOp), parts, 'retry with same operation returns previous result');
    await denied(() => split(wc, { ...salary, description: 'changed' }, salaryOp), '40001');
    assert.equal((await q("select count(*)::int n from ledger.transactions where workspace_id=$1 and kind='income'", [wc]))[0].n, 2);
    assert.equal((await q('select count(*)::int n from ledger.audit_events where operation_id=$1', [salaryOp]))[0].n, 2, 'audit per transaction');
    const fresh = () => salary.parts.map(p => ({ ...p, id: randomUUID() }));
    const invalid = [
      { total: '7400001', parts: fresh() },                                                  // sum differs
      { parts: fresh().slice(0, 1), total: '4000000' },                                     // one part
      { parts: [...fresh(), ...fresh(), ...fresh()].slice(0, 6), total: '22200000' },       // six parts
      { parts: fresh().map(p => ({ ...p, account_id: harian.id })) },                       // same account twice
      { parts: [fresh()[0], { ...fresh()[1], account_id: harianV.id }] },                   // partner's account
      { parts: [fresh()[0], { ...fresh()[1], amount: '3400000.5' }] },                      // not whole rupiah
      { parts: [fresh()[0], { ...fresh()[1], amount: '0' }], total: '4000000' },            // zero part
      { category_id: makan.id, parts: fresh() },                                            // expense category
      { economic_date: '2026-11-30', parts: fresh() },                                      // before account opening
      { economic_date: '2999-01-01', parts: fresh() },                                      // future
    ];
    for (const change of invalid) await assert.rejects(() => split(wc, { ...salary, ...change }));
    assert.equal((await q("select count(*)::int n from ledger.transactions where workspace_id=$1 and kind='income'", [wc]))[0].n, 2,
      'an invalid part leaves zero rows');
    assert.equal((await q('select count(*)::int n from ledger.mutation_operations where result is null'))[0].n, 0);
  });

  await t.test('personal reports still count every account (SV8)', async () => {
    await as(cuthbert);
    const report = await rpc('monthly_report', [wc, '2026-12-01']);
    assert.deepEqual([report.income, report.net_spending, report.closing_cash], ['7400000', '660000', '6740000']);
  });

  let invite;
  await t.test('invitations still work after shared became read-only', async () => {
    await as(cuthbert); invite = await rpc('invite_member', [shared, valen]);
    await as(valen); assert.equal(await rpc('accept_invite', [invite]), shared);
  });

  const expected = {
    closing_balance: ['3440000', '800000', '4240000'], income: ['3400000', '0', '3400000'], top_up: ['100000', '0', '100000'],
    gross_expenses: ['70000', '200000', '270000'], refunds: ['10000', '0', '10000'], net_spending: ['60000', '200000', '260000'],
  };
  const forbidden = ['Tabungan', 'Hadiah', 'Rahasia', 'Bonus', '600000', '3300000', '4000000', '7400000', '5000000',
    tabungan.id, rahasia.id, wc, wv, salaryOp];

  await t.test('§7 monitor values are exact for both members and combined; nothing private leaks', async () => {
    for (const [viewer, self] of [[valen, 'valen'], [cuthbert, 'cuthbert']]) {
      await as(viewer);
      const result = await view(shared);
      const text = JSON.stringify(result);
      for (const value of [...forbidden, ...ops]) assert.ok(!text.includes(value), `response must not contain ${value}`);
      assert.equal(result.members.length, 2);
      assert.equal(result.members[0].is_self, true, 'viewer first');
      const byName = Object.fromEntries(result.members.map(m => [m.accounts[0].name, m]));
      const c = byName['Dompet Harian'], v = byName['Harian V'];
      assert.equal(c.is_self, self === 'cuthbert');
      for (const [key, [cv, vv, combined]] of Object.entries(expected)) {
        assert.equal(c.totals[key], cv, `cuthbert ${key}`); assert.equal(v.totals[key], vv, `valen ${key}`);
        assert.equal(result.combined[key], combined, `combined ${key}`);
      }
      assert.deepEqual(result.combined.categories.map(x => [x.name.toLowerCase(), x.amount]), [['makan', '240000'], ['transport', '20000']]);
      assert.equal(result.combined.categories.reduce((n, x) => n + BigInt(x.amount), 0n), BigInt(result.combined.net_spending));
      assert.deepEqual(c.accounts.map(a => [a.name, a.opening_balance, a.opening_date, a.closing_balance]), [['Dompet Harian', '0', '2026-12-01', '3440000']]);
      assert.deepEqual(c.transactions.map(x => [x.economic_date, x.type, x.amount]), [
        ['2026-12-08', 'refund', '10000'], ['2026-12-07', 'top_up', '100000'], ['2026-12-05', 'expense', '20000'],
        ['2026-12-02', 'expense', '50000'], ['2026-12-01', 'income', '3400000']]);
      assert.equal(c.transactions.find(x => x.type === 'refund').category, 'Makan');
      assert.equal(c.transactions.find(x => x.type === 'top_up').account, 'Dompet Harian');
    }
  });

  await t.test('transfer labels: move out and internal between two visible accounts (SV6)', async () => {
    await as(cuthbert);
    const second = await record(wc, 'account', account('Jajan', true));
    await tx(wc, { kind: 'transfer', amount: '5000', economic_date: '2026-12-09', account_id: harian.id, destination_account_id: second.id });
    await tx(wc, { kind: 'transfer', amount: '7000', economic_date: '2026-12-10', account_id: harian.id, destination_account_id: tabungan.id });
    const me = (await view(shared)).members.find(m => m.is_self);
    assert.equal(me.totals.move_out, '7000'); assert.equal(me.totals.top_up, '100000');
    assert.equal(me.totals.closing_balance, '3433000', 'internal moves keep the visible total');
    const internal = me.transactions.find(x => x.type === 'internal');
    assert.deepEqual([internal.account, internal.to_account], ['Dompet Harian', 'Jajan']);
    assert.ok(!JSON.stringify(me).includes('Tabungan'));
  });

  await t.test('unflagging hides the whole history immediately; reflagging restores it (SV7)', async () => {
    await as(cuthbert);
    const current = (await rpc('read_workspace', [wc])).accounts.find(a => a.id === harian.id);
    const hidden = await record(wc, 'account', { ...account('Dompet Harian', false), id: harian.id }, Number(current.version));
    assert.equal(hidden.visible_to_partner, false);
    const audit = await rpc('read_audit', [wc, '0']);
    assert.ok(audit.some(a => a.entity_id === harian.id && a.before_value?.visible_to_partner === true && a.after_value.visible_to_partner === false));
    await as(valen);
    const partner = (await view(shared)).members.find(m => !m.is_self);
    assert.ok(!partner.accounts.some(a => a.name === 'Dompet Harian'));
    assert.ok(!JSON.stringify(partner).includes('3400000'));
    await as(cuthbert);
    await record(wc, 'account', { ...account('Dompet Harian', true), id: harian.id }, Number(hidden.version));
    await as(valen);
    assert.ok((await view(shared)).members.find(m => !m.is_self).transactions.some(x => x.amount === '3400000'));
  });

  await t.test('access: stranger, personal workspace IDs and anonymous are denied', async () => {
    await as(stranger); await rpc('ensure_personal_workspace');
    await denied(() => view(shared));
    await as(valen);
    await denied(() => view(wc), '42501');      // partner's personal workspace
    await denied(() => view(wv), '42501');      // own personal workspace is not a shared view
    await denied(() => view(shared, '2026-12-02'), '22023');
    await denied(() => rpc('read_workspace', [wc]));
    await db.exec("reset role; set role anon");
    await denied(() => view(shared));
  });

  await t.test('every financial write RPC rejects the shared workspace (SV2)', async () => {
    await admin();
    const [legacy] = await q(`insert into ledger.accounts(workspace_id,name,kind,opening_date,opening_balance)
      values($1,'Legacy shared','cash','2026-12-01',500000) returning id`, [shared]);
    const [goal] = await q(`insert into ledger.savings_goals(workspace_id,name,target_amount) values($1,'Legacy goal',1000) returning id`, [shared]);
    for (const who of [cuthbert, valen]) {
      await as(who);
      await denied(() => record(shared, 'account', account('New shared', false)));
      await denied(() => record(shared, 'category', { name: 'Shared cat', kind: 'expense' }));
      await denied(() => tx(shared, { amount: '1000', economic_date: '2026-12-02', account_id: legacy.id }));
      await denied(() => rpc('void_transaction', [shared, op(), legacy.id, 1, 'probe']));
      await denied(() => rpc('allocate_goal', [shared, op(), goal.id, legacy.id, 'reserve', '1']));
      await denied(() => rpc('archive_goal', [shared, op(), goal.id, 1, true]));
      await denied(() => split(shared, { ...salary, parts: salary.parts.map(p => ({ ...p, id: randomUUID(), account_id: legacy.id })) }));
    }
    await admin();
    assert.equal((await q('select count(*)::int n from ledger.accounts where workspace_id=$1', [shared]))[0].n, 1, 'legacy rows kept (SV11)');
    await as(valen);
    assert.ok(!JSON.stringify(await view(shared)).includes('Legacy'), 'legacy shared rows are not read by the monitor view');
  });

  await t.test('trigger rejects visible_to_partner on a shared-workspace account', async () => {
    await admin();
    await assert.rejects(() => q(`insert into ledger.accounts(workspace_id,name,kind,opening_date,opening_balance,visible_to_partner)
      values($1,'Bad','cash','2026-12-01',0,true)`, [shared]), e => e.code === '23514');
    await assert.rejects(() => q('update ledger.accounts set visible_to_partner=true where workspace_id=$1', [shared]), e => e.code === '23514');
  });

  await t.test('revocation closes access both ways immediately (SV3)', async () => {
    await admin();
    await q('update ledger.workspace_members set revoked_at=now() where workspace_id=$1 and user_id=$2', [shared, valen]);
    await as(valen); await denied(() => view(shared));
    await as(cuthbert);
    const result = await view(shared);
    assert.equal(result.members.length, 1); assert.equal(result.members[0].is_self, true);
    assert.ok(!JSON.stringify(result).includes('Harian V'));
    assert.equal(result.combined.closing_balance, result.members[0].totals.closing_balance);
  });
});

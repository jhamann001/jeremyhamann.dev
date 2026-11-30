// Checks the workflow simulations' data: the player can run every scenario, and the sample data obeys the
// production workflow's rules. Run with `node --test site/test/workflows.test.mjs` (Node 22.18+ loads the .ts files directly).
// The site build runs the same validator, so CI refuses data the player can't run.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { billing } from '../src/data/workflows/billing.ts';
import { closeout } from '../src/data/workflows/closeout.ts';
import { crm } from '../src/data/workflows/crm.ts';
import { formadv } from '../src/data/workflows/formadv.ts';
import { funding } from '../src/data/workflows/funding.ts';
import { validateWorkflow } from '../src/data/workflows/model.ts';
import { withdrawals } from '../src/data/workflows/withdrawals.ts';

const clone = (v) => structuredClone(v);
const minutes = (t) => {
  const [, h, m, ap] = /(\d+):(\d+)\s*(AM|PM)/i.exec(t);
  return ((Number(h) % 12) + (ap.toUpperCase() === 'PM' ? 12 : 0)) * 60 + Number(m);
};
const runs = withdrawals.scenarios.flatMap((s) => s.runs.map((run, i) => ({ id: `${s.id} run ${i + 1}`, run })));
const tasks = runs.filter(({ run }) => run.result.kind === 'task').map(({ id, run }) => ({ id, task: run.result.task }));

test('every scenario can run in the player', () => {
  assert.deepEqual(validateWorkflow(withdrawals), []);
});

test('the validator catches data the player cannot run', () => {
  const missing = clone(withdrawals);
  delete missing.scenarios[0].runs[0].steps.mark;
  assert.match(validateWorkflow(missing).join('\n'), /no data for step "mark"/);

  const afterFail = clone(withdrawals);
  afterFail.scenarios.find((s) => s.id === 'error').runs[0].steps.mark[0] = 'done';
  assert.match(validateWorkflow(afterFail).join('\n'), /runs after a failed step/);

  const heldLast = clone(withdrawals);
  heldLast.scenarios.find((s) => s.id === 'held').runs.pop();
  assert.match(validateWorkflow(heldLast).join('\n'), /held run needs a next run/);

  const retryLast = clone(crm);
  retryLast.scenarios.find((s) => s.id === 'breach').runs.pop();
  assert.match(validateWorkflow(retryLast).join('\n'), /run with a next button needs a next run/);

  const shortRow = clone(formadv);
  shortRow.scenarios[0].runs[0].result.blocks[1].tabs[0].rows[0].pop();
  assert.match(validateWorkflow(shortRow).join('\n'), /2 cells for 3 columns/);
});

test('task subjects follow the production format', () => {
  for (const { id, task } of tasks) {
    assert.match(task.subject, /^Verify withdrawal request: [^,]+, \$[\d,]+\.\d{2} from .+ [0-9A-Z]{8}$/, id);
  }
});

test('$50,000 and up is High priority, everything else Normal', () => {
  for (const { id, task } of tasks) {
    const amount = Number(/\$([\d,]+\.\d{2})/.exec(task.subject)[1].replace(/,/g, ''));
    assert.equal(task.priority, amount >= 50_000 ? 'High' : 'Normal', id);
  }
});

test('a task never shows more than the last four of the destination account', () => {
  for (const { id, task } of tasks) {
    const to = task.lines.map(([line]) => line).find((line) => line.startsWith('To: '));
    assert.ok(to, `${id}: no To line`);
    assert.doesNotMatch(to, /\d{5,}/, id);
  }
});

test('repeats are the same client, account and amount within 30 minutes of the first request', () => {
  for (const { id, run } of runs) {
    const alerts = run.messages.filter((m) => m.kind === 'alert');
    for (const m of alerts.filter((a) => a.tag[0] === 'repeat')) {
      const first = alerts.find((a) => a.tag[0] === 'new' && a.name === m.name && a.account === m.account && a.amount === m.amount);
      assert.ok(first, `${id}: a repeat with no first request`);
      assert.ok(minutes(m.time) - minutes(first.time) <= 30, `${id}: repeat outside the 30-minute window`);
    }
  }
});

test('a request is held only while its 30-minute window is still open at run time', () => {
  for (const { id, run } of runs) {
    const at = minutes(run.at);
    for (const m of run.messages.filter((a) => a.kind === 'alert')) {
      const open = minutes(m.time) + 30 > at;
      if (m.tag[0] === 'held') assert.ok(open, `${id}: held after its window closed`);
      if (m.tag[0] === 'new') assert.ok(!open, `${id}: created while its window was still open`);
    }
  }
});

// ---- Every page ----

const ALL = [withdrawals, funding, formadv, crm, closeout, billing];
const outputs = (w) => w.scenarios.flatMap((s) => s.runs.map((run, i) => ({ id: `${w.slug} ${s.id} run ${i + 1}`, run })));
const dollars = (v) => (v === '-' || v === '' ? 0 : Number(v.replace(/[$,]/g, '')));
const round2 = (v) => Math.round((v + Math.sign(v) * Number.EPSILON) * 100) / 100;

test('every workflow page can run in the player, with a unique slug', () => {
  for (const w of ALL) assert.deepEqual(validateWorkflow(w), [], w.slug);
  assert.equal(new Set(ALL.map((w) => w.slug)).size, ALL.length);
});

// ---- Funding → Practifi Tasks ----

const fundingTasks = outputs(funding).flatMap(({ id, run }) =>
  run.result.kind === 'output' ? run.result.blocks.filter((b) => b.label === 'New task in Practifi').map((b) => ({ id, b })) : []);

test('funding tasks follow the production subject format, and only for $100 or more', () => {
  assert.ok(fundingTasks.length > 0);
  for (const { id, b } of fundingTasks) {
    const m = /^New funding — .+ \(([0-9A-Z]{7})\): \$([\d,]+\.\d{2})$/.exec(b.title);
    assert.ok(m, `${id}: ${b.title}`);
    assert.ok(dollars(m[2]) >= 100, `${id}: task under $100`);
  }
});

test('a deposit under $100 in the report never becomes a task', () => {
  for (const { id, run } of outputs(funding)) {
    const titles = run.result.kind === 'output' ? run.result.blocks.map((b) => b.title).join('\n') : '';
    for (const m of run.messages.filter((x) => x.kind === 'card')) {
      for (const row of m.lines) {
        const parts = row.split(' · ');
        if (parts.length !== 5) continue;
        if (dollars(parts[3]) < 100) assert.ok(!titles.includes(parts[0]), `${id}: ${parts[0]} got a task`);
      }
    }
  }
});

test('no two funding tasks share a subject and funding date, and a re-read report writes nothing', () => {
  const keys = fundingTasks.map(({ b }) => `${b.title}|${b.lines.find(([l]) => l.startsWith('Funding process date')).at(0)}`);
  assert.equal(new Set(keys).size, keys.length);
  const replay = funding.scenarios.find((s) => s.id === 'replay').runs[0];
  assert.equal(replay.result.blocks.length, 0);
});

// ---- Form ADV ----

test('Form ADV client types and asset categories both add up to the total account value', () => {
  for (const { id, run } of outputs(formadv)) {
    if (run.result.kind !== 'output') continue;
    const posted = run.result.blocks.find((b) => b.type === 'card');
    const total = dollars(posted.meta.find(([k]) => k === 'Total account value')[1]);
    const accounts = Number(posted.meta.find(([k]) => k === 'Accounts')[1].replace(/,/g, ''));
    const table = run.result.blocks.find((b) => b.type === 'table');
    if (!table) continue;
    const [types, cats] = table.tabs;
    assert.equal(round2(types.rows.reduce((t, r) => t + dollars(r[2]), 0)), total, `${id}: client types`);
    assert.equal(round2(cats.rows.reduce((t, r) => t + dollars(r[1]), 0)), total, `${id}: asset categories`);
    const zeroValue = Number(/\((\d+) today\)/.exec(types.note)[1]);
    assert.equal(types.rows.reduce((t, r) => t + Number(r[1].replace(/,/g, '')), 0) + zeroValue, accounts, `${id}: account counts`);
  }
});

// ---- Schwab billing ----

test('billing fees are ADB × rate × days ÷ 365, rounded per account, and every total ties', () => {
  let checked = 0;
  for (const { id, run } of outputs(billing)) {
    if (run.result.kind !== 'output') continue;
    const table = run.result.blocks.find((b) => b.type === 'table');
    if (!table) continue;
    const tab = (name) => table.tabs.find((t) => t.name === name);
    const summary = Object.fromEntries(tab('Run Summary').rows);
    const days = Number(summary['Calendar Days']);
    const rate = Number(summary['Annual Rate'].replace('%', '')) / 100;
    const col = (name) => tab('Account Billing').columns.indexOf(name);
    const rows = tab('Account Billing').rows.filter((r) => r[0] !== 'TOTAL');
    const total = tab('Account Billing').rows.find((r) => r[0] === 'TOTAL');
    for (const r of rows) {
      const gross = round2(dollars(r[col('Average Daily Balance')]) * rate * days / 365);
      assert.equal(dollars(r[col('Gross Fee')]), gross, `${id} ${r[0]}: gross`);
      const nonBillable = r[col('Calculation Status')].includes('non-billable');
      assert.equal(dollars(r[col('Charged Fee')]), nonBillable ? 0 : gross, `${id} ${r[0]}: charged`);
      assert.equal(dollars(r[col('Waived Fee')]), round2(gross - dollars(r[col('Charged Fee')])), `${id} ${r[0]}: waived`);
      checked += 1;
    }
    for (const name of ['Gross Fee', 'Charged Fee', 'Waived Fee', 'Cash to Raise']) {
      assert.equal(dollars(total[col(name)]), round2(rows.reduce((t, r) => t + dollars(r[col(name)]), 0)), `${id}: ${name} total`);
    }
    assert.equal(summary['Total Gross Fee'], total[col('Gross Fee')], `${id}: summary gross`);
    assert.equal(summary['Total Charged Fee'], total[col('Charged Fee')], `${id}: summary charged`);
    assert.equal(Number(summary['Accounts Needing Cash']), rows.filter((r) => dollars(r[col('Cash to Raise')]) > 0).length, `${id}: accounts needing cash`);
    const post = run.result.blocks.find((b) => b.type === 'slack' && b.title.startsWith('Schwab billing workbook ready'));
    const line = (k) => post.lines.map(([l]) => l).find((l) => l.startsWith(k)).slice(k.length).trim();
    assert.equal(dollars(line('Gross fee:')), dollars(total[col('Gross Fee')]), `${id}: Slack gross`);
    assert.equal(dollars(line('Charged fee:')), dollars(total[col('Charged Fee')]), `${id}: Slack charged`);
    assert.equal(dollars(line('Total cash to raise:')), dollars(total[col('Cash to Raise')]), `${id}: Slack cash to raise`);
  }
  assert.ok(checked >= 24, `only ${checked} account rows checked`);
});

test('billing cash to raise: margin raises the full fee, otherwise the shortfall, and no settled cash is Unknown', () => {
  let checked = 0;
  for (const { id, run } of outputs(billing)) {
    const cash = run.result.kind === 'output' && run.result.blocks.find((b) => b.type === 'table')?.tabs.find((t) => t.name === 'Cash Needs');
    if (!cash) continue;
    for (const [acct, , settled, margin, charged, enough, raise] of cash.rows) {
      if (margin === 'Yes') assert.equal(dollars(raise), dollars(charged), `${id} ${acct}`);
      else if (settled === '') { assert.equal(enough, 'Unknown', `${id} ${acct}`); assert.equal(raise, '', `${id} ${acct}`); }
      else assert.equal(dollars(raise), round2(Math.max(dollars(charged) - Math.max(dollars(settled), 0), 0)), `${id} ${acct}`);
      checked += 1;
    }
  }
  assert.ok(checked >= 3);
});

// ---- Transfer closeout ----

test('closeout is complete only with every standalone item and a Trade Request or Practifi option', () => {
  let checked = 0;
  for (const { id, run } of outputs(closeout)) {
    if (run.result.kind !== 'output') continue;
    for (const b of run.result.blocks.filter((x) => x.type === 'slack' && x.checklist)) {
      const standalone = b.checklist.filter(([t]) => !t.startsWith('Trade instructions · '));
      const group = b.checklist.filter(([t]) => t.startsWith('Trade instructions · '));
      const satisfying = group.filter(([t]) => /Trade Request|Practifi/.test(t));
      const complete = standalone.length > 0 && standalone.every(([, on]) => on) && satisfying.some(([, on]) => on);
      const done = b.checklist.filter(([, on]) => on).length;
      assert.equal(b.footer.includes('Closeout complete'), complete, `${id}: ${b.footer}`);
      assert.ok(b.footer.includes(`${done}/${b.checklist.length} checked`), `${id}: ${b.footer}`);
      checked += 1;
    }
  }
  assert.ok(checked >= 5);
});

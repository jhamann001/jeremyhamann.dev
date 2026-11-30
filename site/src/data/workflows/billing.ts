// Schwab monthly billing review: the n8n workflow that turns a month of Schwab daily balance files into a six-tab
// billing workbook for a person to review. Steps, checks, fee math and messages follow the workflow; the accounts,
// balances and the 0.25% rate are invented. Fee = average daily balance × rate × calendar days ÷ 365, rounded per
// account; the figures were worked out separately and are re-checked by site/test/workflows.test.mjs.
import type { CardBlock, CardMessage, DescLine, Pair, SlackBlock, StepState, TableBlock, Workflow } from './model';

type StepData = [StepState, string, Pair[]];

/** Workbook currency: zero shows as "-", as the workbook's number format does. */
const money = (n: number | null) => (n === null ? '' : n === 0 ? '-' : `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const slackMoney = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** [account, name, average daily balance, gross, charged, waived, enough cash, cash to raise] */
type Acct = [string, string, number, number, number, number, 'Yes' | 'No' | 'Unknown', number | null];
const HOUSE = '9001-0001';

function accountBilling(rows: Acct[]): { rows: string[][]; gross: number; charged: number; waived: number; raise: number; need: number } {
  const sum = (i: 3 | 4 | 5 | 7) => Math.round(rows.reduce((t, r) => t + (r[i] ?? 0), 0) * 100) / 100;
  const out = rows.map(([acct, name, adb, gross, charged, waived, enough, raise]) => [
    acct, name, money(adb), money(gross), money(charged), money(waived), enough, money(raise),
    acct === HOUSE ? 'Calculated; charged zero - non-billable account' : 'Calculated',
  ]);
  const totals = { gross: sum(3), charged: sum(4), waived: sum(5), raise: sum(7) };
  out.push(['TOTAL', '', '', money(totals.gross), money(totals.charged), money(totals.waived), '', money(totals.raise), '']);
  return { rows: out, ...totals, need: rows.filter((r) => (r[7] ?? 0) > 0).length };
}

const OCT: Acct[] = [
  ['2210-4471', 'Dana Whitfield Individual', 248912.40, 52.85, 52.85, 0, 'Yes', 0],
  ['2210-5582', 'Priya Raman Roth IRA', 104191.94, 22.12, 22.12, 0, 'Yes', 0],
  ['3318-0926', 'Owen Castillo Individual', 18240.75, 3.87, 3.87, 0, 'Yes', 0],
  ['3318-2210', 'Theo & Mara Brandt Joint', 512300.00, 108.78, 108.78, 0, 'Yes', 0],
  ['4402-7713', 'Grace Okafor Trust', 1204880.10, 255.83, 255.83, 0, 'Yes', 0],
  [HOUSE, 'Firm operating account', 50000.00, 10.62, 0, 10.62, 'Yes', 0],
];
const OCT_CASH: Acct[] = OCT.map((r) =>
  r[0] === '3318-0926' ? [...r.slice(0, 6), 'No', 2.72] as Acct
  : r[0] === '3318-2210' ? [...r.slice(0, 6), 'No', 108.78] as Acct
  : r[0] === '4402-7713' ? [...r.slice(0, 6), 'Unknown', null] as Acct
  : r);
const AUG: Acct[] = OCT.map((r) => (r[0] === '2210-5582' ? ['2210-5582', 'Priya Raman Roth IRA', 96450.00, 20.48, 20.48, 0, 'Yes', 0] : r));
const SEP: Acct[] = [
  ['2210-4471', 'Dana Whitfield Individual', 248912.40, 51.15, 51.15, 0, 'Yes', 0],
  ['2210-5582', 'Priya Raman Roth IRA', 96450.00, 19.82, 19.82, 0, 'Yes', 0],
  ['3318-0926', 'Owen Castillo Individual', 18240.75, 3.75, 3.75, 0, 'Yes', 0],
  ['3318-2210', 'Theo & Mara Brandt Joint', 512300.00, 105.27, 105.27, 0, 'Yes', 0],
  ['4402-7713', 'Grace Okafor Trust', 1204880.10, 247.58, 247.58, 0, 'Yes', 0],
  [HOUSE, 'Firm operating account', 50000.00, 10.27, 0, 10.27, 'Yes', 0],
];

interface Month { key: string; name: string; start: string; end: string; days: number; expected: number; found: number; holidays: string; seed: string | null; warnings: number }
const OCTOBER: Month = { key: '2026-10', name: 'October', start: 'Oct 1, 2026', end: 'Oct 31, 2026', days: 31, expected: 22, found: 22, holidays: 'None', seed: null, warnings: 0 };
const AUGUST: Month = { key: '2026-08', name: 'August', start: 'Aug 1, 2026', end: 'Aug 31, 2026', days: 31, expected: 21, found: 21, holidays: 'None', seed: 'Jul 31, 2026', warnings: 0 };
const SEPTEMBER: Month = { key: '2026-09', name: 'September', start: 'Sep 1, 2026', end: 'Sep 30, 2026', days: 30, expected: 21, found: 21, holidays: 'Sep 7, 2026', seed: null, warnings: 0 };

const file = (m: Month) => `Schwab_Billing_${m.key}.xlsx`;

function runSummary(m: Month, b: ReturnType<typeof accountBilling>): { name: string; columns: string[]; rows: string[][]; note: string } {
  return {
    name: 'Run Summary', columns: ['Metric', 'Value'], note: 'The real tab has 36 rows; these are the main ones. 0.25% is a sample rate for this page.',
    rows: [
      ['Run Status', 'READY FOR REVIEW'], ['Billing Month', m.key], ['Period Start', m.start], ['Period End', m.end], ['Calendar Days', String(m.days)],
      ['Expected Business-Day Files', String(m.expected)], ['Market Holidays This Month', m.holidays], ['Opening Seed Required', m.seed ? 'Yes' : 'No'],
      ['Opening Seed Date', m.seed ?? 'Not required'], ['Source Files Read', String(m.found + (m.seed ? 1 : 0))], ['Raw RPS Files Found', String(m.found)],
      ['Accounts Found', '6'], ['Fee Schedule Type', 'percentage'], ['Annual Rate', '0.25%'], ['Day-Count Denominator', '365'], ['Minimum Fee', 'None'], ['Maximum Fee', 'None'],
      ['Non-Billable Account', 'Firm operating account (*0001)'], ['Blockers', '0'], ['Errors', '0'], ['Warnings', String(m.warnings)],
      ['Total Gross Fee', money(b.gross)], ['Total Charged Fee', money(b.charged)], ['Accounts Needing Cash', String(b.need)], ['Total Cash to Raise', money(b.raise)],
    ],
  };
}
const BILLING_COLS = ['Account Number', 'Account Name', 'Average Daily Balance', 'Gross Fee', 'Charged Fee', 'Waived Fee', 'Enough Cash to Pay Fee?', 'Cash to Raise', 'Calculation Status'];
const billingTab = (b: ReturnType<typeof accountBilling>) => ({
  name: 'Account Billing', columns: BILLING_COLS, rows: b.rows,
  note: 'Average daily balance × annual rate × calendar days ÷ 365; each account rounds on its own. The real tab has 19 columns.',
});
const CASH_COLS = ['Account Number', 'Account Name', 'Settled Cash', 'Margin / Long-Short', 'Charged Fee', 'Enough Cash to Pay Fee?', 'Cash to Raise', 'Funding Reason'];
const EXC_COLS = ['Severity', 'Code', 'Business Date', 'Account Number', 'Message'];
const NO_EXCEPTIONS = ['INFO', 'NO_EXCEPTIONS', '', '', 'No exceptions were detected.'];
const sources = (rows: string[][], note: string) => ({ name: 'Source Files', columns: ['File Name', 'Business Date', 'Bytes', 'Position Rows', 'Balance Rows', 'Trailer Present', 'Validation Status'], rows, note });
const src = (name: string, date: string, bytes: string, positions: string) => [name, date, bytes, positions, '6', 'Yes', 'Passed'];

function review(m: Month, b: ReturnType<typeof accountBilling>, time: string): SlackBlock {
  const lines: DescLine[] = [
    ['@Billing reviewer'], [`Billing month: ${m.key}`], ['Status: READY FOR REVIEW'], [`RPS files: ${m.found} of ${m.expected}`], ['Accounts: 6'],
    [`Gross fee: ${slackMoney(b.gross)}`], [`Charged fee: ${slackMoney(b.charged)}`], [`Accounts needing cash: ${b.need}`], [`Total cash to raise: ${slackMoney(b.raise)}`],
    [`Exceptions: 0 blockers · 0 errors · ${m.warnings} warning${m.warnings === 1 ? '' : 's'}`],
    ['The six-tab billing workbook is attached and archived in Drive.'], ['This is a review copy and has not been submitted for billing.', true],
  ];
  return { type: 'slack', channel: 'Billing review channel', time, sender: 'n8n', title: 'Schwab billing workbook ready for review', lines, buttons: [file(m)] };
}
const recorded = (m: Month): CardBlock => ({
  type: 'card', icon: 'database', label: 'Run state saved in n8n', status: 'COMPLETED', title: `${m.name} 2026 marked complete`,
  meta: [['billing_month', m.key], ['delivery_route', 'RIA_REVIEW_DRIVE_ARCHIVED'], ['drive_upload_status', 'SUCCEEDED'], ['output_file_name', file(m)]],
});

function files(m: Month, found: number, tag: CardMessage['tag'], extra: string[] = []): CardMessage {
  const mm = m.key.slice(5);
  return {
    kind: 'card', time: `month=${mm}/`, from: 'S3 · Schwab daily drop', icon: 'files', head: `${m.name} 2026: ${found} daily files`,
    lines: [`CRS2026${mm}01.RPS … one per business day`, ...extra], ids: [`schwab/master=<master>/year=2026/month=${mm}/day=DD/`], tag,
  };
}

const SCHEDULE = (at: string): StepData => ['done', 'Started on schedule', [['Schedule', '9 AM ET, days 1–7 of each month'], ['This run', at]]];
const GATE = (m: Month, day: string): StepData => ['done', 'Run: a business day, month not done', [['Billing month', m.key], ['Business day', day], ['Already completed', 'No']]];
const DELIVER = (m: Month): Record<string, StepData> => ({
  workbook: ['done', 'Six tabs', [['File', file(m)], ['Tabs', 'Run Summary, Account Billing, Cash Needs, Daily Balances, Source Files, Exceptions']]],
  ready: ['done', 'Ready for review', [['Blockers', '0'], ['Errors', '0'], ['Warnings', String(m.warnings)]]],
  archive: ['done', `Saved to the ${m.name} folder`, [['Drive', `Billing archive, ${m.name} folder`], ['Same-named file', 'None, so uploaded as new']]],
  review: ['done', 'Posted for review', [['Slack', 'Billing review channel'], ['Attached', 'The workbook'], ['Mentions', 'The billing reviewer']]],
  record: ['done', `${m.name} marked complete`, [['Record', 'status COMPLETED'], ['Effect', 'The rest of this first week’s checks skip']]],
});

const octB = accountBilling(OCT);
const octCashB = accountBilling(OCT_CASH);
const augB = accountBilling(AUG);
const sepB = accountBilling(SEP);

export const billing: Workflow = {
  slug: 'schwab-billing',
  name: 'Schwab Monthly Billing Review',
  kicker: 'Automation · n8n',
  color: 'var(--flow)',
  icon: 'receipt',
  card: 'A month of Schwab daily balance files becomes a six-tab billing workbook: average daily balances, fees, and which accounts need cash raised. A person reviews it before anything is billed.',
  prodLabel: 'Status',
  production: 'built and tested with manual runs; not scheduled yet, so it runs only when someone starts it.',
  summary: 'A month of Schwab daily balance files becomes a six-tab billing workbook: average daily balances, fees, and which accounts need cash raised, for a person to review.',
  overview: 'In the first week of each month, the workflow reads every daily Schwab balance file for the month before from S3. It builds a calendar-day balance for each account, works out the average daily balance and the advisory fee, and checks whether settled cash covers it. The result is a six-tab workbook, archived to Drive and posted to Slack for review. If a file is missing or doesn’t check out, operations gets an alert instead.',
  stack: ['n8n', 'JavaScript', 'AWS S3', 'Google Drive', 'Slack API'],
  meta: [['Runs', 'First week of each month'], ['Reads', 'Schwab files in S3'], ['Writes', 'Workbook · Drive · Slack'], ['Built with', 'n8n · JavaScript']],
  problem: 'Monthly billing meant pulling a month of custodian files, rebuilding each account’s daily balances in a spreadsheet, and checking every fee and cash shortfall by hand, with no record of which files the numbers came from.',
  built: [
    'Expects one file per business day, using the NYSE holiday calendar',
    'When the 1st falls on a weekend or holiday, starts from the file for the business day before it',
    'Weekends, holidays and missing days carry the last reported balance forward',
    'Fee = average daily balance × annual rate × calendar days ÷ 365, rounded per account',
    'The firm’s own account is calculated and then charged zero, so the waived amount shows',
    'Flags accounts whose settled cash won’t cover the fee; margin accounts raise the full fee',
    'A missing file or a failed check sends operations an alert instead of a workbook',
    'Checks each business day of the first week until the month is delivered, then stops',
  ],
  decisions: [
    ['A review copy, not a bill', 'The workbook goes to a person and says “not submitted for billing”. The workflow calculates; it never bills.'],
    ['Missing data blocks, it doesn’t guess', 'An account with no opening balance isn’t treated as zero, and a missing file stops delivery. The ops alert says exactly what’s wrong.'],
    ['Every number traces to a file', 'The Source Files tab lists each file read with its size, row counts and checks, and Daily Balances shows which day each balance came from.'],
    ['Retry by design', 'Nothing is recorded until the review post succeeds, so the next morning’s check runs again once the missing file lands.'],
  ],
  security: 'The workflow reads S3, writes one workbook to a Drive folder and posts to two Slack channels; it never changes the source files or submits a bill. This page uses invented accounts, balances and a sample 0.25% rate.',
  arch: [['Schwab', 'daily balance files'], ['S3', 'one folder per day'], ['n8n', 'first week · 11 steps'], ['Drive + Slack', 'workbook for review']],
  demo: 'The runs play in your browser from prepared sample data: the same steps, checks, fee math and messages as the workflow, with invented accounts, balances and a sample rate. Its schedule isn’t switched on yet, so these runs show it as it will run. Nothing here reaches S3, n8n, Drive or Slack.',
  systems: { in: 'S3', run: 'n8n', out: 'Drive · Slack' },
  alerts: { sender: 'S3', title: 'Schwab file' },
  tagAfter: 'find',
  inputNoun: ['item', 'items'],
  outLabel: 'Posted for review',
  steps: [
    { id: 'schedule', name: 'First-week schedule', icon: 'clock', desc: 'Checks at 9 AM ET on days 1–7 of each month.' },
    { id: 'gate', name: 'Business day, month not done', icon: 'calendar-check', desc: 'Skips weekends and market holidays, and months already delivered.' },
    { id: 'expect', name: 'List the expected files', icon: 'calendar', desc: 'Every business day of last month, plus an opening file if the 1st was a weekend or holiday.' },
    { id: 'find', name: 'Find the files in S3', icon: 'folder-input', desc: 'One day folder at a time.' },
    { id: 'parse', name: 'Read each file', icon: 'file-check', desc: 'Checks headers, trailer, row widths and dates, then values each account.' },
    { id: 'assemble', name: 'Average and bill', icon: 'calculator', desc: 'Calendar-day balances, average daily balance, fee, cash check and exceptions.' },
    { id: 'workbook', name: 'Build the workbook', icon: 'sheet', desc: 'Six tabs, from the run summary to the exceptions.' },
    { id: 'ready', name: 'Ready for review?', icon: 'shield-check', desc: 'Any error or blocker sends an ops alert instead.' },
    { id: 'archive', name: 'Archive to Drive', icon: 'hard-drive', desc: 'Google Drive: the month’s folder, replacing a same-named file.' },
    { id: 'review', name: 'Post for review', icon: 'message-square', desc: 'Slack: the workbook and its totals to the billing reviewer.' },
    { id: 'record', name: 'Mark the month done', icon: 'database', desc: 'n8n data table: so the rest of the week’s checks skip.' },
  ],
  scenarios: [
    {
      id: 'normal',
      label: 'A clean month',
      blurb: 'Monday, November 2: every October file is there and checks out.',
      runs: [{
        at: 'Mon Nov 2, 9:00 AM ET',
        messages: [files(OCTOBER, 22, ['new', '22 of 22'], ['6 accounts in each'])],
        steps: {
          schedule: SCHEDULE('Mon Nov 2, 9:00 AM ET'),
          gate: GATE(OCTOBER, 'Yes: Mon Nov 2, the first of the month'),
          expect: ['done', '22 business days', [['Billing month', 'October 2026, 31 days'], ['Business days', '22'], ['Market holidays', 'None'], ['Opening file', 'Not needed: Oct 1 was a Thursday']]],
          find: ['done', '22 of 22 files found', [['Day folders read', '22'], ['Missing', 'None']]],
          parse: ['done', '22 files · 6 accounts each', [['Checks', 'Headers, trailer, row widths, dates: all passed'], ['Billable balance', 'Balances plus margin positions'], ['Exceptions', 'None']]],
          assemble: ['done', `6 accounts · ${slackMoney(octB.charged)} charged`, [['Daily balances', '186: 6 accounts × 31 days'], ['Weekends', 'Carry Friday’s balance forward'], ['Fee', 'ADB × 0.25% × 31 ÷ 365, per account'], ['Firm operating account', '$10.62 calculated, charged $0.00'], ['Status', 'READY FOR REVIEW']]],
          ...DELIVER(OCTOBER),
        },
        result: {
          kind: 'output',
          blocks: [
            review(OCTOBER, octB, '9:01 AM'),
            {
              type: 'table', icon: 'sheet', label: 'Attached and archived', title: file(OCTOBER),
              tabs: [
                runSummary(OCTOBER, octB),
                billingTab(octB),
                { name: 'Cash Needs', columns: CASH_COLS, rows: [], note: 'No account needs cash raised this month.' },
                {
                  name: 'Daily Balances', columns: ['Business Date', 'Account Number', 'Reported or Carried', 'Billable Balance', 'Source Observation Date'],
                  rows: [
                    ['Oct 15, 2026', '2210-5582', 'Reported', '$96,450.00', 'Oct 15, 2026'],
                    ['Oct 16, 2026', '2210-5582', 'Reported', '$111,450.00', 'Oct 16, 2026'],
                    ['Oct 17, 2026', '2210-5582', 'Carried Forward', '$111,450.00', 'Oct 16, 2026'],
                    ['Oct 18, 2026', '2210-5582', 'Carried Forward', '$111,450.00', 'Oct 16, 2026'],
                    ['Oct 19, 2026', '2210-5582', 'Reported', '$111,450.00', 'Oct 19, 2026'],
                  ],
                  note: 'One account, five days, around a $15,000 contribution. The real tab has a row for every account and calendar day: 186 here.',
                },
                sources([src('CRS20261001.RPS', 'Oct 1, 2026', '9,412', '41'), src('CRS20261002.RPS', 'Oct 2, 2026', '9,418', '41'), src('CRS20261030.RPS', 'Oct 30, 2026', '9,655', '43')], '22 files read; the first two and the last shown.'),
                { name: 'Exceptions', columns: EXC_COLS, rows: [NO_EXCEPTIONS] },
              ],
            },
            recorded(OCTOBER),
          ],
          summary: [['Files', '22 of 22'], ['Accounts', '6'], ['Charged', slackMoney(octB.charged)], ['Waived', slackMoney(octB.waived)]],
          callout: 'The firm’s own account is billed like any other and then charged zero, so the $10.62 shows as waived instead of disappearing.',
          live: `Run finished: ${slackMoney(octB.charged)} charged across 6 accounts, workbook posted for review.`,
        },
      }],
    },
    {
      id: 'seed',
      label: 'The 1st falls on a weekend',
      blurb: 'August 1 was a Saturday, so the month starts from Friday, July 31’s file.',
      runs: [{
        at: 'Tue Sep 1, 9:00 AM ET',
        messages: [
          { kind: 'card', time: 'month=07/', from: 'S3 · Schwab daily drop', icon: 'file-clock', head: 'CRS20260731.RPS', lines: ['Friday, July 31: the business day before August 1'], ids: ['schwab/master=<master>/year=2026/month=07/day=31/'], tag: ['new', 'Opening file'] },
          files(AUGUST, 21, ['new', '21 of 21']),
        ],
        steps: {
          schedule: SCHEDULE('Tue Sep 1, 9:00 AM ET'),
          gate: GATE(AUGUST, 'Yes: Tue Sep 1, the first of the month'),
          expect: ['done', '21 business days + an opening file', [['Billing month', 'August 2026, 31 days'], ['Business days', '21'], ['Opening file', 'Needed: Aug 1 was a Saturday'], ['Opening date', 'Fri Jul 31, walking back over the weekend']]],
          find: ['done', '22 files found', [['Opening file', 'CRS20260731.RPS'], ['August files', '21 of 21']]],
          parse: ['done', '22 files · 6 accounts each', [['Checks', 'All passed'], ['Exceptions', 'None']]],
          assemble: ['done', `6 accounts · ${slackMoney(augB.charged)} charged`, [['Aug 1–2', 'Carried forward from the Jul 31 file'], ['Daily balances', '186: 6 accounts × 31 days'], ['Status', 'READY FOR REVIEW']]],
          ...DELIVER(AUGUST),
        },
        result: {
          kind: 'output',
          blocks: [
            review(AUGUST, augB, '9:01 AM'),
            {
              type: 'table', icon: 'sheet', label: 'Attached and archived', title: file(AUGUST),
              tabs: [
                runSummary(AUGUST, augB),
                {
                  name: 'Daily Balances', columns: ['Business Date', 'Account Number', 'Reported or Carried', 'Billable Balance', 'Source Observation Date'],
                  rows: [
                    ['Aug 1, 2026', '2210-4471', 'Carried Forward', '$248,912.40', 'Jul 31, 2026'],
                    ['Aug 2, 2026', '2210-4471', 'Carried Forward', '$248,912.40', 'Jul 31, 2026'],
                    ['Aug 3, 2026', '2210-4471', 'Reported', '$248,912.40', 'Aug 3, 2026'],
                  ],
                  note: 'The first weekend of August uses July 31’s balance. Without the opening file, every account would be blocked.',
                },
                sources([src('CRS20260731.RPS', 'Jul 31, 2026', '9,380', '41'), src('CRS20260803.RPS', 'Aug 3, 2026', '9,391', '41'), src('CRS20260831.RPS', 'Aug 31, 2026', '9,447', '42')], '22 files read, the opening file first; three shown.'),
                billingTab(augB),
              ],
            },
            recorded(AUGUST),
          ],
          summary: [['Files', '21 of 21 + opening'], ['Accounts', '6'], ['Charged', slackMoney(augB.charged)], ['Days carried in', '2']],
          callout: 'If July 31’s file were missing, every account would have no opening balance. The workflow blocks the run rather than count those days as zero.',
          live: `Run finished: August billed from an opening file, ${slackMoney(augB.charged)} charged.`,
        },
      }],
    },
    {
      id: 'missing',
      label: 'A missing daily file',
      blurb: 'October 1: September 17’s file isn’t in its folder. Operations is alerted; Friday’s check runs again after the file lands.',
      runs: [
        {
          at: 'Thu Oct 1, 9:00 AM ET',
          messages: [
            files(SEPTEMBER, 20, ['flag', '20 of 21']),
            { kind: 'card', time: 'day=17/', from: 'S3 · Schwab daily drop', icon: 'folder-x', head: 'schwab/…/month=09/day=17/', lines: ['No CRS file in this folder'], tag: ['flag', 'Missing'] },
          ],
          steps: {
            schedule: SCHEDULE('Thu Oct 1, 9:00 AM ET'),
            gate: GATE(SEPTEMBER, 'Yes: Thu Oct 1, the first of the month'),
            expect: ['done', '21 business days', [['Billing month', 'September 2026, 30 days'], ['Market holidays', 'Sep 7 (Labor Day): no file expected'], ['Business days', '21']]],
            find: ['done', '20 of 21 files found', [['Missing', 'Sep 17: no file in day=17/']]],
            parse: ['done', '20 files · 6 accounts each', [['Checks', 'All passed']]],
            assemble: ['done', 'SOURCE DATA REVIEW REQUIRED', [['Sep 17', 'Carried Sep 16 forward'], ['Errors', '1: MISSING_EXPECTED_RPS_FILE'], ['Status', 'SOURCE DATA REVIEW REQUIRED']]],
            workbook: ['done', 'Built, not sent', [['File', file(SEPTEMBER)], ['Sent', 'No']]],
            ready: ['held', 'Not ready: operations alerted', [['Errors', '1'], ['Sent instead', 'An alert to the operations channel']]],
            archive: ['skipped', 'Not ready', [['Drive', 'Nothing saved']]],
            review: ['skipped', 'Not ready', [['Review post', 'None']]],
            record: ['skipped', 'Not ready', [['Record', 'None, so tomorrow’s check runs again']]],
          },
          result: {
            kind: 'output',
            notice: { tone: 'stop', title: 'No workbook sent', text: 'One expected file is missing, so the reviewer gets nothing and operations gets an alert. Nothing is recorded, so Friday’s check runs again.' },
            blocks: [{
              type: 'slack', channel: 'Operations channel', time: '9:01 AM', sender: 'n8n', title: '🚨 Schwab billing workflow needs Ops attention',
              lines: [['@Ops lead @Ops analyst'], ['Billing month: 2026-09'], ['Stage: Billing validation and calculation'], ['Execution: 61204'], ['Status: SOURCE DATA REVIEW REQUIRED', true], ['RPS files found: 20 of 21'], ['Blockers: 0'], ['Errors: 1'], ['Warnings: 0'], ['Failure details: MISSING_EXPECTED_RPS_FILE: No raw RPS file was found for an expected business day.']],
              footer: 'No billing workbook was sent to the review channel. Please investigate the workflow execution and source files before rerunning it.',
            }],
            summary: [['Files', '20 of 21'], ['Errors', '1'], ['Workbooks sent', '0']],
            next: 'Play Friday’s 9 AM check',
            live: 'Run finished: a file is missing. Operations was alerted; no workbook was sent.',
          },
        },
        {
          at: 'Fri Oct 2, 9:00 AM ET',
          messages: [files(SEPTEMBER, 21, ['new', '21 of 21'], ['CRS20260917.RPS landed late in day=17/'])],
          steps: {
            schedule: SCHEDULE('Fri Oct 2, 9:00 AM ET'),
            gate: GATE(SEPTEMBER, 'Yes: Fri Oct 2, inside the first week'),
            expect: ['done', '21 business days', [['Billing month', 'September 2026, 30 days'], ['Business days', '21']]],
            find: ['done', '21 of 21 files found', [['Sep 17', 'Found']]],
            parse: ['done', '21 files · 6 accounts each', [['Checks', 'All passed'], ['Exceptions', 'None']]],
            assemble: ['done', `6 accounts · ${slackMoney(sepB.charged)} charged`, [['Daily balances', '180: 6 accounts × 30 days'], ['Fee', 'ADB × 0.25% × 30 ÷ 365, per account'], ['Status', 'READY FOR REVIEW']]],
            ...DELIVER(SEPTEMBER),
          },
          result: {
            kind: 'output',
            notice: { tone: 'ok', title: 'Delivered on the retry', text: 'The missing file arrived, so Friday’s check found all 21 and posted the workbook. September is now marked complete.' },
            blocks: [
              review(SEPTEMBER, sepB, '9:01 AM'),
              {
                type: 'table', icon: 'sheet', label: 'Attached and archived', title: file(SEPTEMBER),
                tabs: [runSummary(SEPTEMBER, sepB), billingTab(sepB), { name: 'Exceptions', columns: EXC_COLS, rows: [NO_EXCEPTIONS] }],
              },
              recorded(SEPTEMBER),
            ],
            summary: [['Files', '21 of 21'], ['Accounts', '6'], ['Charged', slackMoney(sepB.charged)], ['Days late', '1']],
            callout: 'A 30-day month: each fee is the same average daily balance times 30 ÷ 365 instead of 31 ÷ 365.',
            live: `Run finished: delivered on the retry, ${slackMoney(sepB.charged)} charged.`,
          },
        },
      ],
    },
    {
      id: 'cash',
      label: 'Accounts that need cash',
      blurb: 'October again, with three accounts the cash check flags: a margin account, a cash shortfall and an account with no settled-cash figure.',
      runs: [{
        at: 'Mon Nov 2, 9:00 AM ET',
        messages: [files(OCTOBER, 22, ['new', '22 of 22'], ['6 accounts in each'])],
        steps: {
          schedule: SCHEDULE('Mon Nov 2, 9:00 AM ET'),
          gate: GATE(OCTOBER, 'Yes: Mon Nov 2, the first of the month'),
          expect: ['done', '22 business days', [['Billing month', 'October 2026, 31 days'], ['Business days', '22']]],
          find: ['done', '22 of 22 files found', [['Missing', 'None']]],
          parse: ['done', '22 files · 6 accounts each', [['Checks', 'All passed']]],
          assemble: ['done', `2 accounts need ${slackMoney(octCashB.raise)}`, [['Margin account', '3318-2210: raise the full $108.78'], ['Shortfall', '3318-0926: $1.15 settled, $3.87 fee, raise $2.72'], ['No settled cash', '4402-7713: Unknown, a warning'], ['Status', 'READY FOR REVIEW: warnings don’t block']]],
          ...DELIVER({ ...OCTOBER, warnings: 1 }),
        },
        result: {
          kind: 'output',
          blocks: [
            review({ ...OCTOBER, warnings: 1 }, octCashB, '9:01 AM'),
            {
              type: 'table', icon: 'sheet', label: 'Attached and archived', title: file(OCTOBER),
              tabs: [
                {
                  name: 'Cash Needs', columns: CASH_COLS,
                  rows: [
                    ['3318-0926', 'Owen Castillo Individual', '$1.15', 'No', '$3.87', 'No', '$2.72', 'Settled cash shortfall'],
                    ['3318-2210', 'Theo & Mara Brandt Joint', '$9,975.10', 'Yes', '$108.78', 'No', '$108.78', 'Margin / long-short account — raise the full charged fee'],
                    ['4402-7713', 'Grace Okafor Trust', '', 'No', '$255.83', 'Unknown', '', 'Settled cash unavailable — manual review required'],
                  ],
                  note: 'Uses the latest settled cash in the month. A margin account raises the full fee even with cash on hand.',
                },
                billingTab(octCashB),
                { name: 'Exceptions', columns: EXC_COLS, rows: [['WARNING', 'CASH_BALANCE_NOT_AVAILABLE', 'Oct 30, 2026', '4402-7713', 'The latest settled-cash balance is unavailable, so cash sufficiency could not be determined.']] },
                runSummary({ ...OCTOBER, warnings: 1 }, octCashB),
              ],
            },
            recorded(OCTOBER),
          ],
          summary: [['Need cash', '2'], ['To raise', slackMoney(octCashB.raise)], ['Unknown', '1'], ['Warnings', '1']],
          callout: 'The Unknown account is listed for review but not counted as needing cash: the workflow won’t guess a number it doesn’t have.',
          live: `Run finished: 2 accounts need ${slackMoney(octCashB.raise)} raised, 1 needs a person to check.`,
        },
      }],
    },
    {
      id: 'done',
      label: 'Month already delivered',
      blurb: 'Tuesday, November 3: October was delivered yesterday, so the first-week check stops at the gate.',
      runs: [{
        at: 'Tue Nov 3, 9:00 AM ET',
        messages: [{ kind: 'card', time: 'Mon 9:01 AM', from: 'n8n data table', icon: 'database', head: 'billing_month 2026-10: COMPLETED', lines: ['Delivered for review, archived in Drive'], tag: ['handled', 'Already done'] }],
        steps: {
          schedule: SCHEDULE('Tue Nov 3, 9:00 AM ET'),
          gate: ['done', 'Skip: October is already complete', [['Billing month', '2026-10'], ['Business day', 'Yes'], ['Already completed', 'Yes, Mon Nov 2'], ['Result', 'SKIPPED_ALREADY_COMPLETED']]],
          expect: ['skipped', 'Not needed', [['Files listed', 'None']]],
          find: ['skipped', 'Not needed', [['S3', 'Not read']]],
          parse: ['skipped', 'Not needed', [['Files read', '0']]],
          assemble: ['skipped', 'Not needed', [['Calculated', 'Nothing']]],
          workbook: ['skipped', 'Not needed', [['Built', 'Nothing']]],
          ready: ['skipped', 'Not needed', [['Checked', 'Nothing']]],
          archive: ['skipped', 'Not needed', [['Drive', 'Untouched']]],
          review: ['skipped', 'Not needed', [['Posted', 'Nothing']]],
          record: ['skipped', 'Not needed', [['Record', 'Unchanged']]],
        },
        result: {
          kind: 'output',
          notice: { tone: 'ok', title: 'Already delivered', text: 'A completed record exists for October, so the run ends at the gate. The reviewer never gets the same workbook twice.' },
          blocks: [],
          summary: [['Status', 'Skipped'], ['Files read', '0'], ['Posts', '0']],
          live: 'Run finished: October was already delivered, nothing to do.',
        },
      }],
    },
  ],
};

// Form ADV · Schwab daily intake: the n8n workflow that turns the newest Schwab position and balance file into
// firm-level Form ADV figures. Steps, checks and categories follow the production workflow; every account, symbol,
// count and dollar figure below is invented.
import type { CardBlock, CardMessage, Pair, StepState, TableBlock, Workflow } from './model';

const PREFIX = 'schwab/master=<master>/year=2026/month=11';

function file(day: string, date: string, tag: CardMessage['tag'], dim = false, extra: string[] = []): CardMessage {
  return {
    kind: 'card', time: `day=${day}/`, from: 'S3 · Schwab daily drop', icon: 'file-text', head: `CRS${date}.RPS`,
    lines: ['Positions (D1) 9,615 · Balances (D2) 1,284 · Trailer T1', ...extra], ids: [`${PREFIX}/day=${day}/`], tag, dim,
  };
}
const emptyDay = (day: string): CardMessage => ({ kind: 'card', time: `day=${day}/`, from: 'S3 · Schwab daily drop', icon: 'folder-input', head: `${PREFIX}/day=${day}/`, lines: ['No CRS file in this folder'], tag: ['flag', 'Empty'] });

const CLIENTS: string[][] = [
  ['Individuals (not high net worth)', '1,112', '$98,214,660.12'],
  ['Individuals (high net worth)', '41', '$63,870,215.40'],
  ['Corporations or other businesses', '9', '$4,115,902.33'],
  ['Other', '118', '$20,201,539.70'],
];
const ASSETS: string[][] = [
  ['Exchange-traded equity', '$32,931,795.45'],
  ['Pooled investment vehicles', '$141,207,963.02'],
  ['Other pooled investment vehicles', '$2,450,118.90'],
  ['Cash and cash equivalents', '$9,812,440.18'],
];

function posted(sha: string): CardBlock {
  return {
    type: 'card', icon: 'send', label: 'Posted to the Form ADV app', status: 'Accepted', title: 'Schwab figures as of 2026-11-12',
    meta: [['Accounts', '1,284'], ['Positions', '9,615'], ['Total account value', '$186,402,317.55'], ['File SHA-256', sha]],
    lines: [['Total cash: $11,206,334.67'], ['Total short balance: −$48,210.00'], ['Accounts with a short position: 2'], ['Unmapped symbols: SAMPLX', true]],
  };
}
const FIGURES: TableBlock = {
  type: 'table', icon: 'sheet', label: 'In the payload', title: 'Form ADV figures',
  tabs: [
    { name: 'Client types (Item 5.D)', columns: ['Client type', 'Accounts', 'Amount'], rows: CLIENTS, note: 'The other 9 client types are $0. Accounts worth $0 aren’t counted here (4 today), but they are in the total of 1,284.' },
    { name: 'Asset categories (Item 5.K(1))', columns: ['Category', 'Amount'], rows: ASSETS, note: 'The other 8 categories are $0. Exchange-traded equity is the total minus the three mapped categories.' },
  ],
};

const SCHEDULE = (at: string): [StepState, string, Pair[]] => ['done', 'Started on schedule', [['Schedule', 'Every day, 8 AM ET'], ['This run', at]]];
const DAYS = (from: string): [StepState, string, Pair[]] => ['done', '15 day folders', [['From', from], ['Back to', '14 days earlier'], ['Time zone', 'New York']]];

export const formadv: Workflow = {
  slug: 'form-adv-intake',
  name: 'Schwab Files → Form ADV Figures',
  kicker: 'Automation · n8n',
  color: 'var(--flow)',
  icon: 'landmark',
  card: 'Every morning, the newest Schwab position and balance file becomes the firm-level figures Form ADV asks for: assets and account counts by client type, and assets by category.',
  production: 'runs every morning at 8 AM ET and posts the day’s figures to the firm’s Form ADV reporting app.',
  summary: 'Every morning, the newest Schwab position and balance file becomes the figures Form ADV asks for: assets and account counts by client type, and assets by category.',
  overview: 'Schwab drops a daily file of every position and account balance into S3. This workflow finds the newest one, checks it row by row, values every account, sorts the money into Form ADV’s client types and asset categories, and posts one payload to the firm’s Form ADV reporting app.',
  stack: ['n8n', 'JavaScript', 'AWS S3', 'REST API'],
  meta: [['Runs', 'Daily, 8 AM ET'], ['Reads', 'Schwab files in S3'], ['Writes', 'Form ADV app'], ['Built with', 'n8n · JavaScript']],
  problem: 'Form ADV asks for assets under management and account counts by client type, and assets by category. Building those by hand from custodian files meant spreadsheets, copy-paste and figures nobody could trace back to a file.',
  built: [
    'Looks back 15 days, one S3 folder at a time, so a late or missing day doesn’t stop it',
    'Picks the newest file by the date in its name, not by when it landed',
    'Checks the file before using it: trailer present, positions and balances both there, every row the right width and the right date',
    'Values each account from its balances plus its margin positions',
    'An individual account worth $1M or more counts as high net worth',
    'Mapped funds go to their asset category; anything unmapped is listed so a person can map it',
    'Posts every figure with the file’s SHA-256, so each number traces back to one exact file',
    'A run posts all of its figures or none',
  ],
  decisions: [
    ['Fail the whole file on one bad row', 'A shifted column or a comma in a number would quietly move money between categories. One bad row stops the run, and nothing is posted.'],
    ['Trace every figure to a file', 'The payload carries the S3 key, the ETag and a SHA-256 of the raw bytes, so a figure on the form can be tied to the exact file it came from.'],
    ['List what it can’t map', 'A fund the map doesn’t know still counts in the total, and its symbol is listed in the payload, so a person can add it to the map instead of the workflow guessing.'],
    ['Look back, don’t look for today', 'Custodian files skip weekends and holidays. Searching the last 15 day folders means the newest real file is always found.'],
  ],
  security: 'The workflow reads S3 and writes one payload to the Form ADV app over an authenticated request; it never changes the source files. This page uses invented accounts, symbols and figures.',
  arch: [['Schwab', 'daily file'], ['S3', '15 day folders'], ['n8n', 'daily · 9 steps'], ['Form ADV app', 'figures by date']],
  demo: 'The run plays in your browser from prepared sample data: the same steps, checks and categories as the production workflow, with invented accounts, symbols and figures. Nothing here reaches S3, n8n or the Form ADV app.',
  systems: { in: 'S3', run: 'n8n', out: 'Form ADV app' },
  alerts: { sender: 'S3', title: 'Schwab file' },
  tagAfter: 'pick',
  inputNoun: ['item', 'items'],
  outLabel: 'Posted to the Form ADV app',
  steps: [
    { id: 'schedule', name: 'Daily schedule', icon: 'clock', desc: 'Starts at 8 AM ET every day.' },
    { id: 'days', name: 'List the last 15 days', icon: 'calendar', desc: 'The 15 most recent day folders, today first, in New York time.' },
    { id: 'list', name: 'List files in S3', icon: 'folder-input', desc: 'One folder at a time; an empty folder is fine.' },
    { id: 'pick', name: 'Pick the newest file', icon: 'file-check', desc: 'Keeps files named CRS<date>.RPS and takes the newest date in the name.' },
    { id: 'download', name: 'Download the file', icon: 'download', desc: 'S3: the chosen file.' },
    { id: 'check', name: 'Check the file', icon: 'shield-check', desc: 'Trailer present, positions and balances both there, every row the right width and date.' },
    { id: 'accounts', name: 'Value each account', icon: 'users', desc: 'Balances plus margin positions; an individual account of $1M or more is high net worth.' },
    { id: 'assets', name: 'Sort assets by category', icon: 'layers', desc: 'Mapped funds go to their category; exchange-traded equity is what’s left.' },
    { id: 'post', name: 'Post to the Form ADV app', icon: 'send', desc: 'One payload with every figure and the file’s SHA-256.' },
  ],
  scenarios: [
    {
      id: 'normal',
      label: 'A normal weekday',
      blurb: 'Thursday’s file landed overnight; Wednesday’s is still in its folder.',
      runs: [{
        at: 'Fri Nov 13, 8:00 AM ET',
        messages: [file('12', '20261111', ['handled', 'Older'], true), file('13', '20261112', ['new', 'Newest'])],
        steps: {
          schedule: SCHEDULE('Fri Nov 13, 8:00 AM ET'),
          days: DAYS('day=13 (today)'),
          list: ['done', '11 files in 15 folders', [['Folders read', '15'], ['Empty folders', '4: weekends'], ['CRS files', '11']]],
          pick: ['done', 'CRS20261112.RPS', [['Newest date in a name', '2026-11-12'], ['Found in', 'day=13/'], ['Size', '4.8 MB']]],
          download: ['done', '4.8 MB downloaded', [['File', 'CRS20261112.RPS'], ['SHA-256', '9f3c…e21a']]],
          check: ['done', 'All checks passed', [['Trailer', 'Present'], ['Positions (D1)', '9,615 rows, 60 fields each'], ['Balances (D2)', '1,284 rows, 36 fields each'], ['Row dates', 'All 2026-11-12'], ['Duplicate accounts', 'None']]],
          accounts: ['done', '1,284 accounts valued', [['Example', 'Individual, $1.2M → high net worth'], ['Example ', 'Individual, $400K → not high net worth'], ['Example  ', 'Margin account: balances + margin positions'], ['Short positions', '2 accounts']]],
          assets: ['done', '4 categories · 1 unmapped symbol', [['Mapped by hand', '6 symbols: money-market funds, a mutual fund, ETFs'], ['Unmapped', 'SAMPLX, counted in exchange-traded equity'], ['Exchange-traded equity', 'Total minus the three mapped categories']]],
          post: ['done', 'Accepted', [['Endpoint', 'Form ADV app, Schwab import'], ['As of', '2026-11-12'], ['Figures', '13 client types, 12 asset categories, totals']]],
        },
        result: {
          kind: 'output',
          blocks: [posted('9f3c…e21a'), FIGURES],
          summary: [['Accounts', '1,284'], ['High net worth', '41'], ['Total', '$186.4M'], ['Unmapped symbols', '1']],
          live: 'Run finished: figures for 1,284 accounts posted to the Form ADV app.',
        },
      }],
    },
    {
      id: 'weekend',
      label: 'Weekend: no new file',
      blurb: 'Saturday morning. Schwab doesn’t send a file for Friday night until Monday, so the newest is still Thursday’s.',
      runs: [{
        at: 'Sat Nov 14, 8:00 AM ET',
        messages: [file('13', '20261112', ['repeat', 'Newest, same as yesterday'])],
        steps: {
          schedule: SCHEDULE('Sat Nov 14, 8:00 AM ET'),
          days: DAYS('day=14 (today)'),
          list: ['done', '11 files in 15 folders', [['Folders read', '15'], ['Today’s folder', 'Empty']]],
          pick: ['done', 'CRS20261112.RPS again', [['Newest date in a name', '2026-11-12'], ['Same as', 'Yesterday’s run']]],
          download: ['done', '4.8 MB downloaded', [['SHA-256', '9f3c…e21a, unchanged']]],
          check: ['done', 'All checks passed', [['Rows', 'Same as yesterday']]],
          accounts: ['done', '1,284 accounts valued', [['Result', 'Same as yesterday']]],
          assets: ['done', '4 categories · 1 unmapped symbol', [['Result', 'Same as yesterday']]],
          post: ['done', 'Accepted', [['As of', '2026-11-12'], ['SHA-256', '9f3c…e21a, the same file']]],
        },
        result: {
          kind: 'output',
          notice: { tone: 'ok', title: 'Same file as yesterday', text: 'No newer file has arrived, so Thursday’s figures are posted again with the same fingerprint.' },
          blocks: [posted('9f3c…e21a')],
          summary: [['Accounts', '1,284'], ['As of', '11/12'], ['Same SHA-256', 'Yes'], ['Figures changed', '0']],
          live: 'Run finished: the same file was posted again with the same fingerprint.',
        },
      }],
    },
    {
      id: 'missing',
      label: 'No file in 15 days',
      blurb: 'The daily feed stopped, so none of the 15 folders has a file named CRS<date>.RPS.',
      runs: [{
        at: 'Mon Nov 30, 8:00 AM ET',
        messages: [emptyDay('30'), emptyDay('27'), emptyDay('26')],
        steps: {
          schedule: SCHEDULE('Mon Nov 30, 8:00 AM ET'),
          days: DAYS('day=30 (today)'),
          list: ['done', '0 files in 15 folders', [['Folders read', '15'], ['CRS files', '0']]],
          pick: ['failed', 'No file to pick', [['Error', 'No CRSYYYYMMDD.RPS files found under the configured Schwab master prefix.'], ['Posted', 'Nothing']]],
          download: ['notrun', 'Not reached', [['Downloaded', 'Nothing']]],
          check: ['notrun', 'Not reached', [['Checked', 'Nothing']]],
          accounts: ['notrun', 'Not reached', [['Valued', '0 accounts']]],
          assets: ['notrun', 'Not reached', [['Sorted', 'Nothing']]],
          post: ['notrun', 'Not reached', [['Posted', 'Nothing']]],
        },
        result: {
          kind: 'error',
          title: 'Run stopped at “Pick the newest file”',
          text: 'Nothing was posted, so the app keeps the figures it already has. Tomorrow’s run looks again.',
          alert: { channel: 'n8n · Executions', time: '8:00 AM', title: 'Run failed', fields: [['Workflow', 'Schwab Files → Form ADV Figures'], ['Status', 'Error'], ['Failed step', 'Pick the newest file'], ['Error', 'No CRSYYYYMMDD.RPS files found']] },
          callout: 'Logged in n8n’s execution history.',
          live: 'Run stopped: no Schwab file in the last 15 days. Nothing was posted.',
        },
      }],
    },
    {
      id: 'damaged',
      label: 'A damaged file',
      blurb: 'One position row has 59 fields instead of 60: a column shifted somewhere upstream.',
      runs: [{
        at: 'Tue Nov 17, 8:00 AM ET',
        messages: [file('17', '20261116', ['flag', 'Newest, row 17 short'], false, ['Row 17: 59 fields'])],
        steps: {
          schedule: SCHEDULE('Tue Nov 17, 8:00 AM ET'),
          days: DAYS('day=17 (today)'),
          list: ['done', '11 files in 15 folders', [['Folders read', '15']]],
          pick: ['done', 'CRS20261116.RPS', [['Newest date in a name', '2026-11-16']]],
          download: ['done', '4.8 MB downloaded', [['File', 'CRS20261116.RPS']]],
          check: ['failed', 'D1 row 17 has 59 fields; expected 60', [['Trailer', 'Present'], ['Error', 'D1 row 17 has 59 fields; expected 60.'], ['Posted', 'Nothing']]],
          accounts: ['notrun', 'Not reached', [['Valued', '0 accounts']]],
          assets: ['notrun', 'Not reached', [['Sorted', 'Nothing']]],
          post: ['notrun', 'Not reached', [['Posted', 'Nothing']]],
        },
        result: {
          kind: 'error',
          title: 'Run stopped at “Check the file”',
          text: 'One bad row stops the whole file, so no figure is built on shifted columns. Nothing was posted.',
          alert: { channel: 'n8n · Executions', time: '8:00 AM', title: 'Run failed', fields: [['Workflow', 'Schwab Files → Form ADV Figures'], ['Status', 'Error'], ['Failed step', 'Check the file'], ['Error', 'D1 row 17 has 59 fields; expected 60.']] },
          callout: 'Logged in n8n’s execution history.',
          live: 'Run stopped: a damaged row in the Schwab file. Nothing was posted.',
        },
      }],
    },
  ],
};

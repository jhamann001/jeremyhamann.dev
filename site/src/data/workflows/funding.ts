// Funding → Practifi Tasks: the n8n workflow that turns the morning's new-cash report into one follow-up task per
// funded account. Steps, rules and task text follow the production workflow; every client, account, ID and amount
// below is invented.
import type { CardBlock, CardMessage, DescLine, Pair, SlackBlock, StepState, Workflow } from './model';

interface Row { name: string; account: string; userId: string; type: string; amount: string; via: string }

const DANA: Row = { name: 'Dana Whitfield', account: '5HT4021', userId: 'user-3c9e1a7b', type: 'Individual', amount: '2,500.00', via: 'ACH deposit' };
const PRIYA: Row = { name: 'Priya Raman', account: '9WD5501', userId: 'user-5a0f88e3', type: 'Roth IRA', amount: '15,000.00', via: 'Wire' };
const OWEN: Row = { name: 'Owen Castillo', account: '7KR2093', userId: 'user-91d4e2c0', type: 'Individual', amount: '40.00', via: 'ACH deposit' };
const GRACE: Row = { name: 'Grace Okafor', account: '4TB6097', userId: 'user-7b3e90d2', type: 'Individual', amount: '8,000.00', via: 'ACH deposit' };
const THEO: Row = { name: 'Theo Brandt', account: '3PN7134', userId: 'user-c27b6d14', type: 'Joint', amount: '5,000.00', via: 'Wire' };

const line = (r: Row) => `${r.name} · ${r.account} · ${r.type} · $${r.amount} · ${r.via}`;
const subject = (r: Row) => `New funding — ${r.name} (${r.account}): $${r.amount}`;

function report(time: string, funded: string, rows: Row[], tag: CardMessage['tag'], dim = false): CardMessage {
  return { kind: 'card', time, from: 'Funding agent', icon: 'banknote', head: `New Cash — client accounts funded ${funded}`, lines: rows.map(line), ids: [`${rows.length} rows · account_name, account_number, user_id, account_type, amount, via`], tag, dim };
}

// The production task: subject, description and fields exactly as the workflow writes them.
function task(r: Row, funded: string, due: string): CardBlock {
  const lines: DescLine[] = [
    [`Account: ${r.name} [${r.type}]`], [`Apex account #: ${r.account}`], [`Amount: $${r.amount}`], [`Via: ${r.via}`], [`Funding process date: ${funded}`, true],
  ];
  return {
    type: 'card', icon: 'square-plus', label: 'New task in Practifi', status: 'Not Started', title: subject(r),
    meta: [['Assigned to', 'Operations queue'], ['Due', due], ['Priority', 'Normal'], ['Related to', `${r.name} (contact)`]],
    lines,
  };
}

function review(r: Row, funded: string): SlackBlock {
  return {
    type: 'slack', channel: 'Direct message to the ops reviewer', time: '9:30 AM', sender: 'n8n',
    title: '⚠️ New funding could not be matched to a Practifi household — create the task manually.',
    lines: [[`• Account: ${r.name} (${r.account})`], [`• Amount: $${r.amount}`], [`• App user ID: ${r.userId}`], [`• Process date: ${funded}`]],
  };
}

const SCHEDULE = (at: string): [StepState, string, Pair[]] => ['done', 'Started on schedule', [['Schedule', 'Every day, 9:30 AM ET'], ['This run', at]]];

export const funding: Workflow = {
  slug: 'funding-tasks',
  name: 'Funding → Practifi Tasks',
  kicker: 'Automation · n8n',
  color: 'var(--flow)',
  icon: 'banknote',
  card: 'Every morning, the newest funding report in Slack becomes one Practifi follow-up task per funded account of $100 or more. Accounts it can’t match go to a person instead of a guess.',
  production: 'runs every morning at 9:30 AM ET and writes the operations team’s new-funding tasks.',
  summary: 'Every morning, the newest funding report in Slack becomes one Practifi follow-up task per funded account of $100 or more, and accounts it can’t match go to a person.',
  overview: 'Each morning an agent posts a table of the accounts that were funded the day before to a Slack channel. This workflow reads the newest report, keeps deposits of $100 or more, finds each client in Practifi and creates one follow-up task per account for the operations team. An account it can’t match to a Practifi household goes to a reviewer as a Slack message.',
  stack: ['n8n', 'JavaScript', 'Slack API', 'Salesforce API'],
  meta: [['Runs', 'Daily, 9:30 AM ET'], ['Reads', 'Funding report in Slack'], ['Writes', 'Practifi tasks'], ['Built with', 'n8n · JavaScript']],
  problem: 'The new-cash report arrived as a table in Slack every morning. Someone turned each row into a follow-up task by hand, looked up the client, and had to remember which deposits already had a task.',
  built: [
    'Reads only the newest report, and recognizes the morning’s “no new cash” message',
    'Parses fixed-width and pipe tables, and repairs a long name that runs into the account number',
    'Deposits under $100 are left out',
    'Finds each client’s Practifi contact and household by app user ID',
    'One task per account, assigned to the Operations queue and due the day it runs',
    'Never creates the same funding twice: same subject and same funding date means skip',
    'An account with no Practifi match goes to a reviewer as a Slack message, not a guessed task',
    'A row it can’t read stops the run before anything is written',
  ],
  decisions: [
    ['Stop on a bad row, don’t skip it', 'A row the parser can’t read could be a real deposit. The run fails before writing anything, and the shared error-alert workflow sends a Slack alert.'],
    ['The funding date is part of the duplicate check', 'A client can deposit the same amount twice. Matching both the subject and the funding date means a re-read report is skipped, but a new deposit still gets its task.'],
    ['Unmatched goes to a person', 'A task on the wrong household is worse than none. A row that doesn’t match a contact with a household goes to a reviewer to create by hand.'],
    ['Check everything before the first write', 'Parsing, the date check and the duplicate check all run before Practifi is touched, so a bad report never leaves half a batch behind.'],
  ],
  security: 'The workflow reads the channel and Practifi, and writes only new tasks and review messages; it never edits or deletes anything. This page uses invented clients, accounts and IDs.',
  arch: [['Funding agent', 'posts the report'], ['Slack', 'funding channel'], ['n8n', 'daily · 9 steps'], ['Practifi', 'Operations queue']],
  demo: 'The run plays in your browser from prepared sample data: the same steps, rules and task text as the production workflow, with invented clients, accounts, IDs and amounts. Nothing here reaches Slack, n8n or Practifi.',
  systems: { in: 'Slack', run: 'n8n', out: 'Practifi' },
  alerts: { sender: 'Funding agent', title: 'New Cash report' },
  tagAfter: 'parse',
  outLabel: 'New task in Practifi',
  steps: [
    { id: 'schedule', name: 'Daily schedule', icon: 'clock', desc: 'Starts at 9:30 AM ET every day.' },
    { id: 'read', name: 'Read the funding channel', icon: 'message-square', desc: 'Slack: the 30 newest messages.' },
    { id: 'parse', name: 'Parse the newest report', icon: 'code', desc: 'Picks the newest report, reads its table, checks every row and leaves out deposits under $100.' },
    { id: 'lookup', name: 'Find the clients in Practifi', icon: 'user-search', desc: 'Practifi: contacts with these app user IDs.' },
    { id: 'route', name: 'Match and route', icon: 'git-branch', desc: 'A row with a contact and household becomes a task draft; the rest go to review.' },
    { id: 'existing', name: 'Check existing tasks', icon: 'list-checks', desc: 'Practifi: tasks with the same subjects.' },
    { id: 'dedupe', name: 'Skip what already has a task', icon: 'copy-check', desc: 'Same subject and same funding date means skip.' },
    { id: 'create', name: 'Create the tasks', icon: 'square-plus', desc: 'Practifi: one task per account, in the Operations queue.' },
    { id: 'review', name: 'Send unmatched accounts for review', icon: 'send', desc: 'Slack: one message per account to the ops reviewer.' },
  ],
  scenarios: [
    {
      id: 'normal',
      label: 'A normal funding day',
      blurb: 'Three deposits in the newest report, one of them under $100, plus yesterday’s report still in the channel.',
      runs: [{
        at: 'Fri Nov 13, 9:30 AM ET',
        messages: [
          report('Thu 8:02 AM', '2026-11-11', [GRACE], ['handled', 'Older report'], true),
          report('Fri 8:05 AM', '2026-11-12', [DANA, PRIYA, OWEN], ['new', 'Newest report']),
        ],
        steps: {
          schedule: SCHEDULE('Fri Nov 13, 9:30 AM ET'),
          read: ['done', '2 reports found', [['Channel', 'Funding report channel'], ['Read', 'The 30 newest messages'], ['Reports', '2: funded 11/11 and 11/12']]],
          parse: ['done', '3 rows · 1 under $100', [['Report used', 'Funded 2026-11-12, the newest'], ['Format', 'Fixed-width table'], ['Rows read', '3'], ['Under $100', '1: Owen Castillo, $40.00'], ['Kept', '2']]],
          lookup: ['done', '2 of 2 clients found', [['Looked up', '2 app user IDs'], ['Contacts found', '2, each with a household']]],
          route: ['done', '2 matched · 0 for review', [['Matched', 'Dana Whitfield → Whitfield Household'], ['Matched ', 'Priya Raman → Raman Household'], ['For review', '0']]],
          existing: ['done', 'No tasks with these subjects', [['Searched for', '2 task subjects'], ['Found', '0']]],
          dedupe: ['done', 'Create 2 · skip 0', [['Create', '2: no task for this funding date yet'], ['Skip', '0']]],
          create: ['done', '2 tasks created', [['Assigned to', 'Operations queue'], ['Due', 'Fri 11/13, the day it runs'], ['Priority', 'Normal']]],
          review: ['skipped', 'Nothing to review', [['Unmatched accounts', '0']]],
        },
        result: {
          kind: 'output',
          blocks: [task(DANA, '2026-11-12', 'Fri Nov 13'), task(PRIYA, '2026-11-12', 'Fri Nov 13')],
          summary: [['Rows read', '3'], ['Under $100', '1'], ['Tasks created', '2'], ['Sent for review', '0']],
          live: 'Run finished: 2 tasks created, 1 deposit under $100 left out.',
        },
      }],
    },
    {
      id: 'unmatched',
      label: 'An account with no Practifi match',
      blurb: 'Two deposits; one client’s app user ID isn’t on any Practifi contact.',
      runs: [{
        at: 'Tue Nov 17, 9:30 AM ET',
        messages: [report('Tue 8:03 AM', '2026-11-16', [GRACE, THEO], ['new', 'Newest report'])],
        steps: {
          schedule: SCHEDULE('Tue Nov 17, 9:30 AM ET'),
          read: ['done', '1 report found', [['Channel', 'Funding report channel'], ['Reports', '1: funded 11/16']]],
          parse: ['done', '2 rows · all $100 or more', [['Report used', 'Funded 2026-11-16'], ['Rows read', '2'], ['Under $100', '0'], ['Kept', '2']]],
          lookup: ['done', '1 of 2 clients found', [['Looked up', '2 app user IDs'], ['Contacts found', '1'], ['Not found', 'user-c27b6d14']]],
          route: ['done', '1 matched · 1 for review', [['Matched', 'Grace Okafor → Okafor Household'], ['For review', 'Theo Brandt: no Practifi contact with this app user ID']]],
          existing: ['done', 'No task with this subject', [['Searched for', '1 task subject'], ['Found', '0']]],
          dedupe: ['done', 'Create 1 · skip 0', [['Create', '1'], ['Skip', '0']]],
          create: ['done', '1 task created', [['Assigned to', 'Operations queue'], ['Due', 'Tue 11/17']]],
          review: ['done', '1 message sent', [['To', 'The ops reviewer'], ['Account', 'Theo Brandt (3PN7134)']]],
        },
        result: {
          kind: 'output',
          blocks: [task(GRACE, '2026-11-16', 'Tue Nov 17'), review(THEO, '2026-11-16')],
          summary: [['Rows read', '2'], ['Tasks created', '1'], ['Sent for review', '1'], ['Guessed matches', '0']],
          callout: 'The matched account still gets its task. Theo’s deposit waits for a person to find the right household.',
          live: 'Run finished: 1 task created, 1 account sent for review.',
        },
      }],
    },
    {
      id: 'replay',
      label: 'Weekend: the same report again',
      blurb: 'Saturday morning, no newer report has been posted, so the run reads Friday’s report a second time.',
      runs: [{
        at: 'Sat Nov 14, 9:30 AM ET',
        messages: [report('Fri 8:05 AM', '2026-11-12', [DANA, PRIYA, OWEN], ['handled', 'Newest report, already done'])],
        steps: {
          schedule: SCHEDULE('Sat Nov 14, 9:30 AM ET'),
          read: ['done', '1 report found', [['Channel', 'Funding report channel'], ['Newest report', 'Funded 2026-11-12, posted Friday']]],
          parse: ['done', '3 rows · 1 under $100', [['Report used', 'Funded 2026-11-12'], ['Kept', '2']]],
          lookup: ['done', '2 of 2 clients found', [['Contacts found', '2, each with a household']]],
          route: ['done', '2 matched · 0 for review', [['Matched', '2'], ['For review', '0']]],
          existing: ['done', '2 tasks with these subjects', [['Searched for', '2 task subjects'], ['Found', '2, created Fri 11/13']]],
          dedupe: ['done', 'Create 0 · skip 2', [['Skip', '2: same subject and funding date 2026-11-12'], ['Create', '0']]],
          create: ['skipped', 'Nothing to create', [['Tasks created', '0']]],
          review: ['skipped', 'Nothing to review', [['Unmatched accounts', '0']]],
        },
        result: {
          kind: 'output',
          notice: { tone: 'ok', title: 'Nothing new to write', text: 'Both accounts already have a task for funding date 2026-11-12, so the run skips them.' },
          blocks: [],
          summary: [['Rows read', '3'], ['Already have a task', '2'], ['Tasks created', '0'], ['Duplicates written', '0']],
          callout: 'If Dana deposits another $2,500.00 next week, that report’s funding date is different, so she still gets a new task.',
          live: 'Run finished: both accounts already had a task, nothing written.',
        },
      }],
    },
    {
      id: 'nocash',
      label: 'No new cash today',
      blurb: 'The agent posted that no client cash came in, so there is nothing to do.',
      runs: [{
        at: 'Wed Nov 18, 9:30 AM ET',
        messages: [{ kind: 'card', time: 'Wed 8:01 AM', from: 'Funding agent', icon: 'banknote', head: 'No new client cash posted', lines: ['Process date 2026-11-17'], tag: ['new', 'Newest message'] }],
        steps: {
          schedule: SCHEDULE('Wed Nov 18, 9:30 AM ET'),
          read: ['done', '1 message found', [['Channel', 'Funding report channel'], ['Newest', 'No new client cash posted']]],
          parse: ['done', 'No new cash: the run ends here', [['Newest message', 'The “no new cash” message'], ['Rows', '0']]],
          lookup: ['skipped', 'Not needed', [['Looked up', 'Nothing']]],
          route: ['skipped', 'Not needed', [['Rows', '0']]],
          existing: ['skipped', 'Not needed', [['Searched', 'Nothing']]],
          dedupe: ['skipped', 'Not needed', [['Rows', '0']]],
          create: ['skipped', 'Nothing to create', [['Tasks created', '0']]],
          review: ['skipped', 'Nothing to review', [['Unmatched accounts', '0']]],
        },
        result: {
          kind: 'output',
          notice: { tone: 'ok', title: 'Nothing to do', text: 'No client cash came in, so the run ends after reading the report. It still counts as a successful run.' },
          blocks: [],
          summary: [['Reports read', '1'], ['Tasks created', '0']],
          live: 'Run finished: no new cash, nothing written.',
        },
      }],
    },
    {
      id: 'error',
      label: 'A row the parser can’t read',
      blurb: 'One row is missing its account number, so it has five columns instead of six.',
      runs: [{
        at: 'Thu Nov 19, 9:30 AM ET',
        messages: [{
          kind: 'card', time: 'Thu 8:04 AM', from: 'Funding agent', icon: 'banknote', head: 'New Cash — client accounts funded 2026-11-18',
          lines: [line(DANA), 'Lena Ortiz · Individual · $3,200.00 · ACH deposit'], ids: ['2 rows · line 4 has 5 columns'], tag: ['flag', 'Can’t be read'],
        }],
        steps: {
          schedule: SCHEDULE('Thu Nov 19, 9:30 AM ET'),
          read: ['done', '1 report found', [['Channel', 'Funding report channel'], ['Reports', '1: funded 11/18']]],
          parse: ['failed', 'Line 4: expected 6 columns, found 5', [['Report used', 'Funded 2026-11-18'], ['Line 4', 'Lena Ortiz, no account number'], ['Error', 'Funding report parsing failed (2026-11-18) at line 4: expected 6 columns, found 5'], ['Written', 'Nothing']]],
          lookup: ['notrun', 'Not reached', [['Looked up', 'Nothing']]],
          route: ['notrun', 'Not reached', [['Rows', 'None routed']]],
          existing: ['notrun', 'Not reached', [['Searched', 'Nothing']]],
          dedupe: ['notrun', 'Not reached', [['Rows', 'None']]],
          create: ['notrun', 'Not reached', [['Tasks created', '0']]],
          review: ['notrun', 'Not reached', [['Messages sent', '0']]],
        },
        result: {
          kind: 'error',
          title: 'Run stopped at “Parse the newest report”',
          text: 'Nothing was written: every row is checked before anything reaches Practifi, so Dana’s valid row waits too. Tomorrow’s run reads the newest report again.',
          alert: { channel: 'Direct message to the ops lead', time: '9:30 AM', title: '🚨 Workflow failed: Funding → Practifi Tasks', fields: [['Node', 'Parse the newest report'], ['Error', 'Funding report parsing failed (2026-11-18) at line 4: expected 6 columns, found 5'], ['Link', 'Open execution 48213'], ['Mode', 'trigger']] },
          callout: 'Sent by the shared error-alert workflow, which watches six production workflows, this one included.',
          live: 'Run stopped: a row could not be read. Nothing was written and an alert was sent.',
        },
      }],
    },
  ],
};

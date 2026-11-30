// Withdrawal Requests: the n8n workflow that turns the app's withdrawal alerts into verification tasks. Steps, rules
// and task text follow the production workflow; every client, account, ID and time below is invented.
import type { AlertMessage, DescLine, Pair, TaskResult, Workflow } from './model';

const QUEUE: Pair[] = [['Looked for', 'Queues named “Client Service”'], ['Found', '1: Client Service queue']];

type AlertInput = Omit<AlertMessage, 'kind' | 'method'>;
const alert = (a: AlertInput): AlertMessage => ({ kind: 'alert', method: 'ACH bank transfer', ...a });

interface TaskInput {
  client: string;
  /** e.g. "Individual" */
  type: string;
  account: string;
  amount: string;
  to: string;
  requested: string;
  note?: string;
  userId: string;
  eventIds: string[];
  /** A line the workflow adds when the client lookup needs a person's attention. */
  practifi?: string;
  due: string;
  priority: 'Normal' | 'High';
  related: string;
}

// The production task: its subject, and a description the team can act on without opening anything else.
function task(t: TaskInput): TaskResult['task'] {
  const lines: DescLine[] = [
    [`Reach out to ${t.client} to verify this withdrawal request.`], [''],
    ['What to do:'], ['1. Verify the client’s identity.'],
    ['2. Verify the withdrawal amount, the account it is coming from, and the last four of the account it is going to.'], [''],
    ['Details'], [`Client: ${t.client}`], [`From: ${t.type} account ${t.account}`], [`Amount: ${t.amount}`],
    ['Transfer type: ACH bank transfer'], [`To: ${t.to}`], [`Requested: ${t.requested}`],
    ...(t.note ? [[t.note, true] as DescLine] : []),
    [`App user ID: ${t.userId}`],
    [t.eventIds.length > 1 ? `Event IDs: ${t.eventIds.join(', ')}` : `Event ID: ${t.eventIds[0]}`],
    ...(t.practifi ? [[t.practifi, true] as DescLine] : []),
  ];
  return {
    subject: `Verify withdrawal request: ${t.client}, ${t.amount} from ${t.type} ${t.account}`,
    assignedTo: 'Client Service queue',
    due: t.due,
    priority: t.priority,
    related: t.related,
    lines,
  };
}

export const withdrawals: Workflow = {
  slug: 'withdrawal-requests',
  name: 'Withdrawal Requests → Practifi Tasks',
  kicker: 'Automation · n8n',
  color: 'var(--flow)',
  icon: 'workflow',
  card: 'Every hour, withdrawal alerts from the client app become short verification tasks for the client service team: one task per request, even when a client presses submit three times.',
  production: 'runs every hour from 7 AM to 9 PM ET and writes the client service team’s withdrawal verification tasks.',
  summary: 'Every hour, withdrawal alerts from the app become short verification tasks for the client service team: one task per request, even when a client presses submit three times.',
  overview: 'When a client asks to withdraw money in the app, an alert lands in a Slack channel. This workflow turns each alert into a short Practifi task for the client service team: reach the client, then verify who they are, the amount, the account it comes from and the last four of the account it goes to.',
  stack: ['n8n', 'JavaScript', 'Slack API', 'Salesforce API'],
  meta: [['Runs', 'Hourly, 7 AM–9 PM ET'], ['Reads', 'Slack alert channel'], ['Writes', 'Practifi tasks'], ['Built with', 'n8n · JavaScript']],
  problem: 'Alerts arrived all day and overnight, often two or three for one request because clients pressed submit again. The team worked them by hand from the channel, so a request could be missed, worked twice, or verified late.',
  built: [
    'Reads only the alert format the app posts; chatter, replies and older formats are ignored',
    'Repeats within 30 minutes become one task, with one note listing every submission',
    'Holds a request until its 30-minute window closes, so a repeat can never make a second task',
    'Finds the client’s Practifi contact and household by app user ID',
    'Due today if requested on a business day before 3 PM ET, otherwise the next business day; holidays skipped',
    '$50,000 and up is High priority',
    'Never writes twice: event IDs and a channel bookmark are saved only after Practifi accepts the task',
    'Destination account numbers are cut to the last four',
  ],
  decisions: [
    ['Hold, don’t update', 'Updating a task after the fact makes the team read it twice. Holding each request for 30 minutes means one complete task, written once.'],
    ['Live, with a kill switch', 'Scheduled runs write to Practifi. One variable turns every run into a dry run, and test runs from the editor never write.'],
    ['Save progress only after Practifi says yes', 'If Practifi is down, nothing is marked done and the next run retries. Every run re-reads the last two hours; event IDs keep that from creating duplicates.'],
    ['Practifi is the record', 'Each task carries its event IDs in its description, and the duplicate check reads them back from Practifi, so the record of what’s handled lives where the team works.'],
  ],
  security: 'The workflow reads the channel and Practifi, and the only thing it ever writes is a new task; it never edits or deletes anything. Destination account numbers are cut to the last four before they reach a task. This page uses invented clients, accounts and IDs.',
  arch: [['Client app', 'withdrawal request'], ['Slack', 'alert channel'], ['n8n', 'hourly · 10 steps'], ['Practifi', 'Client Service queue']],
  demo: 'The run plays in your browser from prepared sample data: the same steps, rules and task text as the production workflow, with invented clients, accounts, IDs and times. Nothing here reaches Slack, n8n or Practifi.',
  systems: { in: 'Slack', run: 'n8n', out: 'Practifi' },
  alerts: { sender: 'App alerts', title: 'Withdrawal requested in the app' },
  outLabel: 'New task in Practifi',
  steps: [
    { id: 'schedule', name: 'Hourly schedule', icon: 'clock', desc: 'Starts at the top of every hour, 7 AM to 9 PM ET.' },
    { id: 'plan', name: 'Plan the run', icon: 'bookmark', desc: 'Picks up from the last bookmark and re-reads two hours, so nothing slips through.' },
    { id: 'read', name: 'Read the alert channel', icon: 'message-square', desc: 'Slack: every message since the planned start.' },
    { id: 'build', name: 'Build task drafts', icon: 'code', desc: 'Keeps real alerts, drops ones already handled, groups repeats, holds open windows, sets due date and priority.' },
    { id: 'queue', name: 'Find the Client Service queue', icon: 'users', desc: 'Practifi: the queue the tasks are assigned to.' },
    { id: 'match', name: 'Match the client', icon: 'user-search', desc: 'Practifi: the contact and household with this app user ID.' },
    { id: 'existing', name: 'Check existing tasks', icon: 'list-checks', desc: 'Practifi: withdrawal tasks from the last 60 days, so nothing is created twice.' },
    { id: 'decide', name: 'Hold, skip or create', icon: 'git-branch', desc: 'One decision per request.' },
    { id: 'create', name: 'Create the task', icon: 'square-plus', desc: 'Practifi: one short verification task per request.' },
    { id: 'mark', name: 'Mark handled', icon: 'circle-check', desc: 'Saves the event IDs and moves the bookmark, only after Practifi accepts.' },
  ],
  scenarios: [
    {
      id: 'normal',
      label: 'A normal request',
      blurb: 'One new withdrawal request, plus an alert the last run already handled and a message that isn’t an alert.',
      runs: [{
        at: 'Tue Nov 17, 10:00 AM ET',
        messages: [
          alert({ time: '8:21 AM', name: 'Owen Castillo', account: '7KR20931 (Individual)', amount: '$1,200.00', to: 'checking ending 3318 (Lakeshore Credit Union)', requested: '11/17 8:21am ET', userId: 'user-91d4e2c0', eventId: '2b7e40a1-5c19', tag: ['handled', 'Already handled'], dim: true }),
          alert({ time: '9:12 AM', name: 'Dana Whitfield', account: '5HT40217 (Individual)', amount: '$4,500.00', to: 'checking ending 6620 (First Harbor Bank)', requested: '11/17 9:12am ET', userId: 'user-3c9e1a7b', eventId: '8f2c1d90-e41a', tag: ['new', 'New request'] }),
          { kind: 'chatter', time: '9:15 AM', who: 'Teammate', text: 'Heads up: the app is down for maintenance tonight, 10–11 PM.', tag: ['handled', 'Not an alert'], dim: true },
        ],
        steps: {
          schedule: ['done', 'Started on schedule', [['Schedule', 'Every hour, 7 AM–9 PM ET'], ['This run', 'Tue Nov 17, 10:00 AM ET']]],
          plan: ['done', 'Reading from 6:21 AM', [['Last bookmark', '8:21 AM, the newest message the 9:00 run read'], ['Re-read overlap', '2 hours'], ['Mode', 'Live: scheduled run, kill switch off']]],
          read: ['done', '3 messages', [['Channel', 'Withdrawal alert channel'], ['Messages since 6:21 AM', '3']]],
          build: ['done', '1 new request · 1 already handled · 1 not an alert', [['Withdrawal alerts', '2'], ['Already handled', '1: Owen Castillo, 8:21 AM (the 9:00 run made his task)'], ['Not an alert', '1'], ['New requests', '1: Dana Whitfield'], ['Due', 'Tue 11/17: requested before 3 PM on a business day'], ['Priority', 'Normal: under $50,000']]],
          queue: ['done', 'Client Service queue', QUEUE],
          match: ['done', 'Dana Whitfield → Whitfield Household', [['App user ID', 'user-3c9e1a7b'], ['Contact', 'Dana Whitfield'], ['Household', 'Whitfield Household']]],
          existing: ['done', 'No task for this request yet', [['Checked', 'Withdrawal tasks, last 60 days'], ['Found', '23'], ['With this event ID', 'None']]],
          decide: ['done', 'Create 1', [['Create', '1'], ['Hold', '0'], ['Skip', '0']]],
          create: ['done', 'Task created', [['Assigned to', 'Client Service queue'], ['Due', 'Tue 11/17'], ['Priority', 'Normal']]],
          mark: ['done', '1 event ID saved · bookmark → 9:15 AM', [['Event IDs saved', '8f2c1d90-e41a'], ['Bookmark moved to', '9:15 AM, the newest message read']]],
        },
        result: {
          kind: 'task',
          task: task({ client: 'Dana Whitfield', type: 'Individual', account: '5HT40217', amount: '$4,500.00', to: 'checking ending 6620 (First Harbor Bank)', requested: 'Tue 11/17 9:12am ET', userId: 'user-3c9e1a7b', eventIds: ['8f2c1d90-e41a'], due: 'Tue Nov 17', priority: 'Normal', related: 'Dana Whitfield · Whitfield Household' }),
          summary: [['Alerts read', '3'], ['Tasks created', '1'], ['Already handled', '1'], ['Ignored', '1']],
        },
      }],
    },
    {
      id: 'repeats',
      label: 'Client pressed submit 3 times',
      blurb: 'The same request three times in seven minutes. The team should see one task, not three.',
      runs: [{
        at: 'Tue Nov 17, 10:00 AM ET',
        messages: (['9:02', '9:04', '9:09'] as const).map((t, i) => alert({
          time: `${t} AM`, name: 'Marcus Bell', account: '2LM88104 (Roth IRA)', amount: '$15,000.00', to: 'checking ending 1094 (Northgate Bank)', requested: `11/17 ${t}am ET`, userId: 'user-4e7ab9c3',
          eventId: ['a13f9e02-77c4', 'b86d1c45-0e9a', 'c2f07b8e-31d6'][i], tag: i ? ['repeat', 'Repeat → grouped'] : ['new', 'New request'],
        })),
        steps: {
          schedule: ['done', 'Started on schedule', [['Schedule', 'Every hour, 7 AM–9 PM ET'], ['This run', 'Tue Nov 17, 10:00 AM ET']]],
          plan: ['done', 'Reading from 6:58 AM', [['Last bookmark', '8:58 AM'], ['Re-read overlap', '2 hours'], ['Mode', 'Live: scheduled run']]],
          read: ['done', '3 messages', [['Messages since 6:58 AM', '3']]],
          build: ['done', '1 request, submitted 3 times', [['Withdrawal alerts', '3'], ['Grouped as repeats', '2: same client, account and amount within 30 minutes'], ['Window closed', '9:32am ET, before this run'], ['Due', 'Tue 11/17'], ['Priority', 'Normal']]],
          queue: ['done', 'Client Service queue', QUEUE],
          match: ['done', 'Marcus Bell → Bell Household', [['App user ID', 'user-4e7ab9c3'], ['Contact', 'Marcus Bell'], ['Household', 'Bell Household']]],
          existing: ['done', 'No task for this request yet', [['Checked', 'Withdrawal tasks, last 60 days'], ['Found', '23'], ['With these event IDs', 'None']]],
          decide: ['done', 'Create 1 (3 event IDs)', [['Create', '1, covering all 3 submissions'], ['Hold', '0'], ['Skip', '0']]],
          create: ['done', 'Task created', [['Assigned to', 'Client Service queue'], ['Due', 'Tue 11/17']]],
          mark: ['done', '3 event IDs saved · bookmark → 9:09 AM', [['Event IDs saved', '3'], ['Bookmark moved to', '9:09 AM']]],
        },
        result: {
          kind: 'task',
          task: task({ client: 'Marcus Bell', type: 'Roth IRA', account: '2LM88104', amount: '$15,000.00', to: 'checking ending 1094 (Northgate Bank)', requested: 'Tue 11/17 9:02am ET', note: 'Note: the client submitted this request 3 times (9:02am, 9:04am and 9:09am ET).', userId: 'user-4e7ab9c3', eventIds: ['a13f9e02-77c4', 'b86d1c45-0e9a', 'c2f07b8e-31d6'], due: 'Tue Nov 17', priority: 'Normal', related: 'Marcus Bell · Bell Household' }),
          summary: [['Alerts read', '3'], ['Tasks created', '1'], ['Repeats folded in', '2'], ['Duplicates written', '0']],
        },
      }],
    },
    {
      id: 'held',
      label: 'Request still inside its 30-minute window',
      blurb: 'The 11:00 run sees a request from 10:41. It waits; the client submits again at 11:06; the 12:00 run writes one task with both.',
      runs: [
        {
          at: 'Tue Nov 17, 11:00 AM ET',
          messages: [alert({ time: '10:41 AM', name: 'Rachel Kim', account: '9WD55012 (Joint)', amount: '$2,750.00', to: 'checking ending 7745 (First Harbor Bank)', requested: '11/17 10:41am ET', userId: 'user-5a0f88e3', eventId: '4d6e2b17-a90c', tag: ['held', 'Held until 11:11am'] })],
          steps: {
            schedule: ['done', 'Started on schedule', [['This run', 'Tue Nov 17, 11:00 AM ET']]],
            plan: ['done', 'Reading from 7:30 AM', [['Last bookmark', '9:30 AM'], ['Re-read overlap', '2 hours']]],
            read: ['done', '1 message', [['Messages since 7:30 AM', '1']]],
            build: ['held', 'Held: window open until 11:11am ET', [['Withdrawal alerts', '1'], ['Held', 'Rachel Kim, first request 10:41am'], ['Why', 'A repeat within 30 minutes joins this request, so it waits until 11:11am ET']]],
            queue: ['done', 'Client Service queue', QUEUE],
            match: ['done', 'Rachel Kim → Kim Household', [['Contact', 'Rachel Kim'], ['Household', 'Kim Household']]],
            existing: ['done', 'No task for this request yet', [['With this event ID', 'None']]],
            decide: ['held', 'Hold 1', [['Create', '0'], ['Hold', '1: window open until 11:11am ET'], ['Skip', '0']]],
            create: ['skipped', 'Nothing to create', [['Tasks written', '0']]],
            mark: ['done', 'Nothing marked · bookmark kept before 10:41 AM', [['Event IDs saved', '0'], ['Bookmark', 'Kept just before 10:41 AM, so the next run reads this alert again']]],
          },
          result: { kind: 'held', title: 'Nothing written this run', text: 'Rachel Kim · $2,750.00 from Joint 9WD55012. Waiting until 11:11am ET in case she submits again.', next: 'Run the 12:00 PM run' },
        },
        {
          at: 'Tue Nov 17, 12:00 PM ET',
          messages: [
            alert({ time: '10:41 AM', name: 'Rachel Kim', account: '9WD55012 (Joint)', amount: '$2,750.00', to: 'checking ending 7745 (First Harbor Bank)', requested: '11/17 10:41am ET', userId: 'user-5a0f88e3', eventId: '4d6e2b17-a90c', tag: ['new', 'New request'] }),
            alert({ time: '11:06 AM', name: 'Rachel Kim', account: '9WD55012 (Joint)', amount: '$2,750.00', to: 'checking ending 7745 (First Harbor Bank)', requested: '11/17 11:06am ET', userId: 'user-5a0f88e3', eventId: '9a1bc3f4-6d28', tag: ['repeat', 'Repeat → grouped'] }),
          ],
          steps: {
            schedule: ['done', 'Started on schedule', [['This run', 'Tue Nov 17, 12:00 PM ET']]],
            plan: ['done', 'Reading from 8:41 AM', [['Last bookmark', 'Just before 10:41 AM, kept for the held alert'], ['Re-read overlap', '2 hours']]],
            read: ['done', '2 messages', [['Messages since 8:41 AM', '2']]],
            build: ['done', '1 request, submitted 2 times', [['Withdrawal alerts', '2'], ['Grouped as repeats', '1: she submitted again at 11:06am'], ['Window closed', '11:11am ET'], ['Due', 'Tue 11/17'], ['Priority', 'Normal']]],
            queue: ['done', 'Client Service queue', QUEUE],
            match: ['done', 'Rachel Kim → Kim Household', [['Contact', 'Rachel Kim'], ['Household', 'Kim Household']]],
            existing: ['done', 'No task for this request yet', [['With these event IDs', 'None']]],
            decide: ['done', 'Create 1 (2 event IDs)', [['Create', '1'], ['Hold', '0'], ['Skip', '0']]],
            create: ['done', 'Task created', [['Assigned to', 'Client Service queue']]],
            mark: ['done', '2 event IDs saved · bookmark → 11:06 AM', [['Event IDs saved', '2'], ['Bookmark moved to', '11:06 AM']]],
          },
          result: {
            kind: 'task',
            task: task({ client: 'Rachel Kim', type: 'Joint', account: '9WD55012', amount: '$2,750.00', to: 'checking ending 7745 (First Harbor Bank)', requested: 'Tue 11/17 10:41am ET', note: 'Note: the client submitted this request 2 times (10:41am and 11:06am ET).', userId: 'user-5a0f88e3', eventIds: ['4d6e2b17-a90c', '9a1bc3f4-6d28'], due: 'Tue Nov 17', priority: 'Normal', related: 'Rachel Kim · Kim Household' }),
            summary: [['Alerts read', '2'], ['Tasks created', '1'], ['Repeats folded in', '1'], ['Duplicates written', '0']],
            callout: 'Without the hold, the 11:00 run would have written a task, and the 11:06 repeat would have arrived too late to join it.',
          },
        },
      ],
    },
    {
      id: 'nomatch',
      label: 'No matching client in Practifi',
      blurb: 'The app user ID isn’t on any Practifi contact yet. The team still gets the task, with a note saying so.',
      runs: [{
        at: 'Wed Nov 18, 2:00 PM ET',
        messages: [alert({ time: '1:05 PM', name: 'Theo Brandt', account: '3PN71346 (Individual)', amount: '$800.00', to: 'checking ending 40417 (Ridgeview Savings)', requested: '11/18 1:05pm ET', userId: 'user-c27b6d14', eventId: '6c3fa8d2-1b57', tag: ['new', 'New request'] })],
        steps: {
          schedule: ['done', 'Started on schedule', [['This run', 'Wed Nov 18, 2:00 PM ET']]],
          plan: ['done', 'Reading from 10:52 AM', [['Last bookmark', '12:52 PM'], ['Re-read overlap', '2 hours']]],
          read: ['done', '1 message', [['Messages since 10:52 AM', '1']]],
          build: ['done', '1 new request', [['New requests', '1: Theo Brandt'], ['Destination', 'The alert shows 5 digits, so the task says “not shown”: only a true last four is copied'], ['Due', 'Wed 11/18: before 3 PM'], ['Priority', 'Normal']]],
          queue: ['done', 'Client Service queue', QUEUE],
          match: ['done', 'No contact found', [['App user ID', 'user-c27b6d14'], ['Contacts with this ID', '0']]],
          existing: ['done', 'No task for this request yet', [['With this event ID', 'None']]],
          decide: ['done', 'Create 1', [['Create', '1, flagged: no contact matched']]],
          create: ['done', 'Task created', [['Linked to', 'Nothing yet: no contact matched']]],
          mark: ['done', '1 event ID saved · bookmark → 1:05 PM', [['Event IDs saved', '1'], ['Bookmark moved to', '1:05 PM']]],
        },
        result: {
          kind: 'task',
          task: task({ client: 'Theo Brandt', type: 'Individual', account: '3PN71346', amount: '$800.00', to: 'checking, account number not shown (Ridgeview Savings)', requested: 'Wed 11/18 1:05pm ET', userId: 'user-c27b6d14', eventIds: ['6c3fa8d2-1b57'], practifi: 'Practifi: no contact matched this app user ID.', due: 'Wed Nov 18', priority: 'Normal', related: '—' }),
          summary: [['Alerts read', '1'], ['Tasks created', '1'], ['Unmatched clients', '1'], ['Requests dropped', '0']],
          callout: 'Nothing is dropped for want of a match: the note tells the team to find or create the client record.',
        },
      }],
    },
    {
      id: 'holiday',
      label: 'Large request the afternoon before Thanksgiving',
      blurb: '$62,500 at 3:40 PM the day before a holiday: High priority, due the next business day.',
      runs: [{
        at: 'Wed Nov 25, 5:00 PM ET',
        messages: [alert({ time: '3:40 PM', name: 'Sofia Marchetti', account: '6JC30458 (Traditional IRA)', amount: '$62,500.00', to: 'checking ending 2286 (Lakeshore Credit Union)', requested: '11/25 3:40pm ET', userId: 'user-e8a14f25', eventId: '7e9d05bc-c3a1', tag: ['new', 'New request'] })],
        steps: {
          schedule: ['done', 'Started on schedule', [['This run', 'Wed Nov 25, 5:00 PM ET']]],
          plan: ['done', 'Reading from 1:12 PM', [['Last bookmark', '3:12 PM'], ['Re-read overlap', '2 hours']]],
          read: ['done', '1 message', [['Messages since 1:12 PM', '1']]],
          build: ['done', 'Due Fri 11/27 · High priority', [['Requested', 'Wed 11/25 3:40pm ET, after the 3 PM cutoff'], ['Next business day', 'Thu 11/26 is Thanksgiving, so Fri 11/27'], ['Priority', 'High: $62,500.00 is $50,000 or more'], ['4:00 PM run', 'Held it: the window was open until 4:10pm']]],
          queue: ['done', 'Client Service queue', QUEUE],
          match: ['done', 'Sofia Marchetti → Marchetti Household', [['Contact', 'Sofia Marchetti'], ['Household', 'Marchetti Household']]],
          existing: ['done', 'No task for this request yet', [['With this event ID', 'None']]],
          decide: ['done', 'Create 1', [['Create', '1']]],
          create: ['done', 'Task created', [['Due', 'Fri 11/27'], ['Priority', 'High']]],
          mark: ['done', '1 event ID saved · bookmark → 3:40 PM', [['Event IDs saved', '1'], ['Bookmark moved to', '3:40 PM']]],
        },
        result: {
          kind: 'task',
          task: task({ client: 'Sofia Marchetti', type: 'Traditional IRA', account: '6JC30458', amount: '$62,500.00', to: 'checking ending 2286 (Lakeshore Credit Union)', requested: 'Wed 11/25 3:40pm ET', userId: 'user-e8a14f25', eventIds: ['7e9d05bc-c3a1'], due: 'Fri Nov 27', priority: 'High', related: 'Sofia Marchetti · Marchetti Household' }),
          summary: [['Alerts read', '1'], ['Tasks created', '1'], ['Priority', 'High'], ['Due', 'Fri 11/27']],
        },
      }],
    },
    {
      id: 'error',
      label: 'Practifi rejects the task',
      blurb: 'Practifi is briefly unavailable when the task is written. Nothing is lost and nothing doubles.',
      runs: [{
        at: 'Thu Nov 19, 10:00 AM ET',
        messages: [alert({ time: '9:20 AM', name: 'Grace Okafor', account: '4TB60977 (Individual)', amount: '$3,000.00', to: 'checking ending 5531 (Northgate Bank)', requested: '11/19 9:20am ET', userId: 'user-7b3e90d2', eventId: '3f8a6e1c-d475', tag: ['new', 'New request'] })],
        steps: {
          schedule: ['done', 'Started on schedule', [['This run', 'Thu Nov 19, 10:00 AM ET']]],
          plan: ['done', 'Reading from 6:55 AM', [['Last bookmark', '8:55 AM'], ['Re-read overlap', '2 hours']]],
          read: ['done', '1 message', [['Messages since 6:55 AM', '1']]],
          build: ['done', '1 new request', [['New requests', '1: Grace Okafor'], ['Due', 'Thu 11/19'], ['Priority', 'Normal']]],
          queue: ['done', 'Client Service queue', QUEUE],
          match: ['done', 'Grace Okafor → Okafor Household', [['Contact', 'Grace Okafor'], ['Household', 'Okafor Household']]],
          existing: ['done', 'No task for this request yet', [['With this event ID', 'None']]],
          decide: ['done', 'Create 1', [['Create', '1']]],
          create: ['failed', 'Practifi answered 503 Service Unavailable', [['Practifi', '503 Service Unavailable'], ['Result', 'The run stops here; nothing was written']]],
          mark: ['notrun', 'Not reached', [['Event IDs saved', '0'], ['Bookmark', 'Not moved']]],
        },
        result: {
          kind: 'error',
          title: 'Run stopped at “Create the task”',
          text: 'Nothing was marked handled and the bookmark didn’t move, so the 11:00 AM run reads the same alert and tries again. Grace still gets exactly one task.',
          alert: {
            channel: 'n8n · Executions', time: '10:00 AM', title: 'Run failed',
            fields: [['Workflow', 'Withdrawal Requests → Practifi Tasks'], ['Status', 'Error'], ['Failed step', 'Create the task'], ['Error', '503 Service Unavailable from Practifi']],
          },
          callout: 'Logged in n8n’s execution history. No one has to step in: the next hourly run retries on its own.',
        },
      }],
    },
  ],
};

// CRM sync: two n8n workflows shown as one page. A daily feed sends every Practifi household and contact ID to the
// advisor platform; a reconciliation every 15 minutes matches every key to a record and checks coverage. Steps,
// checks and messages follow the production workflows; every count below is invented.
import type { CardBlock, CardMessage, Pair, StepState, TableBlock, Workflow } from './model';

type StepData = [StepState, string, Pair[]];
const fmt = (n: number) => n.toLocaleString('en-US');

const ids = (time: string, head: string, count: string, tag: CardMessage['tag'], extra: string[] = []): CardMessage => ({
  kind: 'card', time, from: 'Practifi', icon: 'database', head, lines: [`${count} IDs`, ...extra], ids: ['Id only: no names, no other fields'], tag,
});
const keys = (time: string, count: string, tag: CardMessage['tag']): CardMessage => ({
  kind: 'card', time, from: 'Advisor platform', icon: 'key-round', head: 'Source keys to match', lines: [`${count} keys: households, contacts, deals, transfers, emails, activities, tasks, appointments`], tag,
});

// The feed's half of a 6:30 run.
function feed(at: string, households: number, contacts: number): Record<string, StepData> {
  const split = (n: number) => { const out: number[] = []; for (let left = n; left > 0; left -= 5000) out.push(Math.min(5000, left)); return out; };
  const h = split(households);
  const c = split(contacts);
  return {
    schedule: ['done', '6:30 AM: feed, then reconciliation', [['Feed', 'Daily, 6:30 AM ET'], ['Reconciliation', 'Every 15 minutes'], ['This run', at]]],
    guard: ['done', 'Production: carry on', [['Check', 'The platform address is production’s, exactly'], ['On the dev copy', 'The run ends here, writing nothing']]],
    query: ['done', `${fmt(households + contacts)} IDs read`, [['Households', fmt(households)], ['Contacts', fmt(contacts)], ['Fields', 'The record ID only']]],
    batch: ['done', `${h.length + c.length} batches`, [['Key shapes', 'All valid: 001… households, 003… contacts'], ['Duplicates', 'None'], ['Household batches', h.map(fmt).join(' + ')], ['Contact batches', c.map(fmt).join(' + ')]]],
    send: ['done', `${fmt(households + contacts)} keys saved · 0 rejected`, [['Sent', `${h.length + c.length} batches, one at a time`], ['Each call', 'Up to 5,000 keys, retried up to 3 times'], ['Rejected', '0']]],
  };
}
const SKIP_FEED: Record<string, StepData> = {
  query: ['skipped', 'The feed runs once a day, at 6:30', [['Read from Practifi', 'Nothing this run']]],
  batch: ['skipped', 'Not this run', [['Batches', 'None']]],
  send: ['skipped', 'Not this run', [['Sent', 'Nothing']]],
};

function feedResult(households: number, contacts: number, batches: number): CardBlock {
  return {
    type: 'card', icon: 'upload', label: 'Feed result', status: 'Saved', title: 'Household and contact keys sent to the advisor platform',
    meta: [['Batches', String(batches)], ['Households saved', fmt(households)], ['Contacts saved', fmt(contacts)], ['Rejected', '0']],
  };
}
function health(rows: string, open: string): CardBlock {
  return {
    type: 'card', icon: 'heart-pulse', label: 'Reconciliation result', status: 'Healthy', title: 'Every key matches a current, active record',
    meta: [['Source keys', rows], ['Unmatched', '0'], ['Out of date', '0'], ['Inactive', '0'], ['Open exceptions', open]],
    lines: [['Open exceptions are reported, not failed on: a person works through them.']],
  };
}
function coverage(rows: string[][]): TableBlock {
  return { type: 'table', icon: 'table', label: 'Coverage check', title: 'Coverage by source', tabs: [{ name: 'By source', columns: ['Source', 'Keys', 'Matched', 'Unmatched', 'Out of date'], rows }] };
}
const COVER = (contacts = '12,400'): string[][] => [
  ['CRM households', '7,200', '7,200', '0', '0'],
  ['CRM contacts', contacts, contacts, '0', '0'],
  ['Platform deals', '1,850', '1,850', '0', '0'],
  ['Platform transfers', '960', '960', '0', '0'],
  ['CRM emails', '1,420', '1,420', '0', '0'],
  ['CRM activities', '610', '610', '0', '0'],
  ['CRM tasks', '420', '420', '0', '0'],
  ['Calendar appointments', '140', '140', '0', '0'],
];

const SCHEDULE_RECON = (at: string, label: string): StepData => ['done', label, [['Reconciliation', 'Every 15 minutes, every day'], ['This run', at]]];
const GUARD: StepData = ['done', 'Production: carry on', [['Check', 'The platform address is production’s, exactly']]];
const LINKS = (created: string): StepData => ['done', `3 link types rebuilt · ${created} new`, [['Contact → household', `${created} new, the rest refreshed`], ['Deal → household', 'Refreshed'], ['Transfer → household', 'Refreshed'], ['Links no longer in the CRM', 'Set inactive: 0']]];

export const crm: Workflow = {
  slug: 'crm-sync',
  name: 'CRM Feed + Reconciliation',
  kicker: 'Automation · n8n',
  color: 'var(--flow)',
  icon: 'refresh-cw',
  card: 'Two workflows keep the advisor platform in step with Practifi: a daily feed of every household and contact ID, and a check every 15 minutes that each one matches a current record.',
  production: 'the feed runs every morning at 6:30 AM ET; the reconciliation runs every 15 minutes, every day.',
  summary: 'Two workflows keep the advisor platform in step with Practifi: a daily feed of every household and contact ID, and a check every 15 minutes that each one matches a current record.',
  overview: 'The feed sends the advisor platform a key-only list of every household and contact in Practifi: IDs, no names. Every 15 minutes the reconciliation asks the platform to match every key it holds to a record, rebuild the links between households, contacts, deals and transfers, and check coverage. If any key is unmatched, out of date or inactive, the run fails.',
  stack: ['n8n', 'JavaScript', 'Salesforce API', 'REST API'],
  meta: [['Runs', 'Daily 6:30 AM · every 15 min'], ['Reads', 'Practifi IDs'], ['Writes', 'Advisor platform'], ['Built with', 'n8n · JavaScript']],
  problem: 'The advisor platform keeps its own records of households, contacts, deals and transfers, and each one has to point at the right Practifi record. Without a check, a new contact or a merged household quietly drifts out of step, and nobody finds out until a report is wrong.',
  built: [
    'The feed sends keys only: IDs, never names or other fields',
    'Every ID’s shape is checked before anything is sent; one bad ID stops the feed',
    'Duplicate IDs are removed, including the same record in its 15- and 18-character forms',
    'Keys go in batches of 5,000, one at a time, each retried up to 3 times',
    'Every 15 minutes: match every key, rebuild the links, then check coverage',
    'Healthy means no unmatched, out-of-date or inactive keys; anything else fails the run',
    'Both workflows end quietly on the dev copy, so it can never write to production',
  ],
  decisions: [
    ['Keys only, no names', 'The platform needs to know which records exist, not what’s in them. Sending IDs alone keeps client details out of the feed entirely.'],
    ['Check before sending', 'A malformed ID from the CRM stops the feed before the first batch, so the platform never stores a key it can’t match.'],
    ['Fail loudly on drift', 'A coverage gap fails the run instead of logging a warning, so it shows in the run history and the next run has to clear it.'],
    ['Full sweep every time', 'Each run matches every key, not just what changed. A missed run costs nothing, because the next one does the whole job.'],
  ],
  security: 'The feed reads record IDs from Practifi and nothing else. Both workflows write only to the advisor platform, over authenticated requests, and only in production. This page uses invented counts.',
  arch: [['Practifi', 'household and contact IDs'], ['n8n', 'feed · reconciliation'], ['Advisor platform', 'match · link · check'], ['n8n', 'healthy or fail']],
  demo: 'The runs play in your browser from prepared sample data: the same steps, checks and results as the production workflows, with invented counts. Nothing here reaches Practifi, n8n or the advisor platform.',
  systems: { in: 'Practifi', run: 'n8n', out: 'Advisor platform' },
  alerts: { sender: 'Practifi', title: 'Record IDs' },
  tagAfter: 'batch',
  inputNoun: ['source', 'sources'],
  outLabel: 'Sent to the advisor platform',
  steps: [
    { id: 'schedule', name: 'Schedules', icon: 'clock', desc: 'The feed at 6:30 AM ET; the reconciliation every 15 minutes.' },
    { id: 'guard', name: 'Production only', icon: 'shield-check', desc: 'Carries on only when the platform address is production’s, exactly.' },
    { id: 'query', name: 'Read every CRM ID', icon: 'database', desc: 'Feed · Practifi: every household and contact ID.' },
    { id: 'batch', name: 'Check and batch the keys', icon: 'code', desc: 'Feed · checks each ID’s shape, removes duplicates, makes batches of 5,000.' },
    { id: 'send', name: 'Send the batches', icon: 'upload', desc: 'Feed · advisor platform: one batch at a time.' },
    { id: 'reconcile', name: 'Match every key to a record', icon: 'link', desc: 'Reconciliation · advisor platform: create or refresh each match.' },
    { id: 'links', name: 'Rebuild the links', icon: 'git-merge', desc: 'Reconciliation · contacts, deals and transfers to their households.' },
    { id: 'coverage', name: 'Check coverage', icon: 'scan-search', desc: 'Reconciliation · read-only count of unmatched, out-of-date and inactive keys.' },
    { id: 'health', name: 'Healthy or fail', icon: 'heart-pulse', desc: 'All three counts at zero is healthy; anything else fails the run.' },
  ],
  scenarios: [
    {
      id: 'normal',
      label: '6:30 AM: feed, then reconciliation',
      blurb: 'The morning feed sends every ID; the reconciliation 30 seconds later finds everything in step.',
      runs: [{
        at: 'Fri Nov 13, 6:30 AM ET',
        messages: [ids('6:30 AM', 'Households (Accounts)', '7,200', ['new', 'Read']), ids('6:30 AM', 'Contacts', '12,400', ['new', 'Read'])],
        steps: {
          ...feed('Fri Nov 13, 6:30 AM ET', 7200, 12400),
          reconcile: ['done', '25,000 keys matched · 0 new', [['Keys seen', '25,000'], ['New matches', '0'], ['Refreshed', '25,000'], ['Exceptions opened', '0']]],
          links: LINKS('0'),
          coverage: ['done', '0 unmatched · 0 out of date · 0 inactive', [['Source keys', '25,000'], ['Coverage', '100%'], ['Open exceptions', '4']]],
          health: ['done', 'Healthy', [['Unmatched', '0'], ['Out of date', '0'], ['Inactive', '0'], ['Status', 'healthy']]],
        },
        result: {
          kind: 'output',
          blocks: [feedResult(7200, 12400, 5), health('25,000', '4'), coverage(COVER())],
          summary: [['Keys sent', '19,600'], ['Keys matched', '25,000'], ['Gaps', '0'], ['Open exceptions', '4']],
          live: 'Run finished: 19,600 keys sent, every key matched, coverage healthy.',
        },
      }],
    },
    {
      id: 'new',
      label: 'New contacts picked up',
      blurb: 'Three contacts were added in Practifi yesterday. The feed sends them; the reconciliation matches them and closes an exception.',
      runs: [{
        at: 'Tue Nov 17, 6:30 AM ET',
        messages: [ids('6:30 AM', 'Households (Accounts)', '7,200', ['handled', 'No change']), ids('6:30 AM', 'Contacts', '12,403', ['new', '3 new since yesterday'])],
        steps: {
          ...feed('Tue Nov 17, 6:30 AM ET', 7200, 12403),
          reconcile: ['done', '25,003 keys matched · 3 new', [['Keys seen', '25,003'], ['New records', '3 contacts'], ['New matches', '3'], ['Exceptions resolved', '1: a contact that had no household match']]],
          links: LINKS('3'),
          coverage: ['done', '0 unmatched · 0 out of date · 0 inactive', [['Source keys', '25,003'], ['Coverage', '100%'], ['Open exceptions', '3']]],
          health: ['done', 'Healthy', [['Unmatched', '0'], ['Out of date', '0'], ['Inactive', '0'], ['Status', 'healthy']]],
        },
        result: {
          kind: 'output',
          blocks: [feedResult(7200, 12403, 5), health('25,003', '3'), coverage(COVER('12,403'))],
          summary: [['New contacts', '3'], ['New matches', '3'], ['Exceptions resolved', '1'], ['Gaps', '0']],
          callout: 'The three contacts are linked to their households in the same run, so they show up in the platform the morning after they’re added.',
          live: 'Run finished: 3 new contacts matched and linked, coverage healthy.',
        },
      }],
    },
    {
      id: 'breach',
      label: 'A gap at 7:00, cleared at 7:15',
      blurb: 'The 7:00 check finds 2 unmatched contacts and 5 out-of-date matches, so the run fails. The 7:15 run clears them.',
      runs: [
        {
          at: 'Wed Nov 18, 7:00 AM ET',
          messages: [keys('7:00 AM', '25,000', ['flag', '7 not in step'])],
          steps: {
            schedule: SCHEDULE_RECON('Wed Nov 18, 7:00 AM ET', '7:00 AM: reconciliation only'),
            guard: GUARD,
            ...SKIP_FEED,
            reconcile: ['done', '24,998 keys matched · 0 new', [['Keys seen', '24,998'], ['New matches', '0']]],
            links: LINKS('0'),
            coverage: ['done', '2 unmatched · 5 out of date', [['Source keys', '25,000: 2 added after the match step'], ['Unmatched', '2 contacts'], ['Out of date', '5: changed after the match step'], ['Inactive', '0']]],
            health: ['failed', 'crm_identity_coverage_breach', [['Unmatched', '2'], ['Out of date', '5'], ['Error', 'crm_identity_coverage_breach']]],
          },
          result: {
            kind: 'error',
            title: 'Run failed at “Healthy or fail”',
            text: 'Two contacts have no match and five matches are out of date, so the run fails instead of reporting healthy.',
            alert: { channel: 'n8n · Executions', time: '7:00 AM', title: 'Run failed', fields: [['Workflow', 'CRM Reconciliation'], ['Status', 'Error'], ['Failed step', 'Healthy or fail'], ['Error', 'crm_identity_coverage_breach']] },
            callout: 'Logged in n8n’s execution history. Neither workflow sends an alert; the next run, 15 minutes later, tries again.',
            next: 'Play the 7:15 run',
            live: 'Run failed: 7 keys out of step. Logged in the execution history.',
          },
        },
        {
          at: 'Wed Nov 18, 7:15 AM ET',
          messages: [keys('7:15 AM', '25,000', ['new', 'All in step'])],
          steps: {
            schedule: SCHEDULE_RECON('Wed Nov 18, 7:15 AM ET', '7:15 AM: reconciliation only'),
            guard: GUARD,
            ...SKIP_FEED,
            reconcile: ['done', '25,000 keys matched · 2 new', [['Keys seen', '25,000'], ['New matches', '2'], ['Refreshed', '24,998, including the 5 that were out of date']]],
            links: LINKS('2'),
            coverage: ['done', '0 unmatched · 0 out of date · 0 inactive', [['Source keys', '25,000'], ['Coverage', '100%'], ['Open exceptions', '4']]],
            health: ['done', 'Healthy', [['Unmatched', '0'], ['Out of date', '0'], ['Inactive', '0'], ['Status', 'healthy']]],
          },
          result: {
            kind: 'output',
            notice: { tone: 'ok', title: 'Back in step', text: 'The 7:15 run matched the 2 contacts and refreshed the 5 matches. Nobody had to step in.' },
            blocks: [health('25,000', '4'), coverage(COVER())],
            summary: [['New matches', '2'], ['Refreshed', '24,998'], ['Gaps', '0'], ['Minutes out of step', '15']],
            live: 'Run finished: back in step 15 minutes later, coverage healthy.',
          },
        },
      ],
    },
    {
      id: 'badkey',
      label: 'A bad ID from the CRM',
      blurb: 'One household ID doesn’t have the shape a household ID should, so the feed stops before sending anything.',
      runs: [
        {
          at: 'Thu Nov 19, 6:30 AM ET',
          messages: [ids('6:30 AM', 'Households (Accounts)', '7,200', ['flag', '1 bad ID'], ['1 ID doesn’t start with 001']), ids('6:30 AM', 'Contacts', '12,400', ['handled', 'Read'])],
          steps: {
            schedule: ['done', '6:30 AM: feed, then reconciliation', [['Feed', 'Daily, 6:30 AM ET'], ['This run', 'Thu Nov 19, 6:30 AM ET']]],
            guard: GUARD,
            query: ['done', '19,600 IDs read', [['Households', '7,200'], ['Contacts', '12,400']]],
            batch: ['failed', 'Unexpected key shapes: 1', [['Bad IDs', '1 household ID'], ['Error', 'Authoritative source returned unexpected key shapes: 1'], ['Sent', 'Nothing']]],
            send: ['notrun', 'Not reached', [['Sent', 'Nothing']]],
            reconcile: ['notrun', 'Its own workflow: see the next run', [['Runs', 'On its own schedule, 6:30 included']]],
            links: ['notrun', 'Its own workflow: see the next run', [['Runs', 'On its own schedule']]],
            coverage: ['notrun', 'Its own workflow: see the next run', [['Runs', 'On its own schedule']]],
            health: ['notrun', 'Its own workflow: see the next run', [['Runs', 'On its own schedule']]],
          },
          result: {
            kind: 'error',
            title: 'Feed stopped at “Check and batch the keys”',
            text: 'Every ID is checked before the first batch goes out, so the platform keeps yesterday’s keys and stores nothing it can’t match.',
            alert: { channel: 'n8n · Executions', time: '6:30 AM', title: 'Run failed', fields: [['Workflow', 'CRM Parent Feed'], ['Status', 'Error'], ['Failed step', 'Check and batch the keys'], ['Error', 'Authoritative source returned unexpected key shapes: 1']] },
            callout: 'Logged in n8n’s execution history. Tomorrow’s feed sends a full snapshot again, so nothing is lost once the ID is fixed in the CRM.',
            next: 'Play the 6:30 reconciliation',
            live: 'Feed stopped: one bad ID. Nothing was sent.',
          },
        },
        {
          at: 'Thu Nov 19, 6:30 AM ET',
          messages: [keys('6:30 AM', '25,000', ['handled', 'Yesterday’s keys'])],
          steps: {
            schedule: SCHEDULE_RECON('Thu Nov 19, 6:30 AM ET', '6:30 AM: the reconciliation’s own run'),
            guard: GUARD,
            query: ['skipped', 'The feed stopped; this is the other workflow', [['Read from Practifi', 'Nothing this run']]],
            batch: ['skipped', 'Not this workflow', [['Batches', 'None']]],
            send: ['skipped', 'Not this workflow', [['Sent', 'Nothing']]],
            reconcile: ['done', '25,000 keys matched · 0 new', [['Keys seen', '25,000, unchanged since yesterday'], ['New matches', '0']]],
            links: LINKS('0'),
            coverage: ['done', '0 unmatched · 0 out of date · 0 inactive', [['Source keys', '25,000'], ['Coverage', '100%'], ['Open exceptions', '4']]],
            health: ['done', 'Healthy', [['Unmatched', '0'], ['Out of date', '0'], ['Inactive', '0'], ['Status', 'healthy']]],
          },
          result: {
            kind: 'output',
            notice: { tone: 'warn', title: 'Healthy on yesterday’s keys', text: 'The reconciliation is a separate workflow, so it still runs. It checks the keys the platform already has; the feed’s failure shows only in the run history.' },
            blocks: [health('25,000', '4')],
            summary: [['Keys sent today', '0'], ['Keys matched', '25,000'], ['Gaps', '0']],
            live: 'Run finished: the reconciliation is healthy on yesterday’s keys.',
          },
        },
      ],
    },
  ],
};

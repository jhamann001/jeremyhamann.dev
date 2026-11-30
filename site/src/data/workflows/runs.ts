// When each workflow runs and where it stands: the home page's run sheet draws its rows from this, and each
// automation page its kicker and status. Rows are in the order the workflows run through the day.
import { workflows } from './index';

export type Status = 'live' | 'pending' | 'manual';
export interface Run {
  slug: string;
  when: string;
  per?: string;
  sub?: string;
  status: Status;
  /** Hours ET on a 0–24 scale, so 6.5 is 06:30. */
  ticks?: number[];
  /** Also runs all day: drawn as a dotted line under the ticks. */
  every?: boolean;
  /** Shown in place of a track when the workflow has no fixed time. */
  note?: string;
}

export const RUNS: Run[] = [
  { slug: 'crm-sync', when: '06:30 ET', per: 'daily', sub: 'Reconciliation every 15 minutes, all day', status: 'live', ticks: [6.5], every: true },
  { slug: 'form-adv-intake', when: '08:00 ET', per: 'daily', status: 'live', ticks: [8] },
  { slug: 'funding-tasks', when: '09:30 ET', per: 'daily', status: 'live', ticks: [9.5] },
  { slug: 'withdrawal-requests', when: '07:00–21:00 ET', per: 'hourly', status: 'live', ticks: Array.from({ length: 15 }, (_, i) => 7 + i) },
  { slug: 'transfer-closeout', when: 'On event', sub: 'A transfer reaches “In transfer”', status: 'pending', note: 'Runs when a transfer changes stage' },
  { slug: 'schwab-billing', when: 'Manual runs', sub: 'Not scheduled yet', status: 'manual', note: 'Run by hand each month' },
];

export const STATUS: Record<Status, [cls: string, label: string]> = {
  live: ['ok', 'Live'],
  pending: ['am', 'First run pending'],
  manual: ['mu', 'Manual runs'],
};

// Every workflow needs exactly one row here, so a new one can't be left off the sheet.
for (const run of RUNS) {
  if (!workflows.some((w) => w.slug === run.slug)) throw new Error(`Run sheet lists a workflow that doesn't exist: ${run.slug}`);
}
const missing = workflows.filter((w) => !RUNS.some((r) => r.slug === w.slug));
if (missing.length) throw new Error(`Run sheet is missing: ${missing.map((w) => w.slug).join(', ')}`);

export const runOf = (slug: string) => RUNS.find((r) => r.slug === slug)!;

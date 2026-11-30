// The shape of a workflow simulation: the case-study copy plus scenarios the player runs in the browser. A run
// is prepared data, not code: for each step, what state it ends in, its one-line result and what went in and out.
// Nothing here talks to a real system. No imports, so `node --test` can load it directly.

export type Pair = [string, string];

/** How a step ends. A step after a failed one is 'notrun'. */
export type StepState = 'done' | 'held' | 'skipped' | 'failed' | 'notrun';

export interface WorkflowStep {
  id: string;
  name: string;
  /** A lucide-static icon name. */
  icon: string;
  /** What the step does, shown before a run. */
  desc: string;
}

/** The label each input message gets once the workflow has looked at it. 'flag' marks a problem. */
export type TagKind = 'new' | 'handled' | 'repeat' | 'held' | 'flag';

export interface AlertMessage {
  kind: 'alert';
  time: string;
  name: string;
  account: string;
  amount: string;
  /** How the money moves, e.g. "ACH bank transfer". */
  method: string;
  to: string;
  requested: string;
  userId: string;
  eventId: string;
  tag: [TagKind, string];
  /** Dimmed once tagged: a message the run sets aside. */
  dim?: boolean;
}

export interface ChatterMessage {
  kind: 'chatter';
  time: string;
  who: string;
  text: string;
  tag: [TagKind, string];
  dim?: boolean;
}

/** Any other input, drawn as a small card: a file, a record, an event or a message. */
export interface CardMessage {
  kind: 'card';
  time: string;
  /** Where it comes from, e.g. "S3 · daily drop". */
  from: string;
  /** A lucide-static icon name. */
  icon: string;
  head: string;
  lines: string[];
  /** Small monospace lines: IDs, file names, sizes. */
  ids?: string[];
  tag: [TagKind, string];
  dim?: boolean;
}

export type Message = AlertMessage | ChatterMessage | CardMessage;

/** One line of a task description; `mark` highlights it. */
export type DescLine = [string, boolean?];

export interface TaskResult {
  kind: 'task';
  task: { subject: string; assignedTo: string; due: string; priority: 'Normal' | 'High'; related: string; lines: DescLine[] };
  summary: Pair[];
  callout?: string;
}

export interface HeldResult {
  kind: 'held';
  title: string;
  text: string;
  /** The button that plays the scenario's next run. */
  next: string;
  /** Read out when the run ends. */
  live?: string;
}

export interface ErrorResult {
  kind: 'error';
  title: string;
  text: string;
  alert: { channel: string; time: string; title: string; fields: Pair[] };
  callout: string;
  /** A button that plays the scenario's next run, e.g. the retry that recovers. */
  next?: string;
  live?: string;
}

/** A record the workflow wrote: a task, a row, a report. */
export interface CardBlock { type: 'card'; icon: string; label: string; status?: string; title: string; meta?: Pair[]; lines?: DescLine[] }
/** A Slack message the workflow posted; `checklist` items are [text, ticked]. */
export interface SlackBlock { type: 'slack'; channel: string; time: string; sender: string; title: string; lines: DescLine[]; checklist?: [string, boolean][]; buttons?: string[]; footer?: string }
/** A file with one or more tabs, each a small table. */
export interface TableBlock { type: 'table'; icon: string; label: string; title: string; tabs: { name: string; columns: string[]; rows: string[][]; note?: string }[] }
export type OutBlock = CardBlock | SlackBlock | TableBlock;

/** Whatever the run produced, as a stack of blocks. */
export interface OutputResult {
  kind: 'output';
  /** Optional banner above the blocks, e.g. when a run stops on purpose. */
  notice?: { tone: 'ok' | 'warn' | 'stop'; title: string; text: string };
  blocks: OutBlock[];
  summary: Pair[];
  callout?: string;
  /** A button that plays the scenario's next run. */
  next?: string;
  /** Read out when the run ends. */
  live: string;
}

export type RunResult = TaskResult | HeldResult | ErrorResult | OutputResult;

export interface Run {
  /** When the scheduled run starts, e.g. "Tue Nov 17, 10:00 AM ET". */
  at: string;
  messages: Message[];
  /** Keyed by step id: [state, one-line result, what went in and came out]. */
  steps: Record<string, [StepState, string, Pair[]]>;
  result: RunResult;
}

export interface Scenario {
  id: string;
  label: string;
  blurb: string;
  runs: Run[];
}

export interface Workflow {
  slug: string;
  name: string;
  kicker: string;
  /** A CSS color, usually a token such as var(--flow). */
  color: string;
  icon: string;
  /** The home page card. */
  card: string;
  /** What the real workflow does in production today, or its status if it isn't live. */
  production: string;
  /** The label before `production`; defaults to "In production". */
  prodLabel?: string;
  summary: string;
  overview: string;
  stack: string[];
  meta: Pair[];
  problem: string;
  built: string[];
  decisions: Pair[];
  security: string;
  arch: Pair[];
  /** What the simulation is and isn't, closing the case study. */
  demo: string;
  /** The player's column labels: where messages come from, what runs them, where results land. */
  systems: { in: string; run: string; out: string };
  /** Who posts the input alerts and their headline (only used by 'alert' messages). */
  alerts: { sender: string; title: string };
  /** The step after which the input messages show their tags; defaults to "build". */
  tagAfter?: string;
  /** What the input column counts, singular and plural; defaults to message/messages. */
  inputNoun?: [string, string];
  /** The header on a created record, e.g. "New task in …". */
  outLabel: string;
  steps: WorkflowStep[];
  scenarios: Scenario[];
}

/** Everything wrong with a workflow's data; empty when the player can run every scenario. */
export function validateWorkflow(w: Workflow): string[] {
  const problems: string[] = [];
  const stepIds = w.steps.map((s) => s.id);
  if (new Set(stepIds).size !== stepIds.length) problems.push(`${w.slug}: duplicate step ids`);
  const scenarioIds = w.scenarios.map((s) => s.id);
  if (new Set(scenarioIds).size !== scenarioIds.length) problems.push(`${w.slug}: duplicate scenario ids`);
  if (w.scenarios.length === 0) problems.push(`${w.slug}: no scenarios`);
  if (w.tagAfter && !stepIds.includes(w.tagAfter)) problems.push(`${w.slug}: tagAfter names an unknown step`);

  for (const s of w.scenarios) {
    if (s.runs.length === 0) problems.push(`${s.id}: no runs`);
    s.runs.forEach((run, r) => {
      const where = `${s.id} run ${r + 1}`;
      if (run.messages.length === 0) problems.push(`${where}: no input messages`);
      const keys = Object.keys(run.steps);
      for (const id of stepIds) if (!run.steps[id]) problems.push(`${where}: no data for step "${id}"`);
      for (const k of keys) if (!stepIds.includes(k)) problems.push(`${where}: data for unknown step "${k}"`);
      let failedAt = -1;
      stepIds.forEach((id, i) => {
        const data = run.steps[id];
        if (!data) return;
        const [state, line, pairs] = data;
        if (!line.trim()) problems.push(`${where}, ${id}: empty result line`);
        if (pairs.length === 0) problems.push(`${where}, ${id}: nothing to show for in/out`);
        if (state === 'failed' && failedAt < 0) failedAt = i;
        if (failedAt >= 0 && i > failedAt && state !== 'notrun') problems.push(`${where}, ${id}: runs after a failed step`);
        if (state === 'notrun' && (failedAt < 0 || i < failedAt)) problems.push(`${where}, ${id}: "notrun" without a failed step before it`);
      });
      const res = run.result;
      const kind = res.kind;
      if ((failedAt >= 0) !== (kind === 'error')) problems.push(`${where}: a failed step and an error result go together`);
      const last = r === s.runs.length - 1;
      const hasNext = kind === 'held' || ((kind === 'output' || kind === 'error') && Boolean(res.next));
      if (hasNext && last) problems.push(`${where}: a ${kind === 'held' ? 'held run' : 'run with a next button'} needs a next run to play`);
      if (!hasNext && !last) problems.push(`${where}: only a run with a next button can be followed by another`);
      if (kind === 'held' && !Object.values(run.steps).some(([state]) => state === 'held')) problems.push(`${where}: held result but no held step`);
      if (kind === 'output') {
        if (res.blocks.length === 0 && !res.notice) problems.push(`${where}: an output result needs a block or a notice`);
        for (const b of res.blocks) {
          if (b.type !== 'table') continue;
          for (const t of b.tabs) {
            t.rows.forEach((row, i) => {
              if (row.length !== t.columns.length) problems.push(`${where}, ${b.title} › ${t.name} row ${i + 1}: ${row.length} cells for ${t.columns.length} columns`);
            });
          }
        }
      }
    });
  }
  return problems;
}

/** The icons the player's script draws (it copies them from templates the page renders): the alert mark, the
 *  next-run button, a Slack channel, checklist ticks and how a run ended. */
export const SCRIPT_ICONS = ['triangle-alert', 'play', 'hash', 'check', 'square', 'x', 'pause'];

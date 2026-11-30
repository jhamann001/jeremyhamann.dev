// Transfer Closeout Checklist → Slack: when a transfer reaches "In transfer", the advisor platform sends a checklist;
// this n8n workflow posts it to Slack as checkboxes, reports every tick back, and redraws the progress line. Steps,
// the completion rule and the message layout follow the production workflow; checklist labels belong to the
// platform, so they, the client, the amount and every ID below are invented.
import type { CardBlock, CardMessage, Pair, SlackBlock, StepState, Workflow } from './model';

type StepData = [StepState, string, Pair[]];

const TRANSFER = 'trf-4c1e9a';
const ITEMS = [
  'Transfer request confirmed with the delivering firm',
  'Client told the assets are on the way',
  'Residual check scheduled',
];
const GROUP = 'Trade instructions';
const OPTIONS = ['Trade Request submitted', 'Practifi task created', 'Outside model provider notified (for reference only)'];
const ALL = [...ITEMS, ...OPTIONS.map((o) => `${GROUP} · ${o}`)];

/** The Slack message, with the items ticked by index into ALL. */
function checklist(ticked: number[], time: string, edited = false): SlackBlock {
  const done = ticked.length;
  const standalone = ITEMS.every((_, i) => ticked.includes(i));
  // The group rule: when the group has a Trade Request or Practifi option, only one of those two completes it.
  const group = ticked.includes(3) || ticked.includes(4);
  const complete = standalone && group;
  return {
    type: 'slack', channel: 'Transfer closeout channel', time: edited ? `${time} (updated)` : time, sender: 'n8n',
    title: 'Transfer Closeout - Dana Whitfield',
    lines: [['Household: Whitfield Household'], ['Amount: $84,250'], ['Owner: Advisor - Sam Patel'], [`Transfer: ${TRANSFER}`]],
    checklist: ALL.map((text, i) => [text, ticked.includes(i)]),
    footer: complete ? `✅ Closeout complete - ${done}/${ALL.length} checked` : `${done}/${ALL.length} checked - in progress`,
  };
}

function event(time: string, tag: CardMessage['tag'], extra: string[] = []): CardMessage {
  return {
    kind: 'card', time, from: 'Advisor platform', icon: 'webhook', head: 'transfer.in_transfer · Dana Whitfield',
    lines: ['Whitfield Household · $84,250', `Checklist: ${ITEMS.length} items + a “${GROUP}” group of ${OPTIONS.length}`, ...extra],
    ids: [`transfer ${TRANSFER} · signed with the shared secret`], tag,
  };
}
function click(time: string, who: string, label: string, ticked: boolean, tag: CardMessage['tag'], extra: string[] = []): CardMessage {
  return { kind: 'card', time, from: 'Slack', icon: 'mouse-pointer-click', head: `${who} ${ticked ? 'ticked' : 'unticked'} a box`, lines: [`“${label}”`, ...extra], ids: ['block_actions · closeout_toggle'], tag };
}

const posted: CardBlock = {
  type: 'card', icon: 'send', label: 'Reported to the advisor platform', status: 'Sent', title: 'Checklist posted',
  meta: [['type', 'posted'], ['transfer_id', TRANSFER], ['channel', 'Transfer closeout channel'], ['message_ts', '1795270312.004100']],
};
function toggled(item: string, who: string, at: string, done = true): CardBlock {
  return {
    type: 'card', icon: 'send', label: 'Reported to the advisor platform', status: 'Sent', title: `Item ${done ? 'ticked' : 'unticked'}`,
    meta: [['type', 'item'], ['transfer_id', TRANSFER], ['item_key', item], ['done', String(done)], ['actor', who], ['at', at]],
  };
}

const POST_PATH = (at: string): Record<string, StepData> => ({
  receive: ['done', 'Transfer event received', [['From', 'The advisor platform'], ['Event', 'transfer.in_transfer'], ['Answered', '200 at once, before any work'], ['This run', at]]],
  verify: ['done', 'Signature and shape check out', [['Signature', 'HMAC-SHA256 matches the shared secret'], ['Event', 'transfer.in_transfer'], ['Checklist', '6 items']]],
  render: ['done', '6 checkboxes in 2 sections', [['Standalone items', '3, sorted by their order'], ['Group', `“${GROUP}”, 3 options`], ['Progress line', '0/6 checked - in progress']]],
  post: ['done', 'Posted to Slack', [['Channel', 'Transfer closeout channel'], ['Message', 'Header, 4 summary fields, 6 checkboxes']]],
  posted: ['done', 'Platform told where it is', [['Sent', 'type “posted”, the channel and message timestamp']]],
});
const NOT_POST: Record<string, StepData> = {
  receive: ['skipped', 'Not this path: a click, not a new transfer', [['Transfer events', 'None this run']]],
  verify: ['skipped', 'Not this path', [['Checked', 'Nothing']]],
  render: ['skipped', 'Not this path', [['Built', 'Nothing']]],
  post: ['skipped', 'Not this path', [['Posted', 'Nothing new']]],
  posted: ['skipped', 'Not this path', [['Sent', 'Nothing']]],
};
const NOT_CLICK: Record<string, StepData> = {
  click: ['skipped', 'No clicks yet', [['Slack clicks', 'None this run']]],
  diff: ['skipped', 'Not this path', [['Changes', 'None']]],
  redraw: ['skipped', 'Not this path', [['Redrawn', 'Nothing']]],
  report: ['skipped', 'Not this path', [['Sent', 'Nothing']]],
};

export const closeout: Workflow = {
  slug: 'transfer-closeout',
  name: 'Transfer Closeout Checklist → Slack',
  kicker: 'Automation · n8n',
  color: 'var(--flow)',
  icon: 'list-checks',
  card: 'When a transfer reaches “In transfer”, its closeout checklist appears in Slack as checkboxes. Every tick goes back to the advisor platform, and the message shows when the closeout is complete.',
  prodLabel: 'Status',
  production: 'tested end to end on the dev instance and published in production; its first production run is still to come.',
  summary: 'When a transfer reaches “In transfer”, its closeout checklist appears in Slack as checkboxes. Every tick goes back to the advisor platform, and the message shows when the closeout is complete.',
  overview: 'The advisor platform sends a signed event when a transfer moves to “In transfer”, with the checklist for closing it out. The workflow posts the checklist to a Slack channel as checkboxes. Each time someone ticks or unticks a box, it tells the platform which item changed and who changed it, then redraws the message with a progress line and a “Closeout complete” banner once the required items are done.',
  stack: ['n8n', 'JavaScript', 'Slack API', 'Webhooks'],
  meta: [['Runs', 'On each event and click'], ['Reads', 'Platform events · Slack clicks'], ['Writes', 'Slack · advisor platform'], ['Built with', 'n8n · JavaScript']],
  problem: 'Closing out a transfer means a handful of follow-ups across different systems. The list lived in people’s heads and in the app, while the conversation happened in Slack, so nobody could see at a glance which transfers were really finished.',
  built: [
    'Checks the platform’s signature before posting anything',
    'The checklist comes from the platform, so changing an item never means editing the workflow',
    'Items are sorted, grouped and posted as Slack checkboxes with a progress line',
    'Every tick or untick goes back to the platform with who did it and when',
    'Only boxes that actually changed are reported',
    'Complete means every standalone item, plus a Trade Request or Practifi trade instruction',
    'Unticking an item after completion takes the banner away again',
    'Answers both the platform and Slack at once, inside Slack’s 3-second limit',
  ],
  decisions: [
    ['The platform owns the list', 'Labels and order arrive with each event. The workflow only knows how to draw a checklist and which two options complete the trade-instructions group.'],
    ['Report the change, not the whole list', 'Each click is compared with the message as it was, so the platform gets one update per box that changed and a repeat click sends nothing.'],
    ['Redraw instead of edit', 'The workspace limits how long a message can be edited, so the workflow replaces the message through the link Slack sends with each click.'],
    ['The platform is the record', 'If a redraw fails, the tick still reaches the platform. Slack can lag behind for a moment; the platform never does.'],
  ],
  security: 'The workflow checks the platform’s signature before posting, posts to one channel, and sends updates only to the platform. This page uses an invented client, amount, people and IDs.',
  arch: [['Advisor platform', 'transfer goes In transfer'], ['n8n', 'checks · builds'], ['Slack', 'checklist message'], ['Advisor platform', 'every tick recorded']],
  demo: 'The runs play in your browser from prepared sample data: the same steps, completion rule and message layout as the production workflow, with an invented checklist, client, amount, people and IDs. Nothing here reaches Slack, n8n or the advisor platform.',
  systems: { in: 'Platform · Slack', run: 'n8n', out: 'Slack · platform' },
  alerts: { sender: 'Advisor platform', title: 'Transfer event' },
  tagAfter: 'verify',
  inputNoun: ['event', 'events'],
  outLabel: 'Posted to Slack',
  steps: [
    { id: 'receive', name: 'Receive the transfer event', icon: 'webhook', desc: 'From the advisor platform when a transfer reaches “In transfer”.' },
    { id: 'verify', name: 'Check the signature', icon: 'shield-check', desc: 'The signature must match the shared secret, and the event must carry a checklist.' },
    { id: 'render', name: 'Build the checklist', icon: 'list-checks', desc: 'Sorts the items, groups them, and adds a progress line.' },
    { id: 'post', name: 'Post to Slack', icon: 'message-square', desc: 'Slack: the checklist message in the closeout channel.' },
    { id: 'posted', name: 'Tell the platform where it is', icon: 'send', desc: 'Advisor platform: the channel and message ID.' },
    { id: 'click', name: 'Receive a Slack click', icon: 'mouse-pointer-click', desc: 'From Slack each time someone ticks or unticks a box.' },
    { id: 'diff', name: 'Work out what changed', icon: 'git-compare', desc: 'Compares the click with the message as it was, and applies the completion rule.' },
    { id: 'redraw', name: 'Redraw the message', icon: 'refresh-cw', desc: 'Slack: replaces the message with the new ticks and progress line.' },
    { id: 'report', name: 'Report each change', icon: 'send', desc: 'Advisor platform: one update per box that changed.' },
  ],
  scenarios: [
    {
      id: 'normal',
      label: 'A transfer goes “In transfer”',
      blurb: 'The checklist is posted to Slack, then someone ticks the first item.',
      runs: [
        {
          at: 'Mon Nov 16, 10:12 AM ET',
          messages: [event('10:12 AM', ['new', 'Signature OK'])],
          steps: { ...POST_PATH('Mon Nov 16, 10:12 AM ET'), ...NOT_CLICK },
          result: {
            kind: 'output',
            blocks: [checklist([], '10:12 AM'), posted],
            summary: [['Items', '6'], ['Checked', '0'], ['Updates sent', '1']],
            next: 'Tick the first item',
            live: 'Run finished: the checklist was posted to Slack.',
          },
        },
        {
          at: 'Mon Nov 16, 2:40 PM ET',
          messages: [click('2:40 PM', 'jordan.lee', ITEMS[0], true, ['new', '1 box changed'])],
          steps: {
            ...NOT_POST,
            click: ['done', 'Checkbox click received', [['From', 'Slack'], ['Who', 'jordan.lee'], ['Answered', 'At once, inside Slack’s 3 seconds']]],
            diff: ['done', '1 change · 1/6 checked', [['Newly ticked', ITEMS[0]], ['Newly unticked', 'None'], ['Complete', 'No: 2 standalone items and the trade instruction left']]],
            redraw: ['done', 'Message replaced', [['Progress line', '1/6 checked - in progress']]],
            report: ['done', '1 update sent', [['item_key', 'confirm_delivering_firm'], ['done', 'true'], ['actor', 'jordan.lee']]],
          },
          result: {
            kind: 'output',
            blocks: [checklist([0], '10:12 AM', true), toggled('confirm_delivering_firm', 'jordan.lee', '2026-11-16T19:40:05Z')],
            summary: [['Checked', '1 of 6'], ['Updates sent', '1'], ['Complete', 'No']],
            live: 'Run finished: 1 of 6 checked, the platform was told.',
          },
        },
      ],
    },
    {
      id: 'group',
      label: 'The trade-instructions rule',
      blurb: 'All three standalone items and the outside-provider option are ticked. The closeout isn’t complete until a Trade Request or Practifi option is.',
      runs: [
        {
          at: 'Tue Nov 17, 11:05 AM ET',
          messages: [click('11:05 AM', 'jordan.lee', OPTIONS[2], true, ['new', '1 box changed'], ['3 standalone items already ticked'])],
          steps: {
            ...NOT_POST,
            click: ['done', 'Checkbox click received', [['From', 'Slack'], ['Who', 'jordan.lee']]],
            diff: ['done', '1 change · 4/6 checked · not complete', [['Newly ticked', OPTIONS[2]], ['Standalone items', 'All 3 ticked'], ['Trade instructions', 'Only the outside-provider option: it doesn’t complete the group'], ['Complete', 'No']]],
            redraw: ['done', 'Message replaced', [['Progress line', '4/6 checked - in progress']]],
            report: ['done', '1 update sent', [['item_key', 'trade_instructions_outside_provider'], ['done', 'true']]],
          },
          result: {
            kind: 'output',
            notice: { tone: 'warn', title: 'Not complete yet', text: 'The outside-provider option is shown for reference only. A Trade Request or Practifi trade instruction is still needed.' },
            blocks: [checklist([0, 1, 2, 5], '10:12 AM', true), toggled('trade_instructions_outside_provider', 'jordan.lee', '2026-11-17T16:05:12Z')],
            summary: [['Checked', '4 of 6'], ['Complete', 'No']],
            next: 'Tick “Trade Request submitted”',
            live: 'Run finished: 4 of 6 checked, not complete yet.',
          },
        },
        {
          at: 'Tue Nov 17, 11:20 AM ET',
          messages: [click('11:20 AM', 'jordan.lee', OPTIONS[0], true, ['new', '1 box changed'])],
          steps: {
            ...NOT_POST,
            click: ['done', 'Checkbox click received', [['From', 'Slack'], ['Who', 'jordan.lee']]],
            diff: ['done', '1 change · 5/6 checked · complete', [['Newly ticked', OPTIONS[0]], ['Standalone items', 'All 3 ticked'], ['Trade instructions', 'Trade Request ticked: the group is satisfied'], ['Complete', 'Yes']]],
            redraw: ['done', 'Message replaced', [['Progress line', '✅ Closeout complete - 5/6 checked']]],
            report: ['done', '1 update sent', [['item_key', 'trade_instructions_trade_request'], ['done', 'true']]],
          },
          result: {
            kind: 'output',
            notice: { tone: 'ok', title: 'Closeout complete', text: 'Every standalone item is ticked and the trade instructions went through Trade Request. Unticking an item would take the banner away again.' },
            blocks: [checklist([0, 1, 2, 3, 5], '10:12 AM', true), toggled('trade_instructions_trade_request', 'jordan.lee', '2026-11-17T16:20:31Z')],
            summary: [['Checked', '5 of 6'], ['Complete', 'Yes']],
            callout: 'Practifi would have completed it too. The sixth box doesn’t need ticking: one of the two trade-instruction options is enough.',
            live: 'Run finished: closeout complete, 5 of 6 checked.',
          },
        },
      ],
    },
    {
      id: 'untick',
      label: 'Unticking after completion',
      blurb: 'The closeout shows complete, then someone unticks “Residual check scheduled” because it hasn’t happened yet.',
      runs: [{
        at: 'Wed Nov 18, 9:02 AM ET',
        messages: [click('9:02 AM', 'casey.wu', ITEMS[2], false, ['new', '1 box changed'], ['The message showed “Closeout complete”'])],
        steps: {
          ...NOT_POST,
          click: ['done', 'Checkbox click received', [['From', 'Slack'], ['Who', 'casey.wu']]],
          diff: ['done', '1 change · 4/6 checked · not complete', [['Newly unticked', ITEMS[2]], ['Standalone items', '2 of 3 ticked'], ['Complete', 'No longer']]],
          redraw: ['done', 'Message replaced', [['Progress line', '4/6 checked - in progress'], ['Banner', 'Removed']]],
          report: ['done', '1 update sent', [['item_key', 'residual_check'], ['done', 'false'], ['actor', 'casey.wu']]],
        },
        result: {
          kind: 'output',
          notice: { tone: 'warn', title: 'Back to in progress', text: 'Completion is worked out from the boxes on every click, so unticking an item takes the banner away and tells the platform the item is open again.' },
          blocks: [checklist([0, 1, 3, 5], '10:12 AM', true), toggled('residual_check', 'casey.wu', '2026-11-18T14:02:44Z', false)],
          summary: [['Checked', '4 of 6'], ['Updates sent', '1'], ['Complete', 'No']],
          live: 'Run finished: the item was unticked and the closeout is back in progress.',
        },
      }],
    },
    {
      id: 'error',
      label: 'A bad signature',
      blurb: 'The transfer event arrives with a signature that doesn’t match the shared secret.',
      runs: [{
        at: 'Thu Nov 19, 1:47 PM ET',
        messages: [event('1:47 PM', ['flag', 'Signature doesn’t match'])],
        steps: {
          receive: ['done', 'Transfer event received', [['From', 'The advisor platform'], ['Answered', '200 at once: the platform never sees what happens next']]],
          verify: ['failed', 'Signature mismatch: dropped', [['Signature', 'Doesn’t match the shared secret'], ['Error', 'signature mismatch - dropping webhook'], ['Posted', 'Nothing']]],
          render: ['notrun', 'Not reached', [['Built', 'Nothing']]],
          post: ['notrun', 'Not reached', [['Posted', 'Nothing']]],
          posted: ['notrun', 'Not reached', [['Sent', 'Nothing']]],
          click: ['notrun', 'Not this path', [['Slack clicks', 'None']]],
          diff: ['notrun', 'Not this path', [['Changes', 'None']]],
          redraw: ['notrun', 'Not this path', [['Redrawn', 'Nothing']]],
          report: ['notrun', 'Not this path', [['Sent', 'Nothing']]],
        },
        result: {
          kind: 'error',
          title: 'Run stopped at “Check the signature”',
          text: 'Nothing was posted to Slack and nothing went back to the platform. An event that can’t prove where it came from is dropped.',
          alert: { channel: 'Direct message to the ops lead', time: '1:47 PM', title: '🚨 Workflow failed: Transfer Closeout Checklist → Slack', fields: [['Node', 'Check the signature'], ['Error', 'signature mismatch - dropping webhook'], ['Link', 'Open execution 51877'], ['Mode', 'webhook']] },
          callout: 'Sent by the shared error-alert workflow, which watches six production workflows, this one included.',
          live: 'Run stopped: bad signature. Nothing was posted and an alert was sent.',
        },
      }],
    },
  ],
};

// The automations shown on the home page, each with a case study and a step-by-step simulation. Add one by writing
// its data file next to this one and listing it here; the build refuses data the player can't run.
import { validateWorkflow, type Workflow } from './model';
import { billing } from './billing';
import { closeout } from './closeout';
import { crm } from './crm';
import { formadv } from './formadv';
import { funding } from './funding';
import { withdrawals } from './withdrawals';

export type { Workflow } from './model';

export const workflows: Workflow[] = [withdrawals, funding, formadv, crm, closeout, billing];

for (const w of workflows) {
  const problems = validateWorkflow(w);
  if (problems.length) throw new Error(`Workflow data can't run in the player:\n  ${problems.join('\n  ')}`);
}

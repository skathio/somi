// quality/sleeps.mjs: sleep-in-test (Clean Code T9 and CH9-9: tests are fast and do not rely on timing), in test files. A sleep or timer
// wait the change added whose delay is a number written out: setTimeout or sleep in JavaScript and TypeScript, time.sleep or
// asyncio.sleep in Python, Task.Delay or Thread.Sleep in C#. A delay held in a variable is not counted, and a file that sets up a fake
// clock is left out, since there a written delay moves the clock and does not wait.

import { inAdded } from './findings.mjs';
import { descendants, field, flag, lineOf } from './nodes.mjs';

const SCRIPT = /(^|\.)(setTimeout|sleep)$/;
const WAITS = { javascript: SCRIPT, typescript: SCRIPT, tsx: SCRIPT, python: /^((time|asyncio)\.)?sleep$/, 'c-sharp': /(^|\.)(Task\.Delay|Thread\.Sleep)$/ };
const CALLS = new Set(['call_expression', 'call', 'invocation_expression']);
const NUMBERS = new Set(['number', 'integer', 'float', 'integer_literal', 'real_literal']);
const FAKE_CLOCK = /useFakeTimers|mock\.timers\.enable|FakeTimeProvider|freeze_time|time_machine/;

// A C# argument holds its expression, the other grammars hold the expression itself.
const literal = (arg) => NUMBERS.has((arg.type === 'argument' ? arg.namedChildren[0] : arg)?.type);

/** sleep-in-test on one test file the change touched: { file, tree, added, language, test }. */
export function scoreSleeps(ctx, { file, tree, added, language, test }) {
  const wait = WAITS[language];
  if (!test || !wait || FAKE_CLOCK.test(tree.rootNode.text)) return;
  for (const call of descendants(tree.rootNode, CALLS)) {
    const waits = wait.test(field(call, 'function')?.text ?? '') && (field(call, 'arguments')?.namedChildren ?? []).some(literal);
    if (waits && inAdded(added, lineOf(call))) flag(ctx, file, call, 'sleep-in-test');
  }
}

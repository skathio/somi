// quality/sleeps.mjs: sleep-in-test (Clean Code T9 and CH9-9: tests are fast and do not rely on timing), in test files. A wait the test
// blocks on that the change added, with a delay that is a number over 0 written out: `await new Promise((r) => setTimeout(r, 100))`,
// an awaited setTimeout, sleep or delay in JavaScript and TypeScript, time.sleep or an awaited asyncio.sleep in Python, Thread.Sleep or
// an awaited Task.Delay in C#. These were the real fires on the calibration projects. What is not a wait for time is left out: a timer
// that runs a callback, which simulates latency, a timer whose handle is kept, which is a watchdog the test clears, a delay of 0, which
// yields a turn, and a type-test file (`.test-d.ts`), which never runs. So are a delay held in a variable and a file that sets up a
// fake clock, since there a written delay moves the clock and does not wait.

import { inAdded } from './findings.mjs';
import { descendants, field, flag, lineOf } from './nodes.mjs';

const SCRIPT = /(^|\.)(setTimeout|sleep|delay)$/;
const WAITS = { javascript: SCRIPT, typescript: SCRIPT, tsx: SCRIPT, python: /^((time|asyncio)\.)?sleep$/, 'c-sharp': /(^|\.)(Task\.Delay|Thread\.Sleep)$/ };
// The waits that block whether or not they are awaited: a thread put to sleep.
const BLOCKING = /(^|\.)(time\.sleep|Thread\.Sleep)$|^sleep$/;
const TYPE_TEST = /\.test-d\.[cm]?[jt]sx?$/;
const AWAITS = new Set(['await_expression', 'await']);
const CALLS = new Set(['call_expression', 'call', 'invocation_expression']);
const NUMBERS = new Set(['number', 'integer', 'float', 'integer_literal', 'real_literal']);
const FAKE_CLOCK = /useFakeTimers|mock\.timers\.enable|FakeTimeProvider|freeze_time|time_machine/;

// A C# argument holds its expression, the other grammars hold the expression itself.
const expressionOf = (arg) => (arg.type === 'argument' ? arg.namedChildren[0] : arg);
const delayOver0 = (arg) => NUMBERS.has(expressionOf(arg)?.type) && Number.parseFloat(expressionOf(arg).text.replace(/_/g, '')) > 0;

const KEPT = new Set(['variable_declarator', 'assignment_expression', 'pair', 'return_statement']);
// The promise a call sits in, up to a few levels out: `new Promise((r) => setTimeout(r, 100))` or its block-bodied form.
function inPromise(call) {
  let node = call.parent;
  for (let up = 0; node && up < 5; up++, node = node.parent) if (node.type === 'new_expression' && field(node, 'constructor')?.text === 'Promise') return true;
  return false;
}

// `setTimeout(resolve, 100)` blocks the test when a promise hands it the resolver by name and keeps no handle to it. A Python
// time.sleep and a C# Thread.Sleep block as they are; every other wait blocks only when it is awaited.
function blocks(call, name, args) {
  if (AWAITS.has(call.parent?.type)) return true;
  if (/(^|\.)setTimeout$/.test(name)) return args[0]?.type === 'identifier' && !KEPT.has(call.parent?.type) && inPromise(call);
  return BLOCKING.test(name) && !name.startsWith('asyncio');
}

/** sleep-in-test on one test file the change touched: { file, tree, added, language, test }. */
export function scoreSleeps(ctx, { file, tree, added, language, test }) {
  const wait = WAITS[language];
  if (!test || !wait || TYPE_TEST.test(file) || FAKE_CLOCK.test(tree.rootNode.text)) return;
  for (const call of descendants(tree.rootNode, CALLS)) {
    const name = field(call, 'function')?.text ?? '';
    const args = field(call, 'arguments')?.namedChildren ?? [];
    const waits = wait.test(name) && args.some(delayOver0) && blocks(call, name, args);
    if (waits && inAdded(added, lineOf(call))) flag(ctx, file, call, 'sleep-in-test');
  }
}

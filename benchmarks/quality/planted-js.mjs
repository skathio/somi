// The planted cases for JavaScript and TypeScript, built as planted-kit.mjs says.
import { add, fresh, times, twoStep, uncovered } from './planted-kit.mjs';

const ts = (t) => /\.tsx?$/.test(t.file);
const extOf = (t) => (ts(t) ? '.ts' : '.js');
const jsApi = (names) => names.map((n) => `export function ${n}(id) {\n  return id;\n}\n`).join('');

export const JS_PLANTED = {
  degenerate_override: { rule: 'degenerate-override', apply: add("export class SomiInjectedBase {\n  save(x) {\n    return x + 1;\n  }\n}\nexport class SomiInjectedChild extends SomiInjectedBase {\n  save(x) {\n    throw new Error('read only');\n  }\n}\n") },
  contract_changed: twoStep('contract-changed', {
    before: (t) => ({ [`somiInjectedApi${extOf(t)}`]: jsApi(['somiInjectedLoad', 'somiInjectedSave']), [`somiInjectedUse${extOf(t)}`]: `import { somiInjectedLoad } from './somiInjectedApi.js';\n\nexport const somiInjectedFirst = () => somiInjectedLoad(1);\n` }),
    after: (t) => ({ [`somiInjectedApi${extOf(t)}`]: jsApi(['somiInjectedSave']) }),
  }),
  // F-05 is checked in JavaScript files only: TypeScript's compiler already checks an override's parameters.
  override_arity: { rule: 'override-arity', apply: add('export class SomiInjectedRunner {\n  run(a, b) {\n    return a + b;\n  }\n}\nexport class SomiInjectedFast extends SomiInjectedRunner {\n  run(a, b, c) {\n    return a + b + c;\n  }\n}\n', (t) => !ts(t)) },
  module_state: { rule: 'module-state', apply: add('let somiInjectedCount = 0;\n\nexport function somiInjectedBump() {\n  somiInjectedCount += 1;\n  return somiInjectedCount;\n}\n') },
  forbidden_import: twoStep('forbidden-import', {
    root: true,
    forbid: [{ from: 'somi-injected-ui/', to: 'somi-injected-db/' }],
    before: () => ({ 'somi-injected-db/store.js': jsApi(['somiInjectedLoad']) }),
    after: () => ({ 'somi-injected-ui/view.js': "import { somiInjectedLoad } from '../somi-injected-db/store.js';\n\nexport const somiInjectedShow = () => somiInjectedLoad(1);\n" }),
  }),
  base_names_derived: { rule: 'base-names-derived', apply: add('export class SomiInjectedShape {\n  static make() {\n    return new SomiInjectedCircle();\n  }\n}\nexport class SomiInjectedCircle extends SomiInjectedShape {\n  area() {\n    return 1;\n  }\n}\n') },
  export_growth: { rule: 'export-growth', apply: add(times(6, (i) => `export function somiInjectedPart${i}(x) {\n  return x + ${i};\n}\n`).join('')) },
  query_name_writes: { rule: 'query-name-writes', apply: add('export class SomiInjectedUsers {\n  getUser(id) {\n    this.last = id;\n    return id;\n  }\n}\n') },
  sleep_in_test: fresh('sleep-in-test', (t) => ({ [`somiInjected.test${extOf(t)}`]: "import { test } from 'node:test';\n\ntest('waits', async () => {\n  await new Promise((done) => setTimeout(done, 100));\n});\n" })),
  numbered_sibling_name: { rule: 'numbered-sibling-name', apply: add('export function somiInjectedPair(list) {\n  const user = list[0];\n  const user2 = list[1];\n  return [user, user2];\n}\n') },
  bare_error: { rule: 'bare-error', apply: add('export function somiInjectedFail() {\n  throw new Error();\n}\n') },
  uncovered: uncovered('export function somiInjectedNeverRun(x) {\n  const y = x * 2;\n  return y + 1;\n}\n'),
};

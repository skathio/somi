// The planted cases for JavaScript and TypeScript, built as planted-kit.mjs says.
import { FIELDS, add, coChange, fresh, hotspot, notEntry, times, twoStep, uncovered } from './planted-kit.mjs';

const ts = (t) => /\.tsx?$/.test(t.file);
const extOf = (t) => (ts(t) ? '.ts' : '.js');
const JS_IO = /['"](node:)?(fs|fs\/promises|net|http|https|http2|child_process|dgram|tls|dns)['"]/;
const format = (body) => `export function somiInjectedFormat(x) {\n  return ${body};\n}\n`;
const SHARED_USER = "import { somiInjectedFormat } from '../somi-injected-shared/format.js';\n\nexport const somiInjectedShow = (x) => somiInjectedFormat(x);\n";
const JS_NESTED = (k) => `export function somiInjectedHot${k}(a, b, c, d) {\n  if (a) {\n    if (b) {\n      if (c) {\n        if (d) {\n          return 1;\n        }\n      }\n    }\n  }\n  return 0;\n}\n`;
const jsApi = (names) => names.map((n) => `export function ${n}(id) {\n  return id;\n}\n`).join('');
const jsStore = (member, method) => `export interface SomiInjectedStore {\n  get(id: string): string;\n${member}}\nexport class SomiInjectedMem implements SomiInjectedStore {\n  get(id: string): string {\n    return id;\n  }\n${method}}\n`;
const jsSwitch = (name) => `export function ${name}(s) {\n  switch (s.kind) {\n    case 'circle':\n      return 1;\n    case 'square':\n      return 2;\n    default:\n      return 0;\n  }\n}\n`;

export const JS_PLANTED = {
  degenerate_override: { rule: 'degenerate-override', apply: add("export class SomiInjectedBase {\n  save(x) {\n    return x + 1;\n  }\n}\nexport class SomiInjectedChild extends SomiInjectedBase {\n  save(x) {\n    throw new Error('read only');\n  }\n}\n") },
  interface_widened: twoStep('interface-widened', {
    when: ts,
    before: () => ({ 'somiInjectedStore.ts': jsStore('', '') }),
    after: () => ({ 'somiInjectedStore.ts': jsStore('  put(id: string): void;\n', "  put(id: string): void {\n    throw new Error('not implemented');\n  }\n") }),
  }),
  speculative_interface: { rule: 'speculative-interface', apply: add('export interface SomiInjectedShape {\n  area(): number;\n}\nexport class SomiInjectedSquare implements SomiInjectedShape {\n  area(): number {\n    return 1;\n  }\n}\n', ts) },
  contract_changed: twoStep('contract-changed', {
    before: (t) => ({ [`somiInjectedApi${extOf(t)}`]: jsApi(['somiInjectedLoad', 'somiInjectedSave']), [`somiInjectedUse${extOf(t)}`]: `import { somiInjectedLoad } from './somiInjectedApi.js';\n\nexport const somiInjectedFirst = () => somiInjectedLoad(1);\n` }),
    after: (t) => ({ [`somiInjectedApi${extOf(t)}`]: jsApi(['somiInjectedSave']) }),
  }),
  // F-05 is checked in JavaScript files only: TypeScript's compiler already checks an override's parameters.
  override_arity: { rule: 'override-arity', apply: add('export class SomiInjectedRunner {\n  run(a, b) {\n    return a + b;\n  }\n}\nexport class SomiInjectedFast extends SomiInjectedRunner {\n  run(a) {\n    return a;\n  }\n}\n', (t) => !ts(t)) },
  // F-06 is checked in TypeScript, not JavaScript.
  concrete_override: { rule: 'concrete-override', apply: add('export class SomiInjectedPlain {\n  run() {\n    return 1;\n  }\n}\nexport class SomiInjectedOther extends SomiInjectedPlain {\n  run() {\n    return 2;\n  }\n}\n', ts) },
  repeated_type_switch: { rule: 'repeated-type-switch', apply: add(jsSwitch('somiInjectedArea') + jsSwitch('somiInjectedLabel')) },
  module_state: { rule: 'module-state', apply: add('let somiInjectedCount = 0;\n\nexport function somiInjectedBump() {\n  somiInjectedCount += 1;\n  return somiInjectedCount;\n}\n') },
  forbidden_import: twoStep('forbidden-import', {
    root: true,
    forbid: [{ from: 'somi-injected-ui/', to: 'somi-injected-db/' }],
    before: () => ({ 'somi-injected-db/store.js': jsApi(['somiInjectedLoad']) }),
    after: () => ({ 'somi-injected-ui/view.js': "import { somiInjectedLoad } from '../somi-injected-db/store.js';\n\nexport const somiInjectedShow = () => somiInjectedLoad(1);\n" }),
  }),
  shared_code_changed: twoStep('shared-code-changed', {
    root: true,
    before: () => ({ 'somi-injected-shared/format.js': format('String(x)'), 'somi-injected-web/use.js': SHARED_USER, 'somi-injected-cli/use.js': SHARED_USER }),
    after: () => ({ 'somi-injected-shared/format.js': format('String(x).trim()') }),
  }),
  unused_interface_surface: { rule: 'unused-interface-surface', apply: add(`export interface SomiInjectedConfig {\n${FIELDS.map((f) => `  ${f}: string;\n`).join('')}}\nexport function somiInjectedDescribe(config: SomiInjectedConfig): string {\n  return config.host;\n}\n`, ts) },
  io_import_added: { rule: 'io-import-added', apply: add("import somiInjectedFs from 'node:fs';\n\nexport const somiInjectedRead = (f) => somiInjectedFs.readFileSync(f, 'utf8');\n", (t) => !JS_IO.test(t.read(t.file))) },
  class_cohesion: { rule: 'class-cohesion', apply: add("export class SomiInjectedReport {\n  rows = [];\n  title = '';\n  addRow(r) {\n    this.rows.push(r);\n  }\n  count() {\n    return this.rows.length;\n  }\n  setTitle(t) {\n    this.title = t;\n  }\n  heading() {\n    return this.title.toUpperCase();\n  }\n}\n") },
  flag_argument: { rule: 'flag-argument', apply: add("export function somiInjectedRender(items, compact = false) {\n  if (compact) {\n    return items.join(',');\n  } else {\n    return items.join(';');\n  }\n}\n") },
  base_names_derived: { rule: 'base-names-derived', apply: add('export class SomiInjectedShape {\n  static make() {\n    return new SomiInjectedCircle();\n  }\n}\nexport class SomiInjectedCircle extends SomiInjectedShape {\n  area() {\n    return 1;\n  }\n}\n') },
  export_growth: { rule: 'export-growth', apply: add(times(6, (i) => `export function somiInjectedPart${i}(x) {\n  return x + ${i};\n}\n`).join('')) },
  double_negative: { rule: 'double-negative', apply: add('export function somiInjectedPick(ready, a, b) {\n  if (!ready) {\n    return a;\n  } else {\n    return b;\n  }\n}\n') },
  env_read: { rule: 'env-read', apply: add('export function somiInjectedUrl() {\n  return process.env.SOMI_INJECTED_URL;\n}\n', notEntry) },
  scoped_short_name: { rule: 'scoped-short-name', apply: add(`export function somiInjectedTotal() {\n  let rs = 0;\n${times(30, (i) => `  rs += ${i + 1};`).join('\n')}\n  return rs;\n}\n`) },
  query_name_writes: { rule: 'query-name-writes', apply: add('export class SomiInjectedUsers {\n  getUser(id) {\n    this.last = id;\n    return id;\n  }\n}\n') },
  sleep_in_test: fresh('sleep-in-test', (t) => ({ [`somiInjected.test${extOf(t)}`]: "import { test } from 'node:test';\n\ntest('waits', async () => {\n  await new Promise((done) => setTimeout(done, 100));\n});\n" })),
  numbered_sibling_name: { rule: 'numbered-sibling-name', apply: add('export function somiInjectedPair(list) {\n  const user = list[0];\n  const user2 = list[1];\n  return [user, user2];\n}\n') },
  bare_error: { rule: 'bare-error', apply: add('export function somiInjectedFail() {\n  throw new Error();\n}\n') },
  null_collection: { rule: 'null-collection', apply: add('export function somiInjectedWrap(x) {\n  if (x === 0) {\n    return null;\n  }\n  return [x];\n}\n') },
  dependency_spread: fresh('dependency-spread', (t) => Object.fromEntries(times(4, (i) => [`somiInjectedUse${i}${extOf(t)}`, `import somiInjectedDep from 'somi-injected-dep';\n\nexport const somiInjectedV${i} = somiInjectedDep(${i});\n`]))),
  single_use_indirection: { rule: 'single-use-indirection', apply: add('function somiInjectedDouble(x) {\n  return x * 2;\n}\n\nexport function somiInjectedRun(x) {\n  return somiInjectedDouble(x);\n}\n') },
  co_change: coChange('.js', (round) => `export const somiInjectedRound = ${round};\n`),
  hotspot: hotspot('.js', JS_NESTED),
  uncovered: uncovered('export function somiInjectedNeverRun(x) {\n  const y = x * 2;\n  return y + 1;\n}\n'),
};

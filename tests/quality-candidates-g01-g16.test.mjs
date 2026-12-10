// The first sixteen gate candidates of the 2026-12 code quality research, each under the rule name the research gives it, for the
// languages it names, computed as its "how to compute" field says with the verifier's corrections. Every case is a file of its own,
// so a test asserts exactly which files a rule fires on. Fail or advice is settled later, so a finding is looked for in both lists.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { qualityGate } from '../scripts/lib/quality/gate.mjs';
import { DEFAULT_LIMITS } from '../scripts/lib/quality/limits.mjs';
import { listFiles, snapshotTree } from '../scripts/lib/git-tree.mjs';
import { makeRepo, writeFiles } from './helpers.mjs';

// A repository whose first commit holds `before`, with `after` written over it and the gate run on the difference.
async function gateOn(t, after, before = { 'README.md': 'fixture\n' }) {
  const dir = makeRepo(t, before);
  const from = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();
  writeFiles(dir, after);
  const to = snapshotTree(dir);
  const result = await qualityGate(dir, { from, to, limits: DEFAULT_LIMITS, mode: 'project', now: '2031-01-01T00:00:00Z', repoFiles: listFiles(dir, to) });
  assert.deepEqual(result.unanalyzed, [], 'every fixture parses');
  return [...result.violations, ...result.warnings];
}

const filesWith = (found, rule) => [...new Set(found.filter((f) => f.rule === rule).map((f) => f.file))].sort();

// Each file in `fires` gives the rule at least once, and no file in `quiet` gives it.
async function assertFires(t, rule, { fires = {}, quiet = {} }) {
  const found = await gateOn(t, { ...fires, ...quiet });
  assert.deepEqual(filesWith(found, rule), Object.keys(fires).sort(), rule);
  return found;
}

const fn = (body) => `export function run(a, xs, k) {\n${body}\n}\n`;
const py = (body) => `def run(a, xs, k):\n${body}\n`;
const cs = (members) => `namespace App {\n  public class Job {\n${members}\n  }\n}\n`;
const csRun = (body) => cs(`    public object Run(int a, int k) {\n${body}\n    }`);
const jsCatch = (handler) => fn(`  try {\n    work();\n  } catch (e) {\n${handler}\n  }`);
const pyExcept = (clause, handler) => py(`    try:\n        return work()\n    ${clause}:\n${handler}`);
const csCatch = (clause, handler) => csRun(`      try { return Work(); }\n      ${clause} {\n${handler}\n      }`);

test('commented-out-code fires on an added comment block that parses as code, in JavaScript, TypeScript, Python and C#', async (t) => {
  await assertFires(t, 'commented-out-code', {
    fires: {
      'src/block.js': '// const total = add(a, b);\n// save(total);\nexport const one = 1;\n',
      'src/line.js': '// save(total);\nexport const one = 1;\n',
      'src/block.ts': '// const total: number = add(a, b);\n// save(total);\nexport const one = 1;\n',
      'pkg/block.py': '# total = add(a, b)\n# save(total)\nONE = 1\n',
      'pkg/line.py': '# save(total)\nONE = 1\n',
      'src/Block.cs': `// var total = Add(a, b);\n// Save(total);\n${cs('    public int One() { return 1; }')}`,
    },
    quiet: {
      'src/prose.js': '// Keep the total in step with the cart before it is saved.\nexport const one = 1;\n',
      'src/name.js': '// total\nexport const one = 1;\n',
      'src/string.js': '// "total"\nexport const one = 1;\n',
      'src/label.js': '// note: total\nexport const one = 1;\n',
      'src/example.js': '// e.g. save(total);\nexport const one = 1;\n',
      'src/doc.js': '/**\n * const total = add(a, b);\n * save(total);\n */\nexport const one = 1;\n',
      'pkg/short.py': '# retries = 3\nONE = 1\n',
      'src/Doc.cs': `/// var total = Add(a, b);\n/// Save(total);\n${cs('    public int One() { return 1; }')}`,
    },
  });
});

test('todo-added fires on an added TODO, FIXME or XXX at the start of a comment with no tracking reference, in every language', async (t) => {
  await assertFires(t, 'todo-added', {
    fires: {
      'src/todo.js': '// TODO: make this faster\nexport const one = 1;\n',
      'src/xxx.ts': '// XXX make this faster\nexport const one = 1;\n',
      'pkg/fixme.py': '# FIXME make this faster\nONE = 1\n',
      'src/Fixme.cs': `// FIXME make this faster\n${cs('    public int One() { return 1; }')}`,
      'src/todo.css': '/* TODO tidy the spacing */\n.a { color: red; }\n',
    },
    quiet: {
      'src/issue.js': '// TODO #123 make this faster\nexport const one = 1;\n',
      'src/url.js': '// TODO https://example.com/issues/7 make this faster\nexport const one = 1;\n',
      'src/key.js': '// TODO ABC-123 make this faster\nexport const one = 1;\n',
      'src/lower.js': '// todo make this faster\nexport const one = 1;\n',
      'src/middle.js': '// keeps the TODO list in order\nexport const one = 1;\n',
    },
  });
});

test('empty-function fires on an added named function with an empty body or a not-implemented body, in product code only', async (t) => {
  await assertFires(t, 'empty-function', {
    fires: {
      'src/decl.js': 'export function start() {}\n',
      'src/method.js': 'export class Job {\n  run() {}\n}\n',
      'src/arrow.js': 'export const stop = () => {};\n',
      'src/expr.js': 'export const halt = function () {};\n',
      'src/decl.ts': 'export function start(): void {}\n',
      'pkg/pass.py': 'def start():\n    pass\n',
      'pkg/dots.py': 'def start():\n    ...\n',
      'pkg/todo.py': 'def start():\n    raise NotImplementedError\n',
      'src/Empty.cs': cs('    public void Start() { }'),
      'src/Later.cs': cs('    public void Start() { throw new NotImplementedException(); }'),
    },
    quiet: {
      'src/commented.js': 'export function start() {\n  // Nothing to set up yet.\n}\n',
      'src/callback.js': 'export function each(xs) {\n  xs.forEach(() => {});\n  return xs;\n}\n',
      'src/full.js': 'export function start() {\n  return 1;\n}\n',
      'pkg/abstract.py': 'from abc import ABC, abstractmethod\n\n\nclass Base(ABC):\n    @abstractmethod\n    def start(self):\n        pass\n',
      'pkg/overload.py': 'from typing import overload\n\n\n@overload\ndef start(x: int) -> int:\n    ...\n',
      'src/Virtual.cs': cs('    public virtual void Start() { }'),
      'src/Override.cs': cs('    public override void Start() { }'),
      'src/Commented.cs': cs('    public void Start() { /* nothing to set up */ }'),
      'tests/start.test.js': 'function start() {}\nstart();\n',
      'tests/test_start.py': 'def start():\n    pass\n',
    },
  });
});

test('unreachable-code fires on a statement after return, throw or raise, break or continue, in JavaScript, TypeScript and Python', async (t) => {
  await assertFires(t, 'unreachable-code', {
    fires: {
      'src/return.js': fn('  return 1;\n  work();'),
      'src/throw.js': fn("  throw new Error('x');\n  work();"),
      'src/break.js': fn('  for (const x of xs) {\n    break;\n    work(x);\n  }'),
      'src/continue.js': fn('  for (const x of xs) {\n    continue;\n    work(x);\n  }'),
      'src/case.js': fn('  switch (k) {\n    case 1:\n      return 1;\n      work();\n  }'),
      'src/default.js': fn('  switch (k) {\n    default:\n      return 0;\n      work();\n  }'),
      'src/var-value.js': fn('  return 1;\n  var later = 2;'),
      'src/return.ts': 'export function run(): number {\n  return 1;\n  work();\n}\n',
      'pkg/return.py': py('    return 1\n    work()'),
      'pkg/raise.py': py('    raise ValueError("x")\n    work()'),
      'pkg/break.py': py('    for x in xs:\n        break\n        work(x)'),
      'pkg/continue.py': py('    for x in xs:\n        continue\n        work(x)'),
    },
    quiet: {
      'src/hoisted.js': fn('  return helper();\n  function helper() { return 1; }'),
      'src/var-bare.js': fn('  return 1;\n  var later;'),
      'src/comment.js': fn('  return 1;\n  // The caller reads the result.'),
      'src/Return.cs': csRun('      return 1;\n      Work();'),
    },
  });
});

test('identical-branches fires on a repeated condition, two equal bodies of two or more lines, or all branches equal', async (t) => {
  const twoLines = 'one();\n    two();';
  await assertFires(t, 'identical-branches', {
    fires: {
      'src/condition.js': fn('  if (a > 1) {\n    one();\n  } else if (a>1) {\n    two();\n  }'),
      'src/bodies.js': fn(`  if (a === 1) {\n    ${twoLines}\n  } else if (a === 2) {\n    three();\n  } else {\n    ${twoLines}\n  }`),
      'src/all.js': fn('  if (a) { one(); } else { one(); }'),
      'src/switch.js': fn('  switch (k) {\n    case 1:\n      one();\n      two();\n      break;\n    case 2:\n      three();\n      break;\n    case 3:\n      one();\n      two();\n      break;\n  }'),
      'src/condition.ts': 'export function run(a: number): void {\n  if (a > 1) {\n    one();\n  } else if (a > 1) {\n    two();\n  }\n}\n',
      'pkg/elif.py': py('    if a > 1:\n        one()\n    elif a>1:\n        two()'),
      'pkg/bodies.py': py('    if a == 1:\n        one()\n        two()\n    elif a == 2:\n        three()\n    else:\n        one()\n        two()'),
      'pkg/match.py': py('    match k:\n        case 1:\n            one()\n            two()\n        case 2:\n            three()\n        case _:\n            one()\n            two()'),
      'src/ElseIf.cs': csRun('      if (a > 1) { One(); } else if (a>1) { Two(); }\n      return null;'),
      'src/Chain.cs': csRun('      if (a == 1) {\n        One();\n        Two();\n      } else if (a == 2) {\n        Three();\n      } else {\n        One();\n        Two();\n      }\n      return null;'),
      'src/Switch.cs': csRun('      switch (k) {\n        case 1:\n          One();\n          Two();\n          break;\n        case 2:\n          Three();\n          break;\n        default:\n          One();\n          Two();\n          break;\n      }\n      return null;'),
    },
    quiet: {
      'src/one-line.js': fn('  if (a === 1) { one(); } else if (a === 2) { three(); } else { one(); }'),
      'src/distinct.js': fn('  if (a > 1) {\n    one();\n  } else if (a > 2) {\n    two();\n  } else {\n    three();\n  }'),
      'pkg/distinct.py': py('    if a > 1:\n        one()\n    elif a > 2:\n        two()'),
      'src/Distinct.cs': csRun('      if (a > 1) { One(); } else if (a > 2) { Two(); } else { Three(); }\n      return null;'),
    },
  });
});

const jsBody = (name) => `export function ${name}(x) {\n  const y = x + 1;\n  save(y);\n  return y;\n}\n`;
const pyBody = (name) => `def ${name}(x):\n    y = x + 1\n    save(y)\n    return y\n`;
const csBody = (name) => `    public int ${name}(int x) {\n      var y = x + 1;\n      Save(y);\n      return y;\n    }`;

test('identical-functions fires on the later of two functions in one file with the same body of three or more lines', async (t) => {
  const found = await assertFires(t, 'identical-functions', {
    fires: {
      'src/pair.js': `${jsBody('left')}\n${jsBody('right')}`,
      'src/pair.ts': `${jsBody('left')}\n${jsBody('right')}`,
      'pkg/pair.py': `${pyBody('left')}\n\n${pyBody('right')}`,
      'src/Pair.cs': cs(`${csBody('Left')}\n${csBody('Right')}`),
    },
    quiet: {
      'src/short.js': 'export function left(x) { return x + 1; }\nexport function right(x) { return x + 1; }\n',
      'src/apart-a.js': jsBody('left'),
      'src/apart-b.js': jsBody('right'),
    },
  });
  const lines = found.filter((f) => f.rule === 'identical-functions').map((f) => [f.file, f.line]).sort();
  assert.deepEqual(lines, [['pkg/pair.py', 7], ['src/Pair.cs', 8], ['src/pair.js', 7], ['src/pair.ts', 7]]);
});

test('identical-functions fires when a change adds a copy of a function the file already had', async (t) => {
  const found = await gateOn(t, { 'src/pair.js': `${jsBody('left')}\n${jsBody('right')}` }, { 'src/pair.js': jsBody('left') });
  assert.deepEqual(found.filter((f) => f.rule === 'identical-functions').map((f) => [f.file, f.line]), [['src/pair.js', 7]]);
});

test('throw-literal fires on a thrown literal in JavaScript and TypeScript, and not on a thrown error object', async (t) => {
  const literals = { string: "'bad'", number: '42', template: '`bad ${a}`', null: 'null', undefined: 'undefined', array: '[1]', object: '{ code: 1 }', true: 'true' };
  await assertFires(t, 'throw-literal', {
    fires: { ...Object.fromEntries(Object.entries(literals).map(([kind, value]) => [`src/${kind}.js`, fn(`  throw ${value};`)])), 'src/string.ts': "export function run(): void {\n  throw 'bad';\n}\n" },
    quiet: { 'src/error.js': fn("  throw new Error('bad');"), 'src/name.js': fn('  throw a;'), 'src/call.js': fn("  throw redirect('/');") },
  });
});

test('broad-catch fires on a Python or C# handler that catches everything and neither raises nor logs it', async (t) => {
  const found = await assertFires(t, 'broad-catch', {
    fires: {
      'pkg/bare.py': pyExcept('except', '        return None'),
      'pkg/exception.py': pyExcept('except Exception', '        return None'),
      'pkg/base.py': pyExcept('except BaseException as e', '        return None'),
      'pkg/tuple.py': pyExcept('except (ValueError, Exception)', '        return None'),
      'pkg/loop.py': py('    for x in xs:\n        try:\n            work(x)\n        except Exception:\n            continue'),
      'pkg/nested.py': pyExcept('except Exception', '        def again():\n            raise\n        return None'),
      'src/Bare.cs': csCatch('catch', '        return null;'),
      'src/Exception.cs': csCatch('catch (Exception e)', '        return null;'),
      'src/System.cs': csCatch('catch (System.Exception)', '        return null;'),
    },
    quiet: {
      'pkg/named.py': pyExcept('except ValueError', '        return None'),
      'pkg/raised.py': pyExcept('except Exception', '        cleanup()\n        raise'),
      'pkg/logged.py': pyExcept('except Exception', '        logger.exception("load failed")\n        return None'),
      'pkg/exc-info.py': pyExcept('except Exception', '        logger.error("load failed", exc_info=True)\n        return None'),
      'pkg/pass.py': pyExcept('except Exception', '        pass'),
      'src/Named.cs': csCatch('catch (IOException e)', '        return null;'),
      'src/Thrown.cs': csCatch('catch (Exception e)', '        Cleanup();\n        throw;'),
      'src/Wrapped.cs': csCatch('catch (Exception e)', '        throw new AppException("load failed", e);'),
      'src/Empty.cs': csCatch('catch (Exception)', ''),
      'src/catch.js': jsCatch('    return null;'),
    },
  });
  assert.deepEqual(filesWith(found, 'swallowed-error'), ['pkg/pass.py'], 'an empty broad handler stays a swallowed-error');
});

test('rethrow-loses-stack fires on a C# catch that throws its own exception by name, beside rethrow-catch when that is all it does', async (t) => {
  const found = await assertFires(t, 'rethrow-loses-stack', {
    fires: {
      'src/Named.cs': csCatch('catch (Exception ex)', '        Cleanup();\n        throw ex;'),
      'src/Only.cs': csCatch('catch (Exception ex)', '        throw ex;'),
    },
    quiet: {
      'src/Bare.cs': csCatch('catch (Exception ex)', '        Cleanup();\n        throw;'),
      'src/Wrapped.cs': csCatch('catch (Exception ex)', '        throw new AppException("x", ex);'),
      'src/Other.cs': csCatch('catch (Exception ex)', '        var other = new AppException("x");\n        throw other;'),
      'src/Lambda.cs': csCatch('catch (Exception ex)', '        Action again = () => { throw ex; };\n        return again;'),
      'src/rethrow.js': jsCatch('    cleanup();\n    throw e;'),
    },
  });
  assert.ok(filesWith(found, 'rethrow-catch').includes('src/Only.cs'), 'throw ex; alone is also a rethrow-catch');
});

test('lost-cause fires on a new error raised in a handler without the caught one, in Python, JavaScript and TypeScript', async (t) => {
  await assertFires(t, 'lost-cause', {
    fires: {
      'pkg/raise.py': pyExcept('except ValueError as e', '        raise RuntimeError("load failed")'),
      'src/throw.js': jsCatch("    throw new Error('load failed');"),
      'src/throw.ts': "export function run(): void {\n  try {\n    work();\n  } catch (e) {\n    throw new Error('load failed');\n  }\n}\n",
    },
    quiet: {
      'pkg/from.py': pyExcept('except ValueError as e', '        raise RuntimeError("load failed") from e'),
      'pkg/none.py': pyExcept('except ValueError as e', '        raise RuntimeError("load failed") from None'),
      'pkg/bare.py': pyExcept('except ValueError as e', '        raise'),
      'src/cause.js': jsCatch("    throw new Error('load failed', { cause: e });"),
      'src/argument.js': jsCatch('    throw new AppError(e);'),
      'src/same.js': jsCatch('    throw e;'),
      'src/Lost.cs': csCatch('catch (Exception e)', '        throw new InvalidOperationException("load failed");'),
    },
  });
});

test('mutable-default fires on a Python parameter whose default is a mutable object, and only in Python', async (t) => {
  const mutable = { list: '[]', dict: '{}', set: '{1, 2}', 'list-call': 'list()', 'dict-call': 'dict()', 'set-call': 'set()', 'list-comp': '[x for x in range(3)]', 'dict-comp': '{x: x for x in range(3)}', 'set-comp': '{x for x in range(3)}' };
  const immutable = { none: 'None', tuple: '()', number: '0', string: '"x"', 'tuple-call': 'tuple()' };
  const def = (value) => `def run(items=${value}):\n    return items\n`;
  await assertFires(t, 'mutable-default', {
    fires: { ...Object.fromEntries(Object.entries(mutable).map(([kind, value]) => [`pkg/${kind}.py`, def(value)])), 'pkg/typed.py': 'def run(items: list = []):\n    return items\n' },
    quiet: { ...Object.fromEntries(Object.entries(immutable).map(([kind, value]) => [`pkg/${kind}.py`, def(value)])), 'src/default.js': 'export function run(items = []) {\n  return items;\n}\n' },
  });
});

test('unused-import fires on an added JavaScript or TypeScript import of a name the module never uses', async (t) => {
  const use = 'export const v = 1;\n';
  await assertFires(t, 'unused-import', {
    fires: {
      'src/named.js': "import { used, unused } from './m.js';\nexport const v = used();\n",
      'src/default.js': `import thing from './m.js';\n${use}`,
      'src/namespace.js': `import * as all from './m.js';\n${use}`,
      'src/alias.ts': `import { a as b } from './m';\n${use}`,
      'src/view.tsx': `import { Shape } from './shape';\n${use}`,
    },
    quiet: {
      'src/jsx.jsx': "import Button from './Button.js';\nexport const v = <Button />;\n",
      'src/member.jsx': "import * as UI from './ui.js';\nexport const v = <UI.Button />;\n",
      'src/typed.ts': "import { Shape } from './shape';\nexport const s: Shape = { w: 1 };\n",
      'src/shorthand.js': "import { a } from './m.js';\nexport const o = { a };\n",
      'src/reexport.js': "import { a } from './m.js';\nexport { a };\n",
      'src/side.js': `import './polyfill.js';\n${use}`,
      'src/react.jsx': `import React from 'react';\n${use}`,
      'src/renamed.js': "import { a as b } from './m.js';\nexport const v = b();\n",
    },
  });
});

test('unused-binding fires on a Python or C# local that is assigned and never read', async (t) => {
  await assertFires(t, 'unused-binding', {
    fires: {
      'pkg/local.py': py('    total = compute()\n    return 1'),
      'src/Local.cs': csRun('      var total = Compute();\n      return 1;'),
    },
    quiet: {
      'pkg/read.py': py('    total = compute()\n    return total'),
      'pkg/underscore.py': py('    _total = compute()\n    return 1'),
      'pkg/tuple.py': py('    first, second = pair()\n    return first'),
      'pkg/global.py': 'COUNTER = 0\n\n\ndef run():\n    global COUNTER\n    COUNTER = 1\n    return 1\n',
      'pkg/locals.py': py('    total = compute()\n    return locals()'),
      'pkg/nested.py': py('    total = compute()\n\n    def inner():\n        return total\n    return inner'),
      'pkg/module.py': 'TOTAL = 1\n',
      'src/Read.cs': csRun('      var total = Compute();\n      return total;'),
      'src/Using.cs': csRun('      using var stream = Open();\n      return 1;'),
    },
  });
});

test('unused-private-member fires on a private member its class never uses, in JavaScript, TypeScript, Python and C#', async (t) => {
  const pyClass = (members) => `class Job:\n${members}\n\n    def run(self):\n        return 1\n`;
  await assertFires(t, 'unused-private-member', {
    fires: {
      'src/field.js': 'export class Job {\n  #count = 0;\n  run() { return 1; }\n}\n',
      'src/method.js': 'export class Job {\n  #helper() { return 1; }\n  run() { return 2; }\n}\n',
      'src/field.ts': 'export class Job {\n  private count = 0;\n  run(): number { return 1; }\n}\n',
      'pkg/method.py': pyClass('    def __helper(self):\n        return 2'),
      'src/Field.cs': cs('    private int count;\n    public int Run() { return 1; }'),
      'src/Method.cs': cs('    private int Helper() { return 2; }\n    public int Run() { return 1; }'),
    },
    quiet: {
      'src/used.js': 'export class Job {\n  #count = 0;\n  run() { return this.#count; }\n}\n',
      'src/used.ts': 'export class Job {\n  private count = 0;\n  run(): number { return this.count; }\n}\n',
      'pkg/used.py': 'class Job:\n    def __helper(self):\n        return 2\n\n    def run(self):\n        return self.__helper()\n',
      'pkg/dunder.py': pyClass('    def __init__(self):\n        self.ready = True'),
      'pkg/single.py': pyClass('    def _helper(self):\n        return 2'),
      'src/Used.cs': cs('    private int count;\n    public int Run() { return count; }'),
      'src/Public.cs': cs('    public int Helper() { return 2; }\n    public int Run() { return 1; }'),
      'src/Partial.cs': 'namespace App {\n  public partial class Job {\n    private int Helper() { return 2; }\n  }\n}\n',
      'src/Attribute.cs': cs('    [JsonProperty]\n    private int count;\n    public int Run() { return 1; }'),
    },
  });
});

test('explicit-any fires on any written as a type in TypeScript, and leaves a cast to any to unsafe-cast', async (t) => {
  const found = await assertFires(t, 'explicit-any', {
    fires: {
      'src/annotation.ts': 'export const x: any = 1;\n',
      'src/argument.ts': 'export const xs: Array<any> = [];\n',
      'src/view.tsx': 'export const x: any = 1;\n',
    },
    quiet: {
      'src/cast.ts': 'export const x = load() as any;\n',
      'src/assertion.ts': 'export const x = <any>load();\n',
      'src/unknown.ts': 'export const x: unknown = 1;\n',
    },
  });
  assert.deepEqual(filesWith(found, 'unsafe-cast'), ['src/assertion.ts', 'src/cast.ts']);
});

test('non-null-assertion fires on a postfix ! in TypeScript', async (t) => {
  const user = 'declare const user: { name: string } | null;\n';
  await assertFires(t, 'non-null-assertion', {
    fires: { 'src/bang.ts': `${user}export const n = user!.name;\n`, 'src/view.tsx': `${user}export const n = user!.name;\n` },
    quiet: { 'src/optional.ts': `${user}export const n = user?.name;\n`, 'src/compare.ts': `${user}export const same = user !== null;\n` },
  });
});

// One file per language holding every candidate that language has, before the change; the change edits only an unrelated line.
const OLD = {
  'src/old.ts': [
    "import { unused } from './m';", '// const total = add(a, b);', '// save(total);', '', '// TODO tidy this', 'export const version = 1;',
    'export function empty(): void {}', 'export function early(): number {\n  return 1;\n  work();\n}',
    'export function twice(a: number): void {\n  if (a > 1) { one(); } else if (a > 1) { two(); }\n}',
    jsBody('left'), jsBody('right'), "export function fail(): void {\n  throw 'bad';\n}",
    "export function wrap(): void {\n  try {\n    work();\n  } catch (e) {\n    throw new Error('x');\n  }\n}",
    'export class Box {\n  #size = 0;\n  get(): number { return 1; }\n}', 'export const anything: any = 1;', 'declare const user: { name: string } | null;', 'export const n = user!.name;',
  ].join('\n'),
  'pkg/old.py': [
    '# total = add(a, b)', '# save(total)', '', '# TODO tidy this', 'VERSION = 1\n\n', 'def empty():\n    pass\n\n', 'def early():\n    return 1\n    work()\n\n',
    'def twice(a):\n    if a > 1:\n        one()\n    elif a > 1:\n        two()\n\n', pyBody('left'), '\n', pyBody('right'), '\n',
    'def wrap():\n    try:\n        return work()\n    except Exception:\n        return None\n\n',
    'def lose():\n    try:\n        return work()\n    except ValueError:\n        raise RuntimeError("x")\n\n', 'def run(items=[]):\n    total = compute()\n    return items\n\n',
    'class Job:\n    def __helper(self):\n        return 2\n',
  ].join('\n'),
  'src/Old.cs': `// var total = Add(a, b);\n// Save(total);\n\n// TODO tidy this\n${cs([
    '    public void Empty() { }', csBody('Left'), csBody('Right'), '    private int count;',
    '    public object Twice(int a) {\n      if (a > 1) { One(); } else if (a > 1) { Two(); }\n      return null;\n    }',
    '    public object Wrap() {\n      try { return Work(); }\n      catch (Exception ex) {\n        Cleanup();\n        throw ex;\n      }\n    }',
    '    public object Keep() {\n      var total = Compute();\n      try { return Work(); }\n      catch (Exception) { return null; }\n    }',
  ].join('\n'))}namespace App {\n  public static class Version {\n    public const int Value = 1;\n  }\n}\n`,
};

test('none of the sixteen candidates fires on what was there before the change', async (t) => {
  const RULES = ['commented-out-code', 'todo-added', 'empty-function', 'unreachable-code', 'identical-branches', 'identical-functions', 'throw-literal', 'broad-catch', 'rethrow-loses-stack', 'lost-cause', 'mutable-default', 'unused-import', 'unused-binding', 'unused-private-member', 'explicit-any', 'non-null-assertion'];
  const after = {
    'src/old.ts': OLD['src/old.ts'].replace('version = 1', 'version = 2'),
    'pkg/old.py': OLD['pkg/old.py'].replace('VERSION = 1', 'VERSION = 2'),
    'src/Old.cs': OLD['src/Old.cs'].replace('Value = 1', 'Value = 2'),
  };
  const fresh = await gateOn(t, OLD);
  for (const rule of RULES) assert.ok(fresh.some((f) => f.rule === rule), `the fixture holds a ${rule} when it is all new`);
  const found = await gateOn(t, after, OLD);
  assert.deepEqual(found.filter((f) => RULES.includes(f.rule)).map((f) => `${f.rule} ${f.file}:${f.line}`), []);
});

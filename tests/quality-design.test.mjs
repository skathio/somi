// The quality gate's design guardrails: how many methods and lines a class holds, how wide an interface is, and switches on a value's
// type, each held at its calibrated limit in product JavaScript, TypeScript and Python.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { listFiles, snapshotTree } from '../scripts/lib/git-tree.mjs';
import { designOf, scoreDesign } from '../scripts/lib/quality/design.mjs';
import { qualityGate } from '../scripts/lib/quality/gate.mjs';
import { DEFAULT_LIMITS, limitsFor, resolveLimits } from '../scripts/lib/quality/limits.mjs';
import { parseSource } from '../scripts/lib/quality/parse.mjs';

const EVERY_LINE = [[1, 1e9]];
const DESIGN_RULES = new Set(['class-methods', 'class-lines', 'interface-members', 'type-switch']);
const LIMITS = limitsFor('pr');

async function facts(file, code) {
  const parsed = await parseSource(file, code);
  try { return designOf(parsed.tree); } finally { parsed.tree.delete(); }
}

async function score(file, code, { added = EVERY_LINE, before = null, toOld, test: isTest = false, limits = LIMITS } = {}) {
  const parsed = await parseSource(file, code);
  const ctx = { mode: 'project', limits, violations: [], warnings: [] };
  try { scoreDesign(ctx, { file, tree: parsed.tree, added, before, toOld, language: parsed.language, test: isTest }); } finally { parsed.tree.delete(); }
  // Class cohesion is held by scoreDesign too, and has tests of its own; these fixtures are about the four limits above.
  const line = (f) => `${f.rule}:${f.value}${f.before === undefined ? '' : `<-${f.before}`}`;
  const held = (list) => list.filter((f) => DESIGN_RULES.has(f.rule)).map(line);
  return { violations: held(ctx.violations), warnings: held(ctx.warnings) };
}

const jsClass = (methods, { name = 'C', bodyLines = 0 } = {}) => {
  const filler = Array.from({ length: bodyLines }, (_, i) => `    this.f${i} = ${i};`).join('\n');
  const ms = Array.from({ length: methods }, (_, i) => (i === 0 ? `  m0() {\n${filler}\n  }` : `  m${i}() { return ${i}; }`));
  return `export class ${name} {\n${ms.join('\n')}\n}\n`;
};
const tsInterface = (n, name = 'Port') => `export interface ${name} {\n${Array.from({ length: n }, (_, i) => `  m${i}(): void;`).join('\n')}\n}\n`;
const typeIfs = (n) => `export function f(x) {\n  if (x instanceof A) return 1;\n${Array.from({ length: n - 1 }, (_, i) => `  else if (x instanceof B${i}) return ${i + 2};`).join('\n')}\n  return 0;\n}\n`;

test('designOf counts a class\'s methods in each form, and its lines of code', async () => {
  const js = 'class C {\n  a() {}\n  static b() {}\n  c = () => 1;\n  d = 1;\n  get e() { return 1; }\n}\n';
  assert.deepEqual((await facts('src/a.js', js)).classes.map((c) => [c.name, c.methods, c.lines]), [['C', 4, 7]], 'a plain field is not a method');
  const py = 'class C:\n    """Doc."""\n    def a(self):\n        return 1\n    @staticmethod\n    def b():\n        return 2\n    x = 1\n';
  assert.deepEqual((await facts('src/a.py', py)).classes.map((c) => [c.name, c.methods, c.lines]), [['C', 2, 7]], 'a docstring is not a line of code');
});

test('designOf measures every interface-like declaration, and only those', async () => {
  const ts = [
    'interface I { a(): void; b: number; }',
    'type T = { a: string; b: string; c: string };',
    'type U = string | number;',
    'abstract class A { abstract a(): void; abstract b(): void; c() {} }',
    'class Plain { a() {} }',
  ].join('\n');
  assert.deepEqual((await facts('src/a.ts', ts)).interfaces.map((i) => [i.name, i.members]), [['I', 2], ['T', 3], ['A', 2]]);
  const py = 'from abc import ABC, abstractmethod\nclass P(ABC):\n    @abstractmethod\n    def a(self): ...\n    @abc.abstractmethod\n    def b(self): ...\n    def c(self): ...\nclass Q:\n    def a(self): ...\n';
  assert.deepEqual((await facts('src/a.py', py)).interfaces.map((i) => [i.name, i.members]), [['P', 2]]);
});

test('designOf counts the branches of a switch on a type, and of a chain that tests a type in each branch', async () => {
  const js = [
    'function a(x) { switch (typeof x) { case "a": return 1; case "b": return 2; default: return 3; } }',
    'function b(x) { switch (x.kind) { case 1: return 1; case 2: return 2; } }',
    'function c(x) { switch (x) { case 1: return 1; case 2: return 2; case 3: return 3; } }',
    'function d(x) { if (x instanceof A) return 1; else if (x.type === "b") return 2; else if (x > 3) return 3; }',
  ].join('\n');
  assert.deepEqual((await facts('src/a.js', js)).switches.map((s) => [s.start, s.branches]), [[1, 2], [2, 2], [4, 2]], 'a default is not a type branch, a switch on a value is not a type switch, and a chain stops at its first branch that tests no type');
  const py = 'def f(x):\n    if isinstance(x, A):\n        return 1\n    elif isinstance(x, B):\n        return 2\n    elif isinstance(x, C):\n        return 3\n    return 0\n';
  assert.deepEqual((await facts('src/a.py', py)).switches.map((s) => s.branches), [3]);
});

test('each guardrail passes at its limit and fails just past it', async () => {
  assert.deepEqual(await score('src/a.js', jsClass(20)), { violations: [], warnings: [] });
  assert.deepEqual((await score('src/a.js', jsClass(21))).violations, ['class-methods:21']);
  assert.deepEqual((await score('src/a.js', jsClass(2, { bodyLines: 395 }))).violations, [], '400 lines of code');
  assert.deepEqual((await score('src/a.js', jsClass(2, { bodyLines: 396 }))).violations, ['class-lines:401']);
  assert.deepEqual((await score('src/a.ts', tsInterface(15))).violations, []);
  assert.deepEqual((await score('src/a.ts', tsInterface(16))).violations, ['interface-members:16']);
  assert.deepEqual((await score('src/a.js', typeIfs(2))).violations, []);
  assert.deepEqual((await score('src/a.js', typeIfs(3))).violations, ['type-switch:3']);
});

test('a class or interface already over its limit warns only when it grew, and one that crossed it fails', async () => {
  const before = { classes: [{ name: 'C', methods: 22, lines: 30 }], interfaces: [{ name: 'Port', members: 18 }] };
  assert.deepEqual(await score('src/a.js', jsClass(22), { before }), { violations: [], warnings: [] }, 'touched but no bigger');
  assert.deepEqual(await score('src/a.js', jsClass(23), { before }), { violations: [], warnings: ['class-methods:23<-22'] });
  assert.deepEqual(await score('src/a.ts', tsInterface(19), { before }), { violations: [], warnings: ['interface-members:19<-18'] });
  const under = { classes: [{ name: 'C', methods: 20, lines: 30 }], interfaces: [] };
  assert.deepEqual((await score('src/a.js', jsClass(21), { before: under })).violations, ['class-methods:21<-20']);
  assert.deepEqual((await score('src/a.js', jsClass(21, { name: 'Renamed' }), { before })).violations, ['class-methods:21'], 'a new name is a new class');
});

test('a type chain the change grew is held against its old length, not only one it started', async () => {
  const shift = (line) => line;
  const grown = { added: [[4, 6]], toOld: (line) => (line >= 4 && line <= 6 ? null : shift(line)) };
  const was = (branches) => ({ classes: [], interfaces: [], switches: [{ start: 2, branches }] });
  assert.deepEqual(await score('src/a.js', typeIfs(5), { ...grown, before: was(2) }), { violations: ['type-switch:5<-2'], warnings: [] }, 'grown past the limit');
  assert.deepEqual(await score('src/a.js', typeIfs(5), { ...grown, before: was(3) }), { violations: [], warnings: ['type-switch:5<-3'] }, 'over already, and grown');
});

test('a class is matched to its old version by where it was, so lines added above it or a shared name do not make it new', async () => {
  const anonymous = `import x from 'x';\n${jsClass(25).replace('export class C', 'export default class')}`;
  const before = { classes: [{ name: '<anonymous:1>', start: 1, methods: 25, lines: 30 }], interfaces: [], switches: [] };
  const below = { added: [[1, 1], [4, 4]], toOld: (line) => (line === 1 || line === 4 ? null : line - 1) };
  assert.deepEqual(await score('src/a.js', anonymous, { ...below, before }), { violations: [], warnings: [] }, 'an over-limit anonymous class moved down a line');
  const twice = `${jsClass(21, { name: 'C' })}${jsClass(2, { name: 'C' })}`;
  const old = { classes: [{ name: 'C', start: 1, methods: 21, lines: 30 }, { name: 'C', start: 30, methods: 2, lines: 5 }], interfaces: [], switches: [] };
  assert.deepEqual(await score('src/a.js', twice, { before: old }), { violations: [], warnings: [] }, 'each same-named class is compared with its own old self');
  assert.deepEqual((await score('src/a.js', twice, { before: { ...old, classes: [old.classes[1]] }, toOld: () => null })).violations, ['class-methods:21'], 'a shared name is not enough to match');
});

test('only what the change touched is held, and test files and C# are not held at all', async () => {
  assert.deepEqual((await score('src/a.js', jsClass(21), { added: [[200, 210]] })).violations, [], 'a class the change did not touch');
  const chain = { classes: [], interfaces: [], switches: [{ start: 2, branches: 3 }] };
  assert.deepEqual(await score('src/a.js', typeIfs(3), { added: [[3, 3]], before: chain }), { violations: [], warnings: [] }, 'a chain over the limit that the change touched but did not grow');
  assert.deepEqual((await score('src/a.test.js', jsClass(21), { test: true })).violations, []);
  const cs = `class C {\n${Array.from({ length: 21 }, (_, i) => `  void M${i}() {}`).join('\n')}\n}\n`;
  assert.deepEqual((await score('src/C.cs', cs)).violations, [], 'not calibrated for C#');
});

test('the levels loosen the design limits, and a project may only tighten them', () => {
  assert.deepEqual(DEFAULT_LIMITS.design, { class_methods: 20, class_lines: 400, interface_members: 15, type_tests: 2, inheritance_depth: 5, class_groups: 1, surface_unused_percent: 80 });
  for (const key of Object.keys(DEFAULT_LIMITS.design)) {
    assert.ok(limitsFor('pr', 'standard').design[key] > DEFAULT_LIMITS.design[key], `standard loosens ${key}`);
    // The limits 5.5.0 added take relaxed from the calibration projects' 99th percentile, which may sit at standard.
    const further = ['class_methods', 'class_lines', 'interface_members', 'type_tests'].includes(key);
    const [standard, relaxed] = [limitsFor('pr', 'standard').design[key], limitsFor('pr', 'relaxed').design[key]];
    assert.ok(further ? relaxed > standard : relaxed >= standard, `relaxed loosens ${key} further`);
  }
  const loose = resolveLimits({ project: { quality: { design: { class_methods: 50, type_tests: 1, wide: 3 } } } });
  assert.equal(loose.limits.design.class_methods, 20, 'a looser project value is ignored');
  assert.equal(loose.limits.design.type_tests, 1, 'a stricter one applies');
  assert.deepEqual(loose.ignored.map((i) => i.key).sort(), ['quality.design.class_methods', 'quality.design.wide']);
  assert.equal(resolveLimits({ global: { quality: { design: { class_methods: 30 } } } }).limits.design.class_methods, 30, 'the user may loosen their own');
  assert.equal(resolveLimits({ global: { quality: { design: { class_methods: -1 } } } }).limits.design.class_methods, 20, 'not a whole number');
});

test('the gate fails a change that adds a class over a design limit, and passes one that keeps an old one as it was', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'somi-design-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: dir, encoding: 'utf8' });
  const write = (file, text) => { fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true }); fs.writeFileSync(path.join(dir, file), text); };
  git('init', '-q');
  write('src/old.js', jsClass(25, { name: 'Old' }));
  git('add', '-A');
  git('commit', '-qm', 'base');
  const run = async () => {
    const from = git('rev-parse', 'HEAD').trim();
    const to = snapshotTree(dir);
    const r = await qualityGate(dir, { from, to, limits: limitsFor('pr'), now: '2031-01-01T00:00:00Z', repoFiles: listFiles(dir, to) });
    return { ok: r.ok, rules: r.violations.filter((v) => DESIGN_RULES.has(v.rule)).map((v) => `${v.rule}:${v.file}`), warned: r.warnings.filter((w) => w.rule.startsWith('class')).map((w) => w.rule) };
  };
  write('src/old.js', jsClass(25, { name: 'Old' }).replace('return 1;', 'return 11;'));
  assert.deepEqual(await run(), { ok: true, rules: [], warned: [] }, 'an old class over the limit, touched but no bigger');
  write('src/new.js', jsClass(21, { name: 'New' }));
  const failed = await run();
  assert.equal(failed.ok, false);
  assert.deepEqual(failed.rules, ['class-methods:src/new.js']);
});

test('the gate warns, not fails, when a line above an over-limit anonymous class moves it down', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'somi-design-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: dir, encoding: 'utf8' });
  const file = path.join(dir, 'src', 'big.js');
  const body = jsClass(25).replace('export class C', 'export default class');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
  git('init', '-q');
  git('add', '-A');
  git('commit', '-qm', 'base');
  fs.writeFileSync(file, `import x from 'x';\n${body.replace('  m1() { return 1; }\n', '  m1() { return 1; }\n  m25() { return x; }\n')}`);
  const from = git('rev-parse', 'HEAD').trim();
  const to = snapshotTree(dir);
  const r = await qualityGate(dir, { from, to, limits: limitsFor('pr'), now: '2031-01-01T00:00:00Z', repoFiles: listFiles(dir, to) });
  assert.deepEqual(r.violations.filter((v) => DESIGN_RULES.has(v.rule)), []);
  assert.deepEqual(r.warnings.filter((w) => DESIGN_RULES.has(w.rule)).map((w) => `${w.rule}:${w.value}<-${w.before}`), ['class-methods:26<-25']);
});

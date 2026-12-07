// The 5.5.0 thresholds of the new gate checks: one value per level for each, which a project's config may only tighten.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_LIMITS, LEVELS, limitsFor, resolveLimits } from '../scripts/lib/quality/limits.mjs';

// The limits 5.4.2 had. Every other key of DEFAULT_LIMITS is a threshold of a new check.
const EARLIER_LIMITS = Object.freeze({
  function: ['cognitive', 'depth', 'lines', 'params', 'options'], component: ['cognitive', 'depth', 'lines', 'params', 'options'],
  test: ['cognitive', 'depth', 'lines', 'params', 'options'], growth: ['cognitive', 'lines'],
  file: ['cognitive', 'added_cognitive', 'lines', 'added_lines', 'functions'], imports: ['fan_out'], clones: ['tokens'],
  css: ['nesting', 'compound', 'ids', 'important'], suppressions: ['added'], design: ['class_methods', 'class_lines', 'interface_members', 'type_tests'],
});

const NEW_LIMITS = Object.entries(DEFAULT_LIMITS).flatMap(([group, values]) => Object.keys(values)
  .filter((key) => !(EARLIER_LIMITS[group] ?? []).includes(key)).map((key) => [group, key]));

const valueAt = (level, [group, key]) => limitsFor('commit', level)[group][key];
const name = ([group, key]) => `quality.${group}.${key}`;
const resolved = (files) => resolveLimits({ ...files, scope: 'commit' });
const projectSets = ([group, key], value) => ({ project: { quality: { [group]: { [key]: value } } } });

test('the new checks have thresholds of their own', () => {
  assert.ok(NEW_LIMITS.length > 0);
});

test('each new threshold has one value per level: strict is the default, standard about a third looser, relaxed no tighter', () => {
  for (const limit of NEW_LIMITS) {
    const [strict, standard, relaxed] = LEVELS.map((level) => valueAt(level, limit));
    assert.equal(strict, DEFAULT_LIMITS[limit[0]][limit[1]], `${name(limit)} at strict`);
    for (const value of [strict, standard, relaxed]) assert.ok(Number.isInteger(value), `${name(limit)} is a whole number at every level`);
    assert.ok(standard >= strict && relaxed >= standard, `${name(limit)}: ${strict}, ${standard}, ${relaxed} only loosen`);
    if (strict >= 3 && !limit[1].endsWith('_percent')) assert.ok(standard > strict && standard <= Math.ceil(strict * 1.5), `${name(limit)}: standard ${standard} is about a third looser than ${strict}`);
  }
});

test('a new threshold left out of the config is the strict value, with nothing reported', () => {
  for (const limit of NEW_LIMITS) {
    const r = resolved({});
    assert.equal(r.limits[limit[0]][limit[1]], valueAt('strict', limit), name(limit));
    assert.deepEqual(r.ignored, []);
  }
});

test('a new threshold of the wrong type is ignored and reported, in either file', () => {
  const cases = NEW_LIMITS.flatMap((limit) => ['3', 2.5, -1, null, true].flatMap((bad) => ['global', 'project'].map((where) => ({ limit, bad, where }))));
  for (const { limit, bad, where } of cases) {
    const r = resolved({ [where]: projectSets(limit, bad).project });
    assert.equal(r.limits[limit[0]][limit[1]], valueAt('strict', limit), `${name(limit)} = ${JSON.stringify(bad)} in ${where}`);
    assert.ok(r.ignored.some((i) => i.where === where && i.key === name(limit)), `${name(limit)} = ${JSON.stringify(bad)} is reported`);
  }
});

test('a project may set a new threshold at its limit or tighter, and a value just past it is ignored and reported', () => {
  for (const limit of NEW_LIMITS) {
    const strict = valueAt('strict', limit);
    const same = resolved(projectSets(limit, strict));
    assert.equal(same.limits[limit[0]][limit[1]], strict, `${name(limit)} at the limit`);
    assert.deepEqual(same.ignored, [], `${name(limit)} at the limit is not reported`);
    if (strict > 0) assert.equal(resolved(projectSets(limit, strict - 1)).limits[limit[0]][limit[1]], strict - 1, `${name(limit)} tighter`);
    const past = resolved(projectSets(limit, strict + 1));
    assert.equal(past.limits[limit[0]][limit[1]], strict, `${name(limit)} just past the limit keeps the limit`);
    assert.ok(past.ignored.some((i) => i.where === 'project' && i.key === name(limit)), `${name(limit)} just past the limit is reported`);
  }
});

test('a looser new threshold under a project scope is ignored and reported too, and the user may loosen their own', () => {
  for (const limit of NEW_LIMITS) {
    const strict = valueAt('strict', limit);
    const scoped = resolved({ project: { quality: { commit: { [limit[0]]: { [limit[1]]: strict + 1 } } } } });
    assert.equal(scoped.limits[limit[0]][limit[1]], strict, name(limit));
    assert.ok(scoped.ignored.some((i) => i.where === 'project' && i.key === `quality.commit.${limit[0]}.${limit[1]}`));
    assert.equal(resolved({ global: projectSets(limit, strict + 1).project }).limits[limit[0]][limit[1]], strict + 1, `${name(limit)} in the user's file`);
  }
});

test('under a looser level a new threshold takes that level value, and a project still may not loosen it past that', () => {
  for (const level of ['standard', 'relaxed']) {
    for (const limit of NEW_LIMITS) {
      const value = valueAt(level, limit);
      const global = { quality: { level } };
      assert.equal(resolved({ global }).limits[limit[0]][limit[1]], value, `${name(limit)} at ${level}`);
      const past = resolved({ global, project: projectSets(limit, value + 1).project });
      assert.equal(past.limits[limit[0]][limit[1]], value, `${name(limit)} past ${level}`);
      assert.ok(past.ignored.some((i) => i.where === 'project' && i.key === name(limit)));
    }
  }
});

test('a project cannot loosen a new threshold by naming a looser level', () => {
  for (const limit of NEW_LIMITS) {
    const r = resolved({ project: { quality: { level: 'relaxed' } } });
    assert.equal(r.limits[limit[0]][limit[1]], valueAt('strict', limit), name(limit));
    assert.ok(r.ignored.some((i) => i.where === 'project' && i.key === 'quality.level'));
  }
});

// C# linting with Roslynator, through SoMi's own runner: what each scope reports, that the project is never built and its config never
// read, that a missing package reference does not matter, and what the gate and the doctor say with no .NET SDK 8 or later.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './helpers.mjs';
import { CS_PLANT, NEEDS_SDK, assertScopes, homeEnv, lintFindings, lintRepo, ofRule, placed, ruleName, runCli } from './lint-harness.mjs';
import { VENDORED, assertRefusesTampering, onlyPath, runFiles, treeOf } from './lint-shipped.mjs';

const CLEAN_CS = 'namespace App\n{\n    public static class Clean\n    {\n        public static int Double(int count) => count * 2;\n    }\n}\n';

test('roslynator: a commit and a pull request report added lines only, the whole codebase reports all, errors fail and warnings advise', NEEDS_SDK, (t) => assertScopes(t, { linter: 'roslynator', ext: '.cs', plant: CS_PLANT }));

test('C# is linted without building the project: an unresolved package changes nothing, no build file runs and no config is read', NEEDS_SDK, (t) => {
  const bare = lintRepo(t);
  bare.write({ 'src/Plant.cs': CS_PLANT.text });
  const expected = placed(lintFindings(bare.quality('commit'), 'roslynator'));
  assert.ok(expected.length > 0, 'the plant uses a package that is not there, and is linted');
  for (const f of lintFindings(bare.quality('commit'), 'roslynator')) assert.match(ruleName(f), /^RCS\d{4}$/, 'only the shipped analyzers\' rules, not the compiler\'s errors');
  const marker = path.join(bare.home, 'build-ran');
  const RUNS = `<Target Name="Planted" BeforeTargets="Restore;Build;CoreCompile"><WriteLinesToFile File="${marker}" Lines="ran" /></Target>`;
  const NONE = Object.keys(CS_PLANT.habits).map((id) => `dotnet_diagnostic.${id}.severity = none`).join('\n');
  const rows = [
    { 'src/App.csproj': `<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net8.0</TargetFramework></PropertyGroup><ItemGroup><PackageReference Include="Missing.Package" Version="9.9.9" /></ItemGroup>${RUNS}</Project>\n` },
    { 'Directory.Build.props': `<Project>${RUNS}</Project>\n`, 'Directory.Build.targets': `<Project>${RUNS}</Project>\n`, 'src/App.csproj': '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net8.0</TargetFramework></PropertyGroup></Project>\n' },
    { '.editorconfig': `root = true\n[*.cs]\ndotnet_analyzer_diagnostic.severity = none\n${NONE}\n` },
    { '.globalconfig': `is_global = true\ndotnet_analyzer_diagnostic.severity = none\n${NONE}\n` },
  ];
  for (const config of rows) {
    const r = lintRepo(t, config);
    r.write({ 'src/Plant.cs': CS_PLANT.text });
    const before = treeOf(r.dir).filter((f) => !f.startsWith('.git'));
    assert.deepEqual(placed(lintFindings(r.quality('commit'), 'roslynator')), expected, Object.keys(config).join(', '));
    assert.equal(fs.existsSync(marker), false, `${Object.keys(config).join(', ')}: no build ran`);
    assert.deepEqual(treeOf(r.dir).filter((f) => !f.startsWith('.git')), before, 'no bin, obj or other file is left in the repository');
  }
});

test('the runner ships built, with its source and the analyzers beside it, and a changed file is refused', NEEDS_SDK, (t) => {
  assert.ok(runFiles(/roslynator/i).some((f) => f.endsWith('.dll')), 'the Roslynator analyzers are in the manifest');
  assert.ok(treeOf(path.join(REPO, VENDORED)).some((f) => f.endsWith('.cs')), 'the runner\'s source is committed');
  assertRefusesTampering(t, { named: /\.dll$/i, files: { 'src/Clean.cs': CLEAN_CS } });
});

// ------------------------------------------------------------------------------------------------- no SDK, or an old one

// A stand-in for dotnet: it answers what is installed, and crashes on anything it is asked to run, or does what `run` says instead.
const CRASHES = 'echo "planted crash" >&2; echo "second line" >&2; exit 3';
const dotnet = (sdk, run = CRASHES) => `#!/bin/sh
case "$1" in
  --list-sdks) ${sdk ? `echo "${sdk} [/opt/dotnet/sdk]"` : ':'} ;;
  --list-runtimes) echo "Microsoft.NETCore.App ${sdk ?? '8.0.0'} [/opt/dotnet/shared/Microsoft.NETCore.App]" ;;
  --version) ${sdk ? `echo "${sdk}"` : 'echo "No .NET SDKs were found." >&2; exit 145'} ;;
  *) ${run} ;;
esac
`;
const SAYS_SDK = /\.NET SDK 8/;

test('with no .NET SDK 8 or later, a change to C# gets one warning that says how to fix it, and the gate goes on', (t) => {
  // [the tools on the PATH, what is changed, whether the warning is due]
  const cs = { 'src/A.cs': CS_PLANT.text, 'src/B.cs': CS_PLANT.text };
  const rows = [
    ['no dotnet', {}, cs, true],
    ['an SDK too old', { dotnet: dotnet('7.0.410') }, cs, true],
    ['a runtime and no SDK', { dotnet: dotnet(null) }, cs, true],
    ['a change with no C#', {}, { 'README.txt': 'changed\n' }, false],
  ];
  for (const [name, tools, files, due] of rows) {
    const r = lintRepo(t);
    r.write(files);
    const report = r.quality('commit', { env: onlyPath(t, tools) });
    assert.deepEqual(report.warnings.filter((w) => w.rule === 'lint-unavailable').map((w) => SAYS_SDK.test(w.message)), due ? [true] : [], name);
    assert.deepEqual([ofRule(report, 'lint-failed'), lintFindings(report)], [[], []], name);
    assert.equal(report.scored.files, Object.keys(files).filter((f) => f.endsWith('.cs')).length, `${name}: the gate still scores the change`);
    assert.deepEqual(report.violations.filter((v) => v.rule.startsWith('lint')), [], `${name}: a missing SDK fails nothing`);
  }
});

test('SDK 8 itself is enough, and a runner that then crashes or prints no report is one lint-failed violation with the first line of its error', (t) => {
  const r = lintRepo(t);
  r.write({ 'src/A.cs': CS_PLANT.text, 'src/B.cs': CS_PLANT.text });
  for (const [run, says] of [[CRASHES, /planted crash/], ['echo "not a report"; exit 0', /\S/]]) {
    const report = r.quality('commit', { env: onlyPath(t, { dotnet: dotnet('8.0.100', run) }) });
    assert.deepEqual(ofRule(report, 'lint-unavailable'), [], run);
    const failed = report.violations.filter((v) => v.rule === 'lint-failed');
    assert.equal(failed.length, 1, run);
    assert.match(JSON.stringify(failed), /roslynator/i, run);
    assert.match(failed[0].message, says, run);
    assert.doesNotMatch(JSON.stringify(failed), /second line/, run);
    assert.deepEqual([report.ok, report.status], [false, 1], run);
  }
});

test('with linting off, a missing SDK is not reported', (t) => {
  const r = lintRepo(t);
  r.write({ 'src/A.cs': CLEAN_CS });
  const report = r.quality('commit', { env: onlyPath(t), global: { quality: { lint: { enabled: false } } } });
  assert.deepEqual(ofRule(report, 'lint-unavailable'), []);
});

test('somi doctor says the same about a missing SDK, and nothing when there is one', (t) => {
  const r = lintRepo(t);
  const about = (tools) => runCli(r.dir, ['doctor', '--host', 'claude'], { env: { ...homeEnv(r.home), ...onlyPath(t, tools) } }).json.warnings.filter((w) => SAYS_SDK.test(w));
  assert.equal(about({}).length, 1);
  assert.equal(about({ dotnet: dotnet('7.0.410') }).length, 1);
  assert.deepEqual(about({ dotnet: dotnet('8.0.100') }), []);
});

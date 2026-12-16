// The hand-written content must match the repo it describes. Each check here fails when the plugin changes
// and the page was not updated with it: that is how the page stays current from release to release.
import { describe, expect, it } from 'vitest';
import { LIMITS, ROADMAP as roadmap, roadmapProblems, type RoadmapEntry } from '../src/content/roadmap';
import { COMMANDS } from '../src/content/commands';
import { HOOK_EVENTS, HOOKS } from '../src/content/hooks';
import { SHARD_STEPS } from '../src/content/shards';
import { changelogAnchor, changelogUrl, FACTS, formatDate, formatSpan, monthsSpanned } from '../src/lib/facts';

const sorted = (xs: string[]) => [...xs].sort();

describe('content matches the repo', () => {
  it('places every command in commands/, and only those', () => {
    expect(sorted(Object.keys(COMMANDS))).toEqual(sorted(FACTS.commands));
  });

  it('describes every registered hook, and only those', () => {
    expect(sorted(Object.keys(HOOKS))).toEqual(sorted(FACTS.hooks.map((h) => h.name)));
    for (const h of FACTS.hooks) expect(HOOK_EVENTS, h.event).toHaveProperty(h.event);
  });

  it('describes every step a shard can join, and only those', () => {
    expect(sorted(Object.keys(SHARD_STEPS))).toEqual(sorted(FACTS.shardSteps));
  });

  it('covers every CHANGELOG release exactly once on the roadmap', () => {
    const covered = roadmap.eras.flatMap((e) => e.entries.flatMap((x) => x.covers));
    expect(sorted(covered)).toEqual(sorted(FACTS.releases.map((r) => r.version)));
    for (const e of roadmap.eras.flatMap((x) => x.entries)) expect(e.covers).toContain(e.version);
  });

  it('shows the latest release as the current one', () => {
    const last = roadmap.eras.at(-1)!.entries.at(-1)!;
    expect(last.version).toBe(FACTS.version);
  });

  it('keeps the roadmap within its limits, one entry per minor line', () => {
    expect(roadmapProblems(roadmap)).toEqual([]);
  });

  it('gives a roadmap entry no field beyond the short ones', () => {
    const allowed = ['version', 'label', 'covers', 'title', 'body'];
    for (const e of roadmap.eras.flatMap((x) => x.entries)) expect(allowed, e.version).toEqual(expect.arrayContaining(Object.keys(e)));
  });
});

describe('roadmapProblems', () => {
  const entry = (over: Partial<RoadmapEntry> = {}): RoadmapEntry => ({ version: '1.0.0', covers: ['1.0.0'], title: 't', body: 'b', ...over });
  const withEntries = (...entries: RoadmapEntry[]) => ({ eras: [{ label: 'Era', summary: 's', entries }] });
  // Each text field, the name its problem carries, and a roadmap with that field set.
  const FIELDS = [
    { field: 'title', limit: 60, name: '1.0.0', set: (text: string) => withEntries(entry({ title: text })) },
    { field: 'body', limit: 160, name: '1.0.0', set: (text: string) => withEntries(entry({ body: text })) },
    { field: 'summary', limit: 240, name: 'Era', set: (text: string) => ({ eras: [{ label: 'Era', summary: text, entries: [entry()] }] }) },
  ] as const;

  it.each(FIELDS)('accepts a $field of exactly $limit characters', ({ field, limit, set }) => {
    expect(LIMITS[field]).toBe(limit);
    expect(roadmapProblems(set('x'.repeat(limit)))).toEqual([]);
  });

  it.each(FIELDS)('reports a $field one character over $limit, by name', ({ field, limit, name, set }) => {
    expect(roadmapProblems(set('x'.repeat(limit + 1)))).toEqual([`${name}: ${field} has ${limit + 1} characters, the limit is ${limit}`]);
  });

  it.each(FIELDS)('reports a missing, empty or blank $field, by name', ({ field, name, set }) => {
    for (const text of [undefined as unknown as string, '', ' ']) expect(roadmapProblems(set(text))).toEqual([`${name}: ${field} is missing or empty`]);
  });

  it('reports a minor line covered by two entries, also across eras', () => {
    const first = entry({ version: '1.2.0', covers: ['1.2.0'] });
    const patch = entry({ version: '1.2.1', covers: ['1.2.1'] });
    const problem = ['1.2: its releases are covered by more than one entry (1.2.0, 1.2.1)'];
    expect(roadmapProblems(withEntries(first, patch))).toEqual(problem);
    expect(roadmapProblems({ eras: [first, patch].map((e) => ({ label: e.version, summary: 's', entries: [e] })) })).toEqual(problem);
  });

  it('accepts one entry covering several minor lines, and lines that only share a prefix', () => {
    expect(roadmapProblems(withEntries(entry({ version: '1.1.0', covers: ['1.1.0', '1.1.1', '1.2.0'] }), entry({ version: '1.10.0', covers: ['1.10.0'] })))).toEqual([]);
  });
});

describe('CHANGELOG links', () => {
  const release = (version: string) => FACTS.releases.find((r) => r.version === version)!;

  it("match GitHub's anchor for a plain heading", () => {
    expect(changelogAnchor(release('5.6.1'))).toBe('561--2026-12-14--fix-somi_quality-says-it-is-read-only-so-copilot-code-review-can-call-it');
  });

  it("match GitHub's anchor for a heading with backticks, bold and an apostrophe", () => {
    expect(changelogAnchor({ version: '1.0.0', date: '2026-06-21', title: "Copilot's rename to **SoMi** (`@skathio/somi`)" })).toBe('100--2026-06-21--copilots-rename-to-somi-skathiosomi');
  });

  it('refuse a version the CHANGELOG does not have', () => {
    expect(() => changelogUrl('0.0.0')).toThrow('no CHANGELOG release 0.0.0');
  });
});

describe('fact helpers', () => {
  it('formats dates', () => {
    expect(formatDate('2026-10-25')).toBe('25 Oct 2026');
    expect(formatDate('2026-05-01')).toBe('1 May 2026');
  });
  it('formats a span, with the year once when both dates share it', () => {
    expect(formatSpan('2026-11-09', '2026-12-16')).toBe('9 Nov – 16 Dec 2026');
    expect(formatSpan('2026-12-16', '2027-01-04')).toBe('16 Dec 2026 – 4 Jan 2027');
    expect(formatSpan('2026-12-16', '2026-12-16')).toBe('16 Dec 2026');
  });
  it('counts whole months, at least one', () => {
    expect(monthsSpanned([{ version: 'a', date: '2026-05-21', title: '' }, { version: 'b', date: '2026-10-25', title: '' }])).toBe(5);
    expect(monthsSpanned([{ version: 'a', date: '2026-05-21', title: '' }])).toBe(1);
  });
});

describe('parseReleases', async () => {
  // @ts-expect-error -- a plain .mjs build script without type declarations
  const { parseReleases } = await import('../scripts/facts.mjs');
  it('reads dated release headings and skips [Unreleased]', () => {
    const text = '# Changelog\n\n## [Unreleased]\n\n## [4.1.0] — 2026-11-02 — feat: x\n\nbody\n\n## [4.0.0] — 2026-10-25 — feat!: y\n';
    expect(parseReleases(text)).toEqual([
      { version: '4.1.0', date: '2026-11-02', title: 'feat: x' },
      { version: '4.0.0', date: '2026-10-25', title: 'feat!: y' },
    ]);
  });
  it('ignores headings that are not releases', () => {
    expect(parseReleases('## [4.1.0] - 2026-11-02 - hyphens\n## Notes\n')).toEqual([]);
  });
});

import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { App, NAV } from '../src/App';
import { Rich } from '../src/components/ui';
import { ROADMAP, type RoadmapEntry } from '../src/content/roadmap';
import { changelogUrl, FACTS, formatDate, formatSpan, releaseDate } from '../src/lib/facts';

const html = renderToString(<App />);
const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));

describe('the rendered page', () => {
  it('has every section the navigation points to', () => {
    for (const { id } of NAV) expect(ids, id).toContain(id);
    expect(ids).toContain('top');
  });

  it('has no in-page link or label reference that resolves to nothing', () => {
    for (const m of html.matchAll(/\shref="#([^"]*)"/g)) expect(ids, `#${m[1]}`).toContain(m[1]);
    for (const m of html.matchAll(/\saria-labelledby="([^"]+)"/g)) expect(ids, m[1]).toContain(m[1]);
  });

  it('lets a card shrink below its widest code line, so a long command scrolls in its block instead of widening the page on a phone', () => {
    // A card is a grid item, and a grid item without min-w-0 is as wide as its longest unbroken line: the install commands made the page
    // 613 px wide at 360. jsdom has no layout, so this checks the class that fixes it on every card that holds a code block.
    const cards = [...html.matchAll(/<div class="([^"]*rounded-xl border border-line bg-surface[^"]*)"/g)];
    const withCode = cards.filter((m, i) => html.slice(m.index, cards[i + 1]?.index ?? html.length).includes('<pre'));
    expect(withCode.length).toBeGreaterThan(0);
    for (const m of withCode) expect(m[1].split(/\s+/), m[1]).toContain('min-w-0');
  });

  it('has no duplicate ids', () => {
    const all = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    expect(all.length).toBe(new Set(all).size);
  });

  it('states the current version and every command', () => {
    expect(html).toContain(FACTS.version);
    for (const c of FACTS.commands) expect(html, c).toContain(`/${c}`);
  });

  it('links out only to the project', () => {
    for (const m of html.matchAll(/\shref="(https?:[^"]+)"/g)) expect(m[1]).toMatch(/^https:\/\/github\.com\/skathio\/somi\b/);
  });

  // The header's Docs link is <site-nav>'s docs attribute, checked in site-nav.test.tsx.
  it('links the docs site, which is built under the same Pages base', () => {
    const local = [...html.matchAll(/<a\b[^>]*\shref="(\/[^"]*)"/g)].map((m) => m[1]);
    expect(local).toContain('/somi/docs/BENCHMARK.html');
    for (const href of local) expect(href).toMatch(/^\/somi\/docs\//);
  });
});

describe('the roadmap section', () => {
  const section = html.match(/<section id="roadmap"[\s\S]*?<\/section>/)![0];
  const eras = section.split(/(?=<li class="grid )/).slice(1);
  const newestFirst = [...ROADMAP.eras].reverse();
  const current = ROADMAP.eras.at(-1)!.entries.at(-1)!;
  const rich = (text: string) => renderToString(<Rich text={text} />);
  const textOf = (markup: string) => markup.replace(/<[^>]+>/g, '');
  const foldedOf = (era: string) => era.match(/<details\b[\s\S]*?<\/details>/)![0];

  function expectEntry(markup: string, e: RoadmapEntry) {
    for (const part of [formatDate(releaseDate(e.version)), rich(e.title), rich(e.body)]) expect(markup, e.version).toContain(part);
    const link = markup.match(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/)!;
    expect(link[1]).toBe(changelogUrl(e.version));
    expect(textOf(link[2])).toBe(`${e.label ?? e.version} in the CHANGELOG`);
  }

  it('has one row per era, newest first, with its versions, dates, name and summary', () => {
    expect(eras).toHaveLength(newestFirst.length);
    const ranges = eras.map((era) => textOf(era.match(/<p class="font-mono[^>]*>.*?<\/p>/)![0]));
    expect(ranges.slice(-4)).toEqual(['5.x', '4.x', '1.x–3.x', '0.x']);
    eras.forEach((era, i) => {
      const { label, summary, entries } = newestFirst[i];
      const covered = entries.flatMap((e) => e.covers);
      const dates = formatSpan(releaseDate(covered[0]), releaseDate(covered.at(-1)!));
      for (const part of [dates, `>${label}</h3>`, rich(summary)]) expect(era, label).toContain(part);
    });
  });

  it('shows the current release open in its own era, and nowhere else', () => {
    const open = eras[0].slice(0, eras[0].indexOf('<details'));
    expect(open).toContain('>Current release<');
    expectEntry(open.slice(open.indexOf('>Current release<')), current);
    expect(section.split(changelogUrl(current.version))).toHaveLength(2);
    expect(section.split('>Current release<')).toHaveLength(2);
  });

  it('folds every other release under its era, closed, newest first, one row each', () => {
    eras.forEach((era, i) => {
      const entries = newestFirst[i].entries.filter((e) => e !== current).reverse();
      // An era that holds only the current release, as a new major line does, has nothing to fold.
      if (entries.length === 0) return expect(era).not.toMatch(/<details\b/);
      const folded = foldedOf(era);
      expect(folded.match(/<details\b[^>]*>/)![0]).not.toMatch(/\sopen\b/);
      expect(textOf(folded.match(/<summary\b[\s\S]*?<\/summary>/)![0])).toMatch(new RegExp(`^${entries.length} (earlier )?versions? in `));
      const rows = folded.match(/<li\b[\s\S]*?<\/li>/g)!;
      expect(rows).toHaveLength(entries.length);
      entries.forEach((e, j) => expectEntry(rows[j], e));
    });
  });
});

describe('Rich', () => {
  it('renders code and bold, with code inside bold', () => {
    const out = renderToString(<Rich text="**Native `somi-*` agents.** then `x` and **y**" />);
    expect(out).toContain('<b class="font-semibold text-ink">Native <code>somi-*</code> agents.</b>');
    expect(out).toContain('<code>x</code>');
    expect(out).toContain('<b class="font-semibold text-ink">y</b>');
  });
});

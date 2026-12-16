import { ROADMAP as roadmap, type RoadmapEntry, type RoadmapEra } from '../content/roadmap';
import { changelogUrl, FACTS, formatDate, formatSpan, releaseDate } from '../lib/facts';
import { Rich, Section } from './ui';

// roadmap.json is oldest first; the page reads newest first.
const ERAS = roadmap.eras.toReversed();

export function Roadmap() {
  return (
    <Section
      id="roadmap"
      kicker="Roadmap"
      title="From three commands to a measured system"
      lede={roadmap.intro.replace('{commands}', String(FACTS.commands.length))}
    >
      <ol className="mt-10 border-b border-line">
        {ERAS.map((era) => (
          <Era key={era.label} era={era} />
        ))}
      </ol>
    </Section>
  );
}

/** The major versions a list of releases spans: `5.x`, or `1.x–3.x`. */
function majors(covered: string[]): string {
  const [first, last] = [covered[0], covered[covered.length - 1]].map((v) => `${v.split('.')[0]}.x`);
  return first === last ? first : `${first}–${last}`;
}

// One row per era: its versions and dates on the left, what it was about on the right, its releases folded under that.
function Era({ era }: { era: RoadmapEra }) {
  const covered = era.entries.flatMap((e) => e.covers);
  const range = majors(covered);
  const current = era.entries.find((e) => e.version === FACTS.version);
  const folded = era.entries.filter((e) => e !== current).toReversed();
  return (
    <li className="grid gap-x-10 gap-y-4 border-t border-line py-8 md:grid-cols-[11rem_minmax(0,1fr)]">
      <div className="flex flex-wrap items-baseline gap-x-4 text-sm text-muted md:block">
        <p className={`font-mono text-2xl font-bold ${current ? 'text-accent' : 'text-ink'}`}>{range}</p>
        <p className="md:mt-2">{formatSpan(releaseDate(covered[0]), releaseDate(covered[covered.length - 1]))}</p>
      </div>
      <div className="min-w-0">
        <h3 className="text-xl font-semibold">{era.label}</h3>
        <p className="mt-1 max-w-3xl text-muted">
          <Rich text={era.summary} />
        </p>
        {current && (
          <div className="mt-5 rounded-xl border border-line bg-surface p-5 shadow-sm">
            <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-accent">Current release</p>
            <Entry entry={current} />
          </div>
        )}
        {folded.length > 0 && (
          <details className="mt-4">
            <summary className="w-fit cursor-pointer py-1 text-sm font-semibold marker:text-accent hover:text-accent">
              {`${folded.length} ${current ? 'earlier ' : ''}${folded.length === 1 ? 'version' : 'versions'} in ${range}`}
            </summary>
            <ol className="mt-3 divide-y divide-line border-t border-line">
              {folded.map((e) => (
                <li key={e.version} className="py-4">
                  <Entry entry={e} />
                </li>
              ))}
            </ol>
          </details>
        )}
      </div>
    </li>
  );
}

// Version, text and date in three columns; on a phone the version and date share the first line.
function Entry({ entry }: { entry: RoadmapEntry }) {
  return (
    <div className="grid grid-cols-[1fr_auto] items-baseline gap-x-5 gap-y-1 sm:grid-cols-[4.5rem_minmax(0,1fr)_auto]">
      <a className="w-fit whitespace-nowrap font-mono font-bold underline decoration-line decoration-2 underline-offset-4 hover:decoration-accent" href={changelogUrl(entry.version)}>
        {entry.label ?? entry.version}
        <span className="sr-only"> in the CHANGELOG</span>
      </a>
      <span className="whitespace-nowrap text-sm text-muted sm:col-start-3">{formatDate(releaseDate(entry.version))}</span>
      <div className="col-span-2 min-w-0 sm:col-span-1 sm:col-start-2 sm:row-start-1">
        <p className="font-semibold">{entry.title}</p>
        <p className="mt-0.5 max-w-2xl text-muted">
          <Rich text={entry.body} />
        </p>
      </div>
    </div>
  );
}

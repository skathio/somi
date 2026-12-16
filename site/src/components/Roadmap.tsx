import { ROADMAP as roadmap, type RoadmapEntry, type RoadmapEra } from '../content/roadmap';
import { changelogUrl, FACTS, formatDate, releaseDate } from '../lib/facts';
import { Card, Rich, Section } from './ui';

// roadmap.json is oldest first; the page reads newest first.
const ERAS = roadmap.eras.toReversed();
const CURRENT = ERAS[0].entries.at(-1)!;

export function Roadmap() {
  return (
    <Section
      id="roadmap"
      kicker="Roadmap"
      title="From three commands to a measured system"
      lede={roadmap.intro.replace('{commands}', String(FACTS.commands.length))}
    >
      <div className="mt-10 grid gap-4 md:grid-cols-2">
        <Card title="Now">
          <Entry entry={CURRENT} />
        </Card>
        <Card title="Next">
          <p>
            <Rich text={roadmap.open} />
          </p>
        </Card>
      </div>
      <div className="mt-8 border-t border-line">
        {ERAS.map((era) => (
          <Era key={era.label} era={era} />
        ))}
      </div>
    </Section>
  );
}

function Era({ era }: { era: RoadmapEra }) {
  const covered = era.entries.flatMap((e) => e.covers);
  const first = covered[0];
  const last = covered.at(-1)!;
  return (
    <details className="border-b border-line">
      <summary className="cursor-pointer py-4 marker:text-accent">
        <h3 className="ml-1 inline text-lg font-semibold">{era.label}</h3>
        <div className="mt-1 flex flex-wrap gap-x-3 text-sm text-muted">
          <span className="font-mono">{`${first} – ${last}`}</span>
          <span>{`${covered.length} ${covered.length === 1 ? 'release' : 'releases'}`}</span>
          <span>{`${formatDate(releaseDate(first))} – ${formatDate(releaseDate(last))}`}</span>
        </div>
        <p className="mt-1 max-w-3xl text-muted">
          <Rich text={era.summary} />
        </p>
      </summary>
      <ol className="mb-5 space-y-4 border-l-2 border-line pl-5 text-muted">
        {era.entries.toReversed().map((e) => (
          <li key={e.version}>
            <Entry entry={e} marked={e === CURRENT} />
          </li>
        ))}
      </ol>
    </details>
  );
}

function Entry({ entry, marked = false }: { entry: RoadmapEntry; marked?: boolean }) {
  const label = entry.label ?? entry.version;
  return (
    <>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <span className={`font-mono font-bold ${entry.major ? 'text-accent' : 'text-ink'}`}>{label}</span>
        {marked && <span className="rounded bg-accent-soft px-1.5 text-xs font-semibold text-accent">current</span>}
        <span className="text-sm">{formatDate(releaseDate(entry.version))}</span>
        <span className="font-semibold text-ink">{entry.title}</span>
      </div>
      <p className="mt-1 max-w-3xl">
        <Rich text={entry.body} />{' '}
        <a className="whitespace-nowrap text-sm text-accent underline" href={changelogUrl(entry.version)}>
          {`CHANGELOG ${label}`}
        </a>
      </p>
    </>
  );
}

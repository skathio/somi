import raw from './roadmap.json';

// roadmap.json is JSON, not TS, so the repo's own zero-dependency release gate
// (tests/surface.test.mjs) can read it without this package installed.

export interface RoadmapEntry {
  /** The release whose CHANGELOG date and heading the entry shows. */
  version: string;
  /** Shown instead of `version` when one entry spans several releases, e.g. "2.1–2.2". */
  label?: string;
  /** Every CHANGELOG release this entry accounts for; together the entries cover each release once. */
  covers: string[];
  title: string;
  major?: boolean;
  /** One sentence or two, within LIMITS.body. */
  body: string;
}

export interface RoadmapEra {
  label: string;
  summary: string;
  entries: RoadmapEntry[];
}

/** Eras and their entries are oldest first, so the last entry is the current release. */
export interface Roadmap {
  intro: string;
  eras: RoadmapEra[];
  open: string;
}

/** The most characters each text may have, counted as written in roadmap.json, markup included. */
export const LIMITS = { title: 60, body: 160, summary: 240, open: 240 };

function textProblems(where: string, field: keyof typeof LIMITS, text: string | undefined): string[] {
  if (!text?.trim()) return [`${where}: ${field} is missing or empty`];
  return text.length > LIMITS[field] ? [`${where}: ${field} has ${text.length} characters, the limit is ${LIMITS[field]}`] : [];
}

function splitLines(entries: RoadmapEntry[]): string[] {
  const entriesByLine = new Map<string, Set<string>>();
  for (const entry of entries) {
    for (const release of entry.covers) {
      const line = release.split('.').slice(0, 2).join('.');
      entriesByLine.set(line, (entriesByLine.get(line) ?? new Set()).add(entry.version));
    }
  }
  return [...entriesByLine]
    .filter(([, versions]) => versions.size > 1)
    .map(([line, versions]) => `${line}: its releases are covered by more than one entry (${[...versions].join(', ')})`);
}

/** What keeps the roadmap from growing back: one message per text outside LIMITS and per minor line split over entries. */
export function roadmapProblems({ eras, open }: Pick<Roadmap, 'eras' | 'open'>): string[] {
  const entries = eras.flatMap((era) => era.entries);
  return [
    ...eras.flatMap((era) => textProblems(era.label, 'summary', era.summary)),
    ...entries.flatMap((e) => [...textProblems(e.version, 'title', e.title), ...textProblems(e.version, 'body', e.body)]),
    ...textProblems('roadmap', 'open', open),
    ...splitLines(entries),
  ];
}

export const ROADMAP: Roadmap = raw;

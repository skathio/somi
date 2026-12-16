import raw from '../generated/facts.json';

export interface Release {
  version: string;
  date: string;
  title: string;
}

export interface Facts {
  version: string;
  releases: Release[];
  commands: string[];
  agents: string[];
  skills: string[];
  hooks: { name: string; event: string }[];
  /** The named steps a shard can join, from scripts/lib/shards.mjs. */
  shardSteps: string[];
}

/** Generated from the repo by scripts/facts.mjs; see that file for where each field comes from. */
export const FACTS = raw as Facts;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** `2026-10-25` -> `25 Oct 2026`. */
export function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** Two dates as a span, the year once when they share it: `9 Nov – 16 Dec 2026`. */
export function formatSpan(first: string, last: string): string {
  if (first === last) return formatDate(first);
  const from = formatDate(first);
  const sameYear = first.slice(0, 4) === last.slice(0, 4);
  return `${sameYear ? from.slice(0, -5) : from} – ${formatDate(last)}`;
}

function findRelease(version: string): Release {
  const r = FACTS.releases.find((x) => x.version === version);
  if (!r) throw new Error(`no CHANGELOG release ${version}`);
  return r;
}

export function releaseDate(version: string): string {
  return findRelease(version).date;
}

/** The anchor GitHub gives a release's CHANGELOG heading, `## [version] — date — title`. */
export function changelogAnchor({ version, date, title }: Release): string {
  return `[${version}] — ${date} — ${title}`
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_\- ]/gu, '')
    .replaceAll(' ', '-');
}

/** The release's heading in the CHANGELOG on GitHub; throws when the CHANGELOG has no such release. */
export function changelogUrl(version: string): string {
  return `https://github.com/skathio/somi/blob/main/CHANGELOG.md#${changelogAnchor(findRelease(version))}`;
}

/** Whole months between the first and the latest release, at least 1. */
export function monthsSpanned(releases: Release[]): number {
  const dates = releases.map((r) => Date.parse(r.date));
  const days = (Math.max(...dates) - Math.min(...dates)) / 86_400_000;
  return Math.max(1, Math.round(days / 30.44));
}

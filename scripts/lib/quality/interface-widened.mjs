// quality/interface-widened.mjs: interface-widened (ISP-3), for interfaces.mjs: a change adds a member to an interface that was there
// before, and adds it as optional or stubs it in an implementer (an empty body, or one that only throws), so the interface grew for one
// client and the others carry a stub. The stub is looked for in the files the change touched, where the change that widened it put it.

import { inAdded, report } from './findings.mjs';
import { contractOf } from './class-model.mjs';

// The members a change added to an interface that was there before: an optional one is reported at once, and the rest are kept until
// the stubs of every file the change touched are known.
export function recordWidened(ctx, { file, language, type, added, had }) {
  for (const m of contractOf(type).filter((x) => inAdded(added, x.line) && !had.includes(x.name))) {
    if (m.optional) report(ctx, { rule: 'interface-widened', file, line: m.line, name: `${type.name}.${m.name}`, value: 1, limit: 0 }, language);
    else ctx.shapes.widened.push({ file, language, iface: type.name, member: m.name, line: m.line });
  }
}

/** interface-widened for each member a change added that an implementer stubs, in a file the change touched. index is type-index.mjs's typeIndex. */
export async function scoreWidened(ctx, index, familyOf) {
  for (const w of ctx.shapes.widened) {
    for (const s of ctx.shapes.stubs.filter((x) => x.name === w.member && x.bases.includes(w.iface))) {
      if ((await index.find(w.iface, s.file, familyOf(s.file)))?.file !== w.file) continue;
      report(ctx, { rule: 'interface-widened', file: w.file, line: w.line, name: `${w.iface}.${w.member}`, value: 1, limit: 0 }, w.language);
      break;
    }
  }
}

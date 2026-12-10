// quality/cohesion.mjs: class cohesion as LCOM4: how many groups a class's methods fall into, where two methods
// are in one group when they use a field in common or one calls the other, through this in JavaScript and TypeScript and through the
// method's first parameter (self or cls) in Python. A class whose methods form more than one group holds that many separate jobs.
// Constructors are left out, since they set every field and would join every group, and so are abstract methods, which have no body
// to join one. design.mjs holds a change to it as class-cohesion.

import { descendants, field } from './nodes.mjs';

const CONSTRUCTOR = /^(constructor|__init__|__new__)$/;
const ABSTRACT = /^@(abc\.)?abstractmethod\b/m;
const FUNCTION_VALUES = new Set(['arrow_function', 'function_expression', 'function']);

// A class member that is a method with a body, as { name, body, self }: self is how the body names the instance.
function methodOf(member) {
  if (member.type === 'method_definition') return { name: field(member, 'name')?.text, body: field(member, 'body'), self: 'this' };
  if ((member.type === 'field_definition' || member.type === 'public_field_definition') && FUNCTION_VALUES.has(field(member, 'value')?.type)) {
    return { name: (field(member, 'property') ?? field(member, 'name'))?.text, body: field(field(member, 'value'), 'body'), self: 'this' };
  }
  const def = member.type === 'decorated_definition' && !ABSTRACT.test(member.text) ? field(member, 'definition') : member;
  if (def?.type !== 'function_definition') return null;
  return { name: field(def, 'name')?.text, body: field(def, 'body'), self: field(def, 'parameters')?.namedChildren[0]?.text };
}

// The member names a method's body reaches through its instance: this.x in JavaScript, self.x in Python.
function membersUsed(method) {
  if (!method.body || !method.self) return new Set();
  const reads = descendants(method.body, new Set(['member_expression', 'attribute']));
  const own = reads.filter((n) => (field(n, 'object')?.text ?? '') === method.self);
  return new Set(own.map((n) => (field(n, 'property') ?? field(n, 'attribute'))?.text).filter(Boolean));
}

/** How many groups the methods of a class node fall into: 0 with no method, 1 when they all hang together. */
export function cohesionGroups(classNode) {
  const methods = (field(classNode, 'body')?.namedChildren ?? []).map(methodOf).filter((m) => m?.name && !CONSTRUCTOR.test(m.name));
  const parent = methods.map((_, i) => i);
  const root = (i) => (parent[i] === i ? i : (parent[i] = root(parent[i])));
  const join = (a, b) => { parent[root(a)] = root(b); };
  const index = new Map(methods.map((m, i) => [m.name, i]));
  const firstUser = new Map();
  methods.forEach((m, i) => {
    for (const name of membersUsed(m)) {
      if (index.has(name)) join(i, index.get(name));
      else if (firstUser.has(name)) join(i, firstUser.get(name));
      else firstUser.set(name, i);
    }
  });
  return new Set(methods.map((_, i) => root(i))).size;
}

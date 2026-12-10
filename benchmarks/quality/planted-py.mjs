// The planted cases for Python, built as planted-kit.mjs says.
import { add, coChange, fresh, hotspot, notEntry, times, twoStep, uncovered } from './planted-kit.mjs';

const PY_IO = /^\s*(import|from)\s+(socket|subprocess|shutil|sqlite3|ftplib|smtplib|http\.client|urllib\.request|requests|httpx|aiohttp)\b/m;
const PY_NESTED = (k) => `def somi_injected_hot${k}(a, b, c, d):\n    if a:\n        if b:\n            if c:\n                if d:\n                    return 1\n    return 0\n\n`;
const pyApi = (names) => names.map((n) => `def ${n}(key):\n    return key\n`).join('\n\n');
const pyStore = (member, method) => `from abc import ABC, abstractmethod\n\n\nclass SomiInjectedStore(ABC):\n    @abstractmethod\n    def get(self, key):\n        ...\n${member}\n\nclass SomiInjectedMem(SomiInjectedStore):\n    def get(self, key):\n        return key\n${method}`;
const pyChain = (name) => `def ${name}(s):\n    if isinstance(s, SomiInjectedCircle):\n        return 1\n    elif isinstance(s, SomiInjectedSquare):\n        return 2\n    return 0\n`;

export const PY_PLANTED = {
  degenerate_override: { rule: 'degenerate-override', apply: add("class SomiInjectedBase:\n    def save(self, x):\n        return x + 1\n\n\nclass SomiInjectedChild(SomiInjectedBase):\n    def save(self, x):\n        raise NotImplementedError('read only')\n") },
  interface_widened: twoStep('interface-widened', {
    before: () => ({ 'somi_injected_store.py': pyStore('', '') }),
    after: () => ({ 'somi_injected_store.py': pyStore('\n    @abstractmethod\n    def put(self, key):\n        ...\n', '\n    def put(self, key):\n        raise NotImplementedError\n') }),
  }),
  speculative_interface: { rule: 'speculative-interface', apply: add('from abc import ABC, abstractmethod\n\n\nclass SomiInjectedShape(ABC):\n    @abstractmethod\n    def area(self):\n        ...\n\n\nclass SomiInjectedSquare(SomiInjectedShape):\n    def area(self):\n        return 1\n') },
  contract_changed: twoStep('contract-changed', {
    root: true,
    before: () => ({ 'somi_injected_api.py': pyApi(['somi_injected_load', 'somi_injected_save']), 'somi_injected_use.py': 'from somi_injected_api import somi_injected_load\n\n\ndef somi_injected_first():\n    return somi_injected_load(1)\n' }),
    after: () => ({ 'somi_injected_api.py': pyApi(['somi_injected_save']) }),
  }),
  override_arity: { rule: 'override-arity', apply: add('class SomiInjectedRunner:\n    def run(self, a, b):\n        return a + b\n\n\nclass SomiInjectedFast(SomiInjectedRunner):\n    def run(self, a):\n        return a\n') },
  concrete_override: { rule: 'concrete-override', apply: add('class SomiInjectedPlain:\n    def run(self):\n        return 1\n\n\nclass SomiInjectedOther(SomiInjectedPlain):\n    def run(self):\n        return 2\n') },
  repeated_type_switch: { rule: 'repeated-type-switch', apply: add(`${pyChain('somi_injected_area')}\n\n${pyChain('somi_injected_label')}`) },
  module_state: { rule: 'module-state', apply: add('somi_injected_count = 0\n\n\ndef somi_injected_bump():\n    global somi_injected_count\n    somi_injected_count += 1\n    return somi_injected_count\n') },
  forbidden_import: twoStep('forbidden-import', {
    root: true,
    forbid: [{ from: 'somi_injected_ui/', to: 'somi_injected_db/' }],
    before: () => ({ 'somi_injected_db/store.py': pyApi(['somi_injected_load']) }),
    after: () => ({ 'somi_injected_ui/view.py': 'from somi_injected_db.store import somi_injected_load\n\n\ndef somi_injected_show():\n    return somi_injected_load(1)\n' }),
  }),
  io_import_added: { rule: 'io-import-added', apply: add('import socket as somi_injected_socket\n\n\ndef somi_injected_host():\n    return somi_injected_socket.gethostname()\n', (t) => !PY_IO.test(t.read(t.file))) },
  class_cohesion: { rule: 'class-cohesion', apply: add("class SomiInjectedReport:\n    rows: list = []\n    title: str = ''\n\n    def add_row(self, r):\n        self.rows.append(r)\n\n    def count(self):\n        return len(self.rows)\n\n    def set_title(self, t):\n        self.title = t\n\n    def heading(self):\n        return self.title.upper()\n") },
  flag_argument: { rule: 'flag-argument', apply: add("def somi_injected_render(items, compact: bool = False):\n    if compact:\n        return ','.join(items)\n    else:\n        return ';'.join(items)\n") },
  base_names_derived: { rule: 'base-names-derived', apply: add('class SomiInjectedShape:\n    def is_round(self):\n        return isinstance(self, SomiInjectedCircle)\n\n\nclass SomiInjectedCircle(SomiInjectedShape):\n    def area(self):\n        return 1\n') },
  // A module with __all__ offers only the names it lists, so functions added outside it are not exports.
  export_growth: { rule: 'export-growth', apply: add(times(6, (i) => `def somi_injected_part${i}(x):\n    return x + ${i}\n`).join('\n\n'), (t) => !/^__all__\b/m.test(t.read(t.file))) },
  double_negative: { rule: 'double-negative', apply: add('def somi_injected_pick(ready, a, b):\n    if not ready:\n        return a\n    else:\n        return b\n') },
  env_read: { rule: 'env-read', apply: add("import os\n\n\ndef somi_injected_url():\n    return os.environ['SOMI_INJECTED_URL']\n", notEntry) },
  scoped_short_name: { rule: 'scoped-short-name', apply: add(`def somi_injected_total():\n    rs = 0\n${times(30, (i) => `    rs += ${i + 1}`).join('\n')}\n    return rs\n`) },
  query_name_writes: { rule: 'query-name-writes', apply: add('class SomiInjectedUsers:\n    def get_user(self, key):\n        self.last = key\n        return key\n') },
  sleep_in_test: fresh('sleep-in-test', () => ({ 'test_somi_injected.py': 'import time\n\n\ndef test_somi_injected_waits():\n    time.sleep(1)\n' })),
  numbered_sibling_name: { rule: 'numbered-sibling-name', apply: add('def somi_injected_pair(items):\n    user = items[0]\n    user2 = items[1]\n    return [user, user2]\n') },
  bare_error: { rule: 'bare-error', apply: add('def somi_injected_fail():\n    raise Exception\n') },
  null_collection: { rule: 'null-collection', apply: add('def somi_injected_wrap(x):\n    if x == 0:\n        return None\n    return [x]\n') },
  dependency_spread: fresh('dependency-spread', () => Object.fromEntries(times(4, (i) => [`somi_injected_use${i}.py`, `import somi_injected_dep\n\nSOMI_INJECTED_V${i} = somi_injected_dep.make(${i})\n`]))),
  single_use_indirection: { rule: 'single-use-indirection', apply: add('def _somi_injected_double(x):\n    return x * 2\n\n\ndef somi_injected_run(x):\n    return _somi_injected_double(x)\n') },
  co_change: coChange('.py', (round) => `SOMI_INJECTED_ROUND = ${round}\n`),
  hotspot: hotspot('.py', PY_NESTED),
  uncovered: uncovered('def somi_injected_never_run(x):\n    y = x * 2\n    return y + 1\n'),
};

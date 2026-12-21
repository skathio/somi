// The planted cases for Python, built as planted-kit.mjs says.
import { add, fresh, times, twoStep, uncovered } from './planted-kit.mjs';

const pyApi = (names) => names.map((n) => `def ${n}(key):\n    return key\n`).join('\n\n');

export const PY_PLANTED = {
  degenerate_override: { rule: 'degenerate-override', apply: add("class SomiInjectedBase:\n    def save(self, x):\n        return x + 1\n\n\nclass SomiInjectedChild(SomiInjectedBase):\n    def save(self, x):\n        raise NotImplementedError('read only')\n") },
  contract_changed: twoStep('contract-changed', {
    root: true,
    before: () => ({ 'somi_injected_api.py': pyApi(['somi_injected_load', 'somi_injected_save']), 'somi_injected_use.py': 'from somi_injected_api import somi_injected_load\n\n\ndef somi_injected_first():\n    return somi_injected_load(1)\n' }),
    after: () => ({ 'somi_injected_api.py': pyApi(['somi_injected_save']) }),
  }),
  override_arity: { rule: 'override-arity', apply: add('class SomiInjectedRunner:\n    def run(self, a, b):\n        return a + b\n\n\nclass SomiInjectedFast(SomiInjectedRunner):\n    def run(self, a):\n        return a\n') },
  module_state: { rule: 'module-state', apply: add('somi_injected_count = 0\n\n\ndef somi_injected_bump():\n    global somi_injected_count\n    somi_injected_count += 1\n    return somi_injected_count\n') },
  forbidden_import: twoStep('forbidden-import', {
    root: true,
    forbid: [{ from: 'somi_injected_ui/', to: 'somi_injected_db/' }],
    before: () => ({ 'somi_injected_db/store.py': pyApi(['somi_injected_load']) }),
    after: () => ({ 'somi_injected_ui/view.py': 'from somi_injected_db.store import somi_injected_load\n\n\ndef somi_injected_show():\n    return somi_injected_load(1)\n' }),
  }),
  base_names_derived: { rule: 'base-names-derived', apply: add('class SomiInjectedShape:\n    def is_round(self):\n        return isinstance(self, SomiInjectedCircle)\n\n\nclass SomiInjectedCircle(SomiInjectedShape):\n    def area(self):\n        return 1\n') },
  // A module with __all__ offers only the names it lists, so functions added outside it are not exports.
  export_growth: { rule: 'export-growth', apply: add(times(6, (i) => `def somi_injected_part${i}(x):\n    return x + ${i}\n`).join('\n\n'), (t) => !/^__all__\b/m.test(t.read(t.file))) },
  query_name_writes: { rule: 'query-name-writes', apply: add('class SomiInjectedUsers:\n    def get_user(self, key):\n        self.last = key\n        return key\n') },
  sleep_in_test: fresh('sleep-in-test', () => ({ 'test_somi_injected.py': 'import time\n\n\ndef test_somi_injected_waits():\n    time.sleep(1)\n' })),
  numbered_sibling_name: { rule: 'numbered-sibling-name', apply: add('def somi_injected_pair(items):\n    user = items[0]\n    user2 = items[1]\n    return [user, user2]\n') },
  bare_error: { rule: 'bare-error', apply: add('def somi_injected_fail():\n    raise Exception\n') },
  uncovered: uncovered('def somi_injected_never_run(x):\n    y = x * 2\n    return y + 1\n'),
};

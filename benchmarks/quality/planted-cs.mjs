// The planted cases for C#, built as planted-kit.mjs says.
import { add, fresh, times, twoStep, uncovered } from './planted-kit.mjs';

const csNamespace = (body) => `namespace SomiInjected {\n${body}\n}\n`;

export const CS_PLANTED = {
  degenerate_override: { rule: 'degenerate-override', apply: add('public class SomiInjectedStoreBase {\n  public virtual int Save(int x) {\n    return x + 1;\n  }\n}\npublic class SomiInjectedChild : SomiInjectedStoreBase {\n  public override int Save(int x) {\n    throw new System.NotSupportedException();\n  }\n}\n') },
  module_state: { rule: 'module-state', apply: add('public class SomiInjectedCounter {\n  private static int count;\n  public static int Bump() {\n    count += 1;\n    return count;\n  }\n}\n') },
  forbidden_import: twoStep('forbidden-import', {
    root: true,
    forbid: [{ from: 'SomiInjectedUi/', to: 'SomiInjectedDb/' }],
    before: () => ({ 'SomiInjectedDb/Store.cs': 'namespace SomiInjected.Db {\n  public static class Store {\n    public static int Load() {\n      return 1;\n    }\n  }\n}\n' }),
    after: () => ({ 'SomiInjectedUi/View.cs': 'using SomiInjected.Db;\n\nnamespace SomiInjected.Ui {\n  public static class View {\n    public static int Show() {\n      return Store.Load();\n    }\n  }\n}\n' }),
  }),
  base_names_derived: { rule: 'base-names-derived', apply: add('public class SomiInjectedShape {\n  public static object Make() {\n    return new SomiInjectedCircle();\n  }\n}\npublic class SomiInjectedCircle : SomiInjectedShape {\n}\n') },
  export_growth: { rule: 'export-growth', apply: add(`public class SomiInjectedSix {\n${times(6, (i) => `  public int Part${i}(int x) {\n    return x + ${i};\n  }\n`).join('')}}\n`) },
  query_name_writes: { rule: 'query-name-writes', apply: add('public class SomiInjectedUsers {\n  private int seen;\n  public int GetUser(int id) {\n    this.seen = id;\n    return id;\n  }\n}\n') },
  sleep_in_test: fresh('sleep-in-test', () => ({ 'SomiInjectedWaitTests.cs': csNamespace('  public class SomiInjectedWaitTests {\n    public void Waits() {\n      System.Threading.Thread.Sleep(100);\n    }\n  }') })),
  numbered_sibling_name: { rule: 'numbered-sibling-name', apply: add('public static class SomiInjectedPair {\n  public static int[] Of(int[] xs) {\n    var user = xs[0];\n    var user2 = xs[1];\n    return new[] { user, user2 };\n  }\n}\n') },
  uncovered: uncovered('public static class SomiInjectedNeverRun {\n  public static int Of(int x) {\n    var y = x * 2;\n    return y + 1;\n  }\n}\n'),
};

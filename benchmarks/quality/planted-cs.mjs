// The planted cases for C#, built as planted-kit.mjs says.
import { FIELDS, add, coChange, fresh, hotspot, times, twoStep, uncovered } from './planted-kit.mjs';

const CS_IO = /^\s*using\s+(System\.(IO|Net)|(System|Microsoft)\.Data\.SqlClient)\b/m;
const CS_NESTED = (k) => `    public static int Hot${k}(bool a, bool b, bool c, bool d) {\n      if (a) {\n        if (b) {\n          if (c) {\n            if (d) {\n              return 1;\n            }\n          }\n        }\n      }\n      return 0;\n    }\n`;
const csNamespace = (body) => `namespace SomiInjected {\n${body}\n}\n`;
const csStore = (member, method) => csNamespace(`  public interface ISomiInjectedStore {\n    string Get(string id);\n${member}  }\n  public class SomiInjectedMem : ISomiInjectedStore {\n    public string Get(string id) {\n      return id;\n    }\n${method}  }`);
const csSwitch = (name) => `  public static int ${name}(object s) {\n    switch (s) {\n      case SomiInjectedCircle c:\n        return 1;\n      case SomiInjectedSquare q:\n        return 2;\n      default:\n        return 0;\n    }\n  }\n`;
const cap = (s) => s[0].toUpperCase() + s.slice(1);

export const CS_PLANTED = {
  degenerate_override: { rule: 'degenerate-override', apply: add('public class SomiInjectedStoreBase {\n  public virtual int Save(int x) {\n    return x + 1;\n  }\n}\npublic class SomiInjectedChild : SomiInjectedStoreBase {\n  public override int Save(int x) {\n    throw new System.NotSupportedException();\n  }\n}\n') },
  interface_widened: twoStep('interface-widened', {
    before: () => ({ 'SomiInjectedStore.cs': csStore('', '') }),
    after: () => ({ 'SomiInjectedStore.cs': csStore('    void Put(string id);\n', '    public void Put(string id) {\n      throw new System.NotImplementedException();\n    }\n') }),
  }),
  concrete_override: { rule: 'concrete-override', apply: add('public class SomiInjectedPlain {\n  public virtual int Run() {\n    return 1;\n  }\n}\npublic class SomiInjectedOther : SomiInjectedPlain {\n  public override int Run() {\n    return 2;\n  }\n}\n') },
  repeated_type_switch: { rule: 'repeated-type-switch', apply: add(`public static class SomiInjectedShapes {\n${csSwitch('Area')}${csSwitch('Label')}}\n`) },
  module_state: { rule: 'module-state', apply: add('public class SomiInjectedCounter {\n  private static int count;\n  public static int Bump() {\n    count += 1;\n    return count;\n  }\n}\n') },
  forbidden_import: twoStep('forbidden-import', {
    root: true,
    forbid: [{ from: 'SomiInjectedUi/', to: 'SomiInjectedDb/' }],
    before: () => ({ 'SomiInjectedDb/Store.cs': 'namespace SomiInjected.Db {\n  public static class Store {\n    public static int Load() {\n      return 1;\n    }\n  }\n}\n' }),
    after: () => ({ 'SomiInjectedUi/View.cs': 'using SomiInjected.Db;\n\nnamespace SomiInjected.Ui {\n  public static class View {\n    public static int Show() {\n      return Store.Load();\n    }\n  }\n}\n' }),
  }),
  unused_interface_surface: { rule: 'unused-interface-surface', apply: add(`public interface ISomiInjectedConfig {\n${FIELDS.map((f) => `  string ${cap(f)} { get; }\n`).join('')}}\npublic static class SomiInjectedDescribe {\n  public static string Of(ISomiInjectedConfig config) {\n    return config.Host;\n  }\n}\n`) },
  io_import_added: {
    rule: 'io-import-added',
    apply: (t) => {
      const text = t.read(t.file);
      if (CS_IO.test(text) || /^\s*(#!|extern alias)/m.test(text)) return false;
      t.write(t.file, `using System.IO;\n${text}\npublic static class SomiInjectedIo {\n  public static string Read(string f) {\n    return File.ReadAllText(f);\n  }\n}\n`);
      return true;
    },
  },
  base_names_derived: { rule: 'base-names-derived', apply: add('public class SomiInjectedShape {\n  public static object Make() {\n    return new SomiInjectedCircle();\n  }\n}\npublic class SomiInjectedCircle : SomiInjectedShape {\n}\n') },
  export_growth: { rule: 'export-growth', apply: add(`public class SomiInjectedSix {\n${times(6, (i) => `  public int Part${i}(int x) {\n    return x + ${i};\n  }\n`).join('')}}\n`) },
  double_negative: { rule: 'double-negative', apply: add('public static class SomiInjectedPick {\n  public static int Of(bool ready, int a, int b) {\n    if (!ready) {\n      return a;\n    } else {\n      return b;\n    }\n  }\n}\n') },
  scoped_short_name: { rule: 'scoped-short-name', apply: add(`public static class SomiInjectedCalc {\n  public static int Total() {\n    int rs = 0;\n${times(30, (i) => `    rs += ${i + 1};`).join('\n')}\n    return rs;\n  }\n}\n`) },
  query_name_writes: { rule: 'query-name-writes', apply: add('public class SomiInjectedUsers {\n  private int seen;\n  public int GetUser(int id) {\n    this.seen = id;\n    return id;\n  }\n}\n') },
  sleep_in_test: fresh('sleep-in-test', () => ({ 'SomiInjectedWaitTests.cs': csNamespace('  public class SomiInjectedWaitTests {\n    public void Waits() {\n      System.Threading.Thread.Sleep(100);\n    }\n  }') })),
  numbered_sibling_name: { rule: 'numbered-sibling-name', apply: add('public static class SomiInjectedPair {\n  public static int[] Of(int[] xs) {\n    var user = xs[0];\n    var user2 = xs[1];\n    return new[] { user, user2 };\n  }\n}\n') },
  null_collection: fresh('null-collection', () => ({ 'SomiInjectedWrap.cs': `using System.Collections.Generic;\n\n${csNamespace('  public static class SomiInjectedWrap {\n    public static List<int> Of(int x) {\n      if (x == 0) {\n        return null;\n      }\n      return new List<int> { x };\n    }\n  }')}` })),
  single_use_indirection: { rule: 'single-use-indirection', apply: add('public static class SomiInjectedCalcOnce {\n  private static int Double(int x) {\n    return x * 2;\n  }\n  public static int Run(int x) {\n    return Double(x) + 1;\n  }\n}\n') },
  co_change: coChange('.cs', (round) => csNamespace(`  public static class SomiInjectedRound${round} {\n  }`)),
  hotspot: hotspot('.cs', CS_NESTED, (body) => csNamespace(`  public static class SomiInjectedHot {\n${body}  }`)),
  uncovered: uncovered('public static class SomiInjectedNeverRun {\n  public static int Of(int x) {\n    var y = x * 2;\n    return y + 1;\n  }\n}\n'),
};

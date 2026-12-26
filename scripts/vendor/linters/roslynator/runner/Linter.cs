// The analyzers over each text. Every file is a compilation of its own, so what is found in one never depends on which others changed
// with it, and types the runtime does not have stay unresolved, as those of a package or of another file do.

using System.Collections.Concurrent;
using System.Collections.Immutable;
using System.Globalization;
using System.Reflection;
using System.Runtime.Loader;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.Diagnostics;

namespace Somi.Roslynator;

internal static class Linter
{
    private const string Analyzers = "Roslynator.CSharp.Analyzers.dll";
    // #error is a message to whoever builds the file, not code the compiler could not read.
    private const string ErrorDirective = "CS1029";
    // What the SDK adds to every file of a new project, so its files name these types without a using of their own.
    private const string ImplicitUsings = "global using System; global using System.Collections.Generic; global using System.IO; global using System.Linq; global using System.Net.Http; global using System.Threading; global using System.Threading.Tasks;";

    // The feature is the #: lines of a program that is one file, which the compiler reads only when asked to.
    private static readonly CSharpParseOptions Parsing = new CSharpParseOptions(LanguageVersion.Preview).WithFeatures([new("FileBasedProgram", "true")]);

    public static IReadOnlyList<FileReport> Lint(Request request)
    {
        var rules = request.Error.ToDictionary(id => id, _ => ReportDiagnostic.Error);
        foreach (var id in request.Warning) rules[id] = ReportDiagnostic.Warn;
        var all = LoadAll();
        var known = all.SelectMany(analyzer => analyzer.SupportedDiagnostics).Select(rule => rule.Id).ToHashSet(StringComparer.OrdinalIgnoreCase);
        // Every rule named must exist: one that does not would be silently never checked.
        var missing = rules.Keys.FirstOrDefault(id => !known.Contains(id));
        if (missing is not null) throw new InvalidDataException($"there is no rule {missing}");

        var configs = request.Configs.ToDictionary(config => config.Key, config => AnalyzerConfig.Parse(config.Value, config.Key));
        var rulesOf = request.Files.Select(source => Merged(rules, source, configs, known)).ToArray();
        var named = rulesOf.SelectMany(each => each.Keys).ToHashSet();
        var analyzers = all
            .Where(analyzer => analyzer.SupportedDiagnostics.Any(rule => named.Contains(rule.Id)))
            .Select(analyzer => (DiagnosticAnalyzer)new EveryLine(analyzer))
            .ToImmutableArray();
        var shared = Shared(rules);
        var reports = new FileReport[request.Files.Length];
        Parallel.For(0, reports.Length, i => reports[i] = LintOne(request.Files[i], shared.WithOptions(shared.Options.WithSpecificDiagnosticOptions(rulesOf[i])), analyzers));
        return reports;
    }

    private static List<DiagnosticAnalyzer> LoadAll() =>
        AssemblyLoadContext.Default.LoadFromAssemblyPath(Path.Combine(AppContext.BaseDirectory, Analyzers)).GetTypes()
            .Where(type => !type.IsAbstract && type.GetCustomAttribute<DiagnosticAnalyzerAttribute>() is not null)
            .Select(type => (DiagnosticAnalyzer)Activator.CreateInstance(type)!)
            .ToList();

    // The rules for one file: SoMi's, and over them the severities the project's configs set for it, an .editorconfig's over a
    // .globalconfig's as the compiler has it. What they set for another analyzer's rules is passed over, and "default" is SoMi's own.
    private static Dictionary<string, ReportDiagnostic> Merged(Dictionary<string, ReportDiagnostic> rules, SourceText source, Dictionary<string, AnalyzerConfig> configs, HashSet<string> known)
    {
        if (source.Configs.Length == 0) return rules;
        var set = AnalyzerConfigSet.Create(source.Configs.Select(path => configs[path]).ToList());
        var merged = new Dictionary<string, ReportDiagnostic>(rules);
        foreach (var (id, severity) in set.GlobalConfigOptions.TreeOptions.Concat(set.GetOptionsForSourcePath(source.Path).TreeOptions))
        {
            if (known.TryGetValue(id, out var rule)) merged[rule] = severity != ReportDiagnostic.Default ? severity : rules.GetValueOrDefault(rule, ReportDiagnostic.Suppress);
        }
        return merged;
    }

    // What every file's compilation starts from. Its references are read here once, and each file's compilation shares them.
    private static CSharpCompilation Shared(Dictionary<string, ReportDiagnostic> rules)
    {
        var runtime = Path.GetDirectoryName(typeof(object).Assembly.Location)!;
        var trusted = (string)AppContext.GetData("TRUSTED_PLATFORM_ASSEMBLIES")!;
        var references = trusted.Split(Path.PathSeparator).Where(file => Path.GetDirectoryName(file) == runtime).Select(file => MetadataReference.CreateFromFile(file));
        var options = new CSharpCompilationOptions(OutputKind.DynamicallyLinkedLibrary, allowUnsafe: true, generalDiagnosticOption: ReportDiagnostic.Suppress)
            .WithSpecificDiagnosticOptions(rules);
        var compilation = CSharpCompilation.Create("lint", [CSharpSyntaxTree.ParseText(ImplicitUsings, Parsing)], references, options);
        compilation.GetSpecialType(SpecialType.System_Object);
        return compilation;
    }

    private static FileReport LintOne(SourceText source, CSharpCompilation shared, ImmutableArray<DiagnosticAnalyzer> analyzers)
    {
        var tree = CSharpSyntaxTree.ParseText(source.Text, Parsing);
        int LineOf(Diagnostic found) => 1 + source.Text.AsSpan(0, found.Location.SourceSpan.Start).Count('\n');
        var unread = tree.GetDiagnostics().FirstOrDefault(found => found.Severity == DiagnosticSeverity.Error && found.Id != ErrorDirective);
        if (unread is not null) return new(source.File, [], new(LineOf(unread), Message(unread)));

        var crashes = new ConcurrentQueue<string>();
        var options = new CompilationWithAnalyzersOptions(new([]), (e, _, rule) => crashes.Enqueue($"{rule.Id}: {e.Message}, in {source.File}"), concurrentAnalysis: false, logAnalyzerExecutionTime: false);
        var found = shared.AddSyntaxTrees(tree).WithAnalyzers(analyzers, options).GetAnalyzerDiagnosticsAsync().GetAwaiter().GetResult();
        if (crashes.TryDequeue(out var crash)) throw new InvalidOperationException(crash);
        var findings = found
            .Where(one => one.Location.SourceTree == tree && one.Severity >= DiagnosticSeverity.Warning)
            .OrderBy(one => one.Location.SourceSpan.Start).ThenBy(one => one.Id, StringComparer.Ordinal)
            .Select(one => new Finding(LineOf(one), one.Id, one.Severity == DiagnosticSeverity.Error ? "error" : "warning", Message(one)));
        return new(source.File, findings.ToList(), null);
    }

    private static string Message(Diagnostic found) => found.GetMessage(CultureInfo.InvariantCulture);
}

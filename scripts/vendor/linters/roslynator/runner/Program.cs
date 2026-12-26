// SoMi's C# runner: lints texts with the Roslynator analyzers beside it, calling them directly. No project is built or opened, and the
// only files read are the runner's own, the SDK's compiler and the .NET runtime, so nothing in a repository is run, and
// only the configs the gate hands it set a severity.
//
// It takes one line of JSON on its input, { sdk, folder, error, warning, configs, files: [{ file, text, path, configs }] }: the SDK's folder,
// the temporary folder the gate copied the runner to, the ids of the rules of each severity, and the texts. The first configs is the text
// of each .editorconfig and .globalconfig by its full path, and a file's own names those that hold for it. It prints { files: [{ file, findings, fatal }] }, or writes one line to its error output and exits 1.

using System.Reflection;
using System.Runtime.Loader;
using System.Text.Json;

namespace Somi.Roslynator;

internal sealed record SourceText(string File, string Text, string Path, string[] Configs);
internal sealed record Request(string Sdk, string Folder, string[] Error, string[] Warning, Dictionary<string, string> Configs, SourceText[] Files);
internal sealed record Fatal(int Line, string Message);
internal sealed record Finding(int Line, string Rule, string Severity, string Message);
internal sealed record FileReport(string File, IReadOnlyList<Finding> Findings, Fatal? Fatal);
internal sealed record Report(IReadOnlyList<FileReport> Files);

internal static class Program
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public static int Main()
    {
        try
        {
            using var input = new StreamReader(Console.OpenStandardInput());
            var request = JsonSerializer.Deserialize<Request>(input.ReadLine() ?? "", Json) ?? throw new InvalidDataException("no request was given");
            EndWithTheGate(input, request.Folder);
            UseCompilerOf(request.Sdk);
            var report = new Report(Linter.Lint(request));
            using var output = Console.OpenStandardOutput();
            JsonSerializer.Serialize(output, report, Json);
            return 0;
        }
        catch (Exception e)
        {
            Console.Error.WriteLine(FirstLine(e is AggregateException all ? all.Flatten().InnerExceptions[0] : e));
            return 1;
        }
    }

    // The gate keeps this process's input open for as long as it waits, so the end of the input means the gate was stopped,
    // and can no longer remove the folder itself.
    private static void EndWithTheGate(StreamReader input, string folder)
    {
        var watch = new Thread(() =>
        {
            input.Read();
            try { Directory.Delete(folder, recursive: true); }
            finally { Environment.Exit(1); }
        })
        { IsBackground = true };
        watch.Start();
    }

    // The compiler is not shipped. The SDK's own reads the C# its user writes, and is found when a type of it is first used.
    private static void UseCompilerOf(string sdk)
    {
        var compiler = Path.Combine(sdk, "Roslyn", "bincore");
        AssemblyLoadContext.Default.Resolving += (context, name) =>
        {
            var file = Path.Combine(compiler, $"{name.Name}.dll");
            return File.Exists(file) ? context.LoadFromAssemblyPath(file) : null;
        };
    }

    private static string FirstLine(Exception e) => $"{e.GetType().Name}: {e.Message}".Split('\n')[0].Trim();
}

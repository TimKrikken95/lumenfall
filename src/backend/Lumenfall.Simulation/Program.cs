using System.Diagnostics;
using System.Globalization;
using System.Text.Json;
using Lumenfall.Engine;
using Lumenfall.Simulation;

CultureInfo.DefaultThreadCurrentCulture = CultureInfo.InvariantCulture;
CultureInfo.CurrentCulture = CultureInfo.InvariantCulture;

var rounds = 1_000_000L;
var seed = 20261219;
var mode = OutcomeMode.Seeded;
string? jsonPath = null;

for (var i = 0; i < args.Length; i++)
{
    switch (args[i])
    {
        case "--rounds":
            rounds = long.Parse(args[++i], CultureInfo.InvariantCulture);
            break;
        case "--seed":
            seed = int.Parse(args[++i], CultureInfo.InvariantCulture);
            break;
        case "--crypto":
            mode = OutcomeMode.Crypto;
            break;
        case "--fair":
            mode = OutcomeMode.ProvablyFair;
            break;
        case "--json":
            jsonPath = args[++i];
            break;
        default:
            Console.Error.WriteLine($"Unknown argument '{args[i]}'. Usage: [--rounds N] [--seed N] [--crypto | --fair] [--json path]");
            return 1;
    }
}

var rules = GameRules.Default;

Console.WriteLine("Lumenfall RTP report");
Console.WriteLine($"Target RTP: {rules.TargetRtpBps / 100m:0.00}%  |  Checkpoints: {rules.MaxCheckpoints}  |  Win cap: {rules.MaxMultiplierHundredths / 100m:0.00}x");
Console.WriteLine();

var space = RtpAnalyzer.AnalyzeAllDeterministicStrategies(rules);
Console.WriteLine("Exact analysis of every permitted deterministic strategy");
Console.WriteLine($"  Strategies evaluated : {space.StrategiesEvaluated:N0}");
Console.WriteLine($"  Minimum RTP          : {space.MinimumRtp.ToDecimal():P6}");
Console.WriteLine($"  Maximum RTP          : {space.MaximumRtp.ToDecimal():P6}");
Console.WriteLine($"  Highest multiplier   : {space.MaximumMultiplierHundredths / 100m:0.00}x");
Console.WriteLine();

Console.WriteLine($"Monte Carlo: {rounds:N0} rounds per strategy, {mode switch { OutcomeMode.Crypto => "crypto RNG", OutcomeMode.ProvablyFair => $"provably fair (HMAC-SHA256), seed {seed}", _ => $"seed {seed}" }}");
var reports = new List<SimulationReport>();
var stopwatch = Stopwatch.StartNew();

foreach (var strategy in StandardStrategies.All)
{
    var report = SimulationRunner.Run(rules, strategy, new SimulationOptions(rounds, seed, mode));
    reports.Add(report);

    Console.WriteLine();
    Console.WriteLine($"## {report.Strategy}");
    Console.WriteLine($"  Bets / payouts : {report.TotalBetCents / 100m:N2} / {report.TotalPayoutCents / 100m:N2}");
    Console.WriteLine($"  Observed RTP   : {report.ObservedRtp:P4}  (house edge {report.HouseEdge:P4})");
    Console.WriteLine($"  95% CI         : [{report.ConfidenceLow95:P4}, {report.ConfidenceHigh95:P4}]  SE {report.StandardError:P4}  z {report.ZScore:+0.00;-0.00}");
    Console.WriteLine($"  Win rate       : {report.WinRate:P2}  |  max multiplier {report.MaxMultiplierHundredths / 100m:0.00}x");
    Console.WriteLine($"  Convergence    : {string.Join("  ", report.Convergence.Select(point => $"{point.ObservedRtp:P2}"))}");
    foreach (var (outcome, count) in report.OutcomeDistribution)
    {
        Console.WriteLine($"    {outcome,-48} {count,12:N0}  {(double)count / report.Rounds,8:P3}");
    }
}

Console.WriteLine();
Console.WriteLine($"Completed in {stopwatch.Elapsed.TotalSeconds:0.0}s");

if (jsonPath is not null)
{
    var payload = new
    {
        rules.TargetRtpBps,
        StrategySpace = new
        {
            space.StrategiesEvaluated,
            MinimumRtp = space.MinimumRtp.ToDecimal(),
            MaximumRtp = space.MaximumRtp.ToDecimal(),
        },
        Reports = reports,
    };
    await File.WriteAllTextAsync(jsonPath, JsonSerializer.Serialize(payload, new JsonSerializerOptions { WriteIndented = true }));
    Console.WriteLine($"JSON report written to {jsonPath}");
}

return 0;

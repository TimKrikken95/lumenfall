using Lumenfall.Engine;

namespace Lumenfall.Simulation;

public sealed record ConvergencePoint(long Rounds, double ObservedRtp);

public sealed record SimulationReport(
    string Strategy,
    long Rounds,
    long TotalBetCents,
    long TotalPayoutCents,
    double TheoreticalRtp,
    double ObservedRtp,
    double HouseEdge,
    double StandardError,
    double ConfidenceLow95,
    double ConfidenceHigh95,
    double ZScore,
    double WinRate,
    int MaxMultiplierHundredths,
    IReadOnlyDictionary<string, long> OutcomeDistribution,
    IReadOnlyList<ConvergencePoint> Convergence);

public sealed record SimulationOptions(long Rounds, int Seed, bool UseCryptoRng = false, int Workers = 0);

public static class SimulationRunner
{
    private const long BetCents = 100;
    private const int ConvergenceSamples = 10;

    public static SimulationReport Run(GameRules rules, IPlayerStrategy strategy, SimulationOptions options)
    {
        rules.Validate();
        if (options.Rounds <= 0)
        {
            throw new ArgumentOutOfRangeException(nameof(options), "Rounds must be positive.");
        }

        var workers = options.Workers > 0 ? options.Workers : Environment.ProcessorCount;
        workers = (int)Math.Min(workers, options.Rounds);
        var batchSize = Math.Max(1, options.Rounds / ConvergenceSamples);
        var batches = (int)((options.Rounds + batchSize - 1) / batchSize);
        var results = new Accumulator[batches];

        Parallel.For(0, batches, new ParallelOptions { MaxDegreeOfParallelism = workers }, batch =>
        {
            var rounds = Math.Min(batchSize, options.Rounds - (batch * batchSize));
            // Deterministic derivation (HashCode.Combine is randomised per process).
            var seed = unchecked((options.Seed * 1_000_003) + batch);
            IOutcomeSource outcomes = options.UseCryptoRng ? new CryptoOutcomeSource() : new SeededOutcomeSource(seed);
            var decisions = new Random(unchecked((seed * 31) + 0x5EED));
            results[batch] = RunBatch(rules, strategy, outcomes, decisions, rounds);
        });

        var total = new Accumulator();
        var convergence = new List<ConvergencePoint>(batches);
        foreach (var batch in results)
        {
            total.Merge(batch);
            convergence.Add(new ConvergencePoint(total.Rounds, total.Rtp));
        }

        return total.ToReport(strategy.Name, rules.TargetRtpBps / (double)GameRules.BasisPoints, convergence);
    }

    private static Accumulator RunBatch(GameRules rules, IPlayerStrategy strategy, IOutcomeSource outcomes, Random decisions, long rounds)
    {
        var accumulator = new Accumulator();
        for (long i = 0; i < rounds; i++)
        {
            var round = Round.Start(Guid.Empty, BetCents, rules);
            while (round.Status == RoundStatus.Active)
            {
                switch (strategy.Decide(round, decisions))
                {
                    case StrategyDecision.CashOut:
                        round.CashOut(round.Checkpoint);
                        break;
                    case StrategyDecision.Choose choose:
                        round.ChoosePath(choose.Path, round.Checkpoint, outcomes);
                        break;
                }
            }

            accumulator.Add(round);
        }

        return accumulator;
    }

    private sealed class Accumulator
    {
        private readonly Dictionary<string, long> _outcomes = [];
        private double _sumSquares;

        public long Rounds { get; private set; }

        public long BetCents { get; private set; }

        public long PayoutCents { get; private set; }

        public long Wins { get; private set; }

        public int MaxMultiplier { get; private set; }

        public double Rtp => BetCents == 0 ? 0 : (double)PayoutCents / BetCents;

        public void Add(Round round)
        {
            Rounds++;
            BetCents += round.BetCents;
            PayoutCents += round.PayoutCents;
            var ratio = (double)round.PayoutCents / round.BetCents;
            _sumSquares += ratio * ratio;

            string key;
            if (round.Status == RoundStatus.Lost)
            {
                key = $"Lost at checkpoint {round.Checkpoint + 1:00}";
            }
            else
            {
                Wins++;
                MaxMultiplier = Math.Max(MaxMultiplier, round.MultiplierHundredths);
                key = $"Won after checkpoint {round.Checkpoint:00} ({round.EndReason})";
            }

            _outcomes[key] = _outcomes.GetValueOrDefault(key) + 1;
        }

        public void Merge(Accumulator other)
        {
            Rounds += other.Rounds;
            BetCents += other.BetCents;
            PayoutCents += other.PayoutCents;
            Wins += other.Wins;
            MaxMultiplier = Math.Max(MaxMultiplier, other.MaxMultiplier);
            _sumSquares += other._sumSquares;
            foreach (var (key, value) in other._outcomes)
            {
                _outcomes[key] = _outcomes.GetValueOrDefault(key) + value;
            }
        }

        public SimulationReport ToReport(string strategy, double theoreticalRtp, IReadOnlyList<ConvergencePoint> convergence)
        {
            var mean = Rtp;
            var variance = Rounds > 1 ? Math.Max(0, (_sumSquares - (Rounds * mean * mean)) / (Rounds - 1)) : 0;
            var standardError = Math.Sqrt(variance / Rounds);
            var margin = 1.96 * standardError;
            var zScore = standardError == 0 ? 0 : (mean - theoreticalRtp) / standardError;

            return new SimulationReport(
                strategy,
                Rounds,
                BetCents,
                PayoutCents,
                theoreticalRtp,
                mean,
                1 - mean,
                standardError,
                mean - margin,
                mean + margin,
                zScore,
                (double)Wins / Rounds,
                MaxMultiplier,
                _outcomes.OrderBy(pair => pair.Key, StringComparer.Ordinal).ToDictionary(),
                convergence);
        }
    }
}

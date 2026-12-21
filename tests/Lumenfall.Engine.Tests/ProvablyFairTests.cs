namespace Lumenfall.Engine.Tests;

public class ProvablyFairTests
{
    // Reference values computed with an independent Node.js implementation of docs/fairness.md.
    // The frontend verifier pins the same vectors, so all three implementations agree.
    private static readonly RoundSeeds Reference = new("000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f", "player-seed");
    private const long RejectingDenominator = 3L << 61;

    [Fact]
    public void Server_seed_commitment_is_the_sha256_of_the_seed()
    {
        Assert.Equal("6c86c6aac5fb24bcf5d9939cb7d7d5645ce39418f449e03b262dd4fa14b4b92b", Reference.ServerSeedHash);
    }

    [Theory]
    [InlineData(0, 11_000, 2_176)]
    [InlineData(1, 11_000, 6_262)]
    [InlineData(2, 11_000, 8_643)]
    [InlineData(7, 11_000, 5_055)]
    [InlineData(0, RejectingDenominator, 3_692_592_164_345_907_320)]
    [InlineData(3, RejectingDenominator, 3_113_258_013_331_539_851)]
    [InlineData(10, RejectingDenominator, 5_392_604_063_303_618_798)]
    public void Draws_match_the_reference_implementation(int checkpoint, long denominator, long expected)
    {
        Assert.Equal(expected, ProvablyFair.Draw(Reference, checkpoint, denominator));
    }

    [Fact]
    public void Draws_are_uniform()
    {
        const int Denominator = 7;
        const int Samples = 70_000;
        var counts = new int[Denominator];
        var seeds = new RoundSeeds(ProvablyFair.NewServerSeed(), "uniformity");
        for (var checkpoint = 0; checkpoint < Samples; checkpoint++)
        {
            counts[ProvablyFair.Draw(seeds, checkpoint, Denominator)]++;
        }

        const double Expected = (double)Samples / Denominator;
        var chiSquare = counts.Sum(count => (count - Expected) * (count - Expected) / Expected);

        // 6 degrees of freedom: the 99.99th percentile is 27.86.
        Assert.True(chiSquare < 27.86, $"chi-square {chiSquare:0.00} for counts {string.Join(", ", counts)}");
    }

    [Fact]
    public void The_round_draws_once_per_checkpoint_from_its_seeds()
    {
        var round = Round.Start(Guid.NewGuid(), 100, GameRules.Default);
        var source = new ProvablyFairOutcomeSource(Reference);

        while (round.Status == RoundStatus.Active)
        {
            var option = round.GetPathOptions().Single(o => o.Path == PathId.Safe);
            var expected = ProvablyFair.Draw(Reference, round.Checkpoint, option.SuccessProbability.Denominator) < option.SuccessProbability.Numerator;

            var step = round.ChoosePath(PathId.Safe, round.Checkpoint, source);

            Assert.Equal(expected, step.Success);
        }
    }

    [Theory]
    [InlineData("a", true)]
    [InlineData("My_Lucky-Seed42", true)]
    [InlineData("", false)]
    [InlineData(null, false)]
    [InlineData("has space", false)]
    [InlineData("colon:seed", false)]
    [InlineData("ünicode", false)]
    public void Client_seeds_are_validated(string? clientSeed, bool valid)
    {
        Assert.Equal(valid, ProvablyFair.IsValidClientSeed(clientSeed));
    }

    [Fact]
    public void Client_seeds_are_limited_to_64_characters()
    {
        Assert.True(ProvablyFair.IsValidClientSeed(new string('x', 64)));
        Assert.False(ProvablyFair.IsValidClientSeed(new string('x', 65)));
    }

    [Fact]
    public void New_seeds_are_random_and_valid()
    {
        var serverSeed = ProvablyFair.NewServerSeed();

        Assert.Matches("^[0-9a-f]{64}$", serverSeed);
        Assert.NotEqual(serverSeed, ProvablyFair.NewServerSeed());
        Assert.True(ProvablyFair.IsValidClientSeed(ProvablyFair.NewClientSeed()));
    }
}

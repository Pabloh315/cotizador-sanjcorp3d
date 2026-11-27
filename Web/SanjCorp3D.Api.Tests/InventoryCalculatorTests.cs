using SanjCorp3D.Api.Services;

namespace SanjCorp3D.Api.Tests;

public sealed class InventoryCalculatorTests
{
    [Theory]
    [InlineData(1000, 100, 1000, 200, 150)]
    [InlineData(2000, 100, 500, 200, 120)]
    [InlineData(500, 200, 1500, 100, 125)]
    public void Calculates_weighted_average_using_the_actual_weight(
        decimal currentGrams,
        decimal currentPrice,
        decimal incomingGrams,
        decimal incomingPrice,
        decimal expected)
    {
        Assert.Equal(expected, InventoryCalculator.WeightedAverageCost(currentGrams, currentPrice, incomingGrams, incomingPrice));
    }

    [Fact]
    public void Uses_incoming_price_when_inventory_is_empty()
    {
        Assert.Equal(155.5556m, InventoryCalculator.WeightedAverageCost(0m, 0m, 1000m, 155.55555m));
    }

    [Fact]
    public void Rejects_invalid_inventory_values()
    {
        Assert.Throws<ArgumentException>(() => InventoryCalculator.WeightedAverageCost(-1m, 100m, 1000m, 100m));
        Assert.Throws<ArgumentException>(() => InventoryCalculator.WeightedAverageCost(0m, 100m, 0m, 100m));
        Assert.Throws<ArgumentException>(() => InventoryCalculator.WeightedAverageCost(1000m, -1m, 1000m, 100m));
    }
}

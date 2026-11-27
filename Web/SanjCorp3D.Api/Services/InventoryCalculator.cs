namespace SanjCorp3D.Api.Services;

public static class InventoryCalculator
{
    public static decimal WeightedAverageCost(
        decimal currentGrams,
        decimal currentPricePerKilogram,
        decimal incomingGrams,
        decimal incomingPricePerKilogram)
    {
        if (currentGrams < 0 || incomingGrams <= 0)
            throw new ArgumentException("Los pesos del inventario no son válidos.");
        if (currentPricePerKilogram < 0 || incomingPricePerKilogram < 0)
            throw new ArgumentException("Los costos del inventario no pueden ser negativos.");

        if (currentGrams == 0) return decimal.Round(incomingPricePerKilogram, 4, MidpointRounding.AwayFromZero);

        var totalGrams = currentGrams + incomingGrams;
        var weightedCost = (currentGrams * currentPricePerKilogram + incomingGrams * incomingPricePerKilogram) / totalGrams;
        return decimal.Round(weightedCost, 4, MidpointRounding.AwayFromZero);
    }
}

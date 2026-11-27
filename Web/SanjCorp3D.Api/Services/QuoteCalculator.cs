using SanjCorp3D.Api.Contracts;
using SanjCorp3D.Api.Models;

namespace SanjCorp3D.Api.Services;

public static class QuoteCalculator
{
    public sealed record ConsumableLine(Consumable Item, decimal Grams, decimal? CalculatedUnitCost = null)
    {
        public decimal UnitCost => CalculatedUnitCost ?? (Item.Category.Equals("Resina", StringComparison.OrdinalIgnoreCase)
            ? Grams / Item.Density / 1000m * Item.PricePerUnit
            : Grams / 1000m * Item.PricePerUnit);
    }

    public sealed record MaterialLine(ExtraMaterial Item, decimal Quantity) { public decimal Cost => Quantity * Item.UnitPrice; }

    public static QuoteCalculationDto Calculate(QuoteRequest request, Printer printer, IReadOnlyList<ConsumableLine> consumables, IReadOnlyList<MaterialLine> materials, BusinessSettingsDto settings)
    {
        if (string.IsNullOrWhiteSpace(request.Customer) || string.IsNullOrWhiteSpace(request.ProjectName)) throw new ArgumentException("Cliente y proyecto son obligatorios.");
        if (request.PrintHours <= 0 || request.Quantity <= 0) throw new ArgumentException("Tiempo y cantidad deben ser mayores que cero.");
        if (request.ProfitMultiplier < 1m) throw new ArgumentException("El multiplicador debe ser igual o mayor a 1.");
        if (request.AdditionalManualCost < 0) throw new ArgumentException("El costo adicional no puede ser negativo.");
        if (consumables.Count == 0 || consumables.Sum(x => x.Grams) <= 0) throw new ArgumentException("Agrega al menos un consumible con peso mayor que cero.");
        if (consumables.Any(x => x.Grams <= 0)) throw new ArgumentException("Los pesos deben ser mayores que cero.");
        if (printer.PowerWatts < 0) throw new ArgumentException("La potencia de la impresora no puede ser negativa.");
        if (consumables.Any(x => x.Item.PricePerUnit < 0)) throw new ArgumentException("El costo de los consumibles no puede ser negativo.");
        if (consumables.Any(x => x.Item.Category.Equals("Resina", StringComparison.OrdinalIgnoreCase) && x.Item.Density <= 0))
            throw new ArgumentException("La densidad de la resina debe ser mayor que cero.");
        if (materials.Any(x => x.Quantity <= 0)) throw new ArgumentException("Las cantidades de materiales deben ser mayores que cero.");
        if (materials.Any(x => x.Item.UnitPrice < 0)) throw new ArgumentException("El costo de los materiales no puede ser negativo.");

        decimal Round(decimal value) => decimal.Round(value, settings.DecimalPlaces, MidpointRounding.AwayFromZero);
        decimal pieces = request.Quantity;
        decimal weight = consumables.Sum(x => x.Grams) * pieces;
        decimal material = consumables.Sum(x => x.UnitCost) * pieces;

        // The source spreadsheet works with whole minutes:
        // kWh = (power in W / 1000) * (print minutes / 60).
        // The API keeps the public value in hours for compatibility, so convert
        // it back to minutes before applying the energy formula.
        decimal printMinutes = decimal.Round(request.PrintHours * 60m, 0, MidpointRounding.AwayFromZero);
        decimal energyKwh = printer.PowerWatts / 1000m * (printMinutes / 60m) * pieces;
        decimal electricity = energyKwh * settings.ElectricityPerKwh;
        decimal directMaterials = materials.Sum(x => x.Cost) + request.AdditionalManualCost;
        decimal maintenance = Math.Max(0m, settings.MaintenancePerPrint) * pieces;
        decimal preparation = 0m;
        decimal labor = 0m;
        decimal waste = 0m;
        decimal overhead = 0m;
        decimal packaging = Math.Max(0, request.PackagingCost ?? settings.PackagingCost) * pieces;
        decimal transport = Math.Max(0, request.TransportCost ?? settings.TransportCost);
        decimal additional = directMaterials + packaging + transport;

        // Profit must be based on the same rounded subtotal shown to the user.
        // Otherwise, multiplying the visible total can differ by one centavo.
        decimal subtotal = Round(material + electricity + directMaterials + maintenance + packaging + transport);
        decimal tax = 0m;
        var profitOptions = new[] { 50, 100, 150, 200, 250, 300 }
            .Select(percentage =>
            {
                var multiplier = 1m + percentage / 100m;
                var price = Round(subtotal * multiplier);
                return new ProfitOptionDto(percentage, multiplier, price, Round(price - subtotal));
            })
            .ToList();
        decimal recommended = Round(subtotal * request.ProfitMultiplier);
        decimal profit = Round(recommended - subtotal);
        return new(Round(weight), Round(material), Round(energyKwh), Round(electricity), Round(maintenance), Round(preparation), Round(labor), Round(waste), Round(overhead), Round(packaging), Round(transport), Round(additional), subtotal, profit, Round(tax), recommended, profitOptions);
    }
}

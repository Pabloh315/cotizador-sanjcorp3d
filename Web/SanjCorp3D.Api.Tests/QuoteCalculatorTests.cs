using SanjCorp3D.Api.Contracts;
using SanjCorp3D.Api.Models;
using SanjCorp3D.Api.Services;

namespace SanjCorp3D.Api.Tests;

public sealed class QuoteCalculatorTests
{
    [Fact]
    public void Calculates_total_cost_with_selected_profit_and_profit_table()
    {
        var printer = Printer(powerWatts: 500m);
        var consumable = Consumable("Filamento", 200m, 1.24m);
        var material = new ExtraMaterial { Id = 1, Name = "Iman", Category = "Herraje", Unit = "unidad", UnitPrice = 3m };
        var request = new QuoteRequest("Cliente", "Proyecto", 1, 2m, 3, 5m, 1.5m, "",
            [new ConsumableUsageRequest(1, 100m)], [new MaterialUsageRequest(1, 2m)]);
        var settings = new BusinessSettingsDto("SANJ", "Bolivianos", "Bs", 1.2m, 2m, 0m, 0m, 0m, 0m, 0m, 0m, 0m, 1.3m, 10m, .1m, 2, "", "", "");

        var result = QuoteCalculator.Calculate(request, printer,
            [new QuoteCalculator.ConsumableLine(consumable, 100m)],
            [new QuoteCalculator.MaterialLine(material, 2m)], settings);

        Assert.Equal(300m, result.TotalWeight);
        Assert.Equal(60m, result.MaterialCost);
        Assert.Equal(3.6m, result.ElectricityCost);
        Assert.Equal(6m, result.MaintenanceCost);
        Assert.Equal(11m, result.AdditionalCost);
        Assert.Equal(80.6m, result.Subtotal);
        Assert.Equal(40.3m, result.ProfitAmount);
        Assert.Equal(0m, result.TaxAmount);
        Assert.Equal(120.9m, result.RecommendedPrice);
        Assert.Equal(120.9m, result.ProfitOptions.Single(x => x.Percentage == 50).Price);
        Assert.Equal(322.4m, result.ProfitOptions.Single(x => x.Percentage == 300).Price);
    }

    [Fact]
    public void Converts_resin_grams_to_liters_using_density()
    {
        var request = new QuoteRequest("Cliente", "Figura", 1, 1m, 2, 0m, 1.25m, "",
            [new ConsumableUsageRequest(1, 120m)], []);
        var resin = Consumable("Resina", 300m, 1.2m);
        var settings = new BusinessSettingsDto("SANJ", "Bolivianos", "Bs", 0m, 0m, 0m, 0m, 0m, 0m, 0m, 0m, 0m, 1.25m, 0m, .01m, 2, "", "", "");

        var result = QuoteCalculator.Calculate(request, Printer(0m),
            [new QuoteCalculator.ConsumableLine(resin, 120m)], [], settings);

        Assert.Equal(240m, result.TotalWeight);
        Assert.Equal(60m, result.MaterialCost);
        Assert.Equal(75m, result.RecommendedPrice);
    }

    [Fact]
    public void Matches_spreadsheet_formula_when_time_is_entered_as_hours_and_minutes()
    {
        // The spreadsheet example uses 1,400 minutes (23 h 20 min), 400 W,
        // 1.10 Bs/kWh, 900 g at 155 Bs/kg, no maintenance and +50%.
        var request = new QuoteRequest("Cliente", "Pieza", 1, 23m + 20m / 60m, 1, 0m, 1.5m, "",
            [new ConsumableUsageRequest(1, 900m)], []);
        var settings = new BusinessSettingsDto("SANJ", "Bolivianos", "Bs", 1.10m, 0m, 0m, 0m, 0m, 0m, 0m, 0m, 0m, 1.3m, 0m, 0m, 2, "", "", "");

        var result = QuoteCalculator.Calculate(request, Printer(400m),
            [new QuoteCalculator.ConsumableLine(Consumable("Filamento", 155m, 1.24m), 900m)], [], settings);

        Assert.Equal(139.50m, result.MaterialCost);
        Assert.Equal(9.33m, result.EnergyConsumptionKwh);
        Assert.Equal(10.27m, result.ElectricityCost);
        Assert.Equal(149.77m, result.Subtotal);
        Assert.Equal(74.89m, result.ProfitAmount);
        Assert.Equal(224.66m, result.RecommendedPrice);
    }

    [Fact]
    public void Rejects_quote_without_positive_consumable_weight()
    {
        var request = new QuoteRequest("Cliente", "Proyecto", 1, 1m, 1, 0m, 1.3m, "", [], []);
        Assert.Throws<ArgumentException>(() => QuoteCalculator.Calculate(request, Printer(300m), [], [], BusinessSettingsService.Defaults));
    }

    [Fact]
    public void Calculates_multiple_consumables_and_fixed_quote_costs_without_multiplying_them_twice()
    {
        var request = new QuoteRequest("Cliente", "Lote", 1, 1.25m, 4, 7.50m, 2m, "",
            [new ConsumableUsageRequest(1, 50m), new ConsumableUsageRequest(2, 25m)],
            [new MaterialUsageRequest(1, 3m)],
            PackagingCost: 2.25m, TransportCost: 12m);
        var material = new ExtraMaterial { Id = 1, Name = "Tornillo", Category = "Herraje", Unit = "unidad", UnitPrice = 1.50m };
        var settings = new BusinessSettingsDto("SANJ", "Bolivianos", "Bs", 1.10m, 1m, 0m, 0m, 0m, 0m, 0m, 0m, 0m, 1.3m, 0m, .01m, 2, "", "", "");

        var result = QuoteCalculator.Calculate(request, Printer(400m),
            [
                new QuoteCalculator.ConsumableLine(Consumable("Filamento", 100m, 1.24m), 50m),
                new QuoteCalculator.ConsumableLine(Consumable("Filamento", 200m, 1.24m), 25m)
            ],
            [new QuoteCalculator.MaterialLine(material, 3m)], settings);

        Assert.Equal(300m, result.TotalWeight);
        Assert.Equal(40m, result.MaterialCost);
        Assert.Equal(2.20m, result.ElectricityCost);
        Assert.Equal(4m, result.MaintenanceCost);
        Assert.Equal(9m, result.PackagingCost);
        Assert.Equal(12m, result.TransportCost);
        Assert.Equal(33m, result.AdditionalCost);
        Assert.Equal(79.20m, result.Subtotal);
        Assert.Equal(158.40m, result.RecommendedPrice);
    }

    [Fact]
    public void Rounds_half_away_from_zero_using_configured_precision()
    {
        var request = new QuoteRequest("Cliente", "Pieza", 1, 1m, 1, 0m, 1.5m, "",
            [new ConsumableUsageRequest(1, 5m)], []);
        var settings = BusinessSettingsService.Defaults with
        {
            ElectricityPerKwh = 0m,
            MaintenancePerPrint = 0m,
            PackagingCost = 0m,
            TransportCost = 0m,
            DecimalPlaces = 2
        };

        var result = QuoteCalculator.Calculate(request, Printer(0m),
            [new QuoteCalculator.ConsumableLine(Consumable("Filamento", 1m, 1.24m), 5m)], [], settings);

        Assert.Equal(0.01m, result.MaterialCost);
        Assert.Equal(0.01m, result.Subtotal);
        Assert.Equal(0.02m, result.RecommendedPrice);
        Assert.Equal(0.01m, result.ProfitAmount);
    }

    [Fact]
    public void Rejects_resin_with_zero_density_instead_of_dividing_by_zero()
    {
        var request = new QuoteRequest("Cliente", "Figura", 1, 1m, 1, 0m, 1.5m, "",
            [new ConsumableUsageRequest(1, 100m)], []);

        var error = Assert.Throws<ArgumentException>(() => QuoteCalculator.Calculate(request, Printer(100m),
            [new QuoteCalculator.ConsumableLine(Consumable("Resina", 250m, 0m), 100m)], [], BusinessSettingsService.Defaults));

        Assert.Contains("densidad", error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void Rejects_negative_printer_power_and_catalog_costs()
    {
        var request = new QuoteRequest("Cliente", "Pieza", 1, 1m, 1, 0m, 1.5m, "",
            [new ConsumableUsageRequest(1, 100m)], []);
        var consumable = Consumable("Filamento", 100m, 1.24m);

        Assert.Throws<ArgumentException>(() => QuoteCalculator.Calculate(request, Printer(-1m),
            [new QuoteCalculator.ConsumableLine(consumable, 100m)], [], BusinessSettingsService.Defaults));

        consumable.PricePerUnit = -1m;
        Assert.Throws<ArgumentException>(() => QuoteCalculator.Calculate(request, Printer(100m),
            [new QuoteCalculator.ConsumableLine(consumable, 100m)], [], BusinessSettingsService.Defaults));
    }

    [Fact]
    public void Calculates_nine_full_trays_and_one_partial_tray_without_multiplying_the_partial_data()
    {
        var trayPlan = new TrayPlanRequest(
            FullTrayCount: 9,
            PiecesPerFullTray: 10,
            FullTrayPrintHours: 2m,
            PartialTrayPieces: 5,
            PartialTrayPrintHours: 1.2m);
        var request = new QuoteRequest("Cliente", "95 llaveros", 1, 2m, 95, 0m, 1.5m, "",
            [new ConsumableUsageRequest(1, 120m, 65m)], [], TrayPlan: trayPlan);
        var settings = BusinessSettingsService.Defaults with
        {
            ElectricityPerKwh = 1.10m,
            MaintenancePerPrint = 1m,
            PackagingCost = 0m,
            TransportCost = 0m,
            DecimalPlaces = 2
        };

        var result = QuoteCalculator.Calculate(request, Printer(500m),
            [new QuoteCalculator.ConsumableLine(Consumable("Filamento", 200m, 1.24m), 120m, PartialTrayGrams: 65m)], [], settings);

        Assert.Equal(1145m, result.TotalWeight);
        Assert.Equal(229m, result.MaterialCost);
        Assert.Equal(9.60m, result.EnergyConsumptionKwh);
        Assert.Equal(10.56m, result.ElectricityCost);
        Assert.Equal(10m, result.MaintenanceCost);
        Assert.Equal(249.56m, result.Subtotal);
        Assert.Equal(374.34m, result.RecommendedPrice);
    }

    [Fact]
    public void Multiplies_one_full_tray_by_ten_when_every_tray_is_full()
    {
        var request = new QuoteRequest("Cliente", "100 llaveros", 1, 2m, 100, 0m, 1.5m, "",
            [new ConsumableUsageRequest(1, 120m)], [],
            TrayPlan: new TrayPlanRequest(10, 10, 2m));
        var settings = BusinessSettingsService.Defaults with
        {
            ElectricityPerKwh = 1.10m,
            MaintenancePerPrint = 1m,
            PackagingCost = 0m,
            TransportCost = 0m,
            DecimalPlaces = 2
        };

        var result = QuoteCalculator.Calculate(request, Printer(500m),
            [new QuoteCalculator.ConsumableLine(Consumable("Filamento", 200m, 1.24m), 120m)], [], settings);

        Assert.Equal(1200m, result.TotalWeight);
        Assert.Equal(240m, result.MaterialCost);
        Assert.Equal(10m, result.EnergyConsumptionKwh);
        Assert.Equal(11m, result.ElectricityCost);
        Assert.Equal(10m, result.MaintenanceCost);
        Assert.Equal(261m, result.Subtotal);
        Assert.Equal(391.50m, result.RecommendedPrice);
    }

    [Fact]
    public void Rejects_tray_plan_when_piece_total_or_partial_grams_do_not_match()
    {
        var plan = new TrayPlanRequest(9, 10, 2m, 5, 1m);
        var wrongQuantity = new QuoteRequest("Cliente", "Llaveros", 1, 2m, 100, 0m, 1.5m, "",
            [new ConsumableUsageRequest(1, 120m, 60m)], [], TrayPlan: plan);
        Assert.Throws<ArgumentException>(() => QuoteCalculator.Calculate(wrongQuantity, Printer(500m),
            [new QuoteCalculator.ConsumableLine(Consumable("Filamento", 200m, 1.24m), 120m, PartialTrayGrams: 60m)], [], BusinessSettingsService.Defaults));

        var missingPartialGrams = wrongQuantity with
        {
            Quantity = 95,
            Consumables = [new ConsumableUsageRequest(1, 120m)]
        };
        Assert.Throws<ArgumentException>(() => QuoteCalculator.Calculate(missingPartialGrams, Printer(500m),
            [new QuoteCalculator.ConsumableLine(Consumable("Filamento", 200m, 1.24m), 120m)], [], BusinessSettingsService.Defaults));
    }

    private static Printer Printer(decimal powerWatts) => new()
    {
        Id = 1, Name = "Prueba", BuildX = 200, BuildY = 200, BuildZ = 200,
        Nozzle = .4m, Speed = 60, PowerWatts = powerWatts
    };

    private static Consumable Consumable(string category, decimal price, decimal density) => new()
    {
        Id = 1, Name = "Prueba", Category = category, Material = "Material", Color = "Negro",
        PricePerUnit = price, Density = density, StockQuantity = 1
    };
}

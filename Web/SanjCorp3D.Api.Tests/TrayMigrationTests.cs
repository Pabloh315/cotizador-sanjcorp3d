using Microsoft.EntityFrameworkCore;
using SanjCorp3D.Api.Data;
using SanjCorp3D.Api.Models;
using SanjCorp3D.Api.Services;

namespace SanjCorp3D.Api.Tests;

public sealed class TrayMigrationTests
{
    [Fact]
    public void Discovers_tray_migration_and_maps_all_persisted_fields()
    {
        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseNpgsql("Host=localhost;Database=not_used;Username=test;Password=test")
            .Options;
        var tenant = new TenantContext();
        tenant.Use(Guid.NewGuid());
        using var db = new AppDbContext(options, tenant);

        Assert.Contains("20261128120000_AddQuoteTrayPlanning", db.Database.GetMigrations());

        var quote = db.Model.FindEntityType(typeof(Quote));
        Assert.NotNull(quote?.FindProperty(nameof(Quote.UsesTrays)));
        Assert.NotNull(quote?.FindProperty(nameof(Quote.FullTrayCount)));
        Assert.NotNull(quote?.FindProperty(nameof(Quote.PartialTrayPrintHours)));

        var consumable = db.Model.FindEntityType(typeof(QuoteConsumable));
        Assert.NotNull(consumable?.FindProperty(nameof(QuoteConsumable.FullTrayGrams)));
        Assert.NotNull(consumable?.FindProperty(nameof(QuoteConsumable.PartialTrayGrams)));
    }
}

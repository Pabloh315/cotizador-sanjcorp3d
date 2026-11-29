using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace SanjCorp3D.Api.Data.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261128120000_AddQuoteTrayPlanning")]
public sealed class AddQuoteTrayPlanning : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddColumn<bool>(name: "UsesTrays", schema: "sanjcorp", table: "Quotes", type: "boolean", nullable: false, defaultValue: false);
        migrationBuilder.AddColumn<int>(name: "FullTrayCount", schema: "sanjcorp", table: "Quotes", type: "integer", nullable: false, defaultValue: 0);
        migrationBuilder.AddColumn<int>(name: "PiecesPerFullTray", schema: "sanjcorp", table: "Quotes", type: "integer", nullable: false, defaultValue: 0);
        migrationBuilder.AddColumn<decimal>(name: "FullTrayPrintHours", schema: "sanjcorp", table: "Quotes", type: "numeric(18,4)", nullable: false, defaultValue: 0m);
        migrationBuilder.AddColumn<int>(name: "PartialTrayPieces", schema: "sanjcorp", table: "Quotes", type: "integer", nullable: false, defaultValue: 0);
        migrationBuilder.AddColumn<decimal>(name: "PartialTrayPrintHours", schema: "sanjcorp", table: "Quotes", type: "numeric(18,4)", nullable: false, defaultValue: 0m);
        migrationBuilder.AddColumn<decimal>(name: "FullTrayGrams", schema: "sanjcorp", table: "QuoteConsumables", type: "numeric(18,4)", nullable: false, defaultValue: 0m);
        migrationBuilder.AddColumn<decimal>(name: "PartialTrayGrams", schema: "sanjcorp", table: "QuoteConsumables", type: "numeric(18,4)", nullable: false, defaultValue: 0m);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropColumn(name: "UsesTrays", schema: "sanjcorp", table: "Quotes");
        migrationBuilder.DropColumn(name: "FullTrayCount", schema: "sanjcorp", table: "Quotes");
        migrationBuilder.DropColumn(name: "PiecesPerFullTray", schema: "sanjcorp", table: "Quotes");
        migrationBuilder.DropColumn(name: "FullTrayPrintHours", schema: "sanjcorp", table: "Quotes");
        migrationBuilder.DropColumn(name: "PartialTrayPieces", schema: "sanjcorp", table: "Quotes");
        migrationBuilder.DropColumn(name: "PartialTrayPrintHours", schema: "sanjcorp", table: "Quotes");
        migrationBuilder.DropColumn(name: "FullTrayGrams", schema: "sanjcorp", table: "QuoteConsumables");
        migrationBuilder.DropColumn(name: "PartialTrayGrams", schema: "sanjcorp", table: "QuoteConsumables");
    }
}

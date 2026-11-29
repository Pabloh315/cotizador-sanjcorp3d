using SanjCorp3D.Api.Contracts;

namespace SanjCorp3D.Api.Services;

public sealed record QuoteProductionPlan(
    int PieceCount,
    int PrintRuns,
    decimal TotalPrintHours,
    int FullTrayCount,
    int PiecesPerFullTray,
    int PartialTrayPieces,
    bool UsesTrays)
{
    public bool HasPartialTray => UsesTrays && PartialTrayPieces > 0;

    public static QuoteProductionPlan From(QuoteRequest request)
    {
        if (request.Quantity <= 0) throw new ArgumentException("La cantidad debe ser mayor que cero.");

        if (request.TrayPlan is null)
        {
            if (request.PrintHours <= 0) throw new ArgumentException("El tiempo debe ser mayor que cero.");
            return new(request.Quantity, request.Quantity, request.PrintHours * request.Quantity, 0, 0, 0, false);
        }

        var tray = request.TrayPlan;
        if (tray.FullTrayCount < 0 || tray.PiecesPerFullTray <= 0)
            throw new ArgumentException("La cantidad y capacidad de las bandejas no son válidas.");
        if (tray.FullTrayCount > 0 && tray.FullTrayPrintHours <= 0)
            throw new ArgumentException("Indica el tiempo de una bandeja llena.");
        if (tray.PartialTrayPieces < 0 || tray.PartialTrayPieces >= tray.PiecesPerFullTray)
            throw new ArgumentException("La bandeja parcial debe tener menos piezas que una bandeja llena.");
        if (tray.PartialTrayPieces > 0 && tray.PartialTrayPrintHours <= 0)
            throw new ArgumentException("Indica el tiempo de la bandeja parcial.");

        var printRuns = tray.FullTrayCount + (tray.PartialTrayPieces > 0 ? 1 : 0);
        if (printRuns < 2) throw new ArgumentException("El modo por bandejas requiere al menos dos bandejas.");

        int pieceCount;
        try
        {
            pieceCount = checked(tray.FullTrayCount * tray.PiecesPerFullTray + tray.PartialTrayPieces);
        }
        catch (OverflowException)
        {
            throw new ArgumentException("La cantidad total de piezas es demasiado grande.");
        }
        if (pieceCount != request.Quantity)
            throw new ArgumentException($"La distribución de bandejas suma {pieceCount} piezas, pero la cotización indica {request.Quantity}.");

        var totalHours = tray.FullTrayCount * tray.FullTrayPrintHours +
            (tray.PartialTrayPieces > 0 ? tray.PartialTrayPrintHours : 0m);
        return new(pieceCount, printRuns, totalHours, tray.FullTrayCount, tray.PiecesPerFullTray, tray.PartialTrayPieces, true);
    }

    public decimal TotalGrams(ConsumableUsageRequest line)
    {
        if (!UsesTrays) return line.Grams * PieceCount;
        var partialGrams = HasPartialTray
            ? line.PartialTrayGrams ?? throw new ArgumentException("Indica los gramos de la bandeja parcial para cada consumible.")
            : 0m;
        if (line.Grams <= 0 || (HasPartialTray && partialGrams <= 0))
            throw new ArgumentException("Los gramos de cada bandeja deben ser mayores que cero.");
        return line.Grams * FullTrayCount + partialGrams;
    }
}

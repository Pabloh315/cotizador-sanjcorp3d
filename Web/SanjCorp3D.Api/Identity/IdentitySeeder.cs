using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using SanjCorp3D.Api.Data;
using SanjCorp3D.Api.Models;
using SanjCorp3D.Api.Services;

namespace SanjCorp3D.Api.Identity;

public static class IdentitySeeder
{
    private const string OldSupremeUsername = "richi_sanj_flo";
    private const string SeedPasswordPrefix = "SeedUsers";
    private const string RecoveryLoginProvider = "SanjCorp3D.Recovery";
    private const string SupremeRecoveryTokenName = "SupremeAccessVersion";
    private const string SupremeRecoveryVersion = "2026-11-28-v1";

    private static readonly SeedUserTemplate[] SeedUserTemplates =
    [
        new("super_admin", "Super Admin", AppRoles.SuperAdmin, true, "superadmin123"),
        new("admin1", "Administrador 1", AppRoles.Administrator, false, "admin1234"),
        new("ventas1", "Ventas 1", AppRoles.Sales, false, "ventas1234"),
        new("produccion1", "Produccion 1", AppRoles.Production, false, "produccion1234"),
        new("consulta1", "Consulta 1", AppRoles.Viewer, false, "consulta1234"),
        new("maker1", "Maker 1", AppRoles.Maker, false, "maker1234")
    ];

    public static async Task EnsureSeededAsync(IServiceProvider services, IConfiguration configuration)
    {
        await using var scope = services.CreateAsyncScope();
        var environment = scope.ServiceProvider.GetRequiredService<IHostEnvironment>();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        if (!await db.Database.CanConnectAsync()) return;
        await db.Database.MigrateAsync();
        var tenantContext = scope.ServiceProvider.GetRequiredService<TenantContext>();
        var technology = await db.Tenants.IgnoreQueryFilters().FirstOrDefaultAsync(x => x.Id == TenantContext.TechnologyTenantId);
        if (technology is null)
        {
            technology = new Tenant
            {
                Id = TenantContext.TechnologyTenantId,
                Name = "Atlas Technologies",
                Slug = "atlas-technologies",
                Kind = "technology",
                Active = true
            };
            db.Tenants.Add(technology);
            await db.SaveChangesAsync();
        }
        else if (!technology.Slug.Equals("atlas-technologies", StringComparison.OrdinalIgnoreCase))
        {
            technology.Name = "Atlas Technologies";
            technology.Slug = "atlas-technologies";
            await db.SaveChangesAsync();
        }
        tenantContext.Use(technology.Id);
        await DatabaseSequenceService.AlignBusinessSequencesAsync(db);

        var roles = scope.ServiceProvider.GetRequiredService<RoleManager<IdentityRole<Guid>>>();
        foreach (var role in AppRoles.All)
            if (!await roles.RoleExistsAsync(role))
                await roles.CreateAsync(new IdentityRole<Guid>(role));

        var users = scope.ServiceProvider.GetRequiredService<UserManager<ApplicationUser>>();
        await RenameLegacySupremeUser(users);
        foreach (var seed in BuildSeeds(configuration, environment.IsDevelopment()))
        {
            await UpsertUser(users, technology.Id, seed);
            if (seed.IsSupreme) await RestoreSupremeAccessOnce(users, seed);
        }
        await AssignExistingUsersToTechnology(users, technology.Id);
    }

    private static async Task RestoreSupremeAccessOnce(UserManager<ApplicationUser> users, SeedUser seed)
    {
        var user = await users.FindByNameAsync(seed.Username)
            ?? throw new InvalidOperationException("No se pudo localizar la cuenta del administrador supremo.");
        var appliedVersion = await users.GetAuthenticationTokenAsync(user, RecoveryLoginProvider, SupremeRecoveryTokenName);
        if (string.Equals(appliedVersion, SupremeRecoveryVersion, StringComparison.Ordinal)) return;
        if (string.IsNullOrWhiteSpace(seed.Password))
            throw new InvalidOperationException("Falta la contraseña segura configurada para recuperar el administrador supremo.");

        var resetToken = await users.GeneratePasswordResetTokenAsync(user);
        EnsureSucceeded(await users.ResetPasswordAsync(user, resetToken, seed.Password), "restablecer la contraseña del administrador supremo");
        EnsureSucceeded(await users.ResetAccessFailedCountAsync(user), "reiniciar los intentos fallidos del administrador supremo");
        EnsureSucceeded(await users.SetLockoutEndDateAsync(user, null), "quitar el bloqueo del administrador supremo");
        EnsureSucceeded(await users.SetTwoFactorEnabledAsync(user, false), "desactivar el segundo factor anterior");
        EnsureSucceeded(await users.ResetAuthenticatorKeyAsync(user), "reiniciar la clave del segundo factor");
        EnsureSucceeded(await users.UpdateSecurityStampAsync(user), "cerrar las sesiones anteriores");
        EnsureSucceeded(
            await users.SetAuthenticationTokenAsync(user, RecoveryLoginProvider, SupremeRecoveryTokenName, SupremeRecoveryVersion),
            "registrar la recuperación del administrador supremo");
    }

    private static void EnsureSucceeded(IdentityResult result, string operation)
    {
        if (result.Succeeded) return;
        throw new InvalidOperationException($"No se pudo {operation}: {string.Join("; ", result.Errors.Select(error => error.Description))}");
    }

    private static IEnumerable<SeedUser> BuildSeeds(IConfiguration configuration, bool isDevelopment)
    {
        foreach (var template in SeedUserTemplates)
        {
            var password = configuration[$"{SeedPasswordPrefix}:{template.Username}:Password"];
            if (isDevelopment) password ??= template.DevelopmentPassword;
            if (!isDevelopment && string.IsNullOrWhiteSpace(password))
            {
                if (template.IsSupreme)
                    throw new InvalidOperationException($"Falta {SeedPasswordPrefix}__{template.Username}__Password para crear el administrador inicial en producción.");
                continue;
            }
            yield return new SeedUser(template.Username, template.DisplayName, password, template.Role, template.IsSupreme);
        }
    }

    private static async Task RenameLegacySupremeUser(UserManager<ApplicationUser> users)
    {
        var oldUser = await users.FindByNameAsync(OldSupremeUsername);
        if (oldUser is null || await users.FindByNameAsync("super_admin") is not null) return;
        oldUser.UserName = "super_admin";
        oldUser.NormalizedUserName = users.NormalizeName("super_admin");
        oldUser.Email = "super_admin@local.atlas-technologies";
        oldUser.NormalizedEmail = users.NormalizeEmail(oldUser.Email);
        oldUser.DisplayName = "Super Admin";
        oldUser.EmailConfirmed = true;
        oldUser.Active = true;
        oldUser.TenantId = null;
        oldUser.IsSupremeAdmin = true;
        await users.UpdateAsync(oldUser);
    }

    private static async Task UpsertUser(UserManager<ApplicationUser> users, Guid technologyId, SeedUser seed)
    {
        var user = await users.FindByNameAsync(seed.Username);
        if (user is null)
        {
            user = new ApplicationUser
            {
                UserName = seed.Username,
                Email = $"{seed.Username}@local.atlas-technologies",
                DisplayName = seed.DisplayName,
                EmailConfirmed = true,
                Active = true,
                TenantId = seed.IsSupreme ? null : technologyId,
                IsSupremeAdmin = seed.IsSupreme
            };
            if (string.IsNullOrWhiteSpace(seed.Password))
                throw new InvalidOperationException($"Falta una contraseña inicial para {seed.Username}.");
            var created = await users.CreateAsync(user, seed.Password);
            if (!created.Succeeded)
                throw new InvalidOperationException(string.Join("; ", created.Errors.Select(error => error.Description)));
        }
        else
        {
            user.Email = $"{seed.Username}@local.atlas-technologies";
            user.EmailConfirmed = true;
            user.DisplayName = seed.DisplayName;
            user.Active = true;
            user.TenantId = seed.IsSupreme ? null : technologyId;
            user.IsSupremeAdmin = seed.IsSupreme;
            await users.UpdateAsync(user);
            // Seed credentials bootstrap a missing account only. Reapplying them
            // here would silently undo a password rotation on every application start.
        }

        var currentRoles = await users.GetRolesAsync(user);
        if (currentRoles.Any()) await users.RemoveFromRolesAsync(user, currentRoles);
        await users.AddToRoleAsync(user, seed.Role);
    }

    private static async Task AssignExistingUsersToTechnology(UserManager<ApplicationUser> users, Guid technologyId)
    {
        foreach (var user in users.Users.Where(x => x.TenantId == null).ToList())
        {
            var roles = await users.GetRolesAsync(user);
            if (roles.Contains(AppRoles.SuperAdmin)) continue;
            user.TenantId = technologyId;
            await users.UpdateAsync(user);
        }
    }

    private sealed record SeedUserTemplate(string Username, string DisplayName, string Role, bool IsSupreme, string DevelopmentPassword);
    private sealed record SeedUser(string Username, string DisplayName, string? Password, string Role, bool IsSupreme = false);
    private static async Task PromoteTenantOwnersToAdministrators(UserManager<ApplicationUser> users)
    {
        foreach (var owner in await users.Users.Where(x => x.IsMakerOwner && x.Active).ToListAsync())
        {
            if (!await users.IsInRoleAsync(owner, AppRoles.Administrator))
                await users.AddToRoleAsync(owner, AppRoles.Administrator);
        }
    }

}

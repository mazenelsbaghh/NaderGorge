using NaderGorge.Application.Features.LiveSupport.Interfaces;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using NaderGorge.Application.Features.LiveSupport.Dtos;
using NaderGorge.Domain.Entities.LiveSupport;
using NaderGorge.Domain.Interfaces;
using NaderGorge.Domain.Entities;
using System.Data;

namespace NaderGorge.Infrastructure.Services;

public sealed record BaileysAccountDto(Guid Id, string Name, string Status, string? PhoneNumber, bool IsEnabled, bool ManualOnly = false);
public sealed record BaileysConnectionDto(BaileysAccountDto Account, string? QrDataUrl, DateTime? QrExpiresAt);

public sealed partial class BaileysAccountService(IAppDbContext db, BaileysWhatsAppClient client)
{
    public async Task<IReadOnlyList<BaileysAccountDto>> ListAsync(CancellationToken ct, bool includeManualOnly = true) =>
        await db.LiveSupportWhatsAppAccounts.AsNoTracking().Where(account => account.Status != "Archived" && (includeManualOnly || !account.ManualOnly)).OrderBy(account => account.CreatedAt)
            .Select(account => new BaileysAccountDto(account.Id, account.Name, account.Status, account.PhoneNumber, account.IsEnabled, account.ManualOnly))
            .ToListAsync(ct);

    public async Task<BaileysAccountDto> CreateAsync(Guid actor, string name, CancellationToken ct, bool manualOnly = false)
    {
        name = name.Trim();
        if (name.Length is < 1 or > 80) throw new LiveSupportException("VALIDATION_ERROR", "اكتب اسمًا للرقم، بحد أقصى 80 حرفًا.");
        if (!client.IsConfigured) throw new LiveSupportException("BAILEYS_NOT_CONFIGURED", "اتصال واتساب QR غير مهيأ على الخادم.");
        var account = new LiveSupportWhatsAppAccount { Name = name, CreatedByUserId = actor, Version = 1, ManualOnly = manualOnly };
        account.InstanceName = "massar-support-" + account.Id.ToString("N");
        db.LiveSupportWhatsAppAccounts.Add(account);
        await db.SaveChangesAsync(ct);
        return Map(account);
    }

    public async Task<BaileysConnectionDto> ConnectAsync(Guid id, CancellationToken ct)
    {
        var account = await RequireAsync(id, ct);
        try { await client.StateAsync(account.InstanceName, ct); }
        catch (LiveSupportException exception) when (exception.Code == "BAILEYS_INSTANCE_NOT_FOUND")
        {
            await client.CreateAsync(account.InstanceName, ct);
        }
        var response = await client.ConnectAsync(account.InstanceName, ct);
        var observation = ReadConnection(response);
        account.Status = observation.Status;
        account = await SaveStateAsync(account, true, ct);
        return Connection(account, observation);
    }

    public async Task<BaileysAccountDto> RefreshAsync(Guid id, CancellationToken ct) =>
        (await ObserveAsync(id, ct)).Account;

    public async Task<BaileysConnectionDto> ObserveAsync(Guid id, CancellationToken ct)
    {
        var account = await RequireAsync(id, ct);
        var response = await client.StateAsync(account.InstanceName, ct);
        var observation = ReadConnection(response);
        account.Status = observation.Status;
        account = await SaveStateAsync(account, null, ct);
        return Connection(account, observation);
    }

    public async Task<BaileysAccountDto> DisconnectAsync(Guid id, CancellationToken ct)
    {
        var account = await RequireAsync(id, ct);
        await client.LogoutAsync(account.InstanceName, ct);
        account.Status = "Disconnected";
        return Map(await SaveStateAsync(account, false, ct));
    }

    public async Task<BaileysAccountDto> ArchiveAsync(Guid id, Guid actor, CancellationToken ct)
    {
        var account = await db.LiveSupportWhatsAppAccounts.AsNoTracking().SingleOrDefaultAsync(row => row.Id == id, ct)
            ?? throw new LiveSupportException("NOT_FOUND", "رقم واتساب غير موجود.");
        if (account.Status == "Archived") return Map(account);
        try { await client.LogoutAsync(account.InstanceName, ct); }
        catch (LiveSupportException exception) when (exception.Code == "BAILEYS_INSTANCE_NOT_FOUND")
        {
            // A bridge restart may already have removed the session being archived.
        }
        await using var transaction = await db.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        var changed = await db.LiveSupportWhatsAppAccounts.Where(row => row.Id == id && row.Status != "Archived")
            .ExecuteUpdateAsync(update => update.SetProperty(row => row.Status, "Archived")
                .SetProperty(row => row.IsEnabled, false).SetProperty(row => row.UpdatedAt, DateTime.UtcNow)
                .SetProperty(row => row.Version, row => row.Version + 1), ct);
        if (changed > 0)
        {
            db.AuditLogs.Add(new AuditLog { Action = "ArchiveWhatsAppAccount", EntityType = nameof(LiveSupportWhatsAppAccount),
                EntityId = id, PerformedByUserId = actor, Reason = "إزالة التاب مع الاحتفاظ بسجل المحادثات" });
            await db.SaveChangesAsync(ct);
        }
        await transaction.CommitAsync(ct);
        return Map(await db.LiveSupportWhatsAppAccounts.AsNoTracking().SingleAsync(row => row.Id == id, ct));
    }

    private async Task<LiveSupportWhatsAppAccount> SaveStateAsync(
        LiveSupportWhatsAppAccount observed, bool? enabled, CancellationToken ct)
    {
        // Webhooks may advance the connection while the bridge request is in flight.
        // Preserve their newer state; logout still explicitly disables the account.
        await db.LiveSupportWhatsAppAccounts.Where(account => account.Id == observed.Id && account.Status != "Archived")
            .ExecuteUpdateAsync(update => update
                .SetProperty(account => account.Status, account =>
                    enabled == false || account.Version == observed.Version ? observed.Status : account.Status)
                .SetProperty(account => account.IsEnabled, account => enabled ?? account.IsEnabled)
                .SetProperty(account => account.UpdatedAt, DateTime.UtcNow)
                .SetProperty(account => account.Version, account => account.Version + 1), ct);
        return await RequireAsync(observed.Id, ct);
    }

    private async Task<LiveSupportWhatsAppAccount> RequireAsync(Guid id, CancellationToken ct) =>
        await db.LiveSupportWhatsAppAccounts.AsNoTracking().SingleOrDefaultAsync(account => account.Id == id && account.Status != "Archived", ct)
        ?? throw new LiveSupportException("NOT_FOUND", "رقم واتساب غير موجود.");

    private static BaileysAccountDto Map(LiveSupportWhatsAppAccount account) =>
        new(account.Id, account.Name, account.Status, account.PhoneNumber, account.IsEnabled, account.ManualOnly);

    private static ConnectionObservation ReadConnection(JsonElement response)
    {
        var qr = BaileysWhatsAppClient.Text(response, "base64");
        if (qr is not null && (!qr.StartsWith("data:image/png;base64,", StringComparison.Ordinal) || qr.Length > 300_000))
            throw new LiveSupportException("BAILEYS_INVALID_QR", "تعذر تحميل رمز الربط. حاول مجددًا.");
        var state = response.TryGetProperty("instance", out var instance) ? BaileysWhatsAppClient.Text(instance, "state") : null;
        DateTime? expiresAt = null;
        if (qr is not null)
        {
            expiresAt = response.TryGetProperty("qrExpiresAt", out var rawExpiry) &&
                rawExpiry.ValueKind == JsonValueKind.Number && rawExpiry.TryGetInt64(out var expiry)
                    ? DateTimeOffset.FromUnixTimeMilliseconds(expiry).UtcDateTime
                    : DateTime.UtcNow.AddSeconds(30);
        }
        return new(state == "open" ? "Connected" : qr is not null ? "AwaitingQr" : state == "connecting" ? "Connecting" : "Disconnected", qr, expiresAt);
    }

    private static BaileysConnectionDto Connection(LiveSupportWhatsAppAccount account, ConnectionObservation observation) =>
        account.Status == "Connected"
            ? new(Map(account), null, null)
            : new(Map(account), observation.QrDataUrl, observation.QrExpiresAt);

    private sealed record ConnectionObservation(string Status, string? QrDataUrl, DateTime? QrExpiresAt);
}

using Microsoft.EntityFrameworkCore;
using NaderGorge.Application.Features.LiveSupport.Interfaces;
using NaderGorge.Domain.Entities.LiveSupport;
using NaderGorge.Domain.Interfaces;

namespace NaderGorge.Infrastructure.Services;

internal static class WhatsAppAccountHistory
{
    internal static IQueryable<LiveSupportWhatsAppBinding> Bindings(IAppDbContext db, Guid accountId)
    {
        // A pinned provider number is required; tab names and contact numbers cannot establish ownership.
        var current = db.LiveSupportWhatsAppAccounts.Where(account => account.Id == accountId && account.Status != "Archived");
        var accountIds = db.LiveSupportWhatsAppAccounts.Where(account => account.Id == accountId ||
            account.Status == "Archived" && account.PhoneNumber != null && account.PhoneNumber != "" &&
            current.Any(selected => selected.PhoneNumber == account.PhoneNumber)).Select(account => account.Id);
        return db.LiveSupportWhatsAppBindings.AsNoTracking()
            .Where(binding => binding.AccountId.HasValue && accountIds.Contains(binding.AccountId.Value));
    }

    internal static async Task<Guid[]> ConversationIdsAsync(IAppDbContext db, Guid accountId, Guid conversationId, CancellationToken ct)
    {
        var bindings = Bindings(db, accountId);
        var contact = await bindings.Where(binding => binding.ConversationId == conversationId)
            .Select(binding => binding.WhatsAppUserId).SingleOrDefaultAsync(ct)
            ?? throw new LiveSupportException("NOT_FOUND", "المحادثة غير موجودة في هذا الرقم.");
        return await bindings.Where(binding => binding.WhatsAppUserId == contact)
            .Select(binding => binding.ConversationId).Distinct().ToArrayAsync(ct);
    }
}

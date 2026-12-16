using Microsoft.EntityFrameworkCore;
using NaderGorge.Application.Features.LiveSupport.Interfaces;

namespace NaderGorge.Infrastructure.Services;

public sealed record BaileysChatQuery(Guid AccountId, string? Search, int Page = 1);
public sealed record BaileysChatDto(Guid ConversationId, string DisplayName, string PhoneNumber, DateTime LastMessageAt, string? Preview);
public sealed record BaileysChatPage(IReadOnlyList<BaileysChatDto> Items, bool HasMore);

public sealed partial class BaileysAccountService
{
    public async Task RequireManagementAccessAsync(Guid id, bool isAdmin, CancellationToken ct)
    {
        var account = await RequireAsync(id, ct);
        if (account.ManualOnly && !isAdmin)
            throw new LiveSupportException("FORBIDDEN", "هذا الرقم متاح للأدمن فقط.");
    }

    public async Task<BaileysChatPage> ChatsAsync(BaileysChatQuery request, CancellationToken ct)
    {
        await RequireAsync(request.AccountId, ct);
        var search = request.Search?.Trim();
        if (request.Page is < 1 or > 10000 || search?.Length > 100)
            throw new LiveSupportException("VALIDATION_ERROR", "بحث أو رقم صفحة غير صالح.");
        var bindings = db.LiveSupportWhatsAppBindings.AsNoTracking().Where(binding => binding.AccountId == request.AccountId);
        // Choose one conversation per contact, without mixing two receiving numbers.
        var latest = bindings.Where(binding => !bindings.Any(other => other.WhatsAppUserId == binding.WhatsAppUserId &&
            (other.LastInboundAt > binding.LastInboundAt || (other.LastInboundAt == binding.LastInboundAt && other.Id.CompareTo(binding.Id) > 0))));
        if (!string.IsNullOrEmpty(search))
            latest = latest.Where(binding => binding.DisplayName.Contains(search) || binding.PhoneNumber.Contains(search));
        var chats = latest.Join(db.LiveSupportConversations.AsNoTracking(), binding => binding.ConversationId, conversation => conversation.Id,
            (binding, conversation) => new { Binding = binding, LastMessageAt = conversation.LastMessageAt ?? binding.LastInboundAt });
        var rows = await chats.OrderByDescending(chat => chat.LastMessageAt).ThenBy(chat => chat.Binding.Id)
            .Skip((request.Page - 1) * 50).Take(51)
            .Select(chat => new BaileysChatDto(chat.Binding.ConversationId, chat.Binding.DisplayName, chat.Binding.PhoneNumber, chat.LastMessageAt,
                db.LiveSupportMessages.Where(message => message.ConversationId == chat.Binding.ConversationId &&
                    db.LiveSupportWhatsAppMessages.Any(delivery => delivery.LiveSupportMessageId == message.Id))
                    .OrderByDescending(message => message.SentAt).Select(message => message.DeletedAt != null ? "رسالة محذوفة" : message.Content).FirstOrDefault()))
            .ToListAsync(ct);
        return new(rows.Take(50).ToArray(), rows.Count > 50);
    }
}

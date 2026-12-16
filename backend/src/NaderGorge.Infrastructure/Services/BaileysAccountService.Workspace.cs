using Microsoft.EntityFrameworkCore;
using NaderGorge.Application.Common;
using NaderGorge.Application.Features.LiveSupport.Interfaces;

namespace NaderGorge.Infrastructure.Services;

public sealed record BaileysChatQuery(Guid AccountId, string? Search, int Page = 1);
public sealed record BaileysChatDto(Guid ConversationId, string DisplayName, string PhoneNumber, DateTime LastMessageAt, string? Preview, bool IsArchivedHistory = false, string? Username = null, bool IsGroup = false, bool IsPinned = false);
public sealed record BaileysChatPage(IReadOnlyList<BaileysChatDto> Items, bool HasMore);

public sealed partial class BaileysAccountService
{
    private const int ChatsPerPage = 100;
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
        var searchTerm = string.IsNullOrEmpty(search) ? null : search.ToLowerInvariant();
        if (request.Page is < 1 or > 10000 || search?.Length > 100)
            throw new LiveSupportException("VALIDATION_ERROR", "بحث أو رقم صفحة غير صالح.");
        var bindings = WhatsAppAccountHistory.Bindings(db, request.AccountId);
        // Prefer a current conversation for replies while retaining older messages for the same receiving number.
        var latest = bindings.Where(binding => !bindings.Any(other => other.WhatsAppUserId == binding.WhatsAppUserId &&
            (other.AccountId == request.AccountId && binding.AccountId != request.AccountId ||
             (other.AccountId == request.AccountId) == (binding.AccountId == request.AccountId) &&
             (other.LastInboundAt > binding.LastInboundAt || (other.LastInboundAt == binding.LastInboundAt && other.Id.CompareTo(binding.Id) > 0)))));
        if (!string.IsNullOrEmpty(search))
        {
            var term = search.ToLowerInvariant(); var username = term.TrimStart('@');
            var phone = WhatsAppAddress.Normalize(search);
            latest = latest.Where(binding => bindings.Any(peer => peer.WhatsAppUserId == binding.WhatsAppUserId &&
                (peer.DisplayName.ToLower().Contains(term) || peer.Username != null && username != "" && peer.Username.ToLower().Contains(username) ||
                 phone != "" && (peer.PhoneNumber.Contains(phone) || peer.WhatsAppUserId.Contains(phone)))) ||
                db.LiveSupportMessages.Any(message => message.DeletedAt == null && message.Content != null && message.Content.ToLower().Contains(term) &&
                    bindings.Any(peer => peer.WhatsAppUserId == binding.WhatsAppUserId && peer.ConversationId == message.ConversationId) &&
                    db.LiveSupportWhatsAppMessages.Any(delivery => delivery.LiveSupportMessageId == message.Id)));
        }
        var chats = latest.Select(binding => new { Binding = binding, LastMessageAt =
            (from peer in bindings join conversation in db.LiveSupportConversations.AsNoTracking() on peer.ConversationId equals conversation.Id
             where peer.WhatsAppUserId == binding.WhatsAppUserId
             select conversation.LastMessageAt ?? peer.LastInboundAt).Max(),
            Name = bindings.Where(peer => peer.WhatsAppUserId == binding.WhatsAppUserId && peer.DisplayName != "" && peer.DisplayName != "عميل واتساب" &&
                    peer.DisplayName != peer.PhoneNumber && peer.DisplayName != peer.WhatsAppUserId)
                .OrderByDescending(peer => peer.AccountId == request.AccountId).ThenByDescending(peer => peer.LastInboundAt).ThenBy(peer => peer.Id)
                .Select(peer => peer.DisplayName).FirstOrDefault(),
            Username = bindings.Where(peer => peer.WhatsAppUserId == binding.WhatsAppUserId && peer.Username != null && peer.Username != "")
                .OrderByDescending(peer => peer.AccountId == request.AccountId).ThenByDescending(peer => peer.LastInboundAt).ThenBy(peer => peer.Id)
                .Select(peer => peer.Username).FirstOrDefault(),
            PinnedAt = bindings.Where(peer => peer.WhatsAppUserId == binding.WhatsAppUserId)
                .OrderByDescending(peer => peer.AccountId == request.AccountId).ThenByDescending(peer => peer.LastInboundAt).ThenBy(peer => peer.Id)
                .Select(peer => peer.PinnedAt).FirstOrDefault() });
        var rows = await chats.OrderByDescending(chat => chat.PinnedAt.HasValue).ThenByDescending(chat => chat.PinnedAt)
            .ThenByDescending(chat => chat.LastMessageAt).ThenBy(chat => chat.Binding.Id)
            .Skip((request.Page - 1) * ChatsPerPage).Take(ChatsPerPage + 1)
            .Select(chat => new BaileysChatDto(chat.Binding.ConversationId, chat.Name ?? chat.Username ?? (chat.Binding.PhoneNumber == "" ? chat.Binding.WhatsAppUserId : chat.Binding.PhoneNumber), chat.Binding.PhoneNumber, chat.LastMessageAt,
                db.LiveSupportMessages.Where(message => bindings.Any(peer => peer.WhatsAppUserId == chat.Binding.WhatsAppUserId && peer.ConversationId == message.ConversationId) &&
                    db.LiveSupportWhatsAppMessages.Any(delivery => delivery.LiveSupportMessageId == message.Id))
                    .OrderByDescending(message => searchTerm != null && message.DeletedAt == null && message.Content != null && message.Content.ToLower().Contains(searchTerm))
                    .ThenByDescending(message => message.SentAt).ThenByDescending(message => message.Id)
                    .Select(message => message.DeletedAt != null ? "رسالة محذوفة" : message.Content).FirstOrDefault(), chat.Binding.AccountId != request.AccountId, chat.Username, chat.Binding.IsGroup, chat.PinnedAt.HasValue))
            .ToListAsync(ct);
        return new(rows.Take(ChatsPerPage).ToArray(), rows.Count > ChatsPerPage);
    }
}

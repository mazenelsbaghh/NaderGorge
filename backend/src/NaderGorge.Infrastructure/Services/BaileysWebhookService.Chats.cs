using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using NaderGorge.Domain.Entities.LiveSupport;
using NaderGorge.Domain.Enums;

namespace NaderGorge.Infrastructure.Services;

public sealed partial class BaileysWebhookService
{
    private sealed record ChatProfile(string Jid, string? Name, bool IsGroup, bool HasPinned, long? PinnedAt, DateTime? LastMessageAt);

    private async Task UpdateChatsAsync(Guid accountId, JsonElement chats, CancellationToken ct)
    {
        if (chats.ValueKind != JsonValueKind.Array) return;
        foreach (var profile in chats.EnumerateArray().Select(ReadChat).OfType<ChatProfile>().GroupBy(profile => profile.Jid).Select(group => group.Last()))
        {
            var bindings = await db.LiveSupportWhatsAppBindings.Where(binding => binding.AccountId == accountId && binding.WhatsAppUserId == profile.Jid).ToListAsync(ct);
            if (bindings.Count == 0) bindings.Add(CreateChat(accountId, profile));
            foreach (var binding in bindings)
            {
                if (profile.Name is not null) binding.DisplayName = profile.Name;
                binding.IsGroup = profile.IsGroup;
                if (profile.HasPinned) binding.PinnedAt = profile.PinnedAt;
                binding.Version++; binding.UpdatedAt = DateTime.UtcNow;
            }
        }
        await db.SaveChangesAsync(ct);
    }

    private LiveSupportWhatsAppBinding CreateChat(Guid accountId, ChatProfile profile)
    {
        var phone = profile.IsGroup ? null : profile.Jid;
        if (phone?.StartsWith("20", StringComparison.Ordinal) == true && phone.Length == 12) phone = "0" + phone[2..];
        var name = profile.Name ?? phone ?? profile.Jid;
        var stamp = profile.LastMessageAt ?? DateTime.UnixEpoch;
        var guest = new LiveSupportGuestSession { DisplayName = name, PhoneNumber = phone,
            SecurityStampHash = Convert.ToHexString(RandomNumberGenerator.GetBytes(32)), CreatedIpHash = new string('0', 64),
            ExpiresAt = DateTime.UtcNow.AddYears(10), UserAgentSummary = "Baileys:" + accountId };
        var conversation = new LiveSupportConversation { GuestSessionId = guest.Id, ParticipantType = LiveSupportParticipantType.Guest,
            Status = LiveSupportConversationStatus.Closed, ClosedAt = stamp, LastMessageAt = stamp,
            CloseReason = "سجل واتساب المستورد", Version = 1 };
        var binding = new LiveSupportWhatsAppBinding { AccountId = accountId, ConversationId = conversation.Id,
            GuestSessionId = guest.Id, WhatsAppUserId = profile.Jid, PhoneNumber = phone ?? "", DisplayName = name,
            IsGroup = profile.IsGroup, PinnedAt = profile.PinnedAt, LastInboundAt = stamp, Version = 1 };
        db.LiveSupportGuestSessions.Add(guest); db.LiveSupportConversations.Add(conversation); db.LiveSupportWhatsAppBindings.Add(binding);
        return binding;
    }

    private static ChatProfile? ReadChat(JsonElement chat)
    {
        var jid = BaileysWhatsAppClient.Text(chat, "id");
        if (jid is null || !Regex.IsMatch(jid, @"\A(?:\d{7,15}|\d+(?:-\d+)?@g\.us)\z") || jid.Length > 135) return null;
        var hasPinned = chat.TryGetProperty("pinned", out var pinned);
        long? pinnedAt = hasPinned && pinned.ValueKind == JsonValueKind.Number && pinned.TryGetInt64(out var pin) && pin > 0 ? pin : null;
        DateTime? stamp = chat.TryGetProperty("timestamp", out var time) && time.ValueKind == JsonValueKind.Number && time.TryGetInt64(out var seconds) && seconds is > 0 and < 253402300799
            ? DateTimeOffset.FromUnixTimeSeconds(seconds).UtcDateTime : null;
        return new(jid, ContactText(chat, "name"), jid.EndsWith("@g.us", StringComparison.Ordinal), hasPinned, pinnedAt, stamp);
    }
}

using NaderGorge.Application.Features.LiveSupport.Interfaces;
using Microsoft.EntityFrameworkCore;
using NaderGorge.Application.Features.LiveSupport.Dtos;
using NaderGorge.Domain.Entities.LiveSupport;
using NaderGorge.Domain.Interfaces;
using NaderGorge.Application.Common;

namespace NaderGorge.Infrastructure.Services;

public static class LiveSupportBlockPolicy
{
    public static string NormalizePhone(string phone)
        => WhatsAppAddress.Normalize(phone);

    public static IQueryable<LiveSupportContactBlock> ForParticipant(
        IAppDbContext db, Guid? studentId, Guid? guestId, string? phone = null) =>
        db.LiveSupportContactBlocks.Where(block => block.UnblockedAt == null &&
            ((studentId != null && block.StudentUserId == studentId) ||
             (guestId != null && block.GuestSessionId == guestId) ||
             (phone != null && block.PhoneNumber == phone)));

    public static async Task<IQueryable<LiveSupportContactBlock>> ForConversationAsync(
        IAppDbContext db, LiveSupportConversation conversation, CancellationToken ct)
    {
        var binding = await db.LiveSupportWhatsAppBindings.AsNoTracking()
            .Where(binding => binding.ConversationId == conversation.Id)
            .SingleOrDefaultAsync(ct);
        var phone = binding?.WhatsAppUserId;
        var studentId = conversation.StudentUserId ?? conversation.LinkedStudentUserId;
        if (phone is null && studentId.HasValue)
        {
            var registeredPhone = await db.Users.AsNoTracking().Where(user => user.Id == studentId)
                .Select(user => user.PhoneNumber).SingleOrDefaultAsync(ct);
            if (!string.IsNullOrWhiteSpace(registeredPhone)) phone = NormalizePhone(registeredPhone);
        }
        var scopedId = binding?.BusinessScopedUserId;
        var knownPhone = string.IsNullOrWhiteSpace(binding?.PhoneNumber) ? null : NormalizePhone(binding.PhoneNumber);
        return db.LiveSupportContactBlocks.Where(block => block.UnblockedAt == null &&
            ((studentId != null && block.StudentUserId == studentId) ||
             (conversation.GuestSessionId != null && block.GuestSessionId == conversation.GuestSessionId) ||
             (phone != null && block.PhoneNumber == phone) ||
             (scopedId != null && block.PhoneNumber == scopedId) ||
             (knownPhone != null && block.PhoneNumber == knownPhone)));
    }

    public static async Task<LiveSupportContactBlock?> FindAsync(
        IAppDbContext db, LiveSupportConversation conversation, CancellationToken ct) =>
        await (await ForConversationAsync(db, conversation, ct)).OrderByDescending(block => block.CreatedAt).FirstOrDefaultAsync(ct);

    public static async Task EnsureAllowedAsync(
        IAppDbContext db, LiveSupportConversation conversation, CancellationToken ct)
    {
        var block = await FindAsync(db, conversation, ct);
        if (block is not null)
            throw new LiveSupportException("SUPPORT_BLOCKED", "تم حظرك من الدعم. السبب: " + block.Reason);
    }
}

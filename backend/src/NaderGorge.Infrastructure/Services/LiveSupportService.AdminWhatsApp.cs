using Microsoft.EntityFrameworkCore;
using NaderGorge.Application.Features.LiveSupport.Dtos;
using NaderGorge.Application.Features.LiveSupport.Interfaces;
using NaderGorge.Domain.Entities.LiveSupport;
using NaderGorge.Domain.Enums;

namespace NaderGorge.Infrastructure.Services;

public sealed partial class LiveSupportService
{
    public async Task<LiveSupportSendResultDto> SendAdminWhatsAppMessageAsync(
        Guid actorId, bool isAdmin, AdminWhatsAppMessageRequest request, CancellationToken ct)
    {
        if (!isAdmin) throw new LiveSupportException("FORBIDDEN", "الإرسال هنا متاح للأدمن فقط.");
        var account = await _db.LiveSupportWhatsAppAccounts.AsNoTracking().SingleOrDefaultAsync(row => row.Id == request.AccountId, ct)
            ?? throw new LiveSupportException("NOT_FOUND", "رقم واتساب غير موجود.");
        if (!await _db.LiveSupportWhatsAppBindings.AnyAsync(row => row.AccountId == request.AccountId && row.ConversationId == request.ConversationId, ct))
            throw new LiveSupportException("NOT_FOUND", "المحادثة غير موجودة في هذا الرقم.");
        if (!account.IsEnabled || account.Status != "Connected")
            throw new LiveSupportException("VERSION_CONFLICT", "أعد ربط رقم واتساب قبل الإرسال.");
        var conversation = await RequireStaffConversationAsync(actorId, true, request.ConversationId, ct);
        // Keep imported conversations closed: a manual reply must not reopen routing or AI.
        var result = await SendMessageAsync(new PersistMessageRequest(conversation, LiveSupportSenderType.Admin,
            actorId, null, request.ClientMessageId, request.Content, LiveSupportMessageType.Text)
            { AllowClosedAdminWhatsApp = true, SuppressAutomation = true }, message =>
            _db.LiveSupportWhatsAppMessages.Add(new LiveSupportWhatsAppMessage {
                ConversationId = conversation.Id, LiveSupportMessageId = message.Id, Direction = "Outbound",
                MessageType = "text", Status = "Pending", Version = 1 }), ct);
        var delivery = await _db.LiveSupportWhatsAppMessages.AsNoTracking().SingleAsync(row => row.LiveSupportMessageId == result.Message.Id, ct);
        return result with { Message = result.Message with { ExternalDeliveryStatus = delivery.Status } };
    }
}

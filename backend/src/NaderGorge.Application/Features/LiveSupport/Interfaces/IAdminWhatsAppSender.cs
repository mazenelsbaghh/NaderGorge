using NaderGorge.Application.Features.LiveSupport.Dtos;

namespace NaderGorge.Application.Features.LiveSupport.Interfaces;

public sealed record AdminWhatsAppMessageRequest(Guid AccountId, Guid ConversationId, string ClientMessageId, string Content);

public interface IAdminWhatsAppSender
{
    Task<LiveSupportSendResultDto> SendAdminWhatsAppMessageAsync(Guid actorId, bool isAdmin, AdminWhatsAppMessageRequest request, CancellationToken ct);
}

using NaderGorge.Application.Features.LiveSupport.Interfaces;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using NaderGorge.API.Extensions;
using NaderGorge.Application.Common;
using NaderGorge.Application.Features.LiveSupport.Dtos;
using NaderGorge.Infrastructure.Services;

namespace NaderGorge.API.Controllers;

[ApiController]
[Route("api/live-support/connections")]
[Authorize(Roles = "Admin,Assistant,AssistantReviewer,Staff")]
public sealed class LiveSupportConnectionsController(BaileysAccountService accounts, LiveSupportBlockingService blocking, IAdminWhatsAppSender support) : ControllerBase
{
    [HttpGet("whatsapp")]
    [HasPermission("live_support.manage")]
    public Task<IActionResult> List(CancellationToken ct) => RespondAsync(() => accounts.ListAsync(ct, User.IsInRole("Admin")));

    [HttpPost("whatsapp")]
    [HasPermission("live_support.manage")]
    public Task<IActionResult> Create(CreateWhatsAppAccountRequest request, CancellationToken ct) =>
        RespondAsync(() => accounts.CreateAsync(User.RequireUserId(), request.Name, ct));

    [HttpPost("whatsapp/{id:guid}/connect")]
    [HasPermission("live_support.manage")]
    public Task<IActionResult> Connect(Guid id, CancellationToken ct) => RespondAsync(() => WithAccountAccessAsync(id, () => accounts.ConnectAsync(id, ct), ct));

    [HttpPost("whatsapp/{id:guid}/refresh")]
    [HasPermission("live_support.manage")]
    public Task<IActionResult> Refresh(Guid id, CancellationToken ct) => RespondAsync(() => WithAccountAccessAsync(id, () => accounts.RefreshAsync(id, ct), ct));

    [HttpPost("whatsapp/{id:guid}/connection")]
    [HasPermission("live_support.manage")]
    public Task<IActionResult> Connection(Guid id, CancellationToken ct) => RespondAsync(() => WithAccountAccessAsync(id, () => accounts.ObserveAsync(id, ct), ct));

    [HttpPost("whatsapp/{id:guid}/disconnect")]
    [HasPermission("live_support.manage")]
    public Task<IActionResult> Disconnect(Guid id, CancellationToken ct) => RespondAsync(() => WithAccountAccessAsync(id, () => accounts.DisconnectAsync(id, ct), ct));

    [HttpPost("whatsapp/manual")]
    [Authorize(Roles = "Admin")]
    public Task<IActionResult> CreateManual(CreateWhatsAppAccountRequest request, CancellationToken ct) =>
        RespondAsync(() => accounts.CreateAsync(User.RequireUserId(), request.Name, ct, manualOnly: true));

    [HttpDelete("whatsapp/{id:guid}")]
    [Authorize(Roles = "Admin")]
    public Task<IActionResult> Archive(Guid id, CancellationToken ct) =>
        RespondAsync(() => accounts.ArchiveAsync(id, User.RequireUserId(), ct));

    [HttpGet("whatsapp/{id:guid}/chats")]
    [Authorize(Roles = "Admin")]
    public Task<IActionResult> Chats(Guid id, [FromQuery] string? search, [FromQuery] int page = 1, CancellationToken ct = default) =>
        RespondAsync(() => accounts.ChatsAsync(new(id, search, page), ct));

    [HttpPost("whatsapp/{id:guid}/chats/{conversationId:guid}/messages")]
    [Authorize(Roles = "Admin")]
    public Task<IActionResult> SendWhatsAppMessage(Guid id, Guid conversationId, SendAdminWhatsAppMessageRequest request, CancellationToken ct) =>
        RespondAsync(() => support.SendAdminWhatsAppMessageAsync(User.RequireUserId(), User.IsInRole("Admin"),
            new(id, conversationId, request.ClientMessageId, request.Content), ct));

    private async Task<T> WithAccountAccessAsync<T>(Guid id, Func<Task<T>> operation, CancellationToken ct)
    {
        await accounts.RequireManagementAccessAsync(id, User.IsInRole("Admin"), ct);
        return await operation();
    }

    [HttpGet("conversations/{id:guid}/block")]
    public Task<IActionResult> BlockStatus(Guid id, CancellationToken ct) => RespondAsync(() => WithBlockAccessAsync(id, () => blocking.GetAsync(id, ct), ct));

    [HttpPut("conversations/{id:guid}/block")]
    public Task<IActionResult> Block(Guid id, SupportBlockRequest request, CancellationToken ct) =>
        RespondAsync(() => WithBlockAccessAsync(id, () => blocking.SetAsync(id, User.RequireUserId(), request, ct), ct));

    [HttpPost("conversations/{id:guid}/block/retry")]
    public Task<IActionResult> RetryBlock(Guid id, CancellationToken ct) => RespondAsync(() => WithBlockAccessAsync(id, () => blocking.RetryAsync(id, ct), ct));

    private async Task<T> WithBlockAccessAsync<T>(Guid id, Func<Task<T>> operation, CancellationToken ct)
    {
        await blocking.RequireStaffAccessAsync(id, User.RequireUserId(), User.IsInRole("Admin"), ct);
        return await operation();
    }

    private async Task<IActionResult> RespondAsync<T>(Func<Task<T>> operation)
    {
        Response.Headers.CacheControl = "no-store";
        try { return Ok(ApiResponse<T>.Ok(await operation())); }
        catch (LiveSupportException exception)
        {
            var status = exception.Code == "FORBIDDEN" ? 403 : exception.Code == "NOT_FOUND" ? 404 : exception.Code == "VALIDATION_ERROR" ? 400
                : exception.Code == "VERSION_CONFLICT" ? 409 : 502;
            return StatusCode(status, ApiResponse<object>.Fail(exception.Message, [exception.Code]));
        }
    }
}

public sealed record CreateWhatsAppAccountRequest(string Name);
public sealed record SendAdminWhatsAppMessageRequest(string ClientMessageId, string Content);

[ApiController]
[Route("api/live-support/baileys/webhook")]
public sealed class BaileysWebhookController(IConfiguration configuration, BaileysWebhookService webhook) : ControllerBase
{
    [AllowAnonymous]
    [HttpPost]
    [RequestSizeLimit(1_048_576)]
    public async Task<IActionResult> Receive(JsonElement payload, CancellationToken ct)
    {
        var expected = configuration["Baileys:ApiKey"];
        var supplied = Request.Headers["X-Baileys-Token"].ToString();
        if (string.IsNullOrWhiteSpace(expected) || !CryptographicOperations.FixedTimeEquals(
            Encoding.UTF8.GetBytes(expected), Encoding.UTF8.GetBytes(supplied))) return Unauthorized();
        await webhook.ReceiveAsync(payload, ct);
        Response.Headers["X-Massar-WhatsApp-Protocol"] = "2";
        return Ok(new { received = true });
    }
}

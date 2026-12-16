using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using NaderGorge.API.Controllers;
using NaderGorge.Application.Features.LiveSupport.Interfaces;
using NaderGorge.Application.Features.LiveSupport.Services;
using NaderGorge.Application.Services;
using NaderGorge.Application.Common;
using NaderGorge.Domain.Entities;
using NaderGorge.Domain.Entities.LiveSupport;
using NaderGorge.Domain.Enums;
using NaderGorge.Infrastructure.Data;
using NaderGorge.Infrastructure.Services;
using NaderGorge.Integration.Tests.AdminAI;

namespace NaderGorge.Integration.Tests.LiveSupport;

public sealed class WhatsAppMonitorWorkspacePostgresTests
{
    [Fact]
    public async Task Manual_account_import_and_admin_replies_are_named_idempotent_and_scoped_to_the_receiving_number()
    {
        await using var fixture = await PostgresAdminAIFixture.CreateAsync();
        await using var db = fixture.CreateDbContext(); await db.Database.MigrateAsync();
        var admin = new User { FullName = "أدمن الاختبار", PhoneNumber = "01011111111", PasswordHash = "test" };
        db.Users.Add(admin); await db.SaveChangesAsync();
        var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?> {
            ["Baileys:BaseUrl"] = "https://unused.test", ["Baileys:ApiKey"] = "test" }).Build();
        var accounts = new BaileysAccountService(db, new BaileysWhatsAppClient(new HttpClient(), config));
        var first = await accounts.CreateAsync(admin.Id, "رقم أول", default, true);
        var second = await accounts.CreateAsync(admin.Id, "رقم ثان", default, true);
        var normal = await accounts.CreateAsync(admin.Id, "دعم", default);
        Assert.True(first.ManualOnly); Assert.False(normal.ManualOnly);
        Assert.Equal(3, (await accounts.ListAsync(default)).Count);
        Assert.Single(await accounts.ListAsync(default, false));
        Assert.Equal("FORBIDDEN", (await Assert.ThrowsAsync<LiveSupportException>(() => accounts.RequireManagementAccessAsync(first.Id, false, default))).Code);
        await accounts.RequireManagementAccessAsync(first.Id, true, default);
        var live = new LiveSupportService(db, new EnabledSettings());
        var support = new WhatsAppLiveSupportService(db, live, new NoAttachments(),
            new WhatsAppCloudService(new HttpClient(), config, NullLogger<WhatsAppCloudService>.Instance),
            new LiveSupportEventWriter(db), config, new StubWhatsAppCampaignService());
        var webhook = new BaileysWebhookService(db, support);
        var accountRows = await db.LiveSupportWhatsAppAccounts.ToDictionaryAsync(row => row.Id);
        var now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        var inbound = Payload(accountRows[first.Id].InstanceName, "first-in", "201099999999", false, now);
        await webhook.ReceiveAsync(inbound, default); await webhook.ReceiveAsync(inbound, default);
        await webhook.ReceiveAsync(Payload(accountRows[first.Id].InstanceName, "first-out", "201099999999", true, now + 60), default);
        await webhook.ReceiveAsync(Payload(accountRows[second.Id].InstanceName, "other-account", "201099999999", false, now), default);
        Assert.Equal(3, await db.LiveSupportMessages.CountAsync());
        Assert.Equal(2, await db.LiveSupportConversations.CountAsync());
        Assert.All(await db.LiveSupportConversations.ToListAsync(), row => Assert.Equal(LiveSupportConversationStatus.Closed, row.Status));
        Assert.Empty(await db.LiveSupportQueueEntries.ToListAsync());
        Assert.DoesNotContain(await db.LiveSupportWhatsAppMessages.ToListAsync(), row => row.Direction == "Outbound" && row.Status == "Queued");
        var chats = await accounts.ChatsAsync(new(first.Id, null), default);
        var chat = Assert.Single(chats.Items); Assert.Equal("عميل الاختبار", chat.DisplayName);
        Assert.Equal(DateTimeOffset.FromUnixTimeSeconds(now + 60).UtcDateTime, chat.LastMessageAt);
        var thread = await live.GetStaffWhatsAppThreadAsync(new(admin.Id, true, chat.ConversationId, 50, null), default);
        Assert.Equal(2, thread.Items.Count);
        Assert.All(await db.LiveSupportMessages.ToListAsync(), row => Assert.Null(row.ReadAt));
        Assert.Empty((await accounts.ChatsAsync(new(first.Id, "not-present"), default)).Items);
        Assert.NotEqual(chat.ConversationId, Assert.Single((await accounts.ChatsAsync(new(second.Id, null), default)).Items).ConversationId);
        await Assert.ThrowsAsync<LiveSupportException>(() => accounts.ChatsAsync(new(first.Id, null, 0), default));
        accountRows[first.Id].Status = "Connected"; await db.SaveChangesAsync();
        var sendRequest = new AdminWhatsAppMessageRequest(first.Id, chat.ConversationId, "admin-send-test-0001", "رد الإدارة");
        var sent = await live.SendAdminWhatsAppMessageAsync(admin.Id, true, sendRequest, default);
        var retried = await live.SendAdminWhatsAppMessageAsync(admin.Id, true, sendRequest, default);
        Assert.Equal(sent.Message.Id, retried.Message.Id); Assert.True(retried.Replayed);
        Assert.Equal("Pending", sent.Message.ExternalDeliveryStatus);
        Assert.Single(await db.LiveSupportWhatsAppMessages.Where(row => row.LiveSupportMessageId == sent.Message.Id).ToListAsync());
        Assert.Equal(admin.Id, (await db.LiveSupportMessages.SingleAsync(row => row.Id == sent.Message.Id)).SenderUserId);
        Assert.Equal(LiveSupportConversationStatus.Closed, (await db.LiveSupportConversations.SingleAsync(row => row.Id == chat.ConversationId)).Status);
        Assert.Empty(await db.LiveSupportQueueEntries.ToListAsync());
        Assert.Equal("FORBIDDEN", (await Assert.ThrowsAsync<LiveSupportException>(() => live.SendAdminWhatsAppMessageAsync(admin.Id, false, sendRequest, default))).Code);
        Assert.Equal("NOT_FOUND", (await Assert.ThrowsAsync<LiveSupportException>(() => live.SendAdminWhatsAppMessageAsync(admin.Id, true, sendRequest with { AccountId = second.Id }, default))).Code);
        Assert.Equal("VALIDATION_ERROR", (await Assert.ThrowsAsync<LiveSupportException>(() => live.SendAdminWhatsAppMessageAsync(admin.Id, true, sendRequest with { Content = " " }, default))).Code);
        accountRows[first.Id].Status = "Disconnected"; await db.SaveChangesAsync();
        Assert.Equal("VERSION_CONFLICT", (await Assert.ThrowsAsync<LiveSupportException>(() => live.SendAdminWhatsAppMessageAsync(admin.Id, true, sendRequest, default))).Code);
        // Duplicate contact bindings from later closed conversations must still produce one chat.
        var binding = await db.LiveSupportWhatsAppBindings.SingleAsync(row => row.AccountId == first.Id);
        var duplicate = new LiveSupportWhatsAppBinding { AccountId = first.Id, ConversationId = binding.ConversationId,
            GuestSessionId = binding.GuestSessionId, WhatsAppUserId = binding.WhatsAppUserId, PhoneNumber = binding.PhoneNumber,
            DisplayName = binding.DisplayName, LastInboundAt = binding.LastInboundAt, CustomerServiceWindowExpiresAt = binding.CustomerServiceWindowExpiresAt };
        // The account/conversation key is unique, so use another closed conversation for this contact.
        var extra = new LiveSupportConversation { GuestSessionId = binding.GuestSessionId, ParticipantType = LiveSupportParticipantType.Guest,
            Status = LiveSupportConversationStatus.Closed, LastMessageAt = DateTime.UtcNow };
        db.LiveSupportConversations.Add(extra); duplicate.ConversationId = extra.Id;
        db.LiveSupportWhatsAppBindings.Add(duplicate); await db.SaveChangesAsync();
        Assert.Single((await accounts.ChatsAsync(new(first.Id, null), default)).Items);
        for (var index = 0; index < 51; index++)
        {
            var pageConversation = new LiveSupportConversation { GuestSessionId = binding.GuestSessionId,
                ParticipantType = LiveSupportParticipantType.Guest, Status = LiveSupportConversationStatus.Closed,
                LastMessageAt = DateTime.UtcNow.AddMinutes(-index) };
            db.LiveSupportConversations.Add(pageConversation);
            db.LiveSupportWhatsAppBindings.Add(new LiveSupportWhatsAppBinding { AccountId = first.Id,
                ConversationId = pageConversation.Id, GuestSessionId = binding.GuestSessionId,
                WhatsAppUserId = "20100000" + index.ToString("D4"), PhoneNumber = "0100000" + index.ToString("D4"),
                DisplayName = "عميل صفحة " + index, LastInboundAt = DateTime.UtcNow });
        }
        await db.SaveChangesAsync();
        var pageOne = await accounts.ChatsAsync(new(first.Id, null), default);
        var pageTwo = await accounts.ChatsAsync(new(first.Id, null, 2), default);
        Assert.Equal(50, pageOne.Items.Count); Assert.True(pageOne.HasMore);
        Assert.Equal(2, pageTwo.Items.Count); Assert.False(pageTwo.HasMore);
        Assert.Empty(pageOne.Items.Select(row => row.ConversationId).Intersect(pageTwo.Items.Select(row => row.ConversationId)));
        Assert.Single((await accounts.ChatsAsync(new(first.Id, "01000000050"), default)).Items);

    }

    [Fact]
    public void Workspace_operations_require_admin_role_on_the_server()
    {
        foreach (var method in new[] { nameof(LiveSupportConnectionsController.CreateManual), nameof(LiveSupportConnectionsController.Chats), nameof(LiveSupportConnectionsController.SendWhatsAppMessage) })
            Assert.Contains(typeof(LiveSupportConnectionsController).GetMethod(method)!.GetCustomAttributes(typeof(AuthorizeAttribute), true).Cast<AuthorizeAttribute>(), rule => rule.Roles == "Admin");
    }

    private static JsonElement Payload(string sessionId, string id, string phone, bool fromMe, long time) => JsonSerializer.SerializeToElement(new {
        sessionId, @event = "message", data = new { key = new { remoteJid = phone + "@s.whatsapp.net", id, fromMe },
            pushName = "عميل الاختبار", message = new { conversation = "رسالة اختبار " + id }, messageTimestamp = time.ToString() } });
    private sealed class EnabledSettings : ICachedPlatformSettingsReader
    {
        public Task<CachedPlatformSettings> GetAsync(CancellationToken ct) => Task.FromResult(CachedPlatformSettings.Default with { LiveSupportEnabled = true });
        public void Invalidate() { }
    }
    private sealed class NoAttachments : ILiveSupportAttachmentStorage
    {
        public Task<LiveSupportStoredAttachment> SaveAsync(Stream content, string name, string type, long size, CancellationToken ct) => throw new NotSupportedException();
        public Task<Stream> OpenReadAsync(string path, CancellationToken ct) => throw new NotSupportedException();
        public Task DeleteAsync(string path, CancellationToken ct) => throw new NotSupportedException();
    }
}

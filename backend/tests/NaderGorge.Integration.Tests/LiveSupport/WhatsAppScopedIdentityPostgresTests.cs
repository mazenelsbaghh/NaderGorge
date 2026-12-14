using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using NaderGorge.API.Controllers;
using NaderGorge.Application.Common;
using NaderGorge.Application.Features.LiveSupport.Interfaces;
using NaderGorge.Application.Features.LiveSupport.Services;
using NaderGorge.Application.Services;
using NaderGorge.Domain.Entities;
using NaderGorge.Infrastructure.Data;
using NaderGorge.Infrastructure.Services;
using NaderGorge.Integration.Tests.AdminAI;

namespace NaderGorge.Integration.Tests.LiveSupport;

public sealed class WhatsAppScopedIdentityPostgresTests
{
    private static readonly string ScopedId = "EG." + new string('A', 100) + "201099999999";
    private static readonly IConfiguration Configuration = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
    {
        ["WhatsAppCloudApi:BusinessAccountId"] = "business-id", ["WhatsAppCloudApi:PhoneNumberId"] = "phone-id",
        ["WhatsAppCloudApi:AccessToken"] = "test-only-token", ["WhatsAppCloudApi:AppSecret"] = "test-only-secret"
    }).Build();

    [Fact]
    public async Task Hidden_phone_message_is_recorded_once_and_phone_disclosure_reuses_the_same_contact_without_guessing_a_student()
    {
        await using var fixture = await PostgresAdminAIFixture.CreateAsync();
        await using var db = fixture.CreateDbContext();
        await db.Database.MigrateAsync();
        var student = new User { FullName = "طالب الهوية", PhoneNumber = "01099999999", PasswordHash = "test" };
        student.StudentProfile = new StudentProfile { User = student };
        student.UserRoles.Add(new UserRole { User = student, Role = await db.Roles.SingleAsync(role => role.Type == NaderGorge.Domain.Enums.RoleType.Student) });
        db.Users.Add(student); await db.SaveChangesAsync();
        var service = Service(db);

        await IngestAsync(service, "hidden-first", ScopedId);
        await IngestAsync(service, "hidden-first", ScopedId);

        var binding = Assert.Single(await db.LiveSupportWhatsAppBindings.ToListAsync());
        var conversation = Assert.Single(await db.LiveSupportConversations.ToListAsync());
        Assert.Single(await db.LiveSupportMessages.ToListAsync());
        Assert.Equal(ScopedId, binding.BusinessScopedUserId);
        Assert.Equal(ScopedId, binding.WhatsAppUserId);
        Assert.Empty(binding.PhoneNumber);
        Assert.Null(conversation.LinkedStudentUserId);
        Assert.Null((await db.LiveSupportGuestSessions.SingleAsync()).PhoneNumber);

        await IngestAsync(service, "phone-shared", ScopedId, "201099999999");
        await IngestAsync(service, "phone-hidden-again", ScopedId);
        await IngestAsync(service, "legacy-phone-event", null, "201099999999");

        Assert.Single(await db.LiveSupportConversations.ToListAsync());
        Assert.Single(await db.LiveSupportWhatsAppBindings.ToListAsync());
        Assert.Equal(4, await db.LiveSupportMessages.CountAsync());
        Assert.Equal(student.Id, conversation.LinkedStudentUserId);
        Assert.Equal("01099999999", binding.PhoneNumber);
        conversation.Status = NaderGorge.Domain.Enums.LiveSupportConversationStatus.Closed;
        conversation.ClosedAt = DateTime.UtcNow;
        await db.SaveChangesAsync();
        await IngestAsync(service, "new-conversation", ScopedId);
        var current = await db.LiveSupportConversations.SingleAsync(row => row.Id != conversation.Id);
        var thread = await new LiveSupportService(db, new EnabledSettings()).GetStaffWhatsAppThreadAsync(
            new(Guid.NewGuid(), true, current.Id, 50, null), default);
        Assert.Equal(5, thread.Items.Count);
    }

    [Fact]
    public async Task A_block_on_the_known_phone_still_blocks_the_same_contact_when_the_next_message_hides_its_phone()
    {
        await using var fixture = await PostgresAdminAIFixture.CreateAsync();
        await using var db = fixture.CreateDbContext();
        await db.Database.MigrateAsync();
        var service = Service(db);
        await IngestAsync(service, "before-phone-disclosure", ScopedId);
        await IngestAsync(service, "before-block", ScopedId, "201099999999");
        var conversation = await db.LiveSupportConversations.SingleAsync();
        var actor = new User { FullName = "مسؤول الاختبار", PhoneNumber = "01099999998", PasswordHash = "test" };
        db.Add(actor); await db.SaveChangesAsync();
        var blocking = new LiveSupportBlockingService(db, new LiveSupportEventWriter(db));
        var blocked = await blocking.SetAsync(conversation.Id, actor.Id, new(true, "اختبار الحظر", conversation.Version), default);

        await IngestAsync(service, "blocked-hidden", ScopedId);

        Assert.Equal(2, await db.LiveSupportMessages.CountAsync());
        Assert.Single(await db.LiveSupportConversations.ToListAsync());
        Assert.Equal("201099999999", (await db.LiveSupportBlockDeliveries.SingleAsync()).PhoneNumber);
        // A retained block may use the scoped identifier even after the contact's phone becomes known.
        (await db.LiveSupportContactBlocks.SingleAsync()).PhoneNumber = ScopedId;
        (await db.LiveSupportBlockDeliveries.SingleAsync()).PhoneNumber = ScopedId;
        await db.SaveChangesAsync();
        await IngestAsync(service, "blocked-legacy-phone", null, "201099999999");
        Assert.Equal(2, await db.LiveSupportMessages.CountAsync());
        var snapshot = await new LiveSupportService(db, new EnabledSettings()).GetParticipantConversationAsync(
            new(NaderGorge.Domain.Enums.LiveSupportParticipantType.Guest, null, conversation.GuestSessionId), conversation.Id, default);
        Assert.True(snapshot!.IsSupportBlocked);
        Assert.False(snapshot.CanSend);
        await blocking.SetAsync(conversation.Id, actor.Id, new(false, null, blocked.ConversationVersion), default);
        Assert.Null(await LiveSupportBlockPolicy.FindAsync(db, conversation, default));
        await IngestAsync(service, "unblocked-hidden", ScopedId);
        Assert.Equal(3, await db.LiveSupportMessages.CountAsync());
    }

    [Fact]
    public async Task A_different_scoped_identity_does_not_inherit_an_existing_contacts_conversation_or_history()
    {
        await using var fixture = await PostgresAdminAIFixture.CreateAsync();
        await using var db = fixture.CreateDbContext();
        await db.Database.MigrateAsync();
        var service = Service(db);
        await IngestAsync(service, "old-contact", ScopedId, "201099999999");
        var oldId = (await db.LiveSupportConversations.SingleAsync()).Id;

        await IngestAsync(service, "new-contact", "EG.DifferentIdentity", "201099999999");

        var contacts = await db.LiveSupportWhatsAppBindings.ToListAsync();
        Assert.Equal(2, contacts.Count);
        Assert.NotEqual(contacts[0].GuestSessionId, contacts[1].GuestSessionId);
        Assert.NotEqual(oldId, contacts.Single(contact => contact.BusinessScopedUserId == "EG.DifferentIdentity").ConversationId);
    }

    [Theory]
    [InlineData("text")]
    [InlineData("template")]
    [InlineData("document")]
    public async Task Reply_to_a_scoped_identity_uses_the_Meta_recipient_field_without_converting_it_to_a_phone(string type)
    {
        var handler = new CapturingMetaHandler();
        var cloud = new WhatsAppCloudService(new HttpClient(handler), Configuration, NullLogger<WhatsAppCloudService>.Instance);

        var reply = type switch
        {
            "text" => await cloud.SendTextAsync(ScopedId, "رد الاختبار", default),
            "template" => await cloud.SendTemplateAsync(new(ScopedId, "utility_followup", "ar", []), default),
            _ => await cloud.SendMediaAsync(new(ScopedId, "document", "test.pdf", "application/pdf", Encoding.UTF8.GetBytes("%PDF-1.4\n"), null), default)
        };

        Assert.True(reply.Success);
        var message = Assert.Single(handler.Messages);
        Assert.Equal(ScopedId, message.GetProperty("recipient").GetString());
        Assert.False(message.TryGetProperty("to", out _));
        Assert.Equal(type, message.GetProperty("type").GetString());
    }

    private static WhatsAppLiveSupportService Service(AppDbContext db) => new(db,
        new LiveSupportService(db, new EnabledSettings()), new NoAttachments(),
        new WhatsAppCloudService(new HttpClient(new CapturingMetaHandler()), Configuration, NullLogger<WhatsAppCloudService>.Instance),
        new LiveSupportEventWriter(db), Configuration, new StubWhatsAppCampaignService());

    private static async Task IngestAsync(WhatsAppLiveSupportService service, string id, string? scopedId, string? phone = null)
    {
        var contact = new Dictionary<string, object?> { ["user_id"] = scopedId, ["profile"] = new { name = "عميل الاختبار", username = "test_user" } };
        var message = new Dictionary<string, object?> { ["id"] = "wamid." + id, ["from_user_id"] = scopedId,
            ["timestamp"] = DateTimeOffset.UtcNow.ToUnixTimeSeconds().ToString(), ["type"] = "text", ["text"] = new { body = "." } };
        if (phone is not null) { message["from"] = phone; contact["wa_id"] = phone; }
        var body = JsonSerializer.Serialize(new { @object = "whatsapp_business_account", entry = new[] { new { id = "business-id", changes = new[] {
            new { field = "messages", value = new { metadata = new { phone_number_id = "phone-id" }, contacts = new[] { contact }, messages = new[] { message } } } } } } });
        var controller = new WhatsAppLiveSupportController(Configuration, service);
        var context = new DefaultHttpContext(); context.Request.Body = new MemoryStream(Encoding.UTF8.GetBytes(body));
        using var hmac = new HMACSHA256(Encoding.UTF8.GetBytes("test-only-secret"));
        context.Request.Headers["X-Hub-Signature-256"] = "sha256=" + Convert.ToHexString(hmac.ComputeHash(Encoding.UTF8.GetBytes(body))).ToLowerInvariant();
        controller.ControllerContext = new ControllerContext { HttpContext = context };
        Assert.IsType<OkObjectResult>(await controller.ReceiveWebhook(default));
    }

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

    private sealed class CapturingMetaHandler : HttpMessageHandler
    {
        public List<JsonElement> Messages { get; } = [];
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            if (request.RequestUri!.AbsolutePath.EndsWith("/media", StringComparison.Ordinal))
                return new(HttpStatusCode.OK) { Content = new StringContent("{\"id\":\"uploaded-pdf\"}") };
            using var body = JsonDocument.Parse(await request.Content!.ReadAsStringAsync(ct)); Messages.Add(body.RootElement.Clone());
            return new(HttpStatusCode.OK) { Content = new StringContent("{\"messages\":[{\"id\":\"wamid.reply\"}]}") };
        }
    }
}

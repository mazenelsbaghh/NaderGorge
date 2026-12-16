using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using NaderGorge.Application.Common;
using NaderGorge.Application.Features.LiveSupport.Dtos;
using NaderGorge.Application.Features.LiveSupport.Interfaces;
using NaderGorge.Application.Features.LiveSupport.Services;
using NaderGorge.Domain.Entities;
using NaderGorge.Domain.Entities.LiveSupport;
using NaderGorge.Domain.Enums;
using NaderGorge.Infrastructure.Data;
using NaderGorge.Infrastructure.Services;
using NaderGorge.Integration.Tests.AdminAI;

namespace NaderGorge.Integration.Tests.LiveSupport;

public sealed class WhatsAppArchivedHistoryPostgresTests
{
    [Fact]
    public async Task Repaired_tab_reads_same_number_history_without_moving_records_or_exposing_other_receiving_numbers()
    {
        await using var fixture = await PostgresAdminAIFixture.CreateAsync();
        await using var db = fixture.CreateDbContext(); await db.Database.MigrateAsync();
        var admin = new User { FullName = "أدمن اختبار", PhoneNumber = "01011111111", PasswordHash = "test" };
        var archived = Account(admin, "Archived", "201011111111");
        var current = Account(admin, "Connected", archived.PhoneNumber);
        var foreign = Account(admin, "Archived", "201022222222");
        var activeDuplicate = Account(admin, "Connected", archived.PhoneNumber);
        var unpaired = Account(admin, "Created", null);
        db.AddRange(admin, archived, current, foreign, activeDuplicate, unpaired);
        var now = DateTimeOffset.FromUnixTimeSeconds(DateTimeOffset.UtcNow.ToUnixTimeSeconds()).UtcDateTime;
        AddChat(db, archived, new("201099999999", "قديم لنفس العميل", now));
        var fresh = AddChat(db, current, new("201099999999", "حالي لنفس العميل", now.AddMinutes(-1)));
        var oldOnly = AddChat(db, archived, new("201088888888", "عميل قديم فقط", now.AddDays(-1)));
        var unrelated = AddChat(db, foreign, new("201099999999", "سجل رقم آخر", now.AddDays(1)));
        AddChat(db, activeDuplicate, new("201099999999", "تاب آخر نشط", now.AddDays(2)));
        var oldBinding = db.ChangeTracker.Entries<LiveSupportWhatsAppBinding>().Single(entry => entry.Entity.ConversationId != fresh.Id &&
            entry.Entity.AccountId == archived.Id && entry.Entity.WhatsAppUserId == "201099999999").Entity;
        oldBinding.DisplayName = "اسم محفوظ سابقًا"; oldBinding.Username = "History_Alias";
        db.ChangeTracker.Entries<LiveSupportWhatsAppBinding>().Single(entry => entry.Entity.ConversationId == oldOnly.Id).Entity.DisplayName = "عميل واتساب";
        await db.SaveChangesAsync();
        var originalBindings = await db.LiveSupportWhatsAppBindings.AsNoTracking().ToDictionaryAsync(row => row.Id, row => row.AccountId);
        var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?> {
            ["Baileys:BaseUrl"] = "https://unused.test", ["Baileys:ApiKey"] = "test" }).Build();
        var accounts = new BaileysAccountService(db, new BaileysWhatsAppClient(new HttpClient(), config));
        var chats = await accounts.ChatsAsync(new(current.Id, null), default);
        Assert.Equal(2, chats.Items.Count);
        Assert.Equal(fresh.Id, chats.Items[0].ConversationId);
        Assert.Equal(now, chats.Items[0].LastMessageAt);
        Assert.Equal("قديم لنفس العميل", chats.Items[0].Preview);
        Assert.False(chats.Items[0].IsArchivedHistory);
        Assert.True(chats.Items[1].IsArchivedHistory);
        Assert.Equal("201088888888", chats.Items[1].DisplayName);
        Assert.Equal(fresh.Id, Assert.Single((await accounts.ChatsAsync(new(current.Id, "قديم لنفس العميل"), default)).Items).ConversationId);
        Assert.Equal("حالي لنفس العميل", Assert.Single((await accounts.ChatsAsync(new(current.Id, "حالي لنفس العميل"), default)).Items).Preview);
        Assert.Equal(fresh.Id, Assert.Single((await accounts.ChatsAsync(new(current.Id, "اسم محفوظ سابقًا"), default)).Items).ConversationId);
        Assert.Equal(fresh.Id, Assert.Single((await accounts.ChatsAsync(new(current.Id, "@hIsToRy_AlIaS"), default)).Items).ConversationId);
        Assert.Equal(fresh.Id, Assert.Single((await accounts.ChatsAsync(new(current.Id, "+20 109-999-9999"), default)).Items).ConversationId);
        Assert.Empty((await accounts.ChatsAsync(new(current.Id, "سجل رقم آخر"), default)).Items);
        Assert.Equal(oldOnly.Id, Assert.Single((await accounts.ChatsAsync(new(current.Id, "201088888888"), default)).Items).ConversationId);
        Assert.Empty((await accounts.ChatsAsync(new(unpaired.Id, null), default)).Items);
        var live = new LiveSupportService(db, new EnabledSettings());
        var page = await live.GetStaffWhatsAppThreadAsync(new(admin.Id, true, fresh.Id, 1, null, current.Id), default);
        Assert.Equal("قديم لنفس العميل", Assert.Single(page.Items).Content); Assert.NotNull(page.NextCursor);
        var older = await live.GetStaffWhatsAppThreadAsync(new(admin.Id, true, fresh.Id, 1, page.NextCursor, current.Id), default);
        Assert.Equal("حالي لنفس العميل", Assert.Single(older.Items).Content); Assert.Null(older.NextCursor);
        var saved = await live.GetStaffWhatsAppThreadAsync(new(admin.Id, true, oldOnly.Id, 50, null, current.Id), default);
        Assert.Equal("عميل قديم فقط", Assert.Single(saved.Items).Content);
        Assert.Equal("NOT_FOUND", (await Assert.ThrowsAsync<LiveSupportException>(() =>
            live.GetStaffWhatsAppThreadAsync(new(admin.Id, true, unrelated.Id, 50, null, current.Id), default))).Code);
        Assert.Equal(LiveSupportErrorCodes.Forbidden, (await Assert.ThrowsAsync<LiveSupportException>(() =>
            live.GetStaffWhatsAppThreadAsync(new(admin.Id, false, fresh.Id, 50, null, current.Id), default))).Code);
        Assert.Equal("NOT_FOUND", (await Assert.ThrowsAsync<LiveSupportException>(() =>
            live.SendAdminWhatsAppMessageAsync(admin.Id, true, new(current.Id, oldOnly.Id, "do-not-send-old", "اختبار"), default))).Code);
        Assert.Equal(5, await db.LiveSupportMessages.CountAsync());
        Assert.All(await db.LiveSupportMessages.ToListAsync(), message => Assert.Null(message.ReadAt));
        Assert.Equal(originalBindings.OrderBy(row => row.Key),
            (await db.LiveSupportWhatsAppBindings.AsNoTracking().ToDictionaryAsync(row => row.Id, row => row.AccountId)).OrderBy(row => row.Key));
        Assert.Empty(await db.LiveSupportQueueEntries.ToListAsync());
        Assert.Equal("Archived", (await db.LiveSupportWhatsAppAccounts.AsNoTracking().SingleAsync(row => row.Id == archived.Id)).Status);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("201033333333")]
    public async Task An_unverified_or_different_receiving_number_cannot_inherit_archived_chats(string? pinnedNumber)
    {
        await using var fixture = await PostgresAdminAIFixture.CreateAsync();
        await using var db = fixture.CreateDbContext(); await db.Database.MigrateAsync();
        var admin = new User { FullName = "أدمن اختبار", PhoneNumber = "01011111111", PasswordHash = "test" };
        var archived = Account(admin, "Archived", "201011111111");
        var current = Account(admin, "Connected", pinnedNumber); current.Name = archived.Name;
        db.AddRange(admin, archived, current);
        AddChat(db, archived, new("201099999999", "سجل لا يخص الرقم المختار", DateTime.UtcNow));
        await db.SaveChangesAsync();
        var config = new ConfigurationBuilder().Build();
        var accounts = new BaileysAccountService(db, new BaileysWhatsAppClient(new HttpClient(), config));
        Assert.Empty((await accounts.ChatsAsync(new(current.Id, null), default)).Items);
    }

    private static LiveSupportWhatsAppAccount Account(User admin, string status, string? phone) => new() {
        CreatedByUserId = admin.Id, Name = "313", InstanceName = "massar-support-" + Guid.NewGuid().ToString("N"),
        Status = status, PhoneNumber = phone, IsEnabled = status != "Archived", ManualOnly = true, Version = 1 };

    private sealed record SavedContact(string Phone, string Text, DateTime SentAt);

    private static LiveSupportConversation AddChat(AppDbContext db, LiveSupportWhatsAppAccount account, SavedContact contact)
    {
        var guest = new LiveSupportGuestSession { DisplayName = contact.Text, PhoneNumber = contact.Phone,
            SecurityStampHash = Guid.NewGuid().ToString("N"), CreatedIpHash = new string('b', 64), ExpiresAt = DateTime.UtcNow.AddDays(1) };
        var conversation = new LiveSupportConversation { GuestSessionId = guest.Id, ParticipantType = LiveSupportParticipantType.Guest,
            Status = LiveSupportConversationStatus.Closed, LastMessageAt = contact.SentAt, Version = 1 };
        var message = new LiveSupportMessage { ConversationId = conversation.Id, SenderType = LiveSupportSenderType.Guest,
            SenderGuestSessionId = guest.Id, Type = LiveSupportMessageType.Text, Content = contact.Text, SentAt = contact.SentAt,
            ClientMessageId = Guid.NewGuid().ToString("N") };
        db.AddRange(guest, conversation, message, new LiveSupportWhatsAppMessage { ConversationId = conversation.Id,
            LiveSupportMessageId = message.Id, Direction = "Inbound", Status = "Received", MessageType = "text", Version = 1 },
            new LiveSupportWhatsAppBinding { AccountId = account.Id, ConversationId = conversation.Id, GuestSessionId = guest.Id,
                WhatsAppUserId = contact.Phone, PhoneNumber = contact.Phone, DisplayName = contact.Text, LastInboundAt = contact.SentAt, Version = 1 });
        return conversation;
    }

    private sealed class EnabledSettings : ICachedPlatformSettingsReader
    {
        public Task<CachedPlatformSettings> GetAsync(CancellationToken ct) => Task.FromResult(CachedPlatformSettings.Default with { LiveSupportEnabled = true });
        public void Invalidate() { }
    }
}

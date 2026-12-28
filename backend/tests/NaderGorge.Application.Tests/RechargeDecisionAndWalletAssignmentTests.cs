using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using NaderGorge.Application.Features.Admin.Recharge;
using NaderGorge.Application.Features.Admin.Wallets;
using NaderGorge.Application.Features.Student.Recharge;
using NaderGorge.Application.Services;
using NaderGorge.Domain.Entities;
using NaderGorge.Domain.Enums;

namespace NaderGorge.Application.Tests;

public sealed class RechargeDecisionAndWalletAssignmentTests
{
    [Fact]
    public async Task Student_cancels_pending_request_and_admin_can_see_the_reason()
    {
        await using var db = TestAppDbContextFactory.Create();
        var user = await TestAppDbContextFactory.SeedUserAsync(db, "Student", "01000000021");
        var wallet = Wallet("01010000021");
        var pending = PendingRequest(user, wallet, 100m);
        db.AddRange(wallet, pending);
        await db.SaveChangesAsync();

        var cancelled = await new CancelRechargeRequestCommandHandler(db).Handle(
            new CancelRechargeRequestCommand(user.Id, pending.Id, "أنشأت الطلب بالخطأ"), CancellationToken.None);
        var adminRequests = await new GetAdminRechargeRequestsQueryHandler(db).Handle(
            new GetAdminRechargeRequestsQuery(RechargeRequestStatus.Cancelled), CancellationToken.None);

        Assert.True(cancelled.Success);
        Assert.Equal(RechargeRequestStatus.Cancelled, pending.Status);
        Assert.Null(pending.ReservationExpiresAt);
        Assert.Equal("أنشأت الطلب بالخطأ", Assert.Single(adminRequests.Data!).RejectionReason);
    }

    [Fact]
    public async Task Pending_request_stays_open_for_two_days_then_expires()
    {
        await using var db = TestAppDbContextFactory.Create();
        var user = await TestAppDbContextFactory.SeedUserAsync(db, "Student", "01000000000");
        var wallet = Wallet("01010000000");
        var withinWindow = PendingRequest(user, wallet, 50m);
        withinWindow.CreatedAt = DateTime.UtcNow.AddHours(-25);
        var outsideWindow = PendingRequest(user, wallet, 60m);
        outsideWindow.CreatedAt = DateTime.UtcNow.AddHours(-49);
        db.AddRange(wallet, withinWindow, outsideWindow);
        await db.SaveChangesAsync();

        await RechargeRequestExpiryService.ResolveExpiredPendingRequests(db, CancellationToken.None);

        Assert.Equal(RechargeRequestStatus.Pending, withinWindow.Status);
        Assert.Equal(RechargeRequestStatus.Rejected, outsideWindow.Status);
        Assert.Equal(RechargeRequestExpiryService.AutoRejectionReason, outsideWindow.RejectionReason);
    }

    [Fact]
    public async Task Expired_wallet_reservation_without_proof_does_not_block_new_request_20260806()
    {
        await using var db = TestAppDbContextFactory.Create();
        var user = await TestAppDbContextFactory.SeedUserAsync(db, "Student", "01000000040");
        var teacher = await SeedRechargeTeacherAsync(db, "01100000040");
        var wallet = Wallet("01010000040");
        var expiredReservation = PendingRequest(user, wallet, 75m, teacher.Id);
        expiredReservation.ReservationExpiresAt = DateTime.UtcNow.AddMinutes(-1);
        db.AddRange(wallet, expiredReservation);
        await db.SaveChangesAsync();

        var initiated = await new InitiateRechargeCommandHandler(db)
            .Handle(new InitiateRechargeCommand(user.Id, 150m, teacher.Id), CancellationToken.None);

        Assert.True(initiated.Success);
        Assert.Equal(RechargeRequestStatus.Expired, expiredReservation.Status);
        Assert.Equal(RechargeRequestExpiryService.ReservationExpiredReason, expiredReservation.RejectionReason);
        Assert.Null(expiredReservation.ReservationExpiresAt);
        Assert.Single(await db.RechargeRequests.Where(item => item.Status == RechargeRequestStatus.Pending).ToListAsync());
    }

    [Fact]
    public async Task Initiate_rejects_a_second_request_while_one_is_pending()
    {
        await using var db = TestAppDbContextFactory.Create();
        var user = await TestAppDbContextFactory.SeedUserAsync(db, "Student", "01000000001");
        var teacher = await SeedRechargeTeacherAsync(db, "01100000001");
        var wallet = Wallet("01010000001");
        var pending = PendingRequest(user, wallet, 100m, teacher.Id);
        db.AddRange(wallet, pending);
        await db.SaveChangesAsync();

        var result = await new InitiateRechargeCommandHandler(db)
            .Handle(new InitiateRechargeCommand(user.Id, 150m, teacher.Id), CancellationToken.None);

        Assert.False(result.Success);
        Assert.Contains("طلب شحن معلق", result.Message);
        Assert.Equal(100m, pending.Amount);
        Assert.Equal(1, await db.RechargeRequests.CountAsync());
    }

    [Fact]
    public async Task Initiate_allows_a_new_request_after_the_student_cancels_the_pending_one()
    {
        await using var db = TestAppDbContextFactory.Create();
        var user = await TestAppDbContextFactory.SeedUserAsync(db, "Student", "01000000011");
        var teacher = await SeedRechargeTeacherAsync(db, "01100000011");
        var wallet = Wallet("01010000011");
        var pending = PendingRequest(user, wallet, 100m, teacher.Id);
        db.AddRange(wallet, pending);
        await db.SaveChangesAsync();

        var cancelled = await new CancelRechargeRequestCommandHandler(db).Handle(
            new CancelRechargeRequestCommand(user.Id, pending.Id, "ألغاه الطالب لإنشاء طلب جديد"),
            CancellationToken.None);

        var result = await new InitiateRechargeCommandHandler(db)
            .Handle(new InitiateRechargeCommand(user.Id, 150m, teacher.Id), CancellationToken.None);

        Assert.True(cancelled.Success);
        Assert.True(result.Success);
        Assert.Equal(RechargeRequestStatus.Cancelled, pending.Status);
        Assert.Equal(2, await db.RechargeRequests.CountAsync());
        Assert.Single(await db.RechargeRequests.Where(item => item.Status == RechargeRequestStatus.Pending).ToListAsync());
    }

    [Fact]
    public async Task Initiate_shows_the_configured_message_when_all_active_wallets_are_temporarily_paused()
    {
        await using var db = TestAppDbContextFactory.Create();
        var user = await TestAppDbContextFactory.SeedUserAsync(db, "Paused Student", "01000000041");
        var teacher = await SeedRechargeTeacherAsync(db, "01100000041");
        var wallet = Wallet("01010000041");
        wallet.IsRechargePaused = true;
        wallet.RechargePauseMessage = "التحويل متوقف مؤقتًا لحين تفعيل الرقم الجديد.";
        wallet.RechargeResumeAt = DateTime.UtcNow.AddHours(24);
        db.DigitalWallets.Add(wallet);
        await db.SaveChangesAsync();

        var result = await new InitiateRechargeCommandHandler(db)
            .Handle(new InitiateRechargeCommand(user.Id, 150m, teacher.Id), CancellationToken.None);

        Assert.False(result.Success);
        Assert.Equal(wallet.RechargePauseMessage, result.Message);
        Assert.Contains("RECHARGE_TEMPORARILY_PAUSED", result.Errors!);
        Assert.Empty(await db.RechargeRequests.ToListAsync());
    }

    [Fact]
    public async Task Initiate_automatically_uses_a_paused_wallet_after_its_resume_time()
    {
        await using var db = TestAppDbContextFactory.Create();
        var user = await TestAppDbContextFactory.SeedUserAsync(db, "Resumed Student", "01000000042");
        var teacher = await SeedRechargeTeacherAsync(db, "01100000042");
        var wallet = Wallet("01010000042");
        wallet.IsRechargePaused = true;
        wallet.RechargePauseMessage = "توقف مؤقت";
        wallet.RechargeResumeAt = DateTime.UtcNow.AddMinutes(-1);
        db.DigitalWallets.Add(wallet);
        await db.SaveChangesAsync();

        var result = await new InitiateRechargeCommandHandler(db)
            .Handle(new InitiateRechargeCommand(user.Id, 150m, teacher.Id), CancellationToken.None);

        Assert.True(result.Success);
        Assert.Equal(wallet.Id, (await db.RechargeRequests.SingleAsync()).WalletId);
    }

    [Fact]
    public async Task Student_history_hides_an_inactive_wallet_phone_number()
    {
        await using var db = TestAppDbContextFactory.Create();
        var user = await TestAppDbContextFactory.SeedUserAsync(db, "Student", "01000000012");
        var wallet = Wallet("01010000012");
        wallet.IsActive = false;
        db.AddRange(wallet, PendingRequest(user, wallet, 100m));
        await db.SaveChangesAsync();

        var result = await new GetMyRechargeRequestsQueryHandler(db)
            .Handle(new GetMyRechargeRequestsQuery(user.Id), CancellationToken.None);

        Assert.True(result.Success);
        Assert.Equal(string.Empty, Assert.Single(result.Data!).WalletPhoneNumber);
    }

    [Fact]
    public async Task Reconciliation_matches_one_exact_sms_using_the_latest_request_update()
    {
        await using var db = TestAppDbContextFactory.Create();
        var user = await TestAppDbContextFactory.SeedUserAsync(db, "Student", "01000000013");
        var teacher = await SeedRechargeTeacherAsync(db, "01100000013");
        var wallet = Wallet("01010000013");
        var pending = PendingRequest(user, wallet, 200m, teacher.Id);
        pending.CreatedAt = DateTime.UtcNow.AddHours(-20);
        pending.SenderPhoneNumber = "01099999991";
        pending.ScreenshotUrl = "/proof.webp";
        db.AddRange(wallet, pending);
        await db.SaveChangesAsync();
        pending.UpdatedAt = DateTime.UtcNow;
        var sms = new IncomingSmsLog
        {
            WalletId = wallet.Id,
            Wallet = wallet,
            Sender = "VodafoneCash",
            Body = "تم استلام مبلغ 200 ج.م من 01099999991",
            ReceivedAt = pending.UpdatedAt.Value.AddMinutes(5),
            ParsedAmount = 200m,
            ParsedSenderPhone = "01099999991",
            DeduplicationHash = Guid.NewGuid().ToString("N")
        };
        db.IncomingSmsLogs.Add(sms);
        await db.SaveChangesAsync();

        var matcher = new RechargeAutoMatchingService(
            db,
            new BalanceService(db, NullLogger<BalanceService>.Instance),
            NullLogger<RechargeAutoMatchingService>.Instance);
        var matched = await matcher.ReconcilePendingAsync(CancellationToken.None);

        Assert.Equal(1, matched);
        Assert.Equal(RechargeRequestStatus.Matched, pending.Status);
        Assert.True(sms.IsMatched);
        var allocation = await db.PromotionalBalanceAllocations.SingleAsync();
        Assert.Equal(teacher.Id, allocation.TeacherId);
        Assert.Equal(200m, allocation.AvailableAmount);
        Assert.Equal(pending.Id, (await db.GiftIssuances.SingleAsync()).RequestId);
    }

    [Fact]
    public async Task Reconciliation_uses_the_wallet_that_actually_received_the_unique_transfer_20260806()
    {
        await using var db = TestAppDbContextFactory.Create();
        var user = await TestAppDbContextFactory.SeedUserAsync(db, "Student", "01000000041");
        var teacher = await SeedRechargeTeacherAsync(db, "01100000041");
        var assignedWallet = Wallet("01010000041");
        var receivingWallet = Wallet("01010000042");
        var pending = PendingRequest(user, assignedWallet, 490m, teacher.Id);
        pending.SenderPhoneNumber = "01007216716";
        pending.ScreenshotUrl = "/proof.webp";
        pending.UpdatedAt = DateTime.UtcNow;
        var sms = new IncomingSmsLog
        {
            WalletId = receivingWallet.Id,
            Wallet = receivingWallet,
            Sender = "VodafoneCash",
            Body = "تم استلام مبلغ 490 ج.م من 01007216716",
            ReceivedAt = pending.UpdatedAt.Value.AddSeconds(-30),
            ParsedAmount = 490m,
            ParsedSenderPhone = "01007216716",
            DeduplicationHash = Guid.NewGuid().ToString("N")
        };
        db.AddRange(assignedWallet, receivingWallet, pending, sms);
        await db.SaveChangesAsync();

        var matcher = new RechargeAutoMatchingService(
            db,
            new BalanceService(db, NullLogger<BalanceService>.Instance),
            NullLogger<RechargeAutoMatchingService>.Instance);

        var matched = await matcher.ReconcilePendingAsync(CancellationToken.None);

        Assert.Equal(1, matched);
        Assert.Equal(RechargeRequestStatus.Matched, pending.Status);
        Assert.Equal(receivingWallet.Id, pending.WalletId);
        Assert.True(sms.IsMatched);
        Assert.Equal(0m, assignedWallet.CurrentBalance);
        Assert.Equal(490m, receivingWallet.CurrentBalance);
    }

    [Fact]
    public async Task Reconciliation_leaves_multiple_cross_wallet_exact_transfers_for_manual_review()
    {
        await using var db = TestAppDbContextFactory.Create();
        var user = await TestAppDbContextFactory.SeedUserAsync(db, "Student", "01000000042");
        var teacher = await SeedRechargeTeacherAsync(db, "01100000042");
        var assignedWallet = Wallet("01010000043");
        var otherWallet = Wallet("01010000044");
        var pending = PendingRequest(user, assignedWallet, 180m, teacher.Id);
        pending.SenderPhoneNumber = "01110331934";
        pending.ScreenshotUrl = "/proof.webp";
        pending.UpdatedAt = DateTime.UtcNow;
        var messages = new[] { assignedWallet, otherWallet }.Select((wallet, index) => new IncomingSmsLog
        {
            WalletId = wallet.Id,
            Wallet = wallet,
            Sender = "VodafoneCash",
            Body = "تم استلام مبلغ 180 ج.م من 01110331934",
            ReceivedAt = pending.UpdatedAt.Value.AddMinutes(index),
            ParsedAmount = 180m,
            ParsedSenderPhone = "01110331934",
            DeduplicationHash = Guid.NewGuid().ToString("N")
        }).ToArray();
        db.AddRange(assignedWallet, otherWallet, pending);
        db.IncomingSmsLogs.AddRange(messages);
        await db.SaveChangesAsync();

        var matcher = new RechargeAutoMatchingService(
            db,
            new BalanceService(db, NullLogger<BalanceService>.Instance),
            NullLogger<RechargeAutoMatchingService>.Instance);

        var matched = await matcher.ReconcilePendingAsync(CancellationToken.None);

        Assert.Equal(0, matched);
        Assert.Equal(RechargeRequestStatus.Pending, pending.Status);
        Assert.Equal(assignedWallet.Id, pending.WalletId);
        Assert.All(messages, message => Assert.False(message.IsMatched));
        Assert.Empty(await db.PromotionalBalanceAllocations.ToListAsync());
    }

    [Fact]
    public async Task Reconciliation_does_not_credit_when_two_students_claim_the_same_transfer()
    {
        await using var db = TestAppDbContextFactory.Create();
        var firstStudent = await TestAppDbContextFactory.SeedUserAsync(db, "Student", "01000000051");
        var secondStudent = await TestAppDbContextFactory.SeedUserAsync(db, "Student", "01000000052");
        var teacher = await SeedRechargeTeacherAsync(db, "01100000051");
        var firstWallet = Wallet("01010000051");
        var receivingWallet = Wallet("01010000052");
        var firstRequest = PendingRequest(firstStudent, firstWallet, 490m, teacher.Id);
        var secondRequest = PendingRequest(secondStudent, receivingWallet, 490m, teacher.Id);
        firstRequest.SenderPhoneNumber = "01013677402";
        secondRequest.SenderPhoneNumber = "01013677402";
        firstRequest.ScreenshotUrl = "/first-proof.webp";
        secondRequest.ScreenshotUrl = "/second-proof.webp";
        firstRequest.UpdatedAt = DateTime.UtcNow;
        secondRequest.UpdatedAt = firstRequest.UpdatedAt.Value.AddMinutes(1);
        var sms = new IncomingSmsLog
        {
            WalletId = receivingWallet.Id,
            Wallet = receivingWallet,
            Sender = "VodafoneCash",
            Body = "تم استلام مبلغ 490 ج.م من 01013677402",
            ReceivedAt = firstRequest.UpdatedAt.Value.AddMinutes(2),
            ParsedAmount = 490m,
            ParsedSenderPhone = "01013677402",
            DeduplicationHash = Guid.NewGuid().ToString("N")
        };
        db.AddRange(firstWallet, receivingWallet, firstRequest, secondRequest, sms);
        await db.SaveChangesAsync();

        var matcher = new RechargeAutoMatchingService(
            db,
            new BalanceService(db, NullLogger<BalanceService>.Instance),
            NullLogger<RechargeAutoMatchingService>.Instance);

        var matched = await matcher.ReconcilePendingAsync(CancellationToken.None);

        Assert.Equal(0, matched);
        Assert.Equal(RechargeRequestStatus.Pending, firstRequest.Status);
        Assert.Equal(RechargeRequestStatus.Pending, secondRequest.Status);
        Assert.False(sms.IsMatched);
        Assert.Empty(await db.PromotionalBalanceAllocations.ToListAsync());
    }

    [Fact]
    public async Task Initiate_does_not_move_an_existing_pending_request_to_another_wallet()
    {
        await using var db = TestAppDbContextFactory.Create();
        var user = await TestAppDbContextFactory.SeedUserAsync(db, "Student", "01000000002");
        var teacher = await SeedRechargeTeacherAsync(db, "01100000002");
        var firstWallet = Wallet("01010000002", dailyLimit: 100m);
        var secondWallet = Wallet("01010000003", dailyLimit: 1_000m);
        var pending = PendingRequest(user, firstWallet, 50m, teacher.Id);
        var consumed = new RechargeRequest
        {
            UserId = user.Id,
            User = user,
            WalletId = firstWallet.Id,
            Wallet = firstWallet,
            Amount = 80m,
            TeacherId = teacher.Id,
            Status = RechargeRequestStatus.Approved,
            SenderPhoneNumber = "01099999999",
            ScreenshotUrl = "/proof.webp"
        };
        db.AddRange(firstWallet, secondWallet, pending, consumed);
        await db.SaveChangesAsync();

        var result = await new InitiateRechargeCommandHandler(db)
            .Handle(new InitiateRechargeCommand(user.Id, 50m, teacher.Id), CancellationToken.None);

        Assert.False(result.Success);
        Assert.Equal(firstWallet.Id, pending.WalletId);
        Assert.Equal(1, await db.RechargeRequests.CountAsync(request => request.Status == RechargeRequestStatus.Pending));
    }

    [Theory]
    [InlineData("01012345678", "01012345699", 9)]
    [InlineData("99123456780", "00123456789", 8)]
    [InlineData("01012345678", "01598765432", 2)]
    public void Phone_similarity_uses_eight_or_more_contiguous_digits_anywhere(
        string submitted,
        string received,
        int expectedLongestSequence)
    {
        Assert.Equal(expectedLongestSequence, RechargePhoneSimilarity.LongestCommonDigitSequence(submitted, received));
        Assert.Equal(expectedLongestSequence >= 8, RechargePhoneSimilarity.RequiresConfirmation(submitted, received));
    }

    [Fact]
    public async Task Reconciliation_requests_confirmation_for_one_middle_digit_mismatch_without_crediting_balance()
    {
        await using var db = TestAppDbContextFactory.Create();
        var user = await TestAppDbContextFactory.SeedUserAsync(db, "Student", "01000000031");
        var teacher = await SeedRechargeTeacherAsync(db, "01100000031");
        var wallet = Wallet("01010000031");
        var pending = PendingRequest(user, wallet, 200m, teacher.Id);
        pending.SenderPhoneNumber = "01091234567";
        pending.OriginalSenderPhoneNumber = pending.SenderPhoneNumber;
        pending.ScreenshotUrl = "/proof.webp";
        var sms = new IncomingSmsLog
        {
            WalletId = wallet.Id,
            Wallet = wallet,
            Sender = "VodafoneCash",
            Body = "تم استلام مبلغ 200 ج.م",
            ReceivedAt = DateTime.UtcNow,
            ParsedAmount = 200m,
            ParsedSenderPhone = "01092234567",
            DeduplicationHash = Guid.NewGuid().ToString("N")
        };
        db.AddRange(wallet, pending, sms);
        await db.SaveChangesAsync();

        var matcher = new RechargeAutoMatchingService(
            db,
            new BalanceService(db, NullLogger<BalanceService>.Instance),
            NullLogger<RechargeAutoMatchingService>.Instance);
        var matched = await matcher.ReconcilePendingAsync(CancellationToken.None);

        Assert.Equal(0, matched);
        Assert.Equal(RechargeRequestStatus.Pending, pending.Status);
        Assert.True(pending.RequiresSenderPhoneConfirmation);
        Assert.False(sms.IsMatched);
        Assert.Empty(await db.PromotionalBalanceAllocations.ToListAsync());
    }

    [Fact]
    public async Task Rejected_request_can_be_approved_on_the_wallet_that_received_the_transfer()
    {
        await using var db = TestAppDbContextFactory.Create();
        var student = await TestAppDbContextFactory.SeedUserAsync(db, "Student", "01000000003");
        var admin = await TestAppDbContextFactory.SeedUserAsync(db, "Admin", "01000000004");
        var teacher = await SeedRechargeTeacherAsync(db, "01100000003");
        var originalWallet = Wallet("01010000004");
        var receivingWallet = Wallet("01010000005");
        var recharge = PendingRequest(student, originalWallet, 200m, teacher.Id);
        recharge.Status = RechargeRequestStatus.Rejected;
        recharge.SenderPhoneNumber = "01088888888";
        recharge.ScreenshotUrl = "/proof.webp";
        recharge.RejectionReason = "صورة غير واضحة";
        db.AddRange(originalWallet, receivingWallet, recharge);
        await db.SaveChangesAsync();

        var handler = new ResolveRechargeRequestCommandHandler(
            db,
            new BalanceService(db, NullLogger<BalanceService>.Instance));
        var result = await handler.Handle(
            new ResolveRechargeRequestCommand(recharge.Id, true, admin.Id, WalletId: receivingWallet.Id),
            CancellationToken.None);

        Assert.True(result.Success);
        Assert.Equal(RechargeRequestStatus.Approved, recharge.Status);
        Assert.Equal(receivingWallet.Id, recharge.WalletId);
        Assert.Null(recharge.RejectionReason);
        var allocation = await db.PromotionalBalanceAllocations.SingleAsync();
        Assert.Equal(teacher.Id, allocation.TeacherId);
        Assert.Equal(200m, allocation.AvailableAmount);
    }

    [Fact]
    public async Task Pending_request_without_evidence_can_be_rejected_with_a_reason()
    {
        await using var db = TestAppDbContextFactory.Create();
        var student = await TestAppDbContextFactory.SeedUserAsync(db, "Student", "01000000103");
        var admin = await TestAppDbContextFactory.SeedUserAsync(db, "Admin", "01000000104");
        var wallet = Wallet("01010000104");
        var recharge = PendingRequest(student, wallet, 200m);
        recharge.SenderPhoneNumber = string.Empty;
        recharge.ScreenshotUrl = null;
        db.AddRange(wallet, recharge);
        await db.SaveChangesAsync();

        var handler = new ResolveRechargeRequestCommandHandler(
            db,
            new BalanceService(db, NullLogger<BalanceService>.Instance));
        var result = await handler.Handle(
            new ResolveRechargeRequestCommand(recharge.Id, false, admin.Id, "لم يتم رفع إثبات التحويل"),
            CancellationToken.None);

        Assert.True(result.Success);
        Assert.Equal(RechargeRequestStatus.Rejected, recharge.Status);
        Assert.Equal("لم يتم رفع إثبات التحويل", recharge.RejectionReason);
    }

    [Fact]
    public async Task Admin_cannot_approve_a_legacy_general_recharge()
    {
        await using var db = TestAppDbContextFactory.Create();
        var student = await TestAppDbContextFactory.SeedUserAsync(db, "Student", "01000000113");
        var admin = await TestAppDbContextFactory.SeedUserAsync(db, "Admin", "01000000114");
        var wallet = Wallet("01010000114");
        var recharge = PendingRequest(student, wallet, 200m);
        recharge.SenderPhoneNumber = "01088888888";
        recharge.ScreenshotUrl = "/proof.webp";
        db.AddRange(wallet, recharge);
        await db.SaveChangesAsync();

        var handler = new ResolveRechargeRequestCommandHandler(
            db,
            new BalanceService(db, NullLogger<BalanceService>.Instance));
        var response = await handler.Handle(
            new ResolveRechargeRequestCommand(recharge.Id, true, admin.Id),
            CancellationToken.None);

        Assert.False(response.Success);
        Assert.Contains("لا يمكن قبول طلب شحن عام", response.Message);
        Assert.Equal(RechargeRequestStatus.Pending, recharge.Status);
    }

    [Fact]
    public async Task Expired_request_without_evidence_can_be_rejected_by_admin()
    {
        await using var db = TestAppDbContextFactory.Create();
        var student = await TestAppDbContextFactory.SeedUserAsync(db, "Student", "01000000113");
        var admin = await TestAppDbContextFactory.SeedUserAsync(db, "Admin", "01000000114");
        var wallet = Wallet("01010000114");
        var recharge = PendingRequest(student, wallet, 200m);
        recharge.Status = RechargeRequestStatus.Expired;
        recharge.ReservationExpiresAt = null;
        recharge.RejectionReason = RechargeRequestExpiryService.ReservationExpiredReason;
        db.AddRange(wallet, recharge);
        await db.SaveChangesAsync();

        var handler = new ResolveRechargeRequestCommandHandler(
            db,
            new BalanceService(db, NullLogger<BalanceService>.Instance));
        var result = await handler.Handle(
            new ResolveRechargeRequestCommand(recharge.Id, false, admin.Id, "لم يتم رفع إثبات التحويل"),
            CancellationToken.None);

        Assert.True(result.Success);
        Assert.Equal(RechargeRequestStatus.Rejected, recharge.Status);
        Assert.Equal("لم يتم رفع إثبات التحويل", recharge.RejectionReason);
        Assert.Equal(admin.Id, recharge.ResolvedByUserId);
    }

    [Fact]
    public async Task Pending_request_without_evidence_cannot_be_approved_without_linked_sms()
    {
        await using var db = TestAppDbContextFactory.Create();
        var student = await TestAppDbContextFactory.SeedUserAsync(db, "Student", "01000000105");
        var admin = await TestAppDbContextFactory.SeedUserAsync(db, "Admin", "01000000106");
        var wallet = Wallet("01010000106");
        var recharge = PendingRequest(student, wallet, 200m);
        recharge.SenderPhoneNumber = string.Empty;
        recharge.ScreenshotUrl = null;
        db.AddRange(wallet, recharge);
        await db.SaveChangesAsync();

        var handler = new ResolveRechargeRequestCommandHandler(
            db,
            new BalanceService(db, NullLogger<BalanceService>.Instance));
        var result = await handler.Handle(
            new ResolveRechargeRequestCommand(recharge.Id, true, admin.Id, WalletId: wallet.Id),
            CancellationToken.None);

        Assert.False(result.Success);
        Assert.Equal(RechargeRequestStatus.Pending, recharge.Status);
        Assert.Empty(await db.BalanceTransactions.ToListAsync());
    }

    [Fact]
    public async Task Linking_an_ingested_sms_does_not_count_the_physical_wallet_transfer_twice()
    {
        await using var db = TestAppDbContextFactory.Create();
        var student = await TestAppDbContextFactory.SeedUserAsync(db, "SMS Student", "01000000125");
        var admin = await TestAppDbContextFactory.SeedUserAsync(db, "SMS Admin", "01000000126");
        var teacher = await SeedRechargeTeacherAsync(db, "01100000125");
        var wallet = Wallet("01010000126");
        wallet.CurrentBalance = 1_350m;
        var recharge = PendingRequest(student, wallet, 1_350m, teacher.Id);
        recharge.SenderPhoneNumber = "01002778552";
        var sms = new IncomingSmsLog
        {
            Wallet = wallet,
            WalletId = wallet.Id,
            Sender = "VF-Cash",
            Body = "تم استلام مبلغ 1350 جنيه من 01002778552 رقم العملية 022440000001",
            ReceivedAt = DateTime.UtcNow,
            DeduplicationHash = Guid.NewGuid().ToString("N"),
            ParsedAmount = 1_350m,
            ParsedSenderPhone = "01002778552",
            TransferReference = "022440000001"
        };
        db.AddRange(wallet, recharge, sms);
        await db.SaveChangesAsync();

        var result = await new ResolveRechargeRequestCommandHandler(
            db, new BalanceService(db, NullLogger<BalanceService>.Instance)).Handle(
                new ResolveRechargeRequestCommand(recharge.Id, true, admin.Id, SmsLogId: sms.Id, WalletId: wallet.Id),
                CancellationToken.None);

        Assert.True(result.Success);
        Assert.Equal(1_350m, wallet.CurrentBalance);
        Assert.True(sms.IsMatched);
        Assert.Equal(recharge.Id, sms.MatchedRechargeRequestId);
        Assert.Equal(1_350m, (await db.PromotionalBalanceAllocations.SingleAsync()).AvailableAmount);
    }

    [Fact]
    public async Task Manual_approval_wallet_can_be_corrected_without_crediting_the_student_twice()
    {
        await using var db = TestAppDbContextFactory.Create();
        var student = await TestAppDbContextFactory.SeedUserAsync(db, "Student", "01000000005");
        var admin = await TestAppDbContextFactory.SeedUserAsync(db, "Admin", "01000000006");
        var originalWallet = Wallet("01010000006");
        var receivingWallet = Wallet("01010000007");
        originalWallet.CurrentBalance = 300m;
        var recharge = PendingRequest(student, originalWallet, 300m);
        recharge.Status = RechargeRequestStatus.Approved;
        recharge.SenderPhoneNumber = "01077777777";
        recharge.ScreenshotUrl = "/proof.webp";
        db.AddRange(originalWallet, receivingWallet, recharge, new StudentBalance { UserId = student.Id, CurrentBalance = 300m });
        await db.SaveChangesAsync();

        var handler = new ResolveRechargeRequestCommandHandler(
            db,
            new BalanceService(db, NullLogger<BalanceService>.Instance));
        var result = await handler.Handle(
            new ResolveRechargeRequestCommand(recharge.Id, true, admin.Id, WalletId: receivingWallet.Id),
            CancellationToken.None);

        Assert.True(result.Success);
        Assert.Equal(receivingWallet.Id, recharge.WalletId);
        Assert.Equal(0m, originalWallet.CurrentBalance);
        Assert.Equal(300m, receivingWallet.CurrentBalance);
        Assert.Equal(300m, (await db.StudentBalances.SingleAsync()).CurrentBalance);
        Assert.Empty(await db.BalanceTransactions.ToListAsync());
    }

    [Fact]
    public async Task Shift_review_includes_manual_and_automatic_acceptance()
    {
        await using var db = TestAppDbContextFactory.Create();
        var student = await TestAppDbContextFactory.SeedUserAsync(db, "Shift Student", "01000000201");
        var admin = await TestAppDbContextFactory.SeedUserAsync(db, "Shift Admin", "01000000202");
        var wallet = Wallet("01010000201");
        wallet.CurrentBalance = 300m;
        var manual = AcceptedRequest(student, wallet, 100m, RechargeRequestStatus.Approved, admin);
        var automatic = AcceptedRequest(student, wallet, 200m, RechargeRequestStatus.Matched);
        var balance = new StudentBalance { UserId = student.Id, CurrentBalance = 300m };
        db.AddRange(wallet, manual, automatic, balance);
        db.BalanceTransactions.AddRange(
            RechargeCredit(balance, manual, 100m),
            RechargeCredit(balance, automatic, 300m));
        await db.SaveChangesAsync();

        var response = await new GetRechargeShiftReviewQueryHandler(db).Handle(
            new GetRechargeShiftReviewQuery(DateTime.UtcNow.AddHours(-1), DateTime.UtcNow.AddHours(1)),
            CancellationToken.None);

        Assert.True(response.Success);
        Assert.Equal(2, response.Data!.AcceptedCount);
        Assert.Equal(1, response.Data.ManualCount);
        Assert.Equal(1, response.Data.AutomaticCount);
    }

    [Fact]
    public async Task Reversing_general_recharge_debits_student_and_wallet_once()
    {
        await using var db = TestAppDbContextFactory.Create();
        var student = await TestAppDbContextFactory.SeedUserAsync(db, "Reverse Student", "01000000211");
        var admin = await TestAppDbContextFactory.SeedUserAsync(db, "Reverse Admin", "01000000212");
        var wallet = Wallet("01010000211");
        wallet.CurrentBalance = 200m;
        var recharge = AcceptedRequest(student, wallet, 200m, RechargeRequestStatus.Approved, admin);
        var balance = new StudentBalance { UserId = student.Id, CurrentBalance = 200m };
        db.AddRange(wallet, recharge, balance, RechargeCredit(balance, recharge, 200m));
        await db.SaveChangesAsync();
        var handler = new ReverseRechargeCreditCommandHandler(db);

        var first = await handler.Handle(new ReverseRechargeCreditCommand(recharge.Id, admin.Id, "قبول مكرر"), CancellationToken.None);
        var second = await handler.Handle(new ReverseRechargeCreditCommand(recharge.Id, admin.Id, "محاولة ثانية"), CancellationToken.None);

        Assert.True(first.Success);
        Assert.False(second.Success);
        Assert.Equal(0m, balance.CurrentBalance);
        Assert.Equal(0m, wallet.CurrentBalance);
        Assert.Single(await db.BalanceTransactions.Where(transaction => transaction.TransactionType == "RechargeReversal").ToListAsync());
    }

    [Fact]
    public async Task A_restricted_number_is_offered_only_for_the_selected_teachers_even_with_more_capacity()
    {
        await using var db = TestAppDbContextFactory.Create();
        var first = await SeedRechargeTeacherAsync(db, "01100000101");
        var second = await SeedRechargeTeacherAsync(db, "01100000102");
        var other = await SeedRechargeTeacherAsync(db, "01100000103");
        var created = await new CreateWalletCommandHandler(db).Handle(new CreateWalletCommand(
            "01010000104", "مخصصة", 1000, 2000, ["VodafoneCash"],
            new WalletTeacherScope(false, [first.Id, second.Id, second.Id])), CancellationToken.None);
        Assert.True(created.Success);
        var wallet = Assert.Single((await new GetWalletsQueryHandler(db).Handle(new(), CancellationToken.None)).Data!);
        Assert.False(wallet.TeacherScope.AllTeachers);
        Assert.Equal(2, wallet.TeacherScope.TeacherIds!.Length);

        var handler = new InitiateRechargeCommandHandler(db);
        var outsider = await TestAppDbContextFactory.SeedUserAsync(db, "Other", "01000000105");
        var denied = await handler.Handle(new(outsider.Id, 100, other.Id), CancellationToken.None);
        Assert.False(denied.Success);
        Assert.Empty(db.RechargeRequests);

        var general = Wallet("01010000106", dailyLimit: 300);
        db.Add(general);
        await db.SaveChangesAsync();
        var fallback = await handler.Handle(new(outsider.Id, 100, other.Id), CancellationToken.None);
        Assert.Equal(general.PhoneNumber, fallback.Data!.WalletPhoneNumber);

        foreach (var (teacher, phone) in new[] { (first, "01000000107"), (second, "01000000108") })
        {
            var student = await TestAppDbContextFactory.SeedUserAsync(db, "Student", phone);
            var result = await handler.Handle(new(student.Id, 100, teacher.Id), CancellationToken.None);
            Assert.Equal(wallet.PhoneNumber, result.Data!.WalletPhoneNumber);
        }
    }

    [Fact]
    public async Task Changing_scope_hides_the_old_number_but_preserves_proof_upload_and_legacy_edits()
    {
        await using var db = TestAppDbContextFactory.Create();
        var student = await TestAppDbContextFactory.SeedUserAsync(db, "Student", "01000000111");
        var teacher = await SeedRechargeTeacherAsync(db, "01100000112");
        var other = await SeedRechargeTeacherAsync(db, "01100000113");
        var wallet = Wallet("01010000114");
        db.AddRange(wallet, PendingRequest(student, wallet, 100, teacher.Id));
        await db.SaveChangesAsync();

        var update = new UpdateWalletLimitsCommandHandler(db);
        var settings = new WalletSettingsUpdate
        {
            Label = wallet.Label, DailyLimit = 1000, MonthlyLimit = 2000, SmsSenderFilters = []
        };
        Task<NaderGorge.Application.Common.ApiResponse> Save(WalletTeacherScope? scope) => update.Handle(
            new(wallet.Id, settings with { TeacherScope = scope }), CancellationToken.None);
        Assert.True((await Save(new(false, [other.Id]))).Success);
        Assert.False((await Save(new(false, []))).Success);
        Assert.False((await Save(new(false, [Guid.NewGuid()]))).Success);
        Assert.True((await Save(null)).Success);
        db.ChangeTracker.Clear();
        var history = new GetMyRechargeRequestsQueryHandler(db);
        var request = Assert.Single((await history.Handle(new(student.Id), CancellationToken.None)).Data!);
        Assert.True(request.ProofOnly);
        Assert.Empty(request.WalletPhoneNumber);
        Assert.DoesNotContain(wallet.PhoneNumber, request.WalletLabel);
        Assert.True((await Save(new(true, []))).Success);
        var restored = Assert.Single((await history.Handle(new(student.Id), CancellationToken.None)).Data!);
        Assert.Equal(wallet.PhoneNumber, restored.WalletPhoneNumber);
        Assert.False(restored.ProofOnly);
    }

    private static DigitalWallet Wallet(string phoneNumber, decimal dailyLimit = 10_000m) => new()
    {
        PhoneNumber = phoneNumber,
        Label = phoneNumber,
        DailyLimit = dailyLimit,
        MonthlyLimit = 100_000m,
        IsActive = true
    };

    private static RechargeRequest AcceptedRequest(
        User student,
        DigitalWallet wallet,
        decimal amount,
        RechargeRequestStatus status,
        User? resolver = null) => new()
    {
        UserId = student.Id,
        User = student,
        WalletId = wallet.Id,
        Wallet = wallet,
        Amount = amount,
        Status = status,
        SenderPhoneNumber = "01099999201",
        ResolvedAt = DateTime.UtcNow,
        ResolvedByUserId = resolver?.Id,
        ResolvedByUser = resolver
    };

    private static BalanceTransaction RechargeCredit(StudentBalance balance, RechargeRequest request, decimal balanceAfter) => new()
    {
        StudentBalanceId = balance.Id,
        StudentBalance = balance,
        Amount = request.Amount,
        BalanceAfter = balanceAfter,
        TransactionType = "RechargeCredit",
        ReferenceId = request.Id,
        Description = "شحن رصيد"
    };

    [Fact]
    public async Task Initiate_rejects_a_general_recharge_without_a_teacher()
    {
        await using var db = TestAppDbContextFactory.Create();
        var user = await TestAppDbContextFactory.SeedUserAsync(db, "Student", "01000000014");
        db.DigitalWallets.Add(Wallet("01010000014"));
        await db.SaveChangesAsync();

        var result = await new InitiateRechargeCommandHandler(db)
            .Handle(new InitiateRechargeCommand(user.Id, 100m), CancellationToken.None);

        Assert.False(result.Success);
        Assert.Contains("الشحن العام للمنصة غير متاح", result.Message);
        Assert.Empty(await db.RechargeRequests.ToListAsync());
    }

    private static async Task<TeacherProfile> SeedRechargeTeacherAsync(NaderGorge.Infrastructure.Data.AppDbContext db, string phoneNumber)
    {
        var user = await TestAppDbContextFactory.SeedUserAsync(db, "Recharge Teacher", phoneNumber);
        var teacher = new TeacherProfile { UserId = user.Id, User = user, Bio = "Bio", Specialization = "Math", ContactInfo = phoneNumber };
        db.TeacherProfiles.Add(teacher);
        await db.SaveChangesAsync();
        return teacher;
    }

    private static RechargeRequest PendingRequest(User user, DigitalWallet wallet, decimal amount, Guid? teacherId = null) => new()
    {
        UserId = user.Id,
        User = user,
        WalletId = wallet.Id,
        Wallet = wallet,
        Amount = amount,
        TeacherId = teacherId,
        Status = RechargeRequestStatus.Pending,
        ReservationExpiresAt = DateTime.UtcNow.AddMinutes(30)
    };
}

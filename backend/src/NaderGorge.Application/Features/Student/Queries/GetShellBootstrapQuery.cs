using MediatR;
using Microsoft.EntityFrameworkCore;
using NaderGorge.Application.Common;
using NaderGorge.Application.Services;
using NaderGorge.Domain.Interfaces;
using NaderGorge.Domain.Entities.Notifications;
using NaderGorge.Domain.Enums;

namespace NaderGorge.Application.Features.Student.Queries;

public record GetShellBootstrapQuery(Guid UserId, Guid? TeacherId = null) : IRequest<ApiResponse<ShellBootstrapDto>>;

public record ShellBootstrapDto(
    int UnreadNotificationsCount,
    decimal CurrentBalance,
    decimal PromotionalBalance,
    StudentGamificationDto Gamification,
    StudentThemePreferencesDto ThemePreferences,
    string? AvatarSlug,
    string? ParentTrackingCode,
    bool HasSeenTrackingCodePopup
);

public record StudentGamificationDto(
    int TotalPoints,
    int CurrentStreakCount,
    int LongestStreakCount,
    string LevelName
);

public class GetShellBootstrapQueryHandler : IRequestHandler<GetShellBootstrapQuery, ApiResponse<ShellBootstrapDto>>
{
    private readonly IAppDbContext _db;

    public GetShellBootstrapQueryHandler(IAppDbContext db)
    {
        _db = db;
    }

    public async Task<ApiResponse<ShellBootstrapDto>> Handle(GetShellBootstrapQuery request, CancellationToken ct)
    {
        var userId = request.UserId;

        // 1. Unread notification count
        var unread = _db.NotificationEvents
            .AsNoTracking()
            .Where(n => n.UserId == userId && n.ChannelType == NotificationChannelType.InApp && n.ReadAt == null);
        var unreadCount = request.TeacherId is { } teacherId
            ? await CountUnreadAsync(unread, teacherId, ct)
            : await unread.CountAsync(ct);

        // 2. Balance
        var balance = await _db.StudentBalances
            .AsNoTracking()
            .FirstOrDefaultAsync(b => b.UserId == userId, ct);
        decimal currentBalance = balance?.CurrentBalance ?? 0m;
        var now = DateTime.UtcNow;
        var promotionalBalance = await _db.PromotionalBalanceAllocations
            .AsNoTracking()
            .Where(allocation =>
                allocation.StudentId == userId &&
                (request.TeacherId == null || allocation.TeacherId == null || allocation.TeacherId == request.TeacherId) &&
                allocation.AvailableAmount > 0 &&
                (allocation.Status == PromotionalBalanceStatus.Active ||
                 allocation.Status == PromotionalBalanceStatus.PartiallyUsed) &&
                (allocation.ExpiresAt == null || allocation.ExpiresAt > now))
            .SumAsync(allocation => allocation.AvailableAmount, ct);

        // 3. Gamification
        var gamification = await _db.StudentGamifications
            .AsNoTracking()
            .FirstOrDefaultAsync(g => g.StudentId == userId, ct);

        var gamificationDto = new StudentGamificationDto(
            gamification?.TotalPoints ?? 0,
            gamification?.CurrentStreakCount ?? 0,
            gamification?.LongestStreakCount ?? 0,
            gamification?.LevelName ?? "Novice"
        );

        // 4. Student profile & Theme
        var profile = await _db.StudentProfiles
            .AsNoTracking()
            .FirstOrDefaultAsync(p => p.UserId == userId, ct);

        var themePreferencesDto = StudentThemeCatalog.BuildPreferences(
            profile?.LightThemePaletteId,
            profile?.DarkThemePaletteId,
            profile?.CurrentMode,
            profile?.AvatarSlug
        );

        var dto = new ShellBootstrapDto(
            unreadCount,
            currentBalance,
            promotionalBalance,
            gamificationDto,
            themePreferencesDto,
            profile?.AvatarSlug,
            profile?.ParentTrackingCode,
            profile?.HasSeenTrackingCodePopup ?? false
        );

        return ApiResponse<ShellBootstrapDto>.Ok(dto);
    }

    private async Task<int> CountUnreadAsync(IQueryable<NotificationEvent> unread, Guid teacherId, CancellationToken ct)
    {
        var rows = await unread.ToListAsync(ct);
        var links = await LessonYouTubeLinks.ResolveAsync(_db, rows.SelectMany(n => new[] { n.Title, n.Body, n.ActionUrl }), ct);
        return (await TeacherContent.KeepNotificationsAsync(_db, teacherId, rows, links, ct)).Count;
    }
}

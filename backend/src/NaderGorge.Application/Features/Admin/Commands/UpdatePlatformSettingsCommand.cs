using MediatR;
using Microsoft.EntityFrameworkCore;
using NaderGorge.Application.Common;
using NaderGorge.Domain.Entities;
using NaderGorge.Domain.Interfaces;

namespace NaderGorge.Application.Features.Admin.Commands;

public record UpdatePlatformSettingsCommand(Dictionary<string, string> Settings) : IRequest<ApiResponse<bool>>;

public class UpdatePlatformSettingsCommandHandler : IRequestHandler<UpdatePlatformSettingsCommand, ApiResponse<bool>>
{
    private readonly IAppDbContext _db;
    private readonly ICachedPlatformSettingsReader _cachedPlatformSettingsReader;

    public UpdatePlatformSettingsCommandHandler(IAppDbContext db, ICachedPlatformSettingsReader cachedPlatformSettingsReader)
    {
        _db = db;
        _cachedPlatformSettingsReader = cachedPlatformSettingsReader;
    }

    public async Task<ApiResponse<bool>> Handle(UpdatePlatformSettingsCommand request, CancellationToken cancellationToken)
    {
        if (request.Settings.TryGetValue(PlatformSettingKeys.StudentWelcomeEnabled, out var welcomeEnabled)
            && !bool.TryParse(welcomeEnabled, out _))
            return ApiResponse<bool>.Fail("اختر تشغيل ترحيب ميم أو إيقافه.");

        foreach (var key in new[] { PlatformSettingKeys.YouTubeQualityBottomCoverPercent, PlatformSettingKeys.YouTubeQualityMobileBottomCoverPercent })
        {
            if (request.Settings.TryGetValue(key, out var bottomCover)
                && (!int.TryParse(bottomCover, out var bottomCoverPercent) || bottomCoverPercent is < 0 or > 40))
                return ApiResponse<bool>.Fail("رفع الشريط الأسود يجب أن يكون من 0 إلى 40٪.");
        }

        if (request.Settings.TryGetValue(ParentWhatsAppRecipients.SettingKey, out var priority)
            && !ParentWhatsAppRecipients.IsValidPriority(priority))
            return ApiResponse<bool>.Fail("رتّب رقم ولي الأمر الإضافي والأب والأم، كل نوع مرة واحدة.");
        foreach (var kvp in request.Settings)
        {
            var setting = await _db.PlatformSettings.FirstOrDefaultAsync(s => s.Key == kvp.Key, cancellationToken);
            if (setting != null)
            {
                setting.Value = kvp.Value;
                setting.UpdatedAt = DateTime.UtcNow;
            }
            else
            {
                _db.PlatformSettings.Add(new PlatformSetting { Key = kvp.Key, Value = kvp.Value });
            }
        }
        await _db.SaveChangesAsync(cancellationToken);
        _cachedPlatformSettingsReader.Invalidate();
        return ApiResponse<bool>.Ok(true);
    }
}

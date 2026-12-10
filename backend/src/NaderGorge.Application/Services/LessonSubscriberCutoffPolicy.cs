using System.Globalization;
using Microsoft.EntityFrameworkCore;
using NaderGorge.Domain.Interfaces;

namespace NaderGorge.Application.Services;

internal sealed class LessonSubscriberCutoffPolicy(IAppDbContext db)
{
    public static string SettingKey(Guid lessonId) => $"LessonSubscriberCutoff:{lessonId:D}";

    public async Task<IReadOnlyDictionary<Guid, DateTime>> ReadAsync(IEnumerable<Guid> lessonIds, CancellationToken ct)
    {
        var lessonByKey = lessonIds.Distinct().ToDictionary(SettingKey, lessonId => lessonId);
        if (lessonByKey.Count == 0) return new Dictionary<Guid, DateTime>();
        var keys = lessonByKey.Keys.ToArray();
        var settings = await db.PlatformSettings.AsNoTracking()
            .Where(setting => keys.Contains(setting.Key))
            .Select(setting => new { setting.Key, setting.Value })
            .ToListAsync(ct);
        return settings.ToDictionary(setting => lessonByKey[setting.Key], setting =>
            Parse(setting.Value));
    }

    public static DateTime Parse(string value) => DateTime.Parse(value, CultureInfo.InvariantCulture,
        DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal);

    public static bool Allows(DateTime grantedAt, Guid? lessonId, IReadOnlyDictionary<Guid, DateTime> cutoffs)
        => lessonId is not Guid id || !cutoffs.TryGetValue(id, out var cutoff) || grantedAt <= cutoff;
}

using Microsoft.EntityFrameworkCore;
using NaderGorge.Domain.Interfaces;

namespace NaderGorge.Application.Common;

public static class LessonProgressionPolicy
{
    private const string IndependentSectionPrefix = "IndependentLessonPrerequisites:";

    public static string IndependentSectionKey(Guid sectionId) => IndependentSectionPrefix + sectionId.ToString("D");

    public static async Task<bool> RequiresPreviousAssessmentAsync(
        IAppDbContext db, Guid sectionId, CancellationToken ct)
    {
        var key = IndependentSectionKey(sectionId);
        return !await db.PlatformSettings.AsNoTracking()
            .AnyAsync(setting => setting.Key == key && setting.Value == "true", ct);
    }

    public static async Task<HashSet<Guid>> IndependentSectionIdsAsync(
        IAppDbContext db, IReadOnlyCollection<Guid> sectionIds, CancellationToken ct)
    {
        var sectionsByKey = sectionIds.Distinct().ToDictionary(IndependentSectionKey);
        var keys = sectionsByKey.Keys.ToArray();
        var independentKeys = await db.PlatformSettings.AsNoTracking()
            .Where(setting => keys.Contains(setting.Key) && setting.Value == "true")
            .Select(setting => setting.Key).ToListAsync(ct);
        return independentKeys.Select(key => sectionsByKey[key]).ToHashSet();
    }
}

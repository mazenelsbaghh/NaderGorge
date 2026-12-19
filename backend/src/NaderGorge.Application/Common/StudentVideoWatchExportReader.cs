using System.Globalization;
using Microsoft.EntityFrameworkCore;
using NaderGorge.Domain.Enums;
using NaderGorge.Domain.Interfaces;

namespace NaderGorge.Application.Common;

public sealed record StudentVideoWatchExportEntry(bool Started, decimal LearningSeconds, decimal ActualSeconds,
    int? DurationSeconds)
{
    private StudentVideoProgress Progress => new(Guid.Empty, Guid.Empty, DurationSeconds, LearningSeconds);
    public string Status => !Started ? "لم يشاهد" : Progress.IsCompleted ? "أكمل المشاهدة"
        : LearningSeconds > 0 ? "شاهد جزئيًا" : "بدأ المشاهدة؛ المدة غير مسجلة";
    public string ActualMinutes => !Started ? "0" : ActualSeconds > 0
        ? (ActualSeconds / 60m).ToString("0.##", CultureInfo.InvariantCulture) : "غير مسجل";
    public string Percent => Started && LearningSeconds <= 0 ? "غير متاحة"
        : StudentWatchProgressReader.CalculatePercent([Progress]) is { } percent
        ? percent.ToString(CultureInfo.InvariantCulture) + "%" : "غير متاحة";
}

public sealed record StudentVideoWatchExportData(
    IReadOnlyDictionary<(Guid StudentId, Guid VideoId), StudentVideoWatchExportEntry> Entries,
    IReadOnlyDictionary<Guid, int?> Durations)
{
    public StudentVideoWatchExportEntry For(Guid studentId, Guid videoId) =>
        Entries.GetValueOrDefault((studentId, videoId)) ?? new(false, 0, 0, Durations.GetValueOrDefault(videoId));
}

public static class StudentVideoWatchExportReader
{
    public static async Task<Guid[]> ReadStartedVideoIdsAsync(IAppDbContext db, Guid[] studentIds,
        Guid[] videoIds, CancellationToken ct)
    {
        if (studentIds.Length == 0 || videoIds.Length == 0) return [];

        var watches = db.VideoWatchEvents.AsNoTracking()
            .Where(watch => studentIds.Contains(watch.UserId) && videoIds.Contains(watch.LessonVideoId)
                && (watch.LearningWatchedSeconds > 0 || watch.ActualWatchedSeconds > 0
                    || watch.TimeWatchedInSeconds > 0 || watch.WatchCount > 0))
            .Select(watch => watch.LessonVideoId);
        var sessions = db.VideoPlaybackSessions.AsNoTracking()
            .Where(session => studentIds.Contains(session.UserId) && videoIds.Contains(session.LessonVideoId)
                && (session.HasRegisteredView || session.AcceptedWallSeconds > 0))
            .Select(session => session.LessonVideoId);
        return await watches.Union(sessions).ToArrayAsync(ct);
    }

    public static async Task<StudentVideoWatchExportData> ReadAsync(IAppDbContext db, Guid[] studentIds,
        Guid[] videoIds, CancellationToken ct)
    {
        if (studentIds.Length == 0 || videoIds.Length == 0) return new(new Dictionary<(Guid, Guid), StudentVideoWatchExportEntry>(), new Dictionary<Guid, int?>());
        var durations = await db.LessonVideos.AsNoTracking().Where(video => videoIds.Contains(video.Id))
            .Select(video => new { video.Id, Duration = db.BunnyVideoAssets
                .Where(asset => asset.LessonVideoId == video.Id && asset.SourceState == BunnyVideoAssetSourceState.Current && asset.DurationSeconds > 0)
                .Select(asset => asset.DurationSeconds).FirstOrDefault() })
            .ToDictionaryAsync(video => video.Id, video => video.Duration, ct);
        var watches = await db.VideoWatchEvents.AsNoTracking()
            .Where(watch => studentIds.Contains(watch.UserId) && videoIds.Contains(watch.LessonVideoId))
            .Select(watch => new WatchEvidence(watch.UserId, watch.LessonVideoId, watch.LearningWatchedSeconds,
                watch.ActualWatchedSeconds, watch.LearningDurationSeconds, watch.TimeWatchedInSeconds > 0 || watch.WatchCount > 0))
            .ToDictionaryAsync(watch => (watch.StudentId, watch.VideoId), ct);
        var sessions = await db.VideoPlaybackSessions.AsNoTracking()
            .Where(session => studentIds.Contains(session.UserId) && videoIds.Contains(session.LessonVideoId))
            .GroupBy(session => new { session.UserId, session.LessonVideoId })
            .Select(group => new { group.Key.UserId, group.Key.LessonVideoId,
                Registered = group.Any(session => session.HasRegisteredView || session.AcceptedWallSeconds > 0),
                ActualSeconds = group.Sum(session => session.AcceptedWallSeconds), Duration = group.Max(session => session.TrackingDurationSeconds) })
            .ToDictionaryAsync(group => (group.UserId, group.LessonVideoId), ct);
        var entries = watches.Keys.Concat(sessions.Keys).Distinct().ToDictionary(key => key, key =>
        {
            var watch = watches.GetValueOrDefault(key); var session = sessions.GetValueOrDefault(key);
            var current = durations.GetValueOrDefault(key.Item2);
            var duration = current is > 0 ? current : session?.Duration is > 0 ? session.Duration : watch?.Duration;
            var learning = Math.Max(0, watch?.LearningSeconds ?? 0);
            var actual = Math.Max(0, Math.Max(watch?.ActualSeconds ?? 0, session?.ActualSeconds ?? 0));
            return new StudentVideoWatchExportEntry(learning > 0 || actual > 0 || watch?.LegacyStarted == true
                || session?.Registered == true, learning, actual, duration);
        });
        return new(entries, durations);
    }

    private sealed record WatchEvidence(Guid StudentId, Guid VideoId, decimal LearningSeconds,
        decimal ActualSeconds, int? Duration, bool LegacyStarted);
}

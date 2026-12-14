using Microsoft.EntityFrameworkCore;
using NaderGorge.Domain.Enums;
using NaderGorge.Domain.Interfaces;

namespace NaderGorge.Application.Features.Admin.Content.Queries;

internal static class ContentSubscriberWatchExport
{
    internal static readonly string[] Headers = ["عدد الفيديوهات التي بدأها", "عدد الفيديوهات التي لم يبدأها",
        "الحصص التي بدأ مشاهدتها", "الحصص التي لم يبدأ مشاهدتها", "الفيديوهات التي بدأ مشاهدتها", "الفيديوهات التي لم يبدأ مشاهدتها"];

    internal static async Task<Dictionary<Guid, string[]>> ReadAsync(IAppDbContext db, string contentType,
        Guid contentId, Guid[] studentIds, CancellationToken ct)
    {
        contentType = contentType.ToLowerInvariant();
        var videos = await db.LessonVideos.AsNoTracking().Where(video => video.IsActive &&
                video.ArchiveMode != ContentArchiveMode.HiddenFromEveryone && video.Lesson.ArchiveMode != ContentArchiveMode.HiddenFromEveryone &&
                video.Lesson.ContentSection.ArchiveMode != ContentArchiveMode.HiddenFromEveryone &&
                video.Lesson.ContentSection.Term.ArchiveMode != ContentArchiveMode.HiddenFromEveryone &&
                ((contentType == "package" && video.Lesson.ContentSection.Term.PackageId == contentId) ||
                 (contentType == "term" && video.Lesson.ContentSection.TermId == contentId) ||
                 (contentType == "section" && video.Lesson.ContentSectionId == contentId) ||
                 (contentType == "lesson" && video.LessonId == contentId)))
            .OrderBy(video => video.Lesson.ContentSection.Term.Order).ThenBy(video => video.Lesson.ContentSection.Order)
            .ThenBy(video => video.Lesson.Order).ThenBy(video => video.Lesson.Id).ThenBy(video => video.Order).ThenBy(video => video.Id)
            .Select(video => new VideoRow(video.Id, video.LessonId, video.Lesson.ContentSection.Term.Title + " / " +
                video.Lesson.ContentSection.Title + " / " + video.Lesson.Title, video.Title)).ToArrayAsync(ct);
        var ids = videos.Select(video => video.Id).ToArray();
        var watches = await db.VideoWatchEvents.AsNoTracking().Where(watch => studentIds.Contains(watch.UserId) && ids.Contains(watch.LessonVideoId) &&
                (watch.LearningWatchedSeconds > 0 || watch.ActualWatchedSeconds > 0 || watch.TimeWatchedInSeconds > 0 || watch.WatchCount > 0))
            .Select(watch => new { watch.UserId, watch.LessonVideoId }).Distinct().ToListAsync(ct);
        var sessions = await db.VideoPlaybackSessions.AsNoTracking().Where(session => studentIds.Contains(session.UserId) &&
                ids.Contains(session.LessonVideoId) && session.HasRegisteredView)
            .Select(session => new { session.UserId, session.LessonVideoId }).Distinct().ToListAsync(ct);
        var viewed = watches.Concat(sessions).ToLookup(watch => watch.UserId, watch => watch.LessonVideoId);
        return studentIds.ToDictionary(id => id, id => StudentCells(videos, viewed[id].ToHashSet()));
    }

    private static string[] StudentCells(VideoRow[] videos, HashSet<Guid> viewed)
    {
        var started = videos.Where(video => viewed.Contains(video.Id)).ToArray();
        var notStarted = videos.Where(video => !viewed.Contains(video.Id)).ToArray();
        var startedLessons = started.Select(video => video.LessonId).ToHashSet();
        return [started.Length.ToString(), notStarted.Length.ToString(),
            Titles(videos.Where(video => startedLessons.Contains(video.LessonId)).DistinctBy(video => video.LessonId).Select(video => video.LessonTitle)),
            Titles(videos.Where(video => !startedLessons.Contains(video.LessonId)).DistinctBy(video => video.LessonId).Select(video => video.LessonTitle)),
            Titles(started.Select(video => video.LessonTitle + " / " + video.Title)),
            Titles(notStarted.Select(video => video.LessonTitle + " / " + video.Title))];
    }

    private static string Titles(IEnumerable<string> titles) => string.Join(" | ", titles);
    private sealed record VideoRow(Guid Id, Guid LessonId, string LessonTitle, string Title);
}

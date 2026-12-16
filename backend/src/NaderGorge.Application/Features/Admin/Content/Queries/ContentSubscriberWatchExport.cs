using Microsoft.EntityFrameworkCore;
using NaderGorge.Application.Common;
using NaderGorge.Domain.Enums;
using NaderGorge.Domain.Interfaces;

namespace NaderGorge.Application.Features.Admin.Content.Queries;

internal static class ContentSubscriberWatchExport
{
    internal static readonly string[] Headers = ["عدد الفيديوهات التي بدأها", "عدد الفيديوهات التي لم يبدأها",
        "الحصص التي بدأ مشاهدتها", "الحصص التي لم يبدأ مشاهدتها", "الفيديوهات التي بدأ مشاهدتها", "الفيديوهات التي لم يبدأ مشاهدتها"];

    internal sealed record WatchReport(string[] Headers, Dictionary<Guid, string[]> Students);

    internal static async Task<WatchReport> ReadAsync(IAppDbContext db, string contentType,
        Guid contentId, Guid[] studentIds, CancellationToken ct)
    {
        contentType = contentType.ToLowerInvariant();
        var videos = await db.LessonVideos.AsNoTracking().Where(video => video.Lesson.ArchiveMode != ContentArchiveMode.HiddenFromEveryone &&
                video.Lesson.ContentSection.ArchiveMode != ContentArchiveMode.HiddenFromEveryone &&
                video.Lesson.ContentSection.Term.ArchiveMode != ContentArchiveMode.HiddenFromEveryone &&
                ((contentType == "package" && video.Lesson.ContentSection.Term.PackageId == contentId) ||
                 (contentType == "term" && video.Lesson.ContentSection.TermId == contentId) ||
                 (contentType == "section" && video.Lesson.ContentSectionId == contentId) ||
                 (contentType == "lesson" && video.LessonId == contentId)))
            .OrderBy(video => video.Lesson.ContentSection.Term.Order).ThenBy(video => video.Lesson.ContentSection.Order)
            .ThenBy(video => video.Lesson.Order).ThenBy(video => video.Lesson.Id).ThenBy(video => video.Order).ThenBy(video => video.Id)
            .Select(video => new VideoRow(video.Id, video.LessonId, video.Lesson.ContentSection.Term.Title + " / " +
                video.Lesson.ContentSection.Title + " / " + video.Lesson.Title, video.Title,
                video.IsActive && video.ArchiveMode != ContentArchiveMode.HiddenFromEveryone)).ToArrayAsync(ct);
        var ids = videos.Select(video => video.Id).ToArray();
        var watching = await StudentVideoWatchExportReader.ReadAsync(db, studentIds, ids, ct);
        var historicalIds = watching.Entries.Where(entry => entry.Value.Started).Select(entry => entry.Key.VideoId).ToHashSet();
        videos = videos.Where(video => video.Published || historicalIds.Contains(video.Id)).ToArray();
        var headers = Headers.Concat(videos.SelectMany(video => new[] { "حالة المشاهدة", "وقت فعلي مسجل بالدقيقة", "نسبة المشاهدة" }
            .Select(label => $"{video.LessonTitle} / {video.Title} [{video.Id:N}]{(video.Published ? "" : " (سجل سابق)")} / {label}"))).ToArray();
        return new(headers, studentIds.ToDictionary(id => id, id => StudentCells(videos,
            videos.Where(video => watching.For(id, video.Id).Started).Select(video => video.Id).ToHashSet())
            .Concat(videos.SelectMany(video =>
            {
                var watch = watching.For(id, video.Id);
                if (!video.Published && !watch.Started) return new[] { "غير متاح حاليًا", "غير متاح حاليًا", "غير متاحة" };
                return new[] { watch.Status, watch.ActualMinutes, watch.Percent };
            })).ToArray()));
    }

    private static string[] StudentCells(VideoRow[] videos, HashSet<Guid> viewed)
    {
        var started = videos.Where(video => viewed.Contains(video.Id)).ToArray();
        var notStarted = videos.Where(video => video.Published && !viewed.Contains(video.Id)).ToArray();
        var startedLessons = started.Select(video => video.LessonId).ToHashSet();
        return [started.Length.ToString(), notStarted.Length.ToString(),
            Titles(videos.Where(video => startedLessons.Contains(video.LessonId)).DistinctBy(video => video.LessonId).Select(video => video.LessonTitle)),
            Titles(videos.Where(video => video.Published && !startedLessons.Contains(video.LessonId)).DistinctBy(video => video.LessonId).Select(video => video.LessonTitle)),
            Titles(started.Select(video => video.LessonTitle + " / " + video.Title)),
            Titles(notStarted.Select(video => video.LessonTitle + " / " + video.Title))];
    }

    private static string Titles(IEnumerable<string> titles) => string.Join(" | ", titles);
    private sealed record VideoRow(Guid Id, Guid LessonId, string LessonTitle, string Title, bool Published);
}

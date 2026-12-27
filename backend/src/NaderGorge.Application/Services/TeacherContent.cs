using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using NaderGorge.Domain.Entities.Notifications;
using NaderGorge.Domain.Interfaces;

namespace NaderGorge.Application.Services;

/// <summary>Tells one teacher's content apart for the student sites that show a single teacher.</summary>
public static partial class TeacherContent
{
    /// <summary>Which of these packages, terms, sections, lessons, videos, exams or homework are the teacher's.</summary>
    public static async Task<HashSet<Guid>> FindOwnedAsync(
        IAppDbContext db, Guid teacherId, IEnumerable<Guid> candidates, CancellationToken ct)
    {
        var ids = candidates.Distinct().ToArray();
        if (ids.Length == 0) return [];
        var lessons = db.Lessons.AsNoTracking()
            .Where(lesson => lesson.ContentSection.Term.Package.TeacherId == teacherId);
        var products = db.PublicExamProducts.AsNoTracking()
            .Where(product => (product.TeacherId ?? product.Exam.CreatedByTeacherId) == teacherId);

        var owned = db.Packages.Where(item => ids.Contains(item.Id) && item.TeacherId == teacherId).Select(item => item.Id)
            .Concat(db.Terms.Where(item => ids.Contains(item.Id) && item.Package.TeacherId == teacherId).Select(item => item.Id))
            .Concat(db.ContentSections.Where(item => ids.Contains(item.Id) && item.Term.Package.TeacherId == teacherId).Select(item => item.Id))
            .Concat(lessons.Where(item => ids.Contains(item.Id)).Select(item => item.Id))
            .Concat(db.LessonVideos.Where(item => ids.Contains(item.Id) && lessons.Any(lesson => lesson.Id == item.LessonId)).Select(item => item.Id))
            .Concat(db.Homeworks.Where(item => ids.Contains(item.Id) && lessons.Any(lesson => lesson.Id == item.LessonId)).Select(item => item.Id))
            .Concat(products.Where(item => ids.Contains(item.Id)).Select(item => item.Id))
            // A lesson can use an exam that was entered under another account.
            .Concat(db.Exams.Where(item => ids.Contains(item.Id) && (item.CreatedByTeacherId == teacherId
                || products.Any(product => product.ExamId == item.Id)
                || lessons.Any(lesson => lesson.ExamId == item.Id
                    || (item.LessonVideo != null && item.LessonVideo.LessonId == lesson.Id)))).Select(item => item.Id));
        return (await owned.ToListAsync(ct)).ToHashSet();
    }

    /// <summary>
    /// Leaves out notifications about someone else's content.
    /// Those that name no content are about the account itself, so they stay.
    /// </summary>
    public static async Task<List<NotificationEvent>> KeepNotificationsAsync(
        IAppDbContext db, Guid teacherId, List<NotificationEvent> rows, LessonYouTubeLinks links, CancellationToken ct)
    {
        var subjects = rows.Select(row => (Row: row, Ids: ReadSubjects(row, links))).ToList();
        var owned = await FindOwnedAsync(db, teacherId, subjects.SelectMany(item => item.Ids), ct);
        owned.Add(teacherId);
        return subjects.Where(item => item.Ids.Count == 0 || item.Ids.Any(owned.Contains))
            .Select(item => item.Row).ToList();
    }

    private static List<Guid> ReadSubjects(NotificationEvent row, LessonYouTubeLinks links)
    {
        if (row is { AcademicScopeOwnerType: not null, AcademicScopeOwnerId: { } owner }) return [owner];
        return new[] { row.ActionUrl, row.Title, row.Body }
            .SelectMany(text => ContentPath().Matches(links.Rewrite(text) ?? ""))
            .Select(match => Guid.Parse(match.Groups[1].Value)).ToList();
    }

    [GeneratedRegex(@"/student/(?:packages|lessons|exams|homework)/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})", RegexOptions.IgnoreCase)]
    private static partial Regex ContentPath();
}

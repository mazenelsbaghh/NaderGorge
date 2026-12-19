using Microsoft.EntityFrameworkCore;
using NaderGorge.Application.Common;
using NaderGorge.Application.Features.Reporting;
using NaderGorge.Domain.Entities;
using NaderGorge.Domain.Enums;
using System.Text.Json;

namespace NaderGorge.Infrastructure.Services;

public sealed partial class StudentLedgerExportService
{
    private static readonly string[] SummaryIdentityHeaders = ["اسم الطالب", "كود الطالب", "الموبايل", "ولي الأمر", "المرحلة", "الصف",
        "المحافظة", "المنطقة", "العنوان", "المدرسة", "الشعبة", "موبايل إضافي", "ولي الأمر الإضافي", "الأم", "الجنسية"];
    private static int SummaryIdentityColumns => SummaryIdentityHeaders.Length;

    public async Task<StudentCourseSummaryReport> ReadCourseSummaryAsync(Guid teacherId,
        StudentCourseSummaryFilter filter, CancellationToken ct)
    {
        var roster = await LoadCourseSummaryRosterAsync(teacherId, filter, ct);
        var page = roster.Students.Skip((filter.Page - 1) * filter.PageSize).Take(filter.PageSize).ToList();
        var summary = await LoadCourseSummaryAsync(roster, page, ct);
        var columns = SummaryColumns(summary);
        var grants = summary.Grants.ToLookup(grant => grant.UserId);
        var rows = summary.Students
            .Select(student => SummaryPreviewRow(student, grants[student.Id].ToArray(), summary, columns)).ToArray();
        return new(columns, rows, roster.Students.Count, filter.Page, filter.PageSize);
    }

    public async Task<ReportExportDto> ExportCourseSummaryAsync(Guid teacherId, Guid actorUserId,
        StudentCourseSummaryFilter filter, CancellationToken ct)
    {
        var roster = await LoadCourseSummaryRosterAsync(teacherId, filter, ct);
        var summary = await LoadCourseSummaryAsync(roster, roster.Students, ct);
        var content = BuildStageSummaryWorkbook(summary);
        _db.AuditLogs.Add(new AuditLog { Action = "StudentCourseSummaryExported", EntityType = "TeacherProfile",
            EntityId = teacherId, PerformedByUserId = actorUserId,
            NewValues = JsonSerializer.Serialize(new { filter.Stage, filter.PackageId, filter.Grade, StudentCount = summary.Students.Count, LessonCount = summary.Lessons.Count }) });
        await _db.SaveChangesAsync(ct);
        return new(content, ContentType, $"course-summary-{DateTime.UtcNow:yyyyMMdd-HHmmss}.xlsx");
    }

    private async Task<SummaryRoster> LoadCourseSummaryRosterAsync(Guid teacherId, StudentCourseSummaryFilter filter, CancellationToken ct)
    {
        ValidateSummaryFilter(filter);
        var packages = await LoadPackagesAsync(teacherId, filter.PackageId, ct);
        if (filter.PackageId.HasValue && packages.Count == 0)
            throw new ArgumentException("الكورس غير موجود ضمن كورساتك.");
        var map = BuildPackageMap(packages);
        var grants = (await LoadGrantsAsync(teacherId, ct))
            .Where(grant => !filter.PackageId.HasValue || packages.Any(course => BelongsToPackage(grant, course.Id, map, packages))).ToList();
        var standaloneExamIds = filter.PackageId.HasValue ? [] : await SummaryStandaloneExamIdsAsync(teacherId, ct);
        var examStudentIds = await _db.StudentExamAttempts.AsNoTracking().Where(attempt => standaloneExamIds.Contains(attempt.ExamId))
            .Select(attempt => attempt.UserId).Distinct().ToArrayAsync(ct);
        var students = await LoadStudentsAsync(grants.Select(grant => grant.UserId).Concat(examStudentIds).Distinct().ToArray(), new(filter.Stage), ct);
        students = students.Where(student => !filter.Grade.HasValue || student.HasProfile && student.Grade == filter.Grade).ToList();
        var lessons = packages.SelectMany(SummaryLessons).ToList();
        var columnCount = SummaryIdentityColumns + lessons.Sum(lesson => 3 + 3L * lesson.Videos.Length) + standaloneExamIds.Length;
        if ((long)Math.Max(1, students.Count) * columnCount > 1_000_000 || columnCount > 16_384)
            throw new ArgumentException("بيانات التقرير تتجاوز حجم الملخص. حدد مرحلة أو صفًا أو كورسًا قبل المحاولة.");
        return new(packages.Count == 1 ? packages[0].Name : "كل كورسات المدرس", students, grants, lessons, standaloneExamIds);
    }

    private async Task<SummaryDataset> LoadCourseSummaryAsync(SummaryRoster roster, List<StudentRow> students, CancellationToken ct)
    {
        var courseStudentIds = roster.Students.Select(student => student.Id).ToArray();
        var rowStudentIds = students.Select(student => student.Id).ToArray();
        var activity = await LoadSummaryActivityAsync(roster, rowStudentIds, courseStudentIds, ct);
        var historicalIds = activity.Watches.Entries.Where(entry => entry.Value.Started).Select(entry => entry.Key.VideoId).ToHashSet();
        if (students.Count != roster.Students.Count)
        {
            // Keep the same columns across pages even when only a student on another page watched a hidden video.
            var unpublishedIds = roster.Lessons.SelectMany(lesson => lesson.Videos)
                .Where(video => !SummaryVideoPublished(video) && !historicalIds.Contains(video.Id))
                .Select(video => video.Id).ToArray();
            historicalIds.UnionWith(await StudentVideoWatchExportReader.ReadStartedVideoIdsAsync(_db, courseStudentIds, unpublishedIds, ct));
        }
        var lessons = roster.Lessons.Select(lesson => lesson with { Videos = lesson.Videos
            .Where(video => SummaryVideoPublished(video) || historicalIds.Contains(video.Id)).ToArray() }).ToList();
        return new(roster.CourseName, students, roster.Grants, activity, lessons);
    }

    private static void ValidateSummaryFilter(StudentCourseSummaryFilter filter)
    {
        // Null includes every stage/course/grade; an explicit invalid selection must never broaden the scope.
        if ((filter.Stage.HasValue && !Enum.IsDefined(filter.Stage.Value)) || filter.PackageId == Guid.Empty
            || (filter.Grade.HasValue && !Enum.IsDefined(filter.Grade.Value)))
            throw new ArgumentException("اختر مرحلة أو صفًا أو كورسًا صحيحًا.");
        if (filter.Page is < 1 or > 1_000_000 || filter.PageSize is < 1 or > 100)
            throw new ArgumentException("رقم الصفحة أو حجمها غير صالح.");
    }

    private static string[] SummaryIdentityValues(StudentRow student) =>
        [student.Name, SummaryText(student.StudentCode), student.Phone, SummaryText(student.ParentPhone),
         student.HasProfile ? EducationStageLabel(student.Stage) : "غير مسجل",
         student.HasProfile ? StudentFollowUpExportService.GradeLabel(student.Grade.ToString()) : "غير مسجل",
         SummaryText(student.Governorate), SummaryText(student.District), SummaryText(student.Address), SummaryText(student.SchoolName),
         student.StudyTrack is { } track ? StudyTrackLabel(track) : "غير مسجل", SummaryText(student.SecondaryPhone), SummaryText(student.SecondaryParentPhone),
         SummaryText(student.MotherPhone), SummaryText(student.Nationality)];

    private static string SummaryText(string? text) => string.IsNullOrWhiteSpace(text) ? "غير مسجل" : text;

    private static List<ReportColumnDto> SummaryColumns(SummaryDataset summary)
    {
        var columns = SummaryIdentityHeaders.Select((label, index) => new ReportColumnDto($"identity{index}", label, "text")).ToList();
        foreach (var lesson in summary.Lessons)
            foreach (var label in SummaryLessonHeaders(lesson))
                columns.Add(new($"lesson{columns.Count - SummaryIdentityColumns}", $"{SummaryLessonPath(lesson)} / {label}", "text"));
        foreach (var id in summary.Activity.StandaloneExamIds)
            columns.Add(new($"exam{id:N}", $"امتحان مستقل / {summary.Activity.Exams.Titles[id]} [{id:N}]", "text"));
        return columns;
    }

    private static string SummaryLessonPath(SummaryLesson lesson) =>
        $"{lesson.Term.Package.Name} / {lesson.Term.Title} / {lesson.Section.Title} / {lesson.Lesson.Title} [{lesson.Lesson.Id:N}]";

    private static IEnumerable<string> SummaryLessonHeaders(SummaryLesson lesson) =>
        new[] { "مشاهدة الحصة", "درجة الامتحان", "درجة الواجب" }.Concat(lesson.Videos.SelectMany(video =>
            new[] { "حالة المشاهدة", "وقت فعلي مسجل بالدقيقة", "نسبة المشاهدة" }.Select(label => $"{video.Title} [{video.Id:N}] / {label}")));

    private static IReadOnlyDictionary<string, object?> SummaryPreviewRow(StudentRow student, GrantRow[] grants,
        SummaryDataset summary, List<ReportColumnDto> columns)
    {
        var cells = SummaryIdentityValues(student).Concat(SummaryStudentValues(new(student.Id, grants), summary)).ToArray();
        var row = columns.Select((column, index) => (column.Key, Cell: (object?)cells[index]))
            .ToDictionary(cell => cell.Key, cell => cell.Cell);
        row["id"] = student.Id;
        return row;
    }

    private static List<SummaryLesson> SummaryLessons(Package course) => course.Terms
        .Where(term => term.ArchiveMode != ContentArchiveMode.HiddenFromEveryone).OrderBy(term => term.Order).ThenBy(term => term.Id)
        .SelectMany(term => term.Sections.Where(section => section.ArchiveMode != ContentArchiveMode.HiddenFromEveryone)
            .OrderBy(section => section.Order).ThenBy(section => section.Id)
            .SelectMany(section => section.Lessons.Where(lesson => lesson.ArchiveMode != ContentArchiveMode.HiddenFromEveryone)
                .OrderBy(lesson => lesson.Order).ThenBy(lesson => lesson.Id)
                .Select(lesson => new SummaryLesson(term, section, lesson,
                    lesson.Videos.OrderBy(video => video.Order).ThenBy(video => video.Id).ToArray())))).ToList();

    private static bool SummaryVideoPublished(LessonVideo video) =>
        video.IsActive && video.ArchiveMode != ContentArchiveMode.HiddenFromEveryone;

    private static IEnumerable<string> SummaryStudentValues(SummaryStudent student, SummaryDataset summary) =>
        summary.Lessons.SelectMany(lesson => SummaryLessonValues(student, lesson, summary.Activity))
            .Concat(summary.Activity.StandaloneExamIds.Select(id => summary.Activity.Exams.Grades.GetValueOrDefault((student.Id, id))
                ?? (student.Grants.Any(grant => grant.GrantType == CodeType.Exam && grant.ExamId == id) ? "لم يمتحن" : "لم يسجل في الامتحان")));

    private static string[] SummaryLessonValues(SummaryStudent student, SummaryLesson lesson, SummaryActivity activity)
    {
        var accessible = lesson.Videos.Where(video => activity.Watches.For(student.Id, video.Id).Started
            || SummaryVideoPublished(video) && student.Grants.Any(grant => CoversColumn(grant,
            new(lesson.Term.PackageId, "", "", "", "", LedgerColumnKind.VideoWatchStatus,
                lesson.Term.Id, lesson.Section.Id, lesson.Lesson.Id, video.Id, VideoTypeId: video.VideoTypeId)))).ToArray();
        var watch = accessible.Length == 0 ? "لا توجد فيديوهات متاحة ضمن اشتراكه"
            : $"بدأ {accessible.Count(video => activity.Watches.For(student.Id, video.Id).Started)} من {accessible.Length} فيديو";
        var examIds = lesson.Videos.Where(video => video.ExamId.HasValue).Select(video => video.ExamId!.Value)
            .Concat(lesson.Lesson.ExamId is { } examId ? [examId] : []).Distinct().ToArray();
        var homeworkIds = activity.Homeworks.Where(homework => homework.LessonId == lesson.Lesson.Id).Select(homework => homework.Id).ToArray();
        return new[] { watch, SummaryGrades(student.Id, examIds, activity.Exams, "لا يوجد امتحان"),
            SummaryGrades(student.Id, homeworkIds, activity.HomeworkGrades, "لا يوجد واجب") }.Concat(lesson.Videos.SelectMany(video =>
            {
                if (!SummaryVideoPublished(video) && !activity.Watches.For(student.Id, video.Id).Started)
                    return new[] { "غير متاح حاليًا", "غير متاح حاليًا", "غير متاحة" };
                if (!accessible.Any(available => available.Id == video.Id)) return new[] { "غير مشترك", "غير مشترك", "غير مشترك" };
                var entry = activity.Watches.For(student.Id, video.Id);
                return new[] { entry.Status, entry.ActualMinutes, entry.Percent };
            })).ToArray();
    }

    private static string SummaryGrades(Guid studentId, Guid[] assessmentIds, SummaryGradeBook book, string none)
    {
        if (assessmentIds.Length == 0) return none;
        return string.Join("\n", assessmentIds.Select(id =>
        {
            var title = book.Titles.GetValueOrDefault(id, "تقييم");
            var grade = book.Grades.GetValueOrDefault((studentId, id), book.MissingGrade);
            return assessmentIds.Length == 1 ? grade : $"{title} [{id:N}]: {grade}";
        }));
    }

    private sealed record SummaryLesson(Term Term, ContentSection Section, Lesson Lesson, LessonVideo[] Videos);
    private sealed record SummaryStudent(Guid Id, GrantRow[] Grants);
    private sealed record SummaryRoster(string CourseName, List<StudentRow> Students, List<GrantRow> Grants,
        List<SummaryLesson> Lessons, Guid[] StandaloneExamIds);
    private sealed record SummaryDataset(string CourseName, List<StudentRow> Students, List<GrantRow> Grants, SummaryActivity Activity, List<SummaryLesson> Lessons);
    private sealed record SummaryGradeBook(string MissingGrade, Dictionary<Guid, string> Titles, Dictionary<(Guid StudentId, Guid AssessmentId), string> Grades);
    private sealed record SummaryActivity(StudentVideoWatchExportData Watches, SummaryGradeBook Exams,
        List<HomeworkRow> Homeworks, SummaryGradeBook HomeworkGrades, Guid[] StandaloneExamIds);
}

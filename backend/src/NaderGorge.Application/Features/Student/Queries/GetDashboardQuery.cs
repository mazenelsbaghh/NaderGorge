using MediatR;
using Microsoft.EntityFrameworkCore;
using NaderGorge.Application.Common;
using NaderGorge.Application.Features.Homework;
using NaderGorge.Domain.Enums;
using NaderGorge.Domain.Interfaces;

namespace NaderGorge.Application.Features.Student.Queries;

/// <summary>TeacherId limits every figure to one teacher's packages, for single-teacher student sites.</summary>
public record GetDashboardQuery(Guid UserId, Guid? TeacherId = null) : IRequest<ApiResponse<DashboardDto>>;

public record DashboardDto(
    string StudentName,
    List<ActivePackageDto> ActivePackages,
    ResumePointDto? ResumePoint,
    List<UpcomingExamDto> UpcomingExams,
    List<UpcomingHomeworkDto> UpcomingHomeworks,
    int OverallProgressPercent,
    int TotalLessonsCompleted,
    int TotalLessons,
    int CodesRedeemed,
    string? AvatarSlug
);

public record ActivePackageDto(
    Guid Id, 
    string Name, 
    string Description, 
    int LessonsCompleted, 
    int TotalLessons, 
    int ProgressPercent,
    string? ImageUrl,
    Guid TeacherId,
    string TeacherName,
    string? TeacherProfileImageUrl,
    Guid SubjectId,
    string SubjectName
);
public record ResumePointDto(Guid PackageId, string PackageName, Guid LessonId, string LessonTitle, int LessonOrder);
public record UpcomingExamDto(Guid ExamId, string ExamTitle, string LessonTitle);
public record UpcomingHomeworkDto(Guid HomeworkId, string HomeworkTitle, string LessonTitle);

public class GetDashboardQueryHandler : IRequestHandler<GetDashboardQuery, ApiResponse<DashboardDto>>
{
    private readonly IAppDbContext _db;
    private readonly IAcademicScopeService _academicScope;
    private readonly IContentArchiveAccessService _archiveAccess;

    public GetDashboardQueryHandler(IAppDbContext db, IAcademicScopeService academicScope, IContentArchiveAccessService? archiveAccess = null)
    {
        _db = db;
        _academicScope = academicScope;
        _archiveAccess = archiveAccess ?? new NaderGorge.Application.Services.ContentArchiveAccessService(db);
    }

    public async Task<ApiResponse<DashboardDto>> Handle(GetDashboardQuery request, CancellationToken ct)
    {
        var user = await _db.Users
            .AsNoTracking()
            .Where(u => u.Id == request.UserId)
            .Select(u => new { u.FullName, AvatarSlug = u.StudentProfile != null ? u.StudentProfile.AvatarSlug : null })
            .FirstOrDefaultAsync(ct);
        if (user == null) return ApiResponse<DashboardDto>.Fail("User not found");

        // Get all active access grants for user — resolve package IDs per GrantType
        var grants = await _db.StudentAccessGrants
            .AsNoTracking()
            .Where(g => g.UserId == request.UserId && g.IsActive)
            .Select(g => new { g.PackageId, g.GrantType })
            .ToListAsync(ct);

        // Only Package-level grants count as "enrolled in package" for dashboard
        var packageIds = grants
            .Where(g => g.GrantType == Domain.Enums.CodeType.Package && g.PackageId.HasValue)
            .Select(g => g.PackageId!.Value)
            .Distinct()
            .ToList();

        var academicallyEligiblePackageIds = await _academicScope.GetEligiblePackageIdsForStudentAsync(
            packageIds,
            request.UserId,
            ct);
        packageIds = await GetViewablePackageIdsAsync(
            academicallyEligiblePackageIds,
            request.UserId,
            ct);

        // Get packages with flat lesson list projected
        var packages = await _db.Packages
            .AsNoTracking()
            .Where(p => packageIds.Contains(p.Id) && (request.TeacherId == null || p.TeacherId == request.TeacherId))
            .Select(p => new {
                p.Id,
                p.Name,
                p.Description,
                p.ImageUrl,
                p.TeacherId,
                TeacherName = p.Teacher != null && p.Teacher.User != null ? p.Teacher.User.FullName : "Unknown",
                TeacherProfileImageUrl = p.Teacher != null ? p.Teacher.ProfileImageUrl : null,
                p.SubjectId,
                SubjectName = p.Subject != null ? p.Subject.Name : "Unknown",
                Lessons = p.Terms.SelectMany(t => t.Sections).SelectMany(s => s.Lessons).Select(l => new { l.Id, l.Title, l.Order }).ToList()
            })
            .ToListAsync(ct);

        var packageLessonIds = packages
            .SelectMany(package => package.Lessons)
            .Select(lesson => lesson.Id)
            .Distinct()
            .ToList();
        var academicallyEligibleLessonIds = await _academicScope.GetEligibleLessonIdsForStudentAsync(
            packageLessonIds,
            request.UserId,
            ct);
        var visibleLessonIds = await _archiveAccess.GetViewableLessonIdsAsync(
            request.UserId,
            academicallyEligibleLessonIds,
            ct);
        var completionContext = new StudentLessonCompletionContext(
            _db,
            request.UserId,
            visibleLessonIds);
        var visibleActiveVideoIds = await StudentLessonCompletionReader.GetVisibleActiveVideoIdsAsync(
            completionContext,
            _academicScope,
            _archiveAccess,
            ct);
        var completedLessonIds = await StudentLessonCompletionReader.GetCompletedLessonIdsAsync(
            completionContext,
            visibleActiveVideoIds,
            ct);

        var activePackages = new List<ActivePackageDto>();
        Guid? resumePackageId = null;
        string? resumePackageName = null;
        Guid? resumeLessonId = null;
        string? resumeLessonTitle = null;
        int resumeLessonOrder = 0;

        int totalLessonsAll = 0;
        int totalCompletedAll = 0;

        foreach (var pkg in packages)
        {
            var allLessons = pkg.Lessons
                .Where(lesson => visibleLessonIds.Contains(lesson.Id))
                .ToList();
            var completed = allLessons.Count(l => completedLessonIds.Contains(l.Id));
            var total = allLessons.Count;
            totalLessonsAll += total;
            totalCompletedAll += completed;

            var pct = total > 0 ? (int)Math.Round((double)completed / total * 100) : 0;
            activePackages.Add(new ActivePackageDto(
                pkg.Id, 
                pkg.Name, 
                pkg.Description, 
                completed, 
                total, 
                pct,
                pkg.ImageUrl,
                pkg.TeacherId,
                pkg.TeacherName,
                pkg.TeacherProfileImageUrl,
                pkg.SubjectId,
                pkg.SubjectName
            ));

            // Find resume point: first incomplete lesson in order
            if (resumeLessonId == null)
            {
                var orderedLessons = allLessons.OrderBy(l => l.Order).ToList();
                var nextLesson = orderedLessons.FirstOrDefault(l => !completedLessonIds.Contains(l.Id));
                if (nextLesson != null)
                {
                    resumePackageId = pkg.Id;
                    resumePackageName = pkg.Name;
                    resumeLessonId = nextLesson.Id;
                    resumeLessonTitle = nextLesson.Title;
                    resumeLessonOrder = nextLesson.Order;
                }
            }
        }

        // Upcoming exams: lessons with exams that haven't been passed yet
        var upcomingExams = new List<UpcomingExamDto>();
        var allLessonIds = visibleLessonIds.ToList();
        
        var lessonsWithExams = await _db.Lessons
            .AsNoTracking()
            .Where(l => allLessonIds.Contains(l.Id) && l.ExamId != null)
            .Select(l => new { l.Id, l.Title, l.ExamId })
            .ToListAsync(ct);

        var passedExamIds = await _db.StudentExamAttempts
            .AsNoTracking()
            .Where(a => a.UserId == request.UserId && a.IsPassed)
            .Select(a => a.ExamId)
            .Distinct()
            .ToListAsync(ct);

        var examIdsToCheck = lessonsWithExams
            .Where(l => l.ExamId.HasValue && !passedExamIds.Contains(l.ExamId.Value))
            .Select(l => l.ExamId!.Value)
            .Distinct()
            .ToList();

        var exams = await _db.Exams
            .AsNoTracking()
            .Where(e => examIdsToCheck.Contains(e.Id) && e.IsActive)
            .Select(e => new { e.Id, e.Title })
            .ToDictionaryAsync(e => e.Id, e => e.Title, ct);

        foreach (var lesson in lessonsWithExams)
        {
            if (lesson.ExamId.HasValue
                && exams.TryGetValue(lesson.ExamId.Value, out var examTitle)
                && await _archiveAccess.CanViewAsync(request.UserId, ContentArchiveTargetType.Exam, lesson.ExamId.Value, ct))
            {
                upcomingExams.Add(new UpcomingExamDto(lesson.ExamId.Value, examTitle, lesson.Title));
            }
        }

        var homeworkRows = await _db.Homeworks
            .ReadyForStudents()
            .AsNoTracking()
            .Where(h => allLessonIds.Contains(h.LessonId))
            .Select(h => new { h.Id, h.Title, h.LessonId, h.PassingScoreThreshold, h.TotalScore })
            .ToListAsync(ct);

        var visibleHomeworkIds = new HashSet<Guid>();
        foreach (var homework in homeworkRows)
        {
            if (await _archiveAccess.CanViewAsync(request.UserId, ContentArchiveTargetType.Homework, homework.Id, ct))
                visibleHomeworkIds.Add(homework.Id);
        }

        var gradedHomeworkIds = await _db.HomeworkSubmissions
            .AsNoTracking()
            .Where(s => s.StudentId == request.UserId && s.Status == Domain.Entities.Homework.SubmissionStatus.Graded)
            .Select(s => new { s.HomeworkId, s.OverallScore, s.PassingScoreSnapshot })
            .ToListAsync(ct);

        var upcomingHomeworks = homeworkRows
            .Where(h => visibleHomeworkIds.Contains(h.Id))
            .Where(h => !gradedHomeworkIds.Any(s => s.HomeworkId == h.Id && s.OverallScore >= (s.PassingScoreSnapshot ?? h.PassingScoreThreshold ?? 0)))
            .OrderBy(h => h.Title)
            .Take(5)
            .Select(h => new UpcomingHomeworkDto(
                h.Id,
                h.Title,
                packages.SelectMany(p => p.Lessons).FirstOrDefault(l => l.Id == h.LessonId)?.Title ?? "درس مرتبط"))
            .ToList();

        var codesRedeemed = grants.Count;
        var overallPct = totalLessonsAll > 0 ? (int)Math.Round((double)totalCompletedAll / totalLessonsAll * 100) : 0;

        ResumePointDto? resume = resumeLessonId != null
            ? new ResumePointDto(resumePackageId!.Value, resumePackageName!, resumeLessonId.Value, resumeLessonTitle!, resumeLessonOrder)
            : null;

        return ApiResponse<DashboardDto>.Ok(new DashboardDto(
            user.FullName,
            activePackages,
            resume,
            upcomingExams,
            upcomingHomeworks,
            overallPct,
            totalCompletedAll,
            totalLessonsAll,
            codesRedeemed,
            user.AvatarSlug
        ));
    }

    private async Task<List<Guid>> GetViewablePackageIdsAsync(
        IReadOnlyCollection<Guid> packageIds,
        Guid userId,
        CancellationToken ct)
    {
        var viewablePackageIds = new List<Guid>(packageIds.Count);
        foreach (var packageId in packageIds)
        {
            if (await _archiveAccess.CanViewAsync(
                    userId,
                    ContentArchiveTargetType.Package,
                    packageId,
                    ct))
            {
                viewablePackageIds.Add(packageId);
            }
        }

        return viewablePackageIds;
    }
}

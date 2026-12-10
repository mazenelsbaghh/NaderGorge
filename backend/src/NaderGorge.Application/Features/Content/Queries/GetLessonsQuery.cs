using MediatR;
using Microsoft.EntityFrameworkCore;
using NaderGorge.Application.Common;
using NaderGorge.Application.Features.Homework;
using NaderGorge.Application.Services;
using NaderGorge.Domain.Entities;
using NaderGorge.Domain.Enums;
using NaderGorge.Domain.Interfaces;
using HomeworkEntity = NaderGorge.Domain.Entities.Homework.Homework;

namespace NaderGorge.Application.Features.Content.Queries;

public record GetLessonsQuery(Guid SectionId, Guid UserId) : IRequest<ApiResponse<List<LessonSummaryDto>>>;

public record LessonSummaryDto(
    Guid Id,
    string Title,
    string Summary,
    int Order,
    bool HasAccess,
    bool IsCompleted,
    decimal Price,
    bool IsLocked = false,
    string? LockedReason = null,
    Guid? BlockingExamId = null,
    Guid? BlockingHomeworkLessonId = null,
    List<LessonVideoSummaryDto>? Videos = null,
    ContentArchiveMode ArchiveMode = ContentArchiveMode.None,
    DateTime? ArchivedAt = null,
    DateTime? SubscriberCutoffUtc = null
);

public record LessonVideoSummaryDto(
    Guid Id,
    string Title,
    int Order,
    bool HasAccess,
    bool IsUnlockedByCode,
    Guid? VideoTypeId,
    string? VideoTypeName,
    ContentArchiveMode ArchiveMode = ContentArchiveMode.None,
    DateTime? ArchivedAt = null
);

public class GetLessonsQueryHandler : IRequestHandler<GetLessonsQuery, ApiResponse<List<LessonSummaryDto>>>
{
    private readonly IAppDbContext _db;
    private readonly IAccessCheckService _access;
    private readonly IAcademicScopeService _academicScope;
    private readonly IContentArchiveAccessService _archiveAccess;

    public GetLessonsQueryHandler(IAppDbContext db, IAccessCheckService access, IAcademicScopeService academicScope, IContentArchiveAccessService? archiveAccess = null)
    {
        _db = db;
        _access = access;
        _academicScope = academicScope;
        _archiveAccess = archiveAccess ?? new NaderGorge.Application.Services.ContentArchiveAccessService(db);
    }

    public async Task<ApiResponse<List<LessonSummaryDto>>> Handle(GetLessonsQuery request, CancellationToken ct)
    {
        var section = await _db.ContentSections
            .AsNoTracking()
            .Include(cs => cs.Lessons)
                .ThenInclude(l => l.Videos.Where(v => v.IsActive))
                    .ThenInclude(v => v.VideoType)
            .FirstOrDefaultAsync(cs => cs.Id == request.SectionId, ct);

        if (section == null)
            return ApiResponse<List<LessonSummaryDto>>.Fail("Section not found");

        var lessons = section.Lessons.OrderBy(l => l.Order).ToList();
        var isPrivileged = await IsPrivilegedUserAsync(request.UserId, ct);
        if (!isPrivileged)
        {
            var academicallyEligibleLessonIds = await _academicScope.GetEligibleLessonIdsForStudentAsync(
                lessons.Select(lesson => lesson.Id).ToList(),
                request.UserId,
                ct);
            var visibleLessonIds = await _archiveAccess.GetViewableLessonIdsAsync(
                request.UserId,
                academicallyEligibleLessonIds,
                ct);
            lessons = lessons
                .Where(lesson => visibleLessonIds.Contains(lesson.Id))
                .ToList();
        }

        var lessonIds = lessons.Select(l => l.Id).ToList();
        var completionContext = new StudentLessonCompletionContext(
            _db,
            request.UserId,
            lessonIds);
        var visibleActiveVideoIds = isPrivileged
            ? null
            : await StudentLessonCompletionReader.GetVisibleActiveVideoIdsAsync(
                completionContext,
                _academicScope,
                _archiveAccess,
                ct);
        var completedLessonIds = visibleActiveVideoIds is null
            ? await StudentLessonCompletionReader.GetCompletedLessonIdsAsync(
                completionContext,
                ct)
            : await StudentLessonCompletionReader.GetCompletedLessonIdsAsync(
                completionContext,
                visibleActiveVideoIds,
                ct);

        var examGateSatisfiedIds = await _db.StudentExamAttempts
            .Where(a => a.UserId == request.UserId &&
                (a.IsPassed || a.Evaluation == ExamAccessPolicy.PendingReviewEvaluation))
            .Select(a => a.ExamId)
            .Distinct()
            .ToListAsync(ct);

        var accessibleLessonIds = await _access.GetAccessibleLessonIdsAsync(
            request.UserId,
            lessonIds,
            ct);
        var accessibleVideoIds = await _access.GetAccessibleVideoIdsAsync(
            request.UserId,
            lessons.SelectMany(lesson => lesson.Videos).Select(video => video.Id).ToArray(),
            ct);

        var blockingData = await LoadBlockingDataAsync(request.UserId, lessons, accessibleLessonIds, ct);
        var satisfiedExamIds = examGateSatisfiedIds.ToHashSet();
        var relatedLessonIds = isPrivileged ? [] : SharedLessonListings.RelatedLessonIds(lessonIds);
        var hiddenLessonIds = relatedLessonIds.Count == 0 ? [] : await new SharedLessonListings(_db)
            .GetHiddenLessonIdsAsync(request.UserId,
                await _access.GetAccessibleLessonIdsAsync(request.UserId, relatedLessonIds, ct), ct);
        var listedLessons = lessons.Where(lesson => !hiddenLessonIds.Contains(lesson.Id)).ToList();
        var links = await LessonYouTubeLinks.ResolveAsync(_db, listedLessons.Select(lesson => lesson.Summary), ct);
        var cutoffs = isPrivileged
            ? await new LessonSubscriberCutoffPolicy(_db).ReadAsync(listedLessons.Select(lesson => lesson.Id), ct)
            : new Dictionary<Guid, DateTime>();
        var dtos = new List<LessonSummaryDto>();
        var requiresPreviousAssessment = await LessonProgressionPolicy.RequiresPreviousAssessmentAsync(_db, section.Id, ct);
        foreach (var lesson in listedLessons)
        {
            var hasAccess = accessibleLessonIds.Contains(lesson.Id);
            var isCompleted = completedLessonIds.Contains(lesson.Id);
            // A separately purchased lesson must not require assessments from an unowned lesson.
            var previousLesson = section.Lessons
                .Where(candidate => candidate.Order < lesson.Order)
                .OrderByDescending(candidate => candidate.Order)
                .FirstOrDefault();
            if (!requiresPreviousAssessment || (previousLesson != null && !accessibleLessonIds.Contains(previousLesson.Id)))
                previousLesson = null;
            var blockingState = GetBlockingState(lesson, previousLesson, satisfiedExamIds, blockingData);
            var videoSummaries = new List<LessonVideoSummaryDto>();
            var videos = lesson.Videos.OrderBy(v => v.Order).ToList();
            if (visibleActiveVideoIds is not null)
            {
                videos = videos
                    .Where(video => visibleActiveVideoIds.Contains(video.Id))
                    .ToList();
            }

            foreach (var video in videos)
            {
                var hasVideoAccess = accessibleVideoIds.Contains(video.Id);
                videoSummaries.Add(new LessonVideoSummaryDto(
                    video.Id,
                    video.Title,
                    video.Order,
                    hasVideoAccess,
                    hasVideoAccess && !hasAccess,
                    video.VideoTypeId,
                    video.VideoType?.Name,
                    video.ArchiveMode,
                    video.ArchivedAt
                ));
            }

            dtos.Add(new LessonSummaryDto(
                lesson.Id,
                lesson.Title,
                links.Rewrite(lesson.Summary, lesson.Id),
                lesson.Order,
                hasAccess,
                isCompleted,
                lesson.Price,
                blockingState.IsLocked,
                blockingState.LockedReason,
                blockingState.BlockingExamId,
                blockingState.BlockingHomeworkLessonId,
                videoSummaries,
                lesson.ArchiveMode,
                lesson.ArchivedAt,
                cutoffs.TryGetValue(lesson.Id, out var cutoff) ? cutoff : null
            ));
        }

        return ApiResponse<List<LessonSummaryDto>>.Ok(dtos);
    }

    private static (bool IsLocked, string? LockedReason, Guid? BlockingExamId, Guid? BlockingHomeworkLessonId) GetBlockingState(
        Lesson lesson,
        Lesson? previousLesson,
        IReadOnlySet<Guid> examGateSatisfiedIds,
        LessonBlockingData blockingData)
    {
        if (previousLesson != null)
        {
            // 1. Check if previous lesson has a mandatory exam and if it is passed
            if (previousLesson.ExamId.HasValue)
            {
                var exam = blockingData.Exams.GetValueOrDefault(previousLesson.ExamId.Value);
                if (exam != null && exam.IsActive && exam.IsMandatory)
                {
                    var passedExam = examGateSatisfiedIds.Contains(previousLesson.ExamId.Value);

                    if (!passedExam)
                    {
                        return (
                            true,
                            $"يجب اجتياز امتحان '{exam.Title}' التابع للحصة '{previousLesson.Title}' بنجاح.",
                            exam.Id,
                            null
                        );
                    }
                }
            }

            // 1b. Check if any video in the previous lesson has a mandatory exam and if it is passed
            var prevVideoExams = blockingData.VideoExams[previousLesson.Id];

            if (prevVideoExams.Any())
            {
                var unpassedVideoExam = prevVideoExams.FirstOrDefault(e => !examGateSatisfiedIds.Contains(e.Id));
                if (unpassedVideoExam != null)
                {
                    return (
                        true,
                        $"يجب اجتياز امتحان الفيديو '{unpassedVideoExam.Title}' التابع للحصة السابقة '{previousLesson.Title}' بنجاح.",
                        unpassedVideoExam.Id,
                        null
                    );
                }
            }

            // 2. Check if previous lesson's mandatory homework is passed
            var prevHomework = blockingData.Homeworks.GetValueOrDefault(previousLesson.Id);
            if (prevHomework != null && prevHomework.IsMandatory)
            {
                var previousHomeworkAllowsContinuation = blockingData.ContinuableHomeworkIds.Contains(prevHomework.Id);
                if (!previousHomeworkAllowsContinuation)
                {
                    return (
                        true,
                        $"يجب اجتياز واجب الحصة السابقة '{prevHomework.Title}' أولاً لفتح هذه الحصة.",
                        null,
                        previousLesson.Id
                    );
                }
            }

        }

        // 3. Check if current lesson's own exam is passed
        if (lesson.ExamId.HasValue)
        {
            var exam = blockingData.Exams.GetValueOrDefault(lesson.ExamId.Value);
            if (exam != null && exam.IsActive && exam.IsMandatory)
            {
                var passedExam = examGateSatisfiedIds.Contains(lesson.ExamId.Value);

                if (!passedExam)
                {
                    return (
                        true,
                        $"يجب اجتياز امتحان الحصة الحالية '{exam.Title}' لفتح هذه الحصة.",
                        exam.Id,
                        null
                    );
                }
            }
        }


        return (false, null, null, null);
    }

    private async Task<LessonBlockingData> LoadBlockingDataAsync(
        Guid userId, IReadOnlyCollection<Lesson> lessons, IReadOnlySet<Guid> accessibleLessonIds,
        CancellationToken ct)
    {
        var previousLessonIds = lessons
            .Where(previous => accessibleLessonIds.Contains(previous.Id) && lessons.Any(lesson => lesson.Order > previous.Order))
            .Select(lesson => lesson.Id).ToArray();
        var examIds = lessons.Where(lesson => lesson.ExamId.HasValue).Select(lesson => lesson.ExamId!.Value).ToArray();
        var exams = examIds.Length == 0 ? new Dictionary<Guid, Exam>()
            : await _db.Exams.AsNoTracking().Where(exam => examIds.Contains(exam.Id)).ToDictionaryAsync(exam => exam.Id, ct);
        var videoExams = await LoadVideoExamGatesAsync(previousLessonIds, ct);
        var homeworks = await LoadHomeworkGatesAsync(userId, previousLessonIds, ct);
        var continuableIds = await GetContinuableHomeworkIdsAsync(userId, homeworks.Values.ToArray(), ct);
        return new(exams, videoExams, homeworks, continuableIds);
    }

    private async Task<ILookup<Guid, Exam>> LoadVideoExamGatesAsync(Guid[] lessonIds, CancellationToken ct)
    {
        if (lessonIds.Length == 0) return Array.Empty<Exam>().ToLookup(exam => Guid.Empty);
        var videoExams = await (
            from lesson in _db.Lessons.Where(lesson => lessonIds.Contains(lesson.Id))
            from exam in _db.Exams.Where(exam => exam.IsActive && exam.IsMandatory &&
                ((exam.LessonVideo != null && exam.LessonVideo.LessonId == lesson.Id) ||
                 _db.LessonVideos.Any(video => video.LessonId == lesson.Id && video.ExamId == exam.Id)))
            select new { LessonId = lesson.Id, Exam = exam }).AsNoTracking().ToListAsync(ct);
        return videoExams.ToLookup(row => row.LessonId, row => row.Exam);
    }

    private async Task<Dictionary<Guid, HomeworkEntity>> LoadHomeworkGatesAsync(Guid userId, Guid[] lessonIds, CancellationToken ct)
    {
        if (lessonIds.Length == 0) return [];
        var homeworks = await _db.Homeworks.AsNoTracking().ReadyForStudents()
            .Where(homework => lessonIds.Contains(homework.LessonId)).ToListAsync(ct);
        var visibleIds = await _archiveAccess.GetViewableAssessmentIdsAsync(
            userId, ContentArchiveTargetType.Homework, homeworks.Select(homework => homework.Id).ToArray(), ct);
        return homeworks.Where(homework => visibleIds.Contains(homework.Id))
            .GroupBy(homework => homework.LessonId).ToDictionary(group => group.Key, group => group.First());
    }

    private async Task<HashSet<Guid>> GetContinuableHomeworkIdsAsync(
        Guid userId, IReadOnlyCollection<HomeworkEntity> homeworks, CancellationToken ct)
    {
        var homeworkIds = homeworks.Select(homework => homework.Id).ToArray();
        if (homeworkIds.Length == 0) return [];
        var submissions = await _db.HomeworkSubmissions.AsNoTracking()
            .Where(submission => submission.StudentId == userId && homeworkIds.Contains(submission.HomeworkId) &&
                (submission.Status == NaderGorge.Domain.Entities.Homework.SubmissionStatus.Graded ||
                 submission.Status == NaderGorge.Domain.Entities.Homework.SubmissionStatus.PendingReview))
            .Select(submission => new NaderGorge.Domain.Entities.Homework.HomeworkSubmission {
                HomeworkId = submission.HomeworkId, SubmittedAt = submission.SubmittedAt, Status = submission.Status,
                OverallScore = submission.OverallScore, PassingScoreSnapshot = submission.PassingScoreSnapshot })
            .ToListAsync(ct);
        var latestSubmissions = submissions.GroupBy(submission => submission.HomeworkId)
            .ToDictionary(group => group.Key, group => group.OrderByDescending(submission => submission.SubmittedAt).First());
        return homeworks.Where(homework =>
                latestSubmissions.TryGetValue(homework.Id, out var submission) &&
                HomeworkProgressPolicy.AllowsContinuation(homework, submission))
            .Select(homework => homework.Id).ToHashSet();
    }

    private sealed record LessonBlockingData(
        IReadOnlyDictionary<Guid, Exam> Exams,
        ILookup<Guid, Exam> VideoExams,
        IReadOnlyDictionary<Guid, HomeworkEntity> Homeworks,
        IReadOnlySet<Guid> ContinuableHomeworkIds);

    private async Task<bool> IsPrivilegedUserAsync(Guid userId, CancellationToken ct)
    {
        return await _db.UserRoles
            .Include(ur => ur.Role)
            .Where(ur => ur.UserId == userId)
            .AnyAsync(ur =>
                ur.Role.Type == RoleType.Admin ||
                ur.Role.Type == RoleType.Assistant ||
                ur.Role.Type == RoleType.AssistantReviewer ||
                ur.Role.Type == RoleType.AssistantAcademic ||
                ur.Role.Type == RoleType.Supervisor ||
                ur.Role.Type == RoleType.Staff ||
                ur.Role.Type == RoleType.Teacher,
                ct);
    }
}

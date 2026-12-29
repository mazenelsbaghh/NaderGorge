using NaderGorge.Application.Features.Assessments;
using MediatR;
using Microsoft.EntityFrameworkCore;
using NaderGorge.Application.Common;
using NaderGorge.Domain.Enums;
using NaderGorge.Domain.Interfaces;
using NaderGorge.Domain.Entities.Homework;

namespace NaderGorge.Application.Features.Student.Queries;

public record GetMistakesQuery(Guid UserId, int Skip = 0, int Take = 10, Guid? TeacherId = null, Guid? TermId = null) : IRequest<ApiResponse<StudentMistakesDto>>;

public record MistakeTermDto(Guid TermId, string TermTitle, Guid PackageId, string PackageName);

public record StudentMistakesDto(
    int TotalExamMistakes,
    int ExamsWithMistakes,
    int WeakHomeworkCount,
    List<ExamMistakeGroupDto> ExamMistakes,
    List<HomeworkWeaknessDto> HomeworkWeaknesses,
    int TotalHomeworkMistakes,
    List<HomeworkMistakeGroupDto> HomeworkMistakes,
    bool HasMore,
    List<MistakeTermDto> Terms
);

public record ExamMistakeGroupDto(
    Guid ExamId,
    string ExamTitle,
    Guid? PackageId,
    string PackageName,
    Guid? LessonId,
    string LessonTitle,
    bool PassedEventually,
    DateTime LastMistakeAt,
    int MistakesCount,
    decimal? LatestScore,
    decimal? LatestTotalScore,
    string? LatestEvaluation,
    List<ExamMistakeItemDto> Items
);

public record ExamMistakeItemDto(
    Guid ExamQuestionId,
    int QuestionOrder,
    string QuestionText,
    string? YourAnswer,
    string? CorrectAnswer,
    int TimesMissed,
    DateTime LastMissedAt,
    bool CanRevealCorrectAnswer,
    string? AiFeedback = null
);

public record HomeworkWeaknessDto(
    Guid HomeworkId,
    string HomeworkTitle,
    Guid? PackageId,
    string PackageName,
    Guid LessonId,
    string LessonTitle,
    decimal? Score,
    decimal? PassingScore,
    string Status,
    string? AssistantNotes
);

public class GetMistakesQueryHandler : IRequestHandler<GetMistakesQuery, ApiResponse<StudentMistakesDto>>
{
    private readonly IAppDbContext _db;
    private readonly IAcademicScopeService _academicScope;

    private readonly IAccessCheckService _access;
    private readonly IContentArchiveAccessService _archiveAccess;

    public GetMistakesQueryHandler(IAppDbContext db, IAcademicScopeService academicScope,
        IAccessCheckService access, IContentArchiveAccessService archiveAccess)
    {
        _db = db;
        _academicScope = academicScope;
        _access = access;
        _archiveAccess = archiveAccess;
    }

    public async Task<ApiResponse<StudentMistakesDto>> Handle(GetMistakesQuery request, CancellationToken ct)
    {
        request = request with { Skip = Math.Max(0, request.Skip), Take = Math.Clamp(request.Take, 1, 50) };
        var scope = new MistakeScope(_db, _academicScope, _access, _archiveAccess,
            request.UserId, request.TeacherId, request.TermId);
        var (eligibleMistakeExamIds, examLessons) = await scope.ExamsAsync(ct);
        var lessonByExamId = examLessons
            .GroupBy(l => l.ExamId)
            .ToDictionary(g => g.Key, g => g.OrderBy(l => l.Id).First());

        // 1. Direct counts on DB after current academic eligibility is applied
        var totalExamMistakes = await _db.StudentAnswers
            .AsNoTracking()
            .CountAsync(sa =>
                sa.Attempt.UserId == request.UserId &&
                !sa.IsCorrect && !sa.IsExcludedFromScore &&
                eligibleMistakeExamIds.Contains(sa.Attempt.ExamId),
                ct);

        var examsWithMistakes = eligibleMistakeExamIds.Count;

        // 2. Fetch only paged exam IDs that have mistakes
        var pagedExamIds = eligibleMistakeExamIds
            .OrderByDescending(id => id)
            .Skip(request.Skip)
            .Take(request.Take)
            .ToList();

        var attempts = await _db.StudentExamAttempts
            .AsNoTracking()
            .Where(a => a.UserId == request.UserId && pagedExamIds.Contains(a.ExamId))
            .ToListAsync(ct);

        var attemptIds = attempts.Select(a => a.Id).ToList();
        var essayFeedback = (await _db.EssaySubmissions.AsNoTracking()
            .Where(e => e.StudentId == request.UserId && attemptIds.Contains(e.StudentExamAttemptId)
                && e.Status == NaderGorge.Domain.Entities.EssaySubmissionStatus.TeacherGraded)
            .Select(e => new { e.StudentExamAttemptId, e.QuestionId, e.AnswerText, e.AiFeedback, e.UpdatedAt, e.CreatedAt })
            .ToListAsync(ct))
            .GroupBy(e => (e.StudentExamAttemptId, e.QuestionId))
            .ToDictionary(g => g.Key, g => g.OrderByDescending(e => e.UpdatedAt ?? e.CreatedAt).First());

        var exams = await _db.Exams
            .AsNoTracking()
            .Where(e => pagedExamIds.Contains(e.Id))
            .Select(e => new {
                e.Id,
                e.Title,
                e.TotalScore,
                e.ShowScoreToStudents,
                Questions = e.ExamQuestions.Select(eq => new {
                    eq.Id,
                    eq.Order,
                    eq.QuestionBankItemId,
                    QuestionText = eq.Question.Text,
                    Options = eq.Question.Options.Select(o => new {
                        o.Id,
                        o.Text,
                        o.IsCorrect
                    }).ToList()
                }).ToList()
            })
            .ToListAsync(ct);

        var answers = attemptIds.Count == 0
            ? new List<NaderGorge.Domain.Entities.StudentAnswer>()
            : await _db.StudentAnswers
                .AsNoTracking()
                .Where(a => attemptIds.Contains(a.StudentExamAttemptId))
                .ToListAsync(ct);

        foreach (var attempt in attempts)
            attempt.Answers = answers.Where(answer => answer.StudentExamAttemptId == attempt.Id).ToList();

        var examById = exams.ToDictionary(e => e.Id);
        var attemptsById = attempts.ToDictionary(a => a.Id);
        var passedExamIds = attempts.Where(attempt => attempt.DefinitionSnapshotJson is not null
                && AssessmentAttemptScaleNormalizer.Project(attempt).IsPassed)
            .Select(attempt => attempt.ExamId).Distinct().ToList();
        var passedExamsSet = passedExamIds.ToHashSet();

        var examMistakeGroups = answers
            .Where(a => !a.IsCorrect && !a.IsExcludedFromScore && attemptsById.ContainsKey(a.StudentExamAttemptId))
            .GroupBy(a => attemptsById[a.StudentExamAttemptId].ExamId)
            .Select(group =>
            {
                if (!examById.TryGetValue(group.Key, out var exam))
                    return null;

                lessonByExamId.TryGetValue(group.Key, out var lesson);
                var latestAttempt = attempts
                    .Where(a => a.ExamId == group.Key)
                    .OrderByDescending(a => a.UpdatedAt ?? a.CreatedAt)
                    .FirstOrDefault();
                var latestScale = latestAttempt?.DefinitionSnapshotJson is null
                    ? null : AssessmentAttemptScaleNormalizer.Project(latestAttempt);

                var items = group
                    .GroupBy(answer => answer.ExamQuestionId)
                    .Select(questionGroup =>
                    {
                        var examQuestion = exam.Questions.FirstOrDefault(q => q.Id == questionGroup.Key);
                        if (examQuestion == null)
                            return null;

                        var latestWrongAnswer = questionGroup
                            .OrderByDescending(answer => attemptsById[answer.StudentExamAttemptId].UpdatedAt ?? attemptsById[answer.StudentExamAttemptId].CreatedAt)
                            .First();

                        essayFeedback.TryGetValue((latestWrongAnswer.StudentExamAttemptId, examQuestion.QuestionBankItemId), out var essay);
                        var selectedOption = examQuestion.Options.FirstOrDefault(option => option.Id == latestWrongAnswer.SelectedOptionId);
                        var correctOption = examQuestion.Options.FirstOrDefault(option => option.IsCorrect);
                        var lastMissedAt = attemptsById[latestWrongAnswer.StudentExamAttemptId].UpdatedAt
                            ?? attemptsById[latestWrongAnswer.StudentExamAttemptId].CreatedAt;

                        return new ExamMistakeItemDto(
                            examQuestion.Id,
                            examQuestion.Order,
                            examQuestion.QuestionText,
                            essay?.AnswerText ?? selectedOption?.Text ?? latestWrongAnswer.SubmittedText,
                            passedExamsSet.Contains(group.Key) ? correctOption?.Text : null,
                            questionGroup.Count(),
                            lastMissedAt,
                            passedExamsSet.Contains(group.Key),
                            passedExamsSet.Contains(group.Key) ? essay?.AiFeedback : null
                        );
                    })
                    .Where(item => item != null)
                    .Cast<ExamMistakeItemDto>()
                    .OrderByDescending(item => item.LastMissedAt)
                    .ThenBy(item => item.QuestionOrder)
                    .ToList();

                if (items.Count == 0)
                    return null;

                return new ExamMistakeGroupDto(
                    group.Key,
                    exam.Title,
                    lesson?.PackageId,
                    lesson?.PackageName ?? "بدون باقة",
                    lesson?.Id,
                    lesson?.Title ?? "بدون درس",
                    passedExamsSet.Contains(group.Key),
                    items.Max(item => item.LastMissedAt),
                    items.Sum(item => item.TimesMissed),
                    exam.ShowScoreToStudents ? latestScale?.ScoreAchieved : null,
                    exam.ShowScoreToStudents ? latestScale?.Definition.TotalScore : null,
                    latestAttempt?.Evaluation,
                    items
                );
            })
            .Where(group => group != null)
            .Cast<ExamMistakeGroupDto>()
            .OrderByDescending(group => group.LastMistakeAt)
            .ToList();

        // 3. Fetch homework weaknesses with pagination using projections
        var homeworkSubmissions = await _db.HomeworkSubmissions
            .AsNoTracking()
            .Where(s => s.StudentId == request.UserId
                && scope.Lessons.Any(lesson => lesson.Id == s.Homework.LessonId))
            .Select(s => new {
                s.HomeworkId,
                HomeworkTitle = s.Homework.Title,
                HomeworkLessonId = s.Homework.LessonId,
                HomeworkPassingScoreThreshold = s.PassingScoreSnapshot ?? s.Homework.PassingScoreThreshold,
                s.OverallScore,
                s.Homework.ShowScoreToStudents,
                s.Status,
                s.AssistantNotes
            })
            .ToListAsync(ct);

        var homeworkLessonIds = homeworkSubmissions.Select(s => s.HomeworkLessonId).Distinct().ToList();
        var eligibleHomeworkLessonIds = await _academicScope.GetEligibleLessonIdsForStudentAsync(
            homeworkLessonIds, request.UserId, ct);
        homeworkSubmissions = homeworkSubmissions
            .Where(s => eligibleHomeworkLessonIds.Contains(s.HomeworkLessonId))
            .ToList();

        var homeworkLessons = eligibleHomeworkLessonIds.Count == 0
            ? new Dictionary<Guid, (Guid? PackageId, string PackageName, string LessonTitle)>()
            : (await _db.Lessons
                .AsNoTracking()
                .Where(l => eligibleHomeworkLessonIds.Contains(l.Id))
                .Select(l => new {
                    l.Id,
                    l.Title,
                    PackageId = l.ContentSection.Term.PackageId,
                    PackageName = l.ContentSection.Term.Package != null ? l.ContentSection.Term.Package.Name : "بدون باقة"
                })
                .ToListAsync(ct))
                .ToDictionary(l => l.Id, l => (PackageId: (Guid?)l.PackageId, PackageName: l.PackageName, LessonTitle: l.Title));

        var weakHomeworkCandidates = homeworkSubmissions
            .Where(s =>
                s.Status == NaderGorge.Domain.Entities.Homework.SubmissionStatus.Missed ||
                (s.HomeworkPassingScoreThreshold.HasValue &&
                 s.Status == NaderGorge.Domain.Entities.Homework.SubmissionStatus.Graded &&
                 s.OverallScore < s.HomeworkPassingScoreThreshold.Value))
            .ToList();

        var weakHomeworkCount = weakHomeworkCandidates.Count;

        var weakHomework = weakHomeworkCandidates
            .Select(s =>
            {
                homeworkLessons.TryGetValue(s.HomeworkLessonId, out var lessonInfo);

                return new HomeworkWeaknessDto(
                    s.HomeworkId,
                    s.HomeworkTitle,
                    lessonInfo.PackageId,
                    lessonInfo.PackageName ?? "بدون باقة",
                    s.HomeworkLessonId,
                    lessonInfo.LessonTitle ?? "بدون درس",
                    s.ShowScoreToStudents ? s.OverallScore : null,
                    s.ShowScoreToStudents ? s.HomeworkPassingScoreThreshold : null,
                    s.Status.ToString(),
                    s.AssistantNotes
                );
            })
            .OrderByDescending(item => item.Status == "Missed")
            .ThenByDescending(item => item.Score)
            .ThenBy(item => item.HomeworkId)
            .Skip(request.Skip)
            .Take(request.Take)
            .ToList();

        var homeworkMistakes = await ReadHomeworkMistakesAsync(scope, homeworkLessons.ToDictionary(entry => entry.Key, entry => entry.Value.PackageId), ct);
        // The first unfiltered response supplies the picker for all subsequent pages.
        var terms = request is { TermId: null, Skip: 0 }
            ? await ReadTermsAsync(request, examLessons.Select(l => l.Id)
                .Concat(weakHomeworkCandidates.Select(s => s.HomeworkLessonId))
                .Concat(homeworkMistakes.Select(h => h.LessonId)), ct)
            : [];
        return ApiResponse<StudentMistakesDto>.Ok(new StudentMistakesDto(
            totalExamMistakes,
            examsWithMistakes,
            weakHomeworkCount,
            examMistakeGroups,
            weakHomework,
            homeworkMistakes.Sum(group => group.Items.Count),
            homeworkMistakes.Skip(request.Skip).Take(request.Take).ToList(),
            Math.Max(examsWithMistakes, Math.Max(weakHomeworkCount, homeworkMistakes.Count)) > (long)request.Skip + request.Take,
            terms
        ));
    }

    private async Task<List<MistakeTermDto>> ReadTermsAsync(GetMistakesQuery request,
        IEnumerable<Guid> reviewLessonIds, CancellationToken ct)
    {
        // Include accessible courses even before the first mistake, plus the student's review history.
        var now = DateTime.UtcNow;
        var grants = _db.StudentAccessGrants.Where(g => g.UserId == request.UserId && g.IsActive
            && (g.ExpiresAt == null || g.ExpiresAt > now));
        var enrolled = await _db.Lessons
            .Where(l => !l.ContentSection.Term.IsSystemContainer &&
                (request.TeacherId == null || l.ContentSection.Term.Package.TeacherId == request.TeacherId) &&
                grants.Any(g => (g.GrantType == CodeType.Package && g.PackageId == l.ContentSection.Term.PackageId)
                    || (g.GrantType == CodeType.Term && g.TermId == l.ContentSection.TermId)
                    || (g.GrantType == CodeType.Month && g.ContentSectionId == l.ContentSectionId)
                    || (g.GrantType == CodeType.Lesson && g.LessonId == l.Id)))
            .Select(l => l.Id).ToListAsync(ct);
        var accessible = await _access.GetAccessibleLessonIdsAsync(request.UserId, enrolled, ct);
        var lessonIds = accessible.Concat(reviewLessonIds).ToHashSet();
        // Individual video grants can permit review without unlocking the whole lesson.
        var videos = await _db.VideoLearningEntries
            .Where(e => e.StudentId == request.UserId && e.SourceRevision == e.LessonVideo.SourceRevision
                && (e.Kind == "understanding" || e.Kind == "answer" || e.Kind == "mastery")
                && !lessonIds.Contains(e.LessonVideo.LessonId)
                && (request.TeacherId == null || e.LessonVideo.Lesson.ContentSection.Term.Package.TeacherId == request.TeacherId))
            .Select(e => new { e.LessonVideoId, e.LessonVideo.LessonId }).Distinct().ToListAsync(ct);
        if (videos.Count > 0)
        {
            var allowed = await _access.GetAccessibleVideoIdsAsync(request.UserId, videos.Select(v => v.LessonVideoId).ToArray(), ct);
            lessonIds.UnionWith(videos.Where(v => allowed.Contains(v.LessonVideoId)).Select(v => v.LessonId));
        }

        return await _db.Terms
            .Where(t => !t.IsSystemContainer && (request.TeacherId == null || t.Package.TeacherId == request.TeacherId)
                && t.Sections.Any(s => s.Lessons.Any(l => lessonIds.Contains(l.Id))))
            .OrderBy(t => t.Package.Name).ThenBy(t => t.PackageId).ThenBy(t => t.Order).ThenBy(t => t.Id)
            .Select(t => new MistakeTermDto(t.Id, t.Title, t.PackageId, t.Package.Name))
            .ToListAsync(ct);
    }

    private static async Task<List<HomeworkMistakeGroupDto>> ReadHomeworkMistakesAsync(
        MistakeScope scope, Dictionary<Guid, Guid?> eligibleLessonIds, CancellationToken ct)
    {
        var submissions = await scope.ReviewableHomeworkAsync(eligibleLessonIds.Keys.ToList(), ct);
        var groups = new List<HomeworkMistakeGroupDto>();
        foreach (var submission in submissions)
        {
            var review = HomeworkMistakeReview.Create(submission, eligibleLessonIds.GetValueOrDefault(submission.Homework.LessonId));
            if (review.Items.Count > 0) groups.Add(review);
        }
        return groups;
    }
}

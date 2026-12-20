using MediatR;
using NaderGorge.Application.Features.Assessments;
using Microsoft.EntityFrameworkCore;
using NaderGorge.Application.Common;
using NaderGorge.Application.Features.Homework;
using NaderGorge.Application.Services;
using NaderGorge.Domain.Entities;
using NaderGorge.Domain.Enums;
using NaderGorge.Domain.Interfaces;

namespace NaderGorge.Application.Features.Exams.Commands;

public record StartExamAttemptCommand(Guid ExamId, Guid UserId) : IRequest<ApiResponse<ActiveExamAttemptDto>>;

public record ActiveExamAttemptDto(
    Guid AttemptId,
    string Title,
    string Description,
    DateTime StartedAt,
    int? DurationMinutes,
    int? RemainingSeconds,
    decimal TotalScore,
    Guid? LessonId,
    Guid? PackageId,
    List<ExamQuestionViewDto> Questions,
    Guid? RevisionId = null,
    bool AllowEssayPhotos = false
);

public record ExamQuestionViewDto(Guid Id, string Text, string Type, decimal Points, string? HintText, string? ImageUrl, string? BaseText, int? MistakeStartIndex, int? MistakeEndIndex, List<QuestionOptionViewDto> Options);
public record QuestionOptionViewDto(Guid Id, string Text);

public class StartExamAttemptCommandHandler : IRequestHandler<StartExamAttemptCommand, ApiResponse<ActiveExamAttemptDto>>
{
    private readonly IAppDbContext _db;
    private readonly IAccessCheckService _access;
    private readonly IGiftUsageService? _giftUsage;
    private readonly IContentArchiveAccessService _archiveAccess;

    public StartExamAttemptCommandHandler(
        IAppDbContext db,
        IAccessCheckService access,
        IGiftUsageService? giftUsage = null,
        IContentArchiveAccessService? archiveAccess = null)
    {
        _db = db;
        _access = access;
        _giftUsage = giftUsage;
        _archiveAccess = archiveAccess ?? new ContentArchiveAccessService(db);
    }

    public async Task<ApiResponse<ActiveExamAttemptDto>> Handle(StartExamAttemptCommand request, CancellationToken ct)
    {
        var singleAttemptOnly = await _db.Exams.AnyAsync(exam => exam.Id == request.ExamId && exam.SingleAttemptOnly, ct);
        if (!singleAttemptOnly || _db is not DbContext context
            || context.Database.ProviderName != "Npgsql.EntityFrameworkCore.PostgreSQL")
            return await StartOnce(request, singleAttemptOnly, ct);

        // Concurrent starts must resume the same attempt instead of consuming two attempts.
        return await SerializationRetryHelper.ExecuteAsync(async retryCt =>
        {
            _db.ClearTrackedChanges();
            await using var transaction = await _db.BeginTransactionAsync(System.Data.IsolationLevel.Serializable, retryCt);
            var response = await StartOnce(request, singleAttemptOnly, retryCt);
            await transaction.CommitAsync(retryCt);
            return response;
        }, ct);
    }

    private static List<ExamQuestion> DrawDefaultQuestions(Exam exam, Random random)
    {
        IEnumerable<ExamQuestion> ordered = exam.IsRandomized
            ? exam.ExamQuestions.OrderBy(_ => random.Next())
            : exam.ExamQuestions.OrderBy(question => question.Order).ThenBy(question => question.Id);

        return (exam.DisplayQuestionCount is > 0 ? ordered.Take(exam.DisplayQuestionCount.Value) : ordered).ToList();
    }

    private async Task<ApiResponse<ActiveExamAttemptDto>> StartOnce(StartExamAttemptCommand request, bool singleAttemptOnly, CancellationToken ct)
    {
        var examStatus = await _db.Exams.Where(exam => exam.Id == request.ExamId).Select(exam => (bool?)exam.IsActive).FirstOrDefaultAsync(ct);
        if (examStatus == false)
            return ApiResponse<ActiveExamAttemptDto>.Fail("هذا الامتحان معطل حالياً.");
        var hasAccess = await _access.HasAccessToExamAsync(request.UserId, request.ExamId, ct);
        if (!hasAccess)
        {
            return ApiResponse<ActiveExamAttemptDto>.Fail("You do not have access to this exam.");
        }

        var lesson = await _db.Lessons
            .Include(l => l.ContentSection)
            .ThenInclude(cs => cs.Term)
            .FirstOrDefaultAsync(l => l.ExamId == request.ExamId, ct);

        if (lesson == null)
        {
            var video = await _db.LessonVideos.FirstOrDefaultAsync(v => v.ExamId == request.ExamId, ct);
            if (video == null)
            {
                var examEntity = await _db.Exams.FirstOrDefaultAsync(e => e.Id == request.ExamId, ct);
                if (examEntity?.LessonVideoId != null)
                {
                    video = await _db.LessonVideos.FirstOrDefaultAsync(v => v.Id == examEntity.LessonVideoId.Value, ct);
                }
            }

            if (video != null)
            {
                lesson = await _db.Lessons
                    .Include(l => l.ContentSection)
                    .ThenInclude(cs => cs.Term)
                    .FirstOrDefaultAsync(l => l.Id == video.LessonId, ct);
            }
        }

        if (lesson != null && await LessonProgressionPolicy.RequiresPreviousAssessmentAsync(_db, lesson.ContentSectionId, ct))
        {
            // Find previous lesson
            var previousLesson = await _db.Lessons
                .Where(l => l.ContentSectionId == lesson.ContentSectionId && l.Order < lesson.Order)
                .OrderByDescending(l => l.Order)
                .FirstOrDefaultAsync(ct);

            if (previousLesson != null &&
                await _access.HasAccessToLessonAsync(request.UserId, previousLesson.Id, ct))
            {
                // 1. Previous exam
                if (previousLesson.ExamId.HasValue)
                {
                    var prevExam = await _db.Exams.FindAsync(new object[] { previousLesson.ExamId.Value }, ct);
                    if (prevExam != null && prevExam.IsActive && prevExam.IsMandatory)
                    {
                        var passedExam = await _db.StudentExamAttempts
                            .AnyAsync(a => a.UserId == request.UserId && a.ExamId == previousLesson.ExamId.Value && a.IsPassed, ct);

                        if (!passedExam)
                        {
                            var attemptedExam = await _db.StudentExamAttempts
                                .AnyAsync(a => a.UserId == request.UserId && a.ExamId == previousLesson.ExamId.Value, ct);

                            string reason = attemptedExam
                                ? $"يجب اجتياز امتحان '{prevExam.Title}' التابع للحصة '{previousLesson.Title}' بنجاح أولاً."
                                : $"يجب حل امتحان '{prevExam.Title}' التابع للحصة '{previousLesson.Title}' أولاً.";

                            return ApiResponse<ActiveExamAttemptDto>.Fail(reason);
                        }
                    }
                }

                // 2. Previous homework
                var prevHomework = await _db.Homeworks
                    .Where(h => h.LessonId == previousLesson.Id)
                    .FirstAccessibleToStudentAsync(request.UserId, _access, _archiveAccess, ct);
                if (prevHomework != null && prevHomework.IsMandatory)
                {
                    var prevHwSubmission = await _db.HomeworkSubmissions
                        .Where(s => s.StudentId == request.UserId && s.HomeworkId == prevHomework.Id)
                        .OrderByDescending(s => s.SubmittedAt)
                        .FirstOrDefaultAsync(ct);

                    bool previousHomeworkAllowsContinuation = HomeworkProgressPolicy.AllowsContinuation(prevHomework, prevHwSubmission);

                    if (!previousHomeworkAllowsContinuation)
                    {
                        string reason = prevHwSubmission == null
                            ? $"يجب حل واجب الحصة السابقة '{prevHomework.Title}' أولاً."
                            : $"يجب اجتياز واجب الحصة السابقة '{prevHomework.Title}' أولاً.";

                        return ApiResponse<ActiveExamAttemptDto>.Fail(reason);
                    }
                }
            }


        }

        var exam = await _db.Exams
            .Include(e => e.ExamQuestions.Where(q => !q.IsRetired))
            .ThenInclude(eq => eq.Question)
            .ThenInclude(q => q.Options.Where(o => !o.IsRetired))
            .FirstOrDefaultAsync(e => e.Id == request.ExamId, ct);

        if (exam == null)
            return ApiResponse<ActiveExamAttemptDto>.Fail("Exam not found");

        // ── Idempotency: reuse an existing in-progress attempt ───────────────
        // An attempt with Evaluation != null was already submitted (see SubmitExamCommand)
        var existingAttempt = await _db.StudentExamAttempts
            .OrderByDescending(a => a.CreatedAt).ThenByDescending(a => a.Id)
            .FirstOrDefaultAsync(a => a.UserId == request.UserId
                                   && a.ExamId == request.ExamId
                                   && !a.IsPassed
                                   && a.Evaluation == null, ct);

        var requiresCompletion = existingAttempt?.DefinitionSnapshotJson is { } definitionJson
            && AssessmentDefinitionSnapshot.Read(definitionJson, "exam", request.ExamId).Revision?.RequiresCompletion == true;

        if (singleAttemptOnly && !requiresCompletion && await _db.StudentExamAttempts.AnyAsync(attempt =>
            attempt.UserId == request.UserId && attempt.ExamId == request.ExamId
            && (attempt.SubmittedAt != null || attempt.Evaluation != null
                || _db.EssaySubmissions.Any(essay => essay.StudentExamAttemptId == attempt.Id)), ct))
            return ApiResponse<ActiveExamAttemptDto>.Fail("هذا الامتحان يسمح بمحاولة واحدة فقط. يمكنك مراجعة نتيجتك أو التواصل مع الدعم.", ["EXAM_ATTEMPT_LIMIT_REACHED"]);

        var hasPassedExam = await _db.StudentExamAttempts
            .AnyAsync(a => a.UserId == request.UserId && a.ExamId == request.ExamId && a.IsPassed, ct);

        if (hasPassedExam)
            return ApiResponse<ActiveExamAttemptDto>.Fail("لقد اجتزت هذا الامتحان بالفعل.");

        StudentExamAttempt attempt;
        var random = new Random();
        List<ExamQuestion> selectedQuestions;

        if (existingAttempt != null)
        {
            await _db.Entry(existingAttempt).Collection(a => a.Answers).LoadAsync(ct);
            try
            {
                if (AssessmentAttemptScaleNormalizer.Normalize(existingAttempt))
                    await _db.SaveChangesAsync(ct);
            }
            catch (InvalidOperationException error)
            {
                return ApiResponse<ActiveExamAttemptDto>.Fail(error.Message);
            }
            var revision = existingAttempt.DefinitionSnapshotJson is null ? null
                : AssessmentDefinitionSnapshot.Read(existingAttempt.DefinitionSnapshotJson, "exam", existingAttempt.ExamId);
            if (revision?.Revision?.RequiresCompletion == true)
            {
                var started = await new ExamRevisionCompletion(_db).Start(existingAttempt.Id, request.UserId, ct);
                if (!started.Success) return ApiResponse<ActiveExamAttemptDto>.Fail(started.Message ?? "تعذر بدء الاستكمال.");
                existingAttempt = await _db.StudentExamAttempts.SingleAsync(a => a.Id == existingAttempt.Id, ct);
                await _db.Entry(existingAttempt).Collection(a => a.Answers).LoadAsync(ct);
                revision = started.Data;
            }
            exam = AssessmentDefinitionSnapshot.ResolveExam(exam, existingAttempt.DefinitionSnapshotJson);
            if (revision?.Revision?.RequiresCompletion != true && exam.DurationMinutes.HasValue && existingAttempt.StartedAt.HasValue)
            {
                var timeAllowed = TimeSpan.FromMinutes(exam.DurationMinutes.Value).Add(TimeSpan.FromSeconds(60));
                var timeTaken = DateTime.UtcNow - existingAttempt.StartedAt.Value;
                if (timeTaken > timeAllowed)
                {
                    existingAttempt.IsTimeExpired = true;
                    existingAttempt.ScoreAchieved = 0;
                    existingAttempt.IsPassed = false;
                    existingAttempt.Evaluation = "انتهى الوقت";
                    await _db.SaveChangesAsync(ct);

                    return ApiResponse<ActiveExamAttemptDto>.Fail("لقد انتهى وقت المحاولة السابقة وتعتبر غير مجتازة.");
                }
            }

            attempt = existingAttempt;
            // Load previously assigned questions from placeholders
            var assignedQuestionIds = attempt.Answers.Select(a => a.ExamQuestionId).ToHashSet();
            selectedQuestions = exam.ExamQuestions.Where(eq => assignedQuestionIds.Contains(eq.Id)).ToList();
            if (revision?.Revision?.RequiresCompletion == true)
            {
                var required = revision.Revision.Answers.Where(a => a.RequiresCompletion && !a.Excluded).Select(a => a.QuestionId).ToHashSet();
                selectedQuestions = selectedQuestions.Where(q => required.Contains(q.Id)).ToList();
            }
        }
        else
        {
            await using var transaction = _db is DbContext existingContext && existingContext.Database.CurrentTransaction != null
                ? null : await _db.BeginTransactionAsync(System.Data.IsolationLevel.Serializable, ct);
            var draw = new ExamQuestionDraw(exam.IsRandomized, exam.DisplayQuestionCount, exam.TotalScore, exam.EssayGradingMode);
            var configuredCount = await draw.ReadMultipleChoiceCountAsync(_db, exam.Id, ct);
            var multipleChoiceCount = configuredCount is null ? null : draw.ResolveMultipleChoiceCount(configuredCount,
                exam.ExamQuestions.Select(q => new ExamDrawQuestion(q.Question.Type, q.Points)).ToArray());
            if (configuredCount is not null && multipleChoiceCount is null)
                return ApiResponse<ActiveExamAttemptDto>.Fail(ExamQuestionDraw.InvalidMixMessage);

            selectedQuestions = multipleChoiceCount is { } count
                ? ExamQuestionDraw.Sample(exam.ExamQuestions, count, random)
                : DrawDefaultQuestions(exam, random);
            var snapshot = AssessmentDefinitionSnapshot.FromExam(exam, selectedQuestions) with
            {
                HasFixedQuestionMix = multipleChoiceCount.HasValue
            };

            // Create a fresh attempt
            attempt = new StudentExamAttempt
            {
                UserId = request.UserId,
                ExamId = request.ExamId,
                StartedAt = DateTime.UtcNow,
                ScoreAchieved = 0,
                IsTimeExpired = false,
                DefinitionSnapshotJson = snapshot.ToJson(),
                Answers = new List<StudentAnswer>()
            };

            _db.StudentExamAttempts.Add(attempt);
            await _db.SaveChangesAsync(ct);

            var answerPlaceholders = selectedQuestions
                .Select(examQuestion => new StudentAnswer
                {
                    Id = Guid.NewGuid(),
                    StudentExamAttemptId = attempt.Id,
                    ExamQuestionId = examQuestion.Id,
                    HintUsed = false,
                    IsCorrect = false,
                    PointsAwarded = 0
                })
                .ToList();

            _db.StudentAnswers.AddRange(answerPlaceholders);
            if (_giftUsage != null)
            {
                await _giftUsage.TryConsumeAsync(request.UserId, Domain.Enums.GiftTargetType.Exam, request.ExamId, ct);
            }
            await _db.SaveChangesAsync(ct);
            if (transaction != null) await transaction.CommitAsync(ct);
        }

        exam = AssessmentDefinitionSnapshot.ResolveExam(exam, attempt.DefinitionSnapshotJson);
        var activeRevision = attempt.DefinitionSnapshotJson is null ? null
            : AssessmentDefinitionSnapshot.Read(attempt.DefinitionSnapshotJson, "exam", attempt.ExamId);

        // Return the active subset
        var selectedQuestionIds = selectedQuestions.Select(question => question.Id).ToHashSet();
        var baseQuery = exam.ExamQuestions.Where(question => selectedQuestionIds.Contains(question.Id));
        if (activeRevision?.HasFixedQuestionMix == true)
        {
            baseQuery = baseQuery.Where(question => question.Question.Type == QuestionType.MCQ).OrderBy(_ => random.Next())
                .Concat(baseQuery.Where(question => question.Question.Type != QuestionType.MCQ).OrderBy(question => question.Order).ThenBy(question => question.Id));
        }
        else if (exam.IsRandomized)
        {
            baseQuery = baseQuery.OrderBy(x => random.Next());
        }
        else
        {
            baseQuery = baseQuery.OrderBy(q => q.Order);
        }

        var questionDtos = baseQuery.Select(eq =>
        {
            var options = QuestionOptionOrdering.InAuthoredOrder(eq.Question.Options)
                .Select(o => new QuestionOptionViewDto(o.Id, o.Text))
                .ToList();

            string? baseText = null;
            int? mistakeStartIndex = null;
            int? mistakeEndIndex = null;
            if (eq.Question is FindTheMistakeQuestion ftm)
            {
                baseText = ftm.BaseText;
                mistakeStartIndex = ftm.MistakeStartIndex;
                mistakeEndIndex = ftm.MistakeEndIndex;
            }

            return new ExamQuestionViewDto(eq.Id, eq.Question.Text, eq.Question.Type.ToString(), eq.Points, eq.Question.HintText, eq.Question.ImageUrl, baseText, mistakeStartIndex, mistakeEndIndex, options);
        }).ToList();


        var startedAt = attempt.StartedAt ?? DateTime.UtcNow;

        int? remainingSeconds = null;
        if (exam.DurationMinutes.HasValue)
        {
            var timeAllowed = TimeSpan.FromMinutes(exam.DurationMinutes.Value);
            var timeTaken = DateTime.UtcNow - startedAt;
            remainingSeconds = (int)Math.Max(0, (timeAllowed - timeTaken).TotalSeconds);
        }

        var dto = new ActiveExamAttemptDto(
            attempt.Id,
            exam.Title,
            exam.Description,
            startedAt,
            exam.DurationMinutes,
            remainingSeconds,
            exam.TotalScore,
            lesson?.Id,
            lesson?.ContentSection?.Term?.PackageId,
            questionDtos,
            activeRevision?.Revision?.RequiresCompletion == true ? activeRevision.RevisionId : null,
            exam.EssayGradingMode == ExamEssayGradingMode.ManualWithPhoto
        );

        return ApiResponse<ActiveExamAttemptDto>.Ok(dto);
    }
}

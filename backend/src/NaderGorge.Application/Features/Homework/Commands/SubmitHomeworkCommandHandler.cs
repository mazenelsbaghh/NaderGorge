using MediatR;
using NaderGorge.Application.Features.Exams;
using NaderGorge.Application.Features.Assessments;
using Microsoft.EntityFrameworkCore;
using NaderGorge.Application.Common;
using NaderGorge.Application.Features.Homework;
using NaderGorge.Application.Services;
using NaderGorge.Domain.Entities.Homework;
using NaderGorge.Domain.Interfaces;
using NaderGorge.Domain.Enums;

namespace NaderGorge.Application.Features.Homework.Commands;

public class SubmitHomeworkCommandHandler : IRequestHandler<SubmitHomeworkCommand, ApiResponse<bool>>
{
    private readonly IAppDbContext _dbContext;
    private readonly IPublisher _publisher;
    private readonly IAccessCheckService _access;
    private readonly NaderGorge.Application.Interfaces.IJobEnqueuer _jobEnqueuer;
    private readonly IContentArchiveAccessService _archiveAccess;

    public SubmitHomeworkCommandHandler(
        IAppDbContext dbContext,
        IPublisher publisher,
        IAccessCheckService access,
        NaderGorge.Application.Interfaces.IJobEnqueuer jobEnqueuer,
        IContentArchiveAccessService? archiveAccess = null)
    {
        _dbContext = dbContext;
        _publisher = publisher;
        _access = access;
        _jobEnqueuer = jobEnqueuer;
        _archiveAccess = archiveAccess ?? new ContentArchiveAccessService(dbContext);
    }

    public async Task<ApiResponse<bool>> Handle(SubmitHomeworkCommand request, CancellationToken cancellationToken)
    {
        if (request.Answers.Any(answer => StudentAnswerPolicy.IsAudioReference(answer.ProvidedAnswer)))
            return ApiResponse<bool>.Fail(StudentAnswerPolicy.AudioDisabledMessage);

        var homework = await _dbContext.Homeworks
            .ReadyForStudents()
            .Include(h => h.Questions.Where(q => !q.IsRetired))
            .FirstOrDefaultAsync(h => h.Id == request.HomeworkId, cancellationToken);

        if (homework == null)
            return ApiResponse<bool>.Fail("هذا الواجب غير متاح للطلاب حاليًا.");
        if (!await _archiveAccess.CanViewAsync(request.StudentId, ContentArchiveTargetType.Homework, homework.Id, cancellationToken))
            return ApiResponse<bool>.Fail("هذا الواجب مؤرشف وغير متاح لحسابك.");

        var hasAccess = await _access.HasAccessToLessonAsync(request.StudentId, homework.LessonId, cancellationToken);
        if (!hasAccess)
        {
            return ApiResponse<bool>.Fail("You do not have access to this homework's lesson.");
        }

        var lesson = await _dbContext.Lessons.FirstOrDefaultAsync(l => l.Id == homework.LessonId, cancellationToken);
        if (lesson != null)
        {
            var previousLesson = await _dbContext.Lessons
                .Where(l => l.ContentSectionId == lesson.ContentSectionId && l.Order < lesson.Order)
                .OrderByDescending(l => l.Order)
                .FirstOrDefaultAsync(cancellationToken);

            if (previousLesson != null &&
                await LessonProgressionPolicy.RequiresPreviousAssessmentAsync(_dbContext, lesson.ContentSectionId, cancellationToken) &&
                await _access.HasAccessToLessonAsync(request.StudentId, previousLesson.Id, cancellationToken))
            {
                // 1. Previous exam
                if (previousLesson.ExamId.HasValue)
                {
                    var exam = await _dbContext.Exams.FindAsync(new object[] { previousLesson.ExamId.Value }, cancellationToken);
                    if (exam != null && exam.IsActive && exam.IsMandatory)
                    {
                        var passedExam = await _dbContext.StudentExamAttempts
                            .AnyAsync(a => a.UserId == request.StudentId && a.ExamId == previousLesson.ExamId.Value && a.IsPassed, cancellationToken);

                        if (!passedExam)
                        {
                            return ApiResponse<bool>.Fail("Previous lesson's exam is not passed.");
                        }
                    }
                }

                // 2. Previous homework
                var prevHomework = await _dbContext.Homeworks
                    .Where(h => h.LessonId == previousLesson.Id)
                    .FirstAccessibleToStudentAsync(
                        request.StudentId,
                        _access,
                        _archiveAccess,
                        cancellationToken);
                if (prevHomework != null && prevHomework.IsMandatory)
                {
                    var prevHwSubmission = await _dbContext.HomeworkSubmissions
                        .Where(s => s.StudentId == request.StudentId && s.HomeworkId == prevHomework.Id)
                        .OrderByDescending(s => s.SubmittedAt)
                        .FirstOrDefaultAsync(cancellationToken);

                    bool previousHomeworkAllowsContinuation = HomeworkProgressPolicy.AllowsContinuation(prevHomework, prevHwSubmission);

                    if (!previousHomeworkAllowsContinuation)
                    {
                        return ApiResponse<bool>.Fail("Previous lesson's homework is not passed.");
                    }
                }
            }

            // 3. Current lesson's exam
            if (lesson.ExamId.HasValue)
            {
                var currentExam = await _dbContext.Exams.FindAsync(new object[] { lesson.ExamId.Value }, cancellationToken);
                if (currentExam != null && currentExam.IsActive && currentExam.IsMandatory)
                {
                    var passedCurrentExam = await _dbContext.StudentExamAttempts
                        .AnyAsync(a => a.UserId == request.StudentId && a.ExamId == lesson.ExamId.Value && a.IsPassed, cancellationToken);

                    if (!passedCurrentExam)
                    {
                        return ApiResponse<bool>.Fail("Current lesson's exam is not passed.");
                    }
                }
            }
        }

        // Check if a submission already exists
        var submission = await _dbContext.HomeworkSubmissions
            .FirstOrDefaultAsync(s => s.HomeworkId == request.HomeworkId && s.StudentId == request.StudentId, cancellationToken);

        if (submission?.DefinitionSnapshotJson is not null
            && AssessmentDefinitionSnapshot.Read(submission.DefinitionSnapshotJson, "homework", homework.Id).Revision?.RequiresCompletion == true)
            return await new HomeworkRevisionCompletion(_dbContext).Submit(request, submission.Id, cancellationToken);

        var definitionJson = submission?.DefinitionSnapshotJson
            ?? AssessmentDefinitionSnapshot.FromHomework(homework).WithEssayGradingScale().ToJson();
        homework = AssessmentDefinitionSnapshot.ResolveHomework(homework, definitionJson);
        if (request.Answers.Select(a => a.QuestionId).Distinct().Count() != request.Answers.Count ||
            request.Answers.Any(a => !homework.Questions.Any(q => q.Id == a.QuestionId)))
            return ApiResponse<bool>.Fail("قائمة الإجابات تحتوي على أسئلة مكررة أو غير موجودة في الواجب.");

        if (submission != null && submission.Status != SubmissionStatus.InProgress)
        {
            if (request.RevisionId is null && submission.SubmittedAt.HasValue &&
                submission.Status is SubmissionStatus.Graded or SubmissionStatus.PendingReview &&
                await MatchesSavedAnswersAsync(submission.Id, request.Answers, cancellationToken))
            {
                return ApiResponse<bool>.Ok(true, "Homework already submitted.");
            }
            return ApiResponse<bool>.Fail("Homework already submitted.");
        }

        var photoMode = homework.EssayGradingMode == ExamEssayGradingMode.ManualWithPhoto;
        await using var photoTransaction = photoMode && submission != null
            ? await _dbContext.BeginTransactionAsync(System.Data.IsolationLevel.ReadCommitted, cancellationToken)
            : null;
        if (photoTransaction != null)
        {
            await HomeworkEssayPhotos.LockAsync(_dbContext, submission!.Id, cancellationToken);
            // Compare jsonb inside PostgreSQL so property order and whitespace do not change identity.
            var unchanged = await _dbContext.HomeworkSubmissions.AnyAsync(s => s.Id == submission.Id
                && s.Status == SubmissionStatus.InProgress && s.DefinitionSnapshotJson == submission.DefinitionSnapshotJson,
                cancellationToken);
            if (!unchanged)
                return ApiResponse<bool>.Fail("تغيّرت حالة المحاولة. أعد تحميل الواجب.");
        }
        if (request.Answers.Any(a => a.PhotoId.HasValue)
            && !await HomeworkEssayPhotos.ValidAsync(_dbContext, submission?.Id,
                AssessmentDefinitionSnapshot.Read(definitionJson, "homework", homework.Id), request, cancellationToken))
            return ApiResponse<bool>.Fail(ExamEssayPhotos.InvalidMessage);

        if (submission == null)
        {
            submission = new HomeworkSubmission
            {
                Id = Guid.NewGuid(),
                HomeworkId = request.HomeworkId,
                StudentId = request.StudentId,
                DefinitionSnapshotJson = definitionJson,
                PassingScoreSnapshot = homework.PassingScoreThreshold ?? 0,
                TotalScoreSnapshot = homework.TotalScore,
                StartedAt = DateTime.UtcNow
            };
            _dbContext.HomeworkSubmissions.Add(submission);
        }
        else
        {
            // Remove existing answers to replace them.
            var existingAnswers = await _dbContext.HomeworkAnswers
                .Where(a => a.HomeworkSubmissionId == submission.Id)
                .ToListAsync(cancellationToken);
            _dbContext.HomeworkAnswers.RemoveRange(existingAnswers);
            submission.Answers.Clear();
        }

        // Unanswered questions still belong to the denominator.
        var questionLookup = homework.Questions.ToDictionary(q => q.Id);
        decimal rawPointsEarned = 0;
        decimal rawPointsPossible = homework.Questions.Sum(q => q.PointsActive);
        bool hasEssayQuestions = false;
        var expired = homework.DurationMinutes is int minutes
            && DateTime.UtcNow - submission.StartedAt > TimeSpan.FromMinutes(minutes).Add(TimeSpan.FromSeconds(60));

        foreach (var answerInput in request.Answers)
        {
            if (!questionLookup.TryGetValue(answerInput.QuestionId, out var question))
                continue;

            var answer = new HomeworkAnswer
            {
                Id = Guid.NewGuid(),
                HomeworkSubmissionId = submission.Id,
                QuestionId = answerInput.QuestionId,
                PhotoId = answerInput.PhotoId,
                ProvidedAnswer = answerInput.ProvidedAnswer ?? string.Empty
            };

            if (expired) answer.ScoreReceived = 0;
            else switch (question.QuestionType)
            {
                case QuestionType.MCQ:
                {
                    // Auto-grade MCQ: compare provided answer with CorrectAnswerKey
                    var isCorrect = !string.IsNullOrWhiteSpace(question.CorrectAnswerKey) &&
                        string.Equals(answerInput.ProvidedAnswer?.Trim(), question.CorrectAnswerKey.Trim(), StringComparison.OrdinalIgnoreCase);
                    answer.ScoreReceived = isCorrect ? question.PointsActive : 0;
                    if (isCorrect) rawPointsEarned += question.PointsActive;
                    break;
                }
                case QuestionType.FindTheMistake:
                {
                    // Auto-grade FindTheMistake: compare selected text with BaseText[MistakeStartIndex..MistakeEndIndex]
                    string? correctText = null;
                    if (!string.IsNullOrEmpty(question.BaseText) &&
                        question.MistakeStartIndex.HasValue &&
                        question.MistakeEndIndex.HasValue &&
                        question.MistakeStartIndex.Value >= 0 &&
                        question.MistakeEndIndex.Value <= question.BaseText.Length &&
                        question.MistakeStartIndex.Value < question.MistakeEndIndex.Value)
                    {
                        correctText = question.BaseText[question.MistakeStartIndex.Value..question.MistakeEndIndex.Value];
                    }

                    var isCorrect = !string.IsNullOrWhiteSpace(answerInput.ProvidedAnswer) &&
                        !string.IsNullOrWhiteSpace(correctText) &&
                        string.Equals(answerInput.ProvidedAnswer.Trim(), correctText.Trim(), StringComparison.Ordinal);
                    answer.ScoreReceived = isCorrect ? question.PointsActive : 0;
                    if (isCorrect) rawPointsEarned += question.PointsActive;
                    break;
                }
                case QuestionType.Essay:
                {
                    // Essay questions: leave as null (pending manual review)
                    var excluded = homework.EssayGradingMode == ExamEssayGradingMode.ModelAnswerOnly;
                    answer.AwardedScore = excluded ? 0 : null;
                    hasEssayQuestions |= !excluded;
                    break;
                }
            }

            submission.Answers.Add(answer);
            _dbContext.HomeworkAnswers.Add(answer);
        }

        // Calculate overall score using GradingEvaluationService
        var scaledScore = GradingEvaluationService.CalculateScaledScore(rawPointsEarned, rawPointsPossible, homework.TotalScore);
        submission.OverallScore = scaledScore;
        submission.Evaluation = hasEssayQuestions
            ? "قيد التصحيح"
            : GradingEvaluationService.DetermineEvaluation(scaledScore, homework.PassingScoreThreshold ?? 0, homework.TotalScore);

        submission.SubmittedAt = DateTime.UtcNow;

        if (hasEssayQuestions)
        {
            // Has essays → status = PendingReview (needs manual/AI grading)
            submission.Status = SubmissionStatus.PendingReview;
        }
        else
        {
            // All questions are auto-gradable → status = Graded
            submission.Status = SubmissionStatus.Graded;
            submission.GradedAt = DateTime.UtcNow;
        }

        HomeworkEvaluationQueue.Enqueue(_dbContext, submission);

        var outboxEvent = new NaderGorge.Domain.Entities.OutboxEvent
        {
            Type = "HomeworkSubmitted",
            TargetUserId = request.StudentId.ToString(),
            PayloadJson = System.Text.Json.JsonSerializer.Serialize(new
            {
                homeworkId = request.HomeworkId,
                submissionId = submission.Id,
                studentId = request.StudentId
            })
        };
        _dbContext.OutboxEvents.Add(outboxEvent);
        if (submission.Status == SubmissionStatus.Graded)
            _dbContext.OutboxEvents.Add(new NaderGorge.Domain.Entities.OutboxEvent
            {
                Type = "HomeworkGraded", TargetUserId = outboxEvent.TargetUserId, PayloadJson = outboxEvent.PayloadJson
            });

        try
        {
            await _dbContext.SaveChangesAsync(cancellationToken);

            if (photoTransaction != null)
            {
                await HomeworkEssayPhotos.RemoveUnusedAsync(_dbContext, submission.Id, cancellationToken);
                await photoTransaction.CommitAsync(cancellationToken);
            }

            // Enqueue notification payload for parent push notifications
            await _jobEnqueuer.EnqueueJobAsync("notifications", "parent-push", new
            {
                StudentId = request.StudentId,
                HomeworkId = request.HomeworkId,
                HomeworkTitle = homework.Title,
                ParentPush = true,
                Category = "Homework"
            });
        }
        catch (DbUpdateException ex)
        {
            var msg = ex.InnerException?.Message ?? ex.Message;
            if (msg.Contains("IX_HomeworkSubmissions_HomeworkId_StudentId") ||
                msg.Contains("unique constraint") ||
                msg.Contains("UNIQUE constraint") ||
                msg.Contains("duplicate key"))
            {
                var existing = await _dbContext.HomeworkSubmissions
                    .AsNoTracking()
                    .FirstOrDefaultAsync(s => s.HomeworkId == request.HomeworkId && s.StudentId == request.StudentId, cancellationToken);
                if (existing != null)
                {
                    return ApiResponse<bool>.Ok(true, "Homework already submitted.");
                }
            }
            throw;
        }

        await _publisher.Publish(new NaderGorge.Application.Features.Gamification.Commands.AcademicTaskCompletedEvent(request.StudentId, NaderGorge.Domain.Entities.Gamification.GamificationEventType.HomeworkSubmittedOnTime, 20), cancellationToken);

        return ApiResponse<bool>.Ok(true, "Homework submitted successfully.");
    }

    private async Task<bool> MatchesSavedAnswersAsync(
        Guid submissionId, List<StudentAnswerInput> answers, CancellationToken ct)
    {
        var savedAnswers = await _dbContext.HomeworkAnswers.AsNoTracking()
            .Where(answer => answer.HomeworkSubmissionId == submissionId)
            .Select(answer => new { answer.QuestionId, answer.ProvidedAnswer, answer.PhotoId })
            .ToListAsync(ct);
        var requestedAnswers = answers.ToDictionary(answer => answer.QuestionId);
        return savedAnswers.Count == requestedAnswers.Count &&
            savedAnswers.Select(answer => answer.QuestionId).Distinct().Count() == requestedAnswers.Count &&
            savedAnswers.All(saved => requestedAnswers.TryGetValue(saved.QuestionId, out var requested) &&
                saved.PhotoId == requested.PhotoId &&
                string.Equals(saved.ProvidedAnswer, requested.ProvidedAnswer ?? string.Empty, StringComparison.Ordinal));
    }
}

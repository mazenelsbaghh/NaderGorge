using System.Data.Common;
using System.Security.Claims;
using MediatR;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using NaderGorge.API.Controllers;
using NaderGorge.Application.Interfaces;
using SixLabors.ImageSharp;
using SixLabors.ImageSharp.PixelFormats;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using NaderGorge.Application.Features.Admin.Commands;
using NaderGorge.Application.Features.Admin.Queries;
using NaderGorge.Application.Features.Assessments;
using NaderGorge.Application.Features.Homework.Commands;
using NaderGorge.Application.Features.Homework.Queries;
using NaderGorge.Application.Features.Exams.Commands;
using NaderGorge.Application.Features.Exams.Queries;
using NaderGorge.Application.Features.Webhooks.Commands;
using NaderGorge.Application.Services;
using NaderGorge.Domain.Entities;
using NaderGorge.Domain.Entities.Homework;
using NaderGorge.Domain.Enums;
using NaderGorge.Infrastructure.Data;
using HomeworkQuestionType = NaderGorge.Domain.Entities.Homework.QuestionType;
using ExamQuestionType = NaderGorge.Domain.Entities.QuestionType;

namespace NaderGorge.Integration.Tests.LiveSupport;

public sealed class AssessmentReviewPostgresTests
{
    [Theory]
    [InlineData("unchanged", "الشرح القديم المحفوظ")]
    [InlineData("manual", null)]
    [InlineData("regraded", null)]
    [InlineData("mismatched-score", null)]
    [InlineData("existing-feedback", "الشرح الأحدث")]
    public async Task HistoricalHomeworkExplanationsRecoverWithoutOverwritingLaterReview(string scenario, string? expected)
    {
        await using var fixture = new PostgresLiveSupportFixture();
        await fixture.ResetAsync();
        var seed = await Seed(fixture.Db);
        var answer = Assert.Single(seed.Submission.Answers);
        answer.ScoreReceived = scenario == "mismatched-score" ? 0 : 4;
        if (scenario == "existing-feedback") answer.GradingFeedback = "الشرح الأحدث";
        seed.Submission.Status = SubmissionStatus.Graded;
        seed.Submission.OverallScore = 20;
        if (scenario == "manual") seed.Submission.AssistantReviewerId = seed.Teacher.UserId;
        fixture.Db.AuditLogs.Add(new AuditLog
        {
            Action = "HomeworkAIGraded", EntityId = seed.Submission.Id, CreatedAt = DateTime.UtcNow.AddMinutes(-1),
            NewValues = System.Text.Json.JsonSerializer.Serialize(new[] { new HomeworkAIGrade(answer.Id, 1, "الشرح القديم المحفوظ") })
        });
        if (scenario == "regraded") fixture.Db.AuditLogs.Add(new AuditLog
        { Action = "AssessmentAttemptRegraded", EntityId = seed.Submission.Id });
        await fixture.Db.SaveChangesAsync();
        var migration = new NaderGorge.Infrastructure.Migrations.AddHomeworkGradingParityAndScoreVisibility();
        var backfill = Assert.Single(migration.UpOperations.OfType<Microsoft.EntityFrameworkCore.Migrations.Operations.SqlOperation>()).Sql;
        await fixture.Db.Database.ExecuteSqlRawAsync(backfill);
        await fixture.Db.Database.ExecuteSqlRawAsync(backfill);
        fixture.Db.ChangeTracker.Clear();
        var saved = await fixture.Db.HomeworkAnswers.SingleAsync(a => a.Id == answer.Id);
        Assert.Equal(expected, saved.GradingFeedback);
        Assert.Equal(20, (await fixture.Db.HomeworkSubmissions.SingleAsync(s => s.Id == seed.Submission.Id)).OverallScore);
        Assert.False(await fixture.Db.OutboxEvents.AnyAsync(e => e.Type == HomeworkEvaluationQueue.EventType));
    }

    [Theory]
    [InlineData(ExamEssayGradingMode.Automatic, 0.7, 2.8)]
    [InlineData(ExamEssayGradingMode.AutomaticFullCredit, 0.7, 0)]
    [InlineData(ExamEssayGradingMode.AutomaticFullOrHalfCredit, 0.7, 2)]
    [InlineData(ExamEssayGradingMode.AutomaticFullOrHalfCreditFrom70Percent, 0.7, 4)]
    public async Task HomeworkAIKeepsFractionalMarksAndExplanationWhileHidingOnlyAggregateScore(
        ExamEssayGradingMode mode, decimal fraction, decimal points)
    {
        await using var fixture = new PostgresLiveSupportFixture();
        await fixture.ResetAsync();
        var seed = await Seed(fixture.Db);
        seed.Homework.EssayGradingMode = mode;
        seed.Homework.ShowScoreToStudents = false;
        seed.Homework.SingleAttemptOnly = true;
        seed.Submission.DefinitionSnapshotJson = AssessmentDefinitionSnapshot.FromHomework(seed.Homework).ToJson();
        await fixture.Db.SaveChangesAsync();
        var response = await new WebhookHomeworkGradedCommandHandler(fixture.Db).Handle(new(seed.Submission.Id,
            HomeworkEvaluationQueue.Fingerprint(seed.Submission), [new(seed.Submission.Answers.Single().Id, fraction, "إجابة جيدة لأن التعليل صحيح")]), default);
        Assert.True(response.Success, response.Message);
        fixture.Db.ChangeTracker.Clear();
        var saved = await fixture.Db.HomeworkSubmissions.Include(s => s.Answers).SingleAsync(s => s.Id == seed.Submission.Id);
        Assert.Equal(points, Assert.Single(saved.Answers).AwardedScore);
        Assert.Equal(points * 5, saved.OverallScore);
        var reader = new GetHomeworkResultQueryHandler(fixture.Db, new AccessCheckService(fixture.Db));
        var hidden = await reader.Handle(new(seed.Homework.Id, seed.Submission.StudentId), default);
        Assert.True(hidden.Success, hidden.Message);
        Assert.False(hidden.Data!.ScoreVisible);
        Assert.Null(hidden.Data.Score); Assert.Null(hidden.Data.TotalScore); Assert.Null(hidden.Data.PassingScore);
        Assert.True(hidden.Data.AnswersVisible); Assert.False(hidden.Data.AllowRetake);
        var review = Assert.Single(hidden.Data.QuestionReviews);
        Assert.Equal(points, review.ScoreReceived);
        Assert.Contains("التعليل صحيح", review.GradingFeedback);
        var current = await fixture.Db.Homeworks.SingleAsync(h => h.Id == seed.Homework.Id);
        current.ShowScoreToStudents = true;
        await fixture.Db.SaveChangesAsync();
        var revealed = await reader.Handle(new(seed.Homework.Id, seed.Submission.StudentId), default);
        Assert.Equal(points * 5, revealed.Data!.Score);
        Assert.Equal(20, revealed.Data.TotalScore);
        current.ShowAnswersToStudents = false;
        await fixture.Db.SaveChangesAsync();
        var withheld = await reader.Handle(new(seed.Homework.Id, seed.Submission.StudentId), default);
        Assert.Empty(withheld.Data!.QuestionReviews);
        Assert.Equal(points * 5, withheld.Data.Score);
    }

    [Theory]
    [InlineData("StudentActivity", true)]
    [InlineData("QuestionEdit", false)]
    [InlineData("ConcurrentDefinitionChange", false)]
    public async Task Incident20261018_FutureEssayPolicyPreservesActiveAttemptsWithoutAcceptingStaleQuestionEdits(
        string change, bool expectedSave)
    {
        await using var fixture = new PostgresLiveSupportFixture();
        await fixture.ResetAsync();
        var seed = await Seed(fixture.Db);
        var essay = await Essay(fixture.Db, seed.Teacher, seed.Submission.StudentId);
        var attempt = await fixture.Db.StudentExamAttempts.Include(a => a.Answers)
            .Include(a => a.Exam).ThenInclude(e => e.ExamQuestions).ThenInclude(q => q.Question).ThenInclude(q => q.Options)
            .SingleAsync(a => a.Id == essay.StudentExamAttemptId);
        var originalSnapshot = await fixture.Db.StudentExamAttempts.AsNoTracking().Where(a => a.Id == attempt.Id)
            .Select(a => a.DefinitionSnapshotJson).SingleAsync();
        var current = AssessmentDefinitionSnapshot.FromExam(attempt.Exam);
        var proposed = current with { EssayGradingMode = ExamEssayGradingMode.AutomaticFullOrHalfCreditFrom70Percent };
        if (change == "QuestionEdit")
            proposed = proposed with { Questions = [proposed.Questions.Single() with { Text = "Revised question" }] };
        var target = new AssessmentTarget(AssessmentKind.Exam, attempt.ExamId, Guid.Empty, seed.Teacher.UserId);
        var handler = new AssessmentRevisionCommandHandler(fixture.Db, new(fixture.Db));
        var policy = new AssessmentRevisionPolicy(PreviousAttemptsPolicy.Preserve);
        var preview = await handler.Handle(new PreviewAssessmentRevisionQuery(target, proposed, policy), default);
        Assert.True(preview.Success, preview.Message);

        // Real student activity between preview and save caused the production failure.
        attempt.Answers.Single().PointsAwarded = 3;
        attempt.ScoreAchieved = 7.5m;
        if (change == "ConcurrentDefinitionChange") attempt.Exam.Title = "Another editor's change";
        var startedBeforeSave = new StudentExamAttempt
        { ExamId = attempt.ExamId, UserId = seed.Submission.StudentId, StartedAt = DateTime.UtcNow, DefinitionSnapshotJson = originalSnapshot };
        fixture.Db.StudentExamAttempts.Add(startedBeforeSave);
        await fixture.Db.SaveChangesAsync();
        var operationId = Guid.NewGuid();
        var saved = await handler.Handle(new SaveAssessmentRevisionCommand(target, proposed, policy,
            preview.Data!.RevisionToken, operationId), default);

        Assert.Equal(expectedSave, saved.Success);
        fixture.Db.ChangeTracker.Clear();
        var oldAttempt = await fixture.Db.StudentExamAttempts.Include(a => a.Answers).SingleAsync(a => a.Id == attempt.Id);
        Assert.Equal(originalSnapshot, oldAttempt.DefinitionSnapshotJson);
        Assert.Equal(7.5m, oldAttempt.ScoreAchieved);
        Assert.Equal(3m, oldAttempt.Answers.Single().PointsAwarded);
        Assert.Equal(originalSnapshot, await fixture.Db.StudentExamAttempts.Where(a => a.Id == startedBeforeSave.Id)
            .Select(a => a.DefinitionSnapshotJson).SingleAsync());
        Assert.Equal(expectedSave, await fixture.Db.AuditLogs.AnyAsync(a => a.Id == operationId));
        var live = await fixture.Db.Exams.SingleAsync(e => e.Id == attempt.ExamId);
        Assert.Equal(expectedSave ? proposed.EssayGradingMode : current.EssayGradingMode, live.EssayGradingMode);
        Assert.Equal(change == "ConcurrentDefinitionChange" ? "Another editor's change" : current.Title, live.Title);
    }

    [Theory]
    [InlineData(35, true)]
    [InlineData(70, false)]
    public async Task Incident20261017_PreservedGradesUseReducedPassThresholdWithoutRegradingAnswers(
        decimal threshold, bool expectedPass)
    {
        await using var fixture = new PostgresLiveSupportFixture();
        await fixture.ResetAsync();
        var seed = await Seed(fixture.Db);
        var essay = await Essay(fixture.Db, seed.Teacher, seed.Submission.StudentId);
        var attempt = await fixture.Db.StudentExamAttempts.Include(a => a.Answers)
            .Include(a => a.Exam).ThenInclude(e => e.ExamQuestions).ThenInclude(q => q.Question).ThenInclude(q => q.Options)
            .SingleAsync(a => a.Id == essay.StudentExamAttemptId);
        attempt.Exam.TotalScore = 70;
        attempt.Exam.PassingScore = 70;
        attempt.Exam.ExamQuestions.Single().Points = 70;
        attempt.DefinitionSnapshotJson = AssessmentDefinitionSnapshot.FromExam(attempt.Exam).ToJson();
        attempt.ScoreAchieved = 60.75m;
        attempt.Evaluation = "ضعيف";
        essay.TeacherFinalScore = 60.75m;
        essay.Status = EssaySubmissionStatus.TeacherGraded;
        var answer = attempt.Answers.Single();
        answer.PointsAwarded = 60.75m;
        await fixture.Db.SaveChangesAsync();
        var target = new AssessmentTarget(AssessmentKind.Exam, attempt.ExamId, Guid.Empty, seed.Teacher.UserId);
        var handler = new AssessmentRevisionCommandHandler(fixture.Db, new(fixture.Db));
        var definition = AssessmentDefinitionSnapshot.FromExam(attempt.Exam) with
        { PassingScore = threshold, Questions = [] };
        fixture.Db.ChangeTracker.Clear();
        var preview = await handler.Handle(new PreviewAssessmentRevisionQuery(target, definition, new()), default);
        Assert.True(preview.Success, preview.Message);
        var command = new SaveAssessmentRevisionCommand(target, definition, new(), preview.Data!.RevisionToken, Guid.NewGuid());

        var saved = await handler.Handle(command, default);
        Assert.True(saved.Success, saved.Message);
        Assert.True((await handler.Handle(command, default)).Success);
        fixture.Db.ChangeTracker.Clear();

        var historical = await fixture.Db.StudentExamAttempts.Include(a => a.Answers).SingleAsync(a => a.Id == attempt.Id);
        var snapshot = AssessmentDefinitionSnapshot.Read(historical.DefinitionSnapshotJson!, "exam", attempt.ExamId);
        Assert.Equal(threshold, snapshot.PassingScore);
        Assert.Single(snapshot.Questions);
        Assert.Equal(70, snapshot.TotalScore);
        Assert.Equal(60.75m, historical.ScoreAchieved);
        Assert.Equal(expectedPass, historical.IsPassed);
        Assert.Equal(expectedPass ? "جيد جداً" : "ضعيف", historical.Evaluation);
        var savedAnswer = Assert.Single(historical.Answers);
        Assert.Equal(answer.Id, savedAnswer.Id);
        Assert.Equal(60.75m, savedAnswer.PointsAwarded);
        Assert.Equal("شرح", savedAnswer.SubmittedText);
        Assert.Equal(expectedPass ? 1 : 0, await fixture.Db.AuditLogs.CountAsync(a => a.Action == "ExamPassingScoreReduced" && a.EntityId == attempt.Id));
        Assert.Equal(expectedPass ? 1 : 0, await fixture.Db.OutboxEvents.CountAsync(e => e.Type == "ExamResultReady" && e.TargetUserId == historical.UserId.ToString()));
        Assert.Empty(await fixture.Db.OutboxEvents.Where(e => e.Type == "ExamGraded").ToListAsync());
    }

    [Fact]
    public async Task TeacherOptOutLeavesHomeworkUngradedAndSkipsAutomaticRecoveryAndLateAiResults()
    {
        await using var fixture = new PostgresLiveSupportFixture();
        await fixture.ResetAsync();
        var seed = await Seed(fixture.Db);
        var other = await Seed(fixture.Db);
        seed.Submission.DefinitionSnapshotJson = AssessmentDefinitionSnapshot.FromHomework(seed.Homework).ToJson();
        other.Submission.DefinitionSnapshotJson = AssessmentDefinitionSnapshot.FromHomework(other.Homework).ToJson();
        var fingerprint = HomeworkEvaluationQueue.Fingerprint(seed.Submission);
        fixture.Db.PlatformSettings.Add(new PlatformSetting
        {
            Key = TeacherEssayGradingPolicy.SettingPrefix + seed.Teacher.Id,
            Value = "true"
        });
        await fixture.Db.SaveChangesAsync();

        Assert.True(await TeacherEssayGradingPolicy.IsManualHomeworkAsync(fixture.Db, seed.Submission.Id, default));
        Assert.False(await TeacherEssayGradingPolicy.IsManualHomeworkAsync(fixture.Db, other.Submission.Id, default));
        var recovery = new HomeworkGradingRecoveryService(fixture.Db);
        Assert.DoesNotContain(seed.Submission.Id, await recovery.FindBatchAsync(Guid.Empty, default));
        Assert.False(await recovery.RecoverAsync(seed.Submission.Id, default));
        var result = await new WebhookHomeworkGradedCommandHandler(fixture.Db).Handle(
            new(seed.Submission.Id, fingerprint, [new(seed.Submission.Answers.Single().Id, 1m, "Late AI result")]), default);
        Assert.True(result.Success, result.Message);
        fixture.Db.ChangeTracker.Clear();
        var saved = await fixture.Db.HomeworkSubmissions.Include(s => s.Answers).SingleAsync(s => s.Id == seed.Submission.Id);
        Assert.Equal(SubmissionStatus.PendingReview, saved.Status);
        Assert.Null(saved.GradedAt);
        Assert.Null(Assert.Single(saved.Answers).ScoreReceived);
        Assert.Empty(await fixture.Db.OutboxEvents.Where(e => e.Type == "HomeworkGraded").ToListAsync());
    }

    [Fact]
    public async Task EditorLoadReadsOnlyDefinitionAndAttemptCountThenPreviewIssuesSaveToken()
    {
        await using var fixture = new PostgresLiveSupportFixture();
        await fixture.ResetAsync();
        var seed = await Seed(fixture.Db);
        var essay = await Essay(fixture.Db, seed.Teacher, seed.Submission.StudentId);
        var interceptor = new CommandTextRecorder();
        await using var readDb = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>()
            .UseNpgsql(fixture.ConnectionString).AddInterceptors(interceptor).Options);
        var attempt = await readDb.StudentExamAttempts.AsNoTracking()
            .SingleAsync(item => item.Id == essay.StudentExamAttemptId);
        var target = new AssessmentTarget(AssessmentKind.Exam, attempt.ExamId, Guid.Empty, seed.Teacher.UserId);
        var handler = new AssessmentRevisionCommandHandler(readDb, new(readDb));
        interceptor.Reset();

        var editor = await handler.Handle(new GetAssessmentEditorQuery(target), default);

        Assert.True(editor.Success, editor.Message);
        Assert.Equal(1, editor.Data!.AttemptCount);
        Assert.Empty(editor.Data.RevisionToken);
        var attemptCommands = interceptor.Commands.Where(command => command.Contains("student_exam_attempts", StringComparison.OrdinalIgnoreCase)).ToArray();
        var count = Assert.Single(attemptCommands);
        Assert.Contains("COUNT(*)", count, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("DefinitionSnapshotJson", count, StringComparison.Ordinal);
        Assert.DoesNotContain("student_answers", string.Join(Environment.NewLine, interceptor.Commands), StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("essay_submissions", string.Join(Environment.NewLine, interceptor.Commands), StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("audit_logs", string.Join(Environment.NewLine, interceptor.Commands), StringComparison.OrdinalIgnoreCase);

        var preview = await handler.Handle(new PreviewAssessmentRevisionQuery(target,
            editor.Data.Definition with { Title = "تعديل بعد المعاينة" }, new()), default);
        Assert.True(preview.Success, preview.Message);
        Assert.NotEmpty(preview.Data!.RevisionToken);
    }

    private sealed class CommandTextRecorder : DbCommandInterceptor
    {
        public List<string> Commands { get; } = [];
        public void Reset() => Commands.Clear();

        public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(DbCommand command,
            CommandEventData eventData, InterceptionResult<DbDataReader> result, CancellationToken cancellationToken = default)
        {
            Commands.Add(command.CommandText);
            return ValueTask.FromResult(result);
        }

        public override ValueTask<InterceptionResult<object>> ScalarExecutingAsync(DbCommand command,
            CommandEventData eventData, InterceptionResult<object> result, CancellationToken cancellationToken = default)
        {
            Commands.Add(command.CommandText);
            return ValueTask.FromResult(result);
        }
    }

    [Theory]
    [InlineData(ExamQuestionType.MCQ, false, 20)]
    [InlineData(ExamQuestionType.MCQ, true, 10)]
    [InlineData(ExamQuestionType.Essay, false, 10)]
    public async Task ExamCompletionKeepsOldAnswerAndGradesOnlyAddedQuestion(ExamQuestionType addedType, bool expired, decimal expectedScore)
    {
        await using var fixture = new PostgresLiveSupportFixture();
        await fixture.ResetAsync();
        var seed = await Seed(fixture.Db);
        var bank = new QuestionBankItem
        {
            Text = "Original MCQ", CreatedByTeacherId = seed.Teacher.Id,
            Subject = new Subject { Name = "Completion", NormalizedName = Guid.NewGuid().ToString("N") },
            Options = [new() { Text = "A", IsCorrect = true }, new() { Text = "B" }]
        };
        var exam = new Exam { Title = "Completion exam", TotalScore = 20, PassingScore = 12,
            DurationMinutes = 10, CreatedByTeacherId = seed.Teacher.Id };
        var question = new ExamQuestion { Question = bank, Points = 4 };
        exam.ExamQuestions.Add(question);
        var attempt = new StudentExamAttempt { Exam = exam, UserId = seed.Submission.StudentId,
            Evaluation = "ناجح", ScoreAchieved = 20, IsPassed = true };
        attempt.Answers.Add(new StudentAnswer { ExamQuestion = question,
            SelectedOption = bank.Options.Single(o => o.IsCorrect), SubmittedText = "A", PointsAwarded = 4, IsCorrect = true });
        fixture.Db.StudentExamAttempts.Add(attempt);
        var lesson = await fixture.Db.Lessons.SingleAsync(l => l.Id == seed.Homework.LessonId);
        lesson.ExamId = exam.Id;
        await fixture.Db.SaveChangesAsync();
        attempt.DefinitionSnapshotJson = AssessmentDefinitionSnapshot.FromExam(exam).ToJson();
        await fixture.Db.SaveChangesAsync();
        var target = new AssessmentTarget(AssessmentKind.Exam, exam.Id, Guid.Empty, seed.Teacher.UserId);
        var original = AssessmentDefinitionSnapshot.FromExam(exam);
        var added = original.Questions.Single() with { Id = Guid.NewGuid(), BankQuestionId = Guid.NewGuid(),
            Text = "Added question", Type = (int)addedType, WrittenCorrection = "Model answer",
            Options = addedType == ExamQuestionType.MCQ ? [new(Guid.NewGuid(), "C", true), new(Guid.NewGuid(), "D", false)] : [] };
        var definition = original with { Questions = [original.Questions[0], added] };
        var policy = new AssessmentRevisionPolicy(PreviousAttemptsPolicy.Regrade, AddedQuestions: AddedQuestionPolicy.RequestCompletion);
        var handler = new AssessmentRevisionCommandHandler(fixture.Db, new(fixture.Db));
        var preview = await handler.Handle(new PreviewAssessmentRevisionQuery(target, definition, policy), default);
        Assert.True(preview.Success, preview.Message);
        var saved = await handler.Handle(new SaveAssessmentRevisionCommand(target, definition, policy,
            preview.Data!.RevisionToken, Guid.NewGuid(), ConfirmPreviousAttempts: true), default);
        Assert.True(saved.Success, saved.Message);
        var started = await new StartExamAttemptCommandHandler(fixture.Db, new AccessCheckService(fixture.Db))
            .Handle(new(exam.Id, attempt.UserId), default);
        Assert.True(started.Success, started.Message);
        Assert.Equal(added.Id, Assert.Single(started.Data!.Questions).Id);
        Assert.Equal("RequiresCompletion", (await new GetExamAttemptGradingStatusQueryHandler(fixture.Db)
            .Handle(new(attempt.Id, attempt.UserId), default)).Data!.ResultState);
        Assert.False((await new GetExamAttemptResultQueryHandler(fixture.Db).Handle(new(attempt.Id, attempt.UserId), default)).Success);
        if (expired)
        {
            var running = await fixture.Db.StudentExamAttempts.SingleAsync(a => a.Id == attempt.Id);
            var snapshot = AssessmentDefinitionSnapshot.Read(running.DefinitionSnapshotJson!, "exam", exam.Id);
            running.DefinitionSnapshotJson = (snapshot with { CompletionStartedAt = DateTime.UtcNow.AddHours(-1) }).ToJson();
            await fixture.Db.SaveChangesAsync();
        }
        var completion = new ExamRevisionCompletion(fixture.Db);
        var command = new SubmitExamCommand(exam.Id, attempt.Id, attempt.UserId,
            [new(added.Id, added.Options.FirstOrDefault()?.Id, addedType == ExamQuestionType.Essay ? "شرح الطالب" : null)], started.Data.RevisionId);
        Assert.False((await completion.Submit(command with { RevisionId = Guid.NewGuid() }, default)).Success);
        Assert.False((await completion.Submit(command with { Answers = [new(question.Id, null, "تغيير القديم")] }, default)).Success);
        var completed = await completion.Submit(command, default);
        Assert.True(completed.Success, completed.Message);
        fixture.Db.ChangeTracker.Clear();
        var persisted = await fixture.Db.StudentExamAttempts.Include(a => a.Answers).SingleAsync(a => a.Id == attempt.Id);
        Assert.Equal(expectedScore, persisted.ScoreAchieved);
        Assert.Equal("A", persisted.Answers.Single(a => a.ExamQuestionId == question.Id).SubmittedText);
        Assert.Equal(4, persisted.Answers.Single(a => a.ExamQuestionId == question.Id).PointsAwarded);
        Assert.Equal(expired, persisted.IsTimeExpired);
        Assert.False((await completion.Submit(command, default)).Success);
        if (addedType == ExamQuestionType.Essay)
        {
            Assert.Equal("قيد التصحيح", persisted.Evaluation);
            var essay = await fixture.Db.EssaySubmissions.SingleAsync(e => e.StudentExamAttemptId == attempt.Id);
            Assert.Equal(EssaySubmissionStatus.WaitAI, essay.Status);
            var aiGraded = await new WebhookEssayGradedCommandHandler(fixture.Db)
                .Handle(new(essay.Id, 1, "إجابة صحيحة"), default);
            Assert.True(aiGraded.Success, aiGraded.Message);
            fixture.Db.ChangeTracker.Clear();
            var finished = await fixture.Db.StudentExamAttempts.SingleAsync(a => a.Id == attempt.Id);
            Assert.Equal(20, finished.ScoreAchieved);
            Assert.True(finished.IsPassed);
            Assert.False(AssessmentDefinitionSnapshot.Read(finished.DefinitionSnapshotJson!, "exam", exam.Id).Revision!.RequiresReview);
        }
        else Assert.Equal(!expired, persisted.IsPassed);
    }

    [Theory]
    [InlineData(RemovedQuestionPolicy.KeepPreviousGrade, ScoreDecreasePolicy.Allow, 15)]
    [InlineData(RemovedQuestionPolicy.Exclude, ScoreDecreasePolicy.Allow, 0)]
    [InlineData(RemovedQuestionPolicy.Exclude, ScoreDecreasePolicy.Prevent, 15)]
    [InlineData(RemovedQuestionPolicy.AwardFullPoints, ScoreDecreasePolicy.Prevent, 20)]
    public async Task ConfirmedHomeworkRegradePersistsRemovalPolicyWithoutDeletingAnswers(RemovedQuestionPolicy removedPolicy, ScoreDecreasePolicy scorePolicy, decimal expectedScore)
    {
        await using var fixture = new PostgresLiveSupportFixture();
        await fixture.ResetAsync();
        var seed = await Seed(fixture.Db);
        seed.Submission.OverallScore = 15;
        seed.Submission.Status = SubmissionStatus.Graded;
        seed.Submission.Answers.Single().ScoreReceived = 3;
        await fixture.Db.SaveChangesAsync();
        var target = new AssessmentTarget(AssessmentKind.Homework, seed.Homework.Id, Guid.Empty, seed.Teacher.UserId);
        var definition = AssessmentDefinitionSnapshot.FromHomework(seed.Homework) with { Questions = [] };
        var policy = new AssessmentRevisionPolicy(PreviousAttemptsPolicy.Regrade, removedPolicy, ScoreDecrease: scorePolicy);
        var handler = new AssessmentRevisionCommandHandler(fixture.Db, new(fixture.Db));
        // Preview is a new request and must read PostgreSQL-normalized timestamps.
        fixture.Db.ChangeTracker.Clear();
        var preview = await handler.Handle(new PreviewAssessmentRevisionQuery(target, definition, policy), default);
        Assert.Equal(expectedScore, Assert.Single(preview.Data!.Attempts).RevisedScore);
        var operationId = Guid.NewGuid();

        var saved = await handler.Handle(new SaveAssessmentRevisionCommand(target, definition, policy,
            preview.Data!.RevisionToken, operationId, ConfirmPreviousAttempts: true), default);
        Assert.True(saved.Success, saved.Message);
        fixture.Db.ChangeTracker.Clear();
        var submission = await fixture.Db.HomeworkSubmissions.Include(s => s.Answers).SingleAsync(s => s.Id == seed.Submission.Id);
        Assert.Equal(expectedScore, submission.OverallScore);
        Assert.Equal("إجابة الطالب المقالي", Assert.Single(submission.Answers).ProvidedAnswer);
        Assert.Equal(SubmissionStatus.Graded, submission.Status);
        var audit = await fixture.Db.AuditLogs.SingleAsync(a => a.EntityId == submission.Id && a.Action == "AssessmentAttemptRegraded");
        Assert.Equal(operationId.ToString(), audit.CorrelationId);
        Assert.Contains("ScoreReceived", audit.OldValues!);
        Assert.True(await fixture.Db.HomeworkQuestions.AnyAsync(q => q.HomeworkId == seed.Homework.Id && q.IsRetired));
    }

    [Fact]
    public async Task ConfirmedAddedQuestionReopensHomeworkAndKeepsPreviouslyGradedAnswer()
    {
        await using var fixture = new PostgresLiveSupportFixture();
        await fixture.ResetAsync();
        var seed = await Seed(fixture.Db);
        seed.Submission.AssistantReviewerId = seed.Teacher.UserId;
        seed.Submission.OverallScore = 15;
        seed.Submission.Status = SubmissionStatus.Graded;
        seed.Submission.Answers.Single().ScoreReceived = 3;
        await fixture.Db.SaveChangesAsync();
        var target = new AssessmentTarget(AssessmentKind.Homework, seed.Homework.Id, Guid.Empty, seed.Teacher.UserId);
        var original = AssessmentDefinitionSnapshot.FromHomework(seed.Homework);
        var added = original.Questions.Single() with { Id = Guid.NewGuid(), Type = 0, Text = "سؤال إضافي",
            Options = [new(Guid.Empty, "A", true), new(Guid.Empty, "B", false)], CorrectAnswerKey = "A" };
        var definition = original with { Questions = [original.Questions.Single(), added] };
        var policy = new AssessmentRevisionPolicy(PreviousAttemptsPolicy.Regrade, AddedQuestions: AddedQuestionPolicy.RequestCompletion);
        var handler = new AssessmentRevisionCommandHandler(fixture.Db, new(fixture.Db));
        // Preview is a new request and must read PostgreSQL-normalized timestamps.
        fixture.Db.ChangeTracker.Clear();
        var preview = await handler.Handle(new PreviewAssessmentRevisionQuery(target, definition, policy), default);
        Assert.True(Assert.Single(preview.Data!.Attempts).RequiresCompletion);
        var command = new SaveAssessmentRevisionCommand(target, definition, policy, preview.Data.RevisionToken, Guid.NewGuid());
        Assert.False((await handler.Handle(command, default)).Success);
        var saved = await handler.Handle(command with { ConfirmPreviousAttempts = true }, default);
        Assert.True(saved.Success, saved.Message);
        fixture.Db.ChangeTracker.Clear();
        var submission = await fixture.Db.HomeworkSubmissions.Include(s => s.Answers).SingleAsync(s => s.Id == seed.Submission.Id);
        Assert.Equal(SubmissionStatus.InProgress, submission.Status);
        Assert.Null(submission.SubmittedAt);
        Assert.Equal(3, submission.Answers.Single(a => a.QuestionId == original.Questions[0].Id).ScoreReceived);
        Assert.Equal("إجابة الطالب المقالي", submission.Answers.Single(a => a.QuestionId == original.Questions[0].Id).ProvidedAnswer);
        Assert.Null(submission.Answers.Single(a => a.QuestionId == added.Id).ScoreReceived);
        var snapshot = AssessmentDefinitionSnapshot.Read(submission.DefinitionSnapshotJson!, "homework", submission.HomeworkId);
        Assert.Equal(added.Id, Assert.Single(snapshot.Revision!.Answers, a => a.RequiresCompletion).QuestionId);

        var started = await new StartHomeworkAttemptQueryHandler(fixture.Db, new AccessCheckService(fixture.Db))
            .Handle(new(seed.Homework.Id, seed.Submission.StudentId), default);
        Assert.True(started.Success, started.Message);
        Assert.Equal(added.Id, Assert.Single(started.Data!.Questions).Id);
        Assert.Equal(command.OperationId, started.Data.RevisionId);
        var completion = new HomeworkRevisionCompletion(fixture.Db);
        var studentCommand = new SubmitHomeworkCommand(seed.Homework.Id, seed.Submission.StudentId,
            [new(added.Id, "A")], started.Data.RevisionId);
        Assert.False((await completion.Submit(studentCommand with { RevisionId = Guid.NewGuid() }, submission.Id, default)).Success);
        Assert.False((await completion.Submit(studentCommand with
        { Answers = [new(original.Questions[0].Id, "تغيير الإجابة القديمة")] }, submission.Id, default)).Success);
        var completed = await completion.Submit(studentCommand, submission.Id, default);
        Assert.True(completed.Success, completed.Message);
        fixture.Db.ChangeTracker.Clear();
        var finished = await fixture.Db.HomeworkSubmissions.Include(s => s.Answers).SingleAsync(s => s.Id == submission.Id);
        Assert.Equal(SubmissionStatus.Graded, finished.Status);
        Assert.Equal(17.5m, finished.OverallScore);
        Assert.Equal(3, finished.Answers.Single(a => a.QuestionId == original.Questions[0].Id).ScoreReceived);
        Assert.Equal("إجابة الطالب المقالي", finished.Answers.Single(a => a.QuestionId == original.Questions[0].Id).ProvidedAnswer);
        Assert.Equal(4, finished.Answers.Single(a => a.QuestionId == added.Id).ScoreReceived);
        Assert.False(AssessmentDefinitionSnapshot.Read(finished.DefinitionSnapshotJson!, "homework", finished.HomeworkId).Revision!.RequiresCompletion);
        Assert.False((await completion.Submit(studentCommand, submission.Id, default)).Success);
        Assert.Equal(1, await fixture.Db.AuditLogs.CountAsync(a => a.EntityId == submission.Id && a.Action == "HomeworkRevisionCompleted"));
        var graded = await new GradeAssessmentCommandHandler(fixture.Db, new(fixture.Db)).Handle(new(
            target with { AttemptId = submission.Id }, [new(original.Questions[0].Id, 4), new(added.Id, 4)], "تمت المراجعة"), default);
        Assert.True(graded.Success, graded.Message);
        fixture.Db.ChangeTracker.Clear();
        var reviewed = await fixture.Db.HomeworkSubmissions.SingleAsync(s => s.Id == submission.Id);
        var reviewedPlan = AssessmentDefinitionSnapshot.Read(reviewed.DefinitionSnapshotJson!, "homework", reviewed.HomeworkId).Revision!;
        Assert.Equal(20, reviewed.OverallScore);
        Assert.All(reviewedPlan.Answers, answer => { Assert.Equal(4, answer.AwardedPoints); Assert.True(answer.ManuallyGraded); });
    }

    [Theory]
    [InlineData(ManualGradePolicy.Preserve, false)]
    [InlineData(ManualGradePolicy.ReturnForReview, true)]
    public async Task RevisionPreviewShowsRealManualGradeImpactWithoutChangingSubmission(ManualGradePolicy manualPolicy, bool requiresReview)
    {
        await using var fixture = new PostgresLiveSupportFixture();
        await fixture.ResetAsync();
        var seed = await Seed(fixture.Db);
        seed.Submission.AssistantReviewerId = seed.Teacher.UserId;
        seed.Submission.Status = SubmissionStatus.Graded;
        seed.Submission.OverallScore = 15;
        seed.Submission.Answers.Single().ScoreReceived = 3;
        await fixture.Db.SaveChangesAsync();
        var target = new AssessmentTarget(AssessmentKind.Homework, seed.Homework.Id, Guid.Empty, seed.Teacher.UserId);
        var handler = new AssessmentRevisionCommandHandler(fixture.Db, new(fixture.Db));
        var editor = await handler.Handle(new GetAssessmentEditorQuery(target), default);
        var definition = editor.Data!.Definition with
        { Questions = [editor.Data.Definition.Questions.Single() with { Points = 8 }] };
        var preview = await handler.Handle(new PreviewAssessmentRevisionQuery(target, definition,
            new(PreviousAttemptsPolicy.Regrade, ManualGrades: manualPolicy)), default);
        Assert.True(preview.Success, preview.Message);
        var impact = Assert.Single(preview.Data!.Attempts);
        Assert.Equal(seed.Submission.Id, impact.AttemptId);
        Assert.Equal(15, impact.PreviousScore);
        Assert.Equal(requiresReview ? null : (decimal?)15, impact.RevisedScore);
        Assert.Equal(requiresReview, impact.RequiresReview);
        fixture.Db.ChangeTracker.Clear();
        Assert.Equal(15, (await fixture.Db.HomeworkSubmissions.SingleAsync(s => s.Id == seed.Submission.Id)).OverallScore);
        Assert.Equal(4, (await fixture.Db.HomeworkQuestions.SingleAsync(q => q.HomeworkId == seed.Homework.Id)).PointsActive);
    }

    [Fact]
    public async Task RevisionPreviewAwardsRemovedQuestionOnlyWhenChosenWithoutSavingGrade()
    {
        await using var fixture = new PostgresLiveSupportFixture();
        await fixture.ResetAsync();
        var seed = await Seed(fixture.Db);
        var target = new AssessmentTarget(AssessmentKind.Homework, seed.Homework.Id, Guid.Empty, seed.Teacher.UserId);
        var definition = AssessmentDefinitionSnapshot.FromHomework(seed.Homework) with { Questions = [] };
        var preview = await new AssessmentRevisionCommandHandler(fixture.Db, new(fixture.Db)).Handle(
            new PreviewAssessmentRevisionQuery(target, definition,
                new(PreviousAttemptsPolicy.Regrade, RemovedQuestionPolicy.AwardFullPoints)), default);
        Assert.True(preview.Success, preview.Message);
        Assert.Equal(20, Assert.Single(preview.Data!.Attempts).RevisedScore);
        fixture.Db.ChangeTracker.Clear();
        Assert.Null((await fixture.Db.HomeworkAnswers.SingleAsync(a => a.HomeworkSubmissionId == seed.Submission.Id)).ScoreReceived);
        Assert.True(await fixture.Db.HomeworkQuestions.AnyAsync(q => q.HomeworkId == seed.Homework.Id && !q.IsRetired));
    }

    [Fact]
    public async Task RevisionSavePreservesLegacyHomeworkAnswersAndGradesAndRetryIsIdempotent()
    {
        await using var fixture = new PostgresLiveSupportFixture();
        await fixture.ResetAsync();
        var seed = await Seed(fixture.Db);
        var originalQuestion = seed.Homework.Questions.Single();
        seed.Submission.OverallScore = 15;
        seed.Submission.Status = SubmissionStatus.Graded;
        seed.Submission.Answers.Single().ScoreReceived = 3;
        await fixture.Db.SaveChangesAsync();
        var target = new AssessmentTarget(AssessmentKind.Homework, seed.Homework.Id, Guid.Empty, seed.Teacher.UserId);
        var handler = new AssessmentRevisionCommandHandler(fixture.Db, new(fixture.Db));
        var editor = await handler.Handle(new GetAssessmentEditorQuery(target), default);
        var replacement = editor.Data!.Definition.Questions.Single() with
        { Id = Guid.NewGuid(), Text = "السؤال الجديد", Points = 10 };
        var definition = editor.Data.Definition with { Title = "الواجب المعدل", TotalScore = 100, PassingScore = 90,
            DurationMinutes = null, IsActive = false, Questions = [replacement] };
        // Preview is a new request and must read PostgreSQL-normalized timestamps.
        fixture.Db.ChangeTracker.Clear();
        var preview = await handler.Handle(new PreviewAssessmentRevisionQuery(target, definition, new()), default);
        Assert.True(preview.Success, preview.Message);
        Assert.Equal(1, preview.Data!.AttemptCount);
        Assert.Equal(1, preview.Data.AddedQuestions);
        Assert.Equal(1, preview.Data.RemovedQuestions);
        var command = new SaveAssessmentRevisionCommand(target, definition, new(), preview.Data.RevisionToken, Guid.NewGuid());

        await using var duplicateContext = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseNpgsql(fixture.ConnectionString).Options);
        var duplicateHandler = new AssessmentRevisionCommandHandler(duplicateContext, new(duplicateContext));
        var saves = await Task.WhenAll(handler.Handle(command, default), duplicateHandler.Handle(command, default));
        Assert.All(saves, saved => Assert.True(saved.Success, saved.Message));
        Assert.True((await handler.Handle(command, default)).Success);
        fixture.Db.ChangeTracker.Clear();
        var submission = await fixture.Db.HomeworkSubmissions.Include(s => s.Answers).Include(s => s.Homework).ThenInclude(h => h.Questions)
            .SingleAsync(s => s.Id == seed.Submission.Id);
        Assert.Equal(15, submission.OverallScore);
        Assert.Equal(10, submission.PassingScoreSnapshot);
        Assert.Equal(20, submission.TotalScoreSnapshot);
        var answer = Assert.Single(submission.Answers);
        Assert.Equal(originalQuestion.Id, answer.QuestionId);
        Assert.Equal(3, answer.ScoreReceived);
        Assert.Equal("إجابة الطالب المقالي", answer.ProvidedAnswer);
        var oldDefinition = AssessmentDefinitionSnapshot.ResolveHomework(submission.Homework, submission.DefinitionSnapshotJson);
        Assert.Equal(originalQuestion.Id, Assert.Single(oldDefinition.Questions).Id);
        Assert.Equal(20, oldDefinition.TotalScore);
        Assert.Equal(30, oldDefinition.DurationMinutes);
        Assert.Null(submission.Homework.DurationMinutes);
        Assert.False(submission.Homework.IsActive);
        Assert.True(submission.Homework.Questions.Single(q => q.Id == originalQuestion.Id).IsRetired);
        Assert.False(submission.Homework.Questions.Single(q => q.Id == replacement.Id).IsRetired);
        Assert.Equal(1, await fixture.Db.AuditLogs.CountAsync(a => a.Id == command.OperationId));
    }

    [Fact]
    public async Task RevisionSaveRejectsStalePreviewWithoutChangingDefinitionOrCapturingAttempts()
    {
        await using var fixture = new PostgresLiveSupportFixture();
        await fixture.ResetAsync();
        var seed = await Seed(fixture.Db);
        var target = new AssessmentTarget(AssessmentKind.Homework, seed.Homework.Id, Guid.Empty, seed.Teacher.UserId);
        var handler = new AssessmentRevisionCommandHandler(fixture.Db, new(fixture.Db));
        var editor = await handler.Handle(new GetAssessmentEditorQuery(target), default);
        var definition = editor.Data!.Definition with { Title = "Must not save" };
        var preview = await handler.Handle(new PreviewAssessmentRevisionQuery(target, definition, new()), default);
        seed.Submission.Answers.Single().ScoreReceived = 2;
        await fixture.Db.SaveChangesAsync();
        var operationId = Guid.NewGuid();
        var saved = await handler.Handle(new SaveAssessmentRevisionCommand(target,
            definition, new(), preview.Data!.RevisionToken, operationId), default);
        Assert.False(saved.Success);
        fixture.Db.ChangeTracker.Clear();
        Assert.Equal("الواجب", (await fixture.Db.Homeworks.SingleAsync(h => h.Id == seed.Homework.Id)).Title);
        Assert.Null((await fixture.Db.HomeworkSubmissions.SingleAsync(s => s.Id == seed.Submission.Id)).DefinitionSnapshotJson);
        Assert.False(await fixture.Db.AuditLogs.AnyAsync(a => a.Id == operationId));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task RevisionSaveIsolatesSharedExamQuestionAndKeepsChosenAttemptDefinition(bool regrade)
    {
        await using var fixture = new PostgresLiveSupportFixture();
        await fixture.ResetAsync();
        var seed = await Seed(fixture.Db);
        var essay = await Essay(fixture.Db, seed.Teacher, seed.Submission.StudentId);
        var attempt = await fixture.Db.StudentExamAttempts.Include(a => a.Exam).ThenInclude(e => e.ExamQuestions)
            .ThenInclude(q => q.Question).SingleAsync(a => a.Id == essay.StudentExamAttemptId);
        var otherExam = new Exam { Title = "Shared bank", CreatedByTeacherId = seed.Teacher.Id, TotalScore = 10 };
        otherExam.ExamQuestions.Add(new() { QuestionBankItemId = essay.QuestionId, Points = 4 });
        fixture.Db.Exams.Add(otherExam);
        await fixture.Db.SaveChangesAsync();
        var target = new AssessmentTarget(AssessmentKind.Exam, attempt.ExamId, Guid.Empty, seed.Teacher.UserId);
        var handler = new AssessmentRevisionCommandHandler(fixture.Db, new(fixture.Db));
        var editor = await handler.Handle(new GetAssessmentEditorQuery(target), default);
        var definition = editor.Data!.Definition with
        { Questions = [editor.Data.Definition.Questions.Single() with { Text = "New rubric question", Points = 8 }] };
        var policy = new AssessmentRevisionPolicy(regrade ? PreviousAttemptsPolicy.Regrade : PreviousAttemptsPolicy.Preserve);
        // Preview is a new request and must read PostgreSQL-normalized timestamps.
        fixture.Db.ChangeTracker.Clear();
        var preview = await handler.Handle(new PreviewAssessmentRevisionQuery(target, definition, policy), default);

        var saved = await handler.Handle(new SaveAssessmentRevisionCommand(target, definition, policy, preview.Data!.RevisionToken,
            Guid.NewGuid(), ConfirmPreviousAttempts: regrade), default);
        Assert.True(saved.Success, saved.Message);
        fixture.Db.ChangeTracker.Clear();
        var current = await fixture.Db.Exams.Include(e => e.ExamQuestions).ThenInclude(q => q.Question).SingleAsync(e => e.Id == target.AssessmentId);
        Assert.Equal("New rubric question", Assert.Single(current.ExamQuestions).Question.Text);
        Assert.NotEqual(essay.QuestionId, current.ExamQuestions.Single().QuestionBankItemId);
        var shared = await fixture.Db.ExamQuestions.Include(q => q.Question).SingleAsync(q => q.ExamId == otherExam.Id);
        Assert.Equal("علل؟", shared.Question.Text);
        var snapshot = await fixture.Db.StudentExamAttempts.Where(a => a.Id == attempt.Id).Select(a => a.DefinitionSnapshotJson).SingleAsync();
        var oldQuestion = Assert.Single(AssessmentDefinitionSnapshot.ResolveExam(current, snapshot).ExamQuestions);
        Assert.Equal(regrade ? current.ExamQuestions.Single().QuestionBankItemId : essay.QuestionId, oldQuestion.QuestionBankItemId);
        Assert.Equal(regrade ? 8 : 4, oldQuestion.Points);
        var savedEssay = await fixture.Db.EssaySubmissions.SingleAsync(e => e.Id == essay.Id);
        Assert.Equal(regrade ? EssaySubmissionStatus.WaitTeacher : EssaySubmissionStatus.WaitAI, savedEssay.Status);
        Assert.Equal("شرح", savedEssay.AnswerText);
    }

    [Fact]
    public async Task RegradeSharedMcqMapsSelectedOptionToIsolatedBankAndPersistsCorrectedScore()
    {
        await using var fixture = new PostgresLiveSupportFixture();
        await fixture.ResetAsync();
        var seed = await Seed(fixture.Db);
        var bank = new QuestionBankItem
        {
            Text = "Shared MCQ", CreatedByTeacherId = seed.Teacher.Id, Type = ExamQuestionType.MCQ,
            Subject = new Subject { Name = "MCQ", NormalizedName = Guid.NewGuid().ToString("N") },
            Options = [new() { Text = "A", IsCorrect = true }, new() { Text = "B", IsCorrect = false }]
        };
        var exam = new Exam { Title = "MCQ exam", TotalScore = 10, PassingScore = 5, CreatedByTeacherId = seed.Teacher.Id };
        var question = new ExamQuestion { Question = bank, Points = 4 };
        exam.ExamQuestions.Add(question);
        var other = new Exam { Title = "Other MCQ exam", CreatedByTeacherId = seed.Teacher.Id };
        other.ExamQuestions.Add(new ExamQuestion { Question = bank, Points = 4 });
        var attempt = new StudentExamAttempt { Exam = exam, UserId = seed.Submission.StudentId, Evaluation = "راسب" };
        attempt.Answers.Add(new StudentAnswer { ExamQuestion = question, SelectedOption = bank.Options.Single(o => o.Text == "B"), SubmittedText = "B" });
        fixture.Db.StudentExamAttempts.Add(attempt);
        fixture.Db.Exams.Add(other);
        await fixture.Db.SaveChangesAsync();
        attempt.DefinitionSnapshotJson = AssessmentDefinitionSnapshot.FromExam(exam).ToJson();
        await fixture.Db.SaveChangesAsync();
        var target = new AssessmentTarget(AssessmentKind.Exam, exam.Id, Guid.Empty, seed.Teacher.UserId);
        var original = AssessmentDefinitionSnapshot.FromExam(exam);
        var definition = original with { Questions = [original.Questions.Single() with
            { Options = original.Questions.Single().Options.Select(o => o with { IsCorrect = o.Text == "B" }).ToArray() }] };
        var policy = new AssessmentRevisionPolicy(PreviousAttemptsPolicy.Regrade);
        var handler = new AssessmentRevisionCommandHandler(fixture.Db, new(fixture.Db));
        var preview = await handler.Handle(new PreviewAssessmentRevisionQuery(target, definition, policy), default);
        Assert.Equal(10, Assert.Single(preview.Data!.Attempts).RevisedScore);
        var saved = await handler.Handle(new SaveAssessmentRevisionCommand(target, definition, policy,
            preview.Data.RevisionToken, Guid.NewGuid(), ConfirmPreviousAttempts: true), default);
        Assert.True(saved.Success, saved.Message);
        fixture.Db.ChangeTracker.Clear();
        var persisted = await fixture.Db.StudentExamAttempts.Include(a => a.Answers).ThenInclude(a => a.SelectedOption)
            .SingleAsync(a => a.Id == attempt.Id);
        Assert.Equal(10, persisted.ScoreAchieved);
        Assert.True(persisted.IsPassed);
        Assert.True(Assert.Single(persisted.Answers).SelectedOption!.IsCorrect);
        Assert.Equal("B", persisted.Answers.Single().SubmittedText);
        Assert.NotEqual(bank.Id, persisted.Answers.Single().SelectedOption!.QuestionBankItemId);
        Assert.Equal("A", (await fixture.Db.QuestionOptions.SingleAsync(o => o.QuestionBankItemId == bank.Id && o.IsCorrect)).Text);
    }

    [Theory]
    [InlineData(3)]
    [InlineData(1.5)]
    public async Task HomeworkReviewShowsAnswerAndManualGradePersistsScaledScoreAndAudit(decimal points)
    {
        await using var fixture = new PostgresLiveSupportFixture();
        await fixture.ResetAsync();
        var seed = await Seed(fixture.Db);
        var target = new AssessmentTarget(AssessmentKind.Homework, seed.Homework.Id, seed.Submission.Id, seed.Teacher.UserId);
        var auth = new TeacherAuthorizationService(fixture.Db);
        var review = await new GetAssessmentReviewQueryHandler(fixture.Db, auth).Handle(new(target), default);
        Assert.Equal("إجابة الطالب المقالي", Assert.Single(review.Data!.Questions).Answer);
        Assert.True(review.Data.CanGrade);
        var graded = await new GradeAssessmentCommandHandler(fixture.Db, auth).Handle(new(target,
            [new(seed.Homework.Questions.Single().Id, points)], "راجع السبب"), default);
        Assert.True(graded.Success);
        fixture.Db.ChangeTracker.Clear();
        var saved = await fixture.Db.HomeworkSubmissions.Include(s => s.Answers).SingleAsync(s => s.Id == seed.Submission.Id);
        Assert.Equal(points * 5, saved.OverallScore);
        Assert.Equal(SubmissionStatus.Graded, saved.Status);
        Assert.Equal(points, Assert.Single(saved.Answers).AwardedScore);
        Assert.Equal(seed.Teacher.UserId, saved.AssistantReviewerId);
        Assert.Equal("راجع السبب", saved.AssistantNotes);
        Assert.True(await fixture.Db.AuditLogs.AnyAsync(a => a.EntityId == saved.Id && a.Action == "AssessmentManuallyGraded"));
    }

    [Fact]
    public async Task ManualGradePersistsZeroForUnansweredHomeworkQuestion()
    {
        await using var fixture = new PostgresLiveSupportFixture();
        await fixture.ResetAsync();
        var seed = await Seed(fixture.Db);
        fixture.Db.HomeworkAnswers.RemoveRange(await fixture.Db.HomeworkAnswers.Where(a => a.HomeworkSubmissionId == seed.Submission.Id).ToListAsync());
        await fixture.Db.SaveChangesAsync();
        var target = new AssessmentTarget(AssessmentKind.Homework, seed.Homework.Id, seed.Submission.Id, seed.Teacher.UserId);
        var result = await new GradeAssessmentCommandHandler(fixture.Db, new(fixture.Db))
            .Handle(new(target, [new(seed.Homework.Questions.Single().Id, 0)], null), default);
        Assert.True(result.Success);
        fixture.Db.ChangeTracker.Clear();
        var saved = await fixture.Db.HomeworkAnswers.SingleAsync(a => a.HomeworkSubmissionId == seed.Submission.Id);
        Assert.Equal(0, saved.ScoreReceived);
        Assert.Equal("", saved.ProvidedAnswer);
    }

    [Theory]
    [InlineData(-1)]
    [InlineData(5)]
    [InlineData(1.555)]
    public async Task InvalidHomeworkGradeCannotPartiallyChangeAnswers(decimal score)
    {
        await using var fixture = new PostgresLiveSupportFixture();
        await fixture.ResetAsync();
        var seed = await Seed(fixture.Db);
        var target = new AssessmentTarget(AssessmentKind.Homework, seed.Homework.Id, seed.Submission.Id, seed.Teacher.UserId);
        var result = await new GradeAssessmentCommandHandler(fixture.Db, new(fixture.Db))
            .Handle(new(target, [new(seed.Homework.Questions.Single().Id, score)], null), default);
        Assert.False(result.Success);
        fixture.Db.ChangeTracker.Clear();
        Assert.Null((await fixture.Db.HomeworkAnswers.SingleAsync(a => a.HomeworkSubmissionId == seed.Submission.Id)).ScoreReceived);
    }

    [Fact]
    public async Task OtherTeacherCannotReviewGradeDeleteOrExportHomework()
    {
        await using var fixture = new PostgresLiveSupportFixture();
        await fixture.ResetAsync();
        var seed = await Seed(fixture.Db);
        var other = await Teacher(fixture.Db);
        var auth = new TeacherAuthorizationService(fixture.Db);
        var target = new AssessmentTarget(AssessmentKind.Homework, seed.Homework.Id, seed.Submission.Id, other.UserId);
        Assert.False((await new GetAssessmentReviewQueryHandler(fixture.Db, auth).Handle(new(target), default)).Success);
        Assert.False((await new GradeAssessmentCommandHandler(fixture.Db, auth).Handle(new(target, [new(seed.Homework.Questions.Single().Id, 4)], null), default)).Success);
        Assert.False((await new DeleteHomeworkAttemptCommandHandler(fixture.Db, auth).Handle(new(seed.Homework.Id, seed.Submission.Id, other.UserId), default)).Success);
        Assert.False((await new GetMissingHomeworkStudentsQueryHandler(fixture.Db, auth, new AccessCheckService(fixture.Db)).Handle(new(seed.Homework.Id, other.UserId), default)).Success);
        var revisions = new AssessmentRevisionCommandHandler(fixture.Db, auth);
        Assert.False((await revisions.Handle(new GetAssessmentEditorQuery(target), default)).Success);
        Assert.False((await revisions.Handle(new SaveAssessmentRevisionCommand(target,
            AssessmentDefinitionSnapshot.FromHomework(seed.Homework), new(), "invalid", Guid.NewGuid()), default)).Success);
        Assert.True(await fixture.Db.HomeworkSubmissions.AnyAsync(s => s.Id == seed.Submission.Id));
    }

    [Fact]
    public async Task MissingHomeworkExportIncludesStartedButNotSubmittedAndExcludesExpiredAccess()
    {
        await using var fixture = new PostgresLiveSupportFixture();
        await fixture.ResetAsync();
        var seed = await Seed(fixture.Db);
        var missing = await Student(fixture.Db);
        var expired = await Student(fixture.Db);
        fixture.Db.StudentAccessGrants.Add(new() { UserId = missing.Id, LessonId = seed.Homework.LessonId, GrantType = CodeType.Lesson, IsActive = true });
        fixture.Db.StudentAccessGrants.Add(new() { UserId = expired.Id, LessonId = seed.Homework.LessonId, GrantType = CodeType.Lesson, IsActive = true, ExpiresAt = DateTime.UtcNow.AddDays(-1) });
        fixture.Db.HomeworkSubmissions.Add(new() { HomeworkId = seed.Homework.Id, StudentId = missing.Id, Status = SubmissionStatus.InProgress });
        await fixture.Db.SaveChangesAsync();
        var result = await new GetMissingHomeworkStudentsQueryHandler(fixture.Db, new(fixture.Db), new AccessCheckService(fixture.Db))
            .Handle(new(seed.Homework.Id, seed.Teacher.UserId), default);
        Assert.True(result.Success);
        Assert.Equal(missing.Id, Assert.Single(result.Data!.Students).StudentId);
        Assert.False(result.Data.HasMore);
    }

    [Fact]
    public async Task DeletingHomeworkAttemptRemovesOnlyItsAnswersAndRetainsAudit()
    {
        await using var fixture = new PostgresLiveSupportFixture();
        await fixture.ResetAsync();
        var seed = await Seed(fixture.Db);
        var other = await Student(fixture.Db);
        var retained = new HomeworkSubmission { HomeworkId = seed.Homework.Id, StudentId = other.Id };
        fixture.Db.HomeworkSubmissions.Add(retained);
        await fixture.Db.SaveChangesAsync();
        var result = await new DeleteHomeworkAttemptCommandHandler(fixture.Db, new(fixture.Db))
            .Handle(new(seed.Homework.Id, seed.Submission.Id, seed.Teacher.UserId), default);
        Assert.True(result.Success);
        Assert.False(await fixture.Db.HomeworkAnswers.AnyAsync(a => a.HomeworkSubmissionId == seed.Submission.Id));
        Assert.False(await fixture.Db.HomeworkSubmissions.AnyAsync(s => s.Id == seed.Submission.Id));
        Assert.True(await fixture.Db.HomeworkSubmissions.AnyAsync(s => s.Id == retained.Id));
        Assert.True(await fixture.Db.AuditLogs.AnyAsync(a => a.EntityId == seed.Submission.Id && a.Action == "HomeworkAttemptDeleted"));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task ManualEssayGradeWorksBeforeOrAfterAiWithoutDoubleCounting(bool aiFirst)
    {
        await using var fixture = new PostgresLiveSupportFixture();
        await fixture.ResetAsync();
        var seed = await Seed(fixture.Db);
        var essay = await Essay(fixture.Db, seed.Teacher, seed.Submission.StudentId);
        if (aiFirst) Assert.True((await new WebhookEssayGradedCommandHandler(fixture.Db).Handle(new(essay.Id, 1, "AI"), default)).Success);
        var manual = await new GradeEssayCommandHandler(fixture.Db, new(fixture.Db)).Handle(new(essay.Id, 2, "manual", seed.Teacher.UserId), default);
        Assert.True(manual.Success);
        Assert.True((await new WebhookEssayGradedCommandHandler(fixture.Db).Handle(new(essay.Id, 1, "late AI"), default)).Success);
        fixture.Db.ChangeTracker.Clear();
        Assert.Equal(5m, (await fixture.Db.StudentExamAttempts.SingleAsync(a => a.Id == essay.StudentExamAttemptId)).ScoreAchieved);
        Assert.Equal("manual", (await fixture.Db.EssaySubmissions.SingleAsync(e => e.Id == essay.Id)).TeacherFeedback);
    }

    [Fact]
    public async Task ConcurrentAiAndManualGradingKeepsTeacherGradeAndDeleteMakesLateCallbackNoOp()
    {
        await using var fixture = new PostgresLiveSupportFixture();
        await fixture.ResetAsync();
        var seed = await Seed(fixture.Db);
        var essay = await Essay(fixture.Db, seed.Teacher, seed.Submission.StudentId);
        await using var second = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseNpgsql(fixture.ConnectionString).Options);
        var teacher = new GradeEssayCommandHandler(fixture.Db, new(fixture.Db)).Handle(new(essay.Id, 1, "teacher wins", seed.Teacher.UserId), default);
        var ai = new WebhookEssayGradedCommandHandler(second).Handle(new(essay.Id, 1, "AI"), default);
        await Task.WhenAll(teacher, ai);
        Assert.True((await teacher).Success);
        Assert.True((await ai).Success);
        fixture.Db.ChangeTracker.Clear();
        Assert.Equal(1m, (await fixture.Db.EssaySubmissions.SingleAsync(e => e.Id == essay.Id)).TeacherFinalScore);
        var examId = await fixture.Db.StudentExamAttempts.Where(a => a.Id == essay.StudentExamAttemptId).Select(a => a.ExamId).SingleAsync();
        Assert.True((await new DeleteExamAttemptCommandHandler(fixture.Db, new(fixture.Db)).Handle(new(examId, essay.StudentExamAttemptId, seed.Teacher.UserId), default)).Success);
        var late = await new WebhookEssayGradedCommandHandler(fixture.Db).Handle(new(essay.Id, 1, "late"), default);
        Assert.Equal("Deleted", late.Data!.Status);
    }

    [Fact]
    public async Task ExamReviewAndManualGradeUseOnlyQuestionsAssignedToThisAttempt()
    {
        await using var fixture = new PostgresLiveSupportFixture();
        await fixture.ResetAsync();
        var seed = await Seed(fixture.Db);
        var essay = await Essay(fixture.Db, seed.Teacher, seed.Submission.StudentId);
        var attempt = await fixture.Db.StudentExamAttempts.Include(a => a.Exam).ThenInclude(e => e.ExamQuestions)
            .SingleAsync(a => a.Id == essay.StudentExamAttemptId);
        var assigned = attempt.Exam.ExamQuestions.Single().Id;
        essay.AiFeedback = "إجابتك مطابقة للنموذج المرجعي.";
        essay.AiInitialScore = 1;
        fixture.Db.ExamQuestions.Add(new ExamQuestion
        {
            ExamId = attempt.ExamId, Points = 20, Order = 2, Question = new QuestionBankItem
            {
                Text = "Not assigned to student", CreatedByTeacherId = seed.Teacher.Id, SubjectId = essay.Question.SubjectId
            }
        });
        await fixture.Db.SaveChangesAsync();
        var target = new AssessmentTarget(AssessmentKind.Exam, attempt.ExamId, attempt.Id, seed.Teacher.UserId);
        var auth = new TeacherAuthorizationService(fixture.Db);
        var review = await new GetAssessmentReviewQueryHandler(fixture.Db, auth).Handle(new(target), default);
        Assert.Equal(assigned, Assert.Single(review.Data!.Questions).QuestionId);
        Assert.Equal("شرح", review.Data.Questions[0].Answer);
        Assert.Equal(essay.AiFeedback, review.Data.Questions[0].AiFeedback);
        Assert.Equal(4m, review.Data.Questions[0].AiScore);
        var result = await new GradeAssessmentCommandHandler(fixture.Db, auth).Handle(new(target, [new(assigned, 3)], "manual"), default);
        Assert.True(result.Success);
        fixture.Db.ChangeTracker.Clear();
        Assert.Equal(7.5m, (await fixture.Db.StudentExamAttempts.SingleAsync(a => a.Id == attempt.Id)).ScoreAchieved);
        Assert.True((await new WebhookEssayGradedCommandHandler(fixture.Db).Handle(new(essay.Id, 1, "late"), default)).Success);
        fixture.Db.ChangeTracker.Clear();
        Assert.Equal(7.5m, (await fixture.Db.StudentExamAttempts.SingleAsync(a => a.Id == attempt.Id)).ScoreAchieved);
    }

    [Fact]
    public async Task ExamReviewDistinguishesUnsupportedLegacySnapshotFromMissingAttempt()
    {
        await using var fixture = new PostgresLiveSupportFixture();
        await fixture.ResetAsync();
        var seed = await Seed(fixture.Db);
        var essay = await Essay(fixture.Db, seed.Teacher, seed.Submission.StudentId);
        var attempt = await fixture.Db.StudentExamAttempts.SingleAsync(a => a.Id == essay.StudentExamAttemptId);
        attempt.DefinitionSnapshotJson = null;
        await fixture.Db.SaveChangesAsync();
        var auth = new TeacherAuthorizationService(fixture.Db);
        var legacyTarget = new AssessmentTarget(AssessmentKind.Exam, attempt.ExamId, attempt.Id, seed.Teacher.UserId);
        var missingTarget = legacyTarget with { AttemptId = Guid.NewGuid() };

        var unsupported = await new GetAssessmentReviewQueryHandler(fixture.Db, auth).Handle(new(legacyTarget), default);
        var missing = await new GetAssessmentReviewQueryHandler(fixture.Db, auth).Handle(new(missingTarget), default);

        Assert.False(unsupported.Success);
        Assert.Equal(AssessmentAttemptScaleNormalizer.UnsupportedLegacyMessage, unsupported.Message);
        Assert.False(missing.Success);
        Assert.Equal("المحاولة غير موجودة.", missing.Message);
    }

    private static User User(string name) => new() { FullName = name, PasswordHash = "test-only", PhoneNumber = $"01{Random.Shared.NextInt64(100000000, 999999999)}", IsActive = true };
    private static async Task<User> Student(AppDbContext db)
    {
        var student = User("طالب اختبار");
        student.UserRoles.Add(new UserRole { RoleId = await db.Roles.Where(r => r.Type == RoleType.Student).Select(r => r.Id).FirstAsync() });
        db.Users.Add(student); await db.SaveChangesAsync(); return student;
    }
    private static async Task<TeacherProfile> Teacher(AppDbContext db)
    {
        var user = User("مدرس اختبار");
        user.UserRoles.Add(new UserRole { RoleId = await db.Roles.Where(r => r.Type == RoleType.Teacher).Select(r => r.Id).FirstAsync() });
        var teacher = new TeacherProfile { User = user, IsContentVisibleToStudents = true };
        db.TeacherProfiles.Add(teacher); await db.SaveChangesAsync(); return teacher;
    }
    [Theory]
    [InlineData(0, 1, 4)]
    [InlineData(20, 1, 20)]
    [InlineData(20, 0, 0)]
    public async Task HomeworkAICompletesPendingAttemptsAndDuplicateCallbacksDoNotChangeGrades(int total, int correctness, int expected)
    {
        await using var fixture = new PostgresLiveSupportFixture();
        await fixture.ResetAsync();
        var seed = await Seed(fixture.Db);
        seed.Homework.TotalScore = total;
        seed.Homework.PassingScoreThreshold = total == 0 ? 0 : 10;
        seed.Submission.DefinitionSnapshotJson = AssessmentDefinitionSnapshot.FromHomework(seed.Homework).ToJson();
        await fixture.Db.SaveChangesAsync();
        var previousLesson = await fixture.Db.Lessons.SingleAsync(l => l.Id == seed.Homework.LessonId);
        var nextLesson = new Lesson { Title = "Next lesson", ContentSectionId = previousLesson.ContentSectionId, Order = previousLesson.Order + 1 };
        fixture.Db.Lessons.Add(nextLesson);
        fixture.Db.StudentAccessGrants.Add(new() { UserId = seed.Submission.StudentId, LessonId = nextLesson.Id, GrantType = CodeType.Lesson, IsActive = true });
        await fixture.Db.SaveChangesAsync();
        var lessonReader = new NaderGorge.Application.Features.Content.Queries.GetLessonDetailQueryHandler(fixture.Db,
            new AccessCheckService(fixture.Db), new TeacherAuthorizationService(fixture.Db));
        var before = await lessonReader.Handle(new(nextLesson.Id, seed.Submission.StudentId), default);
        Assert.True(before.Success, before.Message);
        Assert.True(before.Data!.IsLocked);
        var recovery = new HomeworkGradingRecoveryService(fixture.Db);
        Assert.Contains(seed.Submission.Id, await recovery.FindBatchAsync(Guid.Empty, default));
        Assert.True(await recovery.RecoverAsync(seed.Submission.Id, default));
        Assert.False(await recovery.RecoverAsync(seed.Submission.Id, default));
        var queued = await fixture.Db.OutboxEvents.SingleAsync(e => e.Type == HomeworkEvaluationQueue.EventType);
        var payload = System.Text.Json.JsonSerializer.Deserialize<HomeworkEvaluationPayload>(queued.PayloadJson)!;
        var answerId = Assert.Single(payload.Questions).AnswerId;
        var command = new WebhookHomeworkGradedCommand(seed.Submission.Id, payload.Fingerprint, [new(answerId, correctness, "AI explanation")]);
        var handler = new WebhookHomeworkGradedCommandHandler(fixture.Db);
        var graded = await handler.Handle(command, default);
        Assert.True(graded.Success, graded.Message);
        Assert.Equal("Graded", graded.Data!.Status);
        Assert.Equal("Superseded", (await handler.Handle(command, default)).Data!.Status);
        fixture.Db.ChangeTracker.Clear();
        var saved = await fixture.Db.HomeworkSubmissions.Include(s => s.Answers).SingleAsync(s => s.Id == seed.Submission.Id);
        Assert.Equal(expected, saved.OverallScore);
        Assert.Equal(total == 0 ? 4 : total, saved.TotalScoreSnapshot);
        Assert.NotNull(saved.GradedAt);
        var after = await lessonReader.Handle(new(nextLesson.Id, seed.Submission.StudentId), default);
        Assert.True(after.Success, after.Message);
        Assert.Equal(correctness == 0, after.Data!.IsLocked);
        Assert.Equal(1, await fixture.Db.OutboxEvents.CountAsync(e => e.Type == "HomeworkGraded"));
        Assert.Equal(1, await fixture.Db.AuditLogs.CountAsync(e => e.Action == "HomeworkAIGraded" && e.EntityId == saved.Id));
    }

    [Fact]
    public async Task ConcurrentHomeworkAIRecoveryAndCallbacksProduceOneFinalResult()
    {
        await using var fixture = new PostgresLiveSupportFixture();
        await fixture.ResetAsync();
        var seed = await Seed(fixture.Db);
        seed.Submission.DefinitionSnapshotJson = AssessmentDefinitionSnapshot.FromHomework(seed.Homework).ToJson();
        await fixture.Db.SaveChangesAsync();
        var recovered = await Task.WhenAll(Enumerable.Range(0, 2).Select(async _ =>
        {
            await using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseNpgsql(fixture.ConnectionString).Options);
            return await new HomeworkGradingRecoveryService(db).RecoverAsync(seed.Submission.Id, default);
        }));
        Assert.Single(recovered, success => success);
        var queued = await fixture.Db.OutboxEvents.SingleAsync(e => e.Type == HomeworkEvaluationQueue.EventType);
        var payload = System.Text.Json.JsonSerializer.Deserialize<HomeworkEvaluationPayload>(queued.PayloadJson)!;
        var callbacks = await Task.WhenAll(Enumerable.Range(0, 2).Select(async _ =>
        {
            await using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseNpgsql(fixture.ConnectionString).Options);
            return await new WebhookHomeworkGradedCommandHandler(db).Handle(new(seed.Submission.Id, payload.Fingerprint,
                [new(payload.Questions.Single().AnswerId, 1, "correct")]), default);
        }));
        Assert.All(callbacks, receipt => Assert.True(receipt.Success, receipt.Message));
        Assert.Single(callbacks, receipt => receipt.Data!.Status == "Graded");
        Assert.Equal(1, await fixture.Db.OutboxEvents.CountAsync(e => e.Type == "HomeworkGraded"));
    }

    [Theory]
    [InlineData("wrong-answer")]
    [InlineData("invalid-score")]
    [InlineData("duplicate")]
    [InlineData("changed-definition")]
    [InlineData("manual-grade")]
    public async Task HomeworkAIRejectsInvalidResultsAndCannotOverwriteChangedOrManuallyGradedAttempts(string scenario)
    {
        await using var fixture = new PostgresLiveSupportFixture();
        await fixture.ResetAsync();
        var seed = await Seed(fixture.Db);
        seed.Submission.DefinitionSnapshotJson = AssessmentDefinitionSnapshot.FromHomework(seed.Homework).ToJson();
        await fixture.Db.SaveChangesAsync();
        var fingerprint = HomeworkEvaluationQueue.Fingerprint(seed.Submission);
        var answerId = seed.Submission.Answers.Single().Id;
        HomeworkAIGrade[] grades = [new(answerId, 1, "feedback")];
        if (scenario == "wrong-answer") grades = [new(Guid.NewGuid(), 1, "feedback")];
        if (scenario == "invalid-score") grades = [new(answerId, 2, "feedback")];
        if (scenario == "duplicate") grades = [grades[0], grades[0]];
        if (scenario == "changed-definition")
            seed.Submission.DefinitionSnapshotJson = (AssessmentDefinitionSnapshot.Read(seed.Submission.DefinitionSnapshotJson!, "homework", seed.Homework.Id)
                with { RevisionId = Guid.NewGuid() }).ToJson();
        if (scenario == "manual-grade") { seed.Submission.Status = SubmissionStatus.Graded; seed.Submission.OverallScore = 7; }
        await fixture.Db.SaveChangesAsync();
        var response = await new WebhookHomeworkGradedCommandHandler(fixture.Db).Handle(new(seed.Submission.Id, fingerprint, grades), default);
        Assert.Equal(scenario is "changed-definition" or "manual-grade", response.Success);
        fixture.Db.ChangeTracker.Clear();
        var saved = await fixture.Db.HomeworkSubmissions.SingleAsync(s => s.Id == seed.Submission.Id);
        Assert.Equal(scenario == "manual-grade" ? 7 : 0, saved.OverallScore);
        Assert.False(await fixture.Db.OutboxEvents.AnyAsync(e => e.Type == "HomeworkGraded"));
    }

    [Fact]
    public async Task HomeworkPhotoIsBoundToItsAttemptAndGradedOnlyByItsTeacher()
    {
        await using var fixture = new PostgresLiveSupportFixture();
        await fixture.ResetAsync();
        var db = fixture.Db;
        var (homework, previous, teacher) = await Seed(db);
        var studentId = previous.StudentId;
        var other = await Teacher(db);
        db.HomeworkSubmissions.Remove(previous);
        homework.EssayGradingMode = ExamEssayGradingMode.ManualWithPhoto;
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();

        var access = new AccessCheckService(db);
        var started = await new StartHomeworkAttemptQueryHandler(db, access).Handle(new(homework.Id, studentId), default);
        Assert.True(started.Success, started.Message);
        Assert.True(started.Data!.AllowEssayPhotos);
        var attempt = started.Data.SubmissionId;
        var question = Assert.Single(started.Data.Questions).Id;
        static ControllerContext Actor(Guid id) => new()
        {
            HttpContext = new DefaultHttpContext
            {
                User = new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, id.ToString())], "Test"))
            }
        };
        var photos = new ExamPhotosController(db) { ControllerContext = Actor(studentId) };
        using var image = new Image<Rgb24>(40, 60);
        using var bytes = new MemoryStream();
        await image.SaveAsJpegAsync(bytes);
        Task<IActionResult> Upload(Guid id) => photos.UploadHomework(homework.Id, attempt, id, null,
            new FormFile(bytes, 0, bytes.Length, "file", "answer.jpg"), default);
        Assert.IsType<BadRequestObjectResult>(await Upload(Guid.NewGuid()));
        Assert.IsType<OkObjectResult>(await Upload(question));
        var photo = await db.HomeworkEssayPhotos.SingleAsync(p => p.SubmissionId == attempt);
        Assert.IsType<OkObjectResult>(await Upload(question));
        photos.ControllerContext = Actor(other.UserId);
        Assert.IsType<NotFoundResult>(await photos.ViewHomeworkPhoto(attempt, photo.Id, default));
        Assert.IsType<BadRequestObjectResult>(await Upload(question));
        photos.ControllerContext = Actor(studentId);
        Assert.IsType<FileContentResult>(await photos.ViewHomeworkPhoto(attempt, photo.Id, default));

        var auth = new TeacherAuthorizationService(db);
        var reviews = new AssessmentReviewController(null!) { ControllerContext = Actor(teacher.UserId) };
        Task<IActionResult> Read() => reviews.HomeworkPhoto(homework.Id, attempt, photo.Id, db, auth, default);
        Assert.IsType<NotFoundResult>(await Read());
        var effects = new HomeworkEffects();
        var submit = new SubmitHomeworkCommandHandler(db, effects, access, effects);
        SubmitHomeworkCommand WithPhoto(Guid? id) => new(homework.Id, studentId, [new(question, "", id)]);
        Assert.False((await submit.Handle(WithPhoto(Guid.NewGuid()), default)).Success);
        var sent = await submit.Handle(WithPhoto(photo.Id), default);
        Assert.True(sent.Success, sent.Message);
        db.ChangeTracker.Clear();
        Assert.True((await submit.Handle(WithPhoto(photo.Id), default)).Success);
        Assert.False((await submit.Handle(WithPhoto(null), default)).Success);
        Assert.IsType<BadRequestObjectResult>(await Upload(question));
        Assert.Single(await db.HomeworkEssayPhotos.Where(p => p.SubmissionId == attempt).ToListAsync());
        Assert.False(await db.OutboxEvents.AnyAsync(e => e.Type == HomeworkEvaluationQueue.EventType));
        var target = new AssessmentTarget(AssessmentKind.Homework, homework.Id, attempt, teacher.UserId);
        var review = await new GetAssessmentReviewQueryHandler(db, auth).Handle(new(target), default);
        Assert.Equal(photo.Id, Assert.Single(review.Data!.Questions).PhotoId);
        Assert.Equal("PendingReview", review.Data.Status);
        Assert.IsType<FileContentResult>(await Read());
        reviews.ControllerContext = Actor(other.UserId);
        Assert.IsType<ForbidResult>(await Read());
        var grade = await new GradeAssessmentCommandHandler(db, auth).Handle(new(target, [new(question, 3)], "جيد"), default);
        Assert.True(grade.Success, grade.Message);
        var result = await new GetHomeworkResultQueryHandler(db, access).Handle(new(homework.Id, studentId), default);
        Assert.Equal(15m, result.Data!.Score);
        Assert.Equal(photo.Id, Assert.Single(result.Data.QuestionReviews).PhotoId);
    }

    private sealed class HomeworkEffects : IPublisher, IJobEnqueuer
    {
        public Task EnqueueJobAsync<T>(string queueName, string jobName, T data) => Task.CompletedTask;
        public Task Publish(object notification, CancellationToken cancellationToken = default) => Task.CompletedTask;
        public Task Publish<T>(T notification, CancellationToken cancellationToken = default) where T : INotification => Task.CompletedTask;
    }

    private static async Task<(Homework Homework, HomeworkSubmission Submission, TeacherProfile Teacher)> Seed(AppDbContext db)
    {
        var teacher = await Teacher(db);
        var student = await Student(db);
        var package = new Package { Name = "اختبار", TeacherId = teacher.Id, Subject = new Subject { Name = "اختبار", NormalizedName = Guid.NewGuid().ToString("N") } };
        var lesson = new Lesson { Title = "الحصة", ContentSection = new ContentSection { Title = "الشهر", Term = new Term { Title = "الترم", Package = package } } };
        db.Lessons.Add(lesson); await db.SaveChangesAsync();
        var homework = new Homework { LessonId = lesson.Id, Title = "الواجب", TotalScore = 20, PassingScoreThreshold = 10, IsActive = true };
        var question = new HomeworkQuestion { BodyText = "علل؟", QuestionType = HomeworkQuestionType.Essay, PointsActive = 4, Order = 1 };
        homework.Questions.Add(question);
        var submission = new HomeworkSubmission { Homework = homework, StudentId = student.Id, SubmittedAt = DateTime.UtcNow, Status = SubmissionStatus.PendingReview };
        submission.Answers.Add(new HomeworkAnswer { Question = question, ProvidedAnswer = "إجابة الطالب المقالي" });
        db.HomeworkSubmissions.Add(submission);
        db.StudentAccessGrants.Add(new() { UserId = student.Id, LessonId = lesson.Id, GrantType = CodeType.Lesson, IsActive = true });
        await db.SaveChangesAsync(); return (homework, submission, teacher);
    }
    private static async Task<EssaySubmission> Essay(AppDbContext db, TeacherProfile teacher, Guid studentId)
    {
        var question = new QuestionBankItem { Text = "علل؟", WrittenCorrection = "الإجابة النموذجية", Type = ExamQuestionType.Essay, CreatedByTeacherId = teacher.Id, Subject = new Subject { Name = "Essay subject", NormalizedName = Guid.NewGuid().ToString("N") } };
        var exam = new Exam { Title = "امتحان", TotalScore = 10, PassingScore = 5, CreatedByTeacherId = teacher.Id };
        var examQuestion = new ExamQuestion { Question = question, Points = 4, Order = 1 };
        exam.ExamQuestions.Add(examQuestion);
        var attempt = new StudentExamAttempt { Exam = exam, UserId = studentId, Evaluation = "قيد التصحيح", StartedAt = DateTime.UtcNow,
            DefinitionSnapshotJson = AssessmentDefinitionSnapshot.FromExam(exam).ToJson() };
        attempt.Answers.Add(new StudentAnswer { ExamQuestion = examQuestion, SubmittedText = "شرح" });
        var essay = new EssaySubmission { Attempt = attempt, StudentId = studentId, Question = question, AnswerText = "شرح", Status = EssaySubmissionStatus.WaitAI };
        db.EssaySubmissions.Add(essay); await db.SaveChangesAsync(); return essay;
    }
}

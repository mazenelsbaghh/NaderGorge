using NaderGorge.Application.Features.Exams.Queries;
using NaderGorge.Application.Features.Assessments;
using NaderGorge.Domain.Interfaces;
using NaderGorge.Domain.Entities;
using NaderGorge.Infrastructure.Data;

namespace NaderGorge.Application.Tests;

public class GetLatestPassedExamResultQueryTests
{
    // Ashraf comprehensive, 2026-12-06: all 1,274 submitted students had no audio in their snapshots.
    [Theory]
    [InlineData(null, "/uploads/audio/added-correction.mp3")]
    [InlineData(" ", "/uploads/audio/added-correction.mp3")]
    [InlineData("/uploads/audio/saved-correction.mp3", "/uploads/audio/saved-correction.mp3")]
    public async Task CorrectionAddedAfterSubmissionAppearsWithoutChangingSavedResults(string? savedAudio, string expectedAudio)
    {
        await using var db = TestAppDbContextFactory.Create();
        var student = await TestAppDbContextFactory.SeedUserAsync(db, "Audio review student", "520");
        var (exam, examQuestion, question, correctOption, _) = await TestAppDbContextFactory.SeedFindTheMistakeExamAsync(db);
        question.AudioUrl = savedAudio;
        var attempt = await TestAppDbContextFactory.SeedAttemptAsync(db, exam.Id, student.Id);
        var savedDefinition = attempt.DefinitionSnapshotJson;
        var originalText = question.Text;
        attempt.Evaluation = "ممتاز";
        attempt.IsPassed = true;
        attempt.ScoreAchieved = 2;
        var answer = db.StudentAnswers.Single(a => a.StudentExamAttemptId == attempt.Id);
        answer.SelectedOptionId = correctOption.Id;
        answer.IsCorrect = true;
        answer.PointsAwarded = 2;
        question.AudioUrl = "/uploads/audio/added-correction.mp3";
        question.Text = "Changed after submission";
        exam.TotalScore = examQuestion.Points = 999;
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();

        var direct = await new GetExamAttemptResultQueryHandler(db).Handle(new(attempt.Id, student.Id), default);
        var latest = await new GetLatestPassedExamResultQueryHandler(db, AllowAccess.Instance)
            .Handle(new(exam.Id, student.Id), default);

        foreach (var response in new[] { direct, latest })
        {
            Assert.True(response.Success, response.Message);
            Assert.Equal(2, response.Data!.ScoreAchieved);
            Assert.Equal(2, response.Data.TotalScore);
            var review = Assert.Single(response.Data.Questions);
            Assert.Equal(expectedAudio, review.AudioUrl);
            Assert.Equal(originalText, review.QuestionText);
            Assert.Equal("rise", review.SelectedOptionText);
            Assert.True(review.IsCorrect);
            Assert.Equal(2, review.PointsAwarded);
        }
        Assert.Equal(savedDefinition, db.StudentExamAttempts.Single(a => a.Id == attempt.Id).DefinitionSnapshotJson);
        Assert.Equal(2, db.StudentExamAttempts.Single(a => a.Id == attempt.Id).ScoreAchieved);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task LateCorrectionDoesNotLeakForHiddenAnswersOrAReplacementQuestion(bool replaceQuestion)
    {
        await using var db = TestAppDbContextFactory.Create();
        var student = await TestAppDbContextFactory.SeedUserAsync(db, "Private review student", "521");
        var (exam, examQuestion, question, _, _) = await TestAppDbContextFactory.SeedFindTheMistakeExamAsync(db);
        var attempt = await TestAppDbContextFactory.SeedAttemptAsync(db, exam.Id, student.Id);
        attempt.Evaluation = "ممتاز";
        attempt.IsPassed = true;
        if (replaceQuestion)
        {
            var replacement = new QuestionBankItem
            {
                Id = Guid.NewGuid(), Text = "Different question at the same position",
                AudioUrl = "/uploads/audio/unrelated.mp3"
            };
            db.QuestionBankItems.Add(replacement);
            examQuestion.QuestionBankItemId = replacement.Id;
            examQuestion.Question = replacement;
        }
        else
        {
            question.AudioUrl = "/uploads/audio/hidden.mp3";
            exam.ShowAnswersToStudents = false;
        }
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();

        var direct = await new GetExamAttemptResultQueryHandler(db).Handle(new(attempt.Id, student.Id), default);
        var latest = await new GetLatestPassedExamResultQueryHandler(db, AllowAccess.Instance)
            .Handle(new(exam.Id, student.Id), default);

        foreach (var response in new[] { direct, latest })
        {
            Assert.True(response.Success, response.Message);
            if (replaceQuestion)
                Assert.Null(Assert.Single(response.Data!.Questions).AudioUrl);
            else
                Assert.Empty(response.Data!.Questions);
        }
    }

    [Fact]
    public async Task ResultUsesAttemptDefinitionAfterQuestionAndExamAreEdited()
    {
        await using AppDbContext db = TestAppDbContextFactory.Create();
        var student = await TestAppDbContextFactory.SeedUserAsync(db, "Snapshot student", "509");
        var (exam, examQuestion, question, correctOption, _) = await TestAppDbContextFactory.SeedFindTheMistakeExamAsync(db);
        var originalText = question.Text;
        var originalTotal = exam.TotalScore;
        var attempt = await TestAppDbContextFactory.SeedAttemptAsync(db, exam.Id, student.Id);
        attempt.Evaluation = "ممتاز";
        attempt.IsPassed = true;
        attempt.DefinitionSnapshotJson = AssessmentDefinitionSnapshot.FromExam(exam).ToJson();
        question.Text = "New live question";
        exam.TotalScore = 999;
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();

        var response = await new GetExamAttemptResultQueryHandler(db)
            .Handle(new(attempt.Id, student.Id), CancellationToken.None);

        Assert.True(response.Success);
        Assert.Equal(originalTotal, response.Data!.TotalScore);
        Assert.Equal(originalText, Assert.Single(response.Data.Questions).QuestionText);
    }

    [Fact]
    public async Task Handle_IgnoresFailedAttempts()
    {
        await using AppDbContext db = TestAppDbContextFactory.Create();
        var student = await TestAppDbContextFactory.SeedUserAsync(db, "Student", "501");
        var (exam, _, _, _, _) = await TestAppDbContextFactory.SeedFindTheMistakeExamAsync(db);
        var failedAttempt = await TestAppDbContextFactory.SeedAttemptAsync(db, exam.Id, student.Id);
        failedAttempt.Evaluation = "ضعيف";
        failedAttempt.IsPassed = false;
        failedAttempt.ScoreAchieved = 0;
        await db.SaveChangesAsync();

        var handler = new GetLatestPassedExamResultQueryHandler(db, AllowAccess.Instance);
        var result = await handler.Handle(new GetLatestPassedExamResultQuery(exam.Id, student.Id), CancellationToken.None);

        Assert.False(result.Success);
        Assert.Null(result.Data);
    }

    [Fact]
    public async Task Handle_ReturnsLatestPassedAttempt()
    {
        await using AppDbContext db = TestAppDbContextFactory.Create();
        var student = await TestAppDbContextFactory.SeedUserAsync(db, "Student", "502");
        var (exam, _, question, _, _) = await TestAppDbContextFactory.SeedFindTheMistakeExamAsync(db);
        question.AudioUrl = "/uploads/audio/exam-correction.mp3";
        question.WrittenCorrection = "التصحيح المسجل للسؤال";
        var failedAttempt = await TestAppDbContextFactory.SeedAttemptAsync(db, exam.Id, student.Id);
        failedAttempt.Evaluation = "ضعيف";
        failedAttempt.IsPassed = false;

        var passedAttempt = await TestAppDbContextFactory.SeedAttemptAsync(db, exam.Id, student.Id);
        passedAttempt.Evaluation = "ممتاز";
        passedAttempt.IsPassed = true;
        passedAttempt.ScoreAchieved = exam.TotalScore;
        passedAttempt.DefinitionSnapshotJson = AssessmentDefinitionSnapshot.FromExam(exam).ToJson();
        await db.SaveChangesAsync();

        var handler = new GetLatestPassedExamResultQueryHandler(db, AllowAccess.Instance);
        var result = await handler.Handle(new GetLatestPassedExamResultQuery(exam.Id, student.Id), CancellationToken.None);

        Assert.True(result.Success);
        Assert.Equal(passedAttempt.Id, result.Data!.AttemptId);
        Assert.True(result.Data.IsPassed);
        var questionReview = Assert.Single(result.Data.Questions);
        Assert.Equal("/uploads/audio/exam-correction.mp3", questionReview.AudioUrl);
        Assert.Equal("التصحيح المسجل للسؤال", questionReview.WrittenCorrection);
    }

    [Fact]
    public async Task LatestResult_ReturnsMostRecentSubmittedAttemptEvenBeforeItPasses()
    {
        await using AppDbContext db = TestAppDbContextFactory.Create();
        var student = await TestAppDbContextFactory.SeedUserAsync(db, "Student", "503");
        var (exam, _, _, _, _) = await TestAppDbContextFactory.SeedFindTheMistakeExamAsync(db);
        var attempt = await TestAppDbContextFactory.SeedAttemptAsync(db, exam.Id, student.Id);
        attempt.Evaluation = "قيد التصحيح";
        attempt.IsPassed = false;
        attempt.DefinitionSnapshotJson = AssessmentDefinitionSnapshot.FromExam(exam).ToJson();
        await db.SaveChangesAsync();

        var handler = new GetLatestExamAttemptResultQueryHandler(db, AllowAccess.Instance);
        var result = await handler.Handle(new GetLatestExamAttemptResultQuery(exam.Id, student.Id), CancellationToken.None);

        Assert.True(result.Success);
        Assert.Equal(attempt.Id, result.Data!.AttemptId);
        Assert.False(result.Data.IsPassed);
    }

    [Fact]
    public async Task MonthTransferResults_PreferHighestFinalAttemptOverMoreRecentAttempts()
    {
        await using var db = TestAppDbContextFactory.Create();
        var student = await TestAppDbContextFactory.SeedUserAsync(db, "Transferred student", "510");
        var (exam, _, _, _, _) = await TestAppDbContextFactory.SeedFindTheMistakeExamAsync(
            db, TransferredCourseExamResults.LectureNineExamId);
        var oldest = new DateTime(2026, 11, 1, 10, 0, 0, DateTimeKind.Utc);
        var best = await TestAppDbContextFactory.SeedAttemptAsync(db, exam.Id, student.Id);
        var lower = await TestAppDbContextFactory.SeedAttemptAsync(db, exam.Id, student.Id);
        var pending = await TestAppDbContextFactory.SeedAttemptAsync(db, exam.Id, student.Id);
        best.SubmittedAt = best.UpdatedAt = oldest;
        best.ScoreAchieved = 1.75m;
        best.IsPassed = true;
        best.Evaluation = "ممتاز";
        lower.SubmittedAt = lower.UpdatedAt = oldest.AddDays(1);
        lower.ScoreAchieved = 1;
        lower.IsPassed = true;
        lower.Evaluation = "جيد";
        pending.SubmittedAt = pending.UpdatedAt = oldest.AddDays(2);
        pending.ScoreAchieved = 2;
        pending.Evaluation = "قيد التصحيح";
        await db.SaveChangesAsync();

        var latest = await new GetLatestExamAttemptResultQueryHandler(db, AllowAccess.Instance)
            .Handle(new(exam.Id, student.Id), default);
        var passed = await new GetLatestPassedExamResultQueryHandler(db, AllowAccess.Instance)
            .Handle(new(exam.Id, student.Id), default);

        Assert.True(latest.Success);
        Assert.Equal(best.Id, latest.Data!.AttemptId);
        Assert.Equal(1.75m, latest.Data.ScoreAchieved);
        Assert.True(passed.Success);
        Assert.Equal(best.Id, passed.Data!.AttemptId);
    }

    [Fact]
    public async Task DirectAndLatestResultsReturnManualReconciliationForNullSnapshot()
    {
        await using AppDbContext db = TestAppDbContextFactory.Create();
        var student = await TestAppDbContextFactory.SeedUserAsync(db, "Legacy", "504");
        var (exam, _, _, _, _) = await TestAppDbContextFactory.SeedFindTheMistakeExamAsync(db);
        var attempt = await TestAppDbContextFactory.SeedAttemptAsync(db, exam.Id, student.Id);
        attempt.DefinitionSnapshotJson = null;
        attempt.Evaluation = "ممتاز";
        attempt.IsPassed = true;
        await db.SaveChangesAsync();

        var direct = await new GetExamAttemptResultQueryHandler(db).Handle(new(attempt.Id, student.Id), default);
        var latest = await new GetLatestPassedExamResultQueryHandler(db, AllowAccess.Instance)
            .Handle(new(exam.Id, student.Id), default);

        Assert.False(direct.Success);
        Assert.Equal(AssessmentAttemptScaleNormalizer.UnsupportedLegacyMessage, direct.Message);
        Assert.False(latest.Success);
        Assert.Equal(AssessmentAttemptScaleNormalizer.UnsupportedLegacyMessage, latest.Message);
    }

    [Fact]
    public async Task HistoricalPassedDecisionRemainsPassedAfterNumericScaleProjection()
    {
        await using AppDbContext db = TestAppDbContextFactory.Create();
        var student = await TestAppDbContextFactory.SeedUserAsync(db, "Historical pass", "505");
        var (exam, _, _, _, _) = await TestAppDbContextFactory.SeedFindTheMistakeExamAsync(db);
        var attempt = await TestAppDbContextFactory.SeedAttemptAsync(db, exam.Id, student.Id);
        var saved = AssessmentDefinitionSnapshot.Read(attempt.DefinitionSnapshotJson!, "exam", exam.Id);
        attempt.DefinitionSnapshotJson = (saved with
        {
            TotalScore = 20m,
            PassingScore = 12m,
            UsesAssignedQuestionPoints = false,
            ReserveQuestions = [saved.Questions[0] with { Id = Guid.NewGuid(), Points = 10m }]
        }).ToJson();
        attempt.Evaluation = "ممتاز";
        attempt.IsPassed = true;
        attempt.ScoreAchieved = 16m;
        await db.SaveChangesAsync();

        var latest = await new GetLatestPassedExamResultQueryHandler(db, AllowAccess.Instance)
            .Handle(new(exam.Id, student.Id), default);

        Assert.True(latest.Success, latest.Message);
        Assert.True(latest.Data!.IsPassed);
        Assert.Equal(0m, latest.Data.ScoreAchieved);
        Assert.Equal(saved.Questions.Sum(question => question.Points), latest.Data.TotalScore);
    }

    // Regression: completed essay grading displayed a green correct badge even for zero marks.
    [Theory]
    [InlineData(0, EssaySubmissionStatus.TeacherGraded, false)]
    [InlineData(4, EssaySubmissionStatus.TeacherGraded, false)]
    [InlineData(8, EssaySubmissionStatus.TeacherGraded, true)]
    [InlineData(null, EssaySubmissionStatus.TeacherGraded, false)]
    [InlineData(8, EssaySubmissionStatus.WaitAI, false)]
    public async Task EssayResultCorrectnessUsesFinalMarksInBothResultViews(
        int? finalScore, EssaySubmissionStatus status, bool expectedCorrect)
    {
        await using AppDbContext db = TestAppDbContextFactory.Create();
        var student = await TestAppDbContextFactory.SeedUserAsync(db, "Essay result student", "510");
        var (exam, _, essayQuestion, _, bankQuestion, _, _) = await TestAppDbContextFactory.SeedEssayExamAsync(db);
        var attempt = await TestAppDbContextFactory.SeedAttemptAsync(db, exam.Id, student.Id);
        attempt.IsPassed = true;
        attempt.Evaluation = "مكتمل";
        db.EssaySubmissions.Add(new EssaySubmission
        {
            Id = Guid.NewGuid(), StudentId = student.Id, QuestionId = bankQuestion.Id,
            StudentExamAttemptId = attempt.Id, AnswerText = "fe2o2",
            TeacherFinalScore = finalScore, Status = status
        });
        essayQuestion.Points = 100;
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();

        var direct = await new GetExamAttemptResultQueryHandler(db).Handle(new(attempt.Id, student.Id), default);
        var latest = await new GetLatestPassedExamResultQueryHandler(db, AllowAccess.Instance)
            .Handle(new(exam.Id, student.Id), default);

        foreach (var response in new[] { direct, latest })
        {
            Assert.True(response.Success, response.Message);
            var review = Assert.Single(response.Data!.Questions, question => question.ExamQuestionId == essayQuestion.Id);
            Assert.Equal(expectedCorrect, review.IsCorrect);
            Assert.Equal(status == EssaySubmissionStatus.TeacherGraded ? finalScore ?? 0 : 0, review.PointsAwarded);
            Assert.Equal("fe2o2", review.SelectedOptionText);
            Assert.True(review.IsAnswered);
        }
    }

    private sealed class AllowAccess : IAccessCheckService
    {
        public static readonly AllowAccess Instance = new();
        public Task<bool> HasAccessToPackageAsync(Guid userId, Guid packageId, CancellationToken ct = default) => Task.FromResult(true);
        public Task<bool> HasAccessToLessonAsync(Guid userId, Guid lessonId, CancellationToken ct = default) => Task.FromResult(true);
        public Task<bool> HasAccessToVideoAsync(Guid userId, Guid lessonVideoId, CancellationToken ct = default) => Task.FromResult(true);
        public Task<bool> HasAccessToExamAsync(Guid userId, Guid examId, CancellationToken ct = default) => Task.FromResult(true);
    }
}

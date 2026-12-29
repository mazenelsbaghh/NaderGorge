using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using NaderGorge.Application.Features.Assessments;
using NaderGorge.Application.Features.Student.Queries;
using NaderGorge.Application.Services;
using NaderGorge.Domain.Entities;
using NaderGorge.Domain.Entities.Homework;
using NaderGorge.Domain.Enums;
using NaderGorge.Infrastructure.Data;

namespace NaderGorge.Application.Tests;

/// <summary>A single-teacher student site shares accounts with the platform but must show only that teacher.</summary>
public sealed class TeacherScopedStudentDataTests
{
    [Fact]
    public async Task EveryStudentList_ReturnsOnlyTheRequestedTeacher_AndEverythingWithoutOne()
    {
        await using var connection = new SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        await using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseSqlite(connection).Options);
        await db.Database.EnsureCreatedAsync();
        var student = await TestAppDbContextFactory.SeedUserAsync(db, "Student", "scope-student");
        db.StudentProfiles.Add(new StudentProfile
        {
            User = student, UserId = student.Id, DateOfBirth = new DateTime(2009, 1, 1), Governorate = "Cairo",
            Address = "Test", EducationStage = EducationStage.Secondary, GradeLevel = GradeLevel.FirstSecondary
        });
        var nader = await SeedTeacherAsync(db, student, "History");
        await SeedTeacherAsync(db, student, "Physics");
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();

        var scope = new AcademicScopeService(db);
        var archive = new ContentArchiveAccessService(db);
        var dashboard = new GetDashboardQueryHandler(db, scope, archive);
        var lessons = new GetMyLessonsQueryHandler(db, scope, archive);
        var quickAccess = new GetQuickAccessQueryHandler(db, scope, archive);
        var progress = new GetProgressQueryHandler(db, scope, archive);
        var grades = new GetStudentGradesQueryHandler(db);
        var mistakes = new GetMistakesQueryHandler(db, scope, new AccessCheckService(db, scope), archive);

        var all = (await dashboard.Handle(new(student.Id), default)).Data!;
        Assert.Equal(2, all.ActivePackages.Count);
        Assert.Equal(2, all.TotalLessons);
        Assert.Equal(2, all.UpcomingExams.Count);
        Assert.Equal(2, all.UpcomingHomeworks.Count);
        Assert.Equal(2, (await lessons.Handle(new(student.Id), default)).Data!.Count);
        Assert.Equal(2, (await quickAccess.Handle(new(student.Id), default)).Data!.Count);
        Assert.Equal(2, (await progress.Handle(new(student.Id), default)).Data!.Packages.Count);
        Assert.Equal(4, (await grades.Handle(new(student.Id), default)).Data!.TotalCount);
        Assert.Equal(2, (await mistakes.Handle(new(student.Id), default)).Data!.ExamsWithMistakes);

        var own = (await dashboard.Handle(new(student.Id, nader), default)).Data!;
        Assert.Equal("History", Assert.Single(own.ActivePackages).Name);
        Assert.Equal(1, own.TotalLessons);
        Assert.Equal("History", own.ResumePoint?.PackageName);
        Assert.Equal("History exam", Assert.Single(own.UpcomingExams).ExamTitle);
        Assert.Equal("History homework", Assert.Single(own.UpcomingHomeworks).HomeworkTitle);
        Assert.Equal("History", Assert.Single((await lessons.Handle(new(student.Id, nader), default)).Data!).PackageName);
        Assert.Equal("History lesson", Assert.Single((await quickAccess.Handle(new(student.Id, nader), default)).Data!).Title);
        Assert.Equal("History", Assert.Single((await progress.Handle(new(student.Id, nader), default)).Data!.Packages).Name);
        var ownGrades = (await grades.Handle(new(student.Id, TeacherId: nader), default)).Data!;
        Assert.Equal(2, ownGrades.TotalCount);
        Assert.All(ownGrades.Items, row => Assert.StartsWith("History", row.Title));
        var ownMistakes = (await mistakes.Handle(new(student.Id, TeacherId: nader), default)).Data!;
        Assert.Equal("History", Assert.Single(ownMistakes.Terms).PackageName);
        Assert.Equal("History exam", Assert.Single(ownMistakes.ExamMistakes).ExamTitle);
        Assert.Equal("History homework", Assert.Single(ownMistakes.HomeworkWeaknesses).HomeworkTitle);

        var stranger = (await dashboard.Handle(new(student.Id, Guid.NewGuid()), default)).Data!;
        Assert.Empty(stranger.ActivePackages);
        Assert.Null(stranger.ResumePoint);
    }

    [Fact]
    public async Task Mistakes_FilterBeforePaging_AndKeepSameNamedTermsInDifferentCoursesSeparate()
    {
        await using var connection = new SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        await using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseSqlite(connection).Options);
        await db.Database.EnsureCreatedAsync();
        var student = await TestAppDbContextFactory.SeedUserAsync(db, "Student", "term-student");
        db.StudentProfiles.Add(new StudentProfile
        {
            User = student, EducationStage = EducationStage.Secondary, GradeLevel = GradeLevel.FirstSecondary
        });
        var teacher = await SeedTeacherAsync(db, student, "History");
        await SeedTeacherAsync(db, student, "Physics");
        foreach (var submission in await db.HomeworkSubmissions.Include(s => s.Homework).ThenInclude(h => h.Questions).ToListAsync())
            db.Add(new HomeworkAnswer { Submission = submission, Question = submission.Homework.Questions.Single(), ScoreReceived = 2 });

        var lesson = await db.Lessons.SingleAsync(l => l.Title == "History lesson");
        var term = lesson.ContentSection.Term;
        var nextTerm = new Term { Title = "Next", Package = term.Package, Order = 2 };
        db.Lessons.Add(new Lesson { Title = "Next lesson", ContentSection = new ContentSection { Term = nextTerm } });
        db.Lessons.Add(new Lesson { ContentSection = new ContentSection { Term = new Term { Package = term.Package, IsSystemContainer = true } } });
        // Move the exam to the video and link both ways. It must still appear exactly once.
        var exam = await db.Exams.SingleAsync(e => e.Id == lesson.ExamId);
        lesson.ExamId = null;
        var video = new LessonVideo
        {
            Lesson = lesson, Title = "History video", Provider = "youtube", ExamId = exam.Id,
            VideoType = new VideoType { Name = "Main", NormalizedName = "MAIN" }
        };
        db.LessonVideos.Add(video);
        await db.SaveChangesAsync();
        exam.LessonVideoId = video.Id;
        var second = new Exam { Title = "Second exam", TotalScore = 10, CreatedByTeacherId = teacher };
        var question = new ExamQuestion { Question = exam.ExamQuestions.Single().Question, Points = 10, Order = 1 };
        second.ExamQuestions.Add(question);
        db.AddRange(new Lesson { Title = "Second lesson", ContentSection = new ContentSection { Term = term }, ExamId = second.Id },
            new StudentExamAttempt { User = student, Exam = second, SubmittedAt = DateTime.UtcNow,
                DefinitionSnapshotJson = AssessmentDefinitionSnapshot.FromExam(second).ToJson(),
                Answers = [new StudentAnswer { ExamQuestion = question, IsCorrect = false }] },
            new StudentFacingAcademicScope { OwnerType = StudentFacingScopeOwnerType.Exam, OwnerId = second.Id, ScopeLevel = AcademicScopeLevel.PlatformWide });
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();

        var scope = new AcademicScopeService(db);
        var handler = new GetMistakesQueryHandler(db, scope, new AccessCheckService(db, scope), new ContentArchiveAccessService(db));
        var all = (await handler.Handle(new(student.Id, Take: 1), default)).Data!;
        Assert.True(all.HasMore);
        Assert.Equal(3, all.Terms.Count);
        Assert.Equal(2, all.Terms.Count(t => t.TermTitle == "Term"));
        var first = (await handler.Handle(new(student.Id, Take: 1, TermId: term.Id), default)).Data!;
        Assert.True(first.HasMore);
        Assert.Equal(2, first.TotalExamMistakes);
        var last = (await handler.Handle(new(student.Id, Skip: 1, Take: 1, TermId: term.Id), default)).Data!;
        Assert.False(last.HasMore);
        var exams = new[] { Assert.Single(first.ExamMistakes), Assert.Single(last.ExamMistakes) };
        Assert.Contains(exams, e => e.ExamId == exam.Id && e.LessonId == lesson.Id);
        Assert.Contains(exams, e => e.ExamId == second.Id);
        Assert.Empty(last.HomeworkMistakes);
        Assert.Equal(1, first.TotalHomeworkMistakes);
        Assert.Equal(lesson.Id, Assert.Single(first.HomeworkMistakes).LessonId);
        Assert.Equal(lesson.Id, Assert.Single(first.HomeworkWeaknesses).LessonId);
        var other = all.Terms.Single(t => t.PackageName == "Physics");
        foreach (var id in new[] { nextTerm.Id, other.TermId })
        {
            var empty = (await handler.Handle(new(student.Id, TeacherId: teacher, TermId: id), default)).Data!;
            Assert.Empty(empty.ExamMistakes);
            Assert.Empty(empty.HomeworkMistakes);
            Assert.Empty(empty.HomeworkWeaknesses);
        }
    }

    [Fact]
    public async Task Practice_GradesOriginalHomeworkMistakesWithinTheSelectedTerm_WithoutChangingOfficialResults()
    {
        await using var connection = new SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        await using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseSqlite(connection).Options);
        await db.Database.EnsureCreatedAsync();
        var student = await TestAppDbContextFactory.SeedUserAsync(db, "Student", "practice-student");
        db.StudentProfiles.Add(new StudentProfile
        {
            User = student, EducationStage = EducationStage.Secondary, GradeLevel = GradeLevel.FirstSecondary
        });
        var history = await SeedTeacherAsync(db, student, "History");
        var physics = await SeedTeacherAsync(db, student, "Physics");
        foreach (var submission in await db.HomeworkSubmissions.Include(s => s.Homework).ThenInclude(h => h.Questions).ToListAsync())
        {
            var question = submission.Homework.Questions.Single();
            question.QuestionType = NaderGorge.Domain.Entities.Homework.QuestionType.MCQ;
            question.PossibleAnswers = ["A", "B"];
            question.CorrectAnswerKey = "B";
            var find = new HomeworkQuestion
            {
                Homework = submission.Homework, BodyText = "Spot it", BaseText = "one two three",
                MistakeStartIndex = 4, MistakeEndIndex = 7, PointsActive = 1,
                QuestionType = NaderGorge.Domain.Entities.Homework.QuestionType.FindTheMistake
            };
            db.Add(find);
            db.AddRange(new HomeworkAnswer { Submission = submission, Question = question, ScoreReceived = 0 },
                new HomeworkAnswer { Submission = submission, Question = find, ScoreReceived = 0 });
            submission.DefinitionSnapshotJson = AssessmentDefinitionSnapshot.FromHomework(submission.Homework).ToJson();
            question.CorrectAnswerKey = "A";
        }
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();
        var term = await db.Terms.Where(t => t.Package.TeacherId == history).Select(t => t.Id).SingleAsync();
        var scope = new AcademicScopeService(db);
        var handler = new MistakePracticeQueryHandler(db, scope, new AccessCheckService(db, scope), new ContentArchiveAccessService(db));
        var start = new MistakePracticeQuery(student.Id, null, term, new());
        var questions = (await handler.Handle(start, default)).Data!.Questions;
        Assert.Equal(2, questions.Count);
        Assert.All(questions, q => Assert.Equal("History homework", q.Source));
        Assert.Empty((await handler.Handle(start with { TeacherId = physics }, default)).Data!.Questions);
        var answers = questions.ToDictionary(q => q.Id, q => (string?)(q.BaseText == null ? "A" : "two"));
        var submit = start with { Practice = new(Answers: answers) };
        var result = (await handler.Handle(submit, default)).Data!;
        Assert.Equal(1, result.Score);
        Assert.Equal("B", result.Questions.Single(q => q.IsCorrect == false).CorrectAnswer);
        Assert.False((await handler.Handle(submit with { UserId = Guid.NewGuid() }, default)).Success);
        Assert.Equal(2, await db.StudentExamAttempts.CountAsync());
        Assert.All(await db.HomeworkSubmissions.ToListAsync(), s => Assert.Equal(2, s.OverallScore));
    }

    [Fact]
    public async Task Balance_HidesMoneyReservedForAnotherTeacher_ButKeepsGeneralSupport()
    {
        await using var db = TestAppDbContextFactory.Create();
        var student = await TestAppDbContextFactory.SeedUserAsync(db, "Student", "scope-balance");
        var nader = new TeacherProfile { User = await TestAppDbContextFactory.SeedUserAsync(db, "Nader", "scope-balance-nader") };
        var other = new TeacherProfile { User = await TestAppDbContextFactory.SeedUserAsync(db, "Other", "scope-balance-other") };
        db.AddRange(nader, other,
            new PromotionalBalanceAllocation { StudentId = student.Id, Teacher = nader, OriginalAmount = 100, AvailableAmount = 100 },
            new PromotionalBalanceAllocation { StudentId = student.Id, Teacher = other, OriginalAmount = 40, AvailableAmount = 40 },
            new PromotionalBalanceAllocation { StudentId = student.Id, OriginalAmount = 5, AvailableAmount = 5 });
        await db.SaveChangesAsync();

        var balance = new GetStudentBalanceQueryHandler(db);
        var bootstrap = new GetShellBootstrapQueryHandler(db);
        Assert.Equal(145, (await balance.Handle(new(student.Id), default)).Data!.PromotionalBalance);
        Assert.Equal(145, (await bootstrap.Handle(new(student.Id), default)).Data!.PromotionalBalance);

        var own = (await balance.Handle(new(student.Id, nader.Id), default)).Data!;
        Assert.Equal(105, own.PromotionalBalance);
        Assert.DoesNotContain(own.PromotionalAllocations!, allocation => allocation.TeacherId == other.Id);
        Assert.Equal(105, (await bootstrap.Handle(new(student.Id, nader.Id), default)).Data!.PromotionalBalance);
    }

    [Fact]
    public async Task NotificationsBalanceHistoryAndLinks_StayWithTheRequestedTeacher()
    {
        await using var connection = new SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        await using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseSqlite(connection).Options);
        await db.Database.EnsureCreatedAsync();
        var student = await TestAppDbContextFactory.SeedUserAsync(db, "Student", "scope-links");
        var nader = await SeedTeacherAsync(db, student, "History");
        await SeedTeacherAsync(db, student, "Physics");
        var packages = await db.Packages.ToDictionaryAsync(package => package.Name, package => package.Id);
        var lessons = await db.Lessons.ToDictionaryAsync(lesson => lesson.Title, lesson => lesson.Id);
        var exams = await db.Exams.ToDictionaryAsync(exam => exam.Title, exam => exam.Id);
        var homework = await db.Homeworks.ToDictionaryAsync(item => item.Title, item => item.Id);

        void Notify(string title, string? url = null, Guid? lesson = null) => db.NotificationEvents.Add(new()
        {
            UserId = student.Id, Title = title, Body = title, ActionUrl = url, AcademicScopeOwnerId = lesson,
            AcademicScopeOwnerType = lesson is null ? null : StudentFacingScopeOwnerType.Lesson
        });
        Notify("Account");
        Notify("Own exam", $"/student/exams/{exams["History exam"]}?attemptId={Guid.NewGuid()}");
        Notify("Other exam", $"/student/exams/{exams["Physics exam"]}");
        Notify("Own lesson", lesson: lessons["History lesson"]);
        Notify("Other lesson", lesson: lessons["Physics lesson"]);

        BalanceTransaction Move(decimal amount, string type, string text, Guid? target = null) => new()
        {
            Amount = amount, BalanceAfter = 100, TransactionType = type, Description = text, ReferenceId = target
        };
        db.StudentBalances.Add(new StudentBalance
        {
            UserId = student.Id, CurrentBalance = 100, Transactions =
            [
                Move(300, "RechargeCredit", "Recharge", Guid.NewGuid()),
                Move(-50, "ContentPurchase", "Bought History", packages["History"]),
                Move(-60, "ContentPurchase", "Bought Physics", packages["Physics"]),
                Move(60, "Refund", "Refunded Physics", packages["Physics"])
            ]
        });
        foreach (var name in new[] { "History", "Physics" })
            db.AccessCodes.Add(new AccessCode
            {
                CodeHash = name, IsConsumed = true, ConsumedByUserId = student.Id, ConsumedAt = DateTime.UtcNow,
                CodeGroup = new CodeGroup { Name = $"{name} codes", CodeType = CodeType.Package, PackageId = packages[name], CreatedByUserId = student.Id }
            });
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();

        var notifications = new GetStudentNotificationsQueryHandler(db);
        var bootstrap = new GetShellBootstrapQueryHandler(db);
        Assert.Equal(5, (await notifications.Handle(new(student.Id), default)).Data!.Count);
        Assert.Equal(5, (await bootstrap.Handle(new(student.Id), default)).Data!.UnreadNotificationsCount);
        Assert.Equal(["Account", "Own exam", "Own lesson"],
            (await notifications.Handle(new(student.Id, nader), default)).Data!.Select(item => item.Title).Order());
        Assert.Equal(3, (await bootstrap.Handle(new(student.Id, nader), default)).Data!.UnreadNotificationsCount);

        var balance = new GetStudentBalanceQueryHandler(db);
        Assert.Equal(6, (await balance.Handle(new(student.Id), default)).Data!.RecentTransactions.Count);
        var own = (await balance.Handle(new(student.Id, nader), default)).Data!.RecentTransactions;
        Assert.DoesNotContain(own, item => item.Description.Contains("Physics"));
        Assert.Contains(own, item => item.Description == "Bought History");
        Assert.Contains(own, item => item.Description.Contains("History codes"));
        // Money spent elsewhere still explains the balance.
        Assert.Equal([-60m, -50m, 60m, 300m], own.Where(item => item.AffectsBalance).Select(item => item.Amount).Order());

        var owns = new GetTeacherOwnsContentQueryHandler(db);
        foreach (var id in new[] { exams["History exam"], homework["History homework"] })
            Assert.True((await owns.Handle(new(nader, id), default)).Data);
        foreach (var id in new[] { exams["Physics exam"], homework["Physics homework"], Guid.NewGuid() })
            Assert.False((await owns.Handle(new(nader, id), default)).Data);
    }

    private static async Task<Guid> SeedTeacherAsync(AppDbContext db, User student, string name)
    {
        var teacher = new TeacherProfile
        {
            User = await TestAppDbContextFactory.SeedUserAsync(db, name, $"scope-{name}"),
            IsContentVisibleToStudents = true
        };
        var package = new Package
        {
            Name = name, Description = name, Teacher = teacher, IsActive = true, TargetGrade = "FirstSecondary",
            Subject = new Subject { Name = name, NormalizedName = name.ToUpperInvariant() }
        };
        var section = new ContentSection { Title = "Section", Term = new Term { Title = "Term", Package = package } };
        var question = new QuestionBankItem { Text = "Question", CreatedByTeacher = teacher, Subject = package.Subject };
        var exam = new Exam
        {
            Title = $"{name} exam", TotalScore = 10, CreatedByTeacher = teacher, IsActive = true, ShowAnswersToStudents = true
        };
        var examQuestion = new ExamQuestion { Exam = exam, Question = question, Order = 1, Points = 10 };
        exam.ExamQuestions.Add(examQuestion);
        var lesson = new Lesson { Title = $"{name} lesson", ContentSection = section, ExamId = exam.Id };
        var homework = new Homework
        {
            Title = $"{name} homework", LessonId = lesson.Id, TotalScore = 10, PassingScoreThreshold = 5, IsActive = true
        };
        homework.Questions.Add(new HomeworkQuestion { BodyText = "Question", QuestionType = NaderGorge.Domain.Entities.Homework.QuestionType.Essay, PointsActive = 10 });
        var attempt = new StudentExamAttempt { User = student, Exam = exam, Evaluation = "ضعيف",
            StartedAt = DateTime.UtcNow, SubmittedAt = DateTime.UtcNow, DefinitionSnapshotJson = AssessmentDefinitionSnapshot.FromExam(exam).ToJson() };
        attempt.Answers.Add(new StudentAnswer { ExamQuestion = examQuestion, IsCorrect = false });
        db.AddRange(package, section, question, exam, examQuestion, lesson, homework, attempt,
            new HomeworkSubmission
            {
                Student = student, Homework = homework, Status = SubmissionStatus.Graded, OverallScore = 2,
                SubmittedAt = DateTime.UtcNow
            },
            new StudentAccessGrant { User = student, PackageId = package.Id, GrantType = CodeType.Package, IsActive = true, GrantedAt = DateTime.UtcNow },
            new StudentAccessGrant { User = student, LessonId = lesson.Id, GrantType = CodeType.Lesson, IsActive = true, GrantedAt = DateTime.UtcNow },
            new StudentFacingAcademicScope { OwnerType = StudentFacingScopeOwnerType.Package, OwnerId = package.Id, ScopeLevel = AcademicScopeLevel.PlatformWide },
            new StudentFacingAcademicScope { OwnerType = StudentFacingScopeOwnerType.Exam, OwnerId = exam.Id, ScopeLevel = AcademicScopeLevel.PlatformWide });
        await db.SaveChangesAsync();
        return teacher.Id;
    }
}

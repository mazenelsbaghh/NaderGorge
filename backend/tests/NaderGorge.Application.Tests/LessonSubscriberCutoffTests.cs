using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using NaderGorge.Application.Features.Admin.Commands;
using NaderGorge.Application.Features.Content.Queries;
using NaderGorge.Application.Services;
using NaderGorge.Domain.Entities;
using NaderGorge.Domain.Entities.Homework;
using NaderGorge.Domain.Enums;
using NaderGorge.Infrastructure.Data;
using Xunit;

namespace NaderGorge.Application.Tests;

public sealed class LessonSubscriberCutoffTests
{
    // Nader center homework: keep lectures 1/2 for the current cohort, hide them from later subscribers.
    [Theory]
    [InlineData(-1, true)]
    [InlineData(0, true)]
    [InlineData(1, false)]
    public async Task Cohort_cutoff_applies_to_lessons_videos_and_assessments_without_hiding_later_lessons(int ticks, bool eligible)
    {
        await using var fixture = await Fixture.Create(ticks);
        var access = new ContentArchiveAccessService(fixture.Db);
        var userId = fixture.Student.Id;

        Assert.Equal(eligible, await access.CanViewAsync(userId, ContentArchiveTargetType.Lesson, fixture.Restricted.Id));
        Assert.Equal(eligible, await access.CanViewAsync(userId, ContentArchiveTargetType.Video, fixture.Video.Id));
        Assert.Equal(eligible, await access.CanViewAsync(userId, ContentArchiveTargetType.Exam, fixture.Exam.Id));
        Assert.Equal(eligible, await access.CanViewAsync(userId, ContentArchiveTargetType.Homework, fixture.Homework.Id));
        Assert.Equal(eligible, await access.CanViewAsync(userId, ContentArchiveTargetType.Resource, fixture.Resource.Id));
        var lessons = await access.GetViewableLessonIdsAsync(userId, [fixture.Restricted.Id, fixture.Later.Id]);
        Assert.Contains(fixture.Later.Id, lessons);
        Assert.Equal(eligible, lessons.Contains(fixture.Restricted.Id));
        Assert.Equal(eligible, (await access.GetViewableLessonVideoIdsAsync(userId, [fixture.Video.Id])).Contains(fixture.Video.Id));
        Assert.Equal(eligible, (await access.GetViewableAssessmentIdsAsync(userId, ContentArchiveTargetType.Exam, [fixture.Exam.Id])).Contains(fixture.Exam.Id));
        Assert.Equal(eligible, (await access.GetViewableAssessmentIdsAsync(userId, ContentArchiveTargetType.Homework, [fixture.Homework.Id])).Contains(fixture.Homework.Id));
    }

    [Fact]
    public async Task Unconfigured_archive_keeps_existing_active_subscriber_behavior()
    {
        await using var fixture = await Fixture.Create(1);
        fixture.Db.PlatformSettings.Remove(await fixture.Db.PlatformSettings.SingleAsync());
        await fixture.Db.SaveChangesAsync();
        var access = new ContentArchiveAccessService(fixture.Db);

        Assert.True(await access.CanViewAsync(fixture.Student.Id, ContentArchiveTargetType.Lesson, fixture.Restricted.Id));
        Assert.Contains(fixture.Restricted.Id, await access.GetViewableLessonIdsAsync(fixture.Student.Id, [fixture.Restricted.Id]));
    }

    [Fact]
    public async Task Restoring_a_restricted_lesson_clears_its_cutoff_and_allows_later_subscribers()
    {
        await using var fixture = await Fixture.Create(1);
        var role = new Role { Name = "Archive admin", Type = RoleType.Admin };
        var admin = new User { FullName = "Archive admin", PhoneNumber = "01000000003", PasswordHash = "test-only" };
        fixture.Db.Add(new UserRole { User = admin, Role = role });
        await fixture.Db.SaveChangesAsync();
        var command = new SetContentArchiveStateCommandHandler(fixture.Db, new TeacherAuthorizationService(fixture.Db));

        var response = await command.Handle(new(ContentArchiveTargetType.Lesson, fixture.Restricted.Id, ContentArchiveMode.None, admin.Id), default);

        Assert.True(response.Success);
        Assert.Empty(await fixture.Db.PlatformSettings.ToListAsync());
        Assert.True(await new ContentArchiveAccessService(fixture.Db)
            .CanViewAsync(fixture.Student.Id, ContentArchiveTargetType.Lesson, fixture.Restricted.Id));
    }

    [Fact]
    public async Task Freezing_is_persisted_and_retries_do_not_extend_the_cohort()
    {
        await using var fixture = await Fixture.Create(1);
        fixture.Db.PlatformSettings.Remove(await fixture.Db.PlatformSettings.SingleAsync());
        var admin = await AddAdmin(fixture.Db);
        var handler = new SetContentArchiveStateCommandHandler(fixture.Db, new TeacherAuthorizationService(fixture.Db));
        var before = DateTime.UtcNow;
        var command = new SetContentArchiveStateCommand(ContentArchiveTargetType.Lesson, fixture.Restricted.Id,
            ContentArchiveMode.ActiveSubscribersOnly, admin.Id, FreezeExistingSubscribers: true);

        var first = await handler.Handle(command, default);
        var retry = await handler.Handle(command, default);

        Assert.True(first.Success);
        Assert.InRange(first.Data!.SubscriberCutoffUtc!.Value, before, DateTime.UtcNow);
        Assert.Equal(first.Data.SubscriberCutoffUtc, retry.Data!.SubscriberCutoffUtc);
        Assert.Single(await fixture.Db.PlatformSettings.ToListAsync());
        Assert.True(await new ContentArchiveAccessService(fixture.Db)
            .CanViewAsync(fixture.Student.Id, ContentArchiveTargetType.Lesson, fixture.Restricted.Id));
    }

    [Fact]
    public async Task Choosing_any_active_subscriber_removes_the_cohort_restriction()
    {
        await using var fixture = await Fixture.Create(1);
        var admin = await AddAdmin(fixture.Db);
        var handler = new SetContentArchiveStateCommandHandler(fixture.Db, new TeacherAuthorizationService(fixture.Db));

        var response = await handler.Handle(new(ContentArchiveTargetType.Lesson, fixture.Restricted.Id,
            ContentArchiveMode.ActiveSubscribersOnly, admin.Id), default);

        Assert.True(response.Success);
        Assert.Null(response.Data!.SubscriberCutoffUtc);
        Assert.Empty(await fixture.Db.PlatformSettings.ToListAsync());
        Assert.True(await new ContentArchiveAccessService(fixture.Db)
            .CanViewAsync(fixture.Student.Id, ContentArchiveTargetType.Lesson, fixture.Restricted.Id));
    }

    [Theory]
    [InlineData(ContentArchiveTargetType.Package, ContentArchiveMode.ActiveSubscribersOnly)]
    [InlineData(ContentArchiveTargetType.Lesson, ContentArchiveMode.None)]
    [InlineData(ContentArchiveTargetType.Lesson, ContentArchiveMode.HiddenFromEveryone)]
    public async Task Freezing_is_rejected_for_incompatible_targets_or_modes(ContentArchiveTargetType target, ContentArchiveMode mode)
    {
        await using var fixture = await Fixture.Create(1);
        var admin = await AddAdmin(fixture.Db);
        var original = await fixture.Db.PlatformSettings.Select(setting => setting.Value).SingleAsync();
        var outboxIds = await fixture.Db.OutboxEvents.Select(e => e.Id).OrderBy(id => id).ToListAsync();
        var handler = new SetContentArchiveStateCommandHandler(fixture.Db, new TeacherAuthorizationService(fixture.Db));

        var response = await handler.Handle(new(target, fixture.Restricted.Id, mode, admin.Id, true), default);

        Assert.False(response.Success);
        Assert.Equal(original, await fixture.Db.PlatformSettings.Select(setting => setting.Value).SingleAsync());
        Assert.Empty(await fixture.Db.AuditLogs.ToListAsync());
        Assert.Equal(outboxIds, await fixture.Db.OutboxEvents.Select(e => e.Id).OrderBy(id => id).ToListAsync());
    }

    [Theory]
    [InlineData(-1, true)]
    [InlineData(1, false)]
    public async Task Direct_course_catalog_hides_restricted_lessons_from_future_subscribers(int ticks, bool visible)
    {
        await using var fixture = await Fixture.Create(ticks);
        var section = await fixture.Db.ContentSections.Include(s => s.Term).ThenInclude(t => t.Package).SingleAsync();
        section.IsSystemContainer = true;
        section.Term.IsSystemContainer = true;
        section.Term.Package.ContentMode = PackageContentMode.LessonsOnly;
        fixture.Db.StudentProfiles.Add(new StudentProfile { User = fixture.Student, EducationStage = EducationStage.Secondary, GradeLevel = GradeLevel.FirstSecondary });
        fixture.Db.StudentFacingAcademicScopes.Add(new StudentFacingAcademicScope
        {
            OwnerType = StudentFacingScopeOwnerType.Package, OwnerId = section.Term.PackageId,
            ScopeLevel = AcademicScopeLevel.PlatformWide
        });
        await fixture.Db.SaveChangesAsync();
        var scope = new AcademicScopeService(fixture.Db);
        var handler = new GetPackagesQueryHandler(fixture.Db, new AccessCheckService(fixture.Db), scope);

        var response = await handler.Handle(new(fixture.Student.Id), default);

        Assert.True(response.Success);
        var course = Assert.Single(response.Data!);
        Assert.Contains(course.DirectLessons, lesson => lesson.Id == fixture.Later.Id);
        Assert.Equal(visible, course.DirectLessons.Any(lesson => lesson.Id == fixture.Restricted.Id));
    }

    private static async Task<User> AddAdmin(AppDbContext db)
    {
        var admin = new User { FullName = "Archive admin", PhoneNumber = "01000000003", PasswordHash = "test-only" };
        db.Add(new UserRole { User = admin, Role = new Role { Name = "Archive admin", Type = RoleType.Admin } });
        await db.SaveChangesAsync();
        return admin;
    }

    private sealed class Fixture(SqliteConnection connection, AppDbContext db, User student, Lesson restricted, Lesson later,
        LessonVideo video, Exam exam, Homework homework, LessonResource resource) : IAsyncDisposable
    {
        public AppDbContext Db { get; } = db;
        public User Student { get; } = student;
        public Lesson Restricted { get; } = restricted;
        public Lesson Later { get; } = later;
        public LessonVideo Video { get; } = video;
        public Exam Exam { get; } = exam;
        public Homework Homework { get; } = homework;
        public LessonResource Resource { get; } = resource;

        public static async Task<Fixture> Create(int ticks)
        {
            var connection = new SqliteConnection("Data Source=:memory:");
            await connection.OpenAsync();
            var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseSqlite(connection).Options);
            await db.Database.EnsureCreatedAsync();
            var student = new User { FullName = "Cohort student", PhoneNumber = "01000000001", PasswordHash = "test-only" };
            student.UserRoles.Add(new UserRole { User = student, Role = new Role { Name = "Cohort student", Type = RoleType.Student } });
            var teacher = new TeacherProfile { User = new User { FullName = "Cohort teacher", PhoneNumber = "01000000002", PasswordHash = "test-only" } };
            var package = new Package { Name = "Homework course", Teacher = teacher, Subject = new Subject { Name = "History", NormalizedName = "HISTORY" } };
            var section = new ContentSection { Title = "Homework lessons", Term = new Term { Title = "Term", Package = package } };
            var cutoff = DateTime.UtcNow.AddDays(-1);
            var restricted = new Lesson { Title = "First homework", ContentSection = section, ArchiveMode = ContentArchiveMode.ActiveSubscribersOnly, ArchivedAt = cutoff };
            var later = new Lesson { Title = "Later homework", ContentSection = section, Order = 3 };
            var video = new LessonVideo { Lesson = restricted, Title = "Homework solution", Provider = "youtube", ProviderVideoId = "test-video", VideoType = new VideoType { Name = "Solution", NormalizedName = "SOLUTION" } };
            var exam = new Exam { Title = "Homework exam", CreatedByTeacher = teacher, TotalScore = 1 };
            restricted.ExamId = exam.Id;
            var homework = new Homework { LessonId = restricted.Id, Title = "Homework", TotalScore = 1 };
            var resource = new LessonResource { Lesson = restricted, Title = "Notes", ResourceType = "pdf", FileUrl = "/notes.pdf" };
            db.AddRange(student, later, video, exam, homework, resource,
                new StudentAccessGrant { User = student, PackageId = package.Id, GrantedAt = cutoff.AddTicks(ticks) },
                new PlatformSetting { Key = $"LessonSubscriberCutoff:{restricted.Id:D}", Value = cutoff.ToString("O") });
            await db.SaveChangesAsync();
            return new(connection, db, student, restricted, later, video, exam, homework, resource);
        }

        public async ValueTask DisposeAsync() { await Db.DisposeAsync(); await connection.DisposeAsync(); }
    }
}

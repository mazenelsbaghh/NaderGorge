using System.Security.Claims;
using MediatR;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using NaderGorge.API.Controllers;
using NaderGorge.Application.Common;
using NaderGorge.Application.Features.Admin.Commands;
using NaderGorge.Application.Services;
using NaderGorge.Domain.Entities;
using NaderGorge.Domain.Enums;
using NaderGorge.Domain.Interfaces;
using NaderGorge.Infrastructure.Data;
using NaderGorge.Integration.Tests.AdminAI;

namespace NaderGorge.Integration.Tests.Teacher;

public sealed class TeacherLessonArchivePostgresTests
{
    [Theory]
    [InlineData("owner", ContentArchiveMode.ActiveSubscribersOnly, false)]
    [InlineData("owner", ContentArchiveMode.ActiveSubscribersOnly, true)]
    [InlineData("owner", ContentArchiveMode.HiddenFromEveryone, false)]
    [InlineData("content-staff", ContentArchiveMode.ActiveSubscribersOnly, false)]
    [InlineData("content-staff", ContentArchiveMode.ActiveSubscribersOnly, true)]
    [InlineData("content-staff", ContentArchiveMode.HiddenFromEveryone, false)]
    public async Task Owner_and_permitted_staff_can_archive_and_restore_their_lesson_without_losing_watch_history(
        string actor, ContentArchiveMode mode, bool freeze)
    {
        await using var fixture = await PostgresAdminAIFixture.CreateAsync();
        await using var db = fixture.CreateDbContext();
        await db.Database.MigrateAsync();
        var seeded = await SeedAsync(db);
        await using var services = Services(db);
        var actorId = seeded.Actors[actor];
        var controller = Controller(db, services, actorId);

        var response = Assert.IsType<OkObjectResult>(await controller.SetLessonArchiveState(seeded.LessonId, new(mode, freeze), default));
        var archived = Assert.IsType<ApiResponse<ContentArchiveStateDto>>(response.Value).Data!;
        db.ChangeTracker.Clear();
        var lesson = await db.Lessons.SingleAsync();
        Assert.Equal(mode, lesson.ArchiveMode);
        Assert.Equal(actorId, lesson.ArchivedByUserId);
        Assert.NotNull(lesson.ArchivedAt);
        var audit = await db.AuditLogs.SingleAsync(entry => entry.Action == "ContentArchived");
        Assert.Equal(actorId, audit.PerformedByUserId);
        Assert.Equal(seeded.LessonId, audit.EntityId);

        db.StudentAccessGrants.Add(new StudentAccessGrant { UserId = seeded.LaterStudentId, GrantType = CodeType.Lesson,
            LessonId = seeded.LessonId, GrantedAt = (archived.SubscriberCutoffUtc ?? DateTime.UtcNow).AddMilliseconds(1) });
        await db.SaveChangesAsync();
        var access = new ContentArchiveAccessService(db);
        Assert.Equal(mode != ContentArchiveMode.HiddenFromEveryone,
            (await access.GetViewableLessonIdsAsync(seeded.StudentId, [seeded.LessonId])).Contains(seeded.LessonId));
        Assert.Equal(mode != ContentArchiveMode.HiddenFromEveryone && !freeze,
            (await access.GetViewableLessonIdsAsync(seeded.LaterStudentId, [seeded.LessonId])).Contains(seeded.LessonId));
        if (freeze)
        {
            var repeated = Assert.IsType<OkObjectResult>(await controller.SetLessonArchiveState(seeded.LessonId, new(mode, true), default));
            Assert.Equal(archived.SubscriberCutoffUtc, Assert.IsType<ApiResponse<ContentArchiveStateDto>>(repeated.Value).Data!.SubscriberCutoffUtc);
        }

        Assert.IsType<OkObjectResult>(await controller.SetLessonArchiveState(seeded.LessonId, new(ContentArchiveMode.None), default));
        db.ChangeTracker.Clear();
        lesson = await db.Lessons.SingleAsync();
        Assert.Equal(ContentArchiveMode.None, lesson.ArchiveMode);
        Assert.Null(lesson.ArchivedAt);
        Assert.Null(lesson.ArchivedByUserId);
        Assert.Equal("حصة الاختبار", lesson.Title);
        Assert.Equal(150, lesson.Price);
        Assert.Single(await db.LessonVideos.ToListAsync());
        Assert.Equal(15, (await db.VideoWatchEvents.SingleAsync()).LearningWatchedSeconds);
        Assert.Equal(2, await db.StudentAccessGrants.CountAsync());
        Assert.False(await db.PlatformSettings.AnyAsync(setting => setting.Key == LessonSubscriberCutoffPolicy.SettingKey(seeded.LessonId)));
        Assert.Contains(seeded.LessonId, await access.GetViewableLessonIdsAsync(seeded.LaterStudentId, [seeded.LessonId]));
        Assert.Contains(await db.AuditLogs.ToListAsync(), entry => entry.Action == "ContentRestored" && entry.PerformedByUserId == actorId);
    }

    [Theory]
    [InlineData("foreign", 404)]
    [InlineData("no-content", 403)]
    [InlineData("inactive", 403)]
    public async Task Foreign_or_unpermitted_accounts_cannot_change_a_lesson_archive(string actor, int expectedStatus)
    {
        await using var fixture = await PostgresAdminAIFixture.CreateAsync();
        await using var db = fixture.CreateDbContext();
        await db.Database.MigrateAsync();
        var seeded = await SeedAsync(db);
        await using var services = Services(db);
        var pendingBefore = await db.OutboxEvents.OrderBy(entry => entry.Id).Select(entry => entry.Id).ToArrayAsync();

        var response = await Controller(db, services, seeded.Actors[actor]).SetLessonArchiveState(
            seeded.LessonId, new(ContentArchiveMode.HiddenFromEveryone), default);

        if (expectedStatus == 404) Assert.IsType<NotFoundResult>(response);
        else Assert.IsType<ForbidResult>(response);
        db.ChangeTracker.Clear();
        Assert.Equal(ContentArchiveMode.None, (await db.Lessons.SingleAsync()).ArchiveMode);
        Assert.Empty(await db.AuditLogs.ToListAsync());
        Assert.Equal(pendingBefore, await db.OutboxEvents.OrderBy(entry => entry.Id).Select(entry => entry.Id).ToArrayAsync());
    }

    private static ServiceProvider Services(AppDbContext db) => new ServiceCollection()
        .AddSingleton<IAppDbContext>(db).AddTransient<TeacherAuthorizationService>()
        .AddMediatR(configuration => configuration.RegisterServicesFromAssemblyContaining<SetContentArchiveStateCommand>())
        .BuildServiceProvider();

    private static TeacherController Controller(AppDbContext db, ServiceProvider services, Guid actorId) =>
        new(services.GetRequiredService<IMediator>(), db)
        {
            ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext
            {
                User = new ClaimsPrincipal(new ClaimsIdentity([
                    new Claim(ClaimTypes.NameIdentifier, actorId.ToString()), new Claim(ClaimTypes.Role, "Teacher")], "test"))
            } }
        };

    private static async Task<SeededLesson> SeedAsync(AppDbContext db)
    {
        var teacherRole = await db.Roles.SingleAsync(role => role.Type == RoleType.Teacher);
        var studentRole = await db.Roles.SingleAsync(role => role.Type == RoleType.Student);
        User UserWithRole(string name, string phone, Role role)
        {
            var user = new User { FullName = name, PhoneNumber = phone, PasswordHash = "test-only" };
            user.UserRoles.Add(new UserRole { User = user, Role = role });
            return user;
        }
        var owner = UserWithRole("المدرس", "01085000001", teacherRole);
        var teacher = new TeacherProfile { User = owner };
        var actors = new Dictionary<string, Guid> { ["owner"] = owner.Id };
        var foreign = UserWithRole("مدرس آخر", "01085000002", teacherRole);
        db.TeacherProfiles.Add(new TeacherProfile { User = foreign }); actors["foreign"] = foreign.Id;
        foreach (var actor in new[] { "content-staff", "no-content", "inactive" })
        {
            var user = UserWithRole(actor, "0108500000" + (actors.Count + 1), teacherRole); actors[actor] = user.Id;
            db.TeacherStaffMembers.Add(new TeacherStaffMember { User = user, Teacher = teacher, CreatedByTeacherUser = owner,
                IsActive = actor != "inactive", PermissionKeys = actor == "no-content" ? "students" : "content" });
        }
        var student = UserWithRole("طالب سابق", "01085000008", studentRole);
        var later = UserWithRole("طالب جديد", "01085000009", studentRole); db.Users.Add(later);
        var lesson = new Lesson { Title = "حصة الاختبار", Price = 150, ContentSection = new ContentSection { Title = "الشهر", Term = new Term
        {
            Title = "الترم", Package = new Package { Name = "الكورس", Teacher = teacher,
                Subject = new Subject { Name = "التاريخ", NormalizedName = "ARCHIVE_HISTORY" } }
        } } };
        var video = new LessonVideo { Lesson = lesson, Title = "الشرح", Provider = "youtube", ProviderVideoId = "test-video",
            VideoType = new VideoType { Name = "شرح", NormalizedName = "ARCHIVE_EXPLANATION" } };
        db.AddRange(video, new StudentAccessGrant { User = student, GrantType = CodeType.Lesson, LessonId = lesson.Id, GrantedAt = DateTime.UtcNow.AddDays(-1) },
            new VideoWatchEvent { User = student, LessonVideo = video, LearningWatchedSeconds = 15 });
        await db.SaveChangesAsync();
        return new(lesson.Id, actors, student.Id, later.Id);
    }

    private sealed record SeededLesson(Guid LessonId, Dictionary<string, Guid> Actors, Guid StudentId, Guid LaterStudentId);
}

using System.Text.Json;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.AspNetCore.Authorization;
using NaderGorge.API.Controllers;
using NaderGorge.API.Extensions;
using NaderGorge.Application.Features.Content.Queries;
using NaderGorge.Domain.Entities;
using NaderGorge.Domain.Enums;
using NaderGorge.Infrastructure.Data;

namespace NaderGorge.Application.Tests;

public sealed class OrganizationalCoursesTests
{
    [Fact]
    public void Internal_course_endpoint_requires_authenticated_content_management_access()
    {
        var controller = typeof(OrganizationalCoursesController);
        Assert.Single(controller.GetCustomAttributes(typeof(AuthorizeAttribute), inherit: true));
        var permission = Assert.IsType<HasPermissionAttribute>(Assert.Single(
            controller.GetCustomAttributes(typeof(HasPermissionAttribute), inherit: true)));
        Assert.Equal("content.manage", Assert.Single(permission.Arguments!));
    }

    [Theory]
    [InlineData(RoleType.Admin, true, false, true)]
    [InlineData(RoleType.Supervisor, true, false, true)]
    [InlineData(RoleType.Assistant, true, false, true)]
    [InlineData(RoleType.AssistantReviewer, true, false, true)]
    [InlineData(RoleType.AssistantAcademic, true, false, true)]
    [InlineData(RoleType.Staff, true, false, true)]
    [InlineData(RoleType.Teacher, true, false, false)]
    [InlineData(RoleType.Student, true, false, false)]
    [InlineData(RoleType.Admin, false, false, false)]
    [InlineData(RoleType.Assistant, true, true, false)]
    public async Task Internal_courses_are_only_returned_to_active_support_and_admin_accounts(
        RoleType role, bool active, bool deleted, bool allowed)
    {
        await using var fixture = await Fixture.Create(role);
        fixture.Actor.IsActive = active;
        fixture.Actor.IsDeleted = deleted;
        await fixture.Db.SaveChangesAsync();

        var response = await fixture.Read();

        Assert.Equal(allowed, response.Success);
        if (allowed) Assert.Single(response.Data!);
        else
        {
            Assert.Null(response.Data);
            Assert.Contains("FORBIDDEN", response.Errors!);
        }
    }

    [Fact]
    public async Task Grade_groups_preserve_original_packages_and_pick_up_future_months_without_changing_access()
    {
        await using var fixture = await Fixture.Create(RoleType.Assistant);
        var first = fixture.AddPackage("الهايبرد الشهر الأول", "FirstBaccalaureate");
        var scoped = fixture.AddPackage("الهايبرد الشهر الثاني", "FirstBaccalaureate");
        fixture.Db.StudentFacingAcademicScopes.Add(new StudentFacingAcademicScope
        {
            OwnerType = StudentFacingScopeOwnerType.Package, OwnerId = scoped.Id,
            ScopeLevel = AcademicScopeLevel.GradeAllSubjects, GradeLevel = GradeLevel.SecondaryGrade3,
            EducationStage = EducationStage.Secondary
        });
        var otherTeacher = fixture.AddPackage("الهايبرد مدرس آخر", "FirstBaccalaureate");
        otherTeacher.Teacher = fixture.OtherTeacher;
        otherTeacher.TeacherId = fixture.OtherTeacher.Id;
        fixture.AddPackage("باقة السنة", "FirstBaccalaureate");
        var grant = new StudentAccessGrant { User = fixture.Actor, PackageId = first.Id };
        fixture.Db.StudentAccessGrants.Add(grant);
        await fixture.Db.SaveChangesAsync();

        var initial = Assert.Single((await fixture.Read()).Data!);
        Assert.Equal([first.Id], initial.Groups[0].PackageIds);
        Assert.Equal([scoped.Id], initial.Groups[1].PackageIds);
        var future = fixture.AddPackage("الهايبرد الشهر الرابع", "FirstBaccalaureate");
        await fixture.Db.SaveChangesAsync();
        var updated = Assert.Single((await fixture.Read()).Data!);

        Assert.Equal([first.Id, future.Id], updated.Groups[0].PackageIds);
        Assert.Equal(first.Id, (await fixture.Db.StudentAccessGrants.SingleAsync()).PackageId);
        Assert.True((await fixture.Db.StudentAccessGrants.SingleAsync()).IsActive);
        Assert.Equal(5, await fixture.Db.Packages.CountAsync());
    }

    [Fact]
    public async Task Missing_configuration_returns_no_internal_course_and_invalid_configuration_reports_an_error()
    {
        await using var fixture = await Fixture.Create(RoleType.Admin);
        var setting = await fixture.Db.PlatformSettings.SingleAsync();
        fixture.Db.PlatformSettings.Remove(setting);
        await fixture.Db.SaveChangesAsync();
        Assert.Empty((await fixture.Read()).Data!);
        fixture.Db.PlatformSettings.Add(new PlatformSetting
            { Key = GetOrganizationalCoursesQueryHandler.SettingKey, Value = "broken-json" });
        await fixture.Db.SaveChangesAsync();
        await Assert.ThrowsAsync<JsonException>(() => fixture.Read());
    }

    private sealed class Fixture(SqliteConnection connection, AppDbContext db, User actor,
        TeacherProfile teacher, TeacherProfile otherTeacher, Subject subject) : IAsyncDisposable
    {
        public AppDbContext Db { get; } = db;
        public User Actor { get; } = actor;
        public TeacherProfile OtherTeacher { get; } = otherTeacher;
        public Task<NaderGorge.Application.Common.ApiResponse<IReadOnlyList<OrganizationalCourseDto>>> Read()
            => new GetOrganizationalCoursesQueryHandler(Db).Handle(new(Actor.Id), default);

        public Package AddPackage(string name, string grade)
        {
            var package = new Package { Name = name, TargetGrade = grade, Teacher = teacher,
                TeacherId = teacher.Id, Subject = subject, IsActive = false };
            Db.Packages.Add(package);
            return package;
        }

        public static async Task<Fixture> Create(RoleType roleType)
        {
            var connection = new SqliteConnection("Data Source=:memory:");
            await connection.OpenAsync();
            var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseSqlite(connection).Options);
            await db.Database.EnsureCreatedAsync();
            var actor = new User { FullName = "Workspace user", PhoneNumber = "01000000001", PasswordHash = "test-only" };
            actor.UserRoles.Add(new UserRole { User = actor, Role = new Role { Name = $"Custom-{roleType}", Type = roleType } });
            var teacher = new TeacherProfile { User = new User { FullName = "Teacher", PhoneNumber = "01000000002", PasswordHash = "test-only" } };
            var otherTeacher = new TeacherProfile { User = new User { FullName = "Other teacher", PhoneNumber = "01000000003", PasswordHash = "test-only" } };
            var subject = new Subject { Name = "Physics", NormalizedName = "PHYSICS" };
            var definition = new OrganizationalCourseDefinition(Guid.NewGuid(), teacher.Id, "Internal hybrid course", "الهايبرد",
                [new("أولى بكالوريا", GradeLevel.FirstBaccalaureate), new("تالتة ثانوي", GradeLevel.SecondaryGrade3)]);
            db.AddRange(actor, teacher, otherTeacher, subject, new PlatformSetting
            { Key = GetOrganizationalCoursesQueryHandler.SettingKey, Value = JsonSerializer.Serialize(new[] { definition }) });
            await db.SaveChangesAsync();
            return new(connection, db, actor, teacher, otherTeacher, subject);
        }

        public async ValueTask DisposeAsync() { await Db.DisposeAsync(); await connection.DisposeAsync(); }
    }
}

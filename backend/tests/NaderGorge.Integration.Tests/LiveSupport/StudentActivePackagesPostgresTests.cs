using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using NaderGorge.Application.Common;
using NaderGorge.Application.Features.LiveSupport.Interfaces;
using NaderGorge.Domain.Entities;
using NaderGorge.Domain.Entities.LiveSupport;
using NaderGorge.Domain.Enums;
using NaderGorge.Infrastructure.Data;
using NaderGorge.Infrastructure.Services;
using NaderGorge.Integration.Tests.AdminAI;

namespace NaderGorge.Integration.Tests.LiveSupport;

public sealed class StudentActivePackagesPostgresTests
{
    [Fact]
    public async Task Active_subscriptions_resolve_the_actual_target_and_exclude_expired_cancelled_exhausted_and_other_students()
    {
        await using var fixture = await PostgresAdminAIFixture.CreateAsync();
        await using var db = fixture.CreateDbContext();
        var scenario = await SeedAsync(db);
        var now = DateTime.UtcNow;
        var grants = new[] {CodeType.Package,CodeType.Term,CodeType.Month,CodeType.Lesson,CodeType.Video}
            .Select((type,index) => new StudentAccessGrant
            {
                UserId = scenario.Student.Id, GrantType = type, PackageId = scenario.Package.Id,
                TermId = type == CodeType.Term ? scenario.Term.Id : null,
                ContentSectionId = type == CodeType.Month ? scenario.Section.Id : null,
                LessonId = type == CodeType.Lesson ? scenario.Lesson.Id : null,
                LessonVideoId = type == CodeType.Video ? scenario.Video.Id : null,
                GrantedAt = now.AddHours(-2).AddMinutes(index),
                ExpiresAt = type == CodeType.Package ? null : now.AddDays(10),
                MaxUses = type == CodeType.Lesson ? 2 : null, UsesConsumed = 1
            }).ToArray();
        db.AddRange(grants);
        var expiredPackage = new Package { Name = "باقة منتهية",TeacherId = scenario.Package.TeacherId,SubjectId = scenario.Package.SubjectId };
        var exhaustedPackage = new Package { Name = "باقة مستنفدة",TeacherId = scenario.Package.TeacherId,SubjectId = scenario.Package.SubjectId };
        db.AddRange(expiredPackage,exhaustedPackage);
        db.AddRange(
            new StudentAccessGrant { UserId = scenario.Student.Id, PackageId = scenario.Package.Id, IsActive = false },
            new StudentAccessGrant { UserId = scenario.Student.Id, PackageId = expiredPackage.Id, ExpiresAt = now.AddSeconds(-1) },
            new StudentAccessGrant { UserId = scenario.Student.Id, PackageId = exhaustedPackage.Id, MaxUses = 1, UsesConsumed = 1 },
            new StudentAccessGrant { UserId = scenario.OtherStudent.Id, PackageId = scenario.Package.Id });
        await db.SaveChangesAsync();
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var service = new LiveSupportService(db,new CachedPlatformSettingsReader(cache,db));

        var section = await service.GetStudentContextSectionAsync(scenario.Staff.Id,false,scenario.Conversation.Id,"packages",default);

        var subscriptions = section.Data.GetProperty("packages").EnumerateArray().ToArray();
        Assert.Equal(5,subscriptions.Length);
        Assert.Equal(grants.Reverse().Select(g=>g.Id),subscriptions.Select(p=>p.GetProperty("id").GetGuid()));
        var names = new[] { scenario.Video.Title,scenario.Lesson.Title,scenario.Section.Title,scenario.Term.Title,scenario.Package.Name };
        Assert.Equal(names,subscriptions.Select(p=>p.GetProperty("targetName").GetString()));
        Assert.Equal(new[] {"Video","Lesson","Month","Term","Package"},subscriptions.Select(p=>p.GetProperty("grantType").GetString()));
        Assert.All(subscriptions,p =>
        {
            Assert.Equal(scenario.Package.Id,p.GetProperty("packageId").GetGuid());
            Assert.Equal("باقة السنة",p.GetProperty("packageName").GetString());
            Assert.Equal("مدرس التاريخ",p.GetProperty("teacherName").GetString());
            Assert.Equal("تاريخ",p.GetProperty("subjectName").GetString());
        });
        Assert.Equal(System.Text.Json.JsonValueKind.Null,subscriptions[^1].GetProperty("expiresAt").ValueKind);
        Assert.Equal(grants[^1].ExpiresAt,subscriptions[0].GetProperty("expiresAt").GetDateTime());
    }

    [Fact]
    public async Task Relinked_conversation_reads_only_the_new_student_subscriptions()
    {
        await using var fixture = await PostgresAdminAIFixture.CreateAsync();
        await using var db = fixture.CreateDbContext();
        var scenario = await SeedAsync(db);
        db.Add(new StudentAccessGrant { UserId = scenario.Student.Id, PackageId = scenario.Package.Id });
        await db.SaveChangesAsync();
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var service = new LiveSupportService(db,new CachedPlatformSettingsReader(cache,db));
        var before = await service.GetStudentContextSectionAsync(scenario.Staff.Id,false,scenario.Conversation.Id,"packages",default);
        Assert.Single(before.Data.GetProperty("packages").EnumerateArray());

        scenario.Conversation.LinkedStudentUserId = scenario.OtherStudent.Id;
        await db.SaveChangesAsync();

        var after = await service.GetStudentContextSectionAsync(scenario.Staff.Id,false,scenario.Conversation.Id,"packages",default);
        Assert.Empty(after.Data.GetProperty("packages").EnumerateArray());
    }

    [Theory]
    [InlineData("other-staff","LIVE_SUPPORT_FORBIDDEN")]
    [InlineData("unlinked","STUDENT_NOT_LINKED")]
    public async Task Subscription_read_requires_conversation_ownership_and_a_linked_student(string scenarioName,string expectedCode)
    {
        await using var fixture = await PostgresAdminAIFixture.CreateAsync();
        await using var db = fixture.CreateDbContext();
        var scenario = await SeedAsync(db);
        if (scenarioName == "unlinked") scenario.Conversation.LinkedStudentUserId = null;
        await db.SaveChangesAsync();
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var service = new LiveSupportService(db,new CachedPlatformSettingsReader(cache,db));

        var exception = await Assert.ThrowsAsync<LiveSupportException>(() => service.GetStudentContextSectionAsync(
            scenarioName == "other-staff" ? Guid.NewGuid() : scenario.Staff.Id,false,scenario.Conversation.Id,"packages",default));

        Assert.Equal(expectedCode,exception.Code);
    }

    private static async Task<Scenario> SeedAsync(AppDbContext db)
    {
        await db.Database.MigrateAsync();
        var student = User("طالب","01011111111");
        var other = User("طالب آخر","01022222222");
        var staff = User("الدعم","01033333333");
        var teacher = new TeacherProfile { User = User("مدرس التاريخ","01044444444") };
        var package = new Package { Name = "باقة السنة",Teacher = teacher,
            Subject = new Subject { Name = "تاريخ",NormalizedName = "تاريخ" },IsActive = false };
        var term = new Term { Package = package,Title = "الترم الأول" };
        var section = new ContentSection { Term = term,Title = "الشهر الثالث" };
        var lesson = new Lesson { ContentSection = section,Title = "المحاضرة ١٩" };
        var video = new LessonVideo { Lesson = lesson,Title = "الشرح",Provider = "youtube",ProviderVideoId = "test-video",
            VideoType = new VideoType { Name = "شرح اختبار الاشتراكات",NormalizedName = "شرح اختبار الاشتراكات" } };
        var conversation = new LiveSupportConversation { ParticipantType = LiveSupportParticipantType.Student,
            StudentUserId = student.Id,LinkedStudentUserId = student.Id,CurrentOwnerUserId = staff.Id,Status = LiveSupportConversationStatus.Active };
        db.AddRange(student,other,staff,video,conversation);
        await db.SaveChangesAsync();
        return new(student,other,staff,package,term,section,lesson,video,conversation);
    }

    private static User User(string name,string phone) => new() { FullName = name,PhoneNumber = phone,PasswordHash = "test-only" };
    private sealed record Scenario(User Student,User OtherStudent,User Staff,Package Package,Term Term,
        ContentSection Section,Lesson Lesson,LessonVideo Video,LiveSupportConversation Conversation);
}

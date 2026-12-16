using System.Text;
using Microsoft.EntityFrameworkCore;
using Microsoft.VisualBasic.FileIO;
using NaderGorge.Application.Features.Admin.Content.Queries;
using NaderGorge.Domain.Entities;
using NaderGorge.Domain.Enums;
using NaderGorge.Integration.Tests.AdminAI;

namespace NaderGorge.Integration.Tests.LiveSupport;

public sealed class ContentSubscriberExportPostgresTests
{
    [Theory]
    [InlineData("package", CodeType.Package, 2, 1)]
    [InlineData("term", CodeType.Term, 1, 2)]
    [InlineData("section", CodeType.Month, 3, 0)]
    [InlineData("lesson", CodeType.Lesson, 1, 1)]
    public async Task Each_export_keeps_its_own_subscription_level_and_reports_only_watch_evidence_inside_that_content(
        string contentType, CodeType grantType, int expectedStarted, int expectedUnwatched)
    {
        await using var fixture = await PostgresAdminAIFixture.CreateAsync();
        await using var db = fixture.CreateDbContext();
        await db.Database.MigrateAsync();
        var teacher = new TeacherProfile { User = Student("Teacher", "01081000000") };
        var subject = new Subject { Name = "Export Subject", NormalizedName = "EXPORT_SUBJECT" };
        var package = new Package { Name = "الكورس", Teacher = teacher, Subject = subject };
        var otherPackage = new Package { Name = "الكورس", Teacher = teacher, Subject = subject };
        var term = new Term { Package = package, Title = "الترم الأول" };
        var section = new ContentSection { Term = term, Title = "الشهر الأول" };
        var otherSection = new ContentSection { Term = term, Title = "الشهر الثاني" };
        var lesson = new Lesson { ContentSection = section, Title = "الحصة الأولى" };
        var laterLesson = new Lesson { ContentSection = otherSection, Title = "الحصة الثانية" };
        var foreignLesson = new Lesson { ContentSection = new ContentSection { Title = "نسخة أخرى", Term = new Term { Title = "ترم آخر", Package = otherPackage } }, Title = lesson.Title };
        var videoType = new VideoType { Name = "تصدير اختبار المشاهدة", NormalizedName = "تصدير اختبار المشاهدة" };
        var first = new LessonVideo { Lesson = lesson, Title = "شرح, خاص", VideoType = videoType };
        var second = new LessonVideo { Lesson = lesson, Title = "حل الواجب", VideoType = videoType, Order = 1 };
        var later = new LessonVideo { Lesson = laterLesson, Title = "الشرح التالي", VideoType = videoType };
        var foreign = new LessonVideo { Lesson = foreignLesson, Title = first.Title, VideoType = videoType };
        var inactive = new LessonVideo { Lesson = lesson, Title = "غير منشور", VideoType = videoType, IsActive = false };
        var historical = new LessonVideo { Lesson = lesson, Title = "محتوى سابق", VideoType = videoType, IsActive = false };
        db.AddRange(first, second, later, foreign, inactive, historical);
        var users = new Dictionary<CodeType, User>();
        foreach (var type in new[] { CodeType.Package, CodeType.Term, CodeType.Month, CodeType.Lesson, CodeType.Video })
        {
            var student = Student("Student " + type, $"0108200000{(int)type}"); users[type] = student;
            student.StudentProfile = new StudentProfile { User = student, Governorate = "القاهرة", District = "مدينة نصر",
                Address = "عنوان الاختبار", MotherPhone = "01089999999", SecondaryPhone = "01088888888", StudentCode = "code-" + type };
            db.Add(new StudentAccessGrant { User = student, GrantType = type,
                PackageId = type == CodeType.Package ? package.Id : null,
                TermId = type == CodeType.Term ? term.Id : null,
                ContentSectionId = type == CodeType.Month ? section.Id : null,
                LessonId = type == CodeType.Lesson ? lesson.Id : null,
                LessonVideoId = type == CodeType.Video ? first.Id : null });
            db.AddRange(new VideoWatchEvent { User = student, LessonVideo = first, LearningWatchedSeconds = 5, LearningDurationSeconds = 100, ActualWatchedSeconds = 20 },
                new VideoWatchEvent { User = student, LessonVideo = second },
                new VideoWatchEvent { User = student, LessonVideo = foreign, LearningWatchedSeconds = 10 });
        }
        db.Add(new VideoPlaybackSession { User = users[CodeType.Package], LessonVideo = second,
            SessionToken = "registered-view", EncryptionKey = "test", ExpiresAt = DateTime.UtcNow.AddDays(1), HasRegisteredView = true });
        db.Add(new VideoPlaybackSession { User = users[CodeType.Month], LessonVideo = second,
            SessionToken = "accepted-progress-before-quota-view", EncryptionKey = "test", ExpiresAt = DateTime.UtcNow.AddDays(1),
            AcceptedWallSeconds = 60, TrackingDurationSeconds = 100 });
        db.Add(new VideoWatchEvent { User = users[CodeType.Month], LessonVideo = historical,
            LearningWatchedSeconds = 100, LearningDurationSeconds = 100, ActualWatchedSeconds = 100 });
        db.Add(new StudentAccessGrant { User = Student("Cancelled", "01083000000"), GrantType = CodeType.Package, PackageId = package.Id, CancelledAt = DateTime.UtcNow });
        db.Add(new StudentAccessGrant { User = Student("Different Course", "01084000000"), GrantType = CodeType.Package, PackageId = otherPackage.Id });
        await db.SaveChangesAsync();
        var id = contentType switch { "package" => package.Id, "term" => term.Id, "section" => section.Id, _ => lesson.Id };

        var bytes = await new ExportContentSubscribersQueryHandler(db).Handle(new(contentType, id), default);

        using var parser = new TextFieldParser(new StringReader(Encoding.UTF8.GetString(bytes).TrimStart('\uFEFF')));
        parser.SetDelimiters(","); parser.HasFieldsEnclosedInQuotes = true;
        var headers = parser.ReadFields()!; var cells = parser.ReadFields()!;
        Assert.True(parser.EndOfData);
        var row = headers.Zip(cells).ToDictionary(pair => pair.First, pair => pair.Second);
        Assert.Equal("Student " + grantType, row["الاسم الكامل"]);
        Assert.Equal("القاهرة", row["المحافظة"]); Assert.Equal("مدينة نصر", row["المنطقة"]);
        Assert.Equal("01089999999", row["هاتف الأم"]); Assert.Equal("01088888888", row["رقم إضافي"]);
        Assert.Equal("code-" + grantType, row["كود الطالب"]);
        Assert.Equal(expectedStarted.ToString(), row["عدد الفيديوهات التي بدأها"]);
        Assert.Equal(expectedUnwatched.ToString(), row["عدد الفيديوهات التي لم يبدأها"]);
        Assert.Contains(first.Title, row["الفيديوهات التي بدأ مشاهدتها"]);
        Assert.Equal(headers.Length, cells.Length);
        Assert.Equal(headers.Length, headers.Distinct().Count());
        var firstPrefix = headers.Single(header => header.Contains($"[{first.Id:N}]") && header.EndsWith("حالة المشاهدة"));
        Assert.Equal("شاهد جزئيًا", row[firstPrefix]);
        Assert.Equal("0.33", row[headers.Single(header => header.Contains($"[{first.Id:N}]") && header.EndsWith("وقت فعلي مسجل بالدقيقة"))]);
        Assert.Equal("5%", row[headers.Single(header => header.Contains($"[{first.Id:N}]") && header.EndsWith("نسبة المشاهدة"))]);
        Assert.Equal(contentType is "package" or "section" ? "بدأ المشاهدة؛ المدة غير مسجلة" : "لم يشاهد",
            row[headers.Single(header => header.Contains($"[{second.Id:N}]") && header.EndsWith("حالة المشاهدة"))]);
        if (contentType == "section")
        {
            Assert.Equal("1", row[headers.Single(header => header.Contains($"[{second.Id:N}]") && header.EndsWith("وقت فعلي مسجل بالدقيقة"))]);
            Assert.Equal("أكمل المشاهدة", row[headers.Single(header => header.Contains($"[{historical.Id:N}]") && header.EndsWith("حالة المشاهدة"))]);
        }
        Assert.DoesNotContain("نسخة أخرى", string.Join(" ", cells));
        Assert.DoesNotContain("غير منشور", string.Join(" ", cells));
        if (contentType is "package" or "term") Assert.Contains(laterLesson.Title, row["الحصص التي لم يبدأ مشاهدتها"]);
        else Assert.DoesNotContain(laterLesson.Title, string.Join(" ", cells));
    }

    private static User Student(string name, string phone) => new() { FullName = name, PhoneNumber = phone, PasswordHash = "test-only" };
}

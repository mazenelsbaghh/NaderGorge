using ClosedXML.Excel;
using Microsoft.EntityFrameworkCore;
using NaderGorge.Application.Features.Assessments;
using NaderGorge.Application.Features.Reporting;
using NaderGorge.Domain.Entities;
using NaderGorge.Domain.Enums;
using NaderGorge.Infrastructure.Services;

namespace NaderGorge.Integration.Tests.LiveSupport;

public sealed partial class StudentFollowUpPostgresTests
{
    [Fact]
    public async Task StageWorkbookPreservesStudentsWithoutProfilesWithoutAssigningAnInventedGrade()
    {
        await using var fixture = new PostgresLiveSupportFixture();
        await fixture.ResetAsync();
        var own = await Seed(fixture.Db);
        fixture.Db.StudentProfiles.Remove(await fixture.Db.StudentProfiles.SingleAsync(profile => profile.UserId == own.Student.Id));
        await fixture.Db.SaveChangesAsync();

        var export = await new StudentLedgerExportService(fixture.Db).ExportCourseSummaryAsync(
            own.Teacher.Id, own.Teacher.UserId, new(), default);

        using var workbook = new XLWorkbook(new MemoryStream(export.Content));
        var sheet = Assert.Single(workbook.Worksheets);
        Assert.Equal("مرحلة غير مسجلة", sheet.Name);
        Assert.Equal(own.Student.PhoneNumber, sheet.Cell(5, 3).GetString());
        Assert.Equal("غير مسجل", sheet.Cell(5, 5).GetString());
        Assert.Equal("غير مسجل", sheet.Cell(5, 6).GetString());
    }

    [Fact]
    public async Task StageWorkbookKeepsVideoCopiesSeparateAndDistinguishesPartialCompletedAndUnwatchedParts()
    {
        await using var fixture = new PostgresLiveSupportFixture();
        await fixture.ResetAsync();
        var own = await Seed(fixture.Db);
        var second = new LessonVideo { LessonId = own.Lesson.Id, Title = own.Video.Title,
            VideoTypeId = own.Video.VideoTypeId, Provider = "youtube", ProviderVideoId = "unwatched" };
        var copy = await Seed(fixture.Db);
        copy.Package.TeacherId = own.Teacher.Id;
        copy.Video.IsActive = false;
        fixture.Db.AddRange(second,
            new VideoWatchEvent { UserId = own.Student.Id, LessonVideoId = own.Video.Id,
                LearningWatchedSeconds = 600, LearningDurationSeconds = 1200, ActualWatchedSeconds = 300 },
            new VideoWatchEvent { UserId = own.Student.Id, LessonVideoId = copy.Video.Id,
                LearningWatchedSeconds = 1200, LearningDurationSeconds = 1200, ActualWatchedSeconds = 600 });
        await fixture.Db.SaveChangesAsync();

        var export = await new StudentLedgerExportService(fixture.Db).ExportCourseSummaryAsync(
            own.Teacher.Id, own.Teacher.UserId, new(), default);

        using var workbook = new XLWorkbook(new MemoryStream(export.Content));
        var sheet = Assert.Single(workbook.Worksheets);
        var row = sheet.RowsUsed().Single(row => row.RowNumber() >= 5 && row.Cell(3).GetString() == own.Student.PhoneNumber);
        int Column(Guid id, string label) => sheet.Row(4).CellsUsed().Single(cell =>
            cell.GetString().Contains($"[{id:N}]") && cell.GetString().EndsWith(label)).Address.ColumnNumber;
        Assert.Equal("شاهد جزئيًا", row.Cell(Column(own.Video.Id, "حالة المشاهدة")).GetString());
        Assert.Equal("5", row.Cell(Column(own.Video.Id, "وقت فعلي مسجل بالدقيقة")).GetString());
        Assert.Equal("50%", row.Cell(Column(own.Video.Id, "نسبة المشاهدة")).GetString());
        Assert.Equal("لم يشاهد", row.Cell(Column(second.Id, "حالة المشاهدة")).GetString());
        Assert.Equal("أكمل المشاهدة", row.Cell(Column(copy.Video.Id, "حالة المشاهدة")).GetString());
        Assert.Equal("100%", row.Cell(Column(copy.Video.Id, "نسبة المشاهدة")).GetString());
        var neverWatched = sheet.RowsUsed().Single(row => row.RowNumber() >= 5 && row.Cell(3).GetString() == copy.Student.PhoneNumber);
        Assert.Equal("غير متاح حاليًا", neverWatched.Cell(Column(copy.Video.Id, "حالة المشاهدة")).GetString());
        if (Environment.GetEnvironmentVariable("STAGE_EXPORT_PREVIEW_PATH") is { } path)
            await File.WriteAllBytesAsync(path, export.Content);
    }

    [Fact]
    public async Task StageWorkbookIncludesStandaloneExamGradesAndExamOnlySubscribersWithoutMixingTeachers()
    {
        await using var fixture = new PostgresLiveSupportFixture();
        await fixture.ResetAsync();
        var own = await Seed(fixture.Db);
        var foreign = await Seed(fixture.Db);
        var exam = new Exam { Title = "امتحان عام", TotalScore = 50, CreatedByTeacherId = own.Teacher.Id };
        var otherExam = new Exam { Title = exam.Title, TotalScore = 50, CreatedByTeacherId = foreign.Teacher.Id };
        var examOnly = User("طالب امتحان فقط");
        fixture.Db.AddRange(exam, otherExam,
            new StudentProfile { User = examOnly, EducationStage = EducationStage.Secondary, GradeLevel = GradeLevel.SecondaryGrade3 },
            new StudentAccessGrant { User = examOnly, GrantType = CodeType.Exam, ExamId = exam.Id },
            new StudentExamAttempt { UserId = own.Student.Id, Exam = exam, Evaluation = "ممتاز", ScoreAchieved = 40,
                DefinitionSnapshotJson = AssessmentDefinitionSnapshot.FromExam(exam).ToJson() },
            new StudentExamAttempt { UserId = foreign.Student.Id, Exam = otherExam, Evaluation = "ممتاز", ScoreAchieved = 49,
                DefinitionSnapshotJson = AssessmentDefinitionSnapshot.FromExam(otherExam).ToJson() });
        await fixture.Db.SaveChangesAsync();

        var export = await new StudentLedgerExportService(fixture.Db).ExportCourseSummaryAsync(
            own.Teacher.Id, own.Teacher.UserId, new(), default);

        using var workbook = new XLWorkbook(new MemoryStream(export.Content));
        Assert.Equal(2, workbook.Worksheets.Count);
        foreach (var sheet in workbook.Worksheets)
            Assert.DoesNotContain(sheet.CellsUsed(), cell => cell.GetString().Contains(otherExam.Id.ToString("N"))
                || cell.GetString() == foreign.Student.PhoneNumber);
        var firstSheet = workbook.Worksheets.Single(sheet => sheet.Cell(5, 3).GetString() == own.Student.PhoneNumber);
        var examColumn = firstSheet.Row(3).CellsUsed().Single(cell => cell.GetString().Contains($"[{exam.Id:N}]")).Address.ColumnNumber;
        Assert.Equal("40 / 50", firstSheet.Cell(5, examColumn).GetString());
        var lastSheet = workbook.Worksheets.Single(sheet => sheet.Cell(5, 3).GetString() == examOnly.PhoneNumber);
        Assert.Equal("لم يمتحن", lastSheet.Cell(5, examColumn).GetString());
    }
}

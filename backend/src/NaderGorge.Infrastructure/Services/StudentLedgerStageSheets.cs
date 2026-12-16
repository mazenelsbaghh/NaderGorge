using ClosedXML.Excel;
using NaderGorge.Application.Common;
using NaderGorge.Application.Features.Reporting;

namespace NaderGorge.Infrastructure.Services;

public sealed partial class StudentLedgerExportService
{
    private static byte[] BuildStageSummaryWorkbook(SummaryDataset summary)
    {
        using var workbook = new XLWorkbook();
        var groups = summary.Students.GroupBy(student => (student.HasProfile, student.Stage, student.Grade))
            .OrderByDescending(group => group.Key.HasProfile).ThenBy(group => group.Key.Stage).ThenBy(group => group.Key.Grade).ToArray();
        foreach (var group in groups)
        {
            var stage = EducationStageLabel(group.Key.Stage);
            var grade = StudentFollowUpExportService.GradeLabel(group.Key.Grade.ToString());
            var label = group.Key.HasProfile ? $"{stage} - {grade}" : "مرحلة غير مسجلة";
            var name = group.Key.HasProfile ? label[..Math.Min(22, label.Length)] + $"-{(int)group.Key.Stage}-{(int)group.Key.Grade}" : label;
            WriteStageSummary(workbook.Worksheets.Add(name), summary with { Students = group.ToList() }, label);
        }
        if (groups.Length == 0) WriteStageSummary(workbook.Worksheets.Add("لا يوجد طلاب"), summary, "لا يوجد طلاب مطابقون للفلاتر");
        using var stream = new MemoryStream();
        workbook.SaveAs(stream);
        return stream.ToArray();
    }

    private static void WriteStageSummary(IXLWorksheet sheet, SummaryDataset summary, string stageLabel)
    {
        sheet.RightToLeft = true;
        sheet.ShowGridLines = false;
        sheet.Style.Font.FontName = "Arial";
        sheet.Style.Font.FontSize = 11;
        var columns = SummaryColumns(summary);
        WriteStageSummaryHeaders(sheet, summary, columns, stageLabel);
        var grants = summary.Grants.ToLookup(grant => grant.UserId);
        for (var index = 0; index < summary.Students.Count; index++)
        {
            var student = summary.Students[index];
            var cells = SummaryIdentityValues(student).Concat(SummaryStudentValues(new(student.Id, grants[student.Id].ToArray()), summary)).ToArray();
            for (var column = 0; column < cells.Length; column++) sheet.Cell(index + 5, column + 1).Value = cells[column];
            sheet.Row(index + 5).Height = Math.Min(300, Math.Max(50, 20 * cells.Max(text =>
                text.Split('\n').Sum(line => Math.Max(1, (int)Math.Ceiling(line.Length / 22d))))));
        }
        StyleStageSummary(sheet, columns.Count, summary.Students.Count);
    }

    private static void WriteStageSummaryHeaders(IXLWorksheet sheet, SummaryDataset summary,
        List<ReportColumnDto> columns, string stageLabel)
    {
        sheet.Range(1, 1, 1, columns.Count).Merge().Value = $"طلاب {stageLabel}: {summary.CourseName}";
        StyleHeader(sheet.Range(1, 1, 1, columns.Count), "#0A1D3D");
        sheet.Range(2, 1, 2, columns.Count).Merge().Value = $"القاهرة: {CairoTime.ToLocal(DateTime.UtcNow):yyyy-MM-dd HH:mm}. الوقت الفعلي مستقل عن نسبة التقدم. النسبة غير المتاحة تعني نقص بيانات التتبع؛ الدرجات لآخر محاولة وبسلمها المحفوظ.";
        sheet.Range(3, 1, 3, SummaryIdentityColumns).Merge().Value = "بيانات الطالب";
        StyleHeader(sheet.Range(3, 1, 3, SummaryIdentityColumns), "#0A1D3D");
        for (var index = 0; index < SummaryIdentityColumns; index++) sheet.Cell(4, index + 1).Value = SummaryIdentityHeaders[index];
        var offset = SummaryIdentityColumns + 1;
        foreach (var lesson in summary.Lessons)
        {
            var labels = SummaryLessonHeaders(lesson).ToArray();
            sheet.Range(3, offset, 3, offset + labels.Length - 1).Merge().Value = SummaryLessonPath(lesson);
            StyleHeader(sheet.Range(3, offset, 3, offset + labels.Length - 1), "#0A1D3D");
            for (var index = 0; index < labels.Length; index++) sheet.Cell(4, offset + index).Value = labels[index];
            offset += labels.Length;
        }
        foreach (var id in summary.Activity.StandaloneExamIds)
        {
            sheet.Cell(3, offset).Value = $"امتحان مستقل: {summary.Activity.Exams.Titles[id]} [{id:N}]";
            sheet.Cell(4, offset).Value = "الدرجة / الدرجة الكاملة أو حالة التسليم";
            StyleHeader(sheet.Range(3, offset, 3, offset), "#0A1D3D");
            offset++;
        }
        StyleHeader(sheet.Range(4, 1, 4, columns.Count), "#EEF1F4", XLColor.FromHtml("#0A1D3D"));
    }

    private static void StyleStageSummary(IXLWorksheet sheet, int columnCount, int studentCount)
    {
        sheet.SheetView.FreezeRows(4);
        sheet.SheetView.FreezeColumns(SummaryIdentityColumns);
        sheet.Range(4, 1, Math.Max(4, studentCount + 4), columnCount).SetAutoFilter();
        sheet.Columns(1, columnCount).Width = 25;
        sheet.Column(1).Width = 32;
        sheet.RangeUsed()!.Style.Alignment.WrapText = true;
        sheet.RangeUsed()!.Style.Alignment.Vertical = XLAlignmentVerticalValues.Center;
        sheet.Row(1).Height = 28;
        sheet.Row(2).Height = 48;
        sheet.Row(3).Height = 60;
        sheet.Row(4).Height = 60;
    }
}

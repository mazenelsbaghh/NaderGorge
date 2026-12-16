using System.Text;
using MediatR;
using Microsoft.EntityFrameworkCore;
using NaderGorge.Domain.Interfaces;
using NaderGorge.Domain.Enums;

namespace NaderGorge.Application.Features.Admin.Content.Queries;

public record ExportContentSubscribersQuery(
    string ContentType,
    Guid ContentId,
    string? Search = null
) : IRequest<byte[]>;

public class ExportContentSubscribersQueryHandler : IRequestHandler<ExportContentSubscribersQuery, byte[]>
{
    private readonly IAppDbContext _db;

    public ExportContentSubscribersQueryHandler(IAppDbContext db) => _db = db;

    public async Task<byte[]> Handle(ExportContentSubscribersQuery request, CancellationToken ct)
    {
        var contentName = await ResolveContentNameAsync(request.ContentType, request.ContentId, ct);
        var matchingGrants = ContentSubscriberGrantQuery.Build(
            _db,
            request.ContentType,
            request.ContentId,
            request.Search);
        var selectedType = ContentSubscriberGrantQuery.MapContentType(request.ContentType)
            ?? throw new ArgumentException("نوع المحتوى غير صالح.");
        matchingGrants = matchingGrants.Where(grant => grant.GrantType == selectedType);
        var query = ContentSubscriberGrantQuery.RepresentativePerStudent(matchingGrants);
        var balanceGrantIds = ContentSubscriberGrantQuery.BalanceGrantIds(_db, matchingGrants);
        var now = DateTime.UtcNow;
        var activeStudentIds = matchingGrants
            .Where(grant => grant.IsActive && (!grant.ExpiresAt.HasValue || grant.ExpiresAt > now))
            .Select(grant => grant.UserId)
            .Distinct();

        var rows = await query
            .OrderByDescending(sag => sag.GrantedAt)
            .ThenBy(sag => sag.UserId)
            .Select(sag => new
            {
                sag.UserId,
                sag.User.FullName,
                sag.User.PhoneNumber,
                Governorate = sag.User.StudentProfile != null ? sag.User.StudentProfile.Governorate : "",
                District = sag.User.StudentProfile != null ? sag.User.StudentProfile.District : "",
                EducationStage = sag.User.StudentProfile != null ? sag.User.StudentProfile.EducationStage.ToString() : "",
                GradeLevel = sag.User.StudentProfile != null ? sag.User.StudentProfile.GradeLevel.ToString() : "",
                SchoolName = sag.User.StudentProfile != null ? sag.User.StudentProfile.SchoolName : "",
                ParentPhone = sag.User.StudentProfile != null ? sag.User.StudentProfile.ParentPhone : "",
                MotherPhone = sag.User.StudentProfile != null ? sag.User.StudentProfile.MotherPhone : "",
                StudentCode = sag.User.StudentProfile != null ? sag.User.StudentProfile.StudentCode : "",
                SecondaryPhone = sag.User.StudentProfile != null ? sag.User.StudentProfile.SecondaryPhone : "",
                SecondaryParentPhone = sag.User.StudentProfile != null ? sag.User.StudentProfile.SecondaryParentPhone : "",
                Address = sag.User.StudentProfile != null ? sag.User.StudentProfile.Address : "",
                Nationality = sag.User.StudentProfile != null ? sag.User.StudentProfile.Nationality : "",
                sag.GrantedAt,
                PurchaseType = sag.GrantType.ToString(),
                IsActive = activeStudentIds.Contains(sag.UserId),
                PurchaseMethod = sag.AccessCodeId != null ? "كود" : sag.GiftRecipientId != null ? "هدية" : balanceGrantIds.Contains(sag.Id) ? "رصيد" : "مباشر / غير مصنف"
            })
            .ToListAsync(ct);
        var watching = await ContentSubscriberWatchExport.ReadAsync(_db, request.ContentType, request.ContentId,
            rows.Select(row => row.UserId).ToArray(), ct);

        var sb = new StringBuilder();

        // Header row
        sb.AppendLine("الاسم الكامل,رقم الهاتف,المحافظة,المنطقة,المرحلة,الصف,المدرسة,هاتف الأب,هاتف الأم,نوع المحتوى,المحتوى,نوع الاشتراك,طريقة الاقتناء,تاريخ الاقتناء,الحالة,كود الطالب,رقم إضافي,ولي الأمر الإضافي,العنوان,الجنسية," + string.Join(",", watching.Headers.Select(CsvEscape)));

        foreach (var row in rows)
        {
            var cells = new[]
            {
                CsvEscape(row.FullName),
                CsvEscape(row.PhoneNumber),
                CsvEscape(row.Governorate),
                CsvEscape(row.District ?? ""),
                CsvEscape(MapEducationStageAr(row.EducationStage)),
                CsvEscape(MapGradeLevelAr(row.GradeLevel)),
                CsvEscape(row.SchoolName ?? ""),
                CsvEscape(row.ParentPhone ?? ""),
                CsvEscape(row.MotherPhone ?? ""),
                CsvEscape(MapContentTypeAr(request.ContentType)),
                CsvEscape(contentName),
                CsvEscape(MapContentTypeAr(row.PurchaseType == "Month" ? "section" : row.PurchaseType)),
                CsvEscape(row.PurchaseMethod),
                CsvEscape(row.GrantedAt.ToString("yyyy-MM-dd")),
                CsvEscape(row.IsActive ? "نشط" : "منتهي / غير نشط"),
                CsvEscape(row.StudentCode ?? ""),
                CsvEscape(row.SecondaryPhone ?? ""),
                CsvEscape(row.SecondaryParentPhone ?? ""),
                CsvEscape(row.Address ?? ""),
                CsvEscape(row.Nationality ?? "")
            };
            sb.AppendLine(string.Join(",", cells.Concat(watching.Students[row.UserId].Select(CsvEscape))));
        }

        // UTF-8 BOM for Excel compatibility
        var bom = Encoding.UTF8.GetPreamble();
        var csvBytes = Encoding.UTF8.GetBytes(sb.ToString());
        var result = new byte[bom.Length + csvBytes.Length];
        Buffer.BlockCopy(bom, 0, result, 0, bom.Length);
        Buffer.BlockCopy(csvBytes, 0, result, bom.Length, csvBytes.Length);

        return result;
    }

    private static string CsvEscape(string value)
    {
        if (string.IsNullOrEmpty(value)) return "";
        if (value.TrimStart().FirstOrDefault() is '=' or '+' or '-' or '@') value = "'" + value;
        if (value.Contains(',') || value.Contains('"') || value.Contains('\n'))
            return $"\"{value.Replace("\"", "\"\"")}\"";
        return value;
    }

    private async Task<string> ResolveContentNameAsync(string contentType, Guid contentId, CancellationToken ct)
    {
        return contentType.ToLowerInvariant() switch
        {
            "package" => await _db.Packages.Where(item => item.Id == contentId).Select(item => item.Name).FirstOrDefaultAsync(ct) ?? "",
            "term" => await _db.Terms.Where(item => item.Id == contentId).Select(item => item.Title).FirstOrDefaultAsync(ct) ?? "",
            "section" => await _db.ContentSections.Where(item => item.Id == contentId).Select(item => item.Title).FirstOrDefaultAsync(ct) ?? "",
            "lesson" => await _db.Lessons.Where(item => item.Id == contentId).Select(item => item.Title).FirstOrDefaultAsync(ct) ?? "",
            _ => ""
        };
    }

    private static string MapContentTypeAr(string contentType) => contentType.ToLowerInvariant() switch
    {
        "package" => "باقة",
        "term" => "ترم",
        "section" => "قسم",
        "lesson" => "حصة",
        _ => contentType
    };

    private static string MapEducationStageAr(string stage)
    {
        return stage switch
        {
            "Primary" => "ابتدائي",
            "Preparatory" => "إعدادي",
            "Secondary" => "ثانوي",
            _ => stage
        };
    }

    private static string MapGradeLevelAr(string grade)
    {
        return grade switch
        {
            "FirstPrimary" => "أولى ابتدائي",
            "SecondPrimary" => "ثانية ابتدائي",
            "ThirdPrimary" => "ثالثة ابتدائي",
            "FourthPrimary" => "رابعة ابتدائي",
            "FifthPrimary" => "خامسة ابتدائي",
            "SixthPrimary" => "سادسة ابتدائي",
            "FirstPreparatory" => "أولى إعدادي",
            "SecondPreparatory" => "ثانية إعدادي",
            "ThirdPreparatory" => "ثالثة إعدادي",
            "FirstSecondary" => "أولى ثانوي",
            "SecondSecondary" => "ثانية ثانوي",
            "ThirdSecondary" => "ثالثة ثانوي",
            _ => grade
        };
    }
}

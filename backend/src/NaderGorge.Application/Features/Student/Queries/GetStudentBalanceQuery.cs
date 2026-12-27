using MediatR;
using Microsoft.EntityFrameworkCore;
using NaderGorge.Application.Common;
using NaderGorge.Application.Services;
using NaderGorge.Domain.Entities;
using NaderGorge.Domain.Enums;
using NaderGorge.Domain.Interfaces;

namespace NaderGorge.Application.Features.Student.Queries;

public record GetStudentBalanceQuery(Guid StudentId, Guid? TeacherId = null) : IRequest<ApiResponse<StudentBalanceDto>>;

public record StudentBalanceDto(
    decimal CurrentBalance,
    List<BalanceTransactionDto> RecentTransactions,
    decimal PromotionalBalance = 0,
    List<PromotionalBalanceDto>? PromotionalAllocations = null
);

public record PromotionalBalanceDto(
    Guid Id,
    decimal OriginalAmount,
    decimal AvailableAmount,
    decimal ConsumedAmount,
    decimal ExpiredAmount,
    decimal RevokedAmount,
    Guid? TeacherId,
    string? TeacherName,
    string? TeacherProfileImageUrl,
    DateTime? ExpiresAt,
    int PurchaseCount,
    int? MaxPurchaseCount,
    string Status);

public record BalanceTransactionDto(
    Guid Id,
    decimal Amount,
    decimal BalanceAfter,
    string TransactionType,
    string Description,
    DateTime CreatedAt,
    bool AffectsBalance = true
);

public class GetStudentBalanceQueryHandler : IRequestHandler<GetStudentBalanceQuery, ApiResponse<StudentBalanceDto>>
{
    private readonly IAppDbContext _db;
    private readonly IPromotionalBalanceService? _promotionalBalance;

    public GetStudentBalanceQueryHandler(IAppDbContext db, IPromotionalBalanceService? promotionalBalance = null)
    {
        _db = db;
        _promotionalBalance = promotionalBalance;
    }

    public async Task<ApiResponse<StudentBalanceDto>> Handle(GetStudentBalanceQuery request, CancellationToken ct)
    {
        var balance = await _db.StudentBalances
            .FirstOrDefaultAsync(b => b.UserId == request.StudentId, ct);

        decimal currentBalance = balance?.CurrentBalance ?? 0m;
        var balanceTransactions = new List<BalanceTransactionDto>();

        if (balance != null)
        {
            var rows = await _db.BalanceTransactions
                .AsNoTracking()
                .Where(t => t.StudentBalanceId == balance.Id)
                .OrderByDescending(t => t.CreatedAt)
                .Take(20)
                .ToListAsync(ct);
            var elsewhere = request.TeacherId is { } id ? await FindElsewhereAsync(rows, id, ct) : [];
            balanceTransactions = rows
                .Select(t => new BalanceTransactionDto(
                    t.Id,
                    t.Amount,
                    t.BalanceAfter,
                    t.TransactionType,
                    !elsewhere.Contains(t.Id) ? t.Description ?? ""
                        : t.Amount < 0 ? "شراء من برّه الموقع ده" : "رصيد رجع لحسابك",
                    t.CreatedAt,
                    true
                ))
                .ToList();
        }

        var codes = _db.AccessCodes
            .AsNoTracking()
            .Where(code => code.IsConsumed
                && code.ConsumedByUserId == request.StudentId
                && code.CodeGroup.CodeType != CodeType.Balance);
        if (request.TeacherId is { } teacherId)
            codes = await KeepTeacherCodesAsync(codes, teacherId, ct);
        var codeTransactions = await codes
            .OrderByDescending(code => code.ConsumedAt ?? code.CreatedAt)
            .Take(20)
            .Select(code => new BalanceTransactionDto(
                code.Id,
                0,
                0,
                "ContentCodeRedemption",
                "تفعيل " + (
                    code.CodeGroup.CodeType == CodeType.Package ? "باقة" :
                    code.CodeGroup.CodeType == CodeType.Term ? "ترم" :
                    code.CodeGroup.CodeType == CodeType.Month ? "شهر" :
                    code.CodeGroup.CodeType == CodeType.Lesson ? "حصة" :
                    code.CodeGroup.CodeType == CodeType.Video ? "فيديوهات" :
                    code.CodeGroup.CodeType == CodeType.Exam ? "امتحان" : "محتوى")
                    + " بالكود: " + code.CodeGroup.Name,
                code.ConsumedAt ?? code.CreatedAt,
                false))
            .ToListAsync(ct);

        var transactions = balanceTransactions
            .Concat(codeTransactions)
            .OrderByDescending(transaction => transaction.CreatedAt)
            .Take(20)
            .ToList();

        if (_promotionalBalance != null)
            await _promotionalBalance.ExpireAvailableAsync(request.StudentId, ct);

        var promotionalAllocations = await _db.PromotionalBalanceAllocations
            .AsNoTracking()
            .Where(x => x.StudentId == request.StudentId
                && (request.TeacherId == null || x.TeacherId == null || x.TeacherId == request.TeacherId))
            .OrderByDescending(x => x.AvailableAmount > 0)
            .ThenBy(x => x.ExpiresAt == null)
            .ThenBy(x => x.ExpiresAt)
            .Select(x => new PromotionalBalanceDto(
                x.Id,
                x.OriginalAmount,
                x.AvailableAmount,
                x.ConsumedAmount,
                x.ExpiredAmount,
                x.RevokedAmount,
                x.TeacherId,
                x.Teacher != null ? x.Teacher.User.FullName : null,
                x.Teacher != null ? x.Teacher.ProfileImageUrl : null,
                x.ExpiresAt,
                x.PurchaseCount,
                x.MaxPurchaseCount,
                x.Status.ToString()))
            .ToListAsync(ct);

        var dto = new StudentBalanceDto(
            currentBalance,
            transactions,
            promotionalAllocations.Sum(x => x.AvailableAmount),
            promotionalAllocations);

        return ApiResponse<StudentBalanceDto>.Ok(dto);
    }

    /// <summary>
    /// Purchases and refunds of other teachers' content. The wallet is shared, so they
    /// stay in the history to keep the running balance true, without saying what was bought.
    /// </summary>
    private async Task<HashSet<Guid>> FindElsewhereAsync(List<BalanceTransaction> rows, Guid teacherId, CancellationToken ct)
    {
        var purchases = rows.Where(t => t.TransactionType is "ContentPurchase" or "Refund").ToList();
        var owned = await TeacherContent.FindOwnedAsync(_db, teacherId, purchases.Select(t => t.ReferenceId).OfType<Guid>(), ct);
        return purchases.Where(t => t.ReferenceId is not { } target || !owned.Contains(target)).Select(t => t.Id).ToHashSet();
    }

    /// <summary>These rows move no money, so another teacher's codes are left out altogether.</summary>
    private async Task<IQueryable<AccessCode>> KeepTeacherCodesAsync(IQueryable<AccessCode> codes, Guid teacherId, CancellationToken ct)
    {
        var groups = await codes.Select(code => code.CodeGroup).Distinct()
            .Select(group => new
            {
                group.Id, group.TeacherId,
                Target = group.PackageId ?? group.TermId ?? group.ContentSectionId ?? group.LessonId
                    ?? group.PublicExamProductId ?? group.ExamId
            }).ToListAsync(ct);
        var owned = await TeacherContent.FindOwnedAsync(_db, teacherId, groups.Select(group => group.Target).OfType<Guid>(), ct);
        var kept = groups.Where(group => group.TeacherId == teacherId
                || (group.TeacherId == null && group.Target is { } target && owned.Contains(target)))
            .Select(group => group.Id).ToArray();
        return codes.Where(code => kept.Contains(code.CodeGroupId));
    }
}

using MediatR;
using Microsoft.EntityFrameworkCore;
using NaderGorge.Application.Common;
using NaderGorge.Domain.Interfaces;

namespace NaderGorge.Application.Features.Admin.Wallets;

public sealed record WalletTeacherScope(bool AllTeachers, Guid[]? TeacherIds)
{
    public static WalletTeacherScope From(Guid[]? ids) => new(ids is null, ids ?? []);

    public async Task<string?> ValidateAsync(IAppDbContext db, CancellationToken ct)
    {
        if (AllTeachers)
            return TeacherIds is { Length: > 0 } ? "اختر كل المدرسين أو حدد مدرسين فقط." : null;

        if (TeacherIds is not { Length: > 0 })
            return "اختر مدرسًا واحدًا على الأقل.";

        var ids = TeacherIds.Distinct().ToArray();
        var count = await db.TeacherProfiles.CountAsync(t => ids.Contains(t.Id) && !t.User.IsDeleted, ct);
        return count == ids.Length ? null : "راجع المدرسين المختارين. أحد الحسابات لم يعد موجودًا.";
    }

    public Guid[]? ToIds() => AllTeachers ? null : TeacherIds!.Distinct().Order().ToArray();
}

public sealed record WalletTeacherOption(Guid Id, string Name, bool Available);
public sealed record GetWalletTeachersQuery : IRequest<ApiResponse<List<WalletTeacherOption>>>;

public sealed class GetWalletTeachersQueryHandler(IAppDbContext db)
    : IRequestHandler<GetWalletTeachersQuery, ApiResponse<List<WalletTeacherOption>>>
{
    public async Task<ApiResponse<List<WalletTeacherOption>>> Handle(GetWalletTeachersQuery request, CancellationToken ct)
    {
        var teachers = await db.TeacherProfiles.AsNoTracking()
            .Where(t => !t.User.IsDeleted)
            .OrderBy(t => t.User.FullName).ThenBy(t => t.Id)
            .Select(t => new WalletTeacherOption(t.Id, t.User.FullName, t.User.IsActive && t.IsVisibleToStudents))
            .ToListAsync(ct);
        return ApiResponse<List<WalletTeacherOption>>.Ok(teachers);
    }
}

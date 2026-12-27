using MediatR;
using NaderGorge.Application.Common;
using NaderGorge.Application.Services;
using NaderGorge.Domain.Interfaces;

namespace NaderGorge.Application.Features.Student.Queries;

/// <summary>Lets a single-teacher site turn away links to someone else's exam or homework.</summary>
public record GetTeacherOwnsContentQuery(Guid TeacherId, Guid ContentId) : IRequest<ApiResponse<bool>>;

public class GetTeacherOwnsContentQueryHandler(IAppDbContext db)
    : IRequestHandler<GetTeacherOwnsContentQuery, ApiResponse<bool>>
{
    public async Task<ApiResponse<bool>> Handle(GetTeacherOwnsContentQuery request, CancellationToken ct) =>
        ApiResponse<bool>.Ok(
            (await TeacherContent.FindOwnedAsync(db, request.TeacherId, [request.ContentId], ct)).Count > 0);
}

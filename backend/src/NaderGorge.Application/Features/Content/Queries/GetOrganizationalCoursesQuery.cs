using System.Text.Json;
using MediatR;
using Microsoft.EntityFrameworkCore;
using NaderGorge.Application.Common;
using NaderGorge.Domain.Enums;
using NaderGorge.Domain.Interfaces;

namespace NaderGorge.Application.Features.Content.Queries;

public sealed record OrganizationalCourseGroupDefinition(string Name, GradeLevel GradeLevel);
public sealed record OrganizationalCourseDefinition(
    Guid Id, Guid TeacherId, string Name, string PackageNameContains,
    IReadOnlyList<OrganizationalCourseGroupDefinition> Groups);
public sealed record OrganizationalCourseGroupDto(string Name, IReadOnlyList<Guid> PackageIds);
public sealed record OrganizationalCourseDto(
    Guid Id, Guid TeacherId, string Name, IReadOnlyList<OrganizationalCourseGroupDto> Groups);
public sealed record GetOrganizationalCoursesQuery(Guid UserId)
    : IRequest<ApiResponse<IReadOnlyList<OrganizationalCourseDto>>>;

public sealed class GetOrganizationalCoursesQueryHandler(IAppDbContext db)
    : IRequestHandler<GetOrganizationalCoursesQuery, ApiResponse<IReadOnlyList<OrganizationalCourseDto>>>
{
    public const string SettingKey = "InternalOrganizationalCourses";
    private static readonly RoleType[] WorkspaceRoles =
    [RoleType.Admin, RoleType.Supervisor, RoleType.Assistant, RoleType.AssistantReviewer,
        RoleType.AssistantAcademic, RoleType.Staff];

    public async Task<ApiResponse<IReadOnlyList<OrganizationalCourseDto>>> Handle(
        GetOrganizationalCoursesQuery request, CancellationToken ct)
    {
        var canRead = await db.Users.AnyAsync(user => user.Id == request.UserId &&
            user.IsActive && !user.IsDeleted &&
            user.UserRoles.Any(role => WorkspaceRoles.Contains(role.Role.Type)), ct);
        if (!canRead)
            return ApiResponse<IReadOnlyList<OrganizationalCourseDto>>.Fail(
                "الكورسات التنظيمية متاحة للدعم والإدارة فقط.", ["FORBIDDEN"]);

        var json = await db.PlatformSettings.AsNoTracking().Where(setting => setting.Key == SettingKey)
            .Select(setting => setting.Value).SingleOrDefaultAsync(ct);
        var definitions = json is null ? [] : JsonSerializer.Deserialize<List<OrganizationalCourseDefinition>>(json)
            ?? throw new JsonException("Internal organizational course configuration must be an array.");
        return ApiResponse<IReadOnlyList<OrganizationalCourseDto>>.Ok(await ReadCoursesAsync(definitions, ct));
    }

    private async Task<IReadOnlyList<OrganizationalCourseDto>> ReadCoursesAsync(
        IReadOnlyList<OrganizationalCourseDefinition> definitions, CancellationToken ct)
    {
        var teacherIds = definitions.Select(course => course.TeacherId).Distinct().ToList();
        var packages = await db.Packages.AsNoTracking().Where(package => teacherIds.Contains(package.TeacherId))
            .OrderBy(package => package.CreatedAt).ThenBy(package => package.Id)
            .Select(package => new OrganizationPackage(package.Id, package.TeacherId, package.Name, package.TargetGrade)).ToListAsync(ct);
        var packageIds = packages.Select(package => package.Id).ToList();
        var scopes = await db.StudentFacingAcademicScopes.AsNoTracking()
            .Where(scope => scope.OwnerType == StudentFacingScopeOwnerType.Package && packageIds.Contains(scope.OwnerId))
            .Select(scope => new { scope.OwnerId, scope.GradeLevel }).ToListAsync(ct);

        var gradesByPackage = scopes.ToLookup(scope => scope.OwnerId, scope => scope.GradeLevel);
        return definitions.Select(course => BuildCourse(course, packages, gradesByPackage)).ToList();
    }

    private static OrganizationalCourseDto BuildCourse(OrganizationalCourseDefinition course,
        IReadOnlyList<OrganizationPackage> packages, ILookup<Guid, GradeLevel?> gradesByPackage)
    {
        var matchingPackages = packages.Where(package => package.TeacherId == course.TeacherId &&
            package.Name.Contains(course.PackageNameContains, StringComparison.OrdinalIgnoreCase)).ToList();
        var groups = course.Groups.Select(group => new OrganizationalCourseGroupDto(group.Name,
            matchingPackages.Where(package => MatchesGrade(package, group.GradeLevel, gradesByPackage))
                .Select(package => package.Id).ToList())).ToList();
        return new OrganizationalCourseDto(course.Id, course.TeacherId, course.Name, groups);
    }

    private static bool MatchesGrade(OrganizationPackage package, GradeLevel grade, ILookup<Guid, GradeLevel?> gradesByPackage)
        => gradesByPackage.Contains(package.Id)
            ? gradesByPackage[package.Id].Contains(grade)
            : package.TargetGrade.Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries)
                .Contains(grade.ToString());

    private sealed record OrganizationPackage(Guid Id, Guid TeacherId, string Name, string TargetGrade);
}

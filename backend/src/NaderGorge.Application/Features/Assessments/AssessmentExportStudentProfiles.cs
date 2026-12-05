using Microsoft.EntityFrameworkCore;
using NaderGorge.Domain.Enums;
using NaderGorge.Domain.Interfaces;

namespace NaderGorge.Application.Features.Assessments;

public sealed record AssessmentExportStudentDetails
{
    public string? SecondaryPhone { get; init; }
    public string? SecondaryParentPhone { get; init; }
    public string? Governorate { get; init; }
    public string? District { get; init; }
    public string? Address { get; init; }
    public EducationStage? Stage { get; init; }
    public GradeLevel? Grade { get; init; }
    public StudyTrack? Track { get; init; }
    public string? SchoolName { get; init; }
    public SchoolType? SchoolType { get; init; }
    public Gender? Gender { get; init; }
    public string? Nationality { get; init; }
    public DateTime? DateOfBirth { get; init; }
    public DateTime? FatherDateOfBirth { get; init; }
    public DateTime? MotherDateOfBirth { get; init; }
    public bool? IsFatherAlive { get; init; }
    public bool? IsMotherAlive { get; init; }
    public bool IsActive { get; init; }
    public bool IsDeleted { get; init; }
    public bool IsProfileComplete { get; init; }
    public DateTime CreatedAt { get; init; }
}

internal sealed class AssessmentExportStudentProfiles(IAppDbContext db)
{
    public async Task<IReadOnlyList<AssessmentExportRow>> EnrichAsync(IReadOnlyList<AssessmentExportRow> rows, CancellationToken ct)
    {
        if (rows.Count == 0) return rows;
        var studentIds = rows.Select(row => row.Student.Id).Distinct().ToArray();
        var profiles = await db.Users.AsNoTracking().Where(user => studentIds.Contains(user.Id))
            .Select(user => new
            {
                user.Id,
                Details = new AssessmentExportStudentDetails
                {
                    SecondaryPhone = user.StudentProfile == null ? null : user.StudentProfile.SecondaryPhone,
                    SecondaryParentPhone = user.StudentProfile == null ? null : user.StudentProfile.SecondaryParentPhone,
                    Governorate = user.StudentProfile == null ? null : user.StudentProfile.Governorate,
                    District = user.StudentProfile == null ? null : user.StudentProfile.District,
                    Address = user.StudentProfile == null ? null : user.StudentProfile.Address,
                    Stage = user.StudentProfile == null ? null : user.StudentProfile.EducationStage,
                    Grade = user.StudentProfile == null ? null : user.StudentProfile.GradeLevel,
                    Track = user.StudentProfile == null ? null : user.StudentProfile.StudyTrack,
                    SchoolName = user.StudentProfile == null ? null : user.StudentProfile.SchoolName,
                    SchoolType = user.StudentProfile == null ? null : user.StudentProfile.SchoolType,
                    Gender = user.StudentProfile == null ? null : user.StudentProfile.Gender,
                    Nationality = user.StudentProfile == null ? null : user.StudentProfile.Nationality,
                    DateOfBirth = user.StudentProfile == null ? null : user.StudentProfile.DateOfBirth,
                    FatherDateOfBirth = user.StudentProfile == null ? null : user.StudentProfile.FatherDateOfBirth,
                    MotherDateOfBirth = user.StudentProfile == null ? null : user.StudentProfile.MotherDateOfBirth,
                    IsFatherAlive = user.StudentProfile == null ? null : user.StudentProfile.IsFatherAlive,
                    IsMotherAlive = user.StudentProfile == null ? null : user.StudentProfile.IsMotherAlive,
                    IsActive = user.IsActive,
                    IsDeleted = user.IsDeleted,
                    IsProfileComplete = user.IsProfileComplete,
                    CreatedAt = user.CreatedAt
                }
            }).ToDictionaryAsync(user => user.Id, user => user.Details, ct);
        return rows.Select(row => row with { Student = row.Student with { Details = profiles[row.Student.Id] } }).ToArray();
    }
}

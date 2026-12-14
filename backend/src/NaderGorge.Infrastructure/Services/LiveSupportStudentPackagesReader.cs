using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using NaderGorge.Domain.Entities;
using NaderGorge.Domain.Enums;
using NaderGorge.Domain.Interfaces;

namespace NaderGorge.Infrastructure.Services;

internal sealed class LiveSupportStudentPackagesReader(IAppDbContext db)
{
    public async Task<JsonElement> ReadAsync(Guid studentId, CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        var grants = db.StudentAccessGrants.AsNoTracking().Where(grant => grant.UserId == studentId
            && grant.IsActive && (!grant.ExpiresAt.HasValue || grant.ExpiresAt > now)
            && (!grant.MaxUses.HasValue || grant.UsesConsumed < grant.MaxUses));
        var packages = await PackageTargets(grants).Concat(TermTargets(grants)).Concat(MonthTargets(grants))
            .Concat(LessonTargets(grants)).Concat(VideoTargets(grants))
            .OrderByDescending(access => access.GrantedAt).ThenBy(access => access.Id).ToListAsync(ct);
        return JsonSerializer.SerializeToElement(new { packages }, new JsonSerializerOptions(JsonSerializerDefaults.Web));
    }

    private IQueryable<ActivePackage> PackageTargets(IQueryable<StudentAccessGrant> grants) =>
        from grant in grants
        join package in db.Packages.AsNoTracking() on grant.PackageId equals package.Id
        where grant.GrantType == CodeType.Package
        select new ActivePackage { Id = grant.Id, PackageId = package.Id, PackageName = package.Name,
            TeacherName = package.Teacher.User.FullName, SubjectName = package.Subject.Name, GrantType = "Package",
            TargetName = package.Name, GrantedAt = grant.GrantedAt, ExpiresAt = grant.ExpiresAt };

    private IQueryable<ActivePackage> TermTargets(IQueryable<StudentAccessGrant> grants) =>
        from grant in grants
        join term in db.Terms.AsNoTracking() on grant.TermId equals term.Id
        where grant.GrantType == CodeType.Term
        select new ActivePackage { Id = grant.Id, PackageId = term.PackageId, PackageName = term.Package.Name,
            TeacherName = term.Package.Teacher.User.FullName, SubjectName = term.Package.Subject.Name, GrantType = "Term",
            TargetName = term.Title, GrantedAt = grant.GrantedAt, ExpiresAt = grant.ExpiresAt };

    private IQueryable<ActivePackage> MonthTargets(IQueryable<StudentAccessGrant> grants) =>
        from grant in grants
        join section in db.ContentSections.AsNoTracking() on grant.ContentSectionId equals section.Id
        where grant.GrantType == CodeType.Month
        select new ActivePackage { Id = grant.Id, PackageId = section.Term.PackageId, PackageName = section.Term.Package.Name,
            TeacherName = section.Term.Package.Teacher.User.FullName, SubjectName = section.Term.Package.Subject.Name, GrantType = "Month",
            TargetName = section.Title, GrantedAt = grant.GrantedAt, ExpiresAt = grant.ExpiresAt };

    private IQueryable<ActivePackage> LessonTargets(IQueryable<StudentAccessGrant> grants) =>
        from grant in grants
        join lesson in db.Lessons.AsNoTracking() on grant.LessonId equals lesson.Id
        where grant.GrantType == CodeType.Lesson
        select new ActivePackage { Id = grant.Id, PackageId = lesson.ContentSection.Term.PackageId, PackageName = lesson.ContentSection.Term.Package.Name,
            TeacherName = lesson.ContentSection.Term.Package.Teacher.User.FullName, SubjectName = lesson.ContentSection.Term.Package.Subject.Name,
            GrantType = "Lesson", TargetName = lesson.Title, GrantedAt = grant.GrantedAt, ExpiresAt = grant.ExpiresAt };

    private IQueryable<ActivePackage> VideoTargets(IQueryable<StudentAccessGrant> grants) =>
        from grant in grants
        join video in db.LessonVideos.AsNoTracking() on grant.LessonVideoId equals video.Id
        where grant.GrantType == CodeType.Video
        select new ActivePackage { Id = grant.Id, PackageId = video.Lesson.ContentSection.Term.PackageId, PackageName = video.Lesson.ContentSection.Term.Package.Name,
            TeacherName = video.Lesson.ContentSection.Term.Package.Teacher.User.FullName, SubjectName = video.Lesson.ContentSection.Term.Package.Subject.Name,
            GrantType = "Video", TargetName = video.Title, GrantedAt = grant.GrantedAt, ExpiresAt = grant.ExpiresAt };

    private sealed class ActivePackage
    {
        public Guid Id { get; init; }
        public Guid PackageId { get; init; }
        public required string PackageName { get; init; }
        public required string TeacherName { get; init; }
        public required string SubjectName { get; init; }
        public required string GrantType { get; init; }
        public required string TargetName { get; init; }
        public DateTime GrantedAt { get; init; }
        public DateTime? ExpiresAt { get; init; }
    }
}

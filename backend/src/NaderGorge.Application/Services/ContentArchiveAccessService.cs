using System.Linq.Expressions;
using Microsoft.EntityFrameworkCore;
using NaderGorge.Domain.Entities;
using NaderGorge.Domain.Enums;
using NaderGorge.Domain.Interfaces;

namespace NaderGorge.Application.Services;

public sealed class ContentArchiveAccessService(IAppDbContext db) : IContentArchiveAccessService
{
    private readonly LessonSubscriberCutoffPolicy _subscriberCutoffs = new(db);

    public async Task<bool> CanViewAsync(
        Guid userId,
        ContentArchiveTargetType targetType,
        Guid targetId,
        CancellationToken cancellationToken = default)
    {
        if (targetType == ContentArchiveTargetType.Video)
        {
            var viewableVideoIds = await GetViewableLessonVideoIdsAsync(
                userId,
                [targetId],
                cancellationToken);
            return viewableVideoIds.Contains(targetId);
        }

        if (await IsPrivilegedAsync(userId, cancellationToken)) return true;

        var path = await ArchivePathAsync(targetType, targetId, cancellationToken);
        if (path is null || path.Modes.Contains(ContentArchiveMode.HiddenFromEveryone)) return false;
        if (!path.Modes.Contains(ContentArchiveMode.ActiveSubscribersOnly)) return true;

        return await HasActiveGrantAsync(userId, path, cancellationToken);
    }

    public async Task<IReadOnlySet<Guid>> GetViewableLessonVideoIdsAsync(
        Guid userId,
        IReadOnlyCollection<Guid> lessonVideoIds,
        CancellationToken cancellationToken = default)
    {
        var distinctVideoIds = lessonVideoIds.Distinct().ToArray();
        if (distinctVideoIds.Length == 0)
            return new HashSet<Guid>();
        if (await IsPrivilegedAsync(userId, cancellationToken))
            return distinctVideoIds.ToHashSet();

        var paths = await db.LessonVideos
            .AsNoTracking()
            .Where(video => distinctVideoIds.Contains(video.Id))
            .Select(video => new LessonVideoArchivePath(
                video.Lesson.ContentSection.Term.PackageId,
                video.Lesson.ContentSection.TermId,
                video.Lesson.ContentSectionId,
                video.LessonId,
                video.Id,
                video.VideoTypeId,
                video.Lesson.ContentSection.Term.Package.ArchiveMode,
                video.Lesson.ContentSection.Term.ArchiveMode,
                video.Lesson.ContentSection.ArchiveMode,
                video.Lesson.ArchiveMode,
                video.ArchiveMode,
                db.PlatformSettings.Where(setting => setting.Key == "LessonSubscriberCutoff:" + video.LessonId.ToString().ToLower())
                    .Select(setting => setting.Value).FirstOrDefault()))
            .ToListAsync(cancellationToken);

        var viewableVideoIds = paths
            .Where(path => !path.Modes.Contains(ContentArchiveMode.HiddenFromEveryone)
                           && !path.Modes.Contains(ContentArchiveMode.ActiveSubscribersOnly))
            .Select(path => path.VideoId)
            .ToHashSet();
        var subscriberOnlyPaths = paths
            .Where(path => !path.Modes.Contains(ContentArchiveMode.HiddenFromEveryone)
                           && path.Modes.Contains(ContentArchiveMode.ActiveSubscribersOnly))
            .ToList();
        if (subscriberOnlyPaths.Count == 0)
            return viewableVideoIds;

        var now = DateTime.UtcNow;
        var grants = await db.StudentAccessGrants
            .AsNoTracking()
            .Where(grant =>
                grant.UserId == userId
                && grant.IsActive
                && (grant.ExpiresAt == null || grant.ExpiresAt > now)
                && (grant.MaxUses == null || grant.UsesConsumed < grant.MaxUses))
            .ToListAsync(cancellationToken);
        foreach (var path in subscriberOnlyPaths)
        {
            DateTime? cutoff = path.SubscriberCutoff is null ? null : LessonSubscriberCutoffPolicy.Parse(path.SubscriberCutoff);
            if (grants.Any(grant => GrantsVideoAccess(grant, path)
                && (cutoff is null || grant.GrantedAt <= cutoff)))
                viewableVideoIds.Add(path.VideoId);
        }

        return viewableVideoIds;
    }

    public async Task<IReadOnlySet<Guid>> GetViewableLessonIdsAsync(
        Guid userId,
        IReadOnlyCollection<Guid> lessonIds,
        CancellationToken cancellationToken = default)
    {
        var distinctLessonIds = lessonIds.Distinct().ToArray();
        if (distinctLessonIds.Length == 0)
            return new HashSet<Guid>();
        if (await IsPrivilegedAsync(userId, cancellationToken))
            return distinctLessonIds.ToHashSet();

        var paths = await db.Lessons
            .AsNoTracking()
            .Where(lesson => distinctLessonIds.Contains(lesson.Id))
            .Select(lesson => new LessonArchivePath(
                lesson.ContentSection.Term.PackageId,
                lesson.ContentSection.TermId,
                lesson.ContentSectionId,
                lesson.Id,
                lesson.ContentSection.Term.Package.ArchiveMode,
                lesson.ContentSection.Term.ArchiveMode,
                lesson.ContentSection.ArchiveMode,
                lesson.ArchiveMode,
                db.PlatformSettings.Where(setting => setting.Key == "LessonSubscriberCutoff:" + lesson.Id.ToString().ToLower())
                    .Select(setting => setting.Value).FirstOrDefault()))
            .ToListAsync(cancellationToken);

        var viewableLessonIds = paths
            .Where(path => !path.Modes.Contains(ContentArchiveMode.HiddenFromEveryone)
                           && !path.Modes.Contains(ContentArchiveMode.ActiveSubscribersOnly))
            .Select(path => path.LessonId)
            .ToHashSet();
        var subscriberOnlyPaths = paths
            .Where(path => !path.Modes.Contains(ContentArchiveMode.HiddenFromEveryone)
                           && path.Modes.Contains(ContentArchiveMode.ActiveSubscribersOnly))
            .ToList();
        if (subscriberOnlyPaths.Count == 0)
            return viewableLessonIds;

        var now = DateTime.UtcNow;
        var grants = await db.StudentAccessGrants
            .AsNoTracking()
            .Where(grant =>
                grant.UserId == userId
                && grant.IsActive
                && (grant.ExpiresAt == null || grant.ExpiresAt > now)
                && (grant.MaxUses == null || grant.UsesConsumed < grant.MaxUses))
            .ToListAsync(cancellationToken);
        foreach (var path in subscriberOnlyPaths)
        {
            DateTime? cutoff = path.SubscriberCutoff is null ? null : LessonSubscriberCutoffPolicy.Parse(path.SubscriberCutoff);
            if (grants.Any(grant => GrantsLessonAccess(grant, path)
                && (cutoff is null || grant.GrantedAt <= cutoff)))
                viewableLessonIds.Add(path.LessonId);
        }

        return viewableLessonIds;
    }

    public async Task<IReadOnlySet<Guid>> GetViewableAssessmentIdsAsync(
        Guid userId, ContentArchiveTargetType targetType, IReadOnlyCollection<Guid> targetIds,
        CancellationToken cancellationToken = default)
    {
        var ids = targetIds.Distinct().ToArray();
        if (ids.Length == 0) return new HashSet<Guid>();
        if (await IsPrivilegedAsync(userId, cancellationToken)) return ids.ToHashSet();
        var paths = targetType switch
        {
            ContentArchiveTargetType.Exam => await ExamPathsAsync(ids, cancellationToken),
            ContentArchiveTargetType.Homework => await HomeworkPathsAsync(ids, cancellationToken),
            _ => throw new ArgumentOutOfRangeException(nameof(targetType))
        };
        var viewableIds = paths.Where(pair => !pair.Value.Modes.Contains(ContentArchiveMode.HiddenFromEveryone) &&
                !pair.Value.Modes.Contains(ContentArchiveMode.ActiveSubscribersOnly))
            .Select(pair => pair.Key).ToHashSet();
        var subscriberPaths = paths.Where(pair =>
            !pair.Value.Modes.Contains(ContentArchiveMode.HiddenFromEveryone) &&
            pair.Value.Modes.Contains(ContentArchiveMode.ActiveSubscribersOnly)).ToList();
        if (subscriberPaths.Count == 0) return viewableIds;

        var now = DateTime.UtcNow;
        var grants = await db.StudentAccessGrants.AsNoTracking()
            .Where(grant => grant.UserId == userId && grant.IsActive &&
                (grant.ExpiresAt == null || grant.ExpiresAt > now) &&
                (grant.MaxUses == null || grant.UsesConsumed < grant.MaxUses))
            .Include(grant => grant.PublicExamProduct)
            .ToListAsync(cancellationToken);
        var cutoffs = await _subscriberCutoffs.ReadAsync(subscriberPaths
            .Where(pair => pair.Value.LessonId.HasValue).Select(pair => pair.Value.LessonId!.Value), cancellationToken);
        foreach (var pair in subscriberPaths)
        {
            var grantsAccess = GrantsPathAccess(pair.Value).Compile(preferInterpretation: true);
            if (grants.Any(grant => grantsAccess(grant)
                && LessonSubscriberCutoffPolicy.Allows(grant.GrantedAt, pair.Value.LessonId, cutoffs)))
                viewableIds.Add(pair.Key);
        }
        return viewableIds;
    }

    private async Task<Dictionary<Guid, ArchivePath>> HomeworkPathsAsync(Guid[] ids, CancellationToken ct) =>
        await db.Homeworks.AsNoTracking().Where(homework => ids.Contains(homework.Id))
            .Join(db.Lessons, homework => homework.LessonId, lesson => lesson.Id, (homework, lesson) => new
            {
                homework.Id,
                Path = new ArchivePath(lesson.ContentSection.Term.PackageId, lesson.ContentSection.TermId,
                    lesson.ContentSectionId, lesson.Id, null, null, null,
                    new[] { lesson.ContentSection.Term.Package.ArchiveMode, lesson.ContentSection.Term.ArchiveMode,
                        lesson.ContentSection.ArchiveMode, lesson.ArchiveMode, homework.ArchiveMode })
            }).ToDictionaryAsync(row => row.Id, row => row.Path, ct);

    private async Task<Dictionary<Guid, ArchivePath>> ExamPathsAsync(Guid[] ids, CancellationToken ct)
    {
        var exams = await db.Exams.AsNoTracking().Where(exam => ids.Contains(exam.Id))
            .Select(exam => new { exam.Id, exam.ArchiveMode, exam.LessonVideoId }).ToListAsync(ct);
        var lessons = await ExamLessonPathsAsync(ids, ct);
        var videoIds = exams.Where(exam => exam.LessonVideoId != null).Select(exam => exam.LessonVideoId!.Value).ToArray();
        var videos = await ExamVideoPathsAsync(ids, videoIds, ct);
        var paths = new Dictionary<Guid, ArchivePath>();
        foreach (var exam in exams)
        {
            var parent = lessons.FirstOrDefault(path => path.ExamId == exam.Id)
                ?? (exam.LessonVideoId is Guid videoId
                    ? videos.FirstOrDefault(path => path.VideoId == videoId)
                    : videos.FirstOrDefault(path => path.ExamId == exam.Id));
            paths[exam.Id] = parent is null
                ? new ArchivePath(null, null, null, null, null, null, exam.Id, [exam.ArchiveMode])
                : parent with { ExamId = exam.Id, Modes = [..parent.Modes, exam.ArchiveMode] };
        }
        return paths;
    }

    private Task<List<ArchivePath>> ExamLessonPathsAsync(Guid[] ids, CancellationToken ct) =>
        db.Lessons.AsNoTracking()
            .Where(lesson => lesson.ExamId != null && ids.Contains(lesson.ExamId.Value))
            .Select(lesson => new ArchivePath(lesson.ContentSection.Term.PackageId, lesson.ContentSection.TermId,
                lesson.ContentSectionId, lesson.Id, null, null, lesson.ExamId,
                new[] { lesson.ContentSection.Term.Package.ArchiveMode, lesson.ContentSection.Term.ArchiveMode,
                    lesson.ContentSection.ArchiveMode, lesson.ArchiveMode })).ToListAsync(ct);

    private Task<List<ArchivePath>> ExamVideoPathsAsync(Guid[] ids, Guid[] videoIds, CancellationToken ct) =>
        db.LessonVideos.AsNoTracking()
            .Where(video => videoIds.Contains(video.Id) || (video.ExamId != null && ids.Contains(video.ExamId.Value)))
            .Select(video => new ArchivePath(video.Lesson.ContentSection.Term.PackageId, video.Lesson.ContentSection.TermId,
                video.Lesson.ContentSectionId, video.LessonId, video.Id, video.VideoTypeId, video.ExamId,
                new[] { video.Lesson.ContentSection.Term.Package.ArchiveMode, video.Lesson.ContentSection.Term.ArchiveMode,
                    video.Lesson.ContentSection.ArchiveMode, video.Lesson.ArchiveMode, video.ArchiveMode })).ToListAsync(ct);

    private static Expression<Func<StudentAccessGrant, bool>> GrantsPathAccess(ArchivePath path) => grant =>
        (path.LessonId != null && grant.GrantType == CodeType.Lesson && grant.LessonId == path.LessonId) ||
        (path.SectionId != null && grant.GrantType == CodeType.Month && grant.ContentSectionId == path.SectionId) ||
        (path.TermId != null && grant.GrantType == CodeType.Term && grant.TermId == path.TermId) ||
        (path.PackageId != null && grant.GrantType == CodeType.Package && grant.PackageId == path.PackageId) ||
        (path.VideoId != null && grant.GrantType == CodeType.Video && grant.LessonVideoId == path.VideoId) ||
        (path.VideoTypeId != null && grant.GrantType == CodeType.Video && grant.VideoTypeId == path.VideoTypeId &&
            (grant.LessonId == null || grant.LessonId == path.LessonId) &&
            (grant.ContentSectionId == null || grant.ContentSectionId == path.SectionId) &&
            (grant.TermId == null || grant.TermId == path.TermId) &&
            (grant.PackageId == null || grant.PackageId == path.PackageId)) ||
        (path.ExamId != null && grant.GrantType == CodeType.Exam &&
            (grant.ExamId == path.ExamId || (grant.PublicExamProduct != null && grant.PublicExamProduct.ExamId == path.ExamId)));

    public async Task<bool> CanAcquireAsync(
        ContentArchiveTargetType targetType,
        Guid targetId,
        CancellationToken cancellationToken = default)
    {
        var path = await ArchivePathAsync(targetType, targetId, cancellationToken);
        return path is not null && path.Modes.All(mode => mode == ContentArchiveMode.None);
    }

    private async Task<bool> IsPrivilegedAsync(Guid userId, CancellationToken cancellationToken) =>
        await db.UserRoles
            .Where(userRole => userRole.UserId == userId)
            .AnyAsync(userRole => userRole.Role.Type != RoleType.Student, cancellationToken);

    private Task<ArchivePath?> ArchivePathAsync(
        ContentArchiveTargetType targetType,
        Guid targetId,
        CancellationToken cancellationToken) => targetType switch
    {
        ContentArchiveTargetType.Package => PackagePathAsync(targetId, cancellationToken),
        ContentArchiveTargetType.Term => TermPathAsync(targetId, cancellationToken),
        ContentArchiveTargetType.Section => SectionPathAsync(targetId, cancellationToken),
        ContentArchiveTargetType.Lesson => LessonPathAsync(targetId, cancellationToken),
        ContentArchiveTargetType.Video => VideoPathAsync(targetId, cancellationToken),
        ContentArchiveTargetType.Resource => ResourcePathAsync(targetId, cancellationToken),
        ContentArchiveTargetType.Exam => ExamPathAsync(targetId, cancellationToken),
        ContentArchiveTargetType.Homework => HomeworkPathAsync(targetId, cancellationToken),
        _ => Task.FromResult<ArchivePath?>(null)
    };

    private async Task<ArchivePath?> PackagePathAsync(Guid id, CancellationToken ct) =>
        await db.Packages.Where(package => package.Id == id)
            .Select(package => new ArchivePath(package.Id, null, null, null, null, null, null, new[] { package.ArchiveMode }))
            .FirstOrDefaultAsync(ct);

    private async Task<ArchivePath?> TermPathAsync(Guid id, CancellationToken ct) =>
        await db.Terms.Where(term => term.Id == id)
            .Select(term => new ArchivePath(term.PackageId, term.Id, null, null, null, null, null,
                new[] { term.Package.ArchiveMode, term.ArchiveMode }))
            .FirstOrDefaultAsync(ct);

    private async Task<ArchivePath?> SectionPathAsync(Guid id, CancellationToken ct) =>
        await db.ContentSections.Where(section => section.Id == id)
            .Select(section => new ArchivePath(section.Term.PackageId, section.TermId, section.Id, null, null, null, null,
                new[] { section.Term.Package.ArchiveMode, section.Term.ArchiveMode, section.ArchiveMode }))
            .FirstOrDefaultAsync(ct);

    private async Task<ArchivePath?> LessonPathAsync(Guid id, CancellationToken ct) =>
        await db.Lessons.Where(lesson => lesson.Id == id)
            .Select(lesson => new ArchivePath(lesson.ContentSection.Term.PackageId, lesson.ContentSection.TermId,
                lesson.ContentSectionId, lesson.Id, null, null, null,
                new[] { lesson.ContentSection.Term.Package.ArchiveMode, lesson.ContentSection.Term.ArchiveMode,
                    lesson.ContentSection.ArchiveMode, lesson.ArchiveMode }))
            .FirstOrDefaultAsync(ct);

    private async Task<ArchivePath?> VideoPathAsync(Guid id, CancellationToken ct) =>
        await db.LessonVideos.Where(video => video.Id == id)
            .Select(video => new ArchivePath(video.Lesson.ContentSection.Term.PackageId, video.Lesson.ContentSection.TermId,
                video.Lesson.ContentSectionId, video.LessonId, video.Id, video.VideoTypeId, null,
                new[] { video.Lesson.ContentSection.Term.Package.ArchiveMode, video.Lesson.ContentSection.Term.ArchiveMode,
                    video.Lesson.ContentSection.ArchiveMode, video.Lesson.ArchiveMode, video.ArchiveMode }))
            .FirstOrDefaultAsync(ct);

    private async Task<ArchivePath?> ResourcePathAsync(Guid id, CancellationToken ct) =>
        await db.LessonResources.Where(resource => resource.Id == id)
            .Select(resource => new ArchivePath(resource.Lesson.ContentSection.Term.PackageId, resource.Lesson.ContentSection.TermId,
                resource.Lesson.ContentSectionId, resource.LessonId, null, null, null,
                new[] { resource.Lesson.ContentSection.Term.Package.ArchiveMode, resource.Lesson.ContentSection.Term.ArchiveMode,
                    resource.Lesson.ContentSection.ArchiveMode, resource.Lesson.ArchiveMode, resource.ArchiveMode }))
            .FirstOrDefaultAsync(ct);

    private async Task<ArchivePath?> HomeworkPathAsync(Guid id, CancellationToken ct) =>
        await db.Homeworks.Where(homework => homework.Id == id)
            .Join(db.Lessons, homework => homework.LessonId, lesson => lesson.Id, (homework, lesson) => new { homework, lesson })
            .Select(row => new ArchivePath(row.lesson.ContentSection.Term.PackageId, row.lesson.ContentSection.TermId,
                row.lesson.ContentSectionId, row.lesson.Id, null, null, null,
                new[] { row.lesson.ContentSection.Term.Package.ArchiveMode, row.lesson.ContentSection.Term.ArchiveMode,
                    row.lesson.ContentSection.ArchiveMode, row.lesson.ArchiveMode, row.homework.ArchiveMode }))
            .FirstOrDefaultAsync(ct);

    private async Task<ArchivePath?> ExamPathAsync(Guid id, CancellationToken ct)
    {
        var exam = await db.Exams.Where(candidate => candidate.Id == id)
            .Select(candidate => new { candidate.ArchiveMode, candidate.LessonVideoId })
            .FirstOrDefaultAsync(ct);
        if (exam is null) return null;

        var linkedLesson = await db.Lessons.Where(lesson => lesson.ExamId == id)
            .Select(lesson => new ArchivePath(lesson.ContentSection.Term.PackageId, lesson.ContentSection.TermId,
                lesson.ContentSectionId, lesson.Id, null, null, id,
                new[] { lesson.ContentSection.Term.Package.ArchiveMode, lesson.ContentSection.Term.ArchiveMode,
                    lesson.ContentSection.ArchiveMode, lesson.ArchiveMode, exam.ArchiveMode }))
            .FirstOrDefaultAsync(ct);
        if (linkedLesson is not null) return linkedLesson;

        var linkedVideoId = exam.LessonVideoId ?? await db.LessonVideos
            .Where(video => video.ExamId == id)
            .Select(video => (Guid?)video.Id)
            .FirstOrDefaultAsync(ct);
        var linkedVideo = await db.LessonVideos.Where(video => video.Id == linkedVideoId)
            .Select(video => new ArchivePath(video.Lesson.ContentSection.Term.PackageId, video.Lesson.ContentSection.TermId,
                video.Lesson.ContentSectionId, video.LessonId, video.Id, video.VideoTypeId, id,
                new[] { video.Lesson.ContentSection.Term.Package.ArchiveMode, video.Lesson.ContentSection.Term.ArchiveMode,
                    video.Lesson.ContentSection.ArchiveMode, video.Lesson.ArchiveMode, video.ArchiveMode,
                    exam.ArchiveMode }))
            .FirstOrDefaultAsync(ct);
        if (linkedVideo is not null) return linkedVideo;

        return new ArchivePath(null, null, null, null, null, null, id, new[] { exam.ArchiveMode });
    }

    private async Task<bool> HasActiveGrantAsync(Guid userId, ArchivePath path, CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        var cutoffs = await _subscriberCutoffs.ReadAsync(path.LessonId is Guid lessonId ? [lessonId] : [], ct);
        var grants = db.StudentAccessGrants.Where(grant =>
            grant.UserId == userId && grant.IsActive &&
            (grant.ExpiresAt == null || grant.ExpiresAt > now) &&
            (grant.MaxUses == null || grant.UsesConsumed < grant.MaxUses));
        if (path.LessonId is Guid id && cutoffs.TryGetValue(id, out var cutoff))
            grants = grants.Where(grant => grant.GrantedAt <= cutoff);
        return await grants.AnyAsync(GrantsPathAccess(path), ct);
    }

    private static bool GrantsVideoAccess(
        StudentAccessGrant grant,
        LessonVideoArchivePath path) =>
        (grant.GrantType == CodeType.Lesson && grant.LessonId == path.LessonId)
        || (grant.GrantType == CodeType.Month && grant.ContentSectionId == path.SectionId)
        || (grant.GrantType == CodeType.Term && grant.TermId == path.TermId)
        || (grant.GrantType == CodeType.Package && grant.PackageId == path.PackageId)
        || (grant.GrantType == CodeType.Video && grant.LessonVideoId == path.VideoId)
        || (grant.GrantType == CodeType.Video
            && grant.VideoTypeId == path.VideoTypeId
            && (grant.LessonId == null || grant.LessonId == path.LessonId)
            && (grant.ContentSectionId == null || grant.ContentSectionId == path.SectionId)
            && (grant.TermId == null || grant.TermId == path.TermId)
            && (grant.PackageId == null || grant.PackageId == path.PackageId));

    private static bool GrantsLessonAccess(
        StudentAccessGrant grant,
        LessonArchivePath path) =>
        (grant.GrantType == CodeType.Lesson && grant.LessonId == path.LessonId)
        || (grant.GrantType == CodeType.Month && grant.ContentSectionId == path.SectionId)
        || (grant.GrantType == CodeType.Term && grant.TermId == path.TermId)
        || (grant.GrantType == CodeType.Package && grant.PackageId == path.PackageId);

    private sealed record ArchivePath(
        Guid? PackageId,
        Guid? TermId,
        Guid? SectionId,
        Guid? LessonId,
        Guid? VideoId,
        Guid? VideoTypeId,
        Guid? ExamId,
        IReadOnlyList<ContentArchiveMode> Modes);

    private sealed record LessonVideoArchivePath(
        Guid PackageId,
        Guid TermId,
        Guid SectionId,
        Guid LessonId,
        Guid VideoId,
        Guid VideoTypeId,
        ContentArchiveMode PackageMode,
        ContentArchiveMode TermMode,
        ContentArchiveMode SectionMode,
        ContentArchiveMode LessonMode,
        ContentArchiveMode VideoMode,
        string? SubscriberCutoff)
    {
        public IReadOnlyList<ContentArchiveMode> Modes =>
            [PackageMode, TermMode, SectionMode, LessonMode, VideoMode];
    }

    private sealed record LessonArchivePath(
        Guid PackageId,
        Guid TermId,
        Guid SectionId,
        Guid LessonId,
        ContentArchiveMode PackageMode,
        ContentArchiveMode TermMode,
        ContentArchiveMode SectionMode,
        ContentArchiveMode LessonMode,
        string? SubscriberCutoff)
    {
        public IReadOnlyList<ContentArchiveMode> Modes =>
            [PackageMode, TermMode, SectionMode, LessonMode];
    }
}

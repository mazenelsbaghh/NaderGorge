using Microsoft.EntityFrameworkCore;
using NaderGorge.Domain.Entities;
using NaderGorge.Domain.Entities.Homework;
using NaderGorge.Domain.Enums;
using NaderGorge.Domain.Interfaces;

namespace NaderGorge.Application.Features.Student.Queries;

internal sealed record MistakeExamLesson(Guid ExamId, Guid Id, string Title, Guid PackageId, string PackageName);

// The list and practice exam must agree on the student's content, including both video links.
internal sealed class MistakeScope(IAppDbContext db, IAcademicScopeService academicScope,
    IAccessCheckService access, IContentArchiveAccessService archiveAccess,
    Guid userId, Guid? teacherId, Guid? termId)
{
    public IQueryable<Lesson> Lessons => db.Lessons.Where(l =>
        (teacherId == null || l.ContentSection.Term.Package.TeacherId == teacherId)
        && (termId == null || (l.ContentSection.TermId == termId && !l.ContentSection.Term.IsSystemContainer)));

    public async Task<(List<Guid> Ids, List<MistakeExamLesson> Lessons)> ExamsAsync(CancellationToken ct)
    {
        var mistakeExamIds = await db.StudentAnswers
            .AsNoTracking()
            .Where(sa => sa.Attempt.UserId == userId && !sa.IsCorrect && !sa.IsExcludedFromScore
                && sa.Attempt.Exam.ShowAnswersToStudents
                && (teacherId == null || sa.Attempt.Exam.CreatedByTeacherId == teacherId))
            .Select(sa => sa.Attempt.ExamId)
            .Distinct()
            .ToListAsync(ct);

        var eligibleMistakeExamIds = new List<Guid>();
        foreach (var id in mistakeExamIds)
            if (await academicScope.IsOwnerEligibleForStudentAsync(StudentFacingScopeOwnerType.Exam, id, userId, ct))
                eligibleMistakeExamIds.Add(id);

        var links = db.Lessons.Where(l => l.ExamId.HasValue && eligibleMistakeExamIds.Contains(l.ExamId.Value))
            .Select(l => new { ExamId = l.ExamId!.Value, LessonId = l.Id })
            .Concat(db.LessonVideos.Where(v => v.ExamId.HasValue && eligibleMistakeExamIds.Contains(v.ExamId.Value))
                .Select(v => new { ExamId = v.ExamId!.Value, v.LessonId }))
            .Concat(db.Exams.Where(e => e.LessonVideoId.HasValue && eligibleMistakeExamIds.Contains(e.Id))
                .Select(e => new { ExamId = e.Id, e.LessonVideo!.LessonId }));
        var examLessons = await (from link in links
            join lesson in Lessons on link.LessonId equals lesson.Id
            let term = lesson.ContentSection.Term
            select new MistakeExamLesson(link.ExamId, lesson.Id, lesson.Title, term.PackageId, term.Package.Name))
            .ToListAsync(ct);
        if (termId.HasValue)
            eligibleMistakeExamIds = examLessons.Select(l => l.ExamId).Distinct().ToList();
        return (eligibleMistakeExamIds, examLessons);
    }

    public async Task<List<HomeworkSubmission>> ReviewableHomeworkAsync(
        IReadOnlyCollection<Guid> lessonIds, CancellationToken ct)
    {
        var accessibleLessonIds = await access.GetAccessibleLessonIdsAsync(userId, lessonIds, ct);
        var submissions = await db.HomeworkSubmissions.AsNoTracking()
            .Where(submission => submission.StudentId == userId && submission.Status == SubmissionStatus.Graded
                && accessibleLessonIds.Contains(submission.Homework.LessonId) && submission.Homework.IsActive
                && submission.Homework.ShowAnswersToStudents)
            .Include(submission => submission.Answers)
            .Include(submission => submission.Homework).ThenInclude(homework => homework.Questions)
            .OrderByDescending(submission => submission.SubmittedAt).ThenBy(submission => submission.Id)
            .ToListAsync(ct);
        var visible = await archiveAccess.GetViewableAssessmentIdsAsync(userId, ContentArchiveTargetType.Homework,
            submissions.Select(s => s.HomeworkId).Distinct().ToArray(), ct);
        return submissions.Where(s => visible.Contains(s.HomeworkId)).ToList();
    }
}

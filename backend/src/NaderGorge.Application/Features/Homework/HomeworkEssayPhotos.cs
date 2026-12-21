using System.Data;
using Microsoft.EntityFrameworkCore;
using NaderGorge.Application.Common;
using NaderGorge.Application.Features.Assessments;
using NaderGorge.Application.Features.Exams;
using NaderGorge.Application.Features.Homework.Commands;
using NaderGorge.Domain.Entities.Homework;
using NaderGorge.Domain.Enums;
using NaderGorge.Domain.Interfaces;

namespace NaderGorge.Application.Features.Homework;

public static class HomeworkEssayPhotos
{
    private static bool Allows(AssessmentDefinitionSnapshot definition, Guid questionId, Guid? revisionId)
    {
        if (definition.EffectiveEssayGradingMode != ExamEssayGradingMode.ManualWithPhoto
            || !definition.Questions.Any(q => q.Id == questionId && q.Type == (int)QuestionType.Essay))
            return false;
        if (definition.Revision?.RequiresCompletion != true) return revisionId is null;
        return revisionId.HasValue && definition.RevisionId == revisionId && definition.CompletionStartedAt.HasValue
            && definition.Revision.Answers.Any(a => a.QuestionId == questionId && a.RequiresCompletion && !a.Excluded);
    }

    internal static async Task LockAsync(IAppDbContext db, Guid submissionId, CancellationToken ct)
    {
        if (db is DbContext context && context.Database.ProviderName == "Npgsql.EntityFrameworkCore.PostgreSQL")
            await context.Database.ExecuteSqlInterpolatedAsync(
                $"SELECT \"Id\" FROM homework_submissions WHERE \"Id\" = {submissionId} FOR UPDATE", ct);
    }

    public static async Task<ApiResponse<Guid>> UploadAsync(IAppDbContext db, Guid homeworkId,
        Guid submissionId, Guid studentId, Guid questionId, Guid? revisionId,
        Func<CancellationToken, Task<byte[]?>> readJpeg, CancellationToken ct)
    {
        async Task<bool> CanUpload()
        {
            var attempt = await db.HomeworkSubmissions.AsNoTracking()
                .Where(s => s.Id == submissionId && s.StudentId == studentId && s.HomeworkId == homeworkId
                    && s.Status == SubmissionStatus.InProgress && s.Homework.IsActive)
                .Select(s => new { s.DefinitionSnapshotJson, s.StartedAt }).SingleOrDefaultAsync(ct);
            if (attempt?.DefinitionSnapshotJson is null) return false;
            var definition = AssessmentDefinitionSnapshot.Read(attempt.DefinitionSnapshotJson, "homework", homeworkId);
            return Allows(definition, questionId, revisionId) && (definition.DurationMinutes is not int minutes
                || DateTime.UtcNow <= attempt.StartedAt.AddMinutes(minutes).AddSeconds(60));
        }

        if (!await CanUpload()) return ApiResponse<Guid>.Fail(ExamEssayPhotos.InvalidMessage);
        var jpeg = await readJpeg(ct);
        if (jpeg is not { Length: > 0 and <= ExamEssayPhotos.MaxBytes })
            return ApiResponse<Guid>.Fail("تعذر قراءة الصورة. جرّب صورة أوضح بصيغة JPG أو PNG أو WebP.");

        await using var transaction = await db.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        await LockAsync(db, submissionId, ct);
        if (!await CanUpload()) return ApiResponse<Guid>.Fail(ExamEssayPhotos.InvalidMessage);
        var revision = revisionId ?? Guid.Empty;
        var count = await db.HomeworkEssayPhotos.CountAsync(p => p.SubmissionId == submissionId
            && p.RevisionId == revision && p.QuestionId == questionId, ct);
        if (count >= 8) return ApiResponse<Guid>.Fail("وصلت للحد الأقصى لرفع الصور لهذا السؤال.");
        var photo = new HomeworkEssayPhoto
        {
            SubmissionId = submissionId, QuestionId = questionId, RevisionId = revision, Jpeg = jpeg
        };
        db.HomeworkEssayPhotos.Add(photo);
        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return ApiResponse<Guid>.Ok(photo.Id);
    }

    internal static async Task<bool> ValidAsync(IAppDbContext db, Guid? submissionId,
        AssessmentDefinitionSnapshot definition, SubmitHomeworkCommand request, CancellationToken ct)
    {
        var selected = request.Answers.Where(a => a.PhotoId.HasValue).ToDictionary(a => a.QuestionId, a => a.PhotoId!.Value);
        if (selected.Count == 0) return true;
        if (submissionId is null || selected.Keys.Any(q => !Allows(definition, q, request.RevisionId))) return false;
        var ids = selected.Values.ToArray();
        var revision = request.RevisionId ?? Guid.Empty;
        var uploads = await db.HomeworkEssayPhotos.Where(p => p.SubmissionId == submissionId
                && p.RevisionId == revision && ids.Contains(p.Id))
            .Select(p => new { p.Id, p.QuestionId }).ToListAsync(ct);
        return uploads.Count == selected.Count && uploads.All(p => selected.GetValueOrDefault(p.QuestionId) == p.Id);
    }

    internal static async Task RemoveUnusedAsync(IAppDbContext db, Guid submissionId, CancellationToken ct)
    {
        var unused = db.HomeworkEssayPhotos.Where(p => p.SubmissionId == submissionId
            && !db.HomeworkAnswers.Any(a => a.PhotoId == p.Id));
        if (db is DbContext context && context.Database.IsRelational())
            await unused.ExecuteDeleteAsync(ct);
        else
        {
            db.HomeworkEssayPhotos.RemoveRange(await unused.ToListAsync(ct));
            await db.SaveChangesAsync(ct);
        }
    }
}

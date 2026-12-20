using System.Data;
using Microsoft.EntityFrameworkCore;
using NaderGorge.Application.Common;
using NaderGorge.Application.Features.Assessments;
using NaderGorge.Application.Features.Exams.Commands;
using NaderGorge.Domain.Entities;
using NaderGorge.Domain.Enums;
using NaderGorge.Domain.Interfaces;

namespace NaderGorge.Application.Features.Exams;

public static class ExamEssayPhotos
{
    public const string InvalidMessage = "الصورة لا تخص سؤالًا مقاليًا يسمح بالتصوير في هذه المحاولة.";
    public const int MaxBytes = 2 * 1024 * 1024;

    private static bool Allows(ExamDraftState state, Guid questionId) =>
        state.Definition.EssayGradingMode == ExamEssayGradingMode.ManualWithPhoto
        && state.EditableQuestions.Any(q => q.Id == questionId && q.Type == (int)QuestionType.Essay);

    public static async Task<ApiResponse<Guid>> UploadAsync(IAppDbContext db, ExamDraftScope scope,
        Guid questionId, Func<CancellationToken, Task<byte[]?>> readJpeg, CancellationToken ct)
    {
        var state = await ExamDraftState.Read(db, scope, ct);
        if (state is null || state.WriteRejection(scope) != null || !Allows(state, questionId))
            return ApiResponse<Guid>.Fail(InvalidMessage);

        var jpeg = await readJpeg(ct);
        if (jpeg is not { Length: > 0 and <= MaxBytes })
            return ApiResponse<Guid>.Fail("تعذر قراءة الصورة. جرّب صورة أوضح بصيغة JPG أو PNG أو WebP.");

        // Decode before taking the attempt lock, then check again in case the exam was submitted.
        await using var transaction = await db.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        await ExamDraftState.Lock(db, scope, ct);
        state = await ExamDraftState.Read(db, scope, ct);
        if (state is null || state.WriteRejection(scope) != null || !Allows(state, questionId))
            return ApiResponse<Guid>.Fail(InvalidMessage);
        var count = await db.ExamEssayPhotos.CountAsync(p => p.AttemptId == scope.AttemptId
            && p.RevisionId == state.RevisionId && p.ExamQuestionId == questionId, ct);
        if (count >= 8) return ApiResponse<Guid>.Fail("وصلت للحد الأقصى لرفع الصور لهذا السؤال.");
        var photo = new ExamEssayPhoto
        {
            AttemptId = scope.AttemptId, RevisionId = state.RevisionId, ExamQuestionId = questionId, Jpeg = jpeg
        };
        db.ExamEssayPhotos.Add(photo);
        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return ApiResponse<Guid>.Ok(photo.Id);
    }

    internal static async Task<bool> ValidAsync(IAppDbContext db, ExamDraftState state,
        Dictionary<Guid, Guid>? photos, CancellationToken ct)
    {
        if (photos is null || photos.Count == 0) return true;
        if (photos.Count > state.Definition.Questions.Length || photos.Keys.Any(id => !Allows(state, id))) return false;
        var ids = photos.Values.ToArray();
        var uploaded = await db.ExamEssayPhotos.Where(p => p.AttemptId == state.Attempt.Id
                && p.RevisionId == state.RevisionId && ids.Contains(p.Id))
            .Select(p => new { p.Id, p.ExamQuestionId }).ToListAsync(ct);
        return uploaded.Count == photos.Count && uploaded.All(p => photos.GetValueOrDefault(p.ExamQuestionId) == p.Id);
    }

    internal static async Task<bool> ValidateSubmissionAsync(IAppDbContext db, StudentExamAttempt attempt,
        AssessmentDefinitionSnapshot definition, List<AnswerSubmissionDto> answers, CancellationToken ct)
    {
        if (!answers.Any(a => a.PhotoId.HasValue)) return true;
        if (answers.Select(a => a.ExamQuestionId).Distinct().Count() != answers.Count) return false;
        var photos = answers.Where(a => a.PhotoId.HasValue).ToDictionary(a => a.ExamQuestionId, a => a.PhotoId!.Value);
        return await ValidAsync(db, new(attempt, definition), photos, ct);
    }

    internal static async Task RemoveUnusedAsync(IAppDbContext db, Guid attemptId, CancellationToken ct)
    {
        var unused = db.ExamEssayPhotos.Where(p => p.AttemptId == attemptId
            && !db.EssaySubmissions.Any(e => e.PhotoId == p.Id));
        if (db is DbContext context && context.Database.IsRelational())
            await unused.ExecuteDeleteAsync(ct);
        else
        {
            db.ExamEssayPhotos.RemoveRange(await unused.ToListAsync(ct));
            await db.SaveChangesAsync(ct);
        }
    }
}

using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using NaderGorge.Application.Features.Assessments;
using NaderGorge.Domain.Interfaces;

namespace NaderGorge.Application.Common;

public static class ExamAccessPolicy
{
    public const string PendingReviewEvaluation = "قيد التصحيح";

    // Access only. A secured pass must not publish a final grade or stop essay grading.
    public static async Task<bool> MeetsPassRequirementAsync(
        IAppDbContext db, Guid userId, Guid examId, CancellationToken ct)
    {
        var attempts = db.StudentExamAttempts.Where(a => a.UserId == userId && a.ExamId == examId);
        if (await attempts.AnyAsync(a => a.IsPassed, ct))
            return true;

        // The assigned questions can have a different scale from today's exam.
        var pending = await attempts
            .Where(a => a.SubmittedAt != null && !a.IsTimeExpired
                && a.Evaluation == PendingReviewEvaluation && a.DefinitionSnapshotJson != null)
            .Select(a => new { a.DefinitionSnapshotJson, a.ScoreAchieved,
                Awarded = a.Answers.Sum(answer => answer.PointsAwarded) })
            .ToListAsync(ct);
        foreach (var attempt in pending)
        {
            try
            {
                var scale = AssessmentAttemptScaleNormalizer.Project(
                    attempt.DefinitionSnapshotJson, examId, attempt.ScoreAchieved, false, false, attempt.Awarded);
                if (scale.Definition.Revision?.RequiresCompletion != true
                    && scale.Definition.TotalScore > 0 && scale.Definition.PassingScore is decimal threshold
                    && threshold >= 0 && scale.ScoreAchieved >= threshold)
                    return true;
            }
            catch (Exception error) when (error is JsonException or InvalidOperationException)
            {
                // Unverifiable historical attempts must wait for a final pass.
            }
        }
        return false;
    }
}

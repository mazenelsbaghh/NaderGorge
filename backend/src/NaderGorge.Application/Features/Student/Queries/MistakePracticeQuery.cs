using MediatR;
using Microsoft.EntityFrameworkCore;
using NaderGorge.Application.Common;
using NaderGorge.Application.Features.Assessments;
using NaderGorge.Domain.Entities;
using NaderGorge.Domain.Enums;
using NaderGorge.Domain.Interfaces;

namespace NaderGorge.Application.Features.Student.Queries;

public sealed record MistakePracticeRequest(int Count = 10, Dictionary<Guid, string?>? Answers = null);
public sealed record MistakePracticeQuery(Guid UserId, Guid? TeacherId, Guid? TermId, MistakePracticeRequest Practice)
    : IRequest<ApiResponse<MistakePracticeDto>>;
public sealed record MistakePracticeQuestion(Guid Id, string Source, string Text, string? ImageUrl,
    string[] Options, string? BaseText, string? CorrectAnswer = null, bool? IsCorrect = null);
public sealed record MistakePracticeDto(List<MistakePracticeQuestion> Questions, int? Score = null);

// Read-only practice. Rebuild the authorized pool on submission so hidden or revoked answers stay private.
public sealed class MistakePracticeQueryHandler(IAppDbContext db, IAcademicScopeService academicScope,
    IAccessCheckService access, IContentArchiveAccessService archiveAccess)
    : IRequestHandler<MistakePracticeQuery, ApiResponse<MistakePracticeDto>>
{
    private sealed record Candidate(MistakePracticeQuestion Question, string Key);

    public async Task<ApiResponse<MistakePracticeDto>> Handle(MistakePracticeQuery request, CancellationToken ct)
    {
        var (count, answers) = request.Practice;
        if (count is < 1 or > 50 || answers?.Count is 0 or > 50)
            return ApiResponse<MistakePracticeDto>.Fail("اختار من سؤال واحد لحد ٥٠ سؤال.");

        var scope = new MistakeScope(db, academicScope, access, archiveAccess,
            request.UserId, request.TeacherId, request.TermId);
        var pool = new Dictionary<Guid, Candidate>();
        await AddExamsAsync(request.UserId, scope, pool, ct);
        await AddHomeworkAsync(request.UserId, scope, pool, ct);
        if (answers is null)
        {
            var questions = pool.Values.Select(c => c.Question).ToArray();
            Random.Shared.Shuffle(questions);
            return ApiResponse<MistakePracticeDto>.Ok(new(questions.Take(count).ToList()));
        }

        var byId = pool.Values.ToDictionary(c => c.Question.Id);
        var graded = new List<MistakePracticeQuestion>();
        foreach (var (id, answer) in answers)
        {
            if (!byId.TryGetValue(id, out var item))
                return ApiResponse<MistakePracticeDto>.Fail("بعض الأسئلة مبقتش متاحة للمراجعة. ابدأ امتحان جديد.");
            graded.Add(item.Question with
            {
                CorrectAnswer = item.Key,
                IsCorrect = string.Equals(answer?.Trim(), item.Key.Trim(), StringComparison.Ordinal)
            });
        }
        return ApiResponse<MistakePracticeDto>.Ok(new(graded, graded.Count(q => q.IsCorrect == true)));
    }

    private async Task AddExamsAsync(Guid userId, MistakeScope scope, Dictionary<Guid, Candidate> pool, CancellationToken ct)
    {
        var (ids, _) = await scope.ExamsAsync(ct);
        var visible = await archiveAccess.GetViewableAssessmentIdsAsync(userId, ContentArchiveTargetType.Exam, ids, ct);
        var attempts = db.StudentExamAttempts.AsNoTracking().Where(a => a.UserId == userId
            && visible.Contains(a.ExamId) && a.SubmittedAt != null && a.DefinitionSnapshotJson != null
            && a.Exam.IsActive && a.Exam.ShowAnswersToStudents);
        var passed = attempts.Where(a => a.IsPassed).Select(a => a.ExamId);
        var missed = await attempts.Where(a => passed.Contains(a.ExamId)
                && a.Answers.Any(s => !s.IsCorrect && !s.IsExcludedFromScore))
            .OrderByDescending(a => a.SubmittedAt).ThenBy(a => a.Id)
            .Select(a => new
            {
                a.ExamId, a.DefinitionSnapshotJson,
                Answers = a.Answers.Where(s => !s.IsCorrect && !s.IsExcludedFromScore)
                    .Select(s => new { s.Id, s.ExamQuestionId }).ToList()
            }).ToListAsync(ct);
        foreach (var attempt in missed)
        {
            var exam = AssessmentDefinitionSnapshot.Read(attempt.DefinitionSnapshotJson!, "exam", attempt.ExamId);
            var questions = exam.Questions.ToDictionary(q => q.Id);
            foreach (var answer in attempt.Answers)
                if (questions.TryGetValue(answer.ExamQuestionId, out var question))
                    Add(pool, answer.Id, exam.Title, question);
        }
    }

    private async Task AddHomeworkAsync(Guid userId, MistakeScope scope, Dictionary<Guid, Candidate> pool, CancellationToken ct)
    {
        var lessonIds = await db.HomeworkSubmissions.Where(s => s.StudentId == userId
                && scope.Lessons.Any(l => l.Id == s.Homework.LessonId))
            .Select(s => s.Homework.LessonId).Distinct().ToListAsync(ct);
        var eligible = await academicScope.GetEligibleLessonIdsForStudentAsync(lessonIds, userId, ct);
        foreach (var submission in await scope.ReviewableHomeworkAsync(eligible, ct))
        {
            var homework = submission.DefinitionSnapshotJson is null
                ? AssessmentDefinitionSnapshot.FromHomework(submission.Homework)
                : AssessmentDefinitionSnapshot.Read(submission.DefinitionSnapshotJson, "homework", submission.HomeworkId);
            var questions = homework.Questions.ToDictionary(q => q.Id);
            foreach (var answer in submission.Answers)
                if (questions.TryGetValue(answer.QuestionId, out var question) && answer.AwardedScore < question.Points)
                    Add(pool, answer.Id, homework.Title, question);
        }
    }

    private static void Add(Dictionary<Guid, Candidate> pool, Guid answerId, string source, AssessmentQuestionSnapshot question)
    {
        if (pool.ContainsKey(question.BankQuestionId)) return;
        string? key;
        string[] options = [];
        string? baseText = null;
        if (question.Type == (int)QuestionType.MCQ)
        {
            options = question.Options.Select(o => o.Text).ToArray();
            if (options.Length < 2 || options.Any(string.IsNullOrWhiteSpace)
                || options.Select(o => o.Trim()).Distinct().Count() != options.Length) return;
            var correct = question.Options.Where(o => question.CorrectAnswerKey is null
                ? o.IsCorrect
                : string.Equals(o.Text.Trim(), question.CorrectAnswerKey.Trim(), StringComparison.OrdinalIgnoreCase)).ToList();
            if (correct.Count != 1) return;
            key = correct[0].Text;
        }
        else if (question.Type == (int)QuestionType.FindTheMistake && question.BaseText is { } text
            && question.MistakeStartIndex is int start && question.MistakeEndIndex is int end
            && start >= 0 && start < end && end <= text.Length)
        {
            baseText = text;
            key = text[start..end];
        }
        else return;

        if (!string.IsNullOrWhiteSpace(key))
            pool.Add(question.BankQuestionId, new(new(answerId, source, question.Text, question.ImageUrl, options, baseText), key));
    }
}

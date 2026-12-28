using Microsoft.EntityFrameworkCore;
using NaderGorge.Domain.Entities;
using NaderGorge.Domain.Enums;
using NaderGorge.Domain.Interfaces;

namespace NaderGorge.Application.Features.Assessments;

internal sealed record ExamQuestionDraw(
    bool IsRandomized, int? DisplayQuestionCount, decimal TotalScore, ExamEssayGradingMode EssayGradingMode)
{
    public const string InvalidMixMessage = "توزيع أسئلة الامتحان ودرجاتها غير مطابق للإعدادات. تواصل مع إدارة الامتحان.";

    public static string MultipleChoiceCountKey(Guid examId) => $"ExamDraw.MultipleChoiceCount.{examId:D}";

    public static Task<PlatformSetting?> SettingAsync(IAppDbContext db, Guid examId, CancellationToken ct)
    {
        var key = MultipleChoiceCountKey(examId);
        return db.PlatformSettings.SingleOrDefaultAsync(setting => setting.Key == key, ct);
    }

    public static async Task<string?> CheckPoolAsync(IAppDbContext db, Guid examId, CancellationToken ct,
        Guid? removeId = null, IEnumerable<ExamDrawQuestion>? added = null, bool activating = false)
    {
        var setting = await SettingAsync(db, examId, ct);
        if (setting is null) return null;
        var exam = await db.Exams.SingleAsync(e => e.Id == examId, ct);
        if (!activating && !exam.IsActive) return null;
        var pool = await db.ExamQuestions.Where(q => q.ExamId == examId && !q.IsRetired && q.Id != removeId)
            .Select(q => new ExamDrawQuestion(q.Question.Type, q.Points)).ToListAsync(ct);
        if (added is not null) pool.AddRange(added);
        var mix = ExamQuestionMix.Parse(setting.Value, pool.Count(q => q.Type == QuestionType.Essay));
        if (mix is null) return InvalidMixMessage;
        return new ExamQuestionDraw(exam.IsRandomized, exam.DisplayQuestionCount, exam.TotalScore, exam.EssayGradingMode)
            .Validate(mix, pool);
    }

    public static void SaveSetting(IAppDbContext db, Guid examId, PlatformSetting? setting, ExamQuestionMix? mix)
    {
        if (mix is null)
        {
            if (setting is not null) db.PlatformSettings.Remove(setting);
            return;
        }
        if (setting is null)
        {
            db.PlatformSettings.Add(new PlatformSetting { Key = MultipleChoiceCountKey(examId), Value = mix.Value });
            return;
        }
        if (setting.Value == mix.Value) return;
        setting.Value = mix.Value;
        setting.UpdatedAt = DateTime.UtcNow;
    }

    public Task<string?> ReadMultipleChoiceCountAsync(IAppDbContext db, Guid examId, CancellationToken ct)
    {
        if (!IsRandomized)
            return Task.FromResult<string?>(null);

        var key = MultipleChoiceCountKey(examId);
        return db.PlatformSettings.AsNoTracking().Where(setting => setting.Key == key)
            .Select(setting => (string?)setting.Value).SingleOrDefaultAsync(ct);
    }

    public ExamQuestionMix? ResolveMix(string configuredCount, IReadOnlyCollection<ExamDrawQuestion> pool)
    {
        var mix = ExamQuestionMix.Parse(configuredCount, pool.Count(question => question.Type == QuestionType.Essay));
        return mix is not null && Validate(mix, pool) is null ? mix : null;
    }

    public string? Validate(ExamQuestionMix mix, IReadOnlyCollection<ExamDrawQuestion> pool, bool allowEmpty = false)
    {
        if (!IsRandomized || mix.MultipleChoice is < 0 or > 500 || mix.Essay is < 0 or > 500 ||
            mix.MultipleChoice + mix.Essay is < 1 or > 500 || mix.MultipleChoice + mix.Essay != DisplayQuestionCount)
            return "فعّل السحب العشوائي وتأكد أن مجموع الاختياري والمقالي يساوي عدد الأسئلة المعروضة من ١ إلى ٥٠٠.";
        if (EssayGradingMode == ExamEssayGradingMode.ModelAnswerOnly)
            return "اختر طريقة تصحيح تمنح درجات للمقالي أو أوقف توزيع الأسئلة حسب النوع.";
        if (allowEmpty && pool.Count == 0) return null;
        var choicePoints = pool.Where(question => question.Type == QuestionType.MCQ).Select(question => question.Points).ToArray();
        var essayPoints = pool.Where(question => question.Type == QuestionType.Essay).Select(question => question.Points).ToArray();
        if (choicePoints.Length + essayPoints.Length != pool.Count)
            return "توزيع الأسئلة حسب النوع يدعم الاختياري والمقالي فقط.";
        if (mix.MultipleChoice > choicePoints.Length || mix.Essay > essayPoints.Length)
            return $"عدد الأسئلة غير كافٍ. المتاح {choicePoints.Length} اختياري و{essayPoints.Length} مقالي.";
        if (!ValidPoints(choicePoints, mix.MultipleChoice) || !ValidPoints(essayPoints, mix.Essay))
            return "حدد درجات موجبة ووحّد درجة أسئلة النوع الذي تسحب منه جزءًا عشوائيًا.";
        var score = choicePoints.Take(mix.MultipleChoice).Sum() + essayPoints.Take(mix.Essay).Sum();
        return score == TotalScore ? null : $"مجموع درجات الأسئلة المسحوبة {score} ويجب أن يساوي الدرجة النهائية {TotalScore}.";
    }

    private static bool ValidPoints(decimal[] points, int count) =>
        count == 0 || points.All(p => p > 0 && (count == points.Length || p == points[0]));
}

public sealed record ExamQuestionMix(int MultipleChoice, int Essay)
{
    internal string Value => $"{MultipleChoice}:{Essay}";

    internal static ExamQuestionMix? Parse(string? value, int availableEssays)
    {
        // Older exams store only the choice count and include every essay.
        if (value is null) return null;
        var parts = value.Split(':', 2);
        if (!int.TryParse(parts[0], out var choices)) return null;
        if (parts.Length == 1) return choices > 0 ? new(choices, availableEssays) : null;
        return int.TryParse(parts[1], out var essays) ? new(choices, essays) : null;
    }

    internal List<ExamQuestion> Sample(IEnumerable<ExamQuestion> pool, Random random)
    {
        var choices = pool.Where(question => question.Question.Type == QuestionType.MCQ).ToArray();
        var essays = pool.Where(question => question.Question.Type == QuestionType.Essay).ToArray();
        random.Shuffle(choices.AsSpan());
        if (Essay < essays.Length)
            random.Shuffle(essays.AsSpan());
        return choices.Take(MultipleChoice).Concat(essays.Take(Essay)).ToList();
    }
}

internal sealed record ExamDrawQuestion(QuestionType Type, decimal Points);

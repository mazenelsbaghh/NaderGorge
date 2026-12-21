namespace NaderGorge.Domain.Entities.Homework;

public sealed class HomeworkEssayPhoto
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid SubmissionId { get; set; }
    public Guid RevisionId { get; set; }
    public Guid QuestionId { get; set; }
    public byte[] Jpeg { get; set; } = [];
}

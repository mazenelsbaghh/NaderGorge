namespace NaderGorge.Domain.Entities;

// Kept out of the answer and draft rows so ordinary exam reads never load image bytes.
public sealed class ExamEssayPhoto
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid AttemptId { get; set; }
    public Guid RevisionId { get; set; }
    public Guid ExamQuestionId { get; set; }
    public byte[] Jpeg { get; set; } = [];
}

using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using NaderGorge.API.Extensions;
using NaderGorge.Application.Features.Exams;
using NaderGorge.Application.Features.Homework;
using NaderGorge.Domain.Interfaces;
using SixLabors.ImageSharp;
using SixLabors.ImageSharp.Formats;
using SixLabors.ImageSharp.Formats.Jpeg;
using SixLabors.ImageSharp.Formats.Png;
using SixLabors.ImageSharp.Formats.Webp;
using SixLabors.ImageSharp.Processing;

namespace NaderGorge.API.Controllers;

[ApiController, Authorize, Route("api/exams")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public class ExamPhotosController(IAppDbContext db) : ControllerBase
{
    private static readonly SixLabors.ImageSharp.Configuration PhotoFormats = new(
        new JpegConfigurationModule(), new PngConfigurationModule(), new WebpConfigurationModule());

    [HttpPost("{examId:guid}/attempts/{attemptId:guid}/questions/{questionId:guid}/photo")]
    [RequestSizeLimit(11 * 1024 * 1024)]
    public async Task<IActionResult> Upload(Guid examId, Guid attemptId, Guid questionId,
        [FromQuery] Guid? revisionId, IFormFile file, CancellationToken ct)
    {
        if (file.Length is <= 0 or > 10 * 1024 * 1024)
            return BadRequest(new { message = "اختر صورة لا يزيد حجمها عن ١٠ ميجابايت." });
        var result = await ExamEssayPhotos.UploadAsync(db, new(examId, attemptId, User.RequireUserId(), revisionId),
            questionId, token => Normalize(file, token), ct);
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpGet("attempts/{attemptId:guid}/photos/{photoId:guid}")]
    public async Task<IActionResult> ViewPhoto(Guid attemptId, Guid photoId, CancellationToken ct)
    {
        var userId = User.RequireUserId();
        var jpeg = await db.ExamEssayPhotos.Where(p => p.Id == photoId && p.AttemptId == attemptId
            && db.StudentExamAttempts.Any(a => a.Id == attemptId && a.UserId == userId))
            .Select(p => p.Jpeg).SingleOrDefaultAsync(ct);
        return jpeg == null ? NotFound() : File(jpeg, "image/jpeg");
    }

    [Authorize(Roles = "Student")]
    [HttpPost("~/api/homework/{homeworkId:guid}/attempts/{attemptId:guid}/questions/{questionId:guid}/photo")]
    [RequestSizeLimit(11 * 1024 * 1024)]
    public async Task<IActionResult> UploadHomework(Guid homeworkId, Guid attemptId, Guid questionId,
        [FromQuery] Guid? revisionId, IFormFile file, CancellationToken ct)
    {
        if (file.Length is <= 0 or > 10 * 1024 * 1024)
            return BadRequest(new { message = "اختر صورة لا يزيد حجمها عن ١٠ ميجابايت." });
        var result = await HomeworkEssayPhotos.UploadAsync(db, homeworkId, attemptId, User.RequireUserId(),
            questionId, revisionId, token => Normalize(file, token), ct);
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [Authorize(Roles = "Student")]
    [HttpGet("~/api/homework/attempts/{attemptId:guid}/photos/{photoId:guid}")]
    public async Task<IActionResult> ViewHomeworkPhoto(Guid attemptId, Guid photoId, CancellationToken ct)
    {
        var userId = User.RequireUserId();
        var jpeg = await db.HomeworkEssayPhotos.Where(p => p.Id == photoId && p.SubmissionId == attemptId
            && db.HomeworkSubmissions.Any(s => s.Id == attemptId && s.StudentId == userId))
            .Select(p => p.Jpeg).SingleOrDefaultAsync(ct);
        return jpeg == null ? NotFound() : File(jpeg, "image/jpeg");
    }

    private static async Task<byte[]?> Normalize(IFormFile file, CancellationToken ct)
    {
        try
        {
            await using var input = file.OpenReadStream();
            var info = await Image.IdentifyAsync(new DecoderOptions { Configuration = PhotoFormats }, input, ct);
            if (info.Metadata.DecodedImageFormat is not (JpegFormat or PngFormat or WebpFormat)
                || (long)info.Width * info.Height > 25_000_000 || info.FrameMetadataCollection.Count > 1) return null;
            input.Position = 0;
            using var image = await Image.LoadAsync(new DecoderOptions { Configuration = PhotoFormats, MaxFrames = 1 }, input, ct);
            image.Mutate(x => x.AutoOrient().BackgroundColor(Color.White));
            if (image.Width > 2048 || image.Height > 2048)
                image.Mutate(x => x.Resize(new ResizeOptions { Mode = ResizeMode.Max, Size = new Size(2048, 2048) }));
            using var output = new MemoryStream();
            await image.SaveAsJpegAsync(output, new JpegEncoder { Quality = 86, SkipMetadata = true }, ct);
            if (output.Length > ExamEssayPhotos.MaxBytes)
            {
                output.SetLength(0);
                await image.SaveAsJpegAsync(output, new JpegEncoder { Quality = 68, SkipMetadata = true }, ct);
            }
            return output.ToArray();
        }
        catch (Exception error) when (error is UnknownImageFormatException or InvalidImageContentException or NotSupportedException)
        {
            return null;
        }
    }
}

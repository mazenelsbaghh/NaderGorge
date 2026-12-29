using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using NaderGorge.Application.Features.Student.Commands;
using NaderGorge.Application.Features.Student.Queries;
using NaderGorge.Application.Common;
using NaderGorge.API.Extensions;

namespace NaderGorge.API.Controllers;

[ApiController]
[Route("api/[controller]")]
[Authorize]
public class StudentController : ControllerBase
{
    private readonly IMediator _mediator;

    public StudentController(IMediator mediator) => _mediator = mediator;

    public sealed class UpdateStudentThemePreferencesRequest
    {
        public string LightPaletteId { get; set; } = string.Empty;
        public string DarkPaletteId { get; set; } = string.Empty;
        public string CurrentMode { get; set; } = "light";
        public string? AvatarSlug { get; set; }
    }

    private Guid GetUserId() => User.RequireUserId();

    [HttpGet("dashboard")]
    public async Task<IActionResult> GetDashboard([FromQuery] Guid? teacherId = null)
    {
        var result = await _mediator.Send(new GetDashboardQuery(GetUserId(), teacherId));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpGet("shell-bootstrap")]
    public async Task<IActionResult> GetShellBootstrap([FromQuery] Guid? teacherId = null)
    {
        var result = await _mediator.Send(new GetShellBootstrapQuery(GetUserId(), teacherId));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpGet("progress")]
    public async Task<IActionResult> GetProgress([FromQuery] Guid? teacherId = null)
    {
        var result = await _mediator.Send(new GetProgressQuery(GetUserId(), teacherId));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpGet("lessons")]
    public async Task<IActionResult> GetMyLessons([FromQuery] Guid? teacherId = null)
    {
        var result = await _mediator.Send(new GetMyLessonsQuery(GetUserId(), teacherId));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpGet("dashboard/quick-access")]
    public async Task<IActionResult> GetQuickAccess([FromQuery] Guid? teacherId = null)
    {
        var result = await _mediator.Send(new GetQuickAccessQuery(GetUserId(), teacherId));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpGet("grades")]
    public async Task<IActionResult> GetGrades([FromQuery] string kind = "all", [FromQuery] int page = 1,
        [FromQuery] Guid? teacherId = null, CancellationToken ct = default)
    {
        var result = await _mediator.Send(new GetStudentGradesQuery(GetUserId(), kind, page, teacherId), ct);
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpGet("mistakes")]
    public async Task<IActionResult> GetMistakes([FromQuery] Guid? teacherId = null,
        [FromQuery] Guid? termId = null, [FromQuery] int skip = 0, [FromQuery] int take = 10,
        CancellationToken ct = default)
    {
        var result = await _mediator.Send(new GetMistakesQuery(GetUserId(), skip, take, teacherId, termId), ct);
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpPost("mistakes/practice")]
    public async Task<IActionResult> PracticeMistakes([FromBody] MistakePracticeRequest practice,
        [FromQuery] Guid? teacherId = null, [FromQuery] Guid? termId = null, CancellationToken ct = default)
    {
        var result = await _mediator.Send(new MistakePracticeQuery(GetUserId(), teacherId, termId, practice), ct);
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpGet("theme-preferences")]
    public async Task<IActionResult> GetThemePreferences()
    {
        var result = await _mediator.Send(new GetStudentThemePreferencesQuery(GetUserId()));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpPut("theme-preferences")]
    public async Task<IActionResult> UpdateThemePreferences([FromBody] UpdateStudentThemePreferencesRequest request)
    {
        var result = await _mediator.Send(
            new UpdateStudentThemePreferencesCommand(GetUserId(), request.LightPaletteId, request.DarkPaletteId, request.CurrentMode, request.AvatarSlug)
        );

        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpPost("acknowledge-tracking-popup")]
    public async Task<IActionResult> AcknowledgeTrackingPopup()
    {
        var result = await _mediator.Send(new AcknowledgeTrackingPopupCommand(GetUserId()));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpGet("profile")]
    public async Task<IActionResult> GetProfile()
    {
        var result = await _mediator.Send(new GetStudentProfileQuery(GetUserId()));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpPut("profile")]
    public async Task<IActionResult> UpdateProfile([FromBody] UpdateStudentProfileDto dto)
    {
        var result = await _mediator.Send(new UpdateStudentProfileCommand(
            GetUserId(),
            dto.FullName,
            dto.Address,
            dto.SecondaryPhone,
            dto.ParentPhone,
            dto.SecondaryParentPhone,
            dto.MotherPhone,
            dto.SchoolName,
            dto.EducationStage,
            dto.GradeLevel,
            dto.StudyTrack
        ));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpGet("notifications")]
    public async Task<IActionResult> GetNotifications([FromQuery] Guid? teacherId = null)
    {
        var result = await _mediator.Send(new GetStudentNotificationsQuery(GetUserId(), teacherId));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpGet("teachers/{teacherId:guid}/owns/{contentId:guid}")]
    public async Task<IActionResult> GetTeacherOwnsContent(Guid teacherId, Guid contentId, CancellationToken ct) =>
        Ok(await _mediator.Send(new GetTeacherOwnsContentQuery(teacherId, contentId), ct));

    [HttpPost("notifications/{id}/read")]
    public async Task<IActionResult> MarkNotificationAsRead(Guid id)
    {
        var result = await _mediator.Send(new MarkNotificationAsReadCommand(id, GetUserId()));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpPost("notifications/clear")]
    public async Task<IActionResult> ClearNotifications()
    {
        var result = await _mediator.Send(new ClearNotificationsCommand(GetUserId()));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpPost("upload-audio")]
    public IActionResult UploadStudentAudio() => StatusCode(
        StatusCodes.Status410Gone,
        ApiResponse.Fail("تم إيقاف رفع الإجابات الصوتية في الواجب والامتحان. اكتب إجابتك ثم أرسلها."));

}

public class UpdateStudentProfileDto
{
    public string FullName { get; set; } = string.Empty;
    public string Address { get; set; } = string.Empty;
    public string? SecondaryPhone { get; set; }
    public string? ParentPhone { get; set; }
    public string? SecondaryParentPhone { get; set; }
    public string? MotherPhone { get; set; }
    public string? SchoolName { get; set; }
    public string EducationStage { get; set; } = string.Empty;
    public string GradeLevel { get; set; } = string.Empty;
    public string? StudyTrack { get; set; }
}

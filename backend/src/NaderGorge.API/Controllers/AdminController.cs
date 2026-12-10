using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.HttpLogging;
using Microsoft.EntityFrameworkCore;
using NaderGorge.Application.Features.Admin.Commands;
using NaderGorge.Application.Features.MimGames;
using NaderGorge.Application.Features.Admin.Queries;
using NaderGorge.Application.Features.Admin.Commands.TeacherPhotoOps;
using NaderGorge.Application.Common;
using NaderGorge.API.Extensions;
using NaderGorge.Domain.Entities;
using NaderGorge.Domain.Enums;
using NaderGorge.Application.Interfaces;
using NaderGorge.Application.Features.Admin.Teachers.Queries;
using NaderGorge.Application.Features.Admin.Content.Queries;
using NaderGorge.Application.Features.Content.Queries;
using NaderGorge.Application.Features.Admin.Ocr;
using NaderGorge.Application.Features.Admin.BunnyLibraries;
using SixLabors.ImageSharp;

namespace NaderGorge.API.Controllers;

[ApiController]
[Route("api/[controller]")]
[Authorize]
public class AdminController : ControllerBase
{
    private readonly IMediator _mediator;
    private readonly IContentImageStorage _imageStorage;

    public AdminController(IMediator mediator, IContentImageStorage imageStorage)
    {
        _mediator = mediator;
        _imageStorage = imageStorage;
    }

    [HttpGet("lessons/{lessonId:guid}/mim-game")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> GetMimGame(Guid lessonId)
    {
        var result = await _mediator.Send(new GetLessonMimGameQuery(lessonId));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpPost("lessons/{lessonId:guid}/mim-game/generate")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> GenerateMimGame(Guid lessonId, [FromBody] GenerateLessonMimGameRequest request)
    {
        var result = await _mediator.Send(new GenerateLessonMimGameCommand(lessonId, request.SourceVideoId));
        return result.Success ? Accepted(result) : BadRequest(result);
    }

    [HttpPost("lessons/{lessonId:guid}/mim-game/publish-enable")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> PublishMimGame(Guid lessonId)
    {
        var result = await _mediator.Send(new PublishLessonMimGameCommand(lessonId));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpPost("lessons/{lessonId:guid}/mim-game/disable")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> DisableMimGame(Guid lessonId)
    {
        var result = await _mediator.Send(new DisableLessonMimGameCommand(lessonId));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    private Guid GetUserId() => User.RequireUserId();

    // --- Users ---
    [HttpGet("users")]
    [HasPermission("users.manage")]
    public async Task<IActionResult> ListUsers(
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 20,
        [FromQuery] string? search = null,
        [FromQuery] string? educationStage = null,
        [FromQuery] string? gradeLevel = null,
        [FromQuery] string? studyTrack = null,
        [FromQuery] string? gender = null,
        [FromQuery] string? governorate = null,
        [FromQuery] string? role = null,
        [FromQuery] bool staffOnly = false,
        CancellationToken cancellationToken = default
    )
        => Ok(await _mediator.Send(
            new ListUsersQuery(page, pageSize, search, educationStage, gradeLevel, studyTrack, gender, governorate, role, staffOnly),
            cancellationToken));

    [HttpPost("users")]
    [HasPermission("users.manage")]
    public async Task<IActionResult> CreateUser([FromBody] AdminCreateUserRequest dto)
    {
        var result = await _mediator.Send(new AdminCreateUserCommand(
            dto.FullName, dto.PhoneNumber, dto.Password, dto.Role, dto.PackageIds));
        return result.Success ? StatusCode(201, result) : BadRequest(result);
    }

    [HttpGet("users/students/{userId:guid}/profile")]
    [HasPermission("users.manage")]
    public async Task<IActionResult> GetStudentProfile(Guid userId)
        => Ok(await _mediator.Send(new GetStudentProfileDetailQuery(userId)));

    [HttpPut("users/students/{userId:guid}/profile")]
    [HasPermission("users.manage")]
    public async Task<IActionResult> UpdateStudentProfile(Guid userId, [FromBody] UpdateStudentProfileRequest dto)
    {
        var result = await _mediator.Send(new UpdateStudentProfileCommand(
            userId, dto.FullName, dto.Phone, dto.ParentPhone, dto.SecondaryPhone, dto.MotherPhone,
            dto.SecondaryParentPhone, dto.Nationality, dto.Governorate, dto.District, dto.Address,
            dto.SchoolName, dto.DateOfBirth, dto.FatherDateOfBirth, dto.MotherDateOfBirth,
            dto.Gender, dto.EducationStage, dto.GradeLevel, dto.StudyTrack, dto.SchoolType,
            dto.StudentCode, dto.IsFatherAlive, dto.IsMotherAlive, GetUserId()));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpPut("users/staff/{userId:guid}/profile")]
    [HasPermission("users.manage")]
    public async Task<IActionResult> UpdateStaffProfile(Guid userId, [FromBody] UpdateStaffProfileRequest dto)
    {
        var result = await _mediator.Send(new UpdateStaffProfileCommand(
            userId, dto.FullName, dto.PhoneNumber, GetUserId()));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpPost("users/students/{userId:guid}/reset-password")]
    [HasPermission("users.manage")]
    public async Task<IActionResult> AdminResetPassword(Guid userId, [FromBody] AdminResetPasswordRequest dto)
    {
        var result = await _mediator.Send(new AdminResetPasswordCommand(userId, dto.NewPassword, GetUserId()));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpPost("users/admins/{userId:guid}/reset-password")]
    [Authorize(Roles = "Admin")]
    [HasPermission("users.manage")]
    public async Task<IActionResult> ResetAdminPassword(Guid userId, [FromBody] AdminResetPasswordRequest dto, CancellationToken ct)
    {
        var result = await _mediator.Send(new ResetAdminPasswordCommand(userId, dto.NewPassword, GetUserId()), ct);
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpPost("users/staff/{userId:guid}/archive")]
    [Authorize(Roles = "Admin")]
    [HasPermission("users.manage")]
    public async Task<IActionResult> ArchiveStaff(Guid userId, CancellationToken ct)
    {
        var result = await _mediator.Send(new ArchiveStaffCommand(userId, GetUserId()), ct);
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpPost("users/students/{userId:guid}/notes")]
    [HasPermission("users.manage")]
    public async Task<IActionResult> AddStudentNote(Guid userId, [FromBody] AddStudentNoteRequest dto)
    {
        var result = await _mediator.Send(new AddStudentNoteCommand(userId, dto.Content, dto.IsPinned, GetUserId()));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpDelete("users/students/{userId:guid}/notes/{noteId:guid}")]
    [HasPermission("users.manage")]
    public async Task<IActionResult> DeleteStudentNote(Guid userId, Guid noteId)
    {
        var result = await _mediator.Send(new DeleteStudentNoteCommand(noteId, GetUserId()));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpPut("users/{id:guid}/status")]
    [HasPermission("users.manage")]
    public async Task<IActionResult> UpdateUserStatus(Guid id, [FromBody] UpdateUserStatusRequest dto)
    {
        var result = await _mediator.Send(new UpdateUserStatusCommand(id, dto.Status, GetUserId()));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpPatch("users/students/{userId:guid}/status")]
    [HasPermission("users.manage")]
    public async Task<IActionResult> ToggleStudentStatus(Guid userId, [FromBody] ToggleStudentStatusRequest dto)
    {
        var result = await _mediator.Send(new ToggleStudentSystemAccessCommand(userId, dto.IsActive, dto.Reason ?? string.Empty, GetUserId()));
        return result.Success ? NoContent() : BadRequest(result);
    }

    [HttpPut("users/{id:guid}/roles")]
    [HasPermission("users.manage")]
    public async Task<IActionResult> UpdateUserRoles(Guid id, [FromBody] UpdateUserRolesRequest dto)
    {
        var result = await _mediator.Send(new UpdateUserRoleCommand(id, dto.Roles, GetUserId()));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpGet("users/{id:guid}/devices")]
    [HasPermission("users.manage")]
    public async Task<IActionResult> GetUserDevices(Guid id)
        => Ok(await _mediator.Send(new GetUserDevicesQuery(id)));

    [HttpGet("users/{id:guid}/audit-logs")]
    [HasPermission("users.manage")]
    public async Task<IActionResult> GetUserAuditLogs(Guid id)
        => Ok(await _mediator.Send(new GetUserAuditLogsQuery(id)));

    [HttpDelete("users/students/{userId:guid}/devices/{deviceId:guid}")]
    [HasPermission("users.manage")]
    public async Task<IActionResult> DisconnectDevice(Guid userId, Guid deviceId)
    {
        var result = await _mediator.Send(new DisconnectStudentDeviceCommand(userId, deviceId, GetUserId()));
        return result.Success ? NoContent() : BadRequest(result);
    }

    [HttpDelete("users/students/{userId:guid}/devices")]
    [HasPermission("users.manage")]
    public async Task<IActionResult> DisconnectAllDevices(Guid userId)
    {
        var result = await _mediator.Send(new DisconnectStudentDeviceCommand(userId, null, GetUserId()));
        return result.Success ? NoContent() : BadRequest(result);
    }

    [HttpDelete("devices/{id:guid}")]
    [HasPermission("users.manage")]
    public async Task<IActionResult> RemoveDevice(Guid id)
    {
        var result = await _mediator.Send(new RemoveDeviceCommand(id, GetUserId()));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    // --- Codes ---
    [HttpGet("codes/groups")]
    [HasPermission("codes.manage")]
    public async Task<IActionResult> ListCodeGroups()
        => Ok(await _mediator.Send(new ListCodeGroupsQuery(GetUserId(), Request.Query["search"].FirstOrDefault())));

    [HttpGet("codes/groups/{id:guid}/details")]
    [HasPermission("codes.manage")]
    public async Task<IActionResult> GetCodeGroupDetails(Guid id)
    {
        var result = await _mediator.Send(new GetCodeGroupCodesQuery(id));
        return result.Success ? Ok(result) : NotFound(result);
    }

    [HttpPut("codes/groups/{id:guid}/settings")]
    [HasPermission("codes.manage")]
    public async Task<IActionResult> UpdateCodeGroupSettings(Guid id, [FromBody] UpdateCodeGroupSettingsRequest dto)
    {
        var result = await _mediator.Send(new UpdateCodeGroupSettingsCommand(
            GroupId: id,
            AdminId: GetUserId(),
            Name: dto.Name,
            TeacherId: dto.TeacherId,
            ExpiresAt: dto.ExpiresAt,
            RevenueOwner: dto.RevenueOwner,
            RevenueAllocationMode: dto.RevenueAllocationMode,
            RevenueAllocationValue: dto.RevenueAllocationValue,
            AccountingTiming: dto.AccountingTiming));

        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpDelete("codes/groups/{id:guid}/unused")]
    [HasPermission("codes.manage")]
    public async Task<IActionResult> RemoveUnusedCodes(Guid id, [FromBody] RemoveUnusedCodesRequest dto, CancellationToken ct)
    {
        var result = await _mediator.Send(new RemoveUnusedCodesCommand(id, GetUserId(), dto.KeepEmptyGroup), ct);
        return result.Success ? Ok(result) : BadRequest(result);
    }

    // --- Student Profile Actions ---
    [HttpPost("users/students/{userId:guid}/overrides")]
    [HasPermission("watch_requests.manage")]
    public async Task<IActionResult> OverrideVideoLimit(Guid userId, [FromBody] OverrideVideoLimitRequest dto)
    {
        var result = await _mediator.Send(new OverrideVideoLimitCommand(userId, dto.VideoId, dto.AddedViews, dto.Reason, GetUserId()));
        return result.Success ? NoContent() : BadRequest(result);
    }

    [HttpPost("users/students/{userId:guid}/gamification/adjust")]
    [HasPermission("users.manage")]
    public async Task<IActionResult> AdjustGamification(Guid userId, [FromBody] GamificationAdjustmentRequest dto)
    {
        var result = await _mediator.Send(new AdjustGamificationPointsCommand(userId, dto.Points, dto.Reason, GetUserId()));
        return result.Success ? NoContent() : BadRequest(result);
    }

    [HttpPost("users/students/{userId:guid}/balance/adjust")]
    [HasPermission("users.manage")]
    public async Task<IActionResult> AdjustBalance(Guid userId, [FromBody] BalanceAdjustmentRequest dto)
    {
        var result = await _mediator.Send(new AdjustBalanceCommand(
            userId,
            dto.Amount,
            dto.Reason,
            GetUserId(),
            dto.Scope,
            dto.Operation,
            dto.TeacherId));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpPost("users/students/{userId:guid}/packages/{accessGrantId:guid}/cancel")]
    [HasPermission("users.manage")]
    public async Task<IActionResult> CancelPackage(Guid userId, Guid accessGrantId, [FromBody] CancelPackageRequest dto)
    {
        var result = await _mediator.Send(new CancelPackageGrantCommand(accessGrantId, dto.RefundBalance, GetUserId(), dto.Reason));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    // --- Content ---
    [HttpGet("packages/list")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> GetPackagesList()
        => Ok(await _mediator.Send(new GetAdminPackagesListQuery(GetUserId())));

    [HttpGet("content/summary")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> GetContentSummary(
        [FromQuery] DateTime? fromUtc,
        [FromQuery] DateTime? toUtc,
        [FromQuery] Guid? teacherId)
    {
        var result = await _mediator.Send(new GetContentSummaryQuery(null, fromUtc, toUtc, teacherId));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpGet("content/summary/teachers")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> GetContentSummaryTeachers(CancellationToken ct)
        => Ok(await _mediator.Send(new GetContentSummaryTeachersQuery(), ct));

    [HttpPost("packages")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> CreatePackage(CreatePackageCommand command)
    {
        var result = await _mediator.Send(command with { CurrentUserId = GetUserId() });
        return result.Success ? CreatedAtAction(nameof(CreatePackage), new { id = result.Data }, result) : BadRequest(result);
    }

    [HttpGet("packages/{id:guid}")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> GetPackageById(Guid id)
        => Ok(await _mediator.Send(new NaderGorge.Application.Features.Content.Queries.GetPackageByIdQuery(id, GetUserId())));

    [HttpGet("packages/{id:guid}/stats")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> GetPackageStats(Guid id)
        => Ok(await _mediator.Send(new GetPackageStatsQuery(id)));

    // --- Content Subscribers ---
    [HttpGet("packages/{id:guid}/subscribers")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> GetPackageSubscribers(Guid id, [FromQuery] int page = 1, [FromQuery] int pageSize = 20, [FromQuery] string? search = null)
        => Ok(await _mediator.Send(new GetContentSubscribersQuery("package", id, page, pageSize, search)));

    [HttpGet("packages/{id:guid}/subscribers/export")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> ExportPackageSubscribers(Guid id, [FromQuery] string? search = null)
    {
        var bytes = await _mediator.Send(new ExportContentSubscribersQuery("package", id, search));
        return File(bytes, "text/csv", $"subscribers_package_{id:N}_{DateTime.UtcNow:yyyy-MM-dd}.csv");
    }

    [HttpGet("terms/{id:guid}/subscribers")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> GetTermSubscribers(Guid id, [FromQuery] int page = 1, [FromQuery] int pageSize = 20, [FromQuery] string? search = null)
        => Ok(await _mediator.Send(new GetContentSubscribersQuery("term", id, page, pageSize, search)));

    [HttpGet("terms/{id:guid}/subscribers/export")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> ExportTermSubscribers(Guid id, [FromQuery] string? search = null)
    {
        var bytes = await _mediator.Send(new ExportContentSubscribersQuery("term", id, search));
        return File(bytes, "text/csv", $"subscribers_term_{id:N}_{DateTime.UtcNow:yyyy-MM-dd}.csv");
    }

    [HttpGet("sections/{id:guid}/subscribers")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> GetSectionSubscribers(Guid id, [FromQuery] int page = 1, [FromQuery] int pageSize = 20, [FromQuery] string? search = null)
        => Ok(await _mediator.Send(new GetContentSubscribersQuery("section", id, page, pageSize, search)));

    [HttpGet("sections/{id:guid}/subscribers/export")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> ExportSectionSubscribers(Guid id, [FromQuery] string? search = null)
    {
        var bytes = await _mediator.Send(new ExportContentSubscribersQuery("section", id, search));
        return File(bytes, "text/csv", $"subscribers_section_{id:N}_{DateTime.UtcNow:yyyy-MM-dd}.csv");
    }

    [HttpGet("lessons/{id:guid}/subscribers")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> GetLessonSubscribers(Guid id, [FromQuery] int page = 1, [FromQuery] int pageSize = 20, [FromQuery] string? search = null)
        => Ok(await _mediator.Send(new GetContentSubscribersQuery("lesson", id, page, pageSize, search)));

    [HttpGet("lessons/{id:guid}/subscribers/export")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> ExportLessonSubscribers(Guid id, [FromQuery] string? search = null)
    {
        var bytes = await _mediator.Send(new ExportContentSubscribersQuery("lesson", id, search));
        return File(bytes, "text/csv", $"subscribers_lesson_{id:N}_{DateTime.UtcNow:yyyy-MM-dd}.csv");
    }

    [HttpPut("packages/{id:guid}")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> UpdatePackage(Guid id, [FromBody] UpdatePackageDto dto)
    {
        var result = await _mediator.Send(new UpdatePackageCommand(
            id,
            dto.Name,
            dto.Description,
            dto.Price,
            dto.IsActive,
            dto.AcademicScopes,
            GetUserId(),
            dto.AiOutputLanguage)
        {
            AllowFullPackagePurchase = dto.AllowFullPackagePurchase,
            ShowWhenUnavailable = dto.ShowWhenUnavailable
        });
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpPut("content/{targetType}/{id:guid}/archive")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> SetContentArchiveState(
        ContentArchiveTargetType targetType,
        Guid id,
        [FromBody] SetContentArchiveStateRequest request,
        CancellationToken cancellationToken)
    {
        var result = await _mediator.Send(
            new SetContentArchiveStateCommand(targetType, id, request.ArchiveMode, GetUserId(), request.FreezeExistingSubscribers),
            cancellationToken);
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpPost("content/{contentType}/{id:guid}/image")]
    [HasPermission("content.manage")]
    [RequestSizeLimit(12 * 1024 * 1024)]
    public async Task<IActionResult> UploadContentImage(
        string contentType,
        Guid id,
        [FromForm(Name = "image")] IFormFile? image,
        CancellationToken cancellationToken)
    {
        if (!Enum.TryParse<ContentImageType>(contentType, true, out var parsedContentType))
        {
            return BadRequest(ApiResponse.Fail("Unsupported content image type"));
        }

        if (image is null)
        {
            return BadRequest(ApiResponse.Fail("Image is required"));
        }

        if (image.Length == 0 || image.Length > 10 * 1024 * 1024)
        {
            return BadRequest(ApiResponse.Fail("Image must be between 1 byte and 10 MB"));
        }

        await using var imageStream = image.OpenReadStream();
        using var memoryStream = new MemoryStream();
        await imageStream.CopyToAsync(memoryStream, cancellationToken);

        try
        {
            UploadFileSafety.Validate(memoryStream.ToArray(), image.FileName, image.ContentType, SafeUploadKind.PublicImage);
        }
        catch (InvalidUploadContentException)
        {
            return BadRequest(ApiResponse.Fail("Uploaded file is not a supported image"));
        }

        try
        {
            var result = await _mediator.Send(
                new UploadContentImageCommand(id, parsedContentType, memoryStream.ToArray()),
                cancellationToken);
            return result.Success ? Ok(result) : BadRequest(result);
        }
        catch (UnknownImageFormatException)
        {
            return BadRequest(ApiResponse.Fail("Uploaded file is not a supported image"));
        }
        catch (InvalidImageContentException)
        {
            return BadRequest(ApiResponse.Fail("Uploaded image is invalid or too large"));
        }
    }

    [HttpPost("questions/image")]
    [HasPermission("exams.manage")]
    [RequestSizeLimit(10 * 1024 * 1024)]
    public async Task<IActionResult> UploadQuestionImage(IFormFile image, CancellationToken cancellationToken)
    {
        if (image.Length == 0 || image.Length > 10 * 1024 * 1024)
        {
            return BadRequest(ApiResponse.Fail("Image must be between 1 byte and 10 MB"));
        }

        try
        {
            await using var imageStream = image.OpenReadStream();
            using var memoryStream = new MemoryStream();
            await imageStream.CopyToAsync(memoryStream, cancellationToken);
            UploadFileSafety.Validate(memoryStream.ToArray(), image.FileName, image.ContentType, SafeUploadKind.PublicImage);
            memoryStream.Position = 0;
            var imageUrl = await _imageStorage.SaveAsWebpAsync(memoryStream, "questions", cancellationToken);
            return Ok(ApiResponse<string>.Ok(imageUrl, "Question image uploaded successfully"));
        }
        catch (UnknownImageFormatException)
        {
            return BadRequest(ApiResponse.Fail("Uploaded file is not a supported image"));
        }
        catch (InvalidUploadContentException)
        {
            return BadRequest(ApiResponse.Fail("Uploaded file is not a supported image"));
        }
        catch (InvalidImageContentException)
        {
            return BadRequest(ApiResponse.Fail("Uploaded image is invalid or too large"));
        }
    }

    [HttpPost("popup/image")]
    [HasPermission("settings.manage")]
    [RequestSizeLimit(10 * 1024 * 1024)]
    public async Task<IActionResult> UploadPlatformPopupImage(IFormFile image, CancellationToken cancellationToken)
    {
        if (image.Length == 0 || image.Length > 10 * 1024 * 1024)
        {
            return BadRequest(ApiResponse.Fail("Image must be between 1 byte and 10 MB"));
        }

        try
        {
            await using var imageStream = image.OpenReadStream();
            using var memoryStream = new MemoryStream();
            await imageStream.CopyToAsync(memoryStream, cancellationToken);
            UploadFileSafety.Validate(memoryStream.ToArray(), image.FileName, image.ContentType, SafeUploadKind.PublicImage);
            memoryStream.Position = 0;
            var imageUrl = await _imageStorage.SaveAsWebpAsync(memoryStream, "platform-popup", cancellationToken);
            return Ok(ApiResponse<string>.Ok(imageUrl, "Popup image uploaded successfully"));
        }
        catch (UnknownImageFormatException)
        {
            return BadRequest(ApiResponse.Fail("Uploaded file is not a supported image"));
        }
        catch (InvalidUploadContentException)
        {
            return BadRequest(ApiResponse.Fail("Uploaded file is not a supported image"));
        }
        catch (InvalidImageContentException)
        {
            return BadRequest(ApiResponse.Fail("Uploaded image is invalid or too large"));
        }
    }

    [HttpGet("packages/{id:guid}/code-profile")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> GetPackageCodeProfile(Guid id)
    {
        var result = await _mediator.Send(new GetPackageCodeProfileQuery(id, GetUserId()));
        return result.Success ? Ok(result) : NotFound(result);
    }

    [HttpPut("packages/{id:guid}/code-profile")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> UpsertPackageCodeProfile(Guid id, [FromBody] UpsertPackageCodeProfileRequest dto)
    {
        var result = await _mediator.Send(new UpsertPackageCodeProfileCommand(
            id,
            dto.Status,
            dto.HeroEyebrow,
            dto.HeroTitle,
            dto.HeroDescription,
            dto.OfferTitle,
            dto.OfferDescription,
            dto.ActivationTitle,
            dto.ActivationDescription,
            dto.SupportTitle,
            dto.SupportDescription,
            dto.ThemeAccentKey,
            GetUserId()));

        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpDelete("packages/{id:guid}/code-profile")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> ResetPackageCodeProfile(Guid id)
    {
        var result = await _mediator.Send(new ResetPackageCodeProfileCommand(id, GetUserId()));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpPost("terms")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> CreateTerm(CreateTermCommand command)
    {
        var result = await _mediator.Send(command with { CurrentUserId = GetUserId() });
        return result.Success ? CreatedAtAction(nameof(CreateTerm), new { id = result.Data }, result) : BadRequest(result);
    }

    [HttpGet("terms/{id:guid}")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> GetTermById(Guid id)
        => Ok(await _mediator.Send(new NaderGorge.Application.Features.Content.Queries.GetTermByIdQuery(id)));

    [HttpGet("terms/{id:guid}/stats")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> GetTermStats(Guid id)
        => Ok(await _mediator.Send(new GetTermStatsQuery(id)));

    [HttpPut("terms/{id:guid}")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> UpdateTerm(Guid id, [FromBody] UpdateTermDto dto)
    {
        var result = await _mediator.Send(new UpdateTermCommand(id, dto.Title, dto.Order, dto.Price, GetUserId(), dto.AcademicScopes));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpDelete("terms/{id:guid}")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> DeleteTerm(Guid id)
    {
        var result = await _mediator.Send(new DeleteTermCommand(id, GetUserId()));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpGet("sections/{id:guid}")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> GetSectionById(Guid id)
        => Ok(await _mediator.Send(new NaderGorge.Application.Features.Content.Queries.GetSectionByIdQuery(id)));

    [HttpGet("sections/{id:guid}/stats")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> GetSectionStats(Guid id)
        => Ok(await _mediator.Send(new GetSectionStatsQuery(id)));

    [HttpPost("sections")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> CreateSection(CreateSectionCommand command)
    {
        var result = await _mediator.Send(command with { CurrentUserId = GetUserId() });
        return result.Success ? CreatedAtAction(nameof(CreateSection), new { id = result.Data }, result) : BadRequest(result);
    }

    [HttpPut("sections/{id:guid}")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> UpdateSection(Guid id, [FromBody] UpdateSectionDto dto)
    {
        var result = await _mediator.Send(new UpdateSectionCommand(id, dto.Title, dto.Order, dto.Price, GetUserId(), dto.AcademicScopes));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpPost("lessons")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> CreateLesson(CreateLessonCommand command)
    {
        var result = await _mediator.Send(command with { CurrentUserId = GetUserId() });
        return result.Success ? CreatedAtAction(nameof(CreateLesson), new { id = result.Data }, result) : BadRequest(result);
    }

    [HttpPut("lessons/{id:guid}")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> UpdateLesson(Guid id, [FromBody] UpdateLessonDto dto)
    {
        if (User.IsInRole("Teacher") && !User.IsInRole("Admin")) return Forbid();
        var result = await _mediator.Send(new UpdateLessonCommand(id, dto.Title, dto.Summary, dto.Order, dto.Price, GetUserId(), dto.AcademicScopes));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpPut("lessons/{id:guid}/homework-coming-soon")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> SetLessonHomeworkComingSoon(
        Guid id,
        [FromBody] SetLessonHomeworkComingSoonRequest request)
    {
        var result = await _mediator.Send(new SetLessonHomeworkComingSoonCommand(
            id,
            request.ExpectedOn,
            GetUserId()));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpGet("lessons/{lessonId:guid}/cockpit")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> GetLessonCockpit(Guid lessonId)
    {
        if (User.IsInRole("Teacher") && !User.IsInRole("Admin")) return Forbid();
        var result = await _mediator.Send(new NaderGorge.Application.Features.Content.Queries.GetLessonCockpitQuery(lessonId));
        return result.Success ? Ok(result) : NotFound(result);
    }

    [HttpPost("videos")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> CreateVideo(CreateVideoCommand command)
    {
        var result = await _mediator.Send(command with { CurrentUserId = GetUserId() });
        return result.Success ? CreatedAtAction(nameof(CreateVideo), new { id = result.Data }, result) : BadRequest(result);
    }

    [HttpPut("videos/{id:guid}")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> UpdateVideo(Guid id, [FromBody] UpdateVideoRequest dto)
    {
        if (User.IsInRole("Teacher") && !User.IsInRole("Admin")) return Forbid();
        var result = await _mediator.Send(new UpdateVideoCommand(
            id,
            dto.Title,
            dto.Provider,
            dto.UrlOrEmbedCode,
            dto.Order,
            dto.Limit,
            dto.VideoTypeId,
            GetUserId(),
            dto.BunnyStreamLibraryId,
            dto.IsActive,
            dto.BunnyPlaybackMode)
        {
            PreserveSourceDerivedData = dto.PreserveSourceDerivedData,
            YouTubeQualityEnabled = dto.YouTubeQualityEnabled,
            YouTubeHlsEnabled = dto.YouTubeHlsEnabled
        });
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpDelete("videos/{id:guid}")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> DeleteVideo(Guid id)
    {
        var result = await _mediator.Send(new DeleteVideoCommand(id, GetUserId()));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpPatch("videos/{id:guid}/toggle-active")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> ToggleVideoActive(Guid id)
    {
        var result = await _mediator.Send(new ToggleVideoActiveCommand(id, GetUserId()));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpPost("videos/{videoId:guid}/analyze-ai")]
    [HasPermission("content.manage")]
    [EnableRateLimiting("ai-analysis")]
    public async Task<IActionResult> RequestAIAnalysis(Guid videoId)
    {
        var result = await _mediator.Send(new AnalyzeVideoAICommand(videoId, GetUserId()));
        return result.Success ? Accepted(result) : BadRequest(result);
    }

    [HttpPost("videos/{videoId:guid}/cancel-ai")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> CancelAIAnalysis(Guid videoId)
    {
        var result = await _mediator.Send(new CancelAnalyzeVideoAICommand(videoId, GetUserId()));
        return Ok(new { Success = result });
    }

    [HttpPost("videos/{videoId:guid}/cancel-mindmap")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> CancelMindmapGeneration(Guid videoId)
    {
        var result = await _mediator.Send(new CancelAnalyzeVideoAICommand(videoId, GetUserId(), IsMindmapOnly: true));
        return Ok(new { Success = result });
    }

    [HttpPost("videos/{videoId:guid}/generate-mindmaps")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> RequestMindmapGeneration(Guid videoId, [FromBody] MindmapStyleRequest? request)
    {
        var result = await _mediator.Send(new NaderGorge.Application.Features.Admin.Commands.MindmapOps.GenerateChapterMindmapsCommand(videoId, request?.VisualStyles, request?.TeacherStyles));
        return result.Success ? Accepted(result) : BadRequest(result);
    }

    [HttpPost("chapters/{chapterId:guid}/regenerate-mindmap")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> RegenerateChapterMindmap(Guid chapterId, [FromBody] MindmapStyleRequest? request)
    {
        var result = await _mediator.Send(new NaderGorge.Application.Features.Admin.Commands.MindmapOps.RegenerateChapterMindmapCommand(chapterId, request?.VisualStyles, request?.TeacherStyles));
        return result.Success ? Accepted(result) : BadRequest(result);
    }

    [HttpPost("resources")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> CreateResource(CreateLessonResourceCommand command)
    {
        var result = await _mediator.Send(command with { CurrentUserId = GetUserId() });
        return result.Success ? CreatedAtAction(nameof(CreateResource), new { id = result.Data }, result) : BadRequest(result);
    }

    [HttpPost("resources/upload")]
    [HasPermission("content.manage")]
    // Keep the file limit at 10 MB; allow room for the multipart envelope.
    [RequestSizeLimit(11 * 1024 * 1024)]
    public async Task<IActionResult> UploadResourceFile(
        IFormFile file,
        [FromServices] ISharedFileStorage sharedStorage,
        CancellationToken cancellationToken)
    {
        if (file == null || file.Length == 0)
        {
            return BadRequest(ApiResponse.Fail("اختر ملفًا غير فارغ للرفع."));
        }

        if (file.Length > 10 * 1024 * 1024)
        {
            return BadRequest(ApiResponse.Fail("حجم الملف يجب ألا يتجاوز 10 ميجابايت."));
        }

        byte[] fileBytes;
        SafeUploadResult validation;
        await using (var input = file.OpenReadStream())
        {
            using var memory = new MemoryStream();
            await input.CopyToAsync(memory, cancellationToken);
            fileBytes = memory.ToArray();
        }

        try
        {
            validation = UploadFileSafety.Validate(fileBytes, file.FileName, file.ContentType, SafeUploadKind.ProtectedResource);
        }
        catch (InvalidUploadContentException)
        {
            return BadRequest(ApiResponse.Fail("Unsupported file type. Allowed types: safe Images, PDFs, Word/Excel documents, and ZIP files."));
        }

        var dateFolder = DateTime.UtcNow.ToString("yyyy/MM");
        var safeFileName = validation.SafeFileName;
        await using var storedContent = new MemoryStream(fileBytes, writable: false);
        await sharedStorage.WriteAsync(
            SharedFileArea.Protected,
            Path.Combine("resources", dateFolder, safeFileName),
            storedContent,
            cancellationToken);

        var relativeUrl = $"/protected/resources/{dateFolder}/{safeFileName}";
        return Ok(ApiResponse<object>.Ok(new { Url = relativeUrl, FileName = validation.DisplayFileName, ContentType = validation.ContentType }));
    }

    [HttpPost("assessments/ocr/questions")]
    [HasPermission("exams.manage")]
    [RequestSizeLimit(32 * 1024 * 1024)]
    public async Task<IActionResult> ExtractAssessmentQuestionsFromImages(
        [FromForm] List<IFormFile> files,
        [FromServices] IAssessmentOcrService ocrService,
        CancellationToken cancellationToken)
    {
        if (files is null || files.Count == 0)
            return BadRequest(ApiResponse.Fail("اختار صورة واحدة على الأقل فيها الأسئلة."));

        if (files.Count > 20 || files.Sum(file => file.Length) > 32 * 1024 * 1024)
            return BadRequest(ApiResponse.Fail("يمكن رفع 20 صورة بحد أقصى، بإجمالي 32 ميجابايت."));
        if (files.Any(file => file.Length == 0 || file.Length > 8 * 1024 * 1024))
            return BadRequest(ApiResponse.Fail("كل صورة يجب ألا تتجاوز 8 ميجابايت."));

        try
        {
            var allQuestions = await ExtractQuestionsFromFilesAsync(files, ocrService, cancellationToken);
            return Ok(ApiResponse<IReadOnlyList<AssessmentOcrQuestionDto>>.Ok(allQuestions));
        }
        catch (InvalidUploadContentException ex)
        {
            return BadRequest(ApiResponse.Fail(ex.Message));
        }
        catch (InvalidOperationException ex)
        {
            return BadRequest(ApiResponse.Fail(ex.Message));
        }
    }

    private static async Task<IReadOnlyList<AssessmentOcrQuestionDto>> ExtractQuestionsFromFilesAsync(
        IReadOnlyList<IFormFile> files,
        IAssessmentOcrService ocrService,
        CancellationToken cancellationToken)
    {
        var allQuestions = new List<AssessmentOcrQuestionDto>();
        foreach (var file in files)
        {
            var (bytes, contentType) = await ReadValidatedImageAsync(file, cancellationToken);
            await using var stream = new MemoryStream(bytes, writable: false);
            var questions = await ocrService.ExtractQuestionsAsync(stream, contentType, cancellationToken);
            allQuestions.AddRange(questions.Select((question, index) => question with { Order = allQuestions.Count + index + 1 }));
        }

        return allQuestions;
    }

    private static async Task<(byte[] Bytes, string ContentType)> ReadValidatedImageAsync(
        IFormFile file,
        CancellationToken cancellationToken)
    {
        await using var input = file.OpenReadStream();
        using var memory = new MemoryStream();
        await input.CopyToAsync(memory, cancellationToken);
        var bytes = memory.ToArray();
        var validation = UploadFileSafety.Validate(bytes, file.FileName, file.ContentType, SafeUploadKind.ProtectedResource);
        if (!validation.ContentType.StartsWith("image/", StringComparison.OrdinalIgnoreCase)
            && !string.Equals(validation.ContentType, "application/pdf", StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("OCR supports JPG, PNG, WEBP, and PDF files.");
        return (bytes, validation.ContentType);
    }

    [HttpPost("teacher-photos/upload")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> UploadTeacherPhoto([FromBody] UploadTeacherPhotoRequest dto)
    {
        var result = await _mediator.Send(new UploadTeacherPhotoCommand(dto.TeacherId, dto.Base64Image, dto.FileName));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpPost("teachers/upload-profile-image")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> UploadTeacherProfileImage([FromBody] UploadTeacherProfileImageRequest dto)
    {
        var result = await _mediator.Send(new UploadTeacherProfileImageCommand(dto.TeacherId, dto.Base64Image, dto.FileName));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpPost("content/lessons/{lessonId:guid}/homework")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> AttachHomework(Guid lessonId, [FromBody] AttachHomeworkRequest dto)
    {
        var cmd = new AttachHomeworkCommand(
            lessonId,
            dto.Title,
            dto.Instructions,
            dto.IsMandatory,
            dto.IsRandomized,
            dto.RequiredPointsToPass,
            dto.TotalScore,
            dto.Questions,
            GetUserId(),
            dto.HomeworkComingSoonOn,
            dto.ParentNotification,
            dto.ShowResultsWhileEssayPending, dto.EssayGradingMode, dto.SingleAttemptOnly, dto.ShowScoreToStudents, dto.ShowAnswersToStudents);

        var result = await _mediator.Send(cmd);
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpPut("exams/{examId:guid}/status")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> SetExamStatus(Guid examId, [FromBody] SetContentStatusRequest dto)
    {
        var result = await _mediator.Send(new SetExamActiveStatusCommand(examId, dto.IsActive, GetUserId()));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpPut("homework/{homeworkId:guid}/status")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> SetHomeworkStatus(Guid homeworkId, [FromBody] SetContentStatusRequest dto)
    {
        var result = await _mediator.Send(new SetHomeworkActiveStatusCommand(homeworkId, dto.IsActive, GetUserId()));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpPut("lessons/{lessonId:guid}/exam")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> LinkExam(Guid lessonId, [FromBody] LinkLessonExamRequest dto)
    {
        var result = await _mediator.Send(new LinkLessonExamCommand(lessonId, dto.ExamId, GetUserId()));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpPut("videos/{videoId:guid}/exam")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> LinkVideoExam(Guid videoId, [FromBody] LinkLessonExamRequest dto)
    {
        var result = await _mediator.Send(new LinkVideoExamCommand(videoId, dto.ExamId, GetUserId()));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpDelete("videos/{videoId:guid}/exams/{examId:guid}")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> UnlinkVideoExam(Guid videoId, Guid examId)
    {
        var result = await _mediator.Send(new UnlinkVideoExamCommand(videoId, examId, GetUserId()));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpPost("exams/inline")]
    [HasPermission("exams.manage")]
    public async Task<IActionResult> CreateInlineExam([FromBody] CreateInlineExamCommand command)
    {
        command.CurrentUserId = GetUserId();
        var result = await _mediator.Send(command);
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpPost("exams/{examId:guid}/questions")]
    [HasPermission("exams.manage")]
    public async Task<IActionResult> AddQuestionsToExam(Guid examId, [FromBody] AddQuestionsToExamRequest dto)
    {
        var result = await _mediator.Send(new AddQuestionsToExamCommand { ExamId = examId, Questions = dto.Questions, CurrentUserId = GetUserId() });
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpGet("exams/{examId:guid}/dashboard")]
    [HasPermission("exams.manage")]
    public async Task<IActionResult> GetExamDashboard(Guid examId)
    {
        var result = await _mediator.Send(new GetExamDashboardQuery(examId, GetUserId()));
        return result.Success ? Ok(result) : NotFound(result);
    }

    [HttpGet("exams/{examId:guid}/attempts/{attemptId:guid}/review")]
    [HasPermission("exams.manage")]
    public async Task<IActionResult> ReviewExamAttempt(Guid examId, Guid attemptId, CancellationToken ct)
    {
        var result = await _mediator.Send(new GetStaffExamAttemptQuery(examId, attemptId, GetUserId()), ct);
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpGet("homework/{homeworkId:guid}/dashboard")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> GetHomeworkDashboard(Guid homeworkId)
    {
        var result = await _mediator.Send(new GetHomeworkDashboardQuery(homeworkId, GetUserId()));
        return result.Success ? Ok(result) : NotFound(result);
    }

    [HttpDelete("exams/{examId:guid}/questions/{questionId:guid}")]
    [HasPermission("exams.manage")]
    public async Task<IActionResult> DeleteExamQuestion(Guid examId, Guid questionId)
    {
        var result = await _mediator.Send(new DeleteExamQuestionCommand(examId, questionId, GetUserId()));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpDelete("exams/{examId:guid}/attempts/{attemptId:guid}")]
    [HasPermission("exams.manage")]
    public async Task<IActionResult> DeleteExamAttempt(Guid examId, Guid attemptId, [FromQuery] string? reason = null)
    {
        var result = await _mediator.Send(new DeleteExamAttemptCommand(examId, attemptId, GetUserId(), reason));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpPut("exams/{examId:guid}/questions/{questionId:guid}")]
    [HasPermission("exams.manage")]
    public async Task<IActionResult> UpdateExamQuestion(Guid examId, Guid questionId, [FromBody] UpdateExamQuestionCommand command)
    {
        command.ExamId = examId;
        command.ExamQuestionId = questionId;
        command.CurrentUserId = GetUserId();
        var result = await _mediator.Send(command);
        return result.Success ? Ok(result) : BadRequest(result);
    }

    // --- Questions ---
    [HttpGet("questions")]
    [HasPermission("exams.manage")]
    public async Task<IActionResult> ListQuestions([FromQuery] int page = 1, [FromQuery] int pageSize = 20, [FromQuery] string? search = null)
        => Ok(await _mediator.Send(new ListQuestionsQuery(page, pageSize, search, GetUserId())));

    [HttpPost("questions")]
    [HasPermission("exams.manage")]
    public async Task<IActionResult> CreateQuestion(CreateQuestionCommand command)
    {
        var result = await _mediator.Send(command with { CurrentUserId = GetUserId() });
        return result.Success ? CreatedAtAction(nameof(CreateQuestion), new { id = result.Data }, result) : BadRequest(result);
    }

    [HttpPost("questions/{id:guid}/audio")]
    [HasPermission("exams.manage")]
    public async Task<IActionResult> UploadQuestionAudio(Guid id, [FromForm] Microsoft.AspNetCore.Http.IFormFile audio)
    {
        if (audio == null || audio.Length == 0) return BadRequest(new { Success = false, Message = "No file uploaded" });

        var contentType = audio.ContentType?.ToLowerInvariant() ?? "";
        var extension = Path.GetExtension(audio.FileName)?.ToLowerInvariant() ?? "";

        var allowedExtensions = new[] { ".mp3", ".wav", ".m4a", ".webm", ".ogg", ".aac", ".amr", ".flac" };
        var isAudioExtension = allowedExtensions.Contains(extension);
        var isAudioMime = contentType.StartsWith("audio/");

        if (!isAudioMime || !isAudioExtension)
        {
            return BadRequest(ApiResponse.Fail("عذراً، يجب اختيار ملف صوتي فقط."));
        }

        using var ms = new MemoryStream();
        await audio.CopyToAsync(ms);
        var base64 = Convert.ToBase64String(ms.ToArray());

        var result = await _mediator.Send(new NaderGorge.Application.Features.Admin.Commands.UploadQuestionAudioCommand(id, base64, audio.FileName, GetUserId()));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpPost("essays/{essaySubmissionId:guid}/grade")]
    [HasPermission("exams.manage")]
    public async Task<IActionResult> GradeEssay(Guid essaySubmissionId, [FromBody] NaderGorge.Application.Features.Admin.Commands.GradeEssayCommand command)
    {
        if (essaySubmissionId != command.EssaySubmissionId) return BadRequest();
        var result = await _mediator.Send(command with { CurrentUserId = GetUserId() });
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpGet("essays/pending")]
    [HasPermission("exams.manage")]
    public async Task<IActionResult> GetPendingEssays(CancellationToken ct)
    {
        var list = await _mediator.Send(
            new NaderGorge.Application.Features.Admin.Essays.GetPendingEssaysCommand(GetUserId()),
            ct);
        return Ok(NaderGorge.Application.Common.ApiResponse<object>.Ok(list));
    }

    // --- Overrides ---
    [HttpPost("overrides/reset-watch")]
    [HasPermission("watch_requests.manage")]
    public async Task<IActionResult> ResetWatchLimit([FromBody] ResetWatchRequest dto)
    {
        var result = await _mediator.Send(new ResetWatchLimitCommand(dto.LessonVideoId, dto.StudentId, GetUserId()));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpPut("overrides/set-watch-count")]
    [HasPermission("watch_requests.manage")]
    public async Task<IActionResult> SetWatchCount([FromBody] SetWatchCountRequest dto)
    {
        var result = await _mediator.Send(new SetWatchCountCommand(dto.LessonVideoId, dto.StudentId, dto.NewWatchCount, GetUserId()));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    // --- Codes ---
    [HttpGet("codes/academic-subject-eligibilities")]
    [HasPermission("codes.manage")]
    public async Task<IActionResult> GetAcademicSubjectEligibilities(CancellationToken ct)
        => Ok(await _mediator.Send(new GetAcademicSubjectEligibilitiesQuery(), ct));

    [HttpPost("codes/bulk-generate")]
    [HasPermission("codes.manage")]
    public async Task<IActionResult> BulkGenerateCodes([FromBody] BulkGenerateRequest dto)
    {
        var result = await _mediator.Send(new BulkGenerateCodesCommand(
            GroupName: dto.GroupName,
            CodeType: dto.CodeType,
            Count: dto.Count,
            CodeLength: dto.CodeLength,
            AdminId: GetUserId(),
            PackageId: dto.PackageId,
            TermId: dto.TermId,
            ContentSectionId: dto.ContentSectionId,
            LessonId: dto.LessonId,
            ExamId: dto.ExamId,
            PublicExamProductId: dto.PublicExamProductId,
            VideoTypeId: dto.VideoTypeId,
            IncludeFutureVideos: dto.IncludeFutureVideos,
            VideoTargetIds: dto.VideoTargetIds,
            BalanceAmount: dto.BalanceAmount,
            TeacherId: dto.TeacherId,
            DiscountPercentage: dto.DiscountPercentage,
            RevenueOwner: dto.RevenueOwner,
            RevenueAllocationMode: dto.RevenueAllocationMode,
            RevenueAllocationValue: dto.RevenueAllocationValue,
            AccountingTiming: dto.AccountingTiming,
            ExpiresAt: dto.ExpiresAt,
            ExpireActivatedAccess: dto.ExpireActivatedAccess,
            AcademicScopes: dto.AcademicScopes,
            BalanceScope: dto.BalanceScope
        ));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    // Tracking endpoints

    [HttpGet("watch-requests/pending-count")]
    [HasPermission(WatchRequestAccess.ManagePermission)]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    public async Task<IActionResult> GetPendingWatchRequestCount(CancellationToken ct)
    {
        return Ok(await _mediator.Send(new GetPendingWatchRequestCountQuery(), ct));
    }

    [HttpGet("watch-requests")]
    [HasPermission(WatchRequestAccess.ManagePermission)]
    public async Task<IActionResult> GetWatchRequests(CancellationToken ct)
    {
        var result = await _mediator.Send(new NaderGorge.Application.Features.Admin.Queries.GetWatchRequestsQuery(), ct);
        return Ok(result);
    }

    [HttpPost("watch-requests/{id}/approve")]
    [HasPermission(WatchRequestAccess.ManagePermission)]
    public async Task<IActionResult> ApproveWatchRequest(Guid id, [FromBody] ApproveWatchRequestBody? request, CancellationToken ct)
    {
        var reason = request?.Reason;
        var addedViews = request?.AddedViews ?? 1;
        var result = await _mediator.Send(new NaderGorge.Application.Features.Admin.Commands.ApproveWatchRequestCommand(id, GetUserId(), reason, addedViews), ct);
        if (result.Success) return Ok(result);
        return BadRequest(result);
    }

    [HttpPost("watch-requests/{id}/reject")]
    [HasPermission(WatchRequestAccess.ManagePermission)]
    public async Task<IActionResult> RejectWatchRequest(Guid id, [FromBody] RejectWatchRequestBody? request, CancellationToken ct)
    {
        if (request == null || string.IsNullOrWhiteSpace(request.Reason))
        {
            return BadRequest(NaderGorge.Application.Common.ApiResponse<bool>.Fail("Rejection reason is required.", new List<string> { "REJECTION_REASON_REQUIRED" }));
        }
        var result = await _mediator.Send(new NaderGorge.Application.Features.Admin.Commands.RejectWatchRequestCommand(id, request.Reason.Trim()), ct);
        if (result.Success) return Ok(result);
        return BadRequest(result);
    }
    [HttpGet("settings/student-welcome-stats")]
    [HasPermission("settings.manage")]
    public async Task<IActionResult> GetStudentWelcomeStats(CancellationToken ct)
    {
        return Ok(await _mediator.Send(new NaderGorge.Application.Features.Student.Welcome.GetStudentWelcomeStatsQuery(), ct));
    }

    [HttpGet("settings")]
    [HasPermission("settings.manage")]
    public async Task<IActionResult> GetPlatformSettings()
    {
        var response = await _mediator.Send(new NaderGorge.Application.Features.Admin.Queries.GetPlatformSettingsQuery());
        return Ok(response);
    }

    [HttpPut("settings")]
    [HasPermission("settings.manage")]
    public async Task<IActionResult> UpdatePlatformSettings([FromBody] UpdateSettingsRequest req)
    {
        var response = await _mediator.Send(new NaderGorge.Application.Features.Admin.Commands.UpdatePlatformSettingsCommand(req.Settings));
        return Ok(response);
    }

    [HttpGet("bunny/libraries")]
    [HasPermission("settings.manage")]
    public async Task<IActionResult> GetBunnyStreamLibraries(CancellationToken ct)
        => Ok(await _mediator.Send(new GetBunnyStreamLibrariesQuery(), ct));

    [HttpGet("bunny/libraries/available")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> GetAvailableBunnyStreamLibraries(CancellationToken ct)
        => Ok(await _mediator.Send(new GetAvailableBunnyStreamLibrariesQuery(), ct));

    [HttpPost("bunny/libraries")]
    [HasPermission("settings.manage")]
    [HttpLogging(HttpLoggingFields.None)]
    public async Task<IActionResult> CreateBunnyStreamLibrary(
        [FromBody] CreateBunnyStreamLibraryRequest req,
        CancellationToken ct)
    {
        var response = await _mediator.Send(new CreateBunnyStreamLibraryCommand(
            req.Name,
            req.LibraryId,
            req.ApiKey,
            req.IsActive,
            GetUserId(),
            req.HlsCdnHostname,
            req.HlsTokenKey), ct);
        return response.Success ? StatusCode(StatusCodes.Status201Created, response) : BadRequest(response);
    }

    [HttpPut("bunny/libraries/{id:guid}")]
    [HasPermission("settings.manage")]
    [HttpLogging(HttpLoggingFields.None)]
    public async Task<IActionResult> UpdateBunnyStreamLibrary(
        Guid id,
        [FromBody] UpdateBunnyStreamLibraryRequest req,
        CancellationToken ct)
    {
        var response = await _mediator.Send(new UpdateBunnyStreamLibraryCommand(
            id,
            req.Name,
            req.LibraryId,
            req.ApiKey,
            req.IsActive,
            GetUserId(),
            req.HlsCdnHostname,
            req.HlsTokenKey), ct);
        return response.Success ? Ok(response) : BadRequest(response);
    }

    [HttpPatch("bunny/libraries/{id:guid}/status")]
    [HasPermission("settings.manage")]
    public async Task<IActionResult> SetBunnyStreamLibraryStatus(
        Guid id,
        [FromBody] SetBunnyStreamLibraryStatusRequest req,
        CancellationToken ct)
    {
        var response = await _mediator.Send(new SetBunnyStreamLibraryStatusCommand(id, req.IsActive, GetUserId()), ct);
        return response.Success ? Ok(response) : BadRequest(response);
    }

    [HttpDelete("bunny/libraries/{id:guid}")]
    [HasPermission("settings.manage")]
    public async Task<IActionResult> DeleteBunnyStreamLibrary(Guid id, CancellationToken ct)
    {
        var response = await _mediator.Send(new DeleteBunnyStreamLibraryCommand(id, GetUserId()), ct);
        if (response.Success) return Ok(response);
        return response.Errors?.Contains("BUNNY_LIBRARY_IN_USE") == true
            ? Conflict(response)
            : BadRequest(response);
    }

    [HttpPost("bunny/uploads/tus")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> CreateBunnyTusUpload([FromBody] CreateBunnyTusUploadRequest req, CancellationToken ct)
    {
        var response = await _mediator.Send(new CreateBunnyTusUploadCommand(
            req.TeacherId,
            req.PackageId,
            req.LessonId,
            req.Title,
            req.Order,
            req.MaxWatchCount,
            req.VideoTypeId,
            req.BunnyStreamLibraryId,
            req.IsActive,
            req.FileName,
            req.FileSizeBytes,
            GetUserId(),
            req.ExistingLessonVideoId,
            req.BunnyPlaybackMode), ct);
        return response.Success ? Ok(response) : BadRequest(response);
    }

    [HttpPost("bunny/uploads/{assetId:guid}/complete")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> CompleteBunnyUpload(Guid assetId, CancellationToken ct)
    {
        var response = await _mediator.Send(new CompleteBunnyUploadCommand(assetId, GetUserId()), ct);
        return response.Success ? Ok(response) : BadRequest(response);
    }

    [HttpPost("bunny/uploads/{assetId:guid}/cancel-replacement")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> CancelBunnyVideoReplacement(Guid assetId, CancellationToken ct)
    {
        var response = await _mediator.Send(new CancelBunnyVideoReplacementCommand(assetId, GetUserId()), ct);
        return response.Success ? Ok(response) : BadRequest(response);
    }

    [HttpPost("bunny/uploads/fetch")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> FetchBunnyVideo([FromBody] FetchBunnyVideoRequest req, CancellationToken ct)
    {
        var response = await _mediator.Send(new FetchBunnyVideoCommand(
            req.TeacherId,
            req.PackageId,
            req.LessonId,
            req.Title,
            req.Order,
            req.MaxWatchCount,
            req.VideoTypeId,
            req.BunnyStreamLibraryId,
            req.IsActive,
            req.SourceUrl,
            GetUserId(),
            req.ExistingLessonVideoId,
            req.BunnyPlaybackMode), ct);
        return response.Success ? Ok(response) : BadRequest(response);
    }

    [HttpPost("bunny/videos/{assetId:guid}/refresh-status")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> RefreshBunnyVideoStatus(Guid assetId, CancellationToken ct)
    {
        var response = await _mediator.Send(new RefreshBunnyVideoStatusCommand(assetId, GetUserId()), ct);
        return response.Success ? Ok(response) : BadRequest(response);
    }

    [HttpPost("bunny/usage/sync")]
    [HasPermission("settings.manage")]
    public async Task<IActionResult> SyncBunnyUsage([FromBody] SyncBunnyUsageRequest req, CancellationToken ct)
    {
        var response = await _mediator.Send(new SyncBunnyUsageCommand(
            req.PeriodStart,
            req.PeriodEnd,
            req.TeacherId,
            req.PackageId,
            req.ForceRefresh,
            GetUserId()), ct);
        return response.Success ? Ok(response) : BadRequest(response);
    }

    [HttpGet("bunny/reports/costs")]
    [HasPermission("settings.manage")]
    public async Task<IActionResult> GetBunnyCostReport([FromQuery] string month, [FromQuery] Guid? teacherId, [FromQuery] Guid? packageId, CancellationToken ct)
    {
        if (!DateTime.TryParse($"{month}-01", out var parsedMonth))
        {
            return BadRequest(ApiResponse.Fail("Month must be in yyyy-MM format."));
        }

        var periodStart = DateTime.SpecifyKind(parsedMonth.Date, DateTimeKind.Utc);
        var periodEnd = periodStart.AddMonths(1);
        var response = await _mediator.Send(new GetBunnyCostReportQuery(periodStart, periodEnd, teacherId, packageId), ct);
        return response.Success ? Ok(response) : BadRequest(response);
    }

    // --- Roles CRUD ---
    [HttpGet("roles")]
    [HasPermission("roles.manage")]
    public async Task<IActionResult> ListRoles(CancellationToken ct)
        => Ok(await _mediator.Send(new ListRolesQuery(), ct));

    [HttpPost("roles")]
    [HasPermission("roles.manage")]
    public async Task<IActionResult> CreateRole([FromBody] CreateRoleDto dto, CancellationToken ct)
    {
        var result = await _mediator.Send(new CreateRoleCommand(dto.Name, dto.Permissions, dto.AllowedDomain, dto.AllowedNavbarItems), ct);
        return result.Success ? StatusCode(201, result) : BadRequest(result);
    }

    [HttpPut("roles/{id:guid}")]
    [HasPermission("roles.manage")]
    public async Task<IActionResult> UpdateRole(Guid id, [FromBody] UpdateRoleDto dto, CancellationToken ct)
    {
        var result = await _mediator.Send(new UpdateRoleCommand(id, dto.Name, dto.Permissions, dto.AllowedDomain, dto.AllowedNavbarItems, GetUserId()), ct);
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpDelete("roles/{id:guid}")]
    [HasPermission("roles.manage")]
    public async Task<IActionResult> DeleteRole(Guid id, CancellationToken ct)
    {
        var result = await _mediator.Send(new DeleteRoleCommand(id), ct);
        return result.Success ? Ok(result) : BadRequest(result);
    }

    // --- Subjects ---
    [HttpGet("subjects")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> GetSubjects([FromQuery] Guid? teacherId)
        => Ok(await _mediator.Send(new GetSubjectsQuery(teacherId)));

    [HttpGet("subjects/{id:guid}")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> GetSubjectById(Guid id)
        => Ok(await _mediator.Send(new GetSubjectByIdQuery(id)));

    [HttpPost("subjects")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> CreateSubject([FromBody] CreateSubjectCommand command)
    {
        var result = await _mediator.Send(command);
        return result.Success ? CreatedAtAction(nameof(CreateSubject), new { id = result.Data }, result) : BadRequest(result);
    }

    [HttpPut("subjects/{id:guid}")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> UpdateSubject(Guid id, [FromBody] UpdateSubjectRequest dto)
    {
        var result = await _mediator.Send(new UpdateSubjectCommand(id, dto.Name, dto.Description));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpDelete("subjects/{id:guid}")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> DeleteSubject(Guid id)
    {
        var result = await _mediator.Send(new DeleteSubjectCommand(id));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    // --- Teachers ---
    [HttpGet("teachers")]
    [HasPermission("users.manage")]
    public async Task<IActionResult> GetTeachers()
        => Ok(await _mediator.Send(new GetTeachersQuery()));

    [HttpGet("teachers/{id:guid}")]
    [HasPermission("users.manage")]
    public async Task<IActionResult> GetTeacherById(Guid id)
        => Ok(await _mediator.Send(new GetTeacherByIdQuery(id)));

    [HttpGet("teachers/{id:guid}/active-photo")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> GetActiveTeacherPhoto(Guid id)
        => Ok(await _mediator.Send(new GetActiveTeacherPhotoQuery(id)));

    [HttpGet("teachers/{id:guid}/photos")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> GetTeacherPhotos(Guid id)
        => Ok(await _mediator.Send(new GetTeacherPhotosQuery(id)));

    [HttpPost("teachers/{id:guid}/photos/{photoId:guid}/active")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> SetTeacherPhotoActive(Guid id, Guid photoId)
    {
        var result = await _mediator.Send(new SetTeacherPhotoActiveCommand(id, photoId));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpDelete("teachers/{id:guid}/photos/{photoId:guid}")]
    [HasPermission("content.manage")]
    public async Task<IActionResult> DeleteTeacherPhoto(Guid id, Guid photoId)
    {
        var result = await _mediator.Send(new DeleteTeacherPhotoCommand(id, photoId));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpPost("teachers")]
    [HasPermission("users.manage")]
    public async Task<IActionResult> CreateTeacher([FromBody] CreateTeacherProfileCommand command)
    {
        var result = await _mediator.Send(command with { ActorUserId = User.RequireUserId() });
        return result.Success ? CreatedAtAction(nameof(CreateTeacher), new { id = result.Data }, result) : BadRequest(result);
    }

    [HttpPut("teachers/{id:guid}")]
    [HasPermission("users.manage")]
    public async Task<IActionResult> UpdateTeacher(Guid id, [FromBody] UpdateTeacherProfileRequestDto dto)
    {
        var result = await _mediator.Send(new UpdateTeacherProfileCommand(
            id, GetUserId(), dto.FullName, dto.PhoneNumber, dto.NewPassword, dto.Bio, dto.Specialization,
            dto.CommissionRate, dto.ProfileImageUrl, dto.ContactInfo, dto.SubjectIds, dto.AssistantPhoneNumbers,
            dto.FacebookUrl, dto.YouTubeUrl, dto.TelegramUrl, dto.IntroVideoUrl, dto.ShowOnLanding, dto.IsVisibleToStudents,
            dto.IsContentVisibleToStudents));
        return result.Success ? Ok(result) : BadRequest(result);
    }

    [HttpGet("teachers/{id:guid}/stats")]
    [HasPermission("users.manage")]
    public async Task<IActionResult> GetTeacherProfileStats(Guid id)
        => Ok(await _mediator.Send(new GetTeacherProfileStatsQuery(id)));

    [HttpGet("teachers/{id:guid}/students")]
    [HasPermission("users.manage")]
    public async Task<IActionResult> GetTeacherStudents(Guid id, [FromQuery] int page = 1, [FromQuery] int pageSize = 20)
        => Ok(await _mediator.Send(new GetTeacherStudentsQuery(id, page, pageSize)));

    [HttpGet("teachers/{id:guid}/essays")]
    [HasPermission("users.manage")]
    public async Task<IActionResult> GetTeacherEssays(Guid id, [FromQuery] int page = 1, [FromQuery] int pageSize = 20)
        => Ok(await _mediator.Send(new GetTeacherEssaysQuery(id, page, pageSize)));

    [HttpGet("teachers/{id:guid}/activations")]
    [HasPermission("users.manage")]
    public async Task<IActionResult> GetTeacherActivations(Guid id, [FromQuery] int page = 1, [FromQuery] int pageSize = 20)
        => Ok(await _mediator.Send(new GetTeacherActivationsQuery(id, page, pageSize)));

}

public record UpdateSubjectRequest(string Name, string Description);
public record UpdateTeacherProfileRequestDto(
    string FullName,
    string PhoneNumber,
    string? NewPassword,
    string Bio,
    string Specialization,
    decimal CommissionRate,
    string? ProfileImageUrl,
    string ContactInfo,
    List<Guid> SubjectIds,
    string? AssistantPhoneNumbers = null,
    string? FacebookUrl = null,
    string? YouTubeUrl = null,
    string? TelegramUrl = null,
    string? IntroVideoUrl = null,
    bool ShowOnLanding = true,
    bool IsVisibleToStudents = true,
    bool IsContentVisibleToStudents = true);

public record CreateRoleDto(string Name, List<string> Permissions, string AllowedDomain, List<string> AllowedNavbarItems);
public record UpdateRoleDto(string Name, List<string> Permissions, string AllowedDomain, List<string> AllowedNavbarItems);

public record UpdateUserStatusRequest(string Status);
public record UpdateUserRolesRequest(string[] Roles);
public record ResetWatchRequest(Guid LessonVideoId, Guid StudentId);
public record SetWatchCountRequest(Guid LessonVideoId, Guid StudentId, int NewWatchCount);
public record RejectWatchRequestBody(string? Reason);
public record ApproveWatchRequestBody(string? Reason, int? AddedViews = null);

public record ToggleStudentStatusRequest(bool IsActive, string? Reason);
public record OverrideVideoLimitRequest(Guid VideoId, int AddedViews, string Reason);
public record GamificationAdjustmentRequest(int Points, string Reason);
public record BalanceAdjustmentRequest(
    decimal Amount,
    string Reason,
    string? Scope = null,
    string? Operation = null,
    Guid? TeacherId = null);
public record CancelPackageRequest(bool RefundBalance, string? Reason = null);
public record BulkGenerateRequest(
    string GroupName,
    Domain.Enums.CodeType CodeType,
    int Count,
    int CodeLength,
    Guid? PackageId = null,
    Guid? TermId = null,
    Guid? ContentSectionId = null,
    Guid? LessonId = null,
    Guid? ExamId = null,
    Guid? PublicExamProductId = null,
    Guid? VideoTypeId = null,
    bool IncludeFutureVideos = true,
    List<Guid>? VideoTargetIds = null,
    decimal? BalanceAmount = null,
    Guid? TeacherId = null,
    decimal? DiscountPercentage = null,
    Domain.Enums.SalesOwnerType? RevenueOwner = null,
    Domain.Enums.TeacherAllocationMode? RevenueAllocationMode = null,
    decimal? RevenueAllocationValue = null,
    Domain.Enums.CodeAccountingTiming AccountingTiming = Domain.Enums.CodeAccountingTiming.OnActivation,
    DateTime? ExpiresAt = null,
    bool ExpireActivatedAccess = true,
    IReadOnlyList<AcademicScopeDto>? AcademicScopes = null,
    string? BalanceScope = null
);
public record UpdateCodeGroupSettingsRequest(
    string? Name = null,
    Guid? TeacherId = null,
    DateTime? ExpiresAt = null,
    Domain.Enums.SalesOwnerType? RevenueOwner = null,
    Domain.Enums.TeacherAllocationMode? RevenueAllocationMode = null,
    decimal? RevenueAllocationValue = null,
    Domain.Enums.CodeAccountingTiming AccountingTiming = Domain.Enums.CodeAccountingTiming.OnActivation
);
public record RemoveUnusedCodesRequest(bool KeepEmptyGroup = true);
public record CreateBunnyStreamLibraryRequest(string Name, string LibraryId, string ApiKey, bool IsActive = true, string? HlsCdnHostname = null, string? HlsTokenKey = null);
public record UpdateBunnyStreamLibraryRequest(string Name, string LibraryId, string? ApiKey, bool IsActive, string? HlsCdnHostname = null, string? HlsTokenKey = null);
public record SetBunnyStreamLibraryStatusRequest(bool IsActive);
public record CreateBunnyTusUploadRequest(Guid? TeacherId, Guid? PackageId, Guid LessonId, string Title, int Order, int MaxWatchCount, Guid VideoTypeId, Guid BunnyStreamLibraryId, bool IsActive, string? FileName, long? FileSizeBytes, Guid? ExistingLessonVideoId = null, Domain.Enums.BunnyPlaybackMode BunnyPlaybackMode = Domain.Enums.BunnyPlaybackMode.BunnyPlayer);
public record FetchBunnyVideoRequest(Guid? TeacherId, Guid? PackageId, Guid LessonId, string Title, int Order, int MaxWatchCount, Guid VideoTypeId, Guid BunnyStreamLibraryId, bool IsActive, string SourceUrl, Guid? ExistingLessonVideoId = null, Domain.Enums.BunnyPlaybackMode BunnyPlaybackMode = Domain.Enums.BunnyPlaybackMode.BunnyPlayer);
public record SyncBunnyUsageRequest(DateTime PeriodStart, DateTime PeriodEnd, Guid? TeacherId, Guid? PackageId, bool ForceRefresh);
public record UpdateVideoRequest(
    string Title,
    string Provider,
    string UrlOrEmbedCode,
    int Order,
    int Limit,
    Guid VideoTypeId,
    Guid? BunnyStreamLibraryId,
    bool? IsActive = null,
    Domain.Enums.BunnyPlaybackMode BunnyPlaybackMode = Domain.Enums.BunnyPlaybackMode.BunnyPlayer)
{
    public bool PreserveSourceDerivedData { get; init; }
    public bool? YouTubeQualityEnabled { get; init; }
    public bool? YouTubeHlsEnabled { get; init; }
}
public record AttachHomeworkRequest(
    string Title,
    string Instructions,
    bool IsMandatory,
    bool IsRandomized,
    int RequiredPointsToPass,
    decimal TotalScore,
    List<AttachHomeworkQuestionDto> Questions,
    DateOnly? HomeworkComingSoonOn = null,
    NaderGorge.Application.Features.Assessments.AssessmentParentNotificationSettings? ParentNotification = null,
    bool ShowResultsWhileEssayPending = false,
    Domain.Enums.ExamEssayGradingMode EssayGradingMode = Domain.Enums.ExamEssayGradingMode.AutomaticFullCredit,
    bool SingleAttemptOnly = false, bool ShowScoreToStudents = true, bool ShowAnswersToStudents = true);
public record LinkLessonExamRequest(Guid? ExamId);
public record GenerateLessonMimGameRequest(Guid SourceVideoId);
public record SetContentStatusRequest(bool IsActive);
public record SetLessonHomeworkComingSoonRequest(DateOnly? ExpectedOn);
public record UpdateTermDto(string Title, int Order, decimal Price, IReadOnlyList<AcademicScopeDto>? AcademicScopes = null);
public record UpdateSectionDto(string Title, int Order, decimal Price, IReadOnlyList<AcademicScopeDto>? AcademicScopes = null);
public record UpdateLessonDto(string Title, string Summary, int Order, decimal Price, IReadOnlyList<AcademicScopeDto>? AcademicScopes = null);
public record UpdatePackageDto(
    string Name,
    string Description,
    decimal Price,
    bool IsActive,
    IReadOnlyList<AcademicScopeDto>? AcademicScopes = null,
    AiOutputLanguage? AiOutputLanguage = null,
    bool? AllowFullPackagePurchase = null,
    bool? ShowWhenUnavailable = null);
public record SetContentArchiveStateRequest(ContentArchiveMode ArchiveMode, bool FreezeExistingSubscribers = false);
public record UpsertPackageCodeProfileRequest(
    PackageCodePageProfileStatus Status,
    string? HeroEyebrow,
    string? HeroTitle,
    string? HeroDescription,
    string? OfferTitle,
    string? OfferDescription,
    string? ActivationTitle,
    string? ActivationDescription,
    string? SupportTitle,
    string? SupportDescription,
    string? ThemeAccentKey
);
public record AddQuestionsToExamRequest(List<InlineExamQuestionDto> Questions);
public record UploadTeacherPhotoRequest(Guid TeacherId, string Base64Image, string FileName);
public record MindmapStyleRequest(IReadOnlyCollection<string>? VisualStyles, IReadOnlyCollection<string>? TeacherStyles);
public record UploadTeacherProfileImageRequest(Guid TeacherId, string Base64Image, string FileName);
public record UpdateSettingsRequest(Dictionary<string, string> Settings);
public record UpdateStudentProfileRequest(
    string? FullName, string? Phone, string? ParentPhone, string? SecondaryPhone, string? MotherPhone,
    string? SecondaryParentPhone, string? Nationality, string? Governorate, string? District,
    string? Address, string? SchoolName, string? DateOfBirth, string? FatherDateOfBirth, string? MotherDateOfBirth,
    string? Gender, string? EducationStage, string? GradeLevel, string? StudyTrack, string? SchoolType,
    string? StudentCode, bool? IsFatherAlive, bool? IsMotherAlive
);
public record UpdateStaffProfileRequest(string FullName, string PhoneNumber);
public record AdminResetPasswordRequest(string NewPassword);
public record AddStudentNoteRequest(string Content, bool IsPinned);
public record AdminCreateUserRequest(
    string FullName,
    string PhoneNumber,
    string Password,
    string Role,
    List<Guid>? PackageIds
);

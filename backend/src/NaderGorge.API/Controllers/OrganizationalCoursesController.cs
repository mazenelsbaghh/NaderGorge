using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using NaderGorge.API.Extensions;
using NaderGorge.Application.Features.Content.Queries;

namespace NaderGorge.API.Controllers;

[ApiController]
[Route("api/admin/content/organizational-courses")]
[Authorize]
[HasPermission("content.manage")]
public sealed class OrganizationalCoursesController(ISender sender) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> List(CancellationToken ct)
    {
        var courses = await sender.Send(new GetOrganizationalCoursesQuery(User.RequireUserId()), ct);
        return courses.Success ? Ok(courses) : StatusCode(StatusCodes.Status403Forbidden, courses);
    }
}

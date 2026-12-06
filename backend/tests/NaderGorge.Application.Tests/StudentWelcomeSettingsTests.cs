using Microsoft.Extensions.Caching.Memory;
using NaderGorge.Application.Common;
using NaderGorge.Application.Features.Admin.Commands;

namespace NaderGorge.Application.Tests;

public sealed class StudentWelcomeSettingsTests
{
    [Fact]
    public async Task InvalidWelcomeStateRejectsTheEntireSettingsUpdate()
    {
        await using var db = TestAppDbContextFactory.Create();
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var handler = new UpdatePlatformSettingsCommandHandler(db, new CachedPlatformSettingsReader(cache, db));
        var response = await handler.Handle(new(new()
        {
            [PlatformSettingKeys.PlatformName] = "Must remain unchanged",
            [PlatformSettingKeys.StudentWelcomeEnabled] = "invalid"
        }), default);
        Assert.False(response.Success);
        Assert.Empty(db.PlatformSettings);
    }
}

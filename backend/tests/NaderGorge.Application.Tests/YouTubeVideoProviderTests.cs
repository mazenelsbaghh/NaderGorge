using NaderGorge.Infrastructure.Providers;
using Xunit;

namespace NaderGorge.Application.Tests;

public sealed class YouTubeVideoProviderTests
{
    [Theory]
    [InlineData("https://youtube.com/shorts/_N3niZUP_gs", "_N3niZUP_gs")]
    [InlineData("https://www.youtube.com/shorts/IdxH0KDR6Sg?si=share#t=5", "IdxH0KDR6Sg")]
    [InlineData("https://m.youtube.com/shorts/_N3niZUP_gs/", "_N3niZUP_gs")]
    [InlineData("YOUTUBE.COM/SHORTS/IdxH0KDR6Sg", "IdxH0KDR6Sg")]
    [InlineData("<iframe src=\"https://www.youtube.com/shorts/_N3niZUP_gs\"></iframe>", "_N3niZUP_gs")]
    [InlineData("https://www.youtube.com/watch?feature=share&v=_N3niZUP_gs", "_N3niZUP_gs")]
    [InlineData("https://youtu.be/IdxH0KDR6Sg?t=5", "IdxH0KDR6Sg")]
    [InlineData("https://www.youtube.com/embed/_N3niZUP_gs?rel=0", "_N3niZUP_gs")]
    [InlineData("https://youtube.com/v/_N3niZUP_gs", "_N3niZUP_gs")]
    [InlineData("IdxH0KDR6Sg", "IdxH0KDR6Sg")]
    public void Shorts_and_existing_link_formats_produce_the_player_video_id(string source, string expected)
    {
        Assert.Equal(expected, new YouTubeVideoProvider().ExtractVideoId(source));
    }
}

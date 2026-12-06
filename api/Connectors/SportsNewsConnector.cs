using Microsoft.Extensions.Options;

namespace api.Connectors;

// Same settings as News, under "SportsNews" (SportsNews__Feeds__0__Url in the pod),
// with more headlines per feed: there are only two big sources, not seven.
public class SportsNewsOptions : NewsOptions
{
    public new const string Section = "SportsNews";

    public SportsNewsOptions()
    {
        MaxItems = 14;
        MaxPerFeed = 8;
        MaxAgeHours = 48;
    }

    public static readonly NewsFeed[] DefaultSportsFeeds =
    [
        new() { Name = "ESPN", Url = "https://www.espn.com/espn/rss/news" },
        new() { Name = "CBS Sports", Url = "https://www.cbssports.com/rss/headlines/" },
    ];
}

// Sports headlines for the left column of the Sports page. Everything (fetching,
// refresh interval, one feed failing) works exactly like the board's tech news;
// only the key and the feeds differ.
public class SportsNewsConnector(
    IHttpClientFactory httpFactory,
    IOptions<SportsNewsOptions> options,
    TimeProvider time,
    ILogger<NewsConnector>? logger = null)
    : NewsConnector(httpFactory, Options.Create<NewsOptions>(options.Value), time, logger)
{
    public override string Key => "sportsNews";
    public override string DisplayName => "Sports news";
    protected override NewsFeed[] DefaultFeeds => SportsNewsOptions.DefaultSportsFeeds;
}

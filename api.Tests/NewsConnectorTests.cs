using System.Net;
using api.Connectors;
using api.Sources;
using Microsoft.Extensions.Options;
using Microsoft.Extensions.Time.Testing;

namespace api.Tests;

public class NewsConnectorTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 5, 18, 0, 0, TimeSpan.Zero);
    private readonly FakeTimeProvider time = new(Now);

    private const string Rss = """
        <?xml version="1.0" encoding="UTF-8"?>
        <rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/">
          <channel>
            <title>Example</title>
            <item>
              <title>New model tops benchmarks &amp; <em>ships</em> today</title>
              <link>https://example.com/model</link>
              <pubDate>Sat, 05 Dec 2026 16:30:00 +0000</pubDate>
            </item>
            <item>
              <title>Older story</title>
              <link> https://example.com/older </link>
              <pubDate>Fri, 04 Dec 2026 09:00:00 EST</pubDate>
            </item>
            <item>
              <title>Sneaky</title>
              <link>javascript:alert(1)</link>
              <pubDate>Sat, 05 Dec 2026 17:00:00 +0000</pubDate>
            </item>
          </channel>
        </rss>
        """;

    private const string Atom = """
        <?xml version="1.0" encoding="utf-8"?>
        <feed xmlns="http://www.w3.org/2005/Atom">
          <title>Example Atom</title>
          <entry>
            <title type="html">Chip export rules change</title>
            <link rel="replies" href="https://example.org/comments"/>
            <link rel="alternate" type="text/html" href="https://example.org/chips"/>
            <published>2026-12-05T15:00:00-05:00</published>
            <updated>2026-12-05T15:10:00-05:00</updated>
          </entry>
        </feed>
        """;

    [Fact]
    public void Parse_Rss_CleansTitles_AndDropsNonWebLinks()
    {
        var items = NewsConnector.Parse(Rss, "Example");

        Assert.Equal(2, items.Count); // the javascript: link is left out
        Assert.Equal("New model tops benchmarks & ships today", items[0].Title);
        Assert.Equal("https://example.com/model", items[0].Url);
        Assert.Equal(new DateTimeOffset(2026, 12, 5, 16, 30, 0, TimeSpan.Zero), items[0].Published);
        Assert.Equal("https://example.com/older", items[1].Url);
    }

    [Fact]
    public void Parse_Atom_UsesTheAlternateLinkAndPublishedDate()
    {
        var item = Assert.Single(NewsConnector.Parse(Atom, "Atom"));

        Assert.Equal("https://example.org/chips", item.Url);
        Assert.Equal(new DateTimeOffset(2026, 12, 5, 20, 0, 0, TimeSpan.Zero), item.Published);
    }

    [Fact]
    public void Parse_IgnoresDtdEntities()
    {
        const string evil = """
            <?xml version="1.0"?>
            <!DOCTYPE rss [ <!ENTITY x "boom"> ]>
            <rss><channel><item><title>Hi</title><link>https://a.test/</link><pubDate>Sat, 05 Dec 2026 16:30:00 +0000</pubDate></item></channel></rss>
            """;
        Assert.Single(NewsConnector.Parse(evil, "x"));
    }

    [Fact]
    public void Pick_NewestFirst_NoRepeats_FewPerFeed_NothingStale()
    {
        NewsItem Item(string title, string source, double hoursAgo, string? url = null) =>
            new(title, url ?? $"https://{source}.test/{title.GetHashCode()}", source, Now.AddHours(-hoursAgo));
        var items = new[]
        {
            Item("A1", "a", 1), Item("A2", "a", 2), Item("A3", "a", 3), // only two from a
            Item("Big launch!", "b", 1.5),
            Item("big launch", "c", 0.5), // the same story again
            Item("Ancient", "d", 100), // older than MaxAgeHours
            Item("From the future", "d", -5),
        };

        var picked = NewsConnector.Pick(items, Now, new NewsOptions { MaxItems = 8, MaxPerFeed = 2, MaxAgeHours = 72 });

        Assert.Equal(["big launch", "A1", "A2"], picked.Select(i => i.Title));
    }

    [Fact]
    public async Task Fetch_OneFeedDown_ShowsTheRest()
    {
        var http = new FakeHttp(request => request.RequestUri!.Host == "up.test"
            ? new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(Rss) }
            : FakeHttp.Status(HttpStatusCode.InternalServerError));
        var connector = Connector(http, ("Up", "https://up.test/feed"), ("Down", "https://down.test/feed"));

        var news = (NewsSummary)await connector.FetchAsync(CancellationToken.None);

        Assert.Equal(["Up", "Up"], news.Items.Select(i => i.Source));
        Assert.Equal(["Down"], news.FailedFeeds);
    }

    [Fact]
    public async Task Fetch_AfterAFeedFails_TriesAgainSooner()
    {
        var http = new FakeHttp(request => request.RequestUri!.Host == "up.test"
            ? new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(Rss) }
            : FakeHttp.Status(HttpStatusCode.InternalServerError));
        var connector = Connector(http, ("Up", "https://up.test/feed"), ("Down", "https://down.test/feed"));

        await connector.FetchAsync(CancellationToken.None);
        time.Advance(TimeSpan.FromMinutes(3));
        await connector.FetchAsync(CancellationToken.None);

        Assert.Equal(4, http.Requests.Count); // both feeds, twice
    }

    [Fact]
    public async Task Fetch_AllFeedsDown_IsAnError()
    {
        var http = new FakeHttp(_ => FakeHttp.Status(HttpStatusCode.BadGateway));
        var connector = Connector(http, ("Down", "https://down.test/feed"));

        await Assert.ThrowsAsync<SourceException>(() => connector.FetchAsync(CancellationToken.None));
    }

    [Fact]
    public async Task Fetch_ReusesHeadlinesUntilTheRefreshInterval()
    {
        var http = new FakeHttp(_ => new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(Atom) });
        var connector = Connector(http, ("Atom", "https://atom.test/feed"));

        await connector.FetchAsync(CancellationToken.None);
        time.Advance(TimeSpan.FromMinutes(14));
        await connector.FetchAsync(CancellationToken.None);
        Assert.Single(http.Requests);

        time.Advance(TimeSpan.FromMinutes(2));
        await connector.FetchAsync(CancellationToken.None);
        Assert.Equal(2, http.Requests.Count);
    }

    [Fact]
    public void NoFeedsConfigured_UsesTheDefaults()
    {
        var connector = new NewsConnector(new FakeHttp(_ => FakeHttp.Status(HttpStatusCode.OK)).Factory("https://x.test/"),
            Options.Create(new NewsOptions()), time);
        Assert.True(connector.IsConfigured);
        Assert.False(new NewsConnector(new FakeHttp(_ => FakeHttp.Status(HttpStatusCode.OK)).Factory("https://x.test/"),
            Options.Create(new NewsOptions { Enabled = false }), time).IsConfigured);
    }

    private NewsConnector Connector(FakeHttp http, params (string Name, string Url)[] feeds) => new(
        http.Factory("https://unused.test/"),
        Options.Create(new NewsOptions { Feeds = feeds.Select(f => new NewsFeed { Name = f.Name, Url = f.Url }).ToArray() }),
        time);
}

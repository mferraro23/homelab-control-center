using System.Net;
using System.Text.RegularExpressions;
using System.Xml;
using System.Xml.Linq;
using api.Sources;
using Microsoft.Extensions.Options;

namespace api.Connectors;

public class NewsFeed
{
    public string Name { get; set; } = "";
    public string Url { get; set; } = "";
}

public class NewsOptions
{
    public const string Section = "News";

    // Off: no news in the board's left column, and the API makes no outside calls for it.
    public bool Enabled { get; set; } = true;

    // RSS or Atom feeds. Empty: DefaultFeeds below. To change them in the pod, set
    // News__Feeds__0__Name / News__Feeds__0__Url and so on.
    public NewsFeed[]? Feeds { get; set; }

    // How many headlines to send, newest first, and at most how many from one feed,
    // so one busy site can't fill the list.
    public int MaxItems { get; set; } = 8;
    public int MaxPerFeed { get; set; } = 2;

    // Headlines older than this are left out: the list is for what's new.
    public int MaxAgeHours { get; set; } = 72;

    public int RefreshMinutes { get; set; } = 15;

    // AI first, from sources that report rather than rewrite. Hacker News with a high
    // points bar catches the big tech stories of the day whatever site broke them.
    public static readonly NewsFeed[] DefaultFeeds =
    [
        new() { Name = "Hacker News", Url = "https://hnrss.org/frontpage?points=300" },
        new() { Name = "The Verge", Url = "https://www.theverge.com/rss/ai-artificial-intelligence/index.xml" },
        new() { Name = "Ars Technica", Url = "https://arstechnica.com/ai/feed/" },
        new() { Name = "TechCrunch", Url = "https://techcrunch.com/category/artificial-intelligence/feed/" },
        new() { Name = "MIT Tech Review", Url = "https://www.technologyreview.com/topic/artificial-intelligence/feed" },
        new() { Name = "OpenAI", Url = "https://openai.com/news/rss.xml" },
        new() { Name = "Google DeepMind", Url = "https://deepmind.google/blog/rss.xml" },
    ];
}

public record NewsItem(string Title, string Url, string Source, DateTimeOffset Published);

public record NewsSummary(
    IReadOnlyList<NewsItem> Items,
    IReadOnlyList<string> FailedFeeds); // feeds that didn't answer this time; the rest still show

// Tech and AI headlines for the board's left column, from public RSS/Atom feeds.
// Fetched every 15 minutes, not every poll. One feed failing just leaves it out;
// only all of them failing counts as an error.
public partial class NewsConnector(
    IHttpClientFactory httpFactory,
    IOptions<NewsOptions> options,
    TimeProvider time,
    ILogger<NewsConnector>? logger = null) : IDataSource
{
    public const string HttpClientName = "news";

    private NewsSummary? _last;
    private DateTimeOffset _nextFetch = DateTimeOffset.MinValue;

    // When a feed didn't answer, try again this soon rather than waiting the full
    // RefreshMinutes: feeds are often just slow once.
    public static readonly TimeSpan RetryFailedAfter = TimeSpan.FromMinutes(2);

    // Virtual so SportsNewsConnector can reuse all of this with its own key and feeds.
    public virtual string Key => "news";
    public virtual string DisplayName => "News";
    public bool IsConfigured => options.Value.Enabled && Feeds.Length > 0;

    protected virtual NewsFeed[] DefaultFeeds => NewsOptions.DefaultFeeds;

    private NewsFeed[] Feeds => options.Value.Feeds is { Length: > 0 } feeds ? feeds : DefaultFeeds;

    public async Task<object> FetchAsync(CancellationToken ct)
    {
        var now = time.GetUtcNow();
        if (_last is not null && now < _nextFetch) return _last;

        var http = httpFactory.CreateClient(HttpClientName);
        var results = await Task.WhenAll(Feeds.Select(async feed =>
        {
            try
            {
                var xml = await http.GetStringAsync(feed.Url, ct);
                return (feed.Name, Items: Parse(xml, feed.Name), Failed: false);
            }
            catch (Exception ex) when (ex is HttpRequestException or XmlException or TaskCanceledException && !ct.IsCancellationRequested)
            {
                logger?.LogInformation("News feed {Feed} failed: {Message}", feed.Name, ex.Message);
                return (feed.Name, Items: (IReadOnlyList<NewsItem>)[], Failed: true);
            }
        }));

        if (results.All(r => r.Failed))
        {
            // Keep showing the last headlines (the poller keeps old data on errors).
            throw new SourceException("None of the news feeds answered. Can the API reach the internet?");
        }

        _last = new NewsSummary(
            Pick(results.SelectMany(r => r.Items), now, options.Value),
            results.Where(r => r.Failed).Select(r => r.Name).ToList());
        _nextFetch = now + (_last.FailedFeeds.Count > 0 ? RetryFailedAfter : TimeSpan.FromMinutes(options.Value.RefreshMinutes));
        return _last;
    }

    // Newest first, no repeats (the same story from two feeds), a few per feed at most.
    public static IReadOnlyList<NewsItem> Pick(IEnumerable<NewsItem> items, DateTimeOffset now, NewsOptions options)
    {
        var seen = new HashSet<string>();
        var perFeed = new Dictionary<string, int>();
        var picked = new List<NewsItem>();
        foreach (var item in items
                     .Where(i => now - i.Published <= TimeSpan.FromHours(options.MaxAgeHours))
                     .Where(i => i.Published <= now.AddHours(1)) // a wrong future date would pin it to the top
                     .OrderByDescending(i => i.Published))
        {
            if (!seen.Add(Normalize(item.Title)) || !seen.Add(item.Url)) continue;
            var count = perFeed.GetValueOrDefault(item.Source);
            if (count >= options.MaxPerFeed) continue;
            perFeed[item.Source] = count + 1;
            picked.Add(item);
            if (picked.Count >= options.MaxItems) break;
        }
        return picked;
    }

    // RSS 2.0 (<item>) or Atom (<entry>). Elements are matched by local name, so
    // namespaces (Atom's, dc:date) don't matter.
    public static IReadOnlyList<NewsItem> Parse(string xml, string source)
    {
        // No DTDs: a feed is data from the internet, and entity tricks (XXE, "billion
        // laughs") need a DTD to work.
        var settings = new XmlReaderSettings { DtdProcessing = DtdProcessing.Ignore, XmlResolver = null };
        using var reader = XmlReader.Create(new StringReader(xml), settings);
        var doc = XDocument.Load(reader);

        var items = new List<NewsItem>();
        foreach (var entry in doc.Descendants().Where(e => e.Name.LocalName is "item" or "entry"))
        {
            var title = CleanTitle(Child(entry, "title")?.Value);
            var url = Link(entry);
            var published = Date(Child(entry, "pubDate") ?? Child(entry, "published") ?? Child(entry, "updated") ?? Child(entry, "date"));
            if (title is null || url is null || published is null) continue;
            items.Add(new NewsItem(title, url, source, published.Value));
        }
        return items;
    }

    private static XElement? Child(XElement parent, string localName) =>
        parent.Elements().FirstOrDefault(e => e.Name.LocalName == localName);

    // RSS: <link>url</link>. Atom: <link rel="alternate" href="url"/> (rel may be left out).
    // Only http(s): the browser renders it as a link, so "javascript:" must never get through.
    private static string? Link(XElement entry)
    {
        var links = entry.Elements().Where(e => e.Name.LocalName == "link").ToList();
        var raw = links
            .Select(l => (string?)l.Attribute("href") is { } href
                ? ((string?)l.Attribute("rel") ?? "alternate") == "alternate" ? href : null
                : l.Value)
            .FirstOrDefault(v => !string.IsNullOrWhiteSpace(v));
        return Uri.TryCreate(raw?.Trim(), UriKind.Absolute, out var uri) && (uri.Scheme == Uri.UriSchemeHttps || uri.Scheme == Uri.UriSchemeHttp)
            ? uri.ToString()
            : null;
    }

    private static DateTimeOffset? Date(XElement? element)
    {
        var text = element?.Value.Trim();
        if (string.IsNullOrEmpty(text)) return null;
        if (DateTimeOffset.TryParse(text, System.Globalization.CultureInfo.InvariantCulture,
                System.Globalization.DateTimeStyles.AssumeUniversal, out var date)) return date;
        // RSS dates sometimes end in a zone name .NET won't parse ("EST"): try without it.
        var withoutZone = TrailingZone().Replace(text, "");
        return DateTimeOffset.TryParse(withoutZone, System.Globalization.CultureInfo.InvariantCulture,
            System.Globalization.DateTimeStyles.AssumeUniversal, out date) ? date : null;
    }

    // Titles can carry HTML entities or tags (&amp;, <em>); the board shows plain text.
    private static string? CleanTitle(string? title)
    {
        if (string.IsNullOrWhiteSpace(title)) return null;
        var text = WebUtility.HtmlDecode(Tags().Replace(title, ""));
        text = Spaces().Replace(text, " ").Trim();
        return text.Length == 0 ? null : text;
    }

    private static string Normalize(string title) => NonWord().Replace(title.ToLowerInvariant(), "");

    [GeneratedRegex(@"\s+[A-Z]{2,5}$")]
    private static partial Regex TrailingZone();

    [GeneratedRegex("<[^>]*>")]
    private static partial Regex Tags();

    [GeneratedRegex(@"\s+")]
    private static partial Regex Spaces();

    [GeneratedRegex(@"[^a-z0-9]")]
    private static partial Regex NonWord();
}

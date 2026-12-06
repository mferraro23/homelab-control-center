using System.Collections.Concurrent;
using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Extensions.Options;

namespace api.Connectors;

public class SportsOptions
{
    public const string Section = "Sports";

    // How far ahead the Sports page looks for games.
    public int DaysAhead { get; set; } = 7;

    // ESPN is asked again for a league at most this often; every device and every
    // refresh in between gets the cached list.
    public int CacheMinutes { get; set; } = 5;
}

// A league the Sports page can show. Path is ESPN's "sport/league" part of the URL.
// Keep in step with LEAGUES in web/src/sports.ts.
public record SportsLeague(string Key, string Name, string Path);

public record SportsTeam(
    string Abbreviation, // "PHX"
    string Location, // "Phoenix"
    string Name, // "Suns"
    string DisplayName, // "Phoenix Suns"
    string? Logo,
    string? Score); // null before the game starts

public record SportsGame(
    string Id,
    string League, // SportsLeague.Key
    DateTimeOffset Start,
    string State, // "pre" (upcoming) or "in" (live)
    string Detail, // ESPN's short status: "Sun, December 7th at 1:00 PM EST", "Q3 4:12"
    SportsTeam Away,
    SportsTeam Home,
    IReadOnlyList<string> Broadcasts, // "Peacock", "NBC", "Prime Video"
    string? EspnUrl); // the game's page on espn.com

// One team of a league, for the Team codes page (ESPN's /teams list).
public record SportsTeamInfo(
    string League,
    string Abbreviation,
    string Location,
    string Name,
    string DisplayName,
    string? Logo);

public record SportsTeams(IReadOnlyList<SportsTeamInfo> Teams, IReadOnlyList<string> FailedLeagues);

public record SportsGames(
    IReadOnlyList<SportsGame> Games, // soonest first
    IReadOnlyList<string> FailedLeagues); // leagues ESPN didn't answer for; shown from cache if there is one

// Upcoming and live games from ESPN's public scoreboard feed (no key needed). Not a
// poller source: each device picks its own leagues, so the Sports page asks for the
// ones it wants, and a per-league cache keeps that to one ESPN call every few minutes.
public class SportsConnector(
    IHttpClientFactory httpFactory,
    IOptions<SportsOptions> options,
    TimeProvider time,
    ILogger<SportsConnector>? logger = null)
{
    public const string HttpClientName = "espn";
    public const string BaseUrl = "https://site.api.espn.com/";

    public static readonly IReadOnlyList<SportsLeague> Leagues =
    [
        new("nfl", "NFL", "football/nfl"),
        new("nba", "NBA", "basketball/nba"),
        new("mlb", "MLB", "baseball/mlb"),
        new("mls", "MLS", "soccer/usa.1"),
        new("epl", "Premier League", "soccer/eng.1"),
        new("laliga", "La Liga", "soccer/esp.1"),
        new("ucl", "Champions League", "soccer/uefa.champions"),
    ];

    public static SportsLeague? Find(string key) =>
        Leagues.FirstOrDefault(l => string.Equals(l.Key, key, StringComparison.OrdinalIgnoreCase));

    private readonly ConcurrentDictionary<string, (DateTimeOffset FetchedAt, IReadOnlyList<SportsGame> Games)> _cache = new();
    private readonly ConcurrentDictionary<string, (DateTimeOffset FetchedAt, IReadOnlyList<SportsTeamInfo> Teams)> _teamCache = new();

    // Team lists change a few times a year (promotion, relegation, relocation).
    public static readonly TimeSpan TeamsCacheFor = TimeSpan.FromHours(24);

    public async Task<SportsGames> GetGamesAsync(IReadOnlyList<SportsLeague> leagues, CancellationToken ct)
    {
        var now = time.GetUtcNow();
        var results = await Task.WhenAll(leagues.Select(league => FetchLeagueAsync(league, now, ct)));

        var games = results
            .SelectMany(r => r.Games)
            // Finished games drop off; one ESPN still calls "pre" hours after its start
            // (postponed, or the feed is behind) drops off too.
            .Where(g => g.State == "in" || (g.State == "pre" && g.Start > now.AddHours(-3)))
            .Where(g => g.Start <= now.AddDays(options.Value.DaysAhead))
            .OrderBy(g => g.Start)
            .ThenBy(g => g.League)
            .ToList();
        return new SportsGames(games, results.Where(r => r.Failed).Select(r => r.League.Name).ToList());
    }

    private async Task<(SportsLeague League, IReadOnlyList<SportsGame> Games, bool Failed)> FetchLeagueAsync(
        SportsLeague league, DateTimeOffset now, CancellationToken ct)
    {
        if (_cache.TryGetValue(league.Key, out var cached) && now - cached.FetchedAt < TimeSpan.FromMinutes(options.Value.CacheMinutes))
        {
            return (league, cached.Games, false);
        }

        // One request per day, from yesterday (UTC) to DaysAhead out: yesterday so tonight's
        // US games, which are "tomorrow" in UTC, and anything live right now are included.
        // ESPN rejects a date range ("dates=20261205-20261213") on its scoreboards, so the
        // days are asked for separately, in parallel, and the same game seen on two days
        // (a late kickoff) is kept once.
        var http = httpFactory.CreateClient(HttpClientName);
        var days = Enumerable.Range(-1, options.Value.DaysAhead + 2)
            .Select(offset => now.AddDays(offset).ToString("yyyyMMdd", CultureInfo.InvariantCulture));
        var pages = await Task.WhenAll(days.Select(async day =>
        {
            try
            {
                var json = await http.GetStringAsync($"apis/site/v2/sports/{league.Path}/scoreboard?dates={day}", ct);
                return Parse(json, league.Key);
            }
            catch (Exception ex) when (ex is HttpRequestException or JsonException or TaskCanceledException && !ct.IsCancellationRequested)
            {
                logger?.LogInformation("ESPN scoreboard for {League} on {Day} failed: {Message}", league.Name, day, ex.Message);
                return null;
            }
        }));

        if (pages.All(page => page is null))
        {
            // Keep showing the last list we had, marked as failed so the page can say so.
            return (league, cached.Games ?? [], true);
        }

        // Some days answering is good enough: the rest are tried again after the cache expires.
        var games = pages
            .OfType<IReadOnlyList<SportsGame>>()
            .SelectMany(page => page)
            .DistinctBy(game => game.Id)
            .ToList();
        _cache[league.Key] = (now, games);
        return (league, games, false);
    }

    // Every team in these leagues, sorted by league (in the order asked) then name.
    public async Task<SportsTeams> GetTeamsAsync(IReadOnlyList<SportsLeague> leagues, CancellationToken ct)
    {
        var now = time.GetUtcNow();
        var results = await Task.WhenAll(leagues.Select(async league =>
        {
            if (_teamCache.TryGetValue(league.Key, out var cached) && now - cached.FetchedAt < TeamsCacheFor)
            {
                return (League: league, Teams: cached.Teams, Failed: false);
            }
            try
            {
                var json = await httpFactory.CreateClient(HttpClientName)
                    .GetStringAsync($"apis/site/v2/sports/{league.Path}/teams?limit=500", ct);
                var teams = ParseTeams(json, league.Key);
                _teamCache[league.Key] = (now, teams);
                return (League: league, Teams: teams, Failed: false);
            }
            catch (Exception ex) when (ex is HttpRequestException or JsonException or TaskCanceledException && !ct.IsCancellationRequested)
            {
                logger?.LogInformation("ESPN teams for {League} failed: {Message}", league.Name, ex.Message);
                return (League: league, Teams: cached.Teams ?? [], Failed: true);
            }
        }));

        return new SportsTeams(
            results.SelectMany(r => r.Teams).ToList(),
            results.Where(r => r.Failed).Select(r => r.League.Name).ToList());
    }

    // ESPN's teams JSON (sports[0].leagues[0].teams[].team) -> teams, sorted by name.
    public static IReadOnlyList<SportsTeamInfo> ParseTeams(string json, string league)
    {
        if (JsonNode.Parse(json) is not JsonObject root) return [];
        var entries = Objects(root["sports"])
            .SelectMany(sport => Objects(sport["leagues"]))
            .SelectMany(l => Objects(l["teams"]))
            .Select(entry => entry["team"] as JsonObject);

        var teams = new List<SportsTeamInfo>();
        foreach (var team in entries)
        {
            var abbreviation = Text(team?["abbreviation"]);
            var displayName = Text(team?["displayName"]);
            if (team is null || abbreviation is null || displayName is null) continue;
            teams.Add(new SportsTeamInfo(
                League: league,
                Abbreviation: abbreviation,
                Location: Text(team["location"]) ?? displayName,
                Name: Text(team["name"]) ?? Text(team["shortDisplayName"]) ?? displayName,
                DisplayName: displayName,
                Logo: WebUrl(Text(Objects(team["logos"]).FirstOrDefault()?["href"]))));
        }
        return teams
            .DistinctBy(t => t.Abbreviation)
            .OrderBy(t => t.DisplayName, StringComparer.OrdinalIgnoreCase)
            .ToList();
    }

    // ESPN's scoreboard JSON -> games. Anything missing the basics (id, start, both
    // teams) is skipped rather than failing the whole league.
    public static IReadOnlyList<SportsGame> Parse(string json, string league)
    {
        var games = new List<SportsGame>();
        if (JsonNode.Parse(json) is not JsonObject root) return games;

        foreach (var ev in Objects(root["events"]))
        {
            var competition = Objects(ev["competitions"]).FirstOrDefault();
            var competitors = Objects(competition?["competitors"]).ToList();
            var home = Team(competitors.FirstOrDefault(c => Text(c["homeAway"]) == "home"));
            var away = Team(competitors.FirstOrDefault(c => Text(c["homeAway"]) == "away"));
            var id = Text(ev["id"]);
            if (id is null || home is null || away is null) continue;
            if (!DateTimeOffset.TryParse(Text(ev["date"]), CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var start)) continue;

            var status = (ev["status"] as JsonObject)?["type"] as JsonObject;
            games.Add(new SportsGame(
                Id: id,
                League: league,
                Start: start,
                State: Text(status?["state"]) ?? "pre",
                Detail: Text(status?["shortDetail"]) ?? "",
                Away: away,
                Home: home,
                Broadcasts: Broadcasts(competition),
                EspnUrl: Objects(ev["links"]).Select(l => WebUrl(Text(l["href"]))).FirstOrDefault(u => u is not null)));
        }
        return games;
    }

    private static SportsTeam? Team(JsonObject? competitor)
    {
        if (competitor?["team"] is not JsonObject team) return null;
        var abbreviation = Text(team["abbreviation"]);
        var displayName = Text(team["displayName"]);
        if (abbreviation is null || displayName is null) return null;
        return new SportsTeam(
            Abbreviation: abbreviation,
            Location: Text(team["location"]) ?? displayName,
            Name: Text(team["name"]) ?? Text(team["shortDisplayName"]) ?? displayName,
            DisplayName: displayName,
            Logo: WebUrl(Text(team["logo"])),
            Score: Text(competitor["score"]));
    }

    // TV and streaming names, from both of ESPN's lists, without repeats:
    // broadcasts[].names[] ("Prime Video") and geoBroadcasts[].media.shortName.
    private static IReadOnlyList<string> Broadcasts(JsonObject? competition)
    {
        var names = new List<string>();
        foreach (var broadcast in Objects(competition?["broadcasts"]))
        {
            if (broadcast["names"] is JsonArray list)
            {
                names.AddRange(list.Select(Text).OfType<string>());
            }
        }
        foreach (var geo in Objects(competition?["geoBroadcasts"]))
        {
            if (Text((geo["media"] as JsonObject)?["shortName"]) is { } name) names.Add(name);
        }
        return names.Distinct(StringComparer.OrdinalIgnoreCase).ToList();
    }

    private static IEnumerable<JsonObject> Objects(JsonNode? node) =>
        node is JsonArray array ? array.OfType<JsonObject>() : Enumerable.Empty<JsonObject>();

    // Strings only (ESPN sends ids and scores as strings); blank counts as missing.
    private static string? Text(JsonNode? node) =>
        node is JsonValue value && value.TryGetValue<string>(out var text) && !string.IsNullOrWhiteSpace(text)
            ? text.Trim()
            : null;

    // Only http(s): these end up in <img src> and <a href> in the browser.
    private static string? WebUrl(string? raw) =>
        Uri.TryCreate(raw, UriKind.Absolute, out var uri) && (uri.Scheme == Uri.UriSchemeHttps || uri.Scheme == Uri.UriSchemeHttp)
            ? uri.ToString()
            : null;
}

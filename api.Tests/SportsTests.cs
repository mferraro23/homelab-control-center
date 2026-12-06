using System.Net;
using System.Text.Json;
using api.Connectors;
using Microsoft.Extensions.Options;
using Microsoft.Extensions.Time.Testing;

namespace api.Tests;

public class SportsTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static readonly DateTimeOffset Now = new(2026, 12, 6, 14, 0, 0, TimeSpan.Zero);
    private readonly FakeTimeProvider time = new(Now);

    // Trimmed from ESPN's NBA scoreboard: one live game, one upcoming, one finished,
    // and one with no teams (skipped).
    private const string Scoreboard = """
        {
          "events": [
            {
              "id": "401",
              "date": "2026-12-06T13:30Z",
              "status": { "type": { "state": "in", "shortDetail": "Q3 4:12" } },
              "links": [ { "href": "https://www.espn.com/nba/game/_/gameId/401" } ],
              "competitions": [ {
                "competitors": [
                  { "homeAway": "home", "score": "71", "team": { "abbreviation": "PHX", "location": "Phoenix", "name": "Suns", "displayName": "Phoenix Suns", "logo": "https://a.espncdn.com/phx.png" } },
                  { "homeAway": "away", "score": "65", "team": { "abbreviation": "NY", "location": "New York", "name": "Knicks", "displayName": "New York Knicks", "logo": "javascript:alert(1)" } }
                ],
                "broadcasts": [ { "market": "national", "names": ["Peacock", "NBC"] } ],
                "geoBroadcasts": [ { "media": { "shortName": "peacock" } }, { "media": { "shortName": "NBA TV" } } ]
              } ]
            },
            {
              "id": "402",
              "date": "2026-12-07T00:30Z",
              "status": { "type": { "state": "pre", "shortDetail": "12/6 - 7:30 PM EST" } },
              "competitions": [ {
                "competitors": [
                  { "homeAway": "away", "team": { "abbreviation": "BOS", "location": "Boston", "name": "Celtics", "displayName": "Boston Celtics" } },
                  { "homeAway": "home", "team": { "abbreviation": "DET", "location": "Detroit", "name": "Pistons", "displayName": "Detroit Pistons" } }
                ]
              } ]
            },
            {
              "id": "400",
              "date": "2026-12-05T00:30Z",
              "status": { "type": { "state": "post", "shortDetail": "Final" } },
              "competitions": [ {
                "competitors": [
                  { "homeAway": "away", "team": { "abbreviation": "LAL", "displayName": "Los Angeles Lakers" } },
                  { "homeAway": "home", "team": { "abbreviation": "GS", "displayName": "Golden State Warriors" } }
                ]
              } ]
            },
            { "id": "403", "date": "2026-12-07T00:30Z", "competitions": [ { "competitors": [] } ] }
          ]
        }
        """;

    private SportsConnector Connector(FakeHttp http) =>
        new(http.Factory(SportsConnector.BaseUrl), Options.Create(new SportsOptions()), time);

    [Fact]
    public void Parse_ReadsTeamsBroadcastsAndLinks()
    {
        var games = SportsConnector.Parse(Scoreboard, "nba");

        Assert.Equal(["401", "402", "400"], games.Select(g => g.Id)); // 403 has no teams
        var live = games[0];
        Assert.Equal("nba", live.League);
        Assert.Equal(new DateTimeOffset(2026, 12, 6, 13, 30, 0, TimeSpan.Zero), live.Start);
        Assert.Equal("in", live.State);
        Assert.Equal("Q3 4:12", live.Detail);
        Assert.Equal(("NY", "New York", "Knicks", "65"), (live.Away.Abbreviation, live.Away.Location, live.Away.Name, live.Away.Score));
        Assert.Equal(("PHX", "Suns", "71"), (live.Home.Abbreviation, live.Home.Name, live.Home.Score));
        Assert.Equal("https://a.espncdn.com/phx.png", live.Home.Logo);
        Assert.Null(live.Away.Logo); // not http(s)
        Assert.Equal(["Peacock", "NBC", "NBA TV"], live.Broadcasts); // "peacock" is a repeat
        Assert.Equal("https://www.espn.com/nba/game/_/gameId/401", live.EspnUrl);

        Assert.Null(games[1].Away.Score);
        Assert.Empty(games[1].Broadcasts);
        Assert.Null(games[1].EspnUrl);
    }

    [Fact]
    public void Parse_TeamWithoutLocationOrName_FallsBackToDisplayName()
    {
        var game = SportsConnector.Parse(Scoreboard, "nba").Single(g => g.Id == "400");

        Assert.Equal("Los Angeles Lakers", game.Away.Location);
        Assert.Equal("Los Angeles Lakers", game.Away.Name);
    }

    [Fact]
    public async Task Games_AskForEachDay_KeepEachGameOnce_AndLeaveOutFinished()
    {
        // Every day answers with the same scoreboard: each game must still appear once.
        var http = new FakeHttp(_ => FakeHttp.Json(Scoreboard));

        var result = await Connector(http).GetGamesAsync([SportsConnector.Find("nba")!], TestContext.Current.CancellationToken);

        Assert.Equal(["401", "402"], result.Games.Select(g => g.Id));
        Assert.Empty(result.FailedLeagues);
        Assert.All(http.Requests, r => Assert.Equal("/apis/site/v2/sports/basketball/nba/scoreboard", r.Path));
        // Yesterday through 7 days out, one day per request: ESPN rejects ranges.
        Assert.Equal(
            ["20261205", "20261206", "20261207", "20261208", "20261209", "20261210", "20261211", "20261212", "20261213"],
            http.Requests.Select(r => r.Request.RequestUri!.Query.Replace("?dates=", "")).Order());
    }

    [Fact]
    public async Task Games_SomeDaysFailing_StillShowsTheRest()
    {
        var http = new FakeHttp(request => request.RequestUri!.Query.Contains("20261206")
            ? FakeHttp.Json(Scoreboard)
            : FakeHttp.Status(HttpStatusCode.BadRequest));

        var result = await Connector(http).GetGamesAsync([SportsConnector.Find("epl")!], TestContext.Current.CancellationToken);

        Assert.Equal(["401", "402"], result.Games.Select(g => g.Id));
        Assert.Empty(result.FailedLeagues);
    }

    [Fact]
    public async Task Games_FromSeveralLeagues_AreSortedByStart()
    {
        var nfl = """
            { "events": [ { "id": "9", "date": "2026-12-06T18:00Z", "status": { "type": { "state": "pre" } },
              "competitions": [ { "competitors": [
                { "homeAway": "away", "team": { "abbreviation": "NE", "displayName": "New England Patriots" } },
                { "homeAway": "home", "team": { "abbreviation": "NYJ", "displayName": "New York Jets" } } ] } ] } ] }
            """;
        var http = new FakeHttp(request => FakeHttp.Json(request.RequestUri!.AbsolutePath.Contains("/nfl/") ? nfl : Scoreboard));

        var result = await Connector(http).GetGamesAsync(
            [SportsConnector.Find("nba")!, SportsConnector.Find("nfl")!], TestContext.Current.CancellationToken);

        Assert.Equal(["401", "9", "402"], result.Games.Select(g => g.Id));
    }

    [Fact]
    public async Task Games_AreCached_ThenFetchedAgain()
    {
        var http = new FakeHttp(_ => FakeHttp.Json(Scoreboard));
        var connector = Connector(http);
        var nba = SportsConnector.Find("nba")!;
        var ct = TestContext.Current.CancellationToken;

        await connector.GetGamesAsync([nba], ct);
        var perFetch = http.Requests.Count; // one per day
        time.Advance(TimeSpan.FromMinutes(4));
        await connector.GetGamesAsync([nba], ct);
        Assert.Equal(perFetch, http.Requests.Count);

        time.Advance(TimeSpan.FromMinutes(2));
        await connector.GetGamesAsync([nba], ct);
        Assert.Equal(perFetch * 2, http.Requests.Count);
    }

    [Fact]
    public async Task Games_WhenEspnFails_KeepsTheLastListAndSaysWhich()
    {
        var down = false;
        var http = new FakeHttp(_ => down ? FakeHttp.Status(HttpStatusCode.BadGateway) : FakeHttp.Json(Scoreboard));
        var connector = Connector(http);
        var nba = SportsConnector.Find("nba")!;
        var ct = TestContext.Current.CancellationToken;

        await connector.GetGamesAsync([nba], ct);
        down = true;
        time.Advance(TimeSpan.FromMinutes(10));
        var result = await connector.GetGamesAsync([nba, SportsConnector.Find("mlb")!], ct);

        Assert.Equal(["401", "402"], result.Games.Select(g => g.Id));
        Assert.Equal(["NBA", "MLB"], result.FailedLeagues);
    }

    [Fact]
    public async Task Endpoint_UnknownLeague_IsABadRequest()
    {
        var ct = TestContext.Current.CancellationToken;
        var response = await factory.CreateClient().GetAsync("/api/sports/games?leagues=nba,curling", ct);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Contains("curling", await response.Content.ReadAsStringAsync(ct));
    }

    [Fact]
    public async Task Endpoint_NoLeagues_IsAnEmptyList()
    {
        var ct = TestContext.Current.CancellationToken;
        var response = await factory.CreateClient().GetAsync("/api/sports/games", ct);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var body = JsonDocument.Parse(await response.Content.ReadAsStringAsync(ct));
        Assert.Equal(0, body.RootElement.GetProperty("games").GetArrayLength());
    }

    // Trimmed from ESPN's NBA /teams list; one entry with no abbreviation is skipped.
    private const string Teams = """
        { "sports": [ { "leagues": [ { "teams": [
          { "team": { "abbreviation": "PHX", "location": "Phoenix", "name": "Suns", "displayName": "Phoenix Suns",
                      "logos": [ { "href": "https://a.espncdn.com/phx.png" } ] } },
          { "team": { "abbreviation": "ATL", "location": "Atlanta", "name": "Hawks", "displayName": "Atlanta Hawks" } },
          { "team": { "displayName": "Mystery Team" } }
        ] } ] } ] }
        """;

    [Fact]
    public void ParseTeams_ReadsTeams_SortedByName()
    {
        var teams = SportsConnector.ParseTeams(Teams, "nba");

        Assert.Equal(["ATL", "PHX"], teams.Select(t => t.Abbreviation));
        Assert.Equal(("nba", "Phoenix", "Suns", "Phoenix Suns", "https://a.espncdn.com/phx.png"),
            (teams[1].League, teams[1].Location, teams[1].Name, teams[1].DisplayName, teams[1].Logo));
        Assert.Null(teams[0].Logo);
    }

    [Fact]
    public async Task Teams_AreCachedForADay()
    {
        var http = new FakeHttp(_ => FakeHttp.Json(Teams));
        var connector = Connector(http);
        var nba = SportsConnector.Find("nba")!;
        var ct = TestContext.Current.CancellationToken;

        var first = await connector.GetTeamsAsync([nba], ct);
        time.Advance(TimeSpan.FromHours(23));
        await connector.GetTeamsAsync([nba], ct);

        Assert.Equal(2, first.Teams.Count);
        var request = Assert.Single(http.Requests);
        Assert.Equal("/apis/site/v2/sports/basketball/nba/teams", request.Path);
    }

    [Fact]
    public async Task TeamsEndpoint_UnknownLeague_IsABadRequest()
    {
        var ct = TestContext.Current.CancellationToken;
        var response = await factory.CreateClient().GetAsync("/api/sports/teams?leagues=curling", ct);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public void SportsNews_HasItsOwnKeyAndFeeds()
    {
        var connector = new SportsNewsConnector(
            new FakeHttp(_ => FakeHttp.Status(HttpStatusCode.OK)).Factory("https://x.test/"),
            Options.Create(new SportsNewsOptions()), time);

        Assert.Equal("sportsNews", connector.Key);
        Assert.True(connector.IsConfigured);
        Assert.Equal(14, new SportsNewsOptions().MaxItems);
    }
}

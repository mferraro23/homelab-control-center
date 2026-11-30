using System.Net;
using System.Text;

namespace api.Tests;

// A stand-in for a real server (Pi-hole, Kuma, Home Assistant). Each test says how
// to answer each request; every request is recorded so the test can check what
// the connector sent (headers, paths, how many logins).
public class FakeHttp(Func<HttpRequestMessage, HttpResponseMessage> respond) : HttpMessageHandler
{
    public List<(HttpMethod Method, string Path, HttpRequestMessage Request, string? Body)> Requests { get; } = [];

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
    {
        var body = request.Content is null ? null : await request.Content.ReadAsStringAsync(ct);
        Requests.Add((request.Method, request.RequestUri!.AbsolutePath, request, body));
        return respond(request);
    }

    public static HttpResponseMessage Json(string json, HttpStatusCode status = HttpStatusCode.OK) =>
        new(status) { Content = new StringContent(json, Encoding.UTF8, "application/json") };

    public static HttpResponseMessage Status(HttpStatusCode status) => new(status);

    // An IHttpClientFactory that always hands out a client backed by this fake.
    public IHttpClientFactory Factory(string baseUrl) => new SingleClientFactory(this, new Uri(baseUrl));

    private sealed class SingleClientFactory(HttpMessageHandler handler, Uri baseAddress) : IHttpClientFactory
    {
        public HttpClient CreateClient(string name) =>
            new(handler, disposeHandler: false) { BaseAddress = baseAddress };
    }
}

using System.Net.WebSockets;
using System.Text;
using System.Text.Json.Nodes;
using api.Sources;
using Microsoft.Extensions.Options;

namespace api.Connectors;

// Home Assistant's WebSocket API, for the one thing its REST API can't do: change an
// add-on's own settings (here, Music Assistant's "auto update"). The Supervisor, which
// runs add-ons, is only reachable through HA, and HA passes its calls on over the
// WebSocket as "supervisor/api" (the token's user must be an admin).
//
// One short connection per call: authenticate, send the command, read the answer, close.
// It's used about never, so there's nothing to keep open.
public class HomeAssistantSocket(IOptions<HomeAssistantOptions> options)
{
    private static readonly TimeSpan Timeout = TimeSpan.FromSeconds(15);

    // Sends supervisor/api and returns its result. Throws SourceException when HA says no.
    public virtual async Task<JsonNode?> SupervisorAsync(string endpoint, string method, JsonObject? data, CancellationToken ct)
    {
        var o = options.Value;
        if (string.IsNullOrWhiteSpace(o.BaseUrl) || string.IsNullOrWhiteSpace(o.Token))
        {
            throw new SourceException("Home Assistant isn't set up.");
        }

        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(Timeout);
        var token = timeout.Token;

        using var socket = new ClientWebSocket();
        // The same certificate rules as the REST calls (TrustedCa), when HA is on HTTPS.
        using var invoker = new HttpMessageInvoker(TrustedCa.CreateHandler(o.CaCertificatePath));
        await socket.ConnectAsync(SocketUri(o.BaseUrl), invoker, token);

        var hello = await ReceiveAsync(socket, token);
        if (Text(hello, "type") != "auth_required") throw new SourceException("Home Assistant's WebSocket didn't ask to sign in.");
        await SendAsync(socket, new JsonObject { ["type"] = "auth", ["access_token"] = o.Token }, token);
        var auth = await ReceiveAsync(socket, token);
        if (Text(auth, "type") != "auth_ok")
        {
            throw new SourceException("Home Assistant rejected the token on its WebSocket. Create a new long-lived access token.");
        }

        var command = new JsonObject { ["id"] = 1, ["type"] = "supervisor/api", ["endpoint"] = endpoint, ["method"] = method };
        if (data is not null) command["data"] = data;
        await SendAsync(socket, command, token);

        // Skip anything that isn't the answer to our command (there shouldn't be any).
        while (true)
        {
            var message = await ReceiveAsync(socket, token);
            if (Text(message, "type") != "result" || message?["id"]?.GetValue<int>() != 1) continue;
            await socket.CloseOutputAsync(WebSocketCloseStatus.NormalClosure, null, CancellationToken.None);
            if (message["success"]?.GetValue<bool>() == true) return message["result"];
            var why = message["error"]?["message"]?.GetValue<string>() ?? "no reason given";
            throw new SourceException($"Home Assistant refused: {why}. The token's user must be an administrator.");
        }
    }

    // http://192.168.50.112 → ws://192.168.50.112/api/websocket (https → wss).
    public static Uri SocketUri(string baseUrl)
    {
        var builder = new UriBuilder(baseUrl.TrimEnd('/') + "/api/websocket");
        builder.Scheme = builder.Scheme == Uri.UriSchemeHttps ? "wss" : "ws";
        return builder.Uri;
    }

    private static string? Text(JsonNode? node, string key) =>
        node?[key] is JsonValue value && value.TryGetValue<string>(out var text) ? text : null;

    private static Task SendAsync(ClientWebSocket socket, JsonObject message, CancellationToken ct) =>
        socket.SendAsync(Encoding.UTF8.GetBytes(message.ToJsonString()), WebSocketMessageType.Text, true, ct);

    private static async Task<JsonNode?> ReceiveAsync(ClientWebSocket socket, CancellationToken ct)
    {
        var buffer = new byte[16 * 1024];
        using var message = new MemoryStream();
        while (true)
        {
            var result = await socket.ReceiveAsync(buffer, ct);
            if (result.MessageType == WebSocketMessageType.Close) throw new SourceException("Home Assistant closed the WebSocket.");
            message.Write(buffer, 0, result.Count);
            if (message.Length > 1024 * 1024) throw new SourceException("Home Assistant's answer was too large.");
            if (result.EndOfMessage) break;
        }
        return JsonNode.Parse(message.ToArray());
    }
}

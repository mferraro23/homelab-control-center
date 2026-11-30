using Microsoft.AspNetCore.SignalR;

namespace api.Sources;

// The SignalR endpoint browsers connect to (mapped at /api/live). It keeps a
// WebSocket open so the server can push; browsers don't call anything on it.
//
// A new connection gets the current snapshot straight away, so a page that just
// loaded doesn't wait up to one polling interval for its first data. After that,
// DashboardPoller pushes a fresh snapshot to everyone after each round.
public class DashboardHub(SnapshotStore store) : Hub
{
    public const string SnapshotMessage = "snapshot";

    public override async Task OnConnectedAsync()
    {
        await Clients.Caller.SendAsync(SnapshotMessage, store.All());
        await base.OnConnectedAsync();
    }
}

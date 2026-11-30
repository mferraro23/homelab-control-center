# Phase 4: more sources and live updates

**Goal:** Pi-hole, Uptime Kuma and Home Assistant on the dashboard, pushed live, plus a health endpoint your phone can be alerted from. The light toggle is a later step: it waits for dashboard login (see [What's left](#whats-left-in-phase-4)).

Claude Code wrote the connectors, the poller, the live connection, the three pages and the cluster health endpoint. Tests use fake servers, and it checked the parsing against your real Kuma and Pi-hole (details at the end). The steps that need your passwords, tokens and cluster are below. Your running list of open items is [`docs/CHECKLIST.md`](CHECKLIST.md).

## What's in the repo now

| File | Job |
| --- | --- |
| `api/Sources/IDataSource.cs` | The interface every source implements: `Key`, `IsConfigured`, `FetchAsync`. |
| `api/Sources/DashboardPoller.cs` | A `BackgroundService`: polls every source every 10 s, saves the results, pushes them to browsers. Also turns exceptions into one readable sentence (`SourceErrors`). |
| `api/Sources/SnapshotStore.cs` | The latest state of every source, in memory. |
| `api/Sources/DashboardHub.cs` | The SignalR hub at `/api/live`. Sends the current snapshot as soon as a browser connects. |
| `api/Sources/ClusterSource.cs` | Puts the existing `ClusterConnector` behind `IDataSource`. |
| `api/Sources/ClusterHealth.cs` | The verdict for `GET /api/cluster/health`: 200 or 503. |
| `api/Sources/TrustedCa.cs` | Trusts one private CA for one HttpClient (Pi-hole now, Home Assistant later). |
| `api/Connectors/PiHoleConnector.cs` | Pi-hole v6: logs in with the app password, reuses the session. |
| `api/Connectors/UptimeKumaConnector.cs` | Reads the public `home` status page. No login. |
| `api/Connectors/HomeAssistantConnector.cs` | `GET /api/states` with a long-lived token. Read-only. |
| `web/src/live.ts` | `useLiveSnapshot()`: the SignalR connection. Replaces `usePolledJson`. |
| `web/src/views/{PiHole,Uptime,Home}Page.tsx` | The three new pages (the sidebar links are live now). |
| `web/src/services.ts` | Facts for the new sources, and the status board's "Needs attention" entries for them. |
| `deploy/deployment.yaml` | Source addresses as env vars, the secrets from `dashboard-sources`, CA certificates from `dashboard-trust`, and `pi.hole` pinned to `.111`. |

New endpoints: `GET /api/cluster/health`, `GET /api/snapshot` (everything, handy for debugging), and the live connection at `/api/live`.

**Settings → Uptime monitors** chooses which monitors this device shows. Hidden ones disappear from the Uptime page, "Services up" and "Needs attention" on that device only. Kuma keeps checking them and alerting.

The **Refresh every** setting is gone. The server now decides how often to poll (`Polling__IntervalSeconds`, default 10) and pushes the results.

---

## Steps

Run these in PowerShell on your PC, from the repo root.

### 1. Make a Pi-hole app password

Pi-hole v6 has a separate **app password** for API clients, so the dashboard never holds your admin password.

Pi-hole web UI → **Settings → Web interface / API**. Switch the page to **Expert** mode, then **Configure app password**. Copy it now: it's shown only once. Click **Enable new app password**.

### 2. Make a Home Assistant token

Home Assistant → your profile (bottom left) → **Security** → **Long-lived access tokens** → **Create token**, named `homelab-control-center`. Copy it: it's shown only once.

This token can do anything your user can. A dedicated, non-admin HA user for the dashboard is safer; consider it before adding controls.

### 3. Try it on your laptop

`appsettings.Development.json` already points at `https://pi.hole`, `https://kuma.lan` and `http://192.168.50.112`. Uptime works straight away (it did when Claude ran it). The secrets go in **user-secrets**, which live in your Windows profile, not the repo:

```powershell
dotnet user-secrets --project api set "PiHole:Password" "<app password from step 1>"
```

```powershell
dotnet user-secrets --project api set "HomeAssistant:Token" "<token from step 2>"
```

Pi-hole will still say its **certificate isn't trusted**, because your PC doesn't trust Pi-hole's own CA. Get it from the Pi-hole box (it's public, not secret) and point the API at it:

```powershell
scp <you>@192.168.50.111:/etc/pihole/tls_ca.crt $HOME\pihole-ca.crt
```

If `scp` says permission denied, SSH in and copy the output of `sudo cat /etc/pihole/tls_ca.crt` into `$HOME\pihole-ca.crt` instead.

```powershell
dotnet user-secrets --project api set "PiHole:CaCertificatePath" "$HOME\pihole-ca.crt"
```

Then start the API and the web app (`dotnet run --project api`, `npm run dev --prefix web`) and open the Pi-hole, Uptime and Home pages. If Home Assistant says "connection refused", it may be on `:8123`; confirm `server_port` (an open item in the plan) and set `HomeAssistant:BaseUrl` with user-secrets.

### 4. Create the Secret on the cluster

Same idea as `ghcr-pull`: made once by hand, never committed.

**Run this in PowerShell on your PC, not over SSH on a Pi.** These are PowerShell commands; bash on a Pi answers `$pihole = ...` with `-bash: =: command not found`. Your PC's kubeconfig already reaches the cluster. `Read-Host` *prompts* for the value, so type the password at the prompt, not on the command line, where it would be saved in your shell history.

```powershell
$pihole = Read-Host "Pi-hole app password"
```

```powershell
$ha = Read-Host "Home Assistant token"
```

```powershell
kubectl -n dashboard create secret generic dashboard-sources "--from-literal=pihole-password=$pihole" "--from-literal=homeassistant-token=$ha"
```

```powershell
Remove-Variable pihole, ha
```

(Quoting the whole `--from-literal=...` argument avoids the PowerShell splitting problem from Phase 3.)

If you'd rather do it on rp1 over SSH, this is the bash version. `read -rs` prompts without showing what you type; on k3s, `kubectl` may need `sudo` to read the cluster config:

```bash
read -rs -p "Pi-hole app password: " PIHOLE; echo
read -rs -p "Home Assistant token: " HA; echo
sudo kubectl -n dashboard create secret generic dashboard-sources --from-literal=pihole-password="$PIHOLE" --from-literal=homeassistant-token="$HA"
unset PIHOLE HA
```

Check it worked, without printing the values: `kubectl -n dashboard describe secret dashboard-sources` lists both keys and their sizes.

To change a value later, delete the Secret and create it again, then `kubectl -n dashboard rollout restart deploy/homelab-control-center` (env vars are only read when the pod starts).

### 5. Give the pod Pi-hole's CA certificate

```powershell
kubectl -n dashboard create configmap dashboard-trust "--from-file=pihole-ca.crt=$HOME\pihole-ca.crt"
```

A ConfigMap, not a Secret: a CA *certificate* is public. Later, the Home Assistant HTTPS add-on adds `home-root-ca.crt` (the `tls.crt` from `lan-root-ca`, never `tls.key`) to the same ConfigMap.

### 6. Build, push, deploy

```powershell
docker buildx build --platform linux/arm64,linux/amd64 -t ghcr.io/mferraro23/homelab-control-center:0.2.0 --push .
```

Set `newTag: "0.2.0"` in `deploy/kustomization.yaml`, then:

```powershell
kubectl apply -k deploy/
```

```powershell
kubectl -n dashboard rollout status deploy/homelab-control-center
```

The pod now calls Pi-hole and Home Assistant on the LAN, and Kuma by its Service name. No RBAC change was needed: none of these are Kubernetes APIs.

### 7. Phone alerts when a node is unhealthy (the add-on)

1. Install the **ntfy** app on your phone and subscribe to a topic with an unguessable name (anyone who knows the name can read it).
2. In Uptime Kuma: **Settings → Notifications → Setup notification → ntfy**, with server `https://ntfy.sh` and your topic. Send a test.
3. Add a monitor: type **HTTP(s)**, URL `http://homelab-control-center.dashboard.svc/api/cluster/health`, interval **60 s**, with that notification turned on. Use the internal address, not `https://dash.lan`: Kuma's container doesn't trust the home CA. That address only works **inside the cluster** (Kubernetes' DNS), so a browser on your PC says it can't be found; from a browser, use `https://dash.lan/api/cluster/health`.

   **The alert's "Open Cluster" button** goes to the monitor's URL (that's all Kuma 2.5's ntfy alert offers), so with the `.svc` address the button leads nowhere on your phone. Once Kuma trusts the home CA (the Kuma/Homepage HTTPS handoff), change the monitor's URL to `https://dash.lan/api/cluster/health`: Kuma still gets 200/503, and a *browser* opening that URL is redirected to the Cluster page, which says which node is down and why.
4. While you're there, fix the old monitors that check `http://dash.lan` (they fail on the HTTPS redirect). Point them at `http://homelab-control-center.dashboard.svc/api/health`.

### 8. Done when

- `https://dash.lan/#/pihole`, `#/uptime` and `#/home` show real data.
- The status board lists "Ads blocked" and "Services up", and a down monitor appears under "Needs attention".
- Stopping `k3s-agent` on one Pi (`sudo systemctl stop k3s-agent`) sends a notification to your phone within a couple of minutes. Start it again afterwards.
- Switching a light in the Home Assistant app shows up on the Home page within about 10 s, without a refresh.

The full "done when" (the dashboard's own toggle working) needs the rest of the phase below.

## Troubleshooting

| What you see | What it means |
| --- | --- |
| "Pi-hole's HTTPS certificate isn't trusted" | `PiHole:CaCertificatePath` isn't set, or `dashboard-trust` is missing. Steps 3 and 5. |
| "Pi-hole needs a password" / "rejected the app password" | No or wrong `PiHole__Password`. Remember it's the *app* password. |
| "Pi-hole has no free API sessions (429)" | Something is logging in without logging out. The dashboard reuses one session; check other scripts. Sessions expire after 30 min. |
| "Uptime Kuma has no status page "home"" | Wrong `UptimeKuma__StatusPageSlug`. It's the part after `/status/` in the page's URL. |
| A monitor is missing on the Uptime page | Only monitors on the `home` status page are visible to the API. In Kuma: **Status Pages → Home → Edit Status Page**, add the monitor, **Save**. Or it's hidden on this device: **Settings → Uptime monitors**. |
| "Home Assistant isn't set up yet" | The token is missing. In the pod: is the `dashboard-sources` Secret there, with key `homeassistant-token`? |
| Page says "Reconnecting…" forever | The browser can't hold a WebSocket to the API. In dev: is the API running? In the cluster: `kubectl -n dashboard logs deploy/homelab-control-center`. |
| Alerts show in the ntfy app but never pop up (iPhone) | The app isn't registered for Apple push. Check the app's default server is exactly `https://ntfy.sh`, then unsubscribe and subscribe to the topic again. (This fixed it on Nov 30.) |
| `/api/cluster/health` is 503 "Stale" | The poller hasn't reached Kubernetes for over 30 s. The body has the last error. |

## The concepts

### The BFF pattern, now with four sources

The browser only ever talks to our API. The API holds the Pi-hole password and the HA token, calls each service in whatever way it needs (a session, a bearer token, no auth), and reshapes everything into one snapshot. The browser never sees a credential and never needs CORS.

### `BackgroundService` and the snapshot

`DashboardPoller` runs for the life of the app. Every 10 s it calls every configured source **in parallel**, each with an 8 s timeout, and saves the results in `SnapshotStore`. One slow or broken source can't hold up the others or the next round. Five open tabs cost the same as one: the polling happens once, on the server.

On failure it keeps the **last good data** and records why it failed, so the UI can say "stale since 2:14 PM" instead of going blank. It also logs a failure once, when it starts, rather than every 10 s while it lasts.

### SignalR: the server pushes

A browser normally has to ask. SignalR keeps a **WebSocket** open so the server can send whenever it has something. Here, the hub sends the current snapshot the moment a browser connects, and the poller sends a fresh one after every round.

- **Reconnecting:** `withAutomaticReconnect` retries after a drop (deploy, Wi-Fi blip), every 0, 1, 2, 4… up to 30 s, forever. A wall tablet needs forever.
- **The dev proxy** needs `ws: true` to forward the WebSocket upgrade (`vite.config.ts`). Traefik forwards WebSockets on its own.
- **Why under `/api/`:** the Vite proxy and the Ingress already route `/api/*`, so nothing else had to change.

### Different auth styles

| Source | Style | Detail |
| --- | --- | --- |
| Kubernetes | ServiceAccount token (pod) or kubeconfig (laptop) | Unchanged from Phase 2/3. |
| Pi-hole v6 | **Session**: password → session ID → `X-FTL-SID` header | Pi-hole allows only a few sessions at once, so the connector logs in once and reuses the session. On a 401 it logs in again, once. |
| Uptime Kuma | **None**: a public status page | The trade-off: only monitors on that page are visible. |
| Home Assistant | **Bearer token** in `Authorization` | Long-lived; treat it like a password. |

### Configuration: appsettings → user-secrets → environment

ASP.NET Core layers configuration, each layer overriding the one before: `appsettings.json`, then `appsettings.Development.json` (on your laptop), then **user-secrets** (laptop only), then **environment variables** (the pod). In an env var `:` becomes `__`, so `PiHole:Password` is `PiHole__Password`. The same code reads all of them through `IOptions<PiHoleOptions>`.

### Trusting a private CA without turning checks off

Pi-hole signs its HTTPS certificate with its own CA. Your home CA will sign Home Assistant's. A container trusts neither. The lazy fix is accepting any certificate, which also accepts an attacker's. `TrustedCa` builds the certificate chain with **only that one root** as trusted (`X509ChainTrustMode.CustomRootTrust`), and still rejects a wrong hostname. It applies to one named `HttpClient`, nothing else.

### Health endpoints for machines

`/api/cluster/health` is read by Uptime Kuma, not a person, and Kuma only looks at the status code. So the **code carries the verdict**: 200 means every node is Ready *and the data is fresh*; anything else is a 503 with a one-line reason. Old good news isn't good news: if the poller stopped reaching Kubernetes, the last snapshot might still say "all Ready", so data older than about 30 s is a 503 "Stale".

It answers from the snapshot, so a monitor checking every minute costs nothing extra. (`/api/health` stays as it is: it says the *API* is alive, which is what the pod's probes need. If probes used the cluster health, one broken Pi would make Kubernetes restart the dashboard.)

### "Not set up" isn't an error

A source with no address or token reports `configured: false`. The poller skips it and the UI says "isn't set up yet", not "unreachable", and leaves it out of "Needs attention". On a laptop without a token, that's expected.

## What was tested, and how

- **45 API tests** (`dotnet test api.Tests`): each connector against a fake server (`FakeHttp`), including Pi-hole's session reuse and re-login, wrong passwords, Kuma's 404, HA's 401; the poller (keeps old data on failure, skips unconfigured sources, one failure doesn't stop the others); the health verdicts; the endpoints; and a real SignalR client receiving the snapshot on connect.
- **Against your real services, read-only, no credentials:** Kuma's status page and heartbeat JSON matched the parser (6 monitors shown). Pi-hole's 308 redirect to `https://pi.hole` and its self-signed CA were found this way. `TrustedCa` was checked against the real Pi-hole: without the CA, rejected; with it, the request got through (to a 401, since no password was sent).
- **In the browser:** the Cluster page and status board updated over the WebSocket, and reconnected by themselves after the API restarted.
- **Not tested:** Pi-hole and Home Assistant *with* credentials (Claude doesn't have them), and the pod on the cluster.

## What's left in Phase 4

1. **Decide how the dashboard authenticates** before any endpoint that changes things. CORS doesn't protect an endpoint. Options, simplest first: Tailscale identity headers (Tailscale Serve), Traefik basic auth, or OIDC (e.g. Authelia or Pocket ID).
2. **The light toggle:** `POST /api/home/lights/{entityId}/toggle` → Home Assistant's `light.toggle` service, behind that auth. Then pausing Pi-hole blocking, the same way.
3. **Faster Home Assistant updates (optional):** HA has its own WebSocket API that pushes state changes. Subscribing to it instead of polling every 10 s would make a light change appear in under a second.
4. **Add-ons:** HTTPS for Home Assistant, then Sunshine/Moonlight (see `docs/PLAN.md`).

## Check yourself

1. Five browser tabs are open on the dashboard. How many times a minute does the API call Pi-hole, and why not five times as many?
2. Pi-hole goes down for two minutes. What does the Pi-hole page show during that time, and what does `/api/cluster/health` return?
3. Why does the poller log a failure only when it *changes*, not on every round?
4. The ServiceAccount's RBAC didn't change in this phase, even though the API now talks to three more services. Why not?
5. Why is `TrustedCa` safer than `ServerCertificateCustomValidationCallback = (...) => true`, even on a home network?
6. Kuma checks `/api/cluster/health`, but the pod's liveness probe checks `/api/health`. What would go wrong if the probe used the cluster one?

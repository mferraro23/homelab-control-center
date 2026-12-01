# Homelab Control Center: Architecture and Build Plan

Oct 19, 2026 · @michael · **Last updated Nov 30, 2026**

## Current status (read this first in a new chat)

| Phase | State | Details |
| --- | --- | --- |
| 1. Local skeleton | ✅ Done | |
| 2. Cluster nodes | ✅ Done | Polling, node diagnostics, two layouts, settings page. [`docs/phase-2-walkthrough.md`](phase-2-walkthrough.md) |
| 3. Containerize + deploy | ✅ Done | Live at `https://dash.lan`. [`docs/phase-3-guide.md`](phase-3-guide.md) |
| 3 add-on: HTTPS | ✅ Done for `dash.lan` | Kuma and Homepage still to do, in **their own repo**: [`docs/handoff-https-other-apps.md`](handoff-https-other-apps.md). [`docs/https-guide.md`](https-guide.md) |
| 4. More sources + live updates | ✅ Done | Live as `0.3.3`. Pi-hole, Uptime Kuma, Home Assistant and Music Assistant; SignalR push; sign-in for controls; Home by room with switches and light colors; Music page (now playing + embedded Music Assistant); tablet board tabs; reorderable sidebar. [`docs/phase-4-guide.md`](phase-4-guide.md) |
| 4 add-on: node alerts | ✅ Done | `/api/cluster/health` → Kuma → ntfy, tested by unplugging rp4 |
| 4 add-ons: HTTPS for Home Assistant, Sunshine/Moonlight | Optional, not started | Specs below; can come after Phase 5 |
| 5. CI | ✅ Done | Live as `d69625a`, the first CI-built image. `.github/workflows/build.yaml`: PRs test; a push to `master` tests, builds arm64 + amd64, pushes `:<short SHA>` to GHCR and commits `newTag`. [`docs/phase-5-guide.md`](phase-5-guide.md) |
| 6. GitOps | ✅ Done | Argo CD v3.6.3 at `https://argocd.lan` (`cluster/argocd/`), app of apps; live as `adca365`, the first image deployed with no `kubectl`. A merge now reaches `dash.lan` in ~5 to 10 min. [`docs/phase-6-guide.md`](phase-6-guide.md) |
| Before 7: Pi-hole controls + livelier board | 🔄 **In review** | Pause/resume with countdown, allow from the live "just blocked" feed, allow/deny lists, update blocklists; 24 h chart, ring, animated counters; Uptime sparklines. Tested against the real Pi-hole. [`docs/pihole-controls-guide.md`](pihole-controls-guide.md) |
| Automations button | 🔄 **In review** | An Automations popup listing HA scenes and scripts to run, on the Home page and the board's Home tab (`POST /api/home/entities/<id>/activate`). [`docs/scenes-guide.md`](scenes-guide.md) |
| 7. Portfolio polish | ⏭️ **Next** | README, diagram, CI badge, demo video. See Phase 7 below. Done after the Pi-hole work so screenshots show it |

**Your open items live in [`docs/CHECKLIST.md`](CHECKLIST.md)**: everything that needs your machines, passwords or decisions. Tick them off there.

**Working style so far:** Claude Code implements each phase and tests what it can in its cloud container (unit tests, Docker builds, a fake Kubernetes API, Playwright screenshots). It writes a guide in `docs/` explaining every change and concept, with "check yourself" questions. You run the steps that need your machines, and problems go into [`LEARNINGS.md`](../LEARNINGS.md). Each piece of work goes through a PR to `master`.

### The environment, as it is now

**Cluster (k3s v1.36.5, all arm64, 3.7 GiB RAM each)**

| Node | IP | Notes |
| --- | --- | --- |
| rp1 | 192.168.50.103 | Control plane. Traefik answers here. Tailscale subnet router for `192.168.50.0/24`. |
| rp2 | | Worker |
| rp3 | 192.168.50.10 | Worker. Had a stray k3s *server* install that kept breaking its certificates (see `LEARNINGS.md`); removed, with a backup in `/root/k3s-server-backup` (safe to delete). |
| rp4 | | Worker |

**Outside the cluster**
- `192.168.50.111`: the Pi-hole box (hostname `pihole`, `pi.hole`). Also a Tailscale subnet router.
- `192.168.50.112`: **Home Assistant OS on the Pi 5** (`homeassistant`; the web UI loaded on **port 80**, and `:8123` was refused on Nov 29; confirm `server_port`). Music Assistant runs inside it. Its IP is reserved in the ASUS router (MAC and IP binding). There's no SSH on port 22 unless the "Terminal & SSH" add-on is installed. If the UI won't load, HAOS's status page is at `http://192.168.50.112:4357`.
- Pi-hole local DNS: `dash.lan`, `home.lan`, `kuma.lan`, `music.lan` → `192.168.50.103`; `pi.hole` → `192.168.50.111`; `ha.lan` → `192.168.50.112` (fixed; it pointed at `.111` by mistake until Nov 29).
- **After any power loss, check every service came back.** On Nov 29 a power blip around 10:02 rebooted everything. rp3's stray k3s server broke its certificates, and Home Assistant looked down because `ha.lan` pointed at the wrong box.
- Uptime Kuma (`kuma.lan`) and Homepage (`home.lan`) run on the cluster, but their manifests live in a **separate repo**. Inside the cluster: `http://uptime-kuma.monitoring.svc` and `http://homepage.homepage.svc` (both port 80). Kuma's public status page slug is `home`.
- Pi-hole redirects `http://` to `https://pi.hole`, with a certificate from its own CA (`/etc/pihole/tls_ca.crt`).
- Gaming PC: runs Sunshine natively; not part of the cluster (see the Phase 4 Sunshine add-on).
- Home Assistant integrations with devices: TP-Link Kasa (3 HS103 plugs), Govee lights local (3 lights), goveelife (Govee cloud: 3 H5083 plugs, API key), Nanoleaf (Office Shapes), Google Cast and Music Assistant (speakers). Rooms: Bedroom, Living Room, Office. The HA token belongs to an admin user (needed for the rooms template).

**The dashboard on the cluster**
- Namespace `dashboard`; manifests in `deploy/`, **applied by Argo CD** (Application `homelab-control-center`, auto-sync, prune, self-heal). Don't `kubectl apply`/`edit` it: self-heal reverts hand edits.
- Argo CD v3.6.3 in namespace `argocd`, UI at `https://argocd.lan` (needs the Pi-hole record). App of apps: `root` → `cluster/argocd/apps/` (`homelab-control-center`, `cluster-config` = `cluster/cert-manager/`, `argocd` = its own install). Polls Git about every 3 min; no webhook (nothing exposed). `cluster/music-assistant/` stays hand-applied (EndpointSlices are excluded by Argo CD's defaults).
- Image `ghcr.io/mferraro23/homelab-control-center`, **private** package. The tag is set in `deploy/kustomization.yaml` (`newTag`, currently `adca365`). CI sets it: tags are 7-char commit SHAs. The package grants this repo **Write** under Manage Actions access, which CI needs to push.
- Hand-made Secrets and config (never in Git): `ghcr-pull`; `dashboard-sources` (keys `pihole-password`, `homeassistant-token`); `dashboard-auth` (key `password`, the dashboard's controls password); ConfigMap `dashboard-trust` (key `pihole-ca.crt`, Pi-hole's CA). The pod reads them as env vars / a mounted file (`deploy/deployment.yaml`).
- The API polls every 10 s: Kubernetes, Pi-hole (`https://pi.hole`, pinned to `.111` with `hostAliases`), Uptime Kuma (`http://uptime-kuma.monitoring.svc`, status page `home`), Home Assistant (`http://192.168.50.112`, rooms/devices via `POST /api/template`). Browsers get live updates over SignalR at `/api/live`.
- `https://music.lan` → Music Assistant on the Pi 5 (`:8095`) through Traefik (`cluster/music-assistant/music-lan.yaml`, applied by hand). The Music page embeds it; Music Assistant has its own login.
- Sign-in for controls: a cookie, plus an `X-Homelab-Request` header on every command (CSRF). Signing keys live in memory, so **every deploy signs everyone out** (known limit).
- The cluster pulls the image with the Secret `ghcr-pull`, made by hand from a `read:packages`-only token. **That token expires (about a year): renew it and recreate the Secret.** The push token on the PC (`write:packages`) also expires.
- Runs as ServiceAccount `homelab-control-center`, which can only read nodes and node metrics.
- HTTPS: cert-manager **v1.21.3**, ClusterIssuer **`lan-ca`**, root CA in Secret `cert-manager/lan-root-ca` (never export `tls.key`). The root is trusted on the Windows PC and the iPhone. `http://` redirects to `https://`.
- Wall tablet: `https://dash.lan/?layout=board` (tabs: Home, Music, Nodes, Services). "Keep screen awake" works over HTTPS.
- Phone alerts: Uptime Kuma's "Cluster" monitor on `http://homelab-control-center.dashboard.svc/api/cluster/health` → ntfy (topic on ntfy.sh) → iPhone.

**Dev machines (Windows desktop PC and laptop)**
- PowerShell; ExecutionPolicy set to `RemoteSigned` for the current user.
- `~/.kube/config` (admin) points at `https://192.168.50.103:6443`.
- Docker Desktop, with a `multiarch` buildx builder; logged in to `ghcr.io`: **laptop only**. No longer needed for releases (CI builds images); the desktop has no Docker.
- `dotnet user-secrets` for the local API (`PiHole:*`, `HomeAssistant:Token`, `Auth:Password`): set on the desktop PC.
- Tests: `dotnet test --project api.Tests` (117, 1 explicit skip), `npm run build` and `npm run lint` in `web/`. CI runs the same on every PR.
- The default branch is **`master`**.

**Shipping a change (Phase 6):** PR → green checks → merge. CI pushes `:<short SHA>` and commits `Deploy <sha> [skip ci]`; Argo CD deploys it within ~3 min. Rollback = revert the `Deploy` commit. Because CI commits to `master` after each merge, always `git pull` before new work.

### Open items carried forward

All tracked as checkboxes in [`docs/CHECKLIST.md`](CHECKLIST.md): router IP binding for the Pis, Kuma/Homepage HTTPS (handoff doc), token-expiry reminders, the wall tablet purchase, and small Home Assistant tidy-ups.

## What we're building

A custom web dashboard for your whole home setup: cluster health, Pi-hole stats, service uptime, and Home Assistant controls, all live, in one UI you designed. It runs on your k3s cluster and deploys itself whenever you push code.

It's built from three layers, each showing a different skill:

- **Front end:** a React + TypeScript app (the part you see). Your strongest area, so it should feel familiar.
- **Back end:** an ASP.NET Core API in C# that gathers data from your services and streams live updates. Also familiar ground from work.
- **Platform:** containers, Kubernetes manifests, a CI pipeline that builds images, and GitOps that deploys them. This is the new part, and the part that makes the project stand out.

Why it works as a portfolio piece: most developer portfolios stop at "deployed to Vercel." This one shows you can build the app *and* run the infrastructure under it, and it solves a real problem you have, which makes for a better interview story than a tutorial project.

## Architecture

&#91;embedded content: Dashboard architecture · the request path and the deploy path\]

Everything inside the shaded box runs on your Pis. The highlighted pod is the app you build; everything else already exists or gets installed.

**When you open `dash.lan`:**

1. Your phone asks Pi-hole where `dash.lan` is, and Pi-hole answers with RP1's IP. Away from home, this goes through Tailscale.
2. Traefik on RP1 reads the hostname and forwards the request to the dashboard's Service, which passes it to the pod.
3. The pod sends back the React files. The app loads and opens a SignalR connection back to the API.
4. The poller has already been fetching from Kubernetes, Uptime Kuma, Pi-hole, and Home Assistant. The API sends the latest snapshot, then pushes each change as it happens.
5. When you tap a light toggle, React calls your API, and the API calls Home Assistant with its token.

**When you push code:**

1. GitHub Actions runs the tests, builds the arm64 image, pushes it to GHCR, and commits the new image tag into `deploy/`.
2. Argo CD notices the commit and updates the Deployment to the new tag.
3. Kubernetes pulls the new image from GHCR and swaps the old pod for the new one.

## How each piece works

### The React front end

A Vite + React + TypeScript app. When built, it becomes plain static files (HTML, JavaScript, CSS) that any web server can hand to a browser.

The key rule: **the browser only ever talks to your API**, never directly to Pi-hole or Home Assistant. Two reasons. Your API passwords would be visible to anyone who opened the browser's dev tools. And browsers block a page from calling other sites' APIs unless those sites allow it (CORS), which Pi-hole and friends don't.

### The .NET API (a "backend for frontend")

An ASP.NET Core minimal API. Its job is to hold the secrets, call each service, and reshape everything into one clean format the UI wants. This pattern is called a backend for frontend, or BFF: an API that exists to serve one specific UI.

Three parts inside it:

- **Connectors:** one class per data source (Kubernetes, Pi-hole, Kuma, Home Assistant), each behind a shared interface like `IDataSource`. Adding a new source later means writing one new class.
- **A background poller:** a `BackgroundService` that asks each source for fresh data every few seconds and keeps the latest snapshot in memory. Polling happens once on the server, so five open browser tabs don't mean five times the load on your Pi-hole.
- **Static file hosting:** the API also serves the built React files. One container holds the whole app, which keeps deployment simple.

### The data sources

| Source | How the API talks to it | How it authenticates |
| --- | --- | --- |
| Kubernetes | The official `KubernetesClient` NuGet package | Inside the cluster, the pod's ServiceAccount token is picked up automatically; a read-only ClusterRole limits what it can see (same idea as Homepage's) |
| Pi-hole v6 | Its REST API | Log in with the app password to get a session ID, then send it on each request |
| Uptime Kuma | The JSON endpoints behind your `home` status page | None needed for a public status page |
| Home Assistant | Its REST API: read states, call services (like `light.turn_on`) | A long-lived access token as a Bearer header |

All passwords and tokens live in a Kubernetes **Secret** and reach the API as environment variables, never in your code or Git.

### Live updates with SignalR

Normally a browser has to ask the server for new data (polling). SignalR, Microsoft's real-time library, keeps a WebSocket connection open so the **server pushes** changes the moment the poller sees them. A light switched off in Home Assistant shows up on your dashboard within a second or two, with no refresh. The React side uses the `@microsoft/signalr` client package.

### The container

A multi-stage Dockerfile builds everything in three steps:

1. A Node image builds the React app.
2. A .NET SDK image compiles the API.
3. A small ASP.NET runtime image receives only the finished output from steps 1 and 2.

The final image contains no build tools, so it's smaller, faster to pull onto a Pi, and has less that could be exploited.

One catch: your Pis use **arm64** processors, and GitHub's build servers are **x86**. A container built for one won't run on the other. Docker's `buildx` tool builds for both architectures from one command, so the same image works on your Pis and on any cloud server.

### The Kubernetes resources

The same building blocks as your Uptime Kuma and Homepage manifests, plus a Secret:

| Resource | Its job in this project |
| --- | --- |
| Namespace | A `dashboard` folder grouping everything |
| ServiceAccount + ClusterRole | Read-only access to cluster info |
| Secret | Pi-hole password and Home Assistant token |
| Deployment | Runs the container, restarts it if it crashes |
| Service | A stable internal address for the pod |
| Ingress | Routes `dash.lan` to the Service, with Homepage annotations so it shows up there too |

### CI with GitHub Actions

Every push to `main` triggers a workflow that runs your tests, builds the multi-arch image, and pushes it to GitHub Container Registry (GHCR), tagged with the commit's SHA. Its last step updates the image tag in the repo's deploy manifest. That commit is the handoff to the next piece.

### GitOps with Argo CD

So far you've deployed by running `kubectl apply` yourself. That's **push** deployment. GitOps flips it to **pull**: Argo CD runs inside your cluster, watches the `deploy/` folder in your repo, and whenever it changes, makes the cluster match.

This solves a real problem for a home cluster. GitHub's servers can't reach your Pis, since they're behind your router and only reachable over Tailscale. With GitOps they don't need to: GitHub only writes to Git, and your cluster reaches out to fetch the change. Other benefits:

- Git becomes the record of what's deployed and when.
- Rolling back is a `git revert`.
- No cluster passwords ever leave your house.

## Repo layout

One public GitHub repo (a monorepo) holds everything, so a reviewer sees the whole system in one place:

```
homelab-control-center/
├── web/                         React + TypeScript app (Vite)
│   └── src/
│       ├── App.tsx              live data, routing (#/home, #/music, #/settings...), layout choice
│       ├── App.css              design tokens (dark/light/system) and all styles
│       ├── api.ts               getJson() and postCommand() (adds the CSRF header), ProblemDetails errors
│       ├── auth.ts              useAuth(): signed in? sign in/out for controls
│       ├── live.ts              useLiveSnapshot(): the SignalR connection to /api/live
│       ├── settings.ts          per-device settings in localStorage (layout, theme, sidebar order, board tab, music...)
│       ├── useThrottled.ts      sliders that send while dragging, without flooding
│       ├── useWakeLock.ts       keep screen awake (HTTPS only)
│       ├── cluster.ts, services.ts, home.ts, format.ts  shared calculations and formatting
│       ├── components/          IssueIcon, Meter, Clock, Sidebar, SourceStatus, RoomGrid, LightPanel,
│       │                        EntityControls, NowPlaying, MusicAssistantFrame
│       ├── views/               ClusterPage, HomePage, MusicPage, UptimePage, PiHolePage, StatusBoard, SettingsPage
│       └── types/               NodeSummary, Snapshot (mirror the C# records)
├── api/                         ASP.NET Core API
│   ├── Connectors/              one class per data source: Cluster, PiHole, UptimeKuma, HomeAssistant
│   ├── Sources/                 IDataSource, the poller, the snapshot, the SignalR hub, cluster health, TrustedCa
│   ├── Auth/                    ControlsAuth: sign-in cookie, CSRF header, login rate limit
│   ├── Commands/                HomeCommands: toggle, light, media, artwork endpoints
│   └── Program.cs               endpoints + serving the built UI from wwwroot/
├── api.Tests/                   xUnit v3 tests (unit + WebApplicationFactory integration)
├── deploy/                      the app's Kubernetes manifests (Argo CD will watch this)
│   ├── kustomization.yaml       resource order + image tag (kubectl apply -k deploy/)
│   ├── namespace.yaml, rbac.yaml, service.yaml
│   ├── deployment.yaml          env from Secrets, trust ConfigMap, pi.hole host alias
│   ├── ingress.yaml             dash.lan, TLS from lan-ca, Homepage annotations
│   └── redirect-https.yaml      Traefik HTTP→HTTPS middleware
├── cluster/                     cluster-wide infrastructure, not part of the app
│   ├── cert-manager/lan-ca.yaml home root CA + lan-ca issuer
│   └── music-assistant/         https://music.lan → Music Assistant on the Pi 5
├── docs/                        this plan, CHECKLIST.md (your open items), per-phase guides, handoffs, feature requests
├── .github/workflows/           (Phase 5) CI: test, build, push, bump image tag
├── Dockerfile                   multi-stage, multi-arch (no QEMU needed)
├── .dockerignore
├── LEARNINGS.md                 problems hit and how they were solved
└── README.md                    (Phase 7) architecture diagram + the story
```

Secrets never go in this repo. Kubernetes Secrets are created by hand on the cluster (like `ghcr-pull`), and the CA's private key never leaves it.

## Build plan

Seven phases, each ending with something working you can see. Every phase builds on the last, so don't skip ahead: phase 3 is where the infrastructure learning really starts, and it only makes sense once phases 1 and 2 work.

### Phase 1: Local skeleton

Create the repo, a Vite React app in `web/`, and an ASP.NET Core minimal API in `api/` with one `/api/health` endpoint. Configure Vite's dev proxy so the React app can call the API during development.

- **You'll learn:** monorepo structure, how a front end and API talk in development.
- **Done when:** the page in your browser shows "API OK," fetched from your own API.
- ✅ **Done.**

### Phase 2: First real data (cluster nodes)

Add the `KubernetesClient` package and an `/api/cluster/nodes` endpoint. Locally, it reads the kubeconfig you copy from RP1, which works from anywhere thanks to Tailscale. Show each node as a card with its status, CPU, and memory.

- **You'll learn:** the Kubernetes API, and the difference between kubeconfig auth (your laptop) and in-cluster auth (a pod).
- **Done when:** your laptop shows RP1, RP2, and RP3 with live numbers.
- ✅ **Done** (with four nodes: rp4 was added). Beyond the original scope: 10-second polling, node diagnostics (why a node is unhealthy and when it last checked in), node roles, a Tailscale-style redesign with an **admin table** layout and a **status board** layout for a wall tablet, and a per-device **Settings** page (layout, theme, clock, refresh rate, keep screen awake). Write-up: [`docs/phase-2-walkthrough.md`](phase-2-walkthrough.md).

### Phase 3: Containerize and deploy by hand

Write the multi-stage Dockerfile, build it for arm64 with `buildx`, and push it to GHCR manually. Write the `deploy/` manifests (RBAC, Deployment, Service, Ingress), `kubectl apply` them, and add `dash.lan` to Pi-hole.

- **You'll learn:** images and registries, multi-arch builds, RBAC, and how a pod authenticates to the cluster.
- **Done when:** `http://dash.lan` shows your nodes, on your phone too.
- ✅ **Done.** The API serves the built UI; the image cross-compiles for arm64 without QEMU; it runs non-root with a read-only filesystem; manifests are applied with Kustomize; the GHCR package is **private** and pulled with the `ghcr-pull` Secret. Guide: [`docs/phase-3-guide.md`](phase-3-guide.md).

#### Phase 3 add-on: trusted HTTPS for every .lan app

Right now Traefik only serves `kuma.lan`, `home.lan` and `dash.lan` over plain HTTP, so `https://` on them fails. cert-manager fixes that for every app at once, using your own certificate authority (the same idea as Pi-hole's `tls_ca.crt`).

1. **Install cert-manager** on the cluster with its official manifest or Helm chart. It's a controller that watches for certificate requests and keeps certificates renewed.
2. **Create your home CA** with three resources: a self-signed `ClusterIssuer`, a `Certificate` with `isCA: true` that it signs (your root CA, stored as a Secret), and a second `ClusterIssuer` named `lan-ca` that issues certificates from that root.
3. **Request certificates from each Ingress.** Add the annotation `cert-manager.io/cluster-issuer: lan-ca` and a `tls:` block listing the host (for example `dash.lan`) and a secret name. cert-manager issues the certificate into that Secret, and Traefik serves it on port 443.
4. **Trust the CA once on each device:** export the root CA from its Secret, import it into Windows' Trusted Root Certification Authorities, and install it on your iPhone as a profile, then turn on full trust under Certificate Trust Settings.
5. **Optional: redirect HTTP to HTTPS** with a Traefik `redirectScheme` Middleware, so typing a bare `kuma.lan` always lands on the padlocked version.
6. **Roll it out to Kuma and Homepage too** by adding the same annotation and `tls:` block to their Ingresses.

- **You'll learn:** how TLS and certificate authorities work, Kubernetes controllers and custom resources (`ClusterIssuer`, `Certificate`), and Ingress TLS.
- **Done when:** `https://dash.lan`, `https://kuma.lan` and `https://home.lan` all show a padlock with no warning, on both your PC and your phone.

Keep the CA's private key Secret out of Git; it can sign certificates your devices will trust.

- ✅ **Done for `dash.lan`** (cert-manager v1.21.3, `cluster/cert-manager/lan-ca.yaml`, redirect included). Guide: [`docs/https-guide.md`](https-guide.md).
- **Still to do:** Kuma and Homepage, whose manifests live in another repo. Hand off [`docs/handoff-https-other-apps.md`](handoff-https-other-apps.md).
- **Lesson for later phases:** devices trust the home CA, but **containers don't**. Anything in the cluster calling `https://*.lan` fails certificate checks. Call in-cluster services by their Service address over HTTP, or mount the root certificate (public part only) and point the runtime at it.

### Phase 4: More sources and live updates

Add connectors for Pi-hole and Uptime Kuma, then Home Assistant. Move polling into a `BackgroundService`, push changes over SignalR, and add a light toggle that calls Home Assistant through your API.

- **You'll learn:** the BFF pattern, different auth styles, WebSockets, and sending commands (not just reading data).
- **Done when:** switching a light in the Home Assistant app updates your dashboard without a refresh, and your dashboard's toggle works too.

- ✅ **Done** (Nov 30, live as `0.3.3`). Built well past the original scope. Full guide, concepts and "check yourself" questions: [`docs/phase-4-guide.md`](phase-4-guide.md).
  - **Sources:** `IDataSource` connectors for Pi-hole v6 (app password, reused session, trusts Pi-hole's own CA), Uptime Kuma (public status page), Home Assistant (states plus rooms/devices/integrations from a template) and Kubernetes; a `BackgroundService` poller; SignalR push. Sources without config show "not set up".
  - **Controls:** one dashboard password → HttpOnly, SameSite=Strict cookie; commands also need an `X-Homelab-Request` header; 5 logins a minute. Commands: toggle (lights, switches, fans, toggle helpers), light brightness/color/white/effect (checked against each light's capabilities), media play-pause/next/previous/volume. Album art is proxied (HA's picture URLs carry a token).
  - **UI:** Home by room (one row per device; plug LEDs under Settings → Device extras), a color panel for lights, the Music page (now-playing bar + Music Assistant embedded via `music.lan`), Uptime with a per-device monitor picker, Pi-hole stats, the tablet board with Home/Music/Nodes/Services tabs, and a drag-to-reorder sidebar. All per-device settings live in `localStorage`.
  - **Known limits:** sign-ins end on every deploy (in-memory cookie keys); "Sign in with Home Assistant" can't work inside the Music Assistant embed (HA refuses framing), so use a Music Assistant username/password there; Govee cloud plugs are rate limited (poll ≥ 60 s).
  - **Possible follow-ups (not scheduled):** pause Pi-hole blocking from the dashboard; HA's WebSocket API for instant updates; keep cookie keys in a Secret so sign-ins survive deploys.

#### Phase 4 add-on: phone alerts when a node is unhealthy

Came out of the rp3 incident (see `LEARNINGS.md`): rp3 answered pings the whole time it was broken, so only Kubernetes knew. The check has to ask Kubernetes, and the API already does.

1. Add `GET /api/cluster/health`: `200` when every node is Ready, `503` with the unhealthy node names otherwise. Once the poller exists, answer from its snapshot.
2. In Uptime Kuma, add an HTTP monitor on that URL (every 60 s).
3. Add a Kuma notification (ntfy is simplest: install the app, subscribe to a topic, paste it into Kuma).

Tailscale's part: when the alert arrives away from home, Tailscale (RP1 as subnet router) lets you open the dashboard and SSH in.

Later, a "Rejoin node" button could run the fix over SSH, with a key restricted by a forced `command=` in `authorized_keys`. It has to go over SSH because a node that can't reach the control plane can't receive anything Kubernetes sends it. It needs dashboard authentication first, the same as the light toggle.

- **You'll learn:** health endpoints and status codes for machines (not people), and alerting.
- **Done when:** stopping `k3s-agent` on one Pi sends a notification to your phone within a couple of minutes.

Kuma should monitor this endpoint by its internal address, `http://homelab-control-center.dashboard.svc/api/cluster/health`, not through `https://dash.lan`. Kuma's container doesn't trust the home CA.

#### Phase 4 add-on: HTTPS for Home Assistant (its own certificate)

**Do this after Home Assistant is on the control center** (the Home Assistant connector above). The main reason is to open Home Assistant, and **Music Assistant** inside it, over HTTPS from the dashboard and the wall tablet.

Home Assistant runs on its own Pi 5 (`192.168.50.112`), not behind Traefik, so the `lan-ca` certificates don't reach it automatically. You chose to give it **its own certificate file** rather than routing it through Traefik, so Home Assistant keeps working even when the cluster is down. The cost is copying a renewed certificate over once a year.

1. **Confirm the port first.** On Nov 29 the UI loaded at `http://192.168.50.112/` (port 80), and `:8123` was refused. Check which port `configuration.yaml`'s `http: server_port` uses.
2. **Issue the certificate on the cluster** with a `Certificate` from `lan-ca` (e.g. `cluster/home-assistant/certificate.yaml`):
   - `dnsNames: [ha.lan]` and `ipAddresses: [192.168.50.112]`, so both addresses get a padlock
   - `duration: 8760h` (1 year) and `renewBefore: 720h`. iOS accepts certificates from a user-installed CA for up to 825 days; Chrome has no limit for private CAs.
   - `secretName: ha-lan-tls`
3. **Export it:** `tls.crt` and `tls.key` from `ha-lan-tls`. This `tls.key` is Home Assistant's own key, not the root's. Handle it carefully, but leaking it only affects `ha.lan`. **Never export `lan-root-ca`'s key.**
4. **Copy both files into Home Assistant's `/ssl` folder** with the Terminal & SSH or Samba add-on (install Terminal & SSH first; it also replaces the monitor and keyboard for recovery).
5. **Configure Home Assistant:**
   ```yaml
   http:
     ssl_certificate: /ssl/ha-lan.crt
     ssl_key: /ssl/ha-lan.key
   ```
   Restart Core. Home Assistant then answers **only** HTTPS on its port: `http://` links stop working rather than redirecting, so update bookmarks, the Homepage tile and any Kuma monitor.
6. **Pi-hole:** `ha.lan` → `192.168.50.112` (the open item above).
7. **Renewal:** cert-manager renews the Secret on schedule, but the copy on the Pi 5 doesn't update by itself. Set a calendar reminder about 11 months out to export, copy and restart again. Automating it (a CronJob that copies over SSH) is optional later.

**Effect on the dashboard:** once Home Assistant is HTTPS-only, the API's Home Assistant connector must trust the home CA. Mount the root *certificate* (public part, from `lan-root-ca`'s `tls.crt`) into the dashboard pod and add it to .NET's trust (e.g. `SSL_CERT_FILE`, or a custom `HttpClientHandler` validation that trusts only that root). This is the containers-don't-trust-the-CA lesson again. If the connector is built before this add-on, design it with a configurable base URL so the switch is a config change.

**On the wall tablet:**
- **Trust:** the tablet already needs the home root CA for `https://dash.lan`, and that covers `https://ha.lan` too.
- **Login:** Home Assistant requires a login. Tick "Keep me logged in", or use the **Home Assistant Companion app**, which stays signed in. Only consider Home Assistant's `trusted_networks` auth (no login from the tablet's IP) with care: anyone on that IP gets in.
- **Getting there from the dashboard:** if the dashboard is pinned as a single app (Android app pinning or iPad Guided Access), a link to Home Assistant can't leave it. Either unpin to switch, or use the Companion app as the tablet's "second app".
- **Better for daily use:** let the dashboard control music itself. Music Assistant players are Home Assistant `media_player` entities, so the Phase 4 connector can show now-playing and play/pause/volume directly on the status board. Opening the full Home Assistant or Music Assistant UI is then only for setup and browsing.

- **Done when:** `https://ha.lan` (and `https://192.168.50.112`) shows a padlock on the PC, phone and wall tablet; Music Assistant opens from it; and the dashboard's Home Assistant connector still works over HTTPS.

#### Phase 4 add-on: Sunshine / Moonlight game streaming

The full request, verbatim: [`docs/feature-requests/sunshine-moonlight.md`](feature-requests/sunshine-moonlight.md).

Sunshine (the streaming host) runs **natively on the gaming PC**, because it needs the GPU. It is never deployed to the Pis. Moonlight (the client) runs on the Fire TV, Steam Deck and phone, over Tailscale when away. The control center only **monitors and links to** Sunshine, plus a couple of convenience actions.

**Build after the rest of Phase 4.** It reuses Phase 4's service section and card/row pattern, its Secret and config pattern, its command authentication, the Home Assistant connector (see Wake-on-LAN below), and the alerts add-on.

**Must have**
1. **Sunshine service entry**, laid out like the other Phase 4 services: online/offline from a health check against the Sunshine web UI (default `https://<pc-host>:47990`), and a link that opens it in a new tab.
2. **Gaming PC status, separate from Sunshine**: "PC on, Sunshine down" and "PC off" are different problems and must look different.

**Nice to have**
3. **Wake-on-LAN** button to wake the PC from the dashboard.
4. **Active session indicator** (who is streaming, from which client), *if* the Sunshine API exposes it.
5. **App list** from Sunshine's `/api/apps` (basic auth).
6. **Alerting** through the Uptime Kuma → ntfy path, low priority. The PC being off is normal and must not page anyone; at most, alert on "PC up but Sunshine down".

**Config and secrets:** PC host or IP, Sunshine port, MAC address (for WoL) and the "PC up" check port are config values (env or ConfigMap). Sunshine admin username and password go in a Kubernetes Secret. Use placeholders; you'll fill in the real values.

**Design decisions to make, and things to check before building:**
- **Follow the existing patterns.** There are no service cards yet; Phase 4 creates the services UI. Build Sunshine as one more service in that pattern rather than inventing a new one.
- **Self-signed certificate:** don't turn off certificate validation globally. Give Sunshine its own named `HttpClient` that **pins Sunshine's certificate fingerprint** (a config value). Only if that's impractical, accept any certificate on that one client.
- **"Is the PC up?" without ping:** the dashboard pod drops all Linux capabilities (no `NET_RAW`), so ICMP ping isn't available. Use a TCP connect to a port that's open whenever the PC is on (configurable, e.g. 445 or 3389), separate from Sunshine's port.
- **Wake-on-LAN from a pod probably won't work directly.** Magic packets are UDP broadcasts, and broadcasts don't leave the pod network (flannel). Options, best first:
  1. Ask **Home Assistant** (on the LAN at `192.168.50.112`) to send it through its `wake_on_lan` integration. Phase 4 already talks to Home Assistant.
  2. A small helper with `hostNetwork: true`. This weakens the pod's isolation, so only use it with a reason.
  3. Flag it and skip, rather than hacking around it.
  WoL is a command, so it needs the dashboard authentication decided in Phase 4. The PC's BIOS and network card must have WoL enabled, and it's most reliable over wired Ethernet.
- **Sunshine API:** confirm the current endpoints against Sunshine's docs for the installed version, since they've changed between versions. Don't assume `/api/apps` or any session endpoint exists until checked.
- **Moonlight away from home:** Tailscale on the gaming PC, or reach it through the existing subnet routers (rp1, pihole) at its LAN IP.

**Done when:** Sunshine appears on the dashboard with accurate up/down status; gaming PC status is shown separately; clicking through opens the Sunshine web UI; and the nice-to-haves that were built are documented, with any skipped ones noted along with the reason.

### Phase 5: CI with GitHub Actions

Write `.github/workflows/build.yaml`: run tests (`dotnet test`, `npm run build`, `npm run lint`), build the multi-arch image, push to GHCR tagged with the commit SHA, then commit the new tag into **`deploy/kustomization.yaml`** (`images[0].newTag`; `kustomize edit set image` does it).

- **You'll learn:** Actions workflows, cross-architecture builds, and registry auth with the built-in `GITHUB_TOKEN`.
- **Done when:** a push to **`master`** (the default branch) produces a new image in GHCR with no manual steps.
- **Status: done (Nov 30).** First `master` run pushed `d69625a`, now live. The first push failed with `denied` until the package granted the repo Write access; see [`docs/phase-5-guide.md`](phase-5-guide.md). Image tags are now 7-char SHAs; `0.3.3` was the last hand-built one.
- **Original brief:** before Phase 5 a release is manual and was error-prone (stale laptop checkouts, a forgotten `newTag`, reusing tags). The workflow should: on push to `master`, run `dotnet test api.Tests`, `npm ci && npm run lint && npm run build` in `web/`; build `linux/arm64,linux/amd64` with buildx and push `ghcr.io/mferraro23/homelab-control-center:<short SHA>`; then set `newTag` in `deploy/kustomization.yaml` to that SHA and commit it back (skip CI on that commit, e.g. `[skip ci]`, so it doesn't loop). Until Phase 6, `kubectl apply -k deploy/` stays manual after CI. PRs should run the tests only (no push). The desktop PC has no Docker, so CI also removes the "build on the laptop" step.
- **Notes:** the Dockerfile already cross-compiles, so no QEMU setup step is needed. `GITHUB_TOKEN` can push to a private package owned by the same repo (`permissions: packages: write`), and the cluster keeps pulling with `ghcr-pull`. Once CI pushes, the PC's push token can be deleted.

### Phase 6: GitOps with Argo CD

Install Argo CD on the cluster and create one Application pointing at the repo's `deploy/` folder (Argo CD reads `kustomization.yaml` natively). From now on, you never run `kubectl apply` for this app. A second Application can manage `cluster/` (cert-manager's CA). The `ghcr-pull` Secret and other hand-made Secrets stay out of Git.

- **You'll learn:** reconciliation (the cluster continuously matching Git), drift detection, and rollback by `git revert`.
- **Done when:** you push code, and a few minutes later it's live on `dash.lan` without touching the cluster.
- **Status: done (Nov 30).** Argo CD v3.6.3; four apps (`root`, `argocd`, `homelab-control-center`, `cluster-config`) Synced/Healthy; self-heal tested; merging PR #17 deployed `adca365` with no `kubectl`. Admin password changed, initial Secret deleted, `argocd.lan` in Pi-hole. See [`docs/phase-6-guide.md`](phase-6-guide.md).

### Phase 7: Portfolio polish

- A README with the architecture diagram, screenshots or a GIF, and a short "why I built this"
- A CI status badge
- A 1 to 2 minute demo video, since the live app is only reachable on your network
- A write-up on your portfolio site about the hardest problem you solved
- A line explaining the security design: the dashboard is only reachable on the LAN or through Tailscale, so it never touches the public internet; plus the least-privilege story (read-only ServiceAccount, non-root read-only container, a private CA whose key never leaves the cluster)
- The rp3 debugging story from `LEARNINGS.md`: the dashboard's first real run caught a node a stray k3s install kept breaking

**Done when:** someone who's never seen it understands what it is and how it works from the README in about a minute.

## Learning while you build

The goal is to finish able to explain every line in an interview, so use Claude Code as a tutor, not a code generator.

> **How it has actually gone (Phases 2 to 3):** Claude Code has written most of the code, and each phase's guide in `docs/` explains every change, with concepts and check-yourself questions. To keep the interview test honest, read each guide and answer its questions before starting the next phase. For a phase you want to write yourself, use the prompt below.

- **Write the new parts yourself.** Let Claude Code handle boilerplate you already understand (project scaffolding, CSS). Write the Kubernetes, Docker, and CI pieces by hand, with Claude Code explaining and reviewing.
- **Ask for hints before answers.** "I'm stuck on X, give me a hint" teaches more than "fix X."
- **Ask why, not just how.** When something breaks, paste the error and ask what it means before asking for the fix.
- **The interview test:** if you can't explain a line, stop and ask about it before moving on.
- **Keep a `LEARNINGS.md`** in the repo with problems you hit and how you solved them. It becomes your portfolio write-up almost for free.

A prompt to start each phase in Claude Code:

```
We're building the Homelab Control Center: a React + TypeScript front end and an ASP.NET Core API, deployed to my 4-node k3s cluster on Raspberry Pis (arm64).

Read docs/PLAN.md first, especially "Current status", then LEARNINGS.md.

We're on Phase [N]: [paste the phase description from the plan].

I want to learn this, not just finish it. So:
1. Before writing anything, explain the concepts this phase needs and why.
2. Let me write the core code myself. Give hints when I'm stuck, not full solutions, unless I ask.
3. Write boilerplate I already know, but explain anything new.
4. Review my code when I'm done, and point out what a senior engineer would change.
5. At the end, give me 3 questions to check I understood the phase.
```

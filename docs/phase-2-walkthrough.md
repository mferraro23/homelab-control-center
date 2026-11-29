# Phase 2 walkthrough: connecting the front end to the node data

What Claude Code changed to finish Phase 2's wiring, why each change was made, and how to check it yourself. Styling is left for you on purpose: the page is plain HTML with a `<table>`, ready for CSS.

## Where things stood

The API side was done: `ClusterConnector`, the `NodeSummary` record and `GET /api/cluster/nodes` all worked. On the front end, `App.tsx` fetched the nodes and `NodeCard` was meant to render each one, but `npm run build` failed with eight errors:

```
components/NodeCard.tsx(6,17): error TS2551: Property 'Name' does not exist on type 'NodeSummary'. Did you mean 'name'?
...
```

## The changes, one at a time

### 1. Property names: C# PascalCase becomes JSON camelCase

**Problem:** `NodeCard.tsx` read `node.Name`, `node.CpuCores` and so on. The C# record says `Name`, but the JSON the browser receives says `name`:

```json
[{"name":"rp1","status":"Ready","cpuCores":4,"cpuUsedCores":0.41,"memoryBytes":8241737728,"memoryUsedBytes":3198418944}]
```

**Why:** ASP.NET Core serializes with `System.Text.Json` using its *web defaults* (`JsonSerializerDefaults.Web`), and those turn property names into camelCase. C# convention and JavaScript convention both get what they expect, and the conversion happens at the boundary.

**Fix:** use the camelCase names everywhere in TypeScript. Your `web/types/NodeSummary.ts` was already right; only the component and the `key` in `App.tsx` were wrong.

**Key idea:** TypeScript types exist only at compile time. `res.json() as Promise<NodeSummary[]>` is a *promise you make to the compiler*, not a check. If the type had been wrong instead of the component, everything would have compiled and you'd see `undefined` on screen. The type file is a contract you keep in sync with the C# record by hand. (Later, tools like NSwag or OpenAPI codegen can generate it from the API.)

**Try it:** run the API, open `http://localhost:5080/api/cluster/nodes` in a browser and look at the property names.

### 2. Files moved into `web/src/`

**Moved:** `web/types/NodeSummary.ts` to `web/src/types/` and `web/components/NodeCard.tsx` to `web/src/components/NodeRow.tsx`. I used `git mv`, but Git decides renames by content similarity, so `NodeSummary.ts` shows as a rename while the rewritten `NodeRow.tsx` shows as a delete plus an add.

**Why:** `web/tsconfig.app.json` has `"include": ["src"]`. Files outside `src` were only type-checked because `App.tsx` happened to import them, and Vite's convention is that all app code lives under `src/`. The plan's repo layout also puts it there.

### 3. `NodeCard` became `NodeRow` plus a new `NodeTable`

**Problem:** `NodeCard` returned a `<tr>`, and `App.tsx` rendered those rows directly inside `<main>`. A `<tr>` is only valid inside a `<table>` (in a `<thead>`, `<tbody>` or `<tfoot>`). Browsers "repair" invalid HTML in unpredictable ways, often by throwing the row tags away, so the cells run together as plain text. React also logs a warning in dev (`<tr> cannot be a child of <main>`).

**Fix:**

- `web/src/components/NodeTable.tsx` renders `<table>`, a `<thead>` with column headers (`<th scope="col">`, so screen readers know each header labels a column), and a `<tbody>` that maps nodes to rows.
- The row component was renamed `NodeRow`, because a component returning a table row isn't a "card." Its name now says what it renders.

**Table or cards?** The plan says "show each node as a card." You'd started with a table, so I kept that structure. If you want cards, that's a styling-phase decision: swap `NodeTable` for a grid of `<article>` elements. The data flow doesn't change.

**`key={node.name}`:** React uses `key` to match list items between renders, so it can update a row in place instead of rebuilding it. It has to be stable and unique among siblings. Node names are unique in a cluster, so they're a perfect key. (An array index is a bad key once items can be added, removed or reordered: the keys shift and React updates the wrong rows.)

### 4. A shared `getJson` helper (`web/src/api.ts`)

**Problem:** the two `fetch` chains in `App.tsx` were copy-pasted, and both turned any error into `HTTP 502` and nothing more, even though the API sends a helpful message.

**Fix:** one function, `getJson<T>(url, signal)`:

1. Calls `fetch`, passing the `AbortSignal` through.
2. If `res.ok` is false (status not 2xx), it throws an `Error` with the best message available.
3. Otherwise it parses the JSON as `T`.

**Where the message comes from:** `Results.Problem(...)` in `Program.cs` sends a **ProblemDetails** body (an RFC 9457 standard) with `Content-Type: application/problem+json`:

```json
{ "type": "...", "title": "Node Cluster Unreachable", "status": 502, "detail": "An error occurred while retrieving node summaries." }
```

The helper reads `detail`, then `title`, then falls back to `HTTP 502`. It only parses the body when the content type is `application/problem+json`. When the API is *down*, the 500 comes from Vite's proxy, not from our API, and has no problem body (see "Proxy failure vs. CORS failure" in `LEARNINGS.md`).

**`<T>` (a generic):** the caller says what shape to expect, as in `getJson<NodeSummary[]>(...)`, and the return type follows. It's the same idea as `List<T>` in C#.

### 5. Separate error state for health and nodes

**Problem:** one `error` state was shared by both requests. If the cluster was unreachable, the nodes request failed, `error` was set, and the page said **"API unreachable"** even though the API was fine and `/api/health` returned OK. The two requests can fail independently, so they need independent state.

**Fix:** `App.tsx` now has `healthError` and `nodesError`. Each section shows its own loading, error, empty and data states:

| State | Health section | Nodes section |
| --- | --- | --- |
| Loading | "Checking API…" | "Loading nodes…" |
| Error | "API unreachable: …" | "Couldn't load nodes: …" |
| Empty | n/a | "The cluster reported no nodes." |
| Data | "API OK" | the table |

The empty case matters because `[]` is truthy in JavaScript. Before, an empty array would render nothing at all, with no message.

**`reportUnlessAborted`:** when the component unmounts, or when React StrictMode runs the effect twice in dev, the cleanup calls `controller.abort()`. Aborted fetches reject with an `AbortError`. That's our own cleanup, not a failure, so the helper ignores errors once `signal.aborted` is true. This is the same check you already had, now in one place.

### 6. Formatting numbers (`web/src/format.ts`)

**Problem:** the raw numbers aren't readable. Memory arrives in bytes (`8241737728`). CPU usage arrives as fractional cores (`0.412345678`, meaning 41% of *one* core).

**Fix:** three small pure functions:

- `formatGiB(bytes)` divides by 1024³ and gives `7.7 GiB`. (GiB = 1024³ bytes. Kubernetes reports memory in binary units like `Ki`, so GiB is the honest unit here.)
- `formatCores(cores)` shows whole numbers as-is (`4`) and fractions to 2 decimals (`0.41`).
- `formatUsage(used, total, format)` gives `3.0 GiB / 7.7 GiB (39%)`. When `used` is `null`, it shows `7.7 GiB (usage unavailable)`.

**Why `null` and not 0:** the API returns `null` usage when metrics-server didn't answer, or had no data for that node yet. Showing `0%` would claim the node is idle, which is false. Showing "unavailable" is honest. This is why the C# record uses `decimal?` and the TS type uses `number | null`.

**Why format in the UI and not the API:** the API reports facts in base units, and each UI decides how to show them. A future phone widget might want MB, or a gauge.

### 7. API: fixed the 401/403 log line (`api/Program.cs`)

**Problem:** in the `HttpOperationException` catch, `logger.LogError(statusCode, detail)` compiled, but not the way it reads. The first parameter of that overload is an `EventId`, and `int` converts to `EventId` implicitly. So the log got event ID 401 and the message, and **the exception itself (stack trace, response) was dropped**. `statusCode` was also computed but never used in the response.

**Fix:**

```csharp
var reason = ex.Response.StatusCode switch
{
    HttpStatusCode.Unauthorized => "Kubernetes rejected our credentials (401). ...",
    HttpStatusCode.Forbidden => "Kubernetes denied access (403). ...",
    _ => $"Kubernetes returned HTTP {(int)ex.Response.StatusCode}."
};
logger.LogError(ex, "Error retrieving node summaries: {Reason}", reason);
```

- A `switch` expression replaces the nested ternaries.
- `LogError(ex, ...)` puts the exception first, so the stack trace is logged.
- `{Reason}` is a **message template**, not string interpolation. The logger stores `Reason` as a named field, which you can search and filter on in structured logging tools. Don't use `$"..."` in log calls.
- The response stays a **502 Bad Gateway** on purpose. The browser's request was fine; *our upstream* (Kubernetes) refused *us*. A 401 would tell the browser that *it* needs to log in, which is wrong. The specific reason goes to the log, where the owner can see it, not to the client.

**Not changed:** `GetKubernetesNodesMetricsAsync()` in `ClusterConnector` doesn't receive the `CancellationToken`. That's a library limit (the extension method in KubernetesClient 21 takes no token), not a bug in your code.

### 8. New tests

`api.Tests/ClusterConnectorTests.cs` (unit tests, no app started):

- `ToSummary_WithoutUsage_LeavesUsageNull`: capacity `"4Gi"` becomes 4·1024³ bytes, and usage stays `null`.
- `ToSummary_WithUsage_ConvertsQuantities`: metrics-server reports CPU in **nanocores** (`250000000n` = 0.25 cores) and memory in `Ki`. This proves `ResourceQuantity.ToDecimal()` converts both to base units.

`api.Tests/ClusterNodesEndpointTests.cs` (an integration test, so it starts the app):

- `Nodes_ClusterUnreachable_Returns502Problem` uses `factory.WithWebHostBuilder(... ConfigureTestServices(...))` to replace the registered `IKubernetes` with one pointed at `http://127.0.0.1:1`, where nothing listens. The connection is refused, which is the same failure you get when Tailscale is down, and the test asserts a `502` with an `application/problem+json` body titled `Node Cluster Unreachable`. This is the "customized copy of the shared app" pattern from `LEARNINGS.md` section 3. The last registration of a service wins, which is why adding a second `IKubernetes` replaces the first.

Result: `total: 8, succeeded: 7, skipped: 1` (the skipped one is your explicit real-cluster test).

## How it was verified

There's no cluster in Claude Code's cloud container, so I ran a **fake Kubernetes API**: a 20-line Node server that answers `/api/v1/nodes` and `/apis/metrics.k8s.io/v1beta1/nodes` with JSON shaped like three Pis. A throwaway kubeconfig pointed at it, and the real API, Vite and a headless browser ran on top. Three scenarios:

1. **Healthy:** rp1 and rp2 showed CPU and memory usage. rp3 (no metrics, status `Unknown`) showed "usage unavailable."
2. **Cluster down** (fake server stopped): "API OK" still showed, and the nodes section said "Couldn't load nodes: An error occurred while retrieving node summaries." The API log showed `HttpRequestException: Connection refused`.
3. **metrics-server down** (metrics endpoint returns 503): all nodes were listed with usage `null`. The API logged `Node metrics unavailable; returning nodes without usage`.

A kubeconfig is just YAML saying "server is here, use this token." Pointing it somewhere else is a handy way to test anything that talks to Kubernetes.

## Running it against the real cluster

This is how Phase 2's "done when" was met on Nov 29:

- Copy `/etc/rancher/k3s/k3s.yaml` from RP1 to `~/.kube/config` on your PC: `ssh -t rp1@rp1 "sudo cat /etc/rancher/k3s/k3s.yaml" | Out-File -Encoding ascii $HOME\.kube\config`. Then delete any `[sudo]` prompt line that ended up above `apiVersion: v1`.
- Change `server: https://127.0.0.1:6443` to `https://192.168.50.103:6443`. That IP is in the API server's certificate; check with `openssl x509 ... -ext subjectAltName` on RP1. With RP1 as a Tailscale subnet router, the same address works away from home.
- Check the connection: `dotnet test -- --filter-method "*GetNodesTest" --explicit on`. Filtering selects the test, but xUnit v3 still skips `Explicit` tests unless `--explicit on` is passed.
- `dotnet run --project api --launch-profile http` and `npm run dev` (from `web/`), then open `http://localhost:5173`.

This kubeconfig is only for development. Once the API runs in the cluster (Phase 3), it authenticates with its pod's ServiceAccount, and `BuildDefaultConfig()` picks that up automatically.

---

# Part 2: polling and node diagnostics

The first real run showed rp3 as `Unknown`. Diagnosing it took `kubectl describe` and SSH (see the Log in `LEARNINGS.md`). Two additions make the dashboard more useful for that: it refreshes itself, and it says *why* a node is unhealthy.

## 9. Polling: `usePolledJson` (`web/src/usePolledJson.ts`)

A custom hook that fetches a URL now, then every 10 seconds:

```ts
const nodes = usePolledJson<NodeSummary[]>('/api/cluster/nodes', 10_000)
// nodes.data, nodes.error, nodes.updatedAt
```

**What a custom hook is:** a function starting with `use` that calls other hooks (`useState`, `useEffect`). It lets the polling logic be written once and used for both `/api/health` and `/api/cluster/nodes`. `App.tsx` shrank as a result: the effect, the abort handling and the error states all moved into the hook.

**Design choices:**

| Choice | Why |
| --- | --- |
| `setTimeout` after each response, not `setInterval` | `setInterval` fires every 10 s whether or not the last request finished. If the cluster is slow, requests pile up. Scheduling the next poll after the response means there's never more than one in flight. |
| Skip polls while the tab is hidden; poll immediately when it's shown | No point hitting the API for a tab nobody is looking at. The `visibilitychange` event triggers a fresh poll when you come back, so you never see old data. The `inFlight` flag stops that extra poll from overlapping one already running. |
| Keep the last good data on error | If one refresh fails, a blank page would hide what you knew a moment ago. The page shows the old table with "Couldn't refresh, showing data from 4:36 PM: …". |
| Cleanup aborts the fetch, clears the timer and removes the listener | Everything an effect starts, its cleanup must stop. Otherwise an unmounted component keeps polling forever. |

**Why 10 seconds:** Kubernetes marks a node `Unknown` about 40 s after its heartbeats stop, so a 10 s poll shows that within seconds of Kubernetes knowing it.

**Rows update in place:** each poll replaces the array, but the `key={node.name}` on each row lets React match old rows to new ones, so it only updates the cells whose text changed.

**This is a stopgap.** In Phase 4, a `BackgroundService` polls the cluster *once* on the server and SignalR pushes changes to every open tab. Then this hook is deleted. With polling, five open tabs mean five times the requests; with SignalR, it doesn't matter how many tabs are open.

**In dev you'll see two requests at load.** React StrictMode runs effects twice in development on purpose, to catch effects that don't clean up. The first request is aborted immediately. Production builds don't do this.

## 10. Why a node is unhealthy: `StatusMessage` and `LastHeartbeat`

Every node has a `Ready` condition, which the kubelet updates with each heartbeat. When heartbeats stop, the control plane flips it to `Unknown` and records why. That's the table you saw in `kubectl describe node rp3`:

```
Ready  Unknown  Sun, 29 Nov 2026 10:25:52  ...  NodeStatusUnknown  Kubelet stopped posting node status.
```

**API (`ClusterConnector.ToSummary`):** the `NodeSummary` record gained two fields:
- `StatusMessage`: the condition's `Message` (or `Reason` if there's no message). It's `null` for Ready nodes, because "kubelet is posting ready status" is noise.
- `LastHeartbeat`: the condition's `LastHeartbeatTime`, as a `DateTimeOffset`. The client library gives a `DateTime` with an unspecified kind; Kubernetes timestamps are UTC, so `DateTime.SpecifyKind(..., Utc)` says so explicitly. Otherwise it could be read as local time and be off by hours.

**JSON has no date type:** `DateTimeOffset` is sent as an ISO 8601 string, like `"2026-11-29T15:25:52+00:00"`. That's why the TS type is `lastHeartbeat: string | null`, and the front end turns it into a `Date` with `new Date(iso)`.

**UI (`NodeRow`):** under the status of an unhealthy node:

> Unknown
> Kubelet stopped posting node status. Last heartbeat 3 min ago.

**Keeping render pure:** the first version called `new Date()` inside `NodeRow` to work out "3 min ago." The linter flagged it (`react(purity)`): a component should give the same output for the same props, and `new Date()` is different every time React happens to render. The fix passes `asOf`, the time the data was fetched, down from `App` → `NodeTable` → `NodeRow`. "3 min ago" is measured from the fetch, which is accurate to within one poll, and it updates when new data arrives.

**Tests:** `ToSummary_ReadyNode_HasNoStatusMessage` and `ToSummary_UnhealthyNode_ExplainsWhyAndWhen`, using rp3's real message and heartbeat time.

## How Part 2 was verified

The fake Kubernetes API from Part 1, extended so that rp3 starts broken (`Unknown`, with the real message, last heartbeat 3 min ago) and a `POST /heal` fixes it. With a headless browser on the page:

1. **Broken:** rp3 showed "Kubelet stopped posting node status. Last heartbeat 3 min ago."
2. **Healed, no reload:** within one poll, rp3 changed to Ready with usage numbers. rp1's CPU number changed between polls too.
3. **Cluster down:** "Couldn't refresh, showing data from 4:36:34 PM: An error occurred while retrieving node summaries." with the last table still visible.
4. **Timing:** requests at 0, 10 015 and 20 075 ms, so evenly spaced with no overlap (plus the StrictMode duplicate at 0).

## 11. Cancelled requests aren't errors (`api/Program.cs`)

Refreshing the page made Visual Studio stop on a `TaskCanceledException` in `ListNodeAsync`. When the browser leaves, ASP.NET cancels the request's `CancellationToken`, and the Kubernetes call throws. Nobody is waiting for the answer, so the endpoint now catches it and returns `Results.Empty`:

```csharp
catch (OperationCanceledException) when (ct.IsCancellationRequested)
```

The `when` is an **exception filter**. It only catches the exception if the condition is true. A *timeout* talking to Kubernetes throws the same exception type, but without `ct` cancelled, and that one should stay an error. `TaskCanceledException` is a subclass of `OperationCanceledException`, so catching the base type covers both.

---

# Part 3: styling

The table became a grid of cards, because a table doesn't fit a phone screen and the plan calls for cards. Errors became an orange "!" you click for the message.

## 12. Layout

- **`NodeGrid`** is a `<ul>` with CSS grid: `repeat(auto-fill, minmax(min(100%, 14rem), 1fr))`. That makes as many columns as fit, each at least 14rem wide: four across on a desktop, one on a phone. No media queries needed. `min(100%, 14rem)` stops a card overflowing a screen narrower than 14rem.
- **`NodeCard`** (renamed again from `NodeRow`) is an `<article>` with the name, a status badge and two `UsageBar`s. The class `status-ready`, `status-notready` or `status-unknown` lets CSS colour the badge and give unhealthy cards an orange outline.
- **`UsageBar`** shows the label and percentage, a bar, and the raw numbers ("1.3 GiB of 3.7 GiB"). The bar turns orange at 75% and red at 90%. It has `role="meter"` with `aria-value*` attributes, so a screen reader announces "Memory, 36%" instead of nothing. `formatUsage` was replaced by `percentOf`, which still returns `null` (shown as "n/a") instead of 0 when metrics are missing.
- **Header:** the API's health became a pill in the top right. The section header shows "3 of 4 ready · Updated 5:01 PM", which becomes "Stale since …" in orange after a failed refresh.

## 13. `IssueIcon`: errors on demand

Every error now appears as a small orange "!" next to what it's about: an unhealthy node's badge, the API pill, or the stale timestamp. Clicking it shows the message in a bubble.

- **It's a real `<button>`,** so it works with the keyboard (Tab to it, Enter or Space to open) without extra code. `aria-label` gives it a name ("Why rp3 is Unknown"), `aria-expanded` says whether it's open, and `aria-controls` links it to the bubble.
- **Closing:** while open, an effect listens for `pointerdown` anywhere on the page and for the Escape key. A click outside the icon (`!wrapper.current.contains(event.target)`) closes it. The listeners are only attached while open, and removed in the cleanup. This is the same "everything an effect starts, its cleanup stops" rule as the polling hook.
- **`useRef`** gives a handle to the icon's DOM element without causing re-renders. **`useId`** generates an id that's unique even with many icons on the page.
- **Positioning:** the wrapper is `position: relative` and the bubble is `position: absolute` just below it. `align` chooses which edge they line up with (`end` for icons on the right of the page), and `max-width: min(18rem, 80vw)` keeps it on screen on a phone.

## 14. Colours and dark mode

All colours are **CSS custom properties** (variables) on `:root`, defined once for light mode and redefined inside `@media (prefers-color-scheme: dark)`. Components only use `var(--…)`, so dark mode needed no component-specific CSS. Text on tinted badges uses darker `--*-text` shades, which keeps contrast readable (4.5:1 is the accessibility guideline for small text). `font-variant-numeric: tabular-nums` makes every digit the same width, so the numbers don't shift sideways as they update. The bars animate to new values, unless the OS "reduce motion" setting is on.

## 15. A clearer message when the API is down

When the API isn't running, Vite's dev proxy answers `502` without a ProblemDetails body. `getJson` now turns any 5xx without one into "No response from the API (HTTP 502). Is it running?" instead of a bare "HTTP 502".

## How Part 3 was verified

Against the fake cluster (four nodes: rp3 Unknown, rp2 at 80%+, rp4 at 95% memory), with screenshots in light mode, dark mode and at iPhone width:
- No sideways scrolling on the phone; the cards stack in one column.
- The "!" opens the bubble on click and closes on Escape and on a click elsewhere.
- **Cluster down:** cards stay, the header reads "Stale since …" with a "!" explaining why.
- **API down:** the pill turns orange "API unreachable" with a "!".

---

# Part 4: redesign and settings

The card design from Part 3 looked like generic AI output: a rounded box with a shadow around everything, pills, and the default palette. The redesign follows Tailscale's admin console instead: neutral greys, one blue accent, thin divider lines instead of boxes, small uppercase column labels, and colour used **only for status**. Three directions were mocked up and rendered for a wall tablet and a phone; you picked **A (admin table)** as the default, with **C (status board)** available from a new settings page for the wall tablet.

> **Lesson on asking for design:** "make it clean and professional" gets you the average. What worked: a reference screenshot (Tailscale), a constraint ("no cards"), and the context ("a wall-mounted tablet, but also phone and laptop"), followed by choosing between rendered options.

## 16. Two layouts, one data source

```
App
├── useSettings()             ← which layout, theme, refresh rate…
├── usePolledJson(health)     ← polling lives here, ABOVE the views
├── usePolledJson(nodes)
├── useWakeLock()
└── route?  #/settings → AdminShell + SettingsPage
            layout=board → StatusBoard          (C)
            otherwise    → AdminShell + ClusterPage (A)
```

The data is fetched in `App` and passed down. Switching layouts or pages swaps the *view* but keeps the data, so there's no "Loading…" flash. Shared pieces live outside the views: `cluster.ts` (ready count, cluster-wide usage, role names, sort order), `Meter` (the thin bar), `IssueIcon`, and `ApiState`/`NodesState` (exported from `ClusterPage` and reused by the board).

- **`views/ClusterPage.tsx` (A):** a real `<table>`. A node with a problem gets a tinted row, an orange "Not reporting" status and a "!". "Last seen" says "Now" for Ready nodes. The Ready condition's own heartbeat can lag by up to 5 minutes on a healthy node (the kubelet only rewrites it when something changes), so a time there would look alarming for no reason. On phones the table turns into stacked rows with CSS alone (`display: grid` on `<tr>`).
- **`views/StatusBoard.tsx` (C):** a left column with a live `Clock`, cluster totals and a **Needs attention** list, plus a compact node list on the right. On a wall display nobody taps a "!", so problems are written out in full in Needs attention.
- **`components/Clock.tsx`** has its own `useState` and `setInterval`, so its ticking re-renders only the clock, not the whole page. It uses `Intl.DateTimeFormat(...).formatToParts()` so "PM" can be styled smaller than the digits.
- **Roles:** the API now sends `Roles`, read from labels like `node-role.kubernetes.io/control-plane`. k3s also adds the legacy `master` label, so the UI hides `master` when `control-plane` is present.
- **Sorting:** `byName()` sorts with `localeCompare(..., { numeric: true })`, so `rp10` would come after `rp9` rather than after `rp1`.

## 17. Settings (`web/src/settings.ts`, `views/SettingsPage.tsx`)

**Saved per device, in `localStorage`.** The wall tablet wants the board while your laptop wants the table, so these aren't account settings and don't belong on the API. Reading is defensive: `localStorage` can throw (private windows) and can contain anything. Each value is checked against an allowed list, and anything unrecognised falls back to the default.

**`?layout=board` in the address overrides the saved layout.** Kiosk browsers sometimes wipe storage, but a bookmarked URL survives. The settings page shows the exact URL to bookmark, and warns when the URL is overriding your choice.

| Setting | Options | Notes |
| --- | --- | --- |
| Layout | Admin table / Status board | |
| Theme | Dark / Light / System | Sets `<html data-theme="…">`. The CSS defines tokens for `dark` and `light`, and for `system` inside `@media (prefers-color-scheme: light)`. |
| Clock | 12-hour / 24-hour | Board only |
| Refresh every | 5 s / 10 s / 30 s / 1 min | Changing it restarts the polling effect, because `intervalMs` is in its dependency list. |
| Keep screen awake | on / off | Screen Wake Lock API, see below |

**Pages without a router:** `useHashRoute()` reads `window.location.hash` and listens for `hashchange`. `#/settings` shows settings; anything else shows the dashboard. Two pages don't justify a router library, and the back button works for free.

**Accessible controls from native elements:**
- The segmented buttons are real `<input type="radio">`s, hidden but still focusable, inside `<label>`s. Arrow keys move between options, and screen readers announce "Layout, radio group". The hidden radio fills its label (`position: absolute; inset: 0` inside a `position: relative` label) so it stays in the right place.
- The toggle is `<input type="checkbox" role="switch">`, styled with `appearance: none`.
- Each setting's title has an id from `useId()`, which labels its control through `aria-labelledby`.

## 18. Keep screen awake (`web/src/useWakeLock.ts`)

`navigator.wakeLock.request('screen')` stops the display from sleeping. Three details:
- **Secure pages only.** Browsers offer it over HTTPS or on `localhost`, not on `http://dash.lan`. The setting is disabled with an explanation until the Phase 3 HTTPS add-on.
- **The browser drops the lock whenever the page is hidden** (another app, screen off), so the hook asks again on `visibilitychange`.
- **Cleanup releases it,** and a `cancelled` flag covers the case where the setting is turned off while a request is still pending.

## 19. Fonts are bundled, not fetched

Inter and JetBrains Mono come from the `@fontsource-variable/inter` and `@fontsource/jetbrains-mono` npm packages. Vite copies the font files into the build, so the dashboard never calls Google Fonts. It's LAN-only, and Google shouldn't see every time your wall tablet reloads.

## Bugs caught by the renders

- **A `<td>` with `display: flex` stops being a table cell.** Its borders and row heights broke. The flex layout moved to a `<div>` inside the cell.
- **`white-space: nowrap` is inherited.** Added to stop "Not reporting" wrapping, it also stopped the "!" bubble's message wrapping, so the text ran out of the box. The bubble now sets `white-space: normal`.
- **"API · API connected"** on the board: `ApiState` got a `short` option for places where a label already says "API".

## What's next

1. **Phase 3:** containerize and deploy to the cluster. Then bookmark `https://dash.lan/?layout=board` on the wall tablet.
2. **Alerts** (planned in `PLAN.md` under Phase 4): a `/api/cluster/health` endpoint that Uptime Kuma checks, sending a phone notification when a node goes unhealthy.

## Check yourself

<details>
<summary>The C# record has <code>CpuUsedCores</code>. You write <code>node.CpuUsedCores</code> in TS, and the TS type <em>also</em> says <code>CpuUsedCores</code>. Does it compile? What shows on screen?</summary>

It compiles, because the type and the code agree, and TypeScript never sees the real JSON. On screen you get nothing: the JSON key is `cpuUsedCores`, so `node.CpuUsedCores` is `undefined`, which React renders as empty. Types describe what you *expect*; they don't check what *arrives*.
</details>

<details>
<summary>Kubernetes returns 403 to our API. What status does the browser get, and why not 403?</summary>

502. The browser's request to our API was fine; our API's request to Kubernetes was refused. Passing 403 through would tell the browser it lacks permission, which isn't true, and it would leak details about the backend. The real reason is logged server-side.
</details>

<details>
<summary>Why does <code>NodeRow</code> show "usage unavailable" instead of 0% when <code>cpuUsedCores</code> is <code>null</code>?</summary>

`null` means "we don't know" (metrics-server didn't answer or had no data for the node). 0% would be a false claim that the node is idle. Keeping `null` distinct from 0, from the C# `decimal?` through the TS `number | null`, is what makes the honest display possible.
</details>

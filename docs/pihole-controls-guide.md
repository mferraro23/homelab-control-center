# Pi-hole controls and a livelier board

**Goal:** run Pi-hole from the dashboard instead of opening `pi.hole`, and make the Services tab feel alive. This comes before Phase 7, so the README screenshots and demo video show the better version.

Claude Code built it and tested it against your real Pi-hole from the desktop PC (details at the end). After the PR merges, CI builds it and Argo CD deploys it. There's nothing to run.

## What you can do now

On the **Pi-hole** page (desktop) and the board's **Services** tab. Viewing is open to anyone; **changing anything needs the dashboard sign-in** (Settings → Controls), the same as the light switches.

| Control | What it does in Pi-hole |
| --- | --- |
| **Pause** 5 min / 30 min / 1 hour / until resumed | Turns blocking off for every device, with a live countdown. Pi-hole turns it back on by itself when the timer ends. |
| **Resume blocking** | Turns it back on now. |
| **Allow** next to a domain in **Just blocked** | Adds it to Pi-hole's allow list, after a confirm. For "this site is broken": what it needs is usually at the top of this list. **Undo** appears for a moment afterwards. |
| **Your lists**: type a domain, pick Block or Allow, **Add** | Adds an exact domain to Pi-hole's deny or allow list. Typing also filters both lists, so it doubles as "is this already listed?". |
| **×** on a listed domain | Removes it from that list. |
| **Update blocklists** | Re-downloads every blocklist (Pi-hole's "gravity"). Takes from seconds to a few minutes; Pi-hole also does this weekly on its own. |

And to look at:

- **Ring:** the share of queries blocked. It greys out while paused.
- **Counters:** queries, blocked and clients, gliding to each new value.
- **Last 24 hours:** one bar per 10 minutes, all queries in grey and blocked ones in violet. Hover for the exact numbers.
- **Just blocked:** live, with new domains sliding in at the top.
- **Most blocked** and **Busiest devices:** Pi-hole has no names for most devices, so they show as IPs.
- **Uptime tiles** (board): a response-time sparkline (red ticks are failed checks), the 24 h uptime, and a gently pulsing dot while the service is up.
- **Needs attention** (board sidebar) now says "Pi-hole paused, back on in about N min" during a timed pause.

Each section has its own colour (violet for Pi-hole, teal for Uptime), in both light and dark themes. All the motion switches off if the device asks for reduced motion (iPad: Settings → Accessibility → Motion → Reduce Motion).

---

## How it works

```
 browser ──POST /api/pihole/blocking {enabled:false, minutes:5}──► API
   (sign-in cookie + X-Homelab-Request header)                      │ RequireControls(): signed in? own page?
                                                                     │ checks the input (5/30/60 min, a real domain)
                                                                     ▼
                                                    Pi-hole  POST /api/dns/blocking {blocking:false, timer:300}
                                                                     │  (same login session the poller uses)
                                                                     ▼
                                          API logs "Paused blocking for 5 min from the dashboard"
                                          polls Pi-hole right away → pushes the snapshot to every screen
```

| File | Job |
| --- | --- |
| `api/Connectors/PiHoleConnector.cs` | Reads more (history, query log, top lists, your lists) and can now write (blocking, domains, gravity). |
| `api/Commands/PiHoleCommands.cs` | The four endpoints under `/api/pihole/`, all behind `RequireControls()`. |
| `api/Connectors/UptimeKumaConnector.cs` | Also returns each monitor's last 30 heartbeats, for the sparklines. |
| `web/src/components/pihole/*` | The pieces: `BlockingControl`, `ActivityChart`, `BlockedRing`, `BlockedFeed`, `TopList`, `DomainLists`, `GravityUpdate`, put together in `PiHoleOverview`. |
| `web/src/components/AnimatedNumber.tsx`, `Sparkline.tsx` | The counting numbers and the uptime lines. |
| `web/src/pihole.css` | Their styles, plus the new colour tokens in `App.css`. |

### The endpoints

| Endpoint | Body | Pi-hole call |
| --- | --- | --- |
| `POST /api/pihole/blocking` | `{ "enabled": false, "minutes": 5 }` (5, 30, 60, or leave out for "until resumed"); `{ "enabled": true }` | `POST /api/dns/blocking` |
| `POST /api/pihole/domains/{allow\|deny}/{add\|remove}` | `{ "domain": "ads.example.com" }` | `POST /api/domains/{type}/exact`, `DELETE …/exact/{domain}` |
| `POST /api/pihole/gravity` | none; answers `202 Accepted` | `POST /api/action/gravity` (streams until done) |

Without sign-in, each one answers `401` and nothing reaches Pi-hole.

---

## Troubleshooting

| Symptom | Likely cause / fix |
| --- | --- |
| No pause buttons, just "Sign in to pause or resume" | Not signed in on this device: Settings → Controls. After a deploy everyone is signed out (known limit). |
| "Pi-hole refused (403)" | Pi-hole can stop app-password sessions from changing things. Your Pi-hole allowed pause, resume and list changes when tested. If a future Pi-hole update starts refusing, enable **Settings → All settings → Webserver and API → `webserver.api.app_sudo`** in Pi-hole's web UI. |
| A pause shows the wrong time left | The countdown comes from Pi-hole's own timer as of the last poll (every 10 s). If a screen's clock is far off, it drifts; the sleep/resume of a tablet can also delay the next update by a few seconds. |
| History, top lists or "Your lists" look a minute old | They're read once a minute (`PiHole__ExtrasIntervalSeconds`, default 60), to go easy on Pi-hole. Changes made from the dashboard show immediately. |
| "Update blocklists" spins for minutes | Normal for 1.3M domains. It runs on the API in the background, so closing the page doesn't stop it. If the API restarts mid-run, Pi-hole keeps going; the dashboard just loses track of it. |

---

## The concepts

### Reads and writes share one Pi-hole session

Pi-hole allows only a handful of API sessions. The poller and the commands use the **same** `PiHoleConnector` instance (registered once in `Program.cs`, and handed to the poller as an `IDataSource`), so they share the one login. Every request is built fresh by a small function (`makeRequest`), because an `HttpRequestMessage` can be sent only once, and on a 401 the connector logs in again and resends it.

### Two speeds of polling

The headline numbers and the "just blocked" feed are read every 10 s with the rest of the dashboard. History, top lists and your allow/deny lists change slowly and cost more, so they're cached and re-read once a minute, or straight after a command that changed them. If those extra reads fail, the cached copy stays and the headline numbers still show: a broken chart shouldn't hide whether blocking is on.

### Long jobs: start, answer, report later

A blocklist update can take minutes, longer than a browser request should wait. So the endpoint starts it on a background task and answers `202 Accepted` at once. The snapshot carries `gravityRun` (running, started, finished, how it went), so every screen shows the spinner and the result, and a second click while it runs gets `409 Conflict`.

### Same safety as the light switches

Each endpoint goes through `RequireControls()`: the sign-in cookie (so only you) plus the `X-Homelab-Request` header, which a page on another site can't add (CSRF protection). Inputs are checked before anything reaches Pi-hole: only the offered pause lengths, and a domain must look like a DNS name, so `https://…`, `*.x.com` or `bad..name` are refused. Every change is logged as "… from the dashboard", the only audit trail there is.

### The UI shows Pi-hole's state, not a guess

After a tap, the buttons wait until the API has done the change and pushed the new snapshot (usually under a second), so the screen never claims something Pi-hole didn't do. The countdown is worked out from Pi-hole's own timer, so every screen agrees.

### Motion that means something

Each animation tells you something. The ripple means "protecting right now". New feed rows slide in, so you notice what's new. Bars and counters glide, so a change reads as a change. A healthy service's dot pulses. It's all CSS transitions and keyframes (cheap on a tablet), with one `requestAnimationFrame` loop for the counters, and all of it is off under `prefers-reduced-motion`. The chart and sparklines are plain SVG drawn by React; no chart library.

### "Adjust state when a prop changes"

The feed needs to know which domains are *new* since the last update. Reading a `ref` during render is fragile, and an effect would render twice. Instead it keeps the previous list in state and, when a different list arrives, compares the two and updates both during render. That's the pattern React's docs recommend for this.

---

## How this was verified

- **API tests:** 150 pass (1 explicit live-cluster test skipped). New ones cover:
  - parsing real-shaped Pi-hole responses (history, query log, top lists, allow/deny lists);
  - the once-a-minute caching, and extras failing without hiding the headline numbers;
  - pause and resume bodies, adding a domain (including one already listed), and removing one (including one that isn't);
  - the 403 message, and the background blocklist update;
  - domain validation;
  - the endpoints through the real API pipeline: 401 without sign-in, 400 for bad input, and the right call reaching a fake Pi-hole;
  - Kuma's last 30 heartbeats.
- **Web:** `npm run lint` and `npm run build` are clean.
- **Against your real Pi-hole**, running the API and UI locally on the desktop PC:
  - the page and the board's Services tab rendered real data: 145 history buckets, the live feed, 44 allowed domains and 1 denied;
  - **Pause 5 min** turned blocking off with a "Back on in 4:58" countdown, and the sidebar flagged it. **Resume** turned it back on within seconds;
  - added `dashboard-test.invalid` (a name that can never exist) to the deny list, then removed it. The lists ended exactly as before;
  - the Allow confirmation was opened and cancelled, so nothing was allowed;
  - every change appeared in the API log, with no server errors;
  - checked in light theme too.
- **Not run for real:** "Update blocklists" (it re-downloads 1.3M domains). It's covered by a test with a fake Pi-hole.

---

## Check yourself

1. Why do the poller and the command endpoints need to share one `PiHoleConnector` instance?
2. Why is `makeRequest` a function that builds a new `HttpRequestMessage`, instead of one request passed around?
3. The history fetch fails. What does the dashboard show, and why is that the right call?
4. Why does `POST /api/pihole/gravity` answer `202` instead of waiting for the update to finish?
5. Someone opens a page on another site that `fetch`es `/api/pihole/blocking` on your network. What stops it?
6. Why does the endpoint accept only 5, 30 or 60 minutes, rather than any number?
7. How does every screen show the same countdown, even ones that didn't press Pause?
8. Name one animation and what it tells you. What happens to it with Reduce Motion on?

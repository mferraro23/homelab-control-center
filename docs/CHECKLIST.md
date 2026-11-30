# Your checklist

Things only you can do: they need your machines, passwords, purchases or decisions. Claude Code works through the code; this file tracks what's waiting on you.

**How to use it:** tick an item (`[x]`) when it's done, and move it to **Done** with the date. Claude Code adds new items as each phase lands and checks this file at the start of a session. Newest phase first.

Last updated: Nov 30, 2026 (after Phase 4 rollout).

## Now

- [ ] **Create the `dashboard-auth` Secret** with a dashboard password, **before** releasing the controls. *Phase 4 guide step 9.* Also `dotnet user-secrets --project api set "Auth:Password" "..."` for your local API.
- [ ] **Merge the controls PR** (sign-in + light toggle), then release it: `git switch master; git pull`, build and push the next number (e.g. `0.3.0`), set `newTag`, `kubectl apply -k deploy/`.
- [ ] **Give Home Assistant something to switch**: a real light/switch/fan, or a Toggle helper (HA → Settings → Devices & services → Helpers → Create helper → Toggle). HA currently has only media players.
- [ ] **Test the toggle**: sign in under Settings on `dash.lan`, tap the switch on the Home page, check it changes in HA (and the other way round). That's Phase 4's "done when".
- [ ] **Make the alert's "Open Cluster" button work**: after Kuma trusts the home CA (the Kuma/Homepage HTTPS item below), change the Cluster monitor's URL in Kuma to `https://dash.lan/api/cluster/health`. The API side is live in `0.2.2`.
- [ ] **Optional: user-secrets on the laptop** if you'll run the API there (done on the desktop PC). *Phase 4 guide step 3.*

**Releasing a new version** (until Phase 5 automates it), from the repo on the laptop: `git switch master; git pull` → `docker buildx build ... :<new number> --push "$PWD"` → set `newTag` in `deploy/kustomization.yaml` to the same number → `kubectl apply -k deploy/` → commit and push. Always a new number; never reuse a tag.

## Home Assistant devices

- [ ] **Remove the broken LaggAt "Govee" integration** if it's still installed (goveelife replaced it).
- [x] Govee H5083 plugs working through **goveelife** (Nov 30).
- [ ] **Sign in to Music Assistant** once inside the dashboard's Music page on each device, with a Music Assistant username and password ("Sign in with Home Assistant" is blocked inside the embed; HA refuses to be framed).
- [ ] **Release `0.3.3`** after merging the tablet-board PR: Home/Music/Nodes/Services tabs on the status board, and the reorderable sidebar.
- [ ] **Optional: disable Michael's Mac mini in Music Assistant** (player ⋮ → settings → Enabled off) so AirPlay discovery stops re-adding it.
- [ ] **Optional: tidy duplicates in HA**: hide the Google Cast copies of your speakers (Settings → Entities → ⚙ → Visible: off) if you don't use them; the dashboard's Music page already shows only Music Assistant's.
- [ ] **Optional: give each speaker a room in HA**, so the Music page can show where each one is.

## Decisions waiting on you

- [x] ~~How should the dashboard authenticate?~~ Decided Nov 30: one password, cookie sign-in in the API, for controls only; viewing stays open.

## Carried forward (from `docs/PLAN.md`)

- [ ] **Router MAC and IP binding** for rp1 to rp4 and the Pi-hole box, so no IP moves after a power loss. (Home Assistant's is done.)
- [ ] **Kuma monitors on `http://dash.lan` fail** on the HTTPS redirect. Point them at `http://homelab-control-center.dashboard.svc/api/health`. *Easy to do during guide step 7.*
- [ ] **Kuma and Homepage HTTPS**: hand [`docs/handoff-https-other-apps.md`](handoff-https-other-apps.md) to their repo.
- [ ] **Calendar reminders for token expiries**: the GHCR pull token (cluster `ghcr-pull` Secret) and push token (PC), about a year out. Add the Home Assistant token if you give it an expiry.
- [ ] **Wall tablet**: not bought yet. Recommended: a budget Android tablet with a battery charge limit (e.g. Galaxy Tab A9), or a used iPad with Guided Access. Then install the root CA on it.
- [ ] **Clean up rp3's old k3s server backup** at `/root/k3s-server-backup` (safe to delete).

## Later phases (not started)

- [ ] **Phase 4 add-on, HTTPS for Home Assistant:** Terminal & SSH add-on, copy the certificate, edit `configuration.yaml`, renewal reminder (~11 months).
- [ ] **Phase 4 add-on, Sunshine/Moonlight:** gaming PC host/IP, MAC, Sunshine admin login, WoL enabled in BIOS.
- [ ] **Phase 5 (CI):** nothing yet.
- [ ] **Phase 7:** record the demo video.

## Done

- [x] Light controls, LED switches in Settings, and the Music page (now playing + embedded Music Assistant at `music.lan`) released as `0.3.2`; `music.lan` in Pi-hole (Nov 30).
- [x] Rooms layout and Music page released as `0.3.1` (Nov 30).
- [x] PR #6 merged; `0.2.2` live on `dash.lan`, including the health link redirect for browsers (Nov 30).
- [x] Phase 4 deployed: `0.2.0` live on `dash.lan` with Pi-hole, Uptime (9 monitors), Home Assistant (port 80) and `/api/cluster/health` all working (Nov 30). Secret `dashboard-sources`, ConfigMap `dashboard-trust`, Pi-hole app password, HA token, user-secrets on the desktop PC.
- [x] DNS, Modem and Router added to Kuma's "Home" status page (Nov 30).
- [x] ntfy topic and Kuma notification set up. Push on the iPhone fixed by unsubscribing and subscribing again (Nov 30).
- [x] Phone alerts work: rp4 back to Ready after the test.
- [x] Kuma "Cluster" monitor on `/api/cluster/health`; alert test passed end to end (rp4 unplugged → 503 → Kuma Down → ntfy message), Nov 30.
- [x] `https://dash.lan` shows as trusted in the desktop browser (Nov 30).
- [x] Phase 1 to 3, and HTTPS for `dash.lan` (by Nov 29, 2026).
- [x] Home Assistant's IP reserved in the router.
- [x] `ha.lan` points at `192.168.50.112` in Pi-hole (confirmed Nov 30). Pi-hole's local DNS: `dash.lan`, `home.lan`, `kuma.lan` → `.103`; `ha.lan` → `.112`; `pi.hole` → `.111`.

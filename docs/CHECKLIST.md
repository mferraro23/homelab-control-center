# Your checklist

Things only you can do: they need your machines, passwords, purchases or decisions. Claude Code works through the code; this file tracks what's waiting on you.

**How to use it:** tick an item (`[x]`) when it's done, and move it to **Done** with the date. Claude Code adds new items as each phase lands and checks this file at the start of a session. Newest first.

Last updated: Dec 5, 2026 (night mode, board layout and sun lights in review; then Phase 7).

## Now

- [ ] **Lights follow the sun**: after the PR is merged, add the two "Sun: " automations in Home Assistant (copy-paste YAML, ~5 min), then check Settings → Lights follow the sun. *`docs/sun-lights-guide.md`.*
- [ ] **Night mode on the wall tablet**: once it's up, Settings → Wall display → Night mode, and set the hours.
- [ ] **Automations**: after the PR is merged, make a "Good night" script (and any scenes you like) in Home Assistant; they show up under the Automations button on the Home page and the board. *`docs/scenes-guide.md`.*
- [ ] **Merge the Pi-hole controls PR.** CI and Argo CD deploy it (~5 to 10 min). Then sign in again on the board (every deploy signs everyone out) and try **Pause 5 min → Resume** on the Services tab. *`docs/pihole-controls-guide.md`.*
- [ ] **Delete the laptop's GHCR push token**: CI pushes images now. Keep the cluster's pull token (`ghcr-pull`). *Phase 5 guide step 4.*

**Releasing a new version:** merge a PR. CI builds and tags the image, and Argo CD deploys it within ~3 minutes. Nothing to run. Rollback: revert the `Deploy <sha> [skip ci]` commit. Every deploy signs everyone out of the controls.

## Small open items

- [ ] **Remove the broken LaggAt "Govee" integration** in HA if it's still installed (goveelife replaced it).
- [ ] **Make the alert's "Open Cluster" button work**: after Kuma trusts the home CA (the Kuma/Homepage HTTPS item below), change the Cluster monitor's URL in Kuma to `https://dash.lan/api/cluster/health`. The API side is live.
- [ ] **Kuma monitors on `http://dash.lan`** (if any are left) fail on the HTTPS redirect. Point them at `http://homelab-control-center.dashboard.svc/api/health`.
- [ ] **Optional: disable Michael's Mac mini in Music Assistant** (player ⋮ → settings → Enabled off) so AirPlay discovery stops re-adding it.
- [ ] **Optional: tidy duplicates in HA**: hide the Google Cast copies of your speakers (Settings → Entities → ⚙ → Visible: off). The dashboard already shows only Music Assistant's.
- [ ] **Optional: give each speaker a room in HA**, so the Music page can show where each one is.
- [ ] **Optional: user-secrets on the laptop** if you'll run the API there (`PiHole:Password`, `PiHole:CaCertificatePath`, `HomeAssistant:Token`, `Auth:Password`; done on the desktop PC). *Phase 4 guide steps 3 and 9.*

## Carried forward

- [ ] **Router MAC and IP binding** for rp1 to rp4 and the Pi-hole box, so no IP moves after a power loss. (Home Assistant's is done.)
- [ ] **Kuma and Homepage HTTPS**: hand [`docs/handoff-https-other-apps.md`](handoff-https-other-apps.md) to their repo.
- [ ] **Calendar reminders for token expiries**: the GHCR pull token (cluster `ghcr-pull` Secret), the Govee API key and the HA token if you gave them expiries.
- [ ] **Wall tablet**: not bought yet. Recommended: a budget Android tablet with a battery charge limit (e.g. Galaxy Tab A9), or a used iPad with Guided Access. Then: install the root CA, open `https://dash.lan/?layout=board`, sign in under Settings → Controls, and sign in to Music Assistant inside the Music tab.
- [ ] **Clean up rp3's old k3s server backup** at `/root/k3s-server-backup` (safe to delete).

## Later phases

- [ ] **Phase 4 add-on, HTTPS for Home Assistant** (optional): Terminal & SSH add-on, copy the certificate, edit `configuration.yaml`, renewal reminder (~11 months).
- [ ] **Phase 7 (next):** record the demo video.

## Done

- [x] **Weather on the board** (Dec 5): Met.no added in Home Assistant; the board shows it.
- [x] **Phase 6 complete** (Nov 30). Argo CD v3.6.3 at `https://argocd.lan` (Pi-hole record added; admin password changed; initial Secret deleted). Four apps Synced/Healthy. Merging PR #17 deployed `adca365` with no `kubectl`.
- [x] **Phase 5 complete** (Nov 30). CI on every PR; merges to `master` build and push a SHA-tagged image and commit `newTag`. First CI image `d69625a` deployed and healthy (`dash.lan` 200, all 4 nodes Ready). Package grants the repo Write under Manage Actions access.
- [x] **Phase 4 complete** (Nov 30). `0.3.3` live on `dash.lan`: Pi-hole, Uptime Kuma, Home Assistant and Music Assistant; SignalR live updates; phone alerts (`/api/cluster/health` → Kuma → ntfy, tested by unplugging rp4); sign-in for controls; Home page by room with switches and light colors/effects; Music page (now playing + embedded Music Assistant at `music.lan`); tablet board tabs; reorderable sidebar.
- [x] Secrets and config on the cluster: `dashboard-sources` (Pi-hole app password, HA token), `dashboard-auth` (dashboard password), ConfigMap `dashboard-trust` (Pi-hole's CA), `music.lan` route + certificate (`cluster/music-assistant/`).
- [x] Pi-hole DNS: `dash.lan`, `home.lan`, `kuma.lan`, `music.lan` → `.103`; `ha.lan` → `.112`; `pi.hole` → `.111`.
- [x] Home Assistant: Kasa plugs, Govee lights (local), Govee H5083 plugs (goveelife, cloud), Nanoleaf, Music Assistant; rooms set; native Govee duplicates disabled.
- [x] Signed in to Music Assistant inside the embed (username and password; "Sign in with Home Assistant" can't work in an embed).
- [x] Kuma: DNS, Modem and Router on the "Home" status page; "Cluster" monitor with the ntfy notification; iPhone push fixed by re-subscribing.
- [x] Decided: dashboard auth is one password, cookie sign-in in the API, for controls only; viewing stays open.
- [x] Phase 1 to 3, and HTTPS for `dash.lan` (by Nov 29, 2026). Home Assistant's IP reserved in the router.

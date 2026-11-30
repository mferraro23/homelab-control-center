# Your checklist

Things only you can do: they need your machines, passwords, purchases or decisions. Claude Code works through the code; this file tracks what's waiting on you.

**How to use it:** tick an item (`[x]`) when it's done, and move it to **Done** with the date. Claude Code adds new items as each phase lands and checks this file at the start of a session. Newest first.

Last updated: Nov 30, 2026 (Phase 5 CI built, in review; `0.3.3` live).

## Now

- [ ] **Phase 5: merge the CI PR and watch the first `master` run** (Actions tab → build). All three jobs green, plus a `Deploy <sha> [skip ci]` commit from `github-actions[bot]`. *Phase 5 guide steps 1 and 2.*
- [ ] **If `publish` fails pushing to GHCR (`denied`/`403`)**: Packages → homelab-control-center → Package settings → Manage Actions access → add repo `homelab-control-center` with **Write**, then re-run. (Claude Code couldn't check this setting: it needs a token with `read:packages`.)
- [ ] **Deploy the first CI-built image**: `git switch master; git pull` → `kubectl apply -k deploy/` → check the pod's image has the SHA tag. *Step 3.*
- [ ] **Delete the laptop's GHCR push token** once CI has pushed an image. Keep the cluster's pull token (`ghcr-pull`). *Step 4.*

**Releasing a new version** (once Phase 5 is merged), from either PC: merge a PR → wait for the `Deploy <sha> [skip ci]` commit on `master` → `git switch master; git pull` → `kubectl apply -k deploy/`. No Docker needed; CI builds and tags the image. Every deploy signs everyone out of the controls.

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

- [ ] **Phase 6 (GitOps, Argo CD):** next after Phase 5 lands.
- [ ] **Phase 4 add-on, HTTPS for Home Assistant** (optional): Terminal & SSH add-on, copy the certificate, edit `configuration.yaml`, renewal reminder (~11 months).
- [ ] **Phase 4 add-on, Sunshine/Moonlight** (optional): gaming PC host/IP, MAC, Sunshine admin login, WoL enabled in BIOS.
- [ ] **Phase 7:** record the demo video.

## Done

- [x] **Phase 4 complete** (Nov 30). `0.3.3` live on `dash.lan`: Pi-hole, Uptime Kuma, Home Assistant and Music Assistant; SignalR live updates; phone alerts (`/api/cluster/health` → Kuma → ntfy, tested by unplugging rp4); sign-in for controls; Home page by room with switches and light colors/effects; Music page (now playing + embedded Music Assistant at `music.lan`); tablet board tabs; reorderable sidebar.
- [x] Secrets and config on the cluster: `dashboard-sources` (Pi-hole app password, HA token), `dashboard-auth` (dashboard password), ConfigMap `dashboard-trust` (Pi-hole's CA), `music.lan` route + certificate (`cluster/music-assistant/`).
- [x] Pi-hole DNS: `dash.lan`, `home.lan`, `kuma.lan`, `music.lan` → `.103`; `ha.lan` → `.112`; `pi.hole` → `.111`.
- [x] Home Assistant: Kasa plugs, Govee lights (local), Govee H5083 plugs (goveelife, cloud), Nanoleaf, Music Assistant; rooms set; native Govee duplicates disabled.
- [x] Signed in to Music Assistant inside the embed (username and password; "Sign in with Home Assistant" can't work in an embed).
- [x] Kuma: DNS, Modem and Router on the "Home" status page; "Cluster" monitor with the ntfy notification; iPhone push fixed by re-subscribing.
- [x] Decided: dashboard auth is one password, cookie sign-in in the API, for controls only; viewing stays open.
- [x] Phase 1 to 3, and HTTPS for `dash.lan` (by Nov 29, 2026). Home Assistant's IP reserved in the router.

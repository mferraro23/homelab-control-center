# Your checklist

Things only you can do: they need your machines, passwords, purchases or decisions. Claude Code works through the code; this file tracks what's waiting on you.

**How to use it:** tick an item (`[x]`) when it's done, and move it to **Done** with the date. Claude Code adds new items as each phase lands and checks this file at the start of a session. Newest phase first.

Last updated: Nov 30, 2026.

## Now: Phase 4 rollout

Full steps: [`docs/phase-4-guide.md`](phase-4-guide.md).

- [ ] **Review and merge the Phase 4 PR.**
- [ ] **Optional: user-secrets on the laptop** if you'll run the API there (done on the desktop PC). *Guide step 3.*
- [ ] **Phone push for ntfy**: the alerts reached the ntfy app (Nov 30 test, rp4 unplugged) but didn't pop up. Check iOS/Android notification settings for ntfy and the topic's mute.
- [ ] **Plug rp4 back in** after the alert test, and check it returns to Ready.
- [ ] **Build and deploy `0.2.1`** (browsers opening `/api/cluster/health` go to the Cluster page): build + push on the laptop, set `newTag: "0.2.1"`, `kubectl apply -k deploy/`.
- [ ] **Then make the alert's "Open Cluster" button work**: after Kuma trusts the home CA (the Kuma/Homepage HTTPS handoff below), change the Cluster monitor's URL to `https://dash.lan/api/cluster/health`.

## Decisions waiting on you

- [ ] **How should the dashboard authenticate?** Needed before the light toggle, pausing Pi-hole, Wake-on-LAN or a "Rejoin node" button. Options: Tailscale identity headers, Traefik basic auth, or OIDC (Authelia, Pocket ID). Claude can lay out the trade-offs when you're ready.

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

- [x] Phase 4 deployed: `0.2.0` live on `dash.lan` with Pi-hole, Uptime (9 monitors), Home Assistant (port 80) and `/api/cluster/health` all working (Nov 30). Secret `dashboard-sources`, ConfigMap `dashboard-trust`, Pi-hole app password, HA token, user-secrets on the desktop PC.
- [x] DNS, Modem and Router added to Kuma's "Home" status page (Nov 30).
- [x] ntfy topic and Kuma notification set up.
- [x] Kuma "Cluster" monitor on `/api/cluster/health`; alert test passed end to end (rp4 unplugged → 503 → Kuma Down → ntfy message), Nov 30.
- [x] `https://dash.lan` shows as trusted in the desktop browser (Nov 30).
- [x] Phase 1 to 3, and HTTPS for `dash.lan` (by Nov 29, 2026).
- [x] Home Assistant's IP reserved in the router.
- [x] `ha.lan` points at `192.168.50.112` in Pi-hole (confirmed Nov 30). Pi-hole's local DNS: `dash.lan`, `home.lan`, `kuma.lan` → `.103`; `ha.lan` → `.112`; `pi.hole` → `.111`.

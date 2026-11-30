# Your checklist

Things only you can do: they need your machines, passwords, purchases or decisions. Claude Code works through the code; this file tracks what's waiting on you.

**How to use it:** tick an item (`[x]`) when it's done, and move it to **Done** with the date. Claude Code adds new items as each phase lands and checks this file at the start of a session. Newest phase first.

Last updated: Nov 30, 2026.

## Now: Phase 4 rollout

Full steps: [`docs/phase-4-guide.md`](phase-4-guide.md).

- [ ] **Review and merge the Phase 4 PR.**
- [ ] **Pi-hole app password**: create one in Pi-hole (Settings → Web interface / API, Expert mode). *Guide step 1.*
- [ ] **Home Assistant token**: create a long-lived access token. Consider a dedicated non-admin HA user for it. *Guide step 2.*
- [ ] **Confirm Home Assistant's port**: `:80` or `:8123` (`http: server_port`). If it's 8123, change `HomeAssistant__BaseUrl` in `deploy/deployment.yaml` and `api/appsettings.Development.json`.
- [ ] **Get Pi-hole's CA certificate** (`/etc/pihole/tls_ca.crt`) onto the PC. *Guide step 3.*
- [ ] **Try it on the laptop** with user-secrets. *Guide step 3.* (Done on the desktop PC; the laptop needs its own copy if you'll run the API there.)
- [ ] **Add DNS, Modem and Router to Kuma's "Home" status page** (Status Pages → Home → Edit Status Page → add monitors → Save). The dashboard only sees monitors on that page; hide any you don't want in the dashboard's Settings → Uptime monitors.
- [ ] **Create the `dashboard-sources` Secret** on the cluster, from PowerShell on your PC (or the bash version on rp1). *Guide step 4.*
- [ ] **Create the `dashboard-trust` ConfigMap** with Pi-hole's CA. *Guide step 5.*
- [ ] **Build and push `0.2.0`, set `newTag`, `kubectl apply -k deploy/`.** *Guide step 6.*
- [ ] **ntfy on your phone + a Kuma notification + a monitor on `/api/cluster/health`.** *Guide step 7.*
- [ ] **Test the alert**: stop `k3s-agent` on one Pi, wait for the notification, start it again. *Guide step 8.*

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

- [x] Phase 1 to 3, and HTTPS for `dash.lan` (by Nov 29, 2026).
- [x] Home Assistant's IP reserved in the router.
- [x] `ha.lan` points at `192.168.50.112` in Pi-hole (confirmed Nov 30). Pi-hole's local DNS: `dash.lan`, `home.lan`, `kuma.lan` → `.103`; `ha.lan` → `.112`; `pi.hole` → `.111`.

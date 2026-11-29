# Feature request: Add Sunshine / Moonlight game streaming to the Homelab Control Center

## What this is

I want to set up self-hosted game streaming at home and have it show up in the Homelab Control Center as its own service, alongside everything else I monitor.

- **Sunshine** is the streaming host. It runs on my gaming PC, captures the screen, encodes it on the GPU, and streams it out.
- **Moonlight** is the client. I'll run it on my Fire TV, Steam Deck, and phone (over Tailscale when I'm away from home).

## Important: where Sunshine runs

Sunshine does **not** run on the k3s cluster. It needs a real GPU to encode video, so it runs natively on the gaming PC. Don't try to deploy Sunshine itself to the Pis.

The control center (on k3s) only **monitors and links to** Sunshine on the PC over the network. Read-only, plus a couple of convenience actions.

## What I want in the control center

### Must have
1. **Service card for Sunshine**, styled and laid out like the other service cards
   - Online/offline status (health check against the Sunshine web UI, default `https://<pc-host>:47990`)
   - Note: Sunshine uses a self-signed cert, so the health check needs to tolerate that
   - Link that opens the Sunshine web UI in a new tab
2. **Gaming PC status**: is the PC itself up (ping or similar), separate from whether Sunshine is running. "PC on but Sunshine down" and "PC off" are different problems.

### Nice to have
3. **Wake-on-LAN button** to wake the gaming PC from the dashboard, so I can start a session from the couch without walking over to it
4. **Active session indicator**: show if someone is currently streaming, and from which client, if the Sunshine API exposes that
5. **App list**: show the apps/games configured in Sunshine (Sunshine has an `/api/apps` endpoint behind basic auth)
6. Hook the Sunshine status into the existing Uptime-Kuma → ntfy alerting if it fits cleanly. Low priority, since a gaming PC being off is normal and shouldn't page me.

## Config / secrets

- PC hostname or IP, Sunshine port, MAC address (for WoL), and Sunshine admin credentials should all be config values, not hardcoded
- Credentials go in a Kubernetes Secret, same as other secrets in the project
- I'll fill in the real values myself. Use placeholders.

## Things to check before building

- How existing service cards and health checks are structured in the repo. Follow that pattern rather than inventing a new one.
- Whether WoL packets can reach the PC from inside the cluster. Broadcast packets may not get out of the pod network, so this might need `hostNetwork` or a small helper. Flag it if it's a problem instead of hacking around it.
- Confirm the current Sunshine API endpoints against their docs, since they've changed between versions.

## Done when

- Sunshine shows up as a card on the dashboard with accurate up/down status
- Gaming PC status is shown separately
- Clicking through opens the Sunshine web UI
- Any nice-to-haves that got built are documented, and any that were skipped are noted with the reason

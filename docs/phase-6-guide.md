# Phase 6: GitOps with Argo CD

**Goal:** you push code, and a few minutes later it's live on `dash.lan` without touching the cluster. No more `kubectl apply`.

Claude Code wrote the manifests, installed Argo CD on the cluster from the desktop PC, and checked it took over the running app cleanly (details at the end). What's left for you is below: DNS, a password, and the one-time "root" step after merging.

## What's in the repo now

| File | Job |
| --- | --- |
| `cluster/argocd/install/kustomization.yaml` | Argo CD v3.6.3 (upstream install, pinned), set to sit behind Traefik at `argocd.lan`. |
| `cluster/argocd/install/ingress.yaml`, `redirect-https.yaml` | `https://argocd.lan` with a lan-ca certificate, HTTP → HTTPS. |
| `cluster/argocd/apps/root.yaml` | "App of apps": manages every Application file in `cluster/argocd/apps/`. |
| `cluster/argocd/apps/homelab-control-center.yaml` | The dashboard: keeps the cluster matching `deploy/` on `master`. Prunes and self-heals. |
| `cluster/argocd/apps/cluster-config.yaml` | The home CA (`cluster/cert-manager/`). Self-heals, **never prunes**. |
| `cluster/argocd/apps/argocd.yaml` | Argo CD manages its own install. Self-heals, never prunes. |
| `.github/workflows/build.yaml` | Only the run summary changed: it now says Argo CD deploys the image and links to it. |

## The whole flow now

```
 you: merge a PR
      │
      ▼
 GitHub Actions (Phase 5)
   test → build arm64+amd64 → push ghcr.io/…:<sha>
   → commit "Deploy <sha> [skip ci]" (newTag in deploy/kustomization.yaml)
      │
      ▼  Argo CD polls Git (about every 3 min)
 Argo CD on the cluster
   sees deploy/ changed → OutOfSync → applies it → Synced
      │
      ▼
 Deployment rolls out the new pod → dash.lan
```

Total from merge to live: about 5 to 10 minutes. You don't run anything.

---

## Steps

### 1. Merge the PR

Merging also changes `.github/workflows/build.yaml`, so CI builds a new image. That's the end-to-end test: in step 3 you watch it go live with no `kubectl`.

### 2. Hand Argo CD the rest (once)

Two of the four Applications already exist (the dashboard and the CA). The other two point at `cluster/argocd/`, which only exists on `master` after the merge. So, once, from the repo:

```powershell
git switch master; git pull
```

```powershell
kubectl apply -f cluster/argocd/apps/root.yaml
```

From here on, Applications are files: add one to `cluster/argocd/apps/` and merge, and `root` creates it. This is the last `kubectl apply` you need for this app.

### 3. Watch the first hands-off deploy

1. The CI run from step 1 finishes and commits `Deploy <sha> [skip ci]`.
2. Within about 3 minutes, Argo CD picks it up:

```powershell
kubectl -n argocd get applications
```

All four should be `Synced` and `Healthy`. Then:

```powershell
kubectl -n dashboard get pods -o jsonpath="{.items[*].spec.containers[*].image}"
```

It should show the new SHA. (Claude Code can do this check for you.)

### 4. Add `argocd.lan` to Pi-hole

Pi-hole → **Local DNS → DNS Records**: `argocd.lan` → `192.168.50.103`. Your PC and phone already trust the home CA, so `https://argocd.lan` gets a padlock.

Until then, you can reach it with:

```powershell
kubectl -n argocd port-forward svc/argocd-server 8080:80
```

and open `http://localhost:8080`.

### 5. Sign in and change the admin password

The username is `admin`. Argo CD generated the first password and stored it in a Secret. Show it in your own terminal:

```powershell
kubectl -n argocd get secret argocd-initial-admin-secret -o jsonpath="{.data.password}" | ForEach-Object { [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($_)) }
```

Sign in at `https://argocd.lan`, then **User Info → Update Password**. Once the new one works, delete the generated one (Argo CD's own advice):

```powershell
kubectl -n argocd delete secret argocd-initial-admin-secret
```

Argo CD's admin account can change anything on the cluster, so put this password in your password manager like the others.

### 6. Done when

- [ ] All four Applications are `Synced` and `Healthy`.
- [ ] A merge to `master` reaches `dash.lan` with nothing run by hand.
- [ ] `https://argocd.lan` shows the apps, and the initial admin Secret is deleted.

### Shipping a change from now on

Branch → PR → green checks → merge. That's it. To watch it happen, open the **homelab-control-center** app at `https://argocd.lan`, or check its SHA in the Actions run summary.

**Every deploy still signs everyone out of the controls** (the signing keys live in memory). That hasn't changed, but now it happens a few minutes after each merge.

### Rolling back

Git is the source of truth, so rollback is a Git change:

- Revert the bad `Deploy <sha> [skip ci]` commit on GitHub (or `git revert <commit>` and push). That puts the old `newTag` back, and Argo CD deploys it. No rebuild needed: the old image is still in GHCR. The revert's message quotes the original, so it keeps `[skip ci]`; that matters, because a CI run would rebuild the current (bad) code and overwrite the rollback.
- Or revert the code PR. CI builds a fresh image of the old code, and Argo CD deploys that.

Don't use `kubectl set image` or `kubectl edit`: self-heal undoes hand edits within seconds. (Tested: scaling the Deployment to 2 by hand was reverted to 1 in under 5 s.)

---

## Troubleshooting

| Symptom | Likely cause / fix |
| --- | --- |
| An app is `OutOfSync` for more than 5 min | Click it in the UI, or check `kubectl -n argocd get application <name> -o yaml` → `status.conditions` and `status.operationState.message`. Usually a manifest that doesn't apply; fix it in Git. |
| You want a deploy *now*, not in 3 min | UI → the app → **Refresh** (re-reads Git), then it syncs. |
| `Degraded` health | The new pod isn't becoming Ready. `kubectl -n dashboard get pods`, `kubectl -n dashboard logs deploy/homelab-control-center`. Roll back as above. |
| `ImagePullBackOff` | The `ghcr-pull` token expired. Same fix as before (Phase 3 guide step 3). Argo CD doesn't change Secrets. |
| `argocd.lan` doesn't resolve | Step 4 (Pi-hole DNS). |
| `argocd.lan` loops between redirects | `server.insecure` isn't set. It's in `install/kustomization.yaml`; check `kubectl -n argocd get cm argocd-cmd-params-cm -o yaml`. |
| A hand-made Secret disappeared | Argo CD prunes only objects it manages from Git. `ghcr-pull`, `dashboard-sources`, `dashboard-auth` and `dashboard-trust` aren't in Git, so it never touches them. Look elsewhere. |

---

## The concepts

### GitOps, push vs pull

Before: something outside the cluster (you, with kubectl) **pushed** changes in. Now: something inside the cluster **pulls** the desired state from Git and makes the cluster match. Git is the only place you change things. Nothing outside needs cluster credentials, not even CI. Your laptop's kubeconfig is now only for looking around.

### Reconciliation, OutOfSync, self-heal

Argo CD compares what's in Git (desired) with what's in the cluster (live), every few minutes and whenever something changes. A difference makes the app **OutOfSync**. With `automated`, it then **syncs**: applies Git. With `selfHeal`, a change made directly in the cluster also counts as drift, and is undone. That's **drift detection**.

### Prune

Remove a file from `deploy/`, and without `prune` its object would keep running, orphaned. With `prune: true`, Argo CD deletes objects that it manages but that are no longer in Git. It only prunes what it tracks (objects from that Application's Git path), which is why your hand-made Secrets are safe. It's off for the CA and for Argo CD itself, where an accidental delete would hurt most.

### App of apps

Applications are Kubernetes objects too, so they can live in Git and be managed by another Application. `root` watches `cluster/argocd/apps/`, so adding an app is adding a file. Argo CD even manages its own install (`argocd.yaml`): upgrading it is changing `v3.6.3` in one URL.

### Why CI writes the tag into Git

Phase 5 said Git would become the record of what runs. Now it is: `deploy/kustomization.yaml` on `master` *is* what's on the cluster, within a few minutes. `git log deploy/kustomization.yaml` is your deploy history, and reverting a commit is a rollback.

### Polling, not webhooks

Argo CD can also deploy instantly when GitHub calls a webhook, but that needs GitHub to reach the cluster from the internet, which this setup deliberately never allows. So it polls Git (default about 3 minutes). Slower, but nothing is exposed.

### Server-side apply

Plain `kubectl apply` stores a full copy of each object in an annotation to work out diffs later. Argo CD's CRDs are bigger than an annotation can hold, so it's installed with `--server-side`: the API server tracks which tool owns which fields instead. The self-managing `argocd` Application uses `ServerSideApply=true` for the same reason.

### Why `music.lan` isn't managed

`cluster/music-assistant/music-lan.yaml` uses an EndpointSlice to point at a machine outside the cluster. Argo CD ignores EndpointSlices by default (normally they're machine-made and change constantly), so it would fail to sync that file. It changes about never, so it stays applied by hand.

---

## How this was verified

From the desktop PC, on the live cluster:

- `kubectl kustomize cluster/argocd/install` built 63 objects, with both config patches present. The images (Argo CD v3.6.3, Dex, Redis) are multi-arch, including arm64.
- Installed with `kubectl apply -k cluster/argocd/install --server-side --force-conflicts`. All 7 Argo CD pods were Running within about 2 minutes. Dex restarted twice on first start while waiting for Argo CD's Secret, which is normal.
- Created the `homelab-control-center` and `cluster-config` Applications. Both went `Synced` and `Healthy` at `master`'s latest commit, adopting all 8 dashboard objects and the 3 CA objects. The dashboard pod was **not** restarted, and `dash.lan` kept returning 200.
- Self-heal: `kubectl scale --replicas=2` on the dashboard was reverted to 1 within 5 seconds.
- Not yet run: `root` and `argocd`, which need this branch on `master` (step 2), and the first hands-off deploy (step 3).

---

## Check yourself

1. In your own words: what's the difference between Phase 5's "push" deploys and Phase 6's "pull" deploys? Which credentials no longer need to exist outside the cluster?
2. You `kubectl edit` the Deployment to add an env var. What happens, and why?
3. Why is `prune` on for the dashboard but off for the CA and for Argo CD itself?
4. Your `dashboard-auth` Secret isn't in Git. Why doesn't `prune: true` delete it?
5. A deploy breaks the dashboard. Give two ways to roll back, neither using kubectl.
6. What is "app of apps", and what do you do to start managing a new app?
7. Why does Argo CD poll Git instead of GitHub telling it about each push?
8. Why was Argo CD installed with `--server-side`?

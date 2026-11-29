# Phase 3: containerize and deploy by hand

**Goal:** `http://dash.lan` shows your nodes, on your phone too, served from a pod on the cluster instead of your laptop.

Claude Code wrote the Dockerfile, the API change and the manifests, and tested them in its cloud container (details at the end). The steps that need your machines (pushing the image, applying to the cluster, DNS) are below for you to run. Each step says what it does and why.

## What's in the repo now

| File | Job |
| --- | --- |
| `Dockerfile` | Builds one image: React UI + .NET API. Three stages, multi-arch. |
| `.dockerignore` | Keeps `node_modules`, `bin/`, `.git`, kubeconfigs etc. out of the build. |
| `api/Program.cs` | Now also serves the built UI from `wwwroot/`, with cache headers. |
| `deploy/namespace.yaml` | The `dashboard` namespace. |
| `deploy/rbac.yaml` | The pod's identity (ServiceAccount) and its read-only permissions. |
| `deploy/deployment.yaml` | Runs the container, with health checks, resource limits and hardening. |
| `deploy/service.yaml` | A stable internal address for the pod. |
| `deploy/ingress.yaml` | Routes `dash.lan` to the Service through Traefik, and adds a Homepage tile. |
| `deploy/kustomization.yaml` | Lists the above, applies them in the right order, and holds the image tag. |

---

## Steps

Run these in PowerShell on your PC, from the repo root, unless a step says otherwise.

### 0. Tools

You need **Docker Desktop** and **kubectl** on the PC.

```powershell
docker version
```

```powershell
kubectl version --client
```

If `docker` is missing, install Docker Desktop (it uses WSL 2 on Windows). If `kubectl` is missing:

```powershell
winget install -e --id Kubernetes.kubectl
```

`kubectl` uses the `~/.kube/config` you set up in Phase 2, so check it reaches the cluster:

```powershell
kubectl get nodes
```

### 1. Log in to GitHub Container Registry (GHCR)

GHCR is where the image will live, next to your repo. The Pis download it from there.

1. On GitHub: **Settings → Developer settings → Personal access tokens → Tokens (classic) → Generate new token (classic)**. Tick **`write:packages`** (it ticks `read:packages` too), set an expiry, generate, and copy it. GHCR needs a *classic* token; fine-grained tokens don't fully support it yet.
2. Log in. Paste the token when PowerShell asks, so it never lands in your shell history:

```powershell
$token = Read-Host -AsSecureString "GHCR token"
```

```powershell
[System.Net.NetworkCredential]::new("", $token).Password | docker login ghcr.io -u mferraro23 --password-stdin
```

It should print `Login Succeeded`. Don't paste the token into chat or commit it anywhere.

### 2. Build for the Pis and push

```powershell
docker buildx create --name multiarch --use
```

```powershell
docker buildx build --platform linux/arm64,linux/amd64 -t ghcr.io/mferraro23/homelab-control-center:0.1.0 --push .
```

- `buildx create` makes a builder that can produce a **multi-arch** image: one tag that holds an arm64 version (for the Pis) and an amd64 version (for PCs and cloud servers). Docker picks the right one when pulling. You only need to create it once.
- The first build takes a few minutes (it downloads the Node, .NET SDK and ASP.NET base images); later builds reuse cached layers.
- `0.1.0` is a version tag you choose. In Phase 5, CI will tag each build with its commit SHA instead.

### 3. Give the cluster a way to pull the private image

New GHCR packages are private, and this one stays that way. The Pis need their own login to download it, stored in the cluster as an **image pull secret**.

**a. Make a second, read-only token.** Don't reuse your push token: the cluster only needs to *read*. If this token ever leaked, nobody could publish images with it. Open:

**https://github.com/settings/tokens/new?scopes=read:packages&description=k3s%20GHCR%20pull**

Tick only `read:packages`. For the expiry, pick something long, like 1 year, and put a reminder in your calendar: when it expires, running pods keep working, but new pulls (a deploy, or a pod moving to another Pi) fail with `ImagePullBackOff`.

**b. Create the namespace first,** since the Secret lives inside it:

```powershell
kubectl apply -f deploy/namespace.yaml
```

**c. Store the token in the cluster as a Secret named `ghcr-pull`** (the name `deployment.yaml` refers to). Paste the token at the prompt, so it doesn't end up in your PowerShell history:

```powershell
$pull = Read-Host -AsSecureString "GHCR pull token"
```

```powershell
$pw = [System.Net.NetworkCredential]::new("", $pull).Password
```

```powershell
kubectl -n dashboard create secret docker-registry ghcr-pull --docker-server=ghcr.io --docker-username=mferraro23 "--docker-password=$pw"
```

```powershell
Remove-Variable pw, pull
```

It should print `secret/ghcr-pull created`. The quotes around `"--docker-password=$pw"` matter: PowerShell would otherwise pass `--docker-password=` and the value as two separate arguments, and kubectl fails with "exactly one NAME is required, got 2". `Remove-Variable` clears the token from the session afterwards. Check it, without revealing the token:

```powershell
kubectl -n dashboard get secret ghcr-pull
```

The Secret is never committed to Git: it's created by hand, once, like your other cluster secrets. If you ever rebuild the cluster or rotate the token, run steps b and c again (add `--dry-run=client -o yaml | kubectl apply -f -` to the end of the `create` command to replace an existing one).

### 4. Dry run against the cluster

```powershell
kubectl apply -k deploy/ --dry-run=server
```

`--dry-run=server` sends everything to the API server, which validates it fully (schemas, field names, RBAC rules) without saving anything. Every line should end in `created (server dry run)`. This is the validation Claude Code couldn't run without your cluster.

### 5. Deploy

```powershell
kubectl apply -k deploy/
```

Watch the pod start. Press Ctrl+C once it shows `1/1 Running`:

```powershell
kubectl -n dashboard get pods -w
```

`1/1` means the readiness probe (`/api/health`) passes. Check its logs, and which Pi it landed on:

```powershell
kubectl -n dashboard logs deploy/homelab-control-center
```

```powershell
kubectl -n dashboard get pods -o wide
```

### 6. Check the permissions are really read-only

```powershell
kubectl auth can-i list nodes --as=system:serviceaccount:dashboard:homelab-control-center
```

```powershell
kubectl auth can-i delete nodes --as=system:serviceaccount:dashboard:homelab-control-center
```

```powershell
kubectl auth can-i get secrets -A --as=system:serviceaccount:dashboard:homelab-control-center
```

Expect `yes`, `no`, `no`. `--as` asks "what if this identity made the request?", which is how you test RBAC without being that pod.

### 7. Test through Traefik before DNS

```powershell
curl.exe -H "Host: dash.lan" http://192.168.50.103/api/health
```

This asks Traefik on RP1 for `dash.lan` directly, skipping DNS. `{"status":"OK"}` means the Ingress, Service and pod are all wired correctly. (`curl.exe`, because plain `curl` in PowerShell is an alias for a different command.)

### 8. Add `dash.lan` to Pi-hole

In the Pi-hole web UI: **Settings → Local DNS Records**. Add domain `dash.lan` → IP `192.168.50.103`. Then:

```powershell
nslookup dash.lan
```

It should answer `192.168.50.103`. If it doesn't, your PC may not be using Pi-hole for DNS; check its network settings, or try from your phone.

**Away from home:** in the Tailscale admin console → **DNS**, add Pi-hole's address as a nameserver and turn on **Override local DNS**. Your phone then resolves `dash.lan` through Pi-hole over Tailscale, and RP1's subnet route carries the traffic.

### 9. Done when

(Next: HTTPS for `dash.lan`, `kuma.lan` and `home.lan` in [`https-guide.md`](https-guide.md). It also unlocks the tablet's Keep screen awake setting.)

- `http://dash.lan` shows your four nodes on your PC **and your phone**.
- The wall tablet opens `http://dash.lan/?layout=board`.
- Homepage shows a **Homelab Control Center** tile (change `gethomepage.dev/group` in `deploy/ingress.yaml` to match your other tiles' group).
- You can stop the API on your laptop: the cluster serves the whole app now.

### Shipping a change (until Phase 5 automates it)

1. Build and push with a new tag, e.g. `:0.1.1`.
2. Set `newTag: "0.1.1"` in `deploy/kustomization.yaml`.
3. `kubectl apply -k deploy/`. Kubernetes starts the new pod, waits until it's ready, then stops the old one, so there's no downtime.

---

## Troubleshooting

| You see | Likely cause | Check |
| --- | --- | --- |
| Pod `ImagePullBackOff` / `ErrImagePull` | Missing or wrong `ghcr-pull` Secret, expired pull token, wrong tag, or not pushed | `kubectl -n dashboard describe pod -l app.kubernetes.io/name=homelab-control-center` (Events at the bottom). `unauthorized` or `denied` there means the Secret: redo step 3 |
| Pod `CrashLoopBackOff` | The app starts then exits | `kubectl -n dashboard logs deploy/homelab-control-center --previous` |
| `exec format error` in logs | An amd64-only image on an arm64 Pi | Rebuild with `--platform linux/arm64,linux/amd64` |
| Pod `0/1 Running` and never ready | Readiness probe failing | `describe pod` Events show the probe's error |
| Page loads, nodes show "!" with "Kubernetes denied access (403)" in logs | RBAC | Step 6 commands; re-apply `rbac.yaml` |
| Traefik 404 at step 7 | Host or ingress class mismatch | `kubectl -n dashboard get ingress`; `kubectl get ingressclass` |
| `dash.lan` doesn't resolve | DNS | `nslookup dash.lan`; is the device using Pi-hole? |

---

## The concepts

### Images, layers and the build cache

An **image** is a read-only filesystem plus a command to run. It's built in **layers**: each Dockerfile instruction adds one, and Docker reuses a cached layer when the instruction and its inputs haven't changed. That's why the Dockerfile copies `package.json` and runs `npm ci` *before* copying the source: editing a `.tsx` file invalidates only the layers after `COPY web/ ./`, so dependencies aren't re-downloaded on every build. The same trick is used for `dotnet restore`.

### Multi-stage builds

Three `FROM`s, three stages. The first two have the heavy tools (Node, the .NET SDK) and produce output; the last starts again from the small ASP.NET runtime and `COPY --from=` takes only that output. The final image has no compilers, no `node_modules` and no source code. Result: about 100 MB compressed, quicker to pull onto a Pi, and less to exploit.

### Multi-arch without emulation

Your PC is x86; the Pis are ARM. Most guides build ARM images under QEMU emulation, which is slow. This Dockerfile avoids it:

- The Node stage runs on the **build** platform (`--platform=$BUILDPLATFORM`): HTML and JS are the same on every CPU.
- The .NET stage also runs on the build platform but **cross-compiles** with `dotnet publish -a $TARGETARCH`. buildx sets `TARGETARCH` to `arm64` or `amd64` for each platform being built.
- The final stage only `COPY`s files, with no `RUN`, so nothing needs to execute on ARM during the build.

Claude Code confirmed this by building the arm64 image on an x86 machine with no ARM emulator installed; the compiled app's `api.deps.json` targets `linux-arm64`.

### Running as non-root, read-only

The image runs as the built-in `app` user (`USER $APP_UID`), and the Deployment adds more: `runAsNonRoot` (refuse to start as root), `readOnlyRootFilesystem` (the app can't modify its own files, so an attacker can't either), `allowPrivilegeEscalation: false`, all Linux capabilities dropped, and the default seccomp profile. An `emptyDir` at `/tmp` gives it the one writable place it needs. All of this was tested with the equivalent `docker run --read-only --cap-drop ALL --security-opt no-new-privileges` flags.

### How the pod authenticates: ServiceAccount + RBAC

On your laptop the API used your **admin** kubeconfig. In the cluster:

1. The pod runs as the ServiceAccount `homelab-control-center`, and Kubernetes mounts its token at `/var/run/secrets/kubernetes.io/serviceaccount/`.
2. The same `KubernetesClientConfiguration.BuildDefaultConfig()` call finds no kubeconfig, sees that token, and uses it. No code change between laptop and cluster.
3. A **ClusterRole** says what may be done (`get`/`list`/`watch` nodes, `get`/`list` node metrics); a **ClusterRoleBinding** grants it to the ServiceAccount. It's a *Cluster*Role because nodes don't belong to a namespace.

This is **least privilege**: if the dashboard has a bug, or someone breaks into it, they can read node stats, not change or delete anything.

### Pulling a private image

When a Pi needs to start the pod, its container runtime (containerd) downloads the image from GHCR. For a private package, GHCR wants a login. `imagePullSecrets: [ghcr-pull]` in the pod spec tells Kubernetes to hand containerd the credentials stored in that Secret, a `docker-registry`-type Secret: the same format `docker login` saves on your PC.

Two tokens, two jobs: your PC's token can **push** (`write:packages`), and the cluster's can only **pull** (`read:packages`). Each has only the access its job needs, the same least-privilege idea as the RBAC rules.

### Probes, requests and limits

- **Readiness probe:** "can this pod take traffic yet?" Until `/api/health` answers, the Service sends it nothing. That's what makes a rolling update downtime-free.
- **Liveness probe:** "is it stuck?" Three failures in a row and Kubernetes restarts the container.
- **Requests** are what the scheduler reserves on a node when choosing where to put the pod. **Limits** are the ceiling: over the memory limit, the container is killed and restarted. There's no CPU limit on purpose: CPU limits throttle a container even when the node is idle, which only causes slowness.

### Service vs Ingress

- A **Service** gives the pod a stable internal name and IP. Pods are replaced all the time (new IP each time); the Service always points at whichever pod matches its selector and is ready.
- An **Ingress** is a rule for the ingress controller (Traefik, built into k3s): "requests with `Host: dash.lan` go to that Service." k3s exposes Traefik on every node's port 80, which is why Pi-hole can point `dash.lan` at RP1.

### Kustomize

`kustomization.yaml` lists the manifests and can patch them. Here it orders the resources (Namespace first) and sets the image tag in one place. Phase 5's CI will change that one line on each build, and Phase 6's Argo CD reads Kustomize directly.

### Caching and deploys

`index.html` is sent with `Cache-Control: no-cache`, and Vite's content-hashed files in `/assets/` with a one-year `immutable` cache. After a deploy, the next poll's page reload fetches the new `index.html`, which references new file names, so browsers (including the wall tablet) never mix old and new code.

---

## How this was verified

In Claude Code's cloud container:
- `dotnet test`: 14 passed, 1 skipped, including 3 new tests for serving the UI: `/` returns `index.html` with `no-cache`, hashed assets get the one-year cache, and `/api/*` still reaches the API.
- `docker buildx build` for **amd64**, then run against the fake Kubernetes API from Phase 2: the UI and the API on one port, running as `uid=1654(app)`, and working with `--read-only --cap-drop ALL --security-opt no-new-privileges`.
- `docker buildx build --platform linux/arm64` on an x86 machine with **no ARM emulator**: built, and the app targets `linux-arm64`.
- The manifests were parsed and cross-checked (labels against selectors, port names, ServiceAccount, RoleBinding subject, Ingress backend, namespaces, volumes).

**Not verified there:** schema validation against a real cluster (that's step 4's `--dry-run=server`), pulling from GHCR, the in-cluster ServiceAccount login, Traefik routing and Pi-hole DNS. Those need your cluster.

(Sandbox note: the cloud container's network goes through a proxy with its own certificate authority and Docker Hub rate-limits it, so the test build used a separate sandbox-only Dockerfile that trusts the proxy's certificate and pulls Node from `mirror.gcr.io`. The committed Dockerfile is the plain one you'll build on your PC.)

## Check yourself

<details>
<summary>You change one line in <code>App.tsx</code> and rebuild. Which Dockerfile steps run again, and which come from cache?</summary>

`npm ci` and `dotnet restore` come from cache (their inputs, `package.json`/lockfile and `api.csproj`, didn't change). `COPY web/ ./` and everything after it in the web stage reruns (`npm run build`), and the final stage's `COPY --from=web` changes. The API stage is entirely cached, since none of its inputs changed.
</details>

<details>
<summary>The pod is running, but the dashboard shows "!" on the node list and the logs say 403. What's wrong, and how do you prove it?</summary>

The ServiceAccount isn't allowed to list nodes: `rbac.yaml` wasn't applied, or the binding points at the wrong name or namespace. Prove it with `kubectl auth can-i list nodes --as=system:serviceaccount:dashboard:homelab-control-center`.
</details>

<details>
<summary>Why does the arm64 build work on an x86 PC without emulation, when most guides say you need QEMU?</summary>

Nothing ARM runs during the build. Node builds platform-neutral HTML and JS; .NET cross-compiles (`-a arm64`) on the x86 SDK; the final ARM stage only copies files. QEMU is only needed when a `RUN` step must execute on the target CPU.
</details>

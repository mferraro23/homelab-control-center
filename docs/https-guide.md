# Phase 3 add-on: trusted HTTPS for every .lan app

**Goal:** `https://dash.lan`, `https://kuma.lan` and `https://home.lan` all show a padlock with no warning, on your PC and phone, and plain `http://` redirects to them.

**Why it matters beyond the padlock:** browsers only allow some features on secure pages. The dashboard's **Keep screen awake** setting is one of them, so the wall tablet needs this.

## How it works

```
 cert-manager (a controller running in the cluster)
   │
   ├─ lan-root-ca   your own root certificate authority (key stays in the cluster)
   │      │
   │      └─ signs ─▶ dash.lan, kuma.lan, home.lan certificates (renewed automatically)
   │
 Traefik serves those certificates on port 443
   │
 Your PC and phone trust lan-root-ca once ─▶ trust every certificate it signs
```

The same idea as Pi-hole's `tls_ca.crt`, but for every app, and cert-manager handles issuing and renewing.

## What's in the repo

| File | Job |
| --- | --- |
| `cluster/cert-manager/lan-ca.yaml` | The root CA and the `lan-ca` issuer. Cluster-wide, so it lives outside `deploy/`. |
| `deploy/ingress.yaml` | Asks `lan-ca` for a `dash.lan` certificate (`tls:` block plus annotation), and uses the redirect. |
| `deploy/redirect-https.yaml` | A Traefik middleware that redirects `http://` to `https://`. |

---

## Steps

PowerShell on your PC, from the repo root. Run `git pull` first so you have the files.

### 1. Install cert-manager

```powershell
kubectl apply -f https://github.com/cert-manager/cert-manager/releases/download/v1.21.3/cert-manager.yaml
```

This adds cert-manager's own resource types (`Certificate`, `ClusterIssuer`...) and starts three pods in the `cert-manager` namespace. Its images support arm64. Wait until it's ready, since the next step fails if its webhook isn't up yet:

```powershell
kubectl -n cert-manager rollout status deploy/cert-manager-webhook
```

v1.21.3 was the latest release when this was written; newer ones are listed on the [cert-manager releases page](https://github.com/cert-manager/cert-manager/releases).

### 2. Create your home CA

```powershell
kubectl apply -f cluster/cert-manager/lan-ca.yaml
```

```powershell
kubectl get clusterissuer
```

Both `selfsigned` and `lan-ca` should show `READY True` within a few seconds. If `lan-ca` says `False`, the root isn't ready yet; wait a moment and run it again.

### 3. Export the root certificate

This writes the root's **certificate** (public, safe to share) to your Downloads folder. Never export `tls.key`: that's the private key.

```powershell
$b64 = kubectl -n cert-manager get secret lan-root-ca -o jsonpath="{.data.tls\.crt}"
```

```powershell
[IO.File]::WriteAllBytes("$HOME\Downloads\homelab-root-ca.crt", [Convert]::FromBase64String($b64))
```

### 4. Trust it on each device

Do this on every device that will open the dashboard. It's a one-time step per device, good for ten years.

**Windows (Chrome, Edge and `curl.exe` all use the Windows store):**

```powershell
Import-Certificate -FilePath "$HOME\Downloads\homelab-root-ca.crt" -CertStoreLocation Cert:\CurrentUser\Root
```

Windows shows a security warning asking whether to install a certificate claiming to be "Homelab Root CA". That's yours, so choose **Yes**. Restart the browser afterwards. Firefox: in `about:config`, check that `security.enterprise_roots.enabled` is `true` so it uses the Windows store.

**iPhone or iPad:**
1. Get the `.crt` file onto the device: email it to yourself, or put it in iCloud Drive or OneDrive and open it from the **Files** app. It says "Profile Downloaded".
2. **Settings → Profile Downloaded → Install** (enter your passcode).
3. **Settings → General → About → Certificate Trust Settings →** turn on **Homelab Root CA**. iOS ignores the certificate for websites until you do this step.

**Android tablet or phone:** copy the file over, then **Settings → Security & privacy → More security settings → Encryption & credentials → Install a certificate → CA certificate**. The menu names vary a little by brand. Chrome trusts user-installed CAs; some other apps don't, so use Chrome on the tablet.

### 5. Deploy the HTTPS version of the dashboard

```powershell
kubectl apply -k deploy/
```

This adds the redirect middleware and the `tls:` section. cert-manager notices the Ingress annotation, creates a `Certificate` for `dash.lan`, and stores it in the Secret `dash-lan-tls`:

```powershell
kubectl -n dashboard get certificate
```

`READY True` means Traefik is now serving it.

### 6. Check it

```powershell
curl.exe -sI http://dash.lan
```

Expect `HTTP/1.1 308 Permanent Redirect` with `Location: https://dash.lan/`.

```powershell
curl.exe https://dash.lan/api/health
```

Expect `{"status":"OK"}` with **no certificate error**, because `curl.exe` uses the Windows store you added the root to. Then open `https://dash.lan` in the browser: padlock, no warning. In **Settings**, **Keep screen awake** is no longer greyed out.

### 7. Roll it out to Kuma and Homepage

Their manifests aren't in this repo, so edit them where you keep them. For each app, three changes (shown for Kuma; use your real namespace, Service name and port):

**a. A redirect middleware in the app's own namespace.** Traefik won't use one from another namespace:

```yaml
apiVersion: traefik.io/v1alpha1
kind: Middleware
metadata:
  name: redirect-https
  namespace: <kuma's namespace>
spec:
  redirectScheme:
    scheme: https
    permanent: true
```

**b. Two annotations on its Ingress:**

```yaml
metadata:
  annotations:
    cert-manager.io/cluster-issuer: lan-ca
    traefik.ingress.kubernetes.io/router.middlewares: <kuma's namespace>-redirect-https@kubernetescrd
```

**c. A `tls:` block in its Ingress `spec`:**

```yaml
spec:
  tls:
    - hosts:
        - kuma.lan
      secretName: kuma-lan-tls
```

Apply, then check `kubectl -n <namespace> get certificate`. Do the same for Homepage with `home.lan` and `home-lan-tls`. If Homepage links to the other apps, change those links to `https://`.

### Done when

`https://dash.lan`, `https://kuma.lan` and `https://home.lan` show a padlock with no warning on both your PC and your phone, and typing a bare `dash.lan` lands on the HTTPS version.

---

## Troubleshooting

| You see | Likely cause | Check |
| --- | --- | --- |
| Step 2 fails with `failed calling webhook "webhook.cert-manager.io"` | cert-manager was still starting | Wait for step 1's `rollout status`, then rerun |
| `get certificate` stays `READY False` | Issuer not ready, or a typo in the issuer name | `kubectl -n dashboard describe certificate dash-lan-tls` (Events); `kubectl -n cert-manager logs deploy/cert-manager` |
| Browser warning: "not trusted" or "authority invalid" | Root not trusted on this device, or the iOS trust toggle (step 4.3) is off | Redo step 4; restart the browser |
| Browser shows Traefik's "TRAEFIK DEFAULT CERT" | The Ingress has no ready certificate yet | `kubectl -n dashboard get certificate` |
| `ERR_TOO_MANY_REDIRECTS` | A redirect loop (unusual with this middleware) | Remove the `router.middlewares` annotation, re-apply, and tell Claude Code what you saw |
| Keep screen awake still greyed out | Page opened over `http://`, or an old tab | Open `https://dash.lan` fresh |

---

## The concepts

### What a certificate proves

When your browser connects to `https://dash.lan`, the server presents a **certificate**: "this public key belongs to dash.lan", signed by a **certificate authority**. The browser checks the signature against the CAs it trusts. If the chain leads to one of them and the name matches, you get the padlock, and the connection is encrypted with a key only the real server has. A self-signed certificate per site would encrypt just as well, but every device would have to trust every site separately. With one CA, you trust it once and it covers every `.lan` app now and later.

### The root CA's private key is powerful

A device that trusts your root will accept **any** certificate it signs, for any name, including `google.com`. So the root's key (`lan-root-ca` Secret, `tls.key`) must stay in the cluster: never export it, never commit it. Only cluster admins can read it, and your admin kubeconfig is the one on your PC. If you ever think it has leaked: delete the `lan-root-ca` Secret (cert-manager makes a new root), untrust the old one on every device, and trust the new one. Browsers can also enforce *name constraints* limiting a CA to `.lan`; cert-manager supports them behind a feature flag, a possible later hardening step.

### Controllers and custom resources

cert-manager is a **controller**: a program in the cluster that watches resources and acts to make reality match them, the same pattern as the Deployment controller restarting pods. It adds **custom resource definitions** (CRDs): new types like `Certificate` and `ClusterIssuer` that you write as YAML like any built-in type. Its "ingress-shim" watches Ingresses: one with `cert-manager.io/cluster-issuer` and a `tls:` block gets a `Certificate` created for it automatically.

### Renewal

The `dash.lan` certificate is short-lived (cert-manager's default is 90 days) and renewed automatically when two-thirds of its life has passed. Traefik picks up the new one from the Secret without a restart. The root lasts ten years and keeps the same key when renewed (`rotationPolicy: Never`), so your devices keep trusting it.

### Where TLS ends

Traefik **terminates** TLS: traffic is encrypted from your device to Traefik, then plain HTTP inside the cluster to the pod. That's normal for an ingress controller, and it's why the app itself needed no changes. Encrypting pod-to-pod traffic too (mTLS) is the job of a service mesh, which is overkill for a homelab.

---

## How this was verified

Claude Code couldn't run cert-manager without your cluster, so:
- The cert-manager version was read from the project's git tags (latest v1.21.3), and its release manifest was confirmed to exist.
- The YAML was parsed and cross-checked: the Ingress's issuer exists, `lan-ca` reads the root's Secret, the middleware reference matches its namespace and name, and the TLS host matches the rule host.
- **Your cluster checks the rest:** step 2's `READY True`, step 5's certificate, and step 6's curl commands.

## Check yourself

<details>
<summary>Your phone trusts the root, but <code>https://kuma.lan</code> shows "TRAEFIK DEFAULT CERT". What's missing?</summary>

Kuma's Ingress has no certificate yet: the `tls:` block or the `cert-manager.io/cluster-issuer` annotation is missing, or its Certificate isn't ready. Traefik falls back to its built-in default certificate, which nobody trusts. Check `kubectl -n <namespace> get certificate`.
</details>

<details>
<summary>Why give each Ingress its own short-lived certificate instead of one 10-year certificate for <code>*.lan</code>?</summary>

A leaked leaf certificate is only useful until it expires (90 days), and only for its own name. Rotation is automatic, so short lives cost nothing. The root is long-lived because re-trusting it on every device is manual, and that's why its key needs the most protection.
</details>

<details>
<summary>Someone copies <code>homelab-root-ca.crt</code> from your Downloads folder. Is that a problem?</summary>

No. That's the public certificate, meant to be shared with every device. The dangerous part is the private key (`tls.key` in the `lan-root-ca` Secret), which stays in the cluster.
</details>

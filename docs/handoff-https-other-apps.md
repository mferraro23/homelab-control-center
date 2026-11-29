# Handoff: HTTPS for Uptime Kuma and Homepage

**For:** the repo that holds the k3s manifests for Uptime Kuma (`kuma.lan`) and Homepage (`home.lan`).
**From:** `mferraro23/homelab-control-center`, where HTTPS is already working for `dash.lan`.

## What's already in place on the cluster

Nothing below needs to be installed again.

- **cert-manager v1.21.3** in the `cert-manager` namespace.
- **ClusterIssuer `lan-ca`**: signs certificates from the home root CA, "Homelab Root CA". The root's key is in the Secret `lan-root-ca` in `cert-manager`. Never export, copy or commit `tls.key`.
- **Devices** (Windows PC, iPhone) already trust the root, so any certificate from `lan-ca` gets a padlock.
- **Traefik** (k3s built-in) serves HTTPS on 443 for any Ingress with a ready certificate.
- **Reference implementation:** `deploy/ingress.yaml` and `deploy/redirect-https.yaml` in `homelab-control-center`.

## What to change, for each app

Use the app's real namespace, Ingress name, Service and port. Shown for Kuma; Homepage is the same with `home.lan`.

### 1. Add a redirect middleware in the app's own namespace

Traefik won't use a middleware from another namespace, so each app needs its own copy.

```yaml
apiVersion: traefik.io/v1alpha1
kind: Middleware
metadata:
  name: redirect-https
  namespace: <kuma namespace>
spec:
  redirectScheme:
    scheme: https
    permanent: true
```

### 2. Add two annotations to the app's Ingress

```yaml
metadata:
  annotations:
    cert-manager.io/cluster-issuer: lan-ca
    traefik.ingress.kubernetes.io/router.middlewares: <kuma namespace>-redirect-https@kubernetescrd
```

The middleware reference format is `<namespace>-<middleware name>@kubernetescrd`.

### 3. Add a `tls:` block to the Ingress spec

```yaml
spec:
  tls:
    - hosts:
        - kuma.lan
      secretName: kuma-lan-tls # cert-manager creates and renews this
```

The host must match the host in the Ingress `rules`.

### 4. Homepage only: update links

- Any `href` in Homepage's config (services.yaml, bookmarks) that points at a `.lan` app: change `http://` to `https://`.
- Ingresses with `gethomepage.dev/*` annotations: set `gethomepage.dev/href` to the `https://` URL.

## Watch out: apps that call *other* apps

Browsers trust the home CA; **containers don't.** Anything that makes HTTPS requests from inside the cluster to a `.lan` name will fail certificate verification. This affects:

- **Uptime Kuma monitors** that check `https://dash.lan`, `https://home.lan`, etc.
- **Homepage widgets** that fetch data server-side from those URLs.

Pick one fix per app. The first is the simplest:

1. **Use internal Service URLs instead of `.lan` names** for checks inside the cluster, e.g. `http://homelab-control-center.dashboard.svc/api/health` for the dashboard. These skip Traefik and TLS entirely, and test the app itself. Keep one external `https://*.lan` check if you also want to monitor Traefik, DNS and the certificate.
2. **Trust the root in the container.** Both apps are Node.js, which reads extra CAs from `NODE_EXTRA_CA_CERTS`. Store the root *certificate* (public, `tls.crt` only) as a ConfigMap in the app's namespace:

   ```powershell
   kubectl -n <namespace> create configmap homelab-root-ca --from-file=homelab-root-ca.crt=$HOME\Downloads\homelab-root-ca.crt
   ```

   Then mount it and point Node at it, in the app's Deployment:

   ```yaml
   spec:
     template:
       spec:
         containers:
           - name: <container>
             env:
               - name: NODE_EXTRA_CA_CERTS
                 value: /etc/homelab-ca/homelab-root-ca.crt
             volumeMounts:
               - name: homelab-ca
                 mountPath: /etc/homelab-ca
                 readOnly: true
         volumes:
           - name: homelab-ca
             configMap:
               name: homelab-root-ca
   ```

   Adding the root to a Pi's own trust store (`update-ca-certificates` over SSH) does **not** help: containers have their own filesystem and trust store, and Node ignores the system store anyway.
3. **Avoid** Kuma's "Ignore TLS/SSL error" option: it hides real certificate problems.

## Order of operations

1. Apply the Middleware first, then the Ingress changes.
2. Check the certificate: `kubectl -n <namespace> get certificate`. Expect `READY True` within a few seconds.
3. Then update Homepage links and Kuma monitors.

## Verify

```powershell
curl.exe -sI http://kuma.lan
```

Expect `308 Permanent Redirect` with `Location: https://kuma.lan/`.

```powershell
curl.exe -sI https://kuma.lan
```

Expect `200` (or the app's normal response) with **no certificate error**. `curl.exe` on Windows uses the Windows trust store, which already has the root.

Then open both sites in a browser on the PC and the iPhone: padlock, no warning.

## Done when

- `https://kuma.lan` and `https://home.lan` show a padlock with no warning, on the PC and the phone.
- Typing a bare `kuma.lan` or `home.lan` lands on the HTTPS version.
- Kuma monitors and Homepage widgets still go green (see "Watch out" above).

## Troubleshooting

| Symptom | Cause | Check |
| --- | --- | --- |
| Browser shows "TRAEFIK DEFAULT CERT" | No ready certificate for this Ingress | `kubectl -n <namespace> get certificate`; `describe certificate <name>` for Events |
| Certificate stays `READY False` | Typo in the issuer annotation (must be `lan-ca`) | `kubectl get clusterissuer lan-ca` should show `READY True` |
| `404` from Traefik after adding the middleware annotation | Middleware missing in that namespace, or the reference is wrong | `kubectl -n <namespace> get middleware`; compare the name in the annotation |
| Kuma monitor or Homepage widget fails with a certificate error | Container doesn't trust the home CA | Use internal Service URLs, or `NODE_EXTRA_CA_CERTS` (see above) |
| `ERR_TOO_MANY_REDIRECTS` | Redirect loop (not seen on `dash.lan`) | Remove the `router.middlewares` annotation and re-apply |

The full explanation (how the CA works, renewal, the key's sensitivity) is in `docs/https-guide.md` in `mferraro23/homelab-control-center`.

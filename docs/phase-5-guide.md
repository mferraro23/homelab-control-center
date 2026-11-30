# Phase 5: CI with GitHub Actions

**Goal:** a push to `master` produces a new image in GHCR with no manual steps. You no longer build images on the laptop. Deploying is still one command (`kubectl apply -k deploy/`) until Phase 6.

Claude Code wrote the workflow and ran the same checks locally first (details at the end). The two steps that need you, checking the package's access and deploying the first CI-built image, are below.

## What's in the repo now

| File | Job |
| --- | --- |
| `.github/workflows/build.yaml` | The whole pipeline: test on every PR; on `master`, also build, push and record the new tag. |
| `deploy/kustomization.yaml` | Unchanged by hand. CI now rewrites its `newTag` after each image push. |

## What happens when

| You do | CI does | Time |
| --- | --- | --- |
| Open or update a PR | `api-tests` and `web-checks` run side by side. A red ✗ on the PR means don't merge yet. Nothing is pushed. | ~2 min |
| Merge to `master` (or push to it) | The same two checks, then `publish`: build arm64 + amd64, push `ghcr.io/mferraro23/homelab-control-center:<7-char SHA>`, commit `Deploy <sha> [skip ci]` to `master` with the new `newTag`. | ~5 to 8 min the first time, faster once the cache is warm |
| Change only `docs/` or `*.md` | Nothing. No code changed, so no new image. | |
| Click **Run workflow** in the Actions tab | A run on demand (handy after a flaky failure). | |

```
 push to master
      │
      ├── api-tests   (dotnet test)            ┐ in parallel
      └── web-checks  (npm ci, lint, build)    ┘
                 │ both green
                 ▼
             publish
               ├─ buildx: linux/arm64 + linux/amd64
               ├─ push  ghcr.io/…:4bf29e8
               └─ commit "Deploy 4bf29e8 [skip ci]"  (newTag: "4bf29e8")
                         │
                         ▼
          you: git pull; kubectl apply -k deploy/     ← Phase 6 automates this
```

---

## Steps

### 1. Merge the PR

The PR's own run is the first test: it should show two green checks, `api-tests` and `web-checks`, and no `publish` (PRs never push).

### 2. Watch the first `master` run

After merging, open the repo's **Actions** tab and click the newest **build** run. All three jobs should go green, and `master` should gain a commit `Deploy <sha> [skip ci]` from `github-actions[bot]`.

**If `publish` fails at the push with `denied` or `403`:** the GHCR package was first created by your laptop's personal token, so it may not have given this repo's workflows write access yet. On GitHub: your profile → **Packages → homelab-control-center → Package settings → Manage Actions access → Add repository → `homelab-control-center`**, role **Write**. Then **Re-run failed jobs** on that run.

### 3. Deploy the CI-built image

From the repo, on either PC (no Docker needed any more):

```powershell
git switch master; git pull
```

```powershell
kubectl apply -k deploy/
```

```powershell
kubectl -n dashboard get pods -o jsonpath="{.items[*].spec.containers[*].image}"
```

The last command should print the image with the 7-character SHA from the run. Then open `https://dash.lan` and check it loads. Every deploy still signs everyone out of the controls.

### 4. Tidy up

- Delete the laptop's GHCR **push** token (GitHub → Settings → Developer settings → Personal access tokens). CI uses its own per-run token now. **Keep** the cluster's `ghcr-pull` token: the Pis still need it to download images.
- Optional: `docker logout ghcr.io` on the laptop.

### 5. Done when

- [ ] A PR shows the two checks, and no image is pushed for it.
- [ ] A merge to `master` leaves a new SHA-tagged image in GHCR and a `Deploy <sha> [skip ci]` commit, with nothing run by hand.
- [ ] `kubectl apply -k deploy/` puts that image on `dash.lan`.

### Shipping a change from now on

Branch → PR → wait for green → merge → wait for the `Deploy <sha>` commit → `git pull` → `kubectl apply -k deploy/`.

Because CI commits to `master` after every merge, your local `master` is always one commit behind afterwards. **Always `git pull` before starting new work or deploying.**

---

## Troubleshooting

| Symptom | Likely cause / fix |
| --- | --- |
| `publish` fails pushing to `ghcr.io` with `denied` / `403` | The package doesn't grant this repo Write. Step 2. |
| "Commit the new tag" fails after three attempts | Something kept pushing to `master` during the run. Re-run the job. |
| `git push` from your PC is rejected right after a merge | CI's `Deploy` commit landed first. `git pull` (it's a one-line change, so it merges cleanly), then push. |
| A run's `publish` job is skipped | Expected on PRs. On `master` it means a test job failed; open it to see which. |
| Pods stuck in `ImagePullBackOff` after deploy | The `ghcr-pull` token expired or was deleted. That's the pull token, not the push token from step 4. Phase 3 guide step 3. |
| A docs-only change didn't build | By design (`paths-ignore`). Use **Run workflow** if you want an image anyway. |

---

## The concepts

### Workflows, jobs, steps, runners

A **workflow** is a YAML file in `.github/workflows/`. GitHub runs it when one of its `on:` triggers fires. It contains **jobs**, which run in parallel by default, each on a fresh **runner** (a throwaway Ubuntu VM). Jobs share nothing, not even files, which is why each one starts with `actions/checkout`. `needs: [api-tests, web-checks]` makes `publish` wait for both and skip if either fails. A **step** is either a shell command (`run:`) or a reusable **action** (`uses: owner/repo@version`).

### Why PRs test but don't push

A PR is a proposal. Its tests tell you whether to merge, but its image is never going to be deployed, so building it would waste time and fill the registry. The `if:` on `publish` limits it to `master`. Also, GitHub runs workflows for PRs from forks with a read-only token, so a pushing PR workflow would fail there anyway.

### `GITHUB_TOKEN` and `permissions:`

Every run gets a fresh token that expires when the run ends, so there's no secret to store, rotate or leak. Your repo's default is read-only. The workflow sets `contents: read` for everything, and only `publish` asks for `contents: write` (to commit the tag) and `packages: write` (to push to GHCR). That's least privilege: the test jobs, which run PR code, can't write anything.

### Tagging by commit SHA

A tag like `4bf29e8` is unique to one commit, so a tag is never reused. That was the cause of the Phase 3/4 "why is the old version still running" confusion: Kubernetes, with `IfNotPresent` (the default for any tag except `latest`), won't re-pull a tag it already has. It also links each image back to its code: `git show 4bf29e8`. The full SHA is 40 characters; 7 is what Git shows by default and is unique in a repo this size.

### Committing back without a loop

`publish` commits to `master`. Normally a push to `master` starts the workflow, which would push and commit again, forever. Two things stop that: pushes made with `GITHUB_TOKEN` never trigger workflows (GitHub's own loop guard), and the commit message contains `[skip ci]`, which GitHub honours too. The retry loop handles a race: if you push while CI is building, CI's push is rejected, so it fetches the new `master`, re-applies the one-line change and tries again.

### Concurrency

`concurrency: build-<branch>` allows one run per branch at a time. For a PR, a newer push cancels the older run: you only care about the latest code. For `master` runs queue instead of cancelling, because cancelling halfway could push an image without committing its tag.

### Multi-arch builds without emulation

The runner is x86. Building for the Pis (arm64) usually needs QEMU, which emulates an ARM CPU and is very slow. This Dockerfile avoids that: the Node and .NET build stages run on the runner's own CPU (`--platform=$BUILDPLATFORM`), `dotnet publish -a arm64` cross-compiles, and the final stage only copies files. So the workflow has no QEMU step.

### The build cache

Each runner starts empty, so without help every run would redo `npm ci` and `dotnet restore`. `cache-from/cache-to: type=gha` stores Docker layers in GitHub's Actions cache between runs, and `setup-node`'s `cache: npm` does the same for the test job's npm downloads. The first run is slow; later ones reuse whatever hasn't changed.

### CI vs CD

This phase is **continuous integration**: every change is tested and turned into an artifact (the image) automatically. **Continuous delivery** is getting that artifact running. Here that's still you running `kubectl apply`. Phase 6's Argo CD watches `deploy/kustomization.yaml` and applies it itself, which is why CI writes the tag *into Git* rather than deploying directly: Git becomes the record of what should be running.

---

## How this was verified

Before writing the workflow, on the desktop PC:

- `dotnet test --project api.Tests`: 117 passed, 1 skipped (the `Explicit` live-cluster test, which CI skips too).
- `npm ci`, `npm run lint`, `npm run build` in `web/`: clean.
- The `newTag` `sed` command, run on a copy of `deploy/kustomization.yaml`: changes only the `newTag` line and keeps the comments.
- `master` has no branch protection or rulesets, so the bot can push the tag commit.

The workflow file itself is checked by its first run on the PR. The `publish` job can only run on `master`, so it is first exercised when the PR is merged (step 2).

---

## Check yourself

1. Why does `publish` have `needs:`, and what happens to it if `npm run lint` fails?
2. A PR's code can be written by anyone. Why does it matter that only `publish` has write permissions?
3. Why tag by commit SHA instead of `latest` or `0.3.4`? What problem from Phase 4 does it fix?
4. Name the two separate things that stop the `Deploy <sha>` commit from starting another run.
5. Why can this workflow build arm64 images on an x86 runner without QEMU?
6. Why are `master` runs queued instead of cancelled when a newer one starts?
7. CI could run `kubectl apply` itself. Why write the tag into Git instead? (Hint: Phase 6.)
8. After merging a PR, why does `git push` from your PC sometimes get rejected, and what's the fix?

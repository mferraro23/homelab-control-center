# Automations (scenes and scripts)

An **Automations** button in the Home page's header (and above the rooms on the board's Home tab) opens a popup listing your Home Assistant scenes and scripts: "Good night", "Movie time" and so on. Tap one to run it. **What each one does is set up in Home Assistant.** The dashboard only lists it and runs it.

## How it works

- The API already reads every entity from Home Assistant (`GET /api/states`). It now keeps two more domains: `scene` and `script`.
- Tapping one calls `POST /api/home/entities/<id>/activate`. The API checks that the ID is a scene or script and calls HA's `scene.turn_on` or `script.turn_on`. It needs a sign-in, like the switches.
- The popup is a native `<dialog>`: the page behind it blurs, Escape or a tap outside closes it. With none set up, it says how to make one.
- A row shows **Done** for two seconds once HA has accepted it. A script that's still running (a fade, a delay) shows **Running…** until it finishes.
- Alphabetical, each marked Scene or Script. Signed out, the list shows but can't be run.
- HA's own *automations* (`automation.*`, the trigger-based kind) aren't listed: running one by hand skips its conditions, which is rarely what you want.

**Scene or script?** A *scene* saves how lights look ("these on at 30%, warm white"). A *script* runs steps, so it can also turn things **off**, pause music or wait. For "Good night", use a script.

## Your steps (in Home Assistant)

1. **Make a script:** Settings → Automations & scenes → Scripts → **+ Add script**. Example "Good night":
   - Action: *Light: Turn off*, target: all the lights you want off.
   - Action: *Switch: Turn off*, the plugs (TV plug, etc.).
   - Action: *Media player: Pause*, your Music Assistant speakers.
   Save it as `Good night`. Within ~10 seconds it appears in the popup.
2. **Or a scene:** Settings → Automations & scenes → Scenes → **+ Add scene**, set the lights how you want them, save as `Movie time`.
3. **Hide ones you don't want listed** (helper scripts, old scenes): Settings → Entities → pick it → ⚙ → **Visible** off. Hidden in HA means hidden on the dashboard.
4. **Rename one** by renaming the scene or script in HA.

Nothing to change on the cluster: no new Secrets, and the token you already have can run scenes and scripts.

## Check yourself

1. Why does the dashboard use `script.turn_on` rather than calling each light itself?
2. A script named `script.Good_Night` reaches the API. What happens, and why is that check there?
3. Why can't a scene turn the TV plug off when a script can?

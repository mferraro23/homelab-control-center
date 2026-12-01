# Scene buttons

One-tap buttons across the top of the Home page and the board's Home tab: "Good night", "Movie time" and so on. **What each button does is set up in Home Assistant.** The dashboard only shows the button and runs it.

## How it works

- The API already reads every entity from Home Assistant (`GET /api/states`). It now keeps two more domains: `scene` and `script`.
- Tapping a button calls `POST /api/home/entities/<id>/activate`. The API checks that the ID is a scene or script and calls HA's `scene.turn_on` or `script.turn_on`. It needs a sign-in, like the switches.
- A button shows **Done** for two seconds once HA has accepted it. A script that's still running (a fade, a delay) shows **Running…** until it finishes.
- Buttons show in alphabetical order. Signed out, they show but are disabled.

**Scene or script?** A *scene* saves how lights look ("these on at 30%, warm white"). A *script* runs steps, so it can also turn things **off**, pause music or wait. For "Good night", use a script.

## Your steps (in Home Assistant)

1. **Make a script:** Settings → Automations & scenes → Scripts → **+ Add script**. Example "Good night":
   - Action: *Light: Turn off*, target: all the lights you want off.
   - Action: *Switch: Turn off*, the plugs (TV plug, etc.).
   - Action: *Media player: Pause*, your Music Assistant speakers.
   Save it as `Good night`. Within ~10 seconds it appears on the dashboard.
2. **Or a scene:** Settings → Automations & scenes → Scenes → **+ Add scene**, set the lights how you want them, save as `Movie time`.
3. **Hide ones you don't want as buttons** (helper scripts, old scenes): Settings → Entities → pick it → ⚙ → **Visible** off. Hidden in HA means hidden on the dashboard.
4. **Rename a button** by renaming the scene or script in HA.

Nothing to change on the cluster: no new Secrets, and the token you already have can run scenes and scripts.

## Check yourself

1. Why does the dashboard use `script.turn_on` rather than calling each light itself?
2. A script named `script.Good_Night` reaches the API. What happens, and why is that check there?
3. Why can't a scene button turn the TV plug off when a script can?

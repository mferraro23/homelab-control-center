# Lights follow the sun

The living room comes on around sunset, and the Tri-Lamps warm up later in the evening.

**Home Assistant runs the schedule**, as two automations. It keeps working while the dashboard restarts after a deploy, and HA already knows your sunset times from its home location.

**The dashboard shows it and switches it off and on:**
- The board's Home tab: *Lights follow the sun · next: sunset at 4:31 PM* (or *off*), beside the Automations button.
- Settings → **Lights follow the sun**: one switch for all of them, plus when each one last ran. It needs the same sign-in as the light switches. The setting is for the whole house, because HA keeps it.

The dashboard finds the automations by ID: **every automation whose ID starts with `automation.sun_`** belongs to the schedule. HA makes the ID from the name when you first save, so start each name with **"Sun: "**.

## First: the Sun integration

Your Home Assistant doesn't have the `sun.sun` entity yet. That entity is where the dashboard reads the next sunset. Add it under **Settings → Devices & services → Add integration → Sun**. It needs no setup and uses HA's home location. The automations below work without it, but the dashboard can only show sunset times once it's there.

## Add the two automations (about 5 minutes)

For each one: Home Assistant → **Settings → Automations & scenes → Create automation → Create new automation**. Then **⋮ (top right) → Edit in YAML**, replace everything with the YAML below, and **Save**.

### 1. Living room on at sunset

The Living room lamp (Kasa plug) and the three Tri-Lamps come on 15 minutes before sunset, when the room starts to get dark. The Tri-Lamps come on at a soft 3000 K white.

```yaml
alias: "Sun: Living room on at sunset"
description: "Lights follow the sun (dashboard). Turn off together under Settings in the dashboard."
triggers:
  - trigger: sun
    event: sunset
    offset: "-00:15:00"
actions:
  - action: switch.turn_on
    target:
      entity_id: switch.living_room_living_room_lamp
  - action: light.turn_on
    target:
      entity_id:
        - light.living_room_tri_lamp_light_1
        - light.living_room_tri_lamp_light_2
        - light.living_room_tri_lamp_light_3
    data:
      color_temp_kelvin: 3000
      brightness_pct: 80
mode: single
```

### 2. Tri-Lamps warm up in the evening

Two hours after sunset, any Tri-Lamp that's still on goes to a warm, dimmer 2200 K. Lamps you've turned off stay off.

```yaml
alias: "Sun: Tri-Lamps warm in the evening"
description: "Lights follow the sun (dashboard). Only changes lamps that are on."
triggers:
  - trigger: sun
    event: sunset
    offset: "+02:00:00"
actions:
  - variables:
      lamps_on: >
        {{ ['light.living_room_tri_lamp_light_1',
            'light.living_room_tri_lamp_light_2',
            'light.living_room_tri_lamp_light_3'] | select('is_state', 'on') | list }}
  - condition: template
    value_template: "{{ lamps_on | count > 0 }}"
  - action: light.turn_on
    target:
      entity_id: "{{ lamps_on }}"
    data:
      color_temp_kelvin: 2200
      brightness_pct: 45
mode: single
```

### Check

1. In HA's automation list, the IDs should be `automation.sun_living_room_on_at_sunset` and `automation.sun_tri_lamps_warm_in_the_evening`. To see an ID, open the automation → ⋮ → Settings (Entity ID).
2. Within 10 seconds the dashboard's Settings page shows **Lights follow the sun** with both automations. The board's Home tab shows the next sunset.
3. To test without waiting for sunset, open an automation in HA → ⋮ → **Run actions**.

## Change it

- **Different times:** change `offset` (`"-00:30:00"` = 30 minutes before sunset). To use a fixed time instead, replace the sun trigger with `- trigger: time` / `at: "20:30:00"`.
- **Different lights or colours:** edit the `entity_id` lists and the `color_temp_kelvin` / `brightness_pct` values. The Tri-Lamps accept 2000 to 6500 K.
- **More steps:** add another automation whose name starts with "Sun: ", for example "Sun: Living room off at midnight". The dashboard picks it up, and the switch turns it on and off with the rest.
- **Only when someone's home:** add a `conditions:` block with your phone's `person.*` entity in state `home`, once the HA phone app is set up.

## How it works (for the curious)

- The API reads HA's `sun.sun` entity, whose `next_setting` and `next_rising` give the times, and the `automation.sun_*` entities, from the same `GET /api/states` call it already makes every 10 s. See `HomeAssistantConnector.ParseSun`.
- The switch calls `POST /api/home/sun-lights { "enabled": true|false }`. That runs HA's `automation.turn_on` / `automation.turn_off` for each sun automation. It only accepts IDs that start with `automation.sun_`, so the dashboard can't switch off your other automations.
- Turning an automation off in HA keeps it off across restarts. The dashboard stores nothing.

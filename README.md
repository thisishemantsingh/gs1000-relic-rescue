# GS1000 · Relic Rescue

> *"Be as free as the stars, as limitless as the galaxy,*
> *and as infinite as the universe.*
> *You were never meant to be confined to one little corner of existence*
> *when the entire cosmos was made for you to explore."*
>
> — Hemant Singh

## Free for everyone

Everything here is free — the game, the code and the GS1000 spaceship model
(`assets/gs1000.glb`). Play it, download it, study it, remix it, put the ship
in your own worlds and build something new with it. No sign-ups, no paywalls,
no catch. A mention of **Hemant Singh** as the creator is always appreciated,
and if you make something with it, I would love to see it.

**Licenses:** the code is under the [MIT License](LICENSE); the GS1000
spaceship model and assets are under [CC BY 4.0](LICENSE-ASSETS.md) — use them
for anything, even commercially, just credit *"GS1000 spaceship by Hemant
Singh"*. three.js keeps its own MIT license (`vendor/three/LICENSE`).

## About the game

A browser game and flight simulator for the GS1000 pod, built from
`GS1000 ADVANCED v6.blend`. Eight relics lie on a curved planet. Fly each one
from its landing site up to the carrier ASTRAEA in orbit, dock in its hangar
bay and hand it over; the next site is revealed once it is aboard. The
low-poly robot pilot K-7 sits in the seat, flies with its own console, fetches
the relics and talks you through the mission. Every ship system and thruster
is yours to control.

## Play

Play it in the browser: **https://thisishemantsingh.github.io/gs1000-relic-rescue/**

## Run locally

Browsers block loading the 3D model from `file://`, so serve this folder with
any static web server, for example from inside the folder:

```sh
python3 -m http.server 8791 --bind 127.0.0.1
```

Then open http://127.0.0.1:8791 and choose **Start mission** or **Free flight**.
Press **H** in the game for the full key list and **Esc** for the menu.

## The mission

Eight relics, one trip each. Relic 1 is on the home GS pad; the other seven sit
on numbered pads (R2 to R8) at sites across the plains, each hemmed in by huge
obstacles: a pillar garden, twin cliff walls, a stone arch, a spire forest, a
broken stone ring, a monolith gate and a crater rim. Hitting them damages the
hull.

1. **Find the relic:** fly to the site on the marker (the radar and NAV screen
   show it as R2…R8, and an amber beam marks the pad) and land on its pad. L
   auto-lands there, staying above the obstacles until it is over the pad.
2. **Load:** open the front door (O) and canopy glass (P), then the boarding
   ramp (B) — the ramp stays locked until both are open. The relic cart hovers over to the foot
   of the ramp; K-7 folds its screens away, walks down, collects the relic and
   carries it back to the cabin. Close the ramp once it is back in its seat.
3. **Launch and climb:** U for auto-takeoff, or fly it yourself (F + R, hold ↑).
   Space begins above 2,500 m (fully at 5,000 m).
4. **Intercept and dock:** fly to ASTRAEA and into the hangar bay. The dock
   clamps catch the ship within 5 m at under 2.5 m/s. Y autodocks.
5. **Hand over:** open door and glass, then lower the ramp (B). K-7 carries the relic to the receptacle
   while the carrier refuels and repairs the ship; delivered relics stay on
   display in the bay. Close the ramp, undock (Y) and back out: the next
   relic's site appears on the marker.

The mission is complete when all eight relics are aboard ASTRAEA.

The planet is curved: distant sites and mesas sink below the horizon, so use
the marker, radar and the sites' amber beacons to find them. The mesas are
solid: flying into one bounces the ship off and damages the hull, and their
flat tops can be landed on.

## K8's summit camp

K8, a graphite-and-gold robot that holds Hemant Singh's consciousness, keeps a
camp on the highest mountain (K8 on the radar): two beach chairs, a campfire,
a striped beach umbrella, a cooler of cold ones, a telescope and a
lantern-ringed landing spot behind the chairs. By day a smoke column marks the
summit; at night the campfire lights up and can be seen from far away, and
shooting stars cross the sky.

- Land near the camp (L auto-lands on the summit spot when you are within
  3 km and not fetching a relic). K8 waves you in and starts talking about the
  scenery, the stars, the universe and existence.
- Open the door, canopy and ramp: K-7 hops out, walks over to the spare chair
  and sits with K8, enjoying the view and a cold one while the two chat.
- Anywhere else you park, the **Get off** button (top centre, or key 4) opens
  door, canopy and ramp and K-7 walks a few metres out, sits on a rock and
  gazes around (more at the sky by night). **Get back on** (4 again, or B)
  calls it aboard; the ramp, door and canopy close behind it. The ship can't
  lift off while K-7 is outside.
- Press B (or U for auto-takeoff) to call K-7 back. It finishes its drink,
  walks back aboard, settles into its seat and the ramp closes behind it.

The result screen awards up to three stars for time, landing quality, hull,
fuel and how few autopilot assists you used.

## Flying

- **Hover (ring wings open, F, plus rear engines, R):** ↑ drives the lift
  thrusters hard to climb, ↓ eases them off to descend (the sink rate is
  cushioned near the ground, so holding ↓ settles the ship gently). W/S lean
  forward/back and move that way, A/D roll left/right and slide sideways, Q/E
  turn left/right on the spot (the ring wings tilt against each other). Ring
  wings can't open above 260 m/s.
- **Cruise (wings folded, main exhaust open, T):** ↑/↓ speed the main
  thrusters up or slow them down; W/S nose down/up, A/D roll, Q/E turn. The
  hull generates lift above ~140 m/s. Shift/Ctrl also work as throttle.
- **Thruster power:** the sliders, `[` `]` (lift) and `;` `'` (RCS) set
  thruster power. More power means longer, brighter flames; less power gives
  small, dim ones. J switches lift between automatic and manual.
- **Space:** no lift and no drag. W/S/A/D/Q/E turn the ship, ←/→ and
  Space/C slide it on the RCS thrusters, and Z holds it still.
- **Space speed:** with speed hold on (I), ↑/↓ or the *Space speed* slider
  set a target speed (up to 600 m/s; below 0 backs up at up to 20 m/s). The main jets and the forward
  retro thrusters speed up or brake to hold it, and the RCS cancels sideways
  drift. 0 is all stop. Near ASTRAEA the limit automatically drops to what the
  retro thrusters can still stop in time, down to a slow creep beside the
  hull.
- **Landing:** lower the gear (G) and touch down at under 4 m/s vertical,
  5 m/s horizontal and 12° tilt.
- **On the ground the brakes hold:** the main jets only spool up to a small
  run-up; the GS1000 never taxis or rolls off like a plane. Lift off on the
  ring wings and rear engines (F, R, hold ↑), or press U.
- **Lights:** 1 switches the red (front) and green (back) navigation lights,
  which flash like an aircraft's; 2 switches the 5 white front lights, which
  also light the way ahead.
- **Day and night:** the game starts at midday; the sun sets about 15 minutes
  in, and a full day and night takes about an hour. 3 switches the cycle
  between normal, fast (a full day in about a minute) and paused. The pad beacons and ASTRAEA's lights show up best at night.
- **Canopy and door:** the canopy glass (P) only opens below 25 m/s and closes
  itself above it; the front door (O) works at any speed.
- **Main exhaust:** the 8 rear jets are long plumes, and behind them a glowing
  shooting-star tail stretches with throttle and speed (over 100 m when fast).
- **Sound barrier:** approaching Mach 1 a vapour teardrop forms around the ship
  (round over the nose, pinched behind), flashing at the boom.
- **On the ground:** door (O), canopy (P), boarding ramp (B), side shields (K)
  and console screens (M). The screens show flight, thrust, navigation and
  mission/systems displays.
- **Cameras (V):** chase, orbit (drag to look), drone (slow cinematic shots at several heights; also plays behind the title and pause menus), cabin (watch K-7 fly), cockpit
  (drag the mouse to look around, wheel to zoom, double-click to look ahead),
  pad tower.

The credit in the bottom-right corner opens a card about the game's creator,
Hemant Singh, with a LinkedIn link (set `window.CREDIT_LINKEDIN` in
`index.html`).

## Files

- `index.html`, `styles.css`: page, HUD, menus.
- `js/main.js`: ship systems, flight and space model, mission, autopilots,
  cameras and HUD.
- `js/space.js`: the carrier ASTRAEA, hangar bay, docking and collisions.
- `js/robot.js`: K-7 and its control desk. `js/consoles.js`: the ship's
  console screen displays.
- `js/world.js`: curved planet terrain, sky, home pad, relic sites and their obstacles,
  solid mesas and the ground height used for landing on them.
- `js/camp.js`: K8's summit camp (chairs, campfire, umbrella, cooler, telescope,
  sign, lanterns, K8) and the night's shooting stars. `js/flames.js`: thruster flames.
  `js/audio.js`: procedural engine sound.
- `assets/gs1000.glb`: the ship, with one baked animation clip per control.
  `assets/gs1000_meta.json` holds the clip ranges.
- `vendor/three`: three.js r184 (MIT, see `vendor/three/LICENSE`).

For testing, `window.__gs` exposes the game state plus `advance(seconds)`
(fixed-step simulation) and `renderOnce()`.

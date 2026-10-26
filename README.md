# REBUILT FIELD

A browser-based single-player robotics simulator inspired by the **2026 FIRST Robotics
Competition game, REBUILT presented by Haas**. Drive a swerve robot around a
browser-scale REBUILT field, collect FUEL, score in the HUB, and finish a full match against
the clock or an AI opponent.
 
> **Unofficial fan project.** Not affiliated with FIRST. This is a gameplay approximation,
> not a competition-accurate field or robot development environment.

**Current milestone: v0.12 (in progress) — online multiplayer.** The room layer is in: five-character
room codes, a Supabase Realtime transport that works on the static Vercel deployment, validated
presence and host/guest pairing rules with a dual-ready gate. The host-authoritative match stream
and lobby screens are next; see [Online multiplayer](#online-multiplayer-foundation). Alongside
that, v0.12 adds the match-rules layer: MINOR and MAJOR fouls with cards, the G407 zone rule
applied to every launch, geometric pinning and TOWER-protection calls, and a 3-second post-buzzer
review window before scores are final — see [Penalties and match review](#penalties-and-match-review).

Built on **v0.11 — the visual asset rebuild**. Every field element is modelled to the published
2026 REBUILT dimensions, re-measured from the exported `FE-2026 REBUILT Playing Field.step`
assembly rather than from photographs: 2 in gaffer-tape markings on neutral carpet, a 0.508 m
polycarbonate guardrail, three driver stations per wall, the 16.541 × 8.069 m (651.22 × 317.688 in)
playing surface between the ALLIANCE WALLS and the long guardrails, each HUB centred 143.50 in
off the CENTER LINE (182.11 in from its ALLIANCE WALL, so its alliance-side face is flush with
the ALLIANCE ZONE line) with a 1.065 m opening across flats under a 72 in rim, 44.40 × 73.08 in
fifteen-degree BUMPs with their 0.61 in base lip and flat crest, a 1.668 m TRENCH span with its
50.34 × 22.25 in underpass outboard of each BUMP, the OUTPOST chutes outside the wall, and the
DEPOT bin flat on the carpet against it. All 240 FUEL pieces draw through one instanced mesh, the robots are modular low-poly
models with alliance bumper numerals, and a top-down strategic camera joins the third-person
driving view. Built on v0.10's autonomous period and drum volley. Online multiplayer is in
progress; see [Online multiplayer](#online-multiplayer-foundation) and the [Roadmap](#roadmap).

## Stack

- Vite 8 + React 19 + TypeScript (strict)
- Three.js for rendering
- Rapier 3D (`@dimforge/rapier3d-compat`, WASM inlined) for physics
- Supabase Realtime (public channels) as the online transport
- Vitest for unit and physics-integration tests
- No backend, database, account or paid service required for single player

All simulation work runs client-side. There are no serverless functions for physics, AI or
per-frame work; online rooms connect the two browsers straight to Supabase Realtime, so the
static Vercel deployment needs no API route.

## Getting started

Requirements: Node.js 20.19+ or 22.12+ (developed on Node 24) and npm.

```bash
npm install
npm run dev        # http://localhost:3000
```

Production build and local preview:

```bash
npm run build
npm run preview
```

Quality checks:

```bash
npm run typecheck  # tsc -b, strict
npm run lint       # ESLint
npm test           # Vitest (Node; Rapier WASM runs headless)
```

## Modes

| Mode | Opponent | Target | Purpose |
| --- | --- | --- | --- |
| PRACTICE | None | None | Free run of the full 2:40 lifecycle. Learn the field, intake and shot arcs. |
| CHALLENGE | None | 100 points | Solo scoring run. Beat the ENERGIZED FUEL threshold before the buzzer. |
| AI MATCH | Blue Turret (AI) | Highest score wins | Full 1v1 with active/inactive HUB shifts and end-game climbs. |

The mode, robot and AI difficulty are chosen on the start screen. Changing the mode or robot
rebuilds the simulation once (the field and all 240 FUEL return to their start state); the AI
difficulty can be changed between matches. Local statistics (matches, wins, losses, ties, best
score, best challenge score) are stored in `localStorage` in this browser only.

## Robots

All three are original placeholder configurations, not reproductions of any team's robot.

| Robot | Role | Drive | Top speed | Mass | Hopper | Function |
| --- | --- | --- | --- | --- | --- | --- |
| Turret | TURRET | Swerve | 4.4 m/s | 64 kg | 30 FUEL | Launcher swings ±150° independently of the chassis, so it can shoot while driving; single-barrel feed ≈ 2.9 FUEL/s. |
| Dumper | DUMPER | Swerve | 4.2 m/s | 96 kg | 50 FUEL | Wide drum, no turret, throws four FUEL per drum cycle (≈ 8.9 FUEL/s) and keeps firing while the trigger is held — empties the whole hopper in about six seconds while the swerve modules keep the chassis lined up. |
| Sprinter | CYCLER | Swerve | 5.4 m/s | 46 kg | 15 FUEL | Fastest and most agile, quickest spin-up, ≈ 4.5 FUEL/s; runs dry quickly and gets pushed. |

Those capacities are the 2026 archetypes, not guesses: teams documented ~30 FUEL turret bots
(10011, 900, 5010's single-barrel turret) and ~45–50 FUEL drum/dumper bots (2079, 3255,
1710), with 80–100 only as an aspirational target. The simulator keeps the two extremes and a
small cycler so the trade-off is playable.

All three run swerve, so A / D strafe; Q / E rotate the chassis. Mass is a real Rapier body
property, so the 96 kg Dumper genuinely wins shoving matches against a 46 kg Sprinter. (The
drivetrain controller still models tank drive's lateral grip and turn scrub, so a tank-spec
robot would stay holonomic-free, but the roster is swerve-only.)

Shooter hardware differs too: Turret fires at 10.4 m/s with a 0.62 s spin-up and a 0.34 s feed,
Dumper at 9.1 m/s / 0.85 s spin-up / a 0.45 s drum cycle that throws four FUEL at once, Sprinter
at 10.3 m/s / 0.50 s / 0.22 s. A faster flywheel extends the far edge of the scoring band; the
near edge is set by how far the wheel can be throttled down, so every robot can score right up
against its HUB. Feed rate is the other half of the trade: a dumper can empty 50 FUEL through a
wide drum while a turret places ~3 per second.

## Controls

| Key | Action |
| --- | --- |
| W / S | Drive forward / reverse |
| A / D | Strafe left / right (swerve only) |
| Q / E | Rotate counter-clockwise / clockwise |
| F | Spin the flywheel up and fire (hold) |
| C | Cycle chase / driver-station / onboard cameras |
| R | Reset robot to the red starting line |
| Space | Toggle emergency stop |
| Esc | Pause / resume |
| G | Toggle the 1 m development grid |
| M | Mute / unmute the synthesized arena cues |

The HUD is a broadcast-style scoreboard: alliance scores with AUTO/TELEOP/TOWER/foul splits,
minor and major foul counts with YELLOW/RED card chips, ranking-point progress, the match clock
and period, a proportional match timeline (AUTO / TRANSITION / four SHIFTS / END GAME), HUB
light states, FUEL held and on field, speed, heading, position, climb progress, AI difficulty,
FPS and simulation status. A 3-second field-ready countdown precedes every match, and
`MATCH UNDER REVIEW` replaces the clock during the post-buzzer assessment window.

The telemetry panel also carries live shooter state: flywheel percentage, solved hood angle,
distance to your HUB, the scoring band that the *current* flywheel speed can reach, turret angle
(or `FIXED LAUNCHER`), and an `ON TARGET` / `TURN TO HUB` alignment flag with a range verdict
(`CLOSE RANGE` / `IN RANGE` / `TOO FAR`). The hopper is shown as a fill bar because the big bots
carry 30–50 FUEL.

## Shooting model

Shots are projectiles, not homing darts:

- **Roles.** A turret swings its launcher ±150° so it can shoot while driving; a fixed launcher
  (dumper, cycler) only has a ±0.18 rad hood gimbal, so the chassis must aim. A dumper trades
  that for a 50-FUEL hopper and a four-piece drum dump every 0.45 s (≈ 8.9 FUEL/s) that repeats
  for as long as the trigger is held; a turret carries 30 and fires deliberately, one piece at a
  time.
- **Volley fire.** The drum dumper does not shoot a single file: one drum cycle throws four FUEL
  side by side across the drum, one ball-width apart (±0.26 m), with a small yaw and exit-speed
  spread, so the burst fans out and arrives as a spray. Each piece re-solves its own arc for its
  own speed, so the fan still drops through the opening. A volley costs one flywheel hit and one
  cooldown, and the hopper count is respected (`Math.min(volley, held)`) — a drum with three
  pieces left throws three.
- **Preloads.** Each robot starts with up to 8 FUEL staged in its hopper (the legal maximum).
  The rest is on the field. Holding F at the start of AUTO means you can score immediately.
- **Flywheel spin-up.** Holding F ramps the flywheel to full speed over the robot's
  `shooterSpinUpS` (0.55–0.95 s). Firing a cold wheel is refused, and every shot knocks 16%
  off the wheel, so sustained fire needs a moment to recover.
- **Throttled close shots.** FUEL leaves at `shooterExitSpeedMs` (9.1–10.4 m/s) scaled by
  current flywheel speed. At full speed the steep hood has a minimum range: closer than that,
  the descending ball sails over the opening. The solver feathers the wheel down instead, the
  way a driver lets off the trigger near the HUB, so there is no dead zone in front of it. A
  cold wheel still falls short, so the reachable band shrinks until it is spun up.
- **Lob into the HUB.** The hood solves the *high* arc that arrives at the 1.83 m opening
  descending, because only a descending ball can fall through the 1.06 m hole. The usable band
  runs from just outside the bumper — where the wheel is throttled right down — out to Turret
  8.4 m, Dumper 6.4 m and Sprinter 8.3 m (robot centre to HUB centre); beyond that the required
  arc does not exist and the ball falls short. The band is painted on the carpet around each
  HUB and echoed by the HUD range meter.
- **Drag is in the solution.** FUEL is a light foam ball with real air drag (0.16 s⁻¹ of linear
  damping), which costs roughly a quarter of its speed over a two second lob. The arc is
  integrated with the same step, gravity and damping the physics uses, so the solved shot lands
  on the HUB instead of falling a ball's width short. Measured landing error across the band is
  1–4 cm against a 0.53 m opening radius (`fuel.test.ts`).
- **Aim from the mouth, not the centre.** The launcher exit is 0.18–0.34 m ahead of the chassis
  centre, so the distance is measured from the muzzle; using the centre distance overshoots every
  shot by that offset.
- **Fire lock.** The only lock left is out of range: pull the trigger from beyond the painted
  band and nothing leaves the launcher, the HUD reads `FIRE LOCKED`, and a short toast tells you
  to move in. Close to the HUB the shot is not locked — the wheel throttles down and the ball
  drops through — so holding F through a drive-by keeps firing. The range gate is a simulator
  rule (real robots can fire from anywhere). The *zone* gate is a real rule: G407 only permits a
  launch while the bumpers are at least partly inside the robot's ALLIANCE ZONE. The AI obeys it
  by driving back into its own zone before firing; the player is not locked out, so a shot from
  the neutral zone still leaves the launcher — the HUB's rim glass turns it away at the opening and
  the launch costs a 15-point MAJOR FOUL. A lob arrives at the HUB almost vertically, so no amount
  of rim geometry stops it on its own: the funnel is what rejects it, which is why the middle of
  the field is worth nothing.
- **Lead while driving.** The ball inherits the launcher's velocity, so the turret aims at the HUB
  pulled back along that motion by the ball's *damped* travel time. A turret tracks the HUB in
  world space and therefore only carries the chassis translation; a fixed launcher is bolted on,
  so turning the chassis also sweeps its mouth sideways and that is compensated too. A turret can
  score at full speed and while turning; a fixed launcher needs a steady chassis.
- **Chassis alignment.** The hood can chase the HUB within a ±0.18 rad gimbal, so a fixed
  launcher needs the chassis roughly pointed at its own HUB. The turret has ±150° of travel and
  does not.
- **Real collisions.** FUEL is a CCD-enabled 0.075 m sphere that can be blocked by the HUB rim,
  bumps, trenches and other robots. Scoring is a swept check against the opening plane, so a
  10.4 m/s shot cannot tunnel through it.
- **Pass-through HUB.** A scored piece is not deleted. It keeps falling inside the HUB (visible
  through the opening) while the HUB counts it, then drops out of one of its four neutral-zone
  exits — no upward kick, just a 0.26 m fall onto the carpet — and rolls away from the HUB into
  the neutral zone. A scored burst trickles back onto the field at roughly 7 pieces/s per HUB, so
  the neutral zone refills during the match, as it does at a real event.

## Intake and staging

FUEL is not magnetic — the intake is a front roller with a real mouth:

- **Front only.** A piece is only swallowed when it is in front of the bumper line, within the
  robot's width plus a small funnel, and within reach of the roller. A ball behind or beside the
  chassis is never eaten. Faster driving extends the sweep distance, so a rolling pickup is
  easier than a stationary one.
- **DEPOT piles.** 24 FUEL start in each of the two DEPOTs, laid in one flat 3 × 4 block behind the
  1 in steel barrier. A robot has to drive nose-first into the pile and reach over the barrier.
- **OUTPOST chutes.** 24 FUEL start stacked in each 15° OUTPOST chute at 0.72 m. They drop out
  of the chute mouth onto the carpet beside the OUTPOST and have to be collected from there.
- **Neutral corral.** The remaining pieces sit in a 5.23 m × 1.83 m band across the CENTER LINE,
  staged as one flat rectangular sheet — 12 × 8 per half, evenly spaced and centred on the
  corral (the real field corrals 360–408 pieces there).
- **Preload.** Up to 8 pieces start in each hopper (the legal maximum), regardless of how big
  the hopper is.
- **HUB exits.** Scored FUEL falls out of one of the HUB's four neutral-zone exits, drops the
  last 0.26 m to the carpet and rolls back into play instead of vanishing.

## Cameras

| Preset | View |
| --- | --- |
| CHASE | Third-person driving camera: trails the robot with speed pull-back, velocity lead and FOV widening. |
| STRATEGIC | Top-down overview of the whole 16.54 × 8.07 m field, framed from the aspect ratio so an end is never cropped. |
| ONBOARD | 1.02 m robot's-eye view looking down the field, widening with speed. |
| DRIVER STN | Fixed 1.72 m seat behind the red alliance wall — the view a drive coach has. |

Press C to cycle. The active preset is shown in the HUD. The strategic view is snap-framed on
cycle so it never drifts, and its camera up-axis is laid along the field's long axis so both
alliances read side by side.

## Online multiplayer (foundation)

Online play is built as a **serverless** feature so it keeps working on the static Vercel
deployment: two browsers join a public Supabase Realtime channel named after a five-character
room code and exchange presence and gameplay messages directly. There is no API route, no
database table and no player account.

Shipped so far:

- `src/net/roomCode.ts` — five-character codes from an unambiguous alphabet (no I/L/O/0/1),
  normalised typed input, the `rebuilt:room:CODE` topic and `?room=CODE` share links.
- `src/net/config.ts` — reads `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (or the
  legacy `..._ANON_KEY`), rejects non-project URLs, and refuses secret keys so a service-role
  key can never be bundled into the client.
- `src/net/room.ts` — connects to the room channel, tracks presence keyed by a per-session
  client id, re-validates every peer field because presence payloads are client controlled, and
  exposes `setReady`, `send` and `close`.
- `src/net/pairing.ts` — pure host/guest rules: the host drives red, the guest blue, only the
  host can start, both players must be ready, and a duplicated role raises a conflict instead of
  silently splitting the room.

Not built yet: the host-authoritative match stream and the lobby screens. The intended model is
that the host owns the match — it steps Rapier and broadcasts robot poses, all 240 FUEL
positions and the authoritative clock/score about ten times a second, while the guest sends its
drive input and renders the host's world. That keeps both players looking at the same match
instead of two simulations that drift apart.

### Configuration

Set these in the workspace environment and in the Vercel project's environment variables, then
rebuild — Vite inlines `VITE_*` values at build time:

- `VITE_SUPABASE_URL` — `https://<project>.supabase.co`
- `VITE_SUPABASE_PUBLISHABLE_KEY` — the publishable (or legacy anon) key

Without them the app runs exactly as before; the future lobby will say online play is
unconfigured rather than failing at load.

### Security model

Public Realtime channels are a transport, not an access-control system. A room code keeps rooms
apart, but anyone who can reach the project can subscribe to a public topic and publish to it.
Gameplay messages from a peer are therefore untrusted: no secret key is shipped, peer fields are
re-validated, and scores are not authoritative across clients until the host stream lands.

## The game (REBUILT 2026, simplified)

Rules are based on the official 2026 FRC Game Manual. The simulator is a deliberately
simplified approximation and is **not competition-accurate**.

| Item | Simulator value | Source |
| --- | --- | --- |
| Field | 16.541 m × 8.069 m (651.22 in × 317.688 in) carpet between the ALLIANCE WALLS and the long guardrails; 4.242 m (167.00 in) from each ALLIANCE WALL is the ALLIANCE ZONE line, so the NEUTRAL ZONE is the middle 334.00 in | 2026 Drawings FE-2026, Manual §5.2–5.3 |
| Guardrails | 0.508 m (20 in) clear polycarbonate in aluminium rails on posts, with four 0.965 m (38 in) gates (two per side) | §5.2 |
| HUB | 1.194 m square (47.00 in), walls to 1.273 m (50.12 in), roof deck 1.515 m (59.64 in), funnel rim 1.829 m (72.00 in); scoring hexagon 1.065 m across flats (41.932 in) / 1.230 m across corners (48.42 in), six clear panels, corners on the field's long axis so a panel joint faces the CENTER LINE and the ALLIANCE WALL; four base exits facing the NEUTRAL ZONE. Centre 3.645 m (143.50 in) off the CENTER LINE and 4.626 m (182.11 in) from its ALLIANCE WALL, with its alliance-side face flush with the ALLIANCE ZONE line | GE-26300, §5.4 |
| HUB lights | Four ~1.02 m (40 in) RGB bars on the top angles: alliance color at 100%; pulse 3 s *before* deactivation; white chase in TRANSITION; off when inactive. (That pre-deactivation pulse is a separate rule from the 3 s post-deactivation scoring window in §6.5.) | §5.4 Table 5-3 |
| BUMP | 1.128 m deep (44.40 in) × 1.856 m wide (73.08 in) × 0.165 m crest (6.51 in), 0.0155 m (0.61 in) base lip and 15° alliance-colored HDPE ramps with a flat crest; two per HUB, flanking it at |z| = 1.446 m | GE-26100, §5.5 |
| TRENCH | 1.194 m deep (47.00 in) × 1.668 m wide (65.65 in) × 1.022 m tall (40.25 in); 1.279 m × 0.565 m underpass (50.34 × 22.25 in); one outboard of each BUMP at |z| = 3.284 m | GE-26200, §5.6 |
| DEPOT | 0.686 m × 1.067 m staging bin (27.00 × 42.00 in) flat on the carpet against the ALLIANCE WALL | §5.7 |
| TOWER | 1.194 m deep (47.00 in) × 1.251 m wide (49.25 in) × 1.988 m tall (78.25 in), rungs at 0.686 / 1.143 / 1.6 m (27 / 45 / 63 in) | §5.8 |
| Driver stations | Three per ALLIANCE WALL: a 0.935 m (36.8 in) diamond-plate base under a 1.067 × 1.829 m (42 × 72 in) clear sheet, a top rail, and a 0.152 m (6 in) sponsor panel whose top is 1.090 m (42.9 in) above the carpet. The TOWER is integrated into each wall **between Station 2 and Station 3** (§5.8), so two stations sit on one side of it and one on the other; the OUTPOST fills the other corner. Station 2 carries the match timer | §5.9.1, §5.8 |
| End symmetry | The two ends are the same assembly **turned 180°**, not mirrored: BLUE's tower, outpost and stations are the negation of RED's. Every polycarbonate pane faces the field, so both long guardrails and both alliance walls read the same | FE-2026 |
| OUTPOST | 0.977 m × 1.432 m footprint (38.45 × 56.37 in), 1.985 m tall (78.13 in), 15° chute outside the ALLIANCE WALL | §5.9.2 |
| FUEL | 0.15 m (5.91 in) diameter, 0.215 kg yellow high-density foam sphere | §5.10.1 |
| Staging | 504 official: 24 per DEPOT, 24 per OUTPOST chute, up to 8 preloaded per robot, 360–408 in the 5.23 × 1.83 m (206 × 72 in) neutral corral split by a 2 in centre divider. Simulator: 240 total (24 / 24 / 192 incl. preloads), staged as two 96-piece halves either side of the CENTER LINE | §6.3.4 |
| Match | 20 s AUTO + 10 s TRANSITION + 4×25 s SHIFTS + 30 s END GAME = 2:40 | §6.4 |
| Audio cues | match start, buzzer, three bells, shift “power up”, steam whistle, buzzer | §5.12 Table 5-4 |
| HUB scoring | 1 pt per FUEL in an active HUB; 0 in an inactive HUB, but assessment continues for 3 s after the HUB deactivates (processing window) | §6.5, §6.5.3 |
| Launch rule | G407: a ROBOT may only launch FUEL into its HUB while its BUMPERS are partially or fully inside its ALLIANCE ZONE (MAJOR FOUL). The AI never attempts an illegal launch; the player is allowed to and pays the 15 points. The legal firing band is painted around each HUB | §7.4.2 |
| Penalties | MINOR FOUL 5 points, MAJOR FOUL 15 points, credited to the **opposing** alliance. Ten rules are called, from G403 (AUTO center line) to G420 (TOWER protection); see [Penalties and match review](#penalties-and-match-review) | §6.6 Table 6-6, §7 |
| Post-buzzer review | FUEL still in flight is assessed for 3 s after the buzzer, shown as `MATCH UNDER REVIEW`, before results are final | §6.5 |
| TOWER scoring | 15 AUTO L1; 10/20/30 TELEOP L1/L2/L3 | §6.5.3 |
| Ranking points | ENERGIZED 100 FUEL, SUPERCHARGED 360 FUEL, TRAVERSAL 50 TOWER points (regional/district values) | §6.5.3 Table 6-4 |
| Challenge target | 100 points ≈ the ENERGIZED ranking-point FUEL threshold (simulator benchmark) | §6.5 |

Implemented lifecycle:

0. **FIELD READY** (3 s) — pre-match countdown with the clock parked at 2:40 and both HUBs
   dark, matching the “HUB off = match ready” light state.
1. **AUTO** (0:20) — both HUBs lit, full-brightness alliance light bars. A scripted autonomous
   routine drives both robots: it moves into its HUB band, spends the 8-FUEL preload, then goes
   collecting. Driver input is locked (the HUD reads `AUTO RUN · INPUT LOCKED`) and R-reset is
   disabled so the run cannot be restarted.
2. **TRANSITION** (0:10) — both HUBs lit. A white chase runs around the HUB that will be
   inactive in SHIFT 1, exactly as the field does during the transition shift.
3. **SHIFT 1–4** (4 × 0:25) — the alliance with more AUTO FUEL is inactive for SHIFT 1; the
   active HUB alternates each shift. The lit HUB’s light bar pulses for the last 3 seconds
   before deactivation. Ties choose red deterministically (real FMS chooses at random).
4. **END GAME** (0:30) — both HUBs lit. Dock in your TOWER zone and hold still for 2.5 s
   to score the simulated mid-rung climb (20 pts).
5. **UNDER REVIEW** (3 s) — the buzzer sounds and the clock stops at 0:00, but FUEL still in flight keeps being assessed for three seconds (§6.5), the way the FMS waits before it finalizes a match. The display reads `MATCH UNDER REVIEW` and driver input is frozen.
6. **COMPLETE** — final score with the AUTO/TELEOP/TOWER/penalty breakdown and ranking-point chips, replay or return.

The AI plays to the same rulebook: it only fires with its bumpers inside its own ALLIANCE ZONE
(G407), holds FUEL through an inactive HUB instead of dumping it, keeps its targets on its own
half during AUTO so it never completely crosses the CENTER LINE (G403), spends its preload
first, and leaves for the TOWER late in END GAME only when the climb is worth more than the FUEL
still in the hopper. If it happens to be leaning on an opponent it backs off before the 3-second
G418 pinning limit, and in the final 30 seconds it steers around an opponent parked on its
TOWER rather than drawing a G420 MAJOR FOUL. A blocked robot reverses out and blacklists the
piece it could not reach instead of grinding a wall for the rest of the match.

Simplifications:

- 240 FUEL pieces instead of the ~504 staged at a real event (a browser budget), but the
  staging ratios and positions mirror the field: 24 in each DEPOT, 24 in each OUTPOST chute and
  192 in the neutral corral, 16 of which are preloaded. Scored pieces re-enter through the HUB
  exits; missed pieces respawn in the neutral zone instead of being re-fed by human players.
- The HUB opening is 1.06 m hexagonally; the simulator models it as a square rim of the same
  nominal size so balls can rattle in and out through real Rapier colliders.
- AUTO is one deterministic routine (spend the preload from the starting position, then cycle
  to a partial hopper load and shoot) rather than a team-authored autonomous path with a chosen
  starting position; there is no auto selector yet, and the same routine is used for every robot
  so the trade-off is the chassis, not the script.
- Intake is automatic once a piece is in the front roller mouth; capacity is a robot property
  (15–50). Held pieces are stacked in layers in the open hopper cage and shown as a fill bar.
- Firing uses the **high-arc ballistic solution** described under [Shooting model](#shooting-model).
  A turret can swing ±150°; everything else only has the ±0.18 rad hood gimbal. The FUEL
  remains a real CCD-enabled physics body that can hit the rim, robots or the field.
- The **fire lock** (shots only leave the launcher from inside your HUB's painted band) is a
  simulator rule, and it only refuses out-of-range shots: up close the flywheel throttles down
  so the ball still drops in. REBUILT itself lets a robot shoot from anywhere; the lock exists
  so the band is a rule of the field instead of a suggestion.
- Scoring detection uses the swept segment between two physics frames, so a fast shot cannot
  tunnel through the opening between steps. Balls that fall inside the HUB are recycled.
- Climbing is a stationary dock in the TOWER zone, not a rung-by-rung climbing mechanism.
- Arena audio is synthesized (no FMS recordings): countdown beeps, a rising start cue, buzzer,
  three bells, shift pop, steam whistle and climb chime. Audio can be muted with M.
- Penalties are called from geometry, not by a referee: contact distance and closing speed stand
  in for "initiating contact", and the 3-second pin timer is simulated rather than judged. G415
  (extended component), G416 damage and G417 entanglement are represented only by the high-speed
  ramming check — the simulator cannot model a bent intake or a tipped robot. See
  [Penalties and match review](#penalties-and-match-review) for what *is* implemented.
- Ranking points are computed from the same thresholds the scoreboard uses (100 / 360 FUEL and
  50 TOWER points), but with 240 FUEL staged rather than 504, SUPERCHARGED is reachable only in
  principle.
- No human players, human FUEL feeding, AMP or co-opertition.

## Penalties and match review

The scorekeeper tracks the 2026 penalty types rather than a single "foul" bucket. A **MINOR
FOUL** is worth **5 points** and a **MAJOR FOUL** is worth **15 points**, and every penalty point
is credited to the **opposing** alliance's MATCH total (§6.6, Table 6-6). Fouls are reported
beside the FUEL and TOWER components, never inside them, which is how FRC-Events splits "Fouls
Committed" from "Foul Points".

| Rule | What is called | Penalty |
| --- | --- | --- |
| G403 | A robot completely crosses the CENTER LINE with its bumpers during AUTO | MAJOR FOUL, plus another MAJOR FOUL for each contact with an opponent while across |
| G405 | FUEL driven out of the playing field | MINOR FOUL; repeated instances escalate to a MAJOR FOUL |
| G407 | Launching FUEL into your HUB while wholly outside your ALLIANCE ZONE | MAJOR FOUL (the FUEL still counts, so the shot is a net loss) |
| G418 | Preventing an opponent from moving by contact for more than 3 s | MINOR FOUL, then a MAJOR FOUL for every further 3 s |
| G420 | Contacting an opponent robot that is on its TOWER in the final 30 s | MAJOR FOUL |
| G416 | Deliberate high-speed ramming | MAJOR FOUL plus a YELLOW CARD |

Cards follow the event rules: a YELLOW CARD is a warning that carries forward, and a second
yellow in the same match becomes a **RED CARD**. Cards are recorded and shown next to the alliance
on the scoreboard and results screen. The simulator does not apply a RED CARD's disqualification
(0 MATCH points) — that is a tournament decision, not a match mechanic.

After the buzzer the match does not end instantly. FUEL that is already in flight is assessed for
**3 seconds** (§6.5), which is why a shot released at 0:00 can still score; the clock stops, the
HUD shows `MATCH UNDER REVIEW`, and the results screen appears once that window closes. TOWER
points are part of the same assessment.

Ranking points are displayed using the regional/district thresholds from Table 6-4:
**ENERGIZED** at 100 FUEL in active HUBs, **SUPERCHARGED** at 360 FUEL and **TRAVERSAL** at 50
TOWER points, alongside 3 RPs for a win and 1 for a tie.

The player is never locked out of an illegal action — a real robot can always shoot from the
neutral zone. What the simulator does instead is enforce the consequence: the launch happens, the
FUEL can still score, and the 15 penalty points go to the opponent with a `MAJOR FOUL` banner.
The AI, which is meant to be a clean opponent, will not commit a foul at all: it drives back into
its own ALLIANCE ZONE before firing, never completely crosses the CENTER LINE in AUTO, backs off
instead of pinning, and gives a TOWER-protected robot room in the last 30 seconds.

## AI opponent

Blue Turret is a deterministic, rule-based bot driving the same Turret archetype as the player.
It never writes positions or velocities; every decision ends in a drivetrain command.

- **Sense → decide → drive.** High-level decisions run at 2–8 Hz depending on difficulty;
  steering is recomputed every 1/60 s fixed step. All tuning lives in `AI_TUNING`.
- **States:** `collect` (nearest FUEL inside the search radius), `score` (drive to a firing spot
  ~4.2 m out, align, fire), `climb` (leave for the TOWER with a difficulty-dependent time left
  in END GAME), `roam` (no FUEL in range or own HUB inactive), `recover` (reverse out after 1.1 s
  without progress).
- **Turret:** the launcher tracks the HUB while the chassis settles, so the bot can fire from
  inside the 3.6–8.2 m band even when its heading is a little off.
- **Hub awareness:** it will not waste FUEL on an inactive HUB; it keeps collecting or waits.
- **Local avoidance:** steering blends away from HUB/TOWER radii and other robots on top of
  Rapier collisions.
- **Determinism:** no randomness and no LLM calls; identical inputs give identical decisions.
- **Difficulty** changes only reaction time, speed and turn scale, aim tolerance, fire delay,
  search radius and climb lead — never physics or scoring rules.

| Difficulty | Decision interval | Speed | Aim tolerance | Fire delay | Climb lead |
| --- | --- | --- | --- | --- | --- |
| EASY | 0.50 s | 60 % | 0.32 rad | 1.10 s | 14 s |
| NORMAL | 0.25 s | 82 % | 0.19 rad | 0.60 s | 19 s |
| HARD | 0.12 s | 100 % | 0.10 rad | 0.25 s | 23 s |

The difficulty is picked on the start screen for AI matches. The same controller drives every
AI unit, so adding alliance partners is a data change.

## Architecture

```
src/
  App.tsx                 React shell, mode/robot selection, simulation lifecycle
  ui/                     HUD, start/pause/results screens (React, 10 Hz snapshots)
  sim/
    Simulation.ts         Fixed-step loop, match integration, countdown, camera, snapshot bus
    presentation.ts       HUB light rules, match timeline and score breakdown helpers
    config.ts             Field/physics/camera constants, SI units
    field.ts              Arena shell, stands, field elements, HUB lights and colliders
    robot.ts              Robot entity: rigid body + controller + animated visual model
    robotMesh.ts          Swerve/tank modules, hopper, intake and flywheel geometry
    drivetrain.ts         Acceleration-limited holonomic drive + yaw servo + tank grip
    ballistics.ts         Shared lob solution and scoring-band maths
    fuel.ts               FUEL staging, intake, launch, swept hub scoring, instanced render batch
    ai.ts                 Deterministic opponent state machine and difficulty tuning
    input.ts              Keyboard state and edge-triggered actions
    scene.ts              Renderer, tone mapping, shadows, lights, disposal
  game/
    match.ts              Match lifecycle, clock, HUB shifts, scoring, fouls, outcome
    penalties.ts          Foul catalogue, penalty values and the per-alliance ledger
    types.ts              Season-agnostic game definition schema
    rebuilt.ts            REBUILT 2026 data (field, pieces, timing, scoring)
  robots/specs.ts         Three robot configurations plus the AI spec
  net/
    roomCode.ts           Room codes, realtime topic and ?room= share links
    config.ts             Supabase project/key validation from Vite env
    room.ts               Realtime room: presence roster, ready state, broadcast
    pairing.ts            Host/guest slot and readiness rules (pure)
  lib/
    format.ts             Clock/heading/speed formatting
    stats.ts              Local career statistics (localStorage, guarded)
    audio.ts              Synthesized match cues (WebAudio, no assets)
```

Key design decisions:

- **Fixed-step physics** at 1/60 s with bounded sub-steps, decoupled from rendering.
- **Three separated layers:** visual mesh, Rapier rigid body, drivetrain controller.
- **No position writes during driving.** Force-limited impulses track a velocity target;
  boundaries, robots and FUEL are resolved by Rapier. Reset and piece respawn are the only
  explicit teleports.
- **Traction model.** Chassis ground friction is suppressed with a Min combine rule; wheel
  traction is represented by the controller's acceleration limit. This avoids carpet friction
  scrubbing the chassis and fighting the motors. Tank drive adds a lateral grip term and turn
  scrub; releasing the sticks coasts at 55% of motor authority instead of stopping dead.
- **Visuals follow the physics, not the other way round.** Swerve modules steer toward the
  local velocity vector, wheels spin from measured speed, the chassis rolls under lateral load,
  and the HUD consumes 10 Hz snapshots.
- **Rules are data.** Match timing, HUB values, tower values, FUEL count and spawn zones live
  in `GameDefinition`; the lifecycle controller reads them rather than hardcoding REBUILT.
- **FUEL is a swept projectile.** Rapier CCD plus a frame-to-frame segment test through the
  HUB opening prevent fast shots from tunnelling; missed pieces that land inside are recycled.
- **HUB lights are a rule, not decoration.** `presentation.ts` derives active, 3-second warning,
  transition chase and off states from the match clock, and the field renders what it returns.
- **React never runs per frame.** Snapshots are published at 10 Hz; rendering happens outside
  React.
- **FUEL is one instanced draw.** All 240 pieces share a single `InstancedMesh` with a stable
  slot per ball: field, shot and processing pieces copy their body transform into the instance
  buffer once per frame, unused slots are parked off-stage, and held pieces are composed with
  the robot's hopper matrix so a full cage still looks full.
- **Selection rebuilds once.** Robot and mode changes recreate the world from the same seed,
  which keeps match state unambiguous and costs one load on the start screen.
- **Bounded simulation.** One player, at most one AI, 240 FUEL and sleeping ball bodies. AI
  decisions are rate-limited per difficulty and steering allocates nothing per step.

## Deployment

The app is a static Vite build, deployable on Vercel with no functions:

1. Import the repository into Vercel.
2. Framework preset: Vite. Build command: `npm run build`. Output: `dist`. Root directory: the
   repository root.
3. Deploy. Pushes to `main` trigger a new production deployment.

`vercel.json` pins the build and SPA routing. No environment variables are required.

## Assets and licensing

All robot and field geometry is **original procedural geometry** created in code for this
project. No CAD, STEP files, photographs, textures, logos, team names, or other assets from FRC
teams are included. Team 2910 ("Jack in the Bot") and Team 254 (The Cheesy Poofs) are not
affiliated with this project; their robots are not reproduced here.

- **Field.** Layout and element dimensions were rebuilt from the published 2026 REBUILT
  dimensions and the field dimension drawings, and re-measured from the exported field CAD
  (see [Research sources](#research-sources)), but every mesh is generated from boxes,
  cylinders, wedges and extrusions. Where the manual pins a detail down it is modelled — the
  clear six-panel HUB funnel, the four base FUEL exits, the 40 in HUB light bars, the
  alliance-colored two-ramp BUMPs, the TOWER's 1¼ in pipe rungs, the 38 in guardrail gates and
  the sponsor panel and match timer on the driver stations. Hardware the published dimensions do
  not pin down — bracket detail, cable runs, gate stationing — is deliberately omitted rather
  than guessed from team CAD.
- **FUEL.** A single 240-instance sphere batch; one geometry and one shared material, with a
  faint self-lit tint on the yellow foam so it stays visible in shade.
- **Robots.** Modular low-poly models built per archetype. The white bumper numerals (254, 973,
  604) are fictional placeholders drawn at runtime onto a canvas texture, not any real team's
  number. Bumper color, three numeral faces and the LED rails carry the alliance identity.
- **No generated images.** The loading screen, menu, HUD and arena backdrop are CSS, inline SVG
  and procedural three.js geometry, so there is no image asset to license or attribute.

Third-party software licenses:

- Three.js — MIT
- Rapier — Apache-2.0
- React — MIT
- Vite — MIT
- Supabase JS — MIT

Any future robot model must have a verified license and attribution before inclusion. When no
suitable licensed model exists, the simulator keeps an original placeholder and labels it.

## Research sources

The arena dimensions, field markings, HUB light rules, FUEL staging and match presentation were
checked against the 2026 REBUILT references below. They are readable community transcriptions of
the official Game Manual; FIRST’s current manual and Team Updates remain authoritative.

- [2026 Game Manual §5 — ARENA](https://www.frcmanual.com/2026/arena): field and GUARDRAIL
dimensions, HUB opening and HUB lighting table, BUMP/TRENCH/DEPOT/TOWER/OUTPOST dimensions,
FUEL staging, AprilTags and the FMS audio-cue table.
- [Official 2026 field dimension drawings (PDF)](https://firstfrc.blob.core.windows.net/frc2026/FieldAssets/2026-field-dimension-dwgs.pdf)
and [2026 Game Manual PDF](https://firstfrc.blob.core.windows.net/frc2026/Manual/2026GameManual.pdf):
the dimensioned field geometry used for the v0.11 rebuild.
- [2026 Game Manual §6 — Game Details](https://www.frcmanual.com/2026/game-details): AUTO,
TRANSITION and SHIFT timing, HUB activity, FUEL and TOWER scoring.
- [2026 Game Manual — Robot Construction Rules (R411–R412)](https://www.frcmanual.com/2026/robot-construction-rules-(r)):
bumper covers, the white numeral size and the three-location rule used for the robot models.
- [FIRST carpet-sales post](https://community.firstinspires.org/team-carpet-sales): the Neyland
II / Profusion 20 low-pile carpet behind the neutral-gray floor color.
- [FIRST Playing Field resources](https://www.firstinspires.org/resources/library/frc/playing-field):
official field drawings, CAD/STEP models and field tour videos.
- [FIRST 2026 scoreboard and stream graphics](https://community.firstinspires.org/2026-scoreboard-and-live-stream-graphics):
what the audience display shows (match preview, active-HUB indicator, shift progress, results).
- [FIRST Fuel Counter Update](https://community.firstinspires.org/2026-fuel-counter-update): HUB
processing time, FUEL returns into the field and the removal of the deflector plates.

### Comparable simulators

These were reviewed for presentation and mechanics, not copied:

- [FRS season pages](https://frsim.com/) and the [developer's feature
  overview](https://www.chiefdelphi.com/t/a-new-age-of-frc-sims-introducing-first-robotics-sim-unofficial/524544):
  robot-specific models with stat bars, selectable driver-station cameras, ballistic game-piece
  shots, accurate match timing and results breakdowns. The turret/driver-station/onboard cameras,
  role-based robots and torn-down score screen follow that direction.
- [FRC2026sim.com](https://www.frc2026sim.com/): a configurable strategy model with hopper
  capacity, intake/shooting rates, accuracy and robot roles — the clearest support for treating
  capacity and feed rate as robot-defining stats.
- [REBUILD Simulator](https://rebuildsim.com/): browser multiplayer REBUILT driving game with a
  roster of modeled team robots.
- [xRC Simulator](https://xrcsimulator.org/rebuilt-released/) and
  [MoSim](https://mosimulator.com/): downloadable REBUILT sims used for the match-flow and HUB
  presentation comparison.

### Robot capacity sources

- [Team 900 build blog](https://www.chiefdelphi.com/t/frc-900-the-zebracorns-2026-build-blog-open-alliance/511177):
  ~30 FUEL turret design.
- [Team 2079 build thread](https://www.chiefdelphi.com/t/frc-2079-alarm-robotics-2026-rebuilt-build-thread/509762):
  ~50 FUEL drum/dumper, ~8 FUEL/s.
- [Team 3255 build thread](https://www.chiefdelphi.com/t/frc-3255-supernurds-2026-build-thread/510269?page=5):
  ~40–50 FUEL.
- [Team 1710 build thread](https://www.chiefdelphi.com/t/frc-team-1710-2026-build-thread-open-alliance/507939?page=4):
  ~45 FUEL, up to 60 with a net.
- [Max FUEL capacity discussion](https://www.chiefdelphi.com/t/max-fuel-that-a-robot-can-hold/510736)
  and [Turret vs Big dumper](https://www.chiefdelphi.com/t/turret-vs-big-dumper/516220): the
  30–60 range and the volume-vs-flexibility trade-off.

## Testing performed (v0.12)

- `npm run typecheck` — passed.
- `npm run lint` — passed.
- `npm test` — **130 tests passed**:
  - formatting helpers;
  - Rapier drivetrain acceleration, top speed, braking, coasting, strafe, yaw limit, wall
    collision and tank no-strafe behaviour;
  - match phases, HUB alternation, inactive-hub scoring, tower awards and win/loss/tie;
  - the new presentation rules: match timeline, Shift 1 schedule, HUB light states (active,
    3-second warning, transition chase, off), timeline progress and AUTO/TELEOP score split;
  - FUEL intake, staged spawning, ballistic hub scoring and inactive-hub recycling using the
    real field colliders, plus the staging rules (spawn-zone totals equal the piece count, two
    layered DEPOT piles, two elevated OUTPOST chutes, preload capped by capacity) and the
    staged layout (240 pieces, all inside the field, 24 chute pieces above the carpet, the
    neutral band holding at least 192);
  - the ballistics module: descending high-arc solutions inside the 80° hood, the close-range
    throttle that keeps the near edge of the band open, the out-of-range verdict, band
    bracketing, drag-corrected arcs that land on the requested distance, the lead travel being
    shorter than flight time, and the faster-flywheel case;
  - shot accuracy end to end: four on-field firing spots across the whole turret band (3.4–7 m)
    each drop the ball within 12 cm of the HUB centre, and a shot fired while sliding at 2.5 m/s
    and spinning at 2.5 rad/s still lands inside the opening;
  - the shooting model: a cold flywheel refuses to fire, spin-up reaches `shooterReady`, the
    solved arc is a descending lob inside the 80° hood limit, distance and scoring band are
    reported to the HUD, and facing away from the HUB is correctly flagged as unaligned;
  - the turret: a chassis pointing 90° away still reports aligned and tracks the HUB with the
    launcher while the HUB sits inside its travel;
  - the HUB pass-through: a scored piece stays visible while it falls into the HUB, then drops
    out of an exit at 0.34 m, rolls away from the HUB and restores the field count;
  - the fire lock: an out-of-range shot is refused with the piece still in the hopper, a close
    shot is throttled and still fires, inside the band launches, and `insideShootingBand` agrees
    with the solved zone;
  - the roster archetypes: Turret 30 / Dumper 50 / Sprinter 15, turret vs fixed launcher and the
    dumper's higher feed rate (`volley / shotIntervalS`), plus a 50-FUEL hopper filling to
    capacity and never beyond;
  - the drum volley: one trigger empties four FUEL from the hopper and scores all four, the
    launcher is on cooldown afterwards, and a single-barrel launcher still fires one piece;
  - AI collection/scoring states, stuck recovery, end-game climb decision, difficulty switching
    and refusal to shoot at an inactive HUB;
  - the autonomous period: an auto brain spends held FUEL before it goes collecting, the same
    brain outside AUTO still collects first, and an empty auto brain collects instead of
    pretending to score;
  - a headless 20-second AUTO wired like the simulation, for all three archetypes: each routine
    pulls the trigger and puts points on the board (a dumper fires four-piece volleys), which is
    the regression that used to leave a dumper parked with a full hopper;
  - the HUB in match mode, wired exactly like the simulation: a piece scored in AUTO awards a
    point and an AUTO FUEL count, a piece scored into an inactive HUB awards nothing (and is
    still fed back into play), the active HUB flips every shift with a 3-second warning, and
    END GAME lights both;
  - server-rendered HUD, start, results, pause and loading screens (scoreboard test IDs, countdown,
    warning lamp, match-flow explainer, role badge/turret readout, AUTO/TELEOP/TOWER breakdown,
    the `AUTO RUN · INPUT LOCKED` badge, the `VOLLEY 4` readout and every camera chip);
  - the rebuilt visual assets, headlessly: the field constructs over 120 meshes, every FUEL slot
    renders above the carpet at full scale through one `InstancedMesh`, and eight held pieces
    appear in the hopper after a preload;
  - the field geometry against the drawings: the 604.20 x 317.688 in playing surface, each HUB
    centre 158.60 in from its ALLIANCE WALL, the BUMP's 44.40 x 73.00 in footprint with its 6.56 in
    crest, 0.61 in lip and a 15° ramp, the TRENCH's 65.65 in span with a 50.34 x 22.25 in underpass
    between the BUMP and the guardrail;
  - the penalty layer: MINOR/MAJOR values, points credited to the opponent, foul tallies and card
    accumulation, the ledger cleared on reset, and the 3-second review window still assessing FUEL
    after the buzzer;
  - rule compliance in the opponent brain: no launch until the bumpers are a full chassis length
    inside the ALLIANCE ZONE, AUTO roaming that stays off the CENTER LINE, backing away from a
    stationary opponent instead of pinning it, and a keep-out around an opponent parked on its
    TOWER in END GAME;
  - the online foundation: room codes (alphabet, normalisation, topic and share links), Supabase
    config validation (project URL, publishable/anon fallback, secret-key rejection) and the
    host/guest pairing rules (slots, dual readiness, start authority, duplicate-role conflicts).

A browser smoke test was not re-run in the environment used for v0.12. The arena geometry, FUEL
instance buffer and robot meshes are exercised in Node without WebGL (the assets test above), and
`freebuff-preview` serves the page, but the lighting rig, shadows, bumper numerals and the
strategic camera framing should still be spot-checked in a GPU-backed browser before release.

The online transport has **not** been exercised against a live Supabase project: no keys are
configured in this workspace, so `connectRoom` is covered by types, validation unit tests and
review only. Joining a room from two browsers is the first thing to check once the two `VITE_`
keys are set.

### Performance note

The headless test environment uses SwiftShader (CPU rendering) and reports ~10–14 FPS at
1280×800; this is **not** representative of a GPU-backed browser. The 60 FPS target has not
been verified on real hardware. Physically the scene is small (one or two robots, 240 sphere
bodies, static field), so rendering is expected to be the limiting factor.

## Known limitations (v0.10)

- One AI opponent on the Turret spec; no defensive play, passing or alliance-level strategy,
  and no robot-to-robot coordination.
- Fouls are detected geometrically, not judged: pinning is a distance-and-speed timer rather than
  a referee's call, and G415 extended-component contact, G416 damage and G417 entanglement have no
  mechanical model. A ram is called from closing speed alone, and there is no disabled robot or
  replay review.
- Penalty points and cards exist for a single match; there is no event-level card carry-over
  between matches, no qualification ranking and no playoff alliance logic.
- The turret has no slew-rate limit: it snaps to the solved heading instantly, and the visual
  bearing only eases at 12 s⁻¹. Real bearings took a fraction of a second to swing 150°.
- The AI drives to a fixed firing spot and uses simple steering avoidance rather than a full
  path planner; it does not exploit the turret's full ±150° travel.
- Hopper capacities are fixed per archetype (15/30/50); real robots used expandable hoppers and
  nets that varied from match to match.
- Robot selection swaps configuration only; there is no CAD-style builder and no licensed team
  robot model.
- The shooter models a fixed exit speed, a spinning flywheel and a pitching hood. Real turret
  teams mapped distance to *both* hood angle and RPM (a 7-entry table in 4481's build thread,
  RPM interpolation in 9496's log); here only the hood varies with distance, so the exit speed
  is a constant per robot and the near edge of the band is fixed by the 80° hood limit. Ball
  compression, hood friction, spin decay and rim rattle are not simulated, and air drag is
  linearised (0.16 s⁻¹, equivalent to Cd ≈ 0.31 at launch) rather than quadratic. The HUB
  opening is approximated by a square rim with the same nominal 1.06 m span.
- FUEL does not jam or stack realistically inside the hopper: held pieces are arranged in a
  fixed grid so the count stays readable.
- The FUEL count is scaled from 504 to 240 for browser performance. Staging positions, DEPOT
  and chute piles and the neutral corral match the manual, but the density is lower.
- Balls that leave the field are respawned in the neutral zone; there is no human-player
  re-feeding through the OUTPOST, and the OUTPOST CORRAL is decorative.
- Bumpers/chassis are simplified to one cuboid collider; the detailed robot mesh is visual only,
  and bumper numerals are fictional placeholders rather than a real team identity.
- Arena geometry is dimensioned from the published field drawings but is still an original
  stylized interpretation: no official CAD or textures, static stands instead of an animated
  crowd, art-directed lighting rather than a measured venue rig, and no referee/FMS electronics.
  Element finish choices the manual does not pin down (HUB shell, TRENCH panels) are neutral.
- The strategic camera frames the whole field at once, so robots are small in that view; there is
  no free orbit, zoom or picture-in-picture. The chase camera can still pass through the alliance
  wall when reversing near a wall.
- Statistics are local to one browser; there is no account, leaderboard or cloud sync.
- Only the REBUILT game is configured; adding another season requires a new `GameDefinition`
  and a matching scoring-rule implementation in the lifecycle controller.
- Rapier's inlined WASM makes the initial JS bundle large (~1.9 MB gzipped); it is a static,
  cacheable asset. Shadow maps add GPU cost, so low-end devices may need a quality toggle.
- Arena audio is synthesized and only approximates the FMS cue character; there is no input
  remapping yet.

## Roadmap

- **v0.1** ✅ Playable robot, field and camera.
- **v0.2** ✅ FUEL, HUB scoring and the full match lifecycle.
- **v0.3** ✅ Deterministic AI opponent with difficulty levels.
- **v0.4** ✅ Three selectable robots with distinct drivetrains, mass and hopper capacities.
- **v0.5** ✅ Practice, scoring challenge, AI match, and local career statistics.
- **v0.6** ✅ Detailed arena and robot presentation, HUB light rules, improved handling and
  FUEL physics, match countdown/cues, broadcast HUD and score breakdowns.
- **v0.7** ✅ Flywheel spin-up with physical lob shots, painted scoring bands and range/aim
  feedback, real staging (DEPOT piles, OUTPOST chutes, neutral corral), front-roller intake,
  match preloads, chase / driver-station / onboard cameras and an animated shooter hood.
- **v0.8** ✅ Turret / dumper / cycler archetypes with 30 / 50 / 15 FUEL hoppers and independent
  turret aiming, pass-through HUB that returns scored FUEL through its exits, and role-aware HUD
  and selection screens.
- **v0.8.1** ✅ Drag-corrected shot solution, muzzle-referenced aiming, damped flight-time lead
  for moving and turning robots (fixed launchers compensate their own sweep), and a tightened
  scoring plane so a shot counts as it drops through the opening.
- **v0.9** ✅ Fire lock: the launcher only fires from inside your HUB's painted band, with HUD and
  toast feedback. Scored FUEL now visibly falls into the HUB and drops back out of an exit onto
  the field instead of popping in.
- **v0.10** ✅ A real autonomous period (scripted routine for both robots, driver input locked,
  handoff at TRANSITION) and a four-piece dumper volley with a fanned spread, plus a match-mode
  HUB test suite that proves scoring, inactive-HUB refusal and the shift light schedule.
- **v0.11** ✅ Visual asset rebuild against the published field dimensions: accurate HUB, TOWER,
  OUTPOST, DEPOT, BUMP, TRENCH and guardrail geometry, taped carpet markings, driver stations,
  one instanced draw for all FUEL, modular robot models with alliance bumper numerals, a
  competition lighting rig and a top-down strategic camera.
- **v0.12** 🚧 Online multiplayer. Room codes, the Supabase Realtime transport, validated presence
  and host/guest pairing rules are in. The host-authoritative match stream, lobby screens and
  remote input are next.
- **Multiplayer** after single-player is stable; architecture proposal only, not implemented.

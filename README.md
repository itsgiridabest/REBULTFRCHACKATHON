# REBUILT FIELD

A browser-based single-player robotics simulator inspired by the **2026 FIRST Robotics
Competition game, REBUILT presented by Haas**. Drive a swerve or tank robot around a
browser-scale REBUILT field, collect FUEL, score in the HUB, and finish a full match against
the clock or an AI opponent.
 
> **Unofficial fan project.** Not affiliated with FIRST. This is a gameplay approximation,
> not a competition-accurate field or robot development environment.

**Current milestone: v0.5 — robot selection, practice and challenge modes.** Multiplayer is
not implemented; see [Roadmap](#roadmap).

## Stack

- Vite 8 + React 19 + TypeScript (strict)
- Three.js for rendering
- Rapier 3D (`@dimforge/rapier3d-compat`, WASM inlined) for physics
- Vitest for unit and physics-integration tests
- No backend, database, account or paid service required

All simulation work runs client-side. There are no serverless functions for physics, AI or
per-frame work.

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
| CHALLENGE | None | 30 points | Solo scoring run. Beat the target before the buzzer. |
| AI MATCH | Blue Vector (AI) | Highest score wins | Full 1v1 with active/inactive HUB shifts and end-game climbs. |

The mode, robot and AI difficulty are chosen on the start screen. Changing the mode or robot
rebuilds the simulation once (the field and all 72 FUEL return to their start state); the AI
difficulty can be changed between matches. Local statistics (matches, wins, losses, ties, best
score, best challenge score) are stored in `localStorage` in this browser only.

## Robots

All three are original placeholder configurations, not reproductions of any team's robot.

| Robot | Drive | Top speed | Accel | Mass | Hopper | Trade-off |
| --- | --- | --- | --- | --- | --- | --- |
| Vector | Swerve | 4.6 m/s | 7.0 m/s² | 60 kg | 8 FUEL | Balanced; the AI also uses these limits. |
| Bulwark | Tank | 3.9 m/s | 5.4 m/s² | 92 kg | 10 FUEL | No strafing, slow to turn, hard to push, big hopper. |
| Sparrow | Swerve | 5.4 m/s | 9.0 m/s² | 46 kg | 5 FUEL | Fastest and most agile, small hopper, easily pushed. |

Tank drive ignores strafe input (A / D do nothing); Q / E still rotate the chassis. Mass is a
real Rapier body property, so a heavy Bulwark genuinely wins shoving matches against a Sparrow.

## Controls

| Key | Action |
| --- | --- |
| W / S | Drive forward / reverse |
| A / D | Strafe left / right (swerve only) |
| Q / E | Rotate counter-clockwise / clockwise |
| F | Launch held FUEL (hold to keep firing) |
| R | Reset robot to the red starting line |
| Space | Toggle emergency stop |
| Esc | Pause / resume |
| G | Toggle the 1 m development grid |

The HUD shows the mode, match clock, period (AUTO / TRANSITION / SHIFT 1–4 / END GAME), scores,
active/inactive HUB lights, FUEL held, FUEL scored, speed, heading, position, climb progress,
robot, AI difficulty, FPS and simulation status.

## The game (REBUILT 2026, simplified)

Rules are based on the official 2026 FRC Game Manual. The simulator is a deliberately
simplified approximation and is **not competition-accurate**.

| Item | Simulator value | Source |
| --- | --- | --- |
| Field | 16.54 m × 8.07 m (651.2 in × 317.7 in) | 2026 Manual §5.2 |
| HUB | 1.19 m square, 1.83 m opening height, 1.06 m opening | §5.4 |
| BUMP | 1.128 m deep × 1.854 m wide × 0.165 m tall | §5.5 |
| TOWER | 1.143 m × 1.251 m × 1.988 m, rungs at 0.686 / 1.143 / 1.6 m | §5.8 |
| FUEL | 0.15 m diameter, 0.215 kg | §5.10.1 |
| Match | 20 s AUTO + 10 s TRANSITION + 4×25 s SHIFTS + 30 s END GAME = 2:40 | §6.4 |
| HUB scoring | 1 pt per FUEL in an active HUB; 0 in an inactive HUB | §6.5.3 |
| TOWER scoring | 15 AUTO L1; 10/20/30 TELEOP L1/L2/L3 | §6.5.3 |
| Challenge target | 30 points (simulator benchmark, not an official rule) | — |

Implemented lifecycle:

1. **AUTO** (0:20) — both HUBs active, player can drive and score, level-1 climb docking.
2. **TRANSITION** (0:10) — both HUBs active.
3. **SHIFT 1–4** (4 × 0:25) — the alliance with more AUTO FUEL is inactive for SHIFT 1; the
   active HUB alternates each shift. Ties choose red deterministically (real FMS chooses at random).
4. **END GAME** (0:30) — both HUBs active. Dock in your TOWER zone and hold still for 2.5 s
   to score the simulated mid-rung climb (20 pts).
5. **COMPLETE** — final score and results screen; replay or return to the menu.

Simplifications:

- 72 FUEL pieces instead of the ~504 staged at a real event; scored pieces are recycled into
  the neutral zone instead of being re-fed by human players.
- The player may drive during AUTO (real rules prohibit driver input during AUTO).
- FUEL intake is automatic on contact; capacity depends on the selected robot (5–10). Held
  pieces are visible in the hopper.
- Firing uses a **shot solution**: if the robot is facing its own HUB within 8.5 m, the launch
  velocity is computed as a ballistic arc into the top opening. Otherwise it fires straight
  ahead with a fixed arc. The FUEL remains a real physics body that can hit the rim, robots
  or the field.
- Climbing is a stationary dock in the tower zone, not a rung-by-rung climbing mechanism.
- No penalties, human players, outposts/chutes, AMP, co-opertition or ranking points.

## AI opponent

Blue Vector is a deterministic, rule-based bot driving the same balanced Vector robot as the
player. It never writes positions or velocities; every decision ends in a drivetrain command.

- **Sense → decide → drive.** High-level decisions run at 2–8 Hz depending on difficulty;
  steering is recomputed every 1/60 s fixed step. All tuning lives in `AI_TUNING`.
- **States:** `collect` (nearest FUEL inside the search radius), `score` (drive to a firing spot,
  align, fire), `climb` (leave for the TOWER with a difficulty-dependent time left in END GAME),
  `roam` (no FUEL in range or own HUB inactive), `recover` (reverse out after 1.1 s without
  progress).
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
    Simulation.ts         Fixed-step loop, match integration, camera, snapshot bus
    config.ts             Field/physics/camera constants, SI units
    field.ts              Field meshes, markings, HUB geometry and static colliders
    robot.ts              Robot entity: rigid body + controller + visual model
    robotMesh.ts          Original low-poly placeholder robot geometry
    drivetrain.ts         Acceleration-limited holonomic drive + yaw servo
    fuel.ts               FUEL spawning, pickups, launch solution, hub detection
    ai.ts                 Deterministic opponent state machine and difficulty tuning
    input.ts              Keyboard state and edge-triggered actions
    scene.ts              Renderer, scene, camera, lights, disposal
  game/
    match.ts              Match lifecycle, clock, HUB shifts, scoring, outcome
    types.ts              Season-agnostic game definition schema
    rebuilt.ts            REBUILT 2026 data (field, pieces, timing, scoring)
  robots/specs.ts         Three robot configurations plus the AI spec
  lib/
    format.ts             Clock/heading/speed formatting
    stats.ts              Local career statistics (localStorage, guarded)
```

Key design decisions:

- **Fixed-step physics** at 1/60 s with bounded sub-steps, decoupled from rendering.
- **Three separated layers:** visual mesh, Rapier rigid body, drivetrain controller.
- **No position writes during driving.** Force-limited impulses track a velocity target;
  boundaries, robots and FUEL are resolved by Rapier. Reset and piece respawn are the only
  explicit teleports.
- **Traction model.** Chassis ground friction is suppressed with a Min combine rule; wheel
  traction is represented by the controller's acceleration limit. This avoids carpet friction
  scrubbing the chassis and fighting the motors.
- **Rules are data.** Match timing, HUB values, tower values, FUEL count and spawn zones live
  in `GameDefinition`; the lifecycle controller reads them rather than hardcoding REBUILT.
- **React never runs per frame.** Snapshots are published at 10 Hz; rendering happens outside
  React. FUEL meshes use one shared geometry and material.
- **Selection rebuilds once.** Robot and mode changes recreate the world from the same seed,
  which keeps match state unambiguous and costs one load on the start screen.
- **Bounded simulation.** One player, at most one AI, 72 FUEL and sleeping ball bodies. AI
  decisions are rate-limited per difficulty and steering allocates nothing per step.

## Deployment

The app is a static Vite build, deployable on Vercel with no functions:

1. Import the repository into Vercel.
2. Framework preset: Vite. Build command: `npm run build`. Output: `dist`. Root directory: the
   repository root.
3. Deploy. Pushes to `main` trigger a new production deployment.

`vercel.json` pins the build and SPA routing. No environment variables are required.

## Assets and licensing

All robot and field geometry is **original placeholder geometry** created for this project.
No CAD, textures, logos, team names, or other assets from FRC teams are included. Team 2910
("Jack in the Bot") and Team 254 (The Cheesy Poofs) are not affiliated with this project;
their robots are not reproduced here.

Third-party software licenses:

- Three.js — MIT
- Rapier — Apache-2.0
- React — MIT
- Vite — MIT

Any future robot model must have a verified license and attribution before inclusion. When no
suitable licensed model exists, the simulator keeps an original placeholder and labels it.

## Testing performed (v0.5)

- `npm run typecheck` — passed.
- `npm run lint` — passed.
- `npm test` — **26 tests passed**:
  - formatting helpers,
  - Rapier drivetrain acceleration, top speed, braking, strafe, yaw limit, wall collision and
    tank no-strafe behaviour,
  - match phases, HUB alternation, inactive-hub scoring, tower awards and win/loss/tie,
  - FUEL intake, ballistic hub scoring and inactive-hub recycling using the real field colliders,
  - AI collection/scoring states, stuck recovery, end-game climb decision, difficulty switching
    and refusal to shoot at an inactive HUB.
- `npm run build` — passed.
- Headless Chromium smoke check (Playwright, software WebGL), no console or page errors:
  - each robot selection updates the HUD (Sparrow 5, Bulwark 10, Vector 8 FUEL) and the tank
    label,
  - practice hides the difficulty selector and the blue scoreboard; the run ends with
    PRACTICE COMPLETE,
  - challenge shows target 30, hides the blue scoreboard, and reports TARGET MISSED,
  - AI match: the clock counts down, FUEL is collected, launched and scored, Blue Vector scores
    and climbs, pause works, results show a win/loss outcome, Play Again resets clock and score,
  - three completed matches are recorded in local statistics.

### Performance note

The headless test environment uses SwiftShader (CPU rendering) and reports ~10–14 FPS at
1280×800; this is **not** representative of a GPU-backed browser. The 60 FPS target has not
been verified on real hardware. Physically the scene is small (one or two robots, 72 sphere
bodies, static field), so rendering is expected to be the limiting factor.

## Known limitations (v0.5)

- One AI opponent on the balanced Vector spec; no defensive play, passing or alliance-level
  strategy, and no robot-to-robot coordination.
- The AI aims by rotating its chassis (no turret) and uses simple steering avoidance rather
  than a full path planner.
- Robot selection swaps configuration only; there is no CAD-style builder and no licensed team
  robot model.
- FUEL launch uses a gameplay shot solution rather than a flywheel/hood model.
- Bumpers/chassis are simplified to one cuboid collider.
- Camera can pass through the alliance wall when reversing near a wall.
- Statistics are local to one browser; there is no account, leaderboard or cloud sync.
- Only the REBUILT game is configured; adding another season requires a new `GameDefinition`
  and a matching scoring-rule implementation in the lifecycle controller.
- Rapier's inlined WASM makes the initial JS bundle large (~1.9 MB gzipped); it is a static,
  cacheable asset.
- No sound or input remapping yet.

## Roadmap

- **v0.1** ✅ Playable robot, field and camera.
- **v0.2** ✅ FUEL, HUB scoring and the full match lifecycle.
- **v0.3** ✅ Deterministic AI opponent with difficulty levels.
- **v0.4** ✅ Three selectable robots with distinct drivetrains, mass and hopper capacities.
- **v0.5** ✅ Practice, scoring challenge, AI match, and local career statistics.
- **Multiplayer** after single-player is stable; architecture proposal only, not implemented.

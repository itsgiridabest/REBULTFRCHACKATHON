# REBUILT FIELD

A browser-based single-player robotics simulator inspired by the **2026 FIRST Robotics
Competition game, REBUILT presented by Haas**. Drive a swerve robot around a browser-scale
REBUILT field with fixed-step physics, a third-person camera and a readable HUD.

> **Unofficial fan project.** Not affiliated with FIRST. This is a gameplay approximation,
> not a competition-accurate field or robot development environment.

**Current milestone: v0.1 — playable robot.** Game pieces, scoring, AI opponents, robot
selection and practice modes are added in later milestones (see [Roadmap](#roadmap)).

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
npm test           # Vitest (Node environment; Rapier WASM works headless)
```

## Controls

| Key | Action |
| --- | --- |
| W / S | Drive forward / reverse |
| A / D | Strafe left / right (swerve) |
| Q / E | Rotate counter-clockwise / clockwise |
| R | Reset robot to the red starting line |
| Space | Toggle emergency stop |
| Esc | Pause / resume |
| G | Toggle the 1 m development grid |

The HUD shows speed (m/s), heading (degrees from +Z), field position (m), robot selection,
practice clock, FPS and simulation status. The camera follows the robot from behind.

## Units and field

All simulation units are **meters, seconds, kilograms and radians**.

| Item | Value | Source |
| --- | --- | --- |
| Field | 16.54 m × 8.07 m (651.2 in × 317.7 in) | 2026 FRC Game Manual §5.2 |
| HUB footprint / height | 1.19 m × 1.19 m, 1.83 m tall | §5.4 (47 in square, 72 in opening height) |
| HUB opening | 1.06 m across | §5.4 (41.7 in) |
| BUMP | 1.128 m deep × 1.854 m wide × 0.165 m tall | §5.5 |
| TOWER | 1.143 m deep × 1.251 m wide × 1.988 m tall | §5.8 |
| FUEL | 0.15 m diameter, 0.215 kg | §5.10.1 (5.91 in, 0.448–0.500 lb) |
| Match | 20 s AUTO + 2:20 TELEOP (incl. 30 s END GAME) | §6.4 |
| Scoring | FUEL in active HUB = 1 pt; TOWER L1/L2/L3 = 10/20/30 pts | §6.5.3 |

Element positions are simplified nominal centers derived from the published dimensions.
This is not a scale CAD reproduction of the official field.

## Architecture

```
src/
  App.tsx                 React shell + simulation lifecycle
  ui/                     HUD and overlay screens (React, 10 Hz snapshots)
  sim/
    Simulation.ts         Fixed-step loop, input actions, camera, snapshot bus
    config.ts             Field/physics/camera constants, all in SI units
    field.ts              Field meshes, markings and static Rapier colliders
    robot.ts              Robot entity: rigid body + controller + visual model
    robotMesh.ts          Original low-poly placeholder robot geometry
    drivetrain.ts         Acceleration-limited holonomic drive + yaw servo
    input.ts              Keyboard state and edge-triggered actions
    scene.ts              Renderer, scene, camera, lights, disposal
  game/
    types.ts              Season-agnostic game definition schema
    rebuilt.ts            REBUILT 2026 rules data (field, pieces, timing, scoring)
  robots/specs.ts         Robot configurations, separated from physics and rendering
  lib/format.ts           Clock/heading/speed formatting
```

Key design decisions:

- **Fixed-step physics** at 1/60 s with bounded sub-steps, decoupled from rendering.
- **Three separated layers:** visual mesh, Rapier rigid body, drivetrain controller.
- **No position writes during driving.** The swerve controller applies force-limited
  impulses toward a velocity target; walls, robots and pieces are resolved by Rapier.
  Reset is the only teleport and is explicit.
- **Traction model.** Ground contact friction for the chassis is suppressed (Min combine
  rule) because wheel traction is represented by the controller's `maxAccelMs2` limit.
  This avoids carpet friction scrubbing the chassis and fighting the motors.
- **Planar robots.** X/Z rotation is locked; yaw uses a torque-limited servo with an
  explicit yaw inertia. This is documented as a simplification.
- **React never runs per frame.** The simulation publishes an immutable snapshot at 10 Hz;
  rendering is entirely outside React.

## Deployment

The app is a static Vite build, deployable on Vercel with no functions:

1. Import the repository into Vercel.
2. Framework preset: Vite. Build command: `npm run build`. Output: `dist`.
3. Deploy.

`vercel.json` pins the build and SPA routing. No environment variables are required.

## Assets and licensing

All robot and field geometry in this milestone is **original placeholder geometry** created
for this project. No CAD, textures, logos, team names, or other assets from FRC teams are
included. Team 2910 ("Jack in the Bot") and Team 254 ("The Cheesy Poofs") are not affiliated
with this project; their robots are not reproduced here.

Third-party software licenses:

- Three.js — MIT
- Rapier — Apache-2.0
- React — MIT
- Vite — MIT

Any future robot model would need a verified license and attribution before inclusion. The
simulator will keep an original placeholder and clearly label it when no suitable licensed
model exists.

## Testing performed (v0.1)

- `npm run typecheck` — passed.
- `npm run lint` — passed.
- `npm test` — 10 tests passed (formatting plus Rapier physics: acceleration, top speed,
  braking, holonomic strafe, yaw-rate limit and boundary collision).
- `npm run build` — passed (single client bundle; no server output).
- Headless Chromium smoke check (Playwright, software WebGL): field loads with no console
  or page errors, start button works, robot accelerates to 4.6 m/s, coasts/brakes, turns,
  e-stop toggles, pause overlay appears, reset returns to the starting line, and the robot
  remains inside the field after a long drive.

### Performance note

The headless test environment uses SwiftShader (CPU rendering) and reports ~10–13 FPS at
1280×800; this is **not** representative of a GPU-backed browser. The 60 FPS target has not
been verified on real hardware. Physics itself is cheap (one rigid body, ~80 static meshes);
the renderer is the limiting factor under software rasterization.

## Known limitations (v0.1)

- No game pieces, scoring, match clock or AI yet (planned v0.2–v0.3).
- Robot is a single placeholder configuration; no robot selection screen yet.
- Bumpers/chassis bodies are simplified to one cuboid collider.
- Camera can pass through the alliance wall when reversing near a wall; it is a chase
  camera without collision resolution.
- FUEL spawning caps at 72 pieces (real matches stage ~504) to bound browser load.
- Rapier's inlined WASM makes the initial JS bundle large (~1.9 MB gzipped). Loading is
  local/static and cached by the browser.
- Only metric units are supported; the imperial sources are documented above.

## Roadmap

- **v0.2** FUEL pieces, intake/launch, HUB scoring, active/inactive hubs, match clock,
  results and restart.
- **v0.3** Deterministic autonomous AI opponents with navigation, recovery and scoring.
- **v0.4** Robot selection, distinct configurations, optional licensed model loading.
- **v0.5** Free practice, scoring challenge, autonomous challenge, AI match, settings and
  local statistics.
- **Multiplayer** after single-player is stable; architecture proposal only, not implemented.

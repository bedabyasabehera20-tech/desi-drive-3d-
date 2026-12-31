# Desi Drive 3D — Game Design Document (GDD)

## 1. Vision & Identity
**Desi Drive 3D** is a mobile-first, realistic 3D open-world highway driving experience built for **Android Chrome in landscape orientation** (targeting a locked **60 FPS**). Inspired by modern Indian national highways (`NH-44`), Phase 1 delivers a crisp daytime test loop focused on tactile **4-wheel RaycastVehicle physics**, responsive touch ergonomics, and modular architecture built for seamless future expansion (weather, traffic, fuel, and open-world zones).

---

## 2. Core Design Pillars
1. **Tactile Realism Without Complexity Bloat** — Real suspension compression, body roll, speed-sensitive steering, handbrake drift transitions, automatic 5-speed shifting, and physical speed-breaker feedback.
2. **Locked 60 FPS on Mobile Hardware** — Low draw calls via `InstancedMesh` and merged spline geometry, procedural canvas PBR textures (zero external asset stalls), DPR cap (`<= 1.5`), and texel-snapped directional shadows.
3. **Ergonomic Landscape Touch Controls** — Multi-touch pointer-captured pedals, toggleable Steering Buttons vs. on-screen Rotating Steering Wheel, safe-area inset support, and full desktop keyboard fallback.
4. **Modular Extension Seams** — Clean decoupling between physics, vehicle visuals, spline-driven world data, controls/cameras, UI/HUD, and Phase 2+ system hooks (`weather`, `traffic`, `fuel`).

---

## 3. Target Platform & Performance Budget
| Metric | Mobile Target (Android Chrome) | Desktop Target |
| :--- | :--- | :--- |
| Orientation | Landscape (guided overlay in portrait) | Any |
| Frame Rate | 60 FPS locked | 60+ FPS |
| Device Pixel Ratio | Capped at `1.5` (Eco mode: `1.0`) | Capped at `1.75` |
| Shadow Map | `1024×1024` PCFSoft, texel-snapped `±38m` | `2048×2048` PCFSoft |
| Draw Calls | `< 50` per frame | `< 60` per frame |
| Physics Step | Fixed `1/60s` (`SAPBroadphase`, max 3 substeps) | Fixed `1/60s` |
| Network Assets | Zero required downloads (procedural textures + Web Audio) | Same |

---

## 4. Phase 1 Scope & Features

### 4.1 Vehicle Physics (`src/physics`, `src/vehicle`)
- **Chassis**: Sporty compact sedan/hatchback profile, `1280 kg` curb mass, lowered center of mass for natural cornering stability and realistic dive/squat/roll.
- **4-Wheel `cannon-es` `RaycastVehicle`**:
  - Front steering wheels with smooth **speed-sensitive steering attenuation** (`0.52 rad` low speed → `0.15 rad` high speed).
  - Tunable live parameters via the in-game Tuning Drawer:
    - Suspension stiffness (`k`) & damping (compression + relaxation)
    - Ride height (rest length)
    - Max steering angle
    - Tire lateral grip (`frictionSlip`)
  - Subtle **anti-roll bar** force pair across front and rear axles to prevent unrealistic tipping on speed breakers and hard drifts.
  - **Aerodynamic drag** + speed-proportional **downforce** for planted highway stability.
- **Handbrake Drift**: Locks rear wheels while smoothly reducing rear `frictionSlip` to initiate predictable power-slides and allow clean counter-steering.
- **Automatic Gearbox (1–5 + Reverse)**:
  - Calibrated gear ratios, redline/upshift/downshift RPM thresholds with hysteresis, and brief torque cut during upshifts for tactile shift feedback.
  - Realistic RPM needle driven by wheel angular velocity, gear ratio, idle floor (`850 RPM`), and throttle revving.
  - Intuitive Reverse engagement: holding Brake while nearly stationary smoothly shifts to `R`.

### 4.2 Daytime Test Highway Loop (`src/world`)
- **Single-Source-of-Truth Road Spline** (`CatmullRomCurve3`): Arc-length-parameterized closed loop (~1.7 km perimeter, `14 m` total paved width: two `4.5 m` lanes + `2.5 m` paved shoulders).
- **Gentle Elevation Profile**: Smooth rolling hills (`< 6°` max grade) with zero seam gaps.
- **Collision Architecture**: Overlapping thick static oriented `Box` slabs matching the spline tangent and width — zero edge snagging, zero tunneling, high broadphase speed — paired with smooth multi-segment raised parabolic **speed breakers (2×)** and guardrail collision barriers.
- **Visual Details**:
  - Procedural PBR asphalt texture (aggregate noise, subtle tire wear tracks, dashed divider, edge lines, shoulder rumble bars, roughness & bump maps).
  - 2 yellow/black chevron hazard **speed breakers** with road approach markings and Indian-style roadside warning triangle signs.
  - Continuous metallic W-beam guardrails, `InstancedMesh` posts, and red/white curve delineator studs.
  - Start/Finish overhead highway gantry (`NH-44 · TEST LOOP`), kilometer marker posts, stylized low-poly trees, power pylons, seamless grass/plateau terrain skirt, and distant layered low-poly hills.
  - Custom GLSL daytime atmospheric sky dome + procedural `PMREMGenerator` environment lighting.

### 4.3 Controls, Cameras & Audio (`src/controls`, `src/ui`)
- **Touch Controls** (multi-touch via Pointer Events + pointer capture):
  - Steering mode toggle (persisted in `localStorage`): **Left/Right Buttons** OR **Rotating Steering Wheel**.
  - **Accelerator** pedal, **Brake / Reverse** pedal, **Handbrake** lever/button.
- **Keyboard Fallback**: `W/S` or `↑/↓` throttle/brake, `A/D` or `←/→` steer, `Space` handbrake, `C` camera switch, `R` reset car, `V` toggle steering mode, `M` mute audio.
- **Cameras**:
  - **Chase Cam**: Velocity-aligned spring damping, subtle dynamic FOV expansion with speed, steering look-ahead, ground clearance clamp.
  - **Hood Cam**: Mounted above the sculpted hood with visible front fenders, wipers, and pitch/roll road feedback.
- **HUD**:
  - Crisp automotive instrument cluster: **KM/H speedometer** (numeric + radial arc), **RPM bar** (amber → redline flash), **Gear indicator (`R` / `N` / `1`–`5`)**, drift/brake status pips.
  - Discreet live **FPS counter** for phone benchmarking.
  - Quick utility strip: Camera Switch, Steering Mode, Audio Mute, Reset, Fullscreen, Live Tuning Drawer.
- **Procedural Web Audio** (`EngineAudio`): Engine harmonic synthesis mapped to RPM & load, filtered wind rush at speed, tire skid noise on drift/hard braking, and soft suspension thump over speed breakers.

---

## 5. Folder Architecture
```text
desi-drive-3d-/
├── GDD.md
├── index.html
├── vite.config.js
├── .github/workflows/deploy.yml
└── src/
    ├── main.js                   # App bootstrap & entry point
    ├── core/
    │   └── GameEngine.js         # Main loop, fixed physics step, resize, lifecycle
    ├── physics/
    │   ├── physicsConfig.js      # Centralized tunable vehicle & world constants
    │   └── PhysicsWorld.js       # cannon-es World, materials, accumulator, static helpers
    ├── vehicle/
    │   ├── VehiclePhysics.js     # RaycastVehicle, anti-roll, gearbox, steering, drift
    │   ├── VehicleMesh.js        # Procedural 3D sedan/hatchback, wheels, lights, skid marks
    │   └── VehicleController.js  # Bridges input, physics, mesh, and audio hooks
    ├── world/
    │   ├── worldConfig.js        # Highway layout, hills, speed breakers, density config
    │   ├── RoadSpline.js         # Closed CatmullRom spline & arc-length sampling API
    │   ├── textures.js           # Procedural canvas PBR textures (asphalt, signs, metal)
    │   └── WorldBuilder.js       # Road, speed breakers, guardrails, terrain, sky, lighting
    ├── controls/
    │   ├── InputManager.js       # Multi-touch buttons/wheel + keyboard unified input
    │   └── CameraController.js   # Chase & Hood spring-damped cameras
    ├── ui/
    │   ├── HUD.js                # Speedometer, RPM, gear, controls, tuning drawer, overlays
    │   └── EngineAudio.js        # Lightweight procedural Web Audio synthesizer
    ├── systems/
    │   └── SystemHooks.js        # Modular Phase 2+ seams: weather, traffic, fuel
    └── styles/
        └── main.css              # Mobile-first landscape responsive CSS design system
```

---

## 6. Future Roadmap (Phase 2+ Extension Seams)
`src/systems/SystemHooks.js` exposes clean `update(dt, context)` hooks and read-only world/vehicle state snapshots so future modules plug in without rewriting Phase 1 core code:
- **Weather System**: Dynamic rain/monsoon/fog/night cycle modulating `physics.weatherGripMultiplier`, `world.fog`, sky shader sun angle, and vehicle headlamp activation.
- **Traffic System**: Queries `RoadSpline.sampleAtDistance(s)` and lane offsets (`±2.25 m`) to spawn low-poly buses, trucks, autos, and sedans with pooled `InstancedMesh` rendering and spatial overtaking.
- **Fuel & Highway Stations**: Consumes `telemetry.throttle`, `telemetry.rpm`, and `telemetry.speedKmh` to calculate liters burned, emits low-fuel alerts to `HUD`, and refuels inside highway petrol pump trigger zones.
- **Open-World Expansion**: Additional spline connectors, highway dhaba stops, toll plazas, and city bypasses.

---

## 7. Phase 2 Open-World Realism Upgrade (Implemented)
- **Continuous 1.6 km × 1.6 km Procedural Heightmap (`TerrainNoise.js`, `OpenWorldData.js`)**: Multi-octave fBM rolling meadows + ridged multifractal mountain ranges backed by a synchronized `CANNON.Heightfield` collider (`elementSize = 12.5 m`) so players can drive freely anywhere across the valley.
- **Zero Mountain Clipping**: Strict **25 m corridor flattening buffer** around the paved `NH-44` highway loop, all 3 branching dirt/village roads (`West Meadow Trail`, `North Hill Viewpoint Loop`, `East Village Orchard Road`), and the **Desi Fuel · 24/7 Petrol Pump & Rest Plaza**.
- **Wide-Open Highway Exits**: Continuous guardrails removed; W-beam guardrails appear solely on 2 scenic outer cliff/embankment curves (`u ∈ [0.215, 0.275]` and `[0.745, 0.805]`).
- **Height + Slope Terrain Shading & Multi-Tiered Scenery**: Blends sandy shoulders, olive meadows, dry scrub, granite cliff slopes, and misty alpine peaks with procedural noise texture, plus 3-tier broadleaf trees, granite boulders, and village huts placed strictly outside road corridors.
- **360° Touch & Mouse Free-Look Orbit Camera**: Drag anywhere on the open canvas to orbit horizontally and adjust pitch vertically; automatically recenters smoothly after **2.5 s** when driving forward and preserves the chosen angle while stationary.
- **Enhanced Physics & Visual FX**: Smooth progressive handbrake drift (`driftBlend` + yaw damping), zero-friction glancing barrier deflection preserving tangential velocity, realistic weight transfer & progressive braking, live surface-dependent grip/drag (`ASPHALT`, `PLAZA`, `DIRT`, `GRASS`, `BUMP`), third high-mount brake lamp + red glow sprites, reverse white LEDs, skid marks, and pooled dusty tire plumes.
- **Layered Smooth Audio (`EngineAudio.js`)**: Dual cascaded low-pass filtered layered engine synthesis with gear-shift pop, asphalt tire screech, warm off-road gravel rumble, wind rush, and speed-breaker suspension thump.

---

## 8. Phase 3 — All 8 3D Realism Techniques (Implemented)
1. **Off-Road Physics Fix (Critical)**: Fixed inverted anti-roll torque feedback that amplified uneven `Heightfield` wheel deltas into phantom flips (`maxTiltDeg` dropped from `177°` → `8.0°` in high-speed off-road slalom!), raised collision box belly offset (`+0.18 m`) for lower CoM, added 1-pass Laplacian terrain smoothing, automatic unstick assist (`GAS`/`REV` held at ~0 km/h), auto flip-upright recovery, and a pulsing **FIX** HUD button (`U`).
2. **Procedural Modeling (`ProceduralModels.js`)**: Detailed Petrol Pump (truss canopy, recessed LED strips, fuel pumps with `TubeGeometry` rubber hoses, glowing price totem `₹104.2 / ₹92.5`, Highway Dhaba with tables/chairs), Village Bazaar shops/houses (pillars, arches, framed emissive windows, balconies, sloped tiled roofs, striped awnings, signboards, water tanks, compound walls), arched Lake Bridge with piers, multi-branch tree trunks, wooden fences, and Indian white/yellow km milestones.
3. **Car Interior, Driver & Instanced NPCs (`VehicleMesh.js`, `NPCSystem.js`)**: Semi-transparent reflective glass revealing detailed dashboard, seats, rotating 3-spoke steering wheel, and seated **3D driver character** (turns wheel/arms & head when steering). **42 varied animated NPCs** rendered in only **4 draw calls** across the Petrol Pump, Dhaba, Village Bazaar, and lake shoreline.
4. **True PBR Materials & Normal Maps (`textures.js`)**: Sobel-generated tangent-space normal maps for rough grainy asphalt, weathered plaster, timber wood, terracotta roof tiles, concrete, and terrain; natural outdoor sky/ground `PMREMGenerator` environment reflections (replacing studio softboxes); clearcoat car paint & chrome rims.
5. **Custom GLSL Water Shader & Physics (`WaterSystem.js`)**: Scenic central Lake/River with animated waves, Fresnel sky/sun reflections, vertex-depth shoreline foam, driveable arched Bridge, shallow hydrodynamic drag, wave bounce buoyancy, and water splash spray.
6. **Global Wind Physics (`WindSystem.js`)**: Shared wind gust uniforms driving vertex-shader sway across all instanced multi-branch trees, bushes, grass tufts, and roadside cloth flags.
7. **Shadow Mapping, Time-of-Day & Emissive Lighting**: `PCFSoftShadowMap` texel-snapped shadows + one-tap **`GOLDEN` / `DAY` / `NIGHT`** toggle (`L`) driving sky dome (including twinkling stars at night), emissive windows, street lamps, gantry, fuel canopy LEDs, glowing price totem, Dhaba signs, and feathered headlight light pool.
8. **Particles, Bloom & Color Grading (`ParticleSystem.js`, `PostFX.js`)**: Unified `InstancedMesh` pools for off-road dirt/grass dust, drift smoke, dual exhaust puffs, water splashes, and slow sunlit wind motes; HDR-calibrated `UnrealBloomPass` (`threshold: 1.28`), warm/cool color grading + subtle vignette, and `ACESFilmicToneMapping` cleanly toggled by **`AUTO` / `HIGH` / `LOW`**.

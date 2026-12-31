# Desi Drive 3D

Mobile-first realistic 3D open-world driving simulator built with **Vite**, **Three.js**, and **cannon-es (`RaycastVehicle` + `Heightfield`)**, engineered for **60 FPS in mobile landscape orientation on Android Chrome**.

## Live Demo (GitHub Pages)
Auto-deployed on every push to `main`:
- **https://bedabyasabehera20-tech.github.io/desi-drive-3d-/**

> Tip on Android Chrome: rotate your phone to landscape, tap **DRIVE**, drag anywhere on the open screen to orbit 360° around the car, and tap the top-right fullscreen icon for an edge-to-edge cockpit view.

## Open-World Upgrade Highlights
- **True Open-World 1.6 km × 1.6 km Valley**: Continuous procedural heightmap terrain (`TerrainNoise` fBM + ridged peaks) backed by a matching **`CANNON.Heightfield`** so you can drive anywhere off-road across meadows, rolling hills, dirt trails, and mountain foothills.
- **Zero Mountain Clipping**: Strict **25 m road-corridor flattening buffer** around the paved `NH-44` loop, all **3 branching dirt/village trails**, and the **Desi Fuel · 24/7 Petrol Pump & Rest Plaza**.
- **Wide-Open Highway Exits**: Continuous guardrails removed; short W-beam guardrails appear **only on 2 scenic outer cliff/embankment curves** so you can exit the highway freely onto fields, trails, or into the fuel plaza.
- **Realistic Height + Slope Terrain Shading**: Lush valley grass, sandy shoulders near roads, scrubby foothills, rugged granite cliffs, and misty atmospheric peaks with subtle organic ground noise texture.
- **Multi-Tiered Scenery**: Batched `InstancedMesh` 3-tier broadleaf trees, granite boulders, and village huts placed strictly outside all road corridors.
- **360° Touch & Mouse Free-Look Orbit Camera**: Drag anywhere outside UI controls to look 360° horizontally and adjust pitch vertically. Automatically recenters smoothly after **2.5 s** when driving forward; stays where you aim while stationary.
- **Tuned Physics, Surface Grip & Visual FX**:
  - Smooth progressive handbrake drift (prevents snap 180° spin-outs) with yaw stabilization.
  - Zero-friction glancing barrier deflection (preserves tangential momentum instead of dead-stopping).
  - Real weight transfer (dive/squat/roll/bounce), progressive braking ramp, and live surface-dependent grip/drag (`ASPHALT`, `PLAZA`, `DIRT`, `GRASS`, `BUMP`).
  - Bright red tail lamps + third high-mount brake lamp + soft red brake glow, white reverse LEDs, tire skid marks, and pooled off-road dusty tire plumes.
- **Smooth Layered Engine & Environment Audio**: Dual low-pass filtered layered engine synthesis (idle rumble + smooth RPM curve + gear-shift pop), asphalt tire screech, warm gravel/dirt off-road texture, highway wind rush, and speed-breaker suspension thump.
- **Controls**: Multi-touch Left/Right buttons **or** toggleable rotating Steering Wheel, `GAS`, `BRK`, `P DRIFT`, `CHASE`/`HOOD` cam, plus keyboard fallback (`WASD`/Arrows, `Space` drift, `C` cam, `V` steer mode, `M` mute, `R` reset).

## Local Development
```bash
npm install
npm run dev      # LAN dev server for phone testing
npm run build    # production build to dist/
npm run preview  # preview dist/ locally
```

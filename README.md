# Desi Drive 3D

Mobile-first realistic 3D open-world highway driving simulator built with **Vite**, **Three.js**, and **cannon-es (`RaycastVehicle`)**, engineered for **60 FPS in mobile landscape orientation on Android Chrome**.

## Live Demo (GitHub Pages)
Auto-deployed on every push to `main`:
- **https://bedabyasabehera20-tech.github.io/desi-drive-3d-/**

> Tip on Android Chrome: rotate your phone to landscape, tap **DRIVE**, and use the top-right fullscreen icon for an edge-to-edge cockpit experience.

## Phase 1 Highlights
- **Realistic 4-Wheel `RaycastVehicle` Physics**: Tunable suspension stiffness, damping, ride height, max steering angle, and tire grip via the live **Setup & Suspension** drawer.
- **Handling & Drivetrain**: Speed-sensitive steering attenuation, anti-roll bars, aerodynamic drag/downforce, rear-biased handbrake drift with tire skid marks, and automatic 5-speed transmission (`1`–`5` + `R`).
- **Daytime Test Highway Loop (`NH-44`, 1.7 km)**: Procedural PBR matte asphalt with tire wear tracks and lane markings, W-beam guardrails, **2 raised cosine speed breakers** with rumble bars and warning signs, gentle hills, overhead gantry arch, instanced scenery, plateau ridges, GLSL atmospheric sky, and texel-snapped shadows.
- **Mobile-First Controls & HUD**: Multi-touch Left/Right steering buttons **or** toggleable rotating Steering Wheel, Accelerator, Brake/Reverse, Handbrake (`DRIFT`), Camera Switch (`CHASE` / `HOOD`), KM/H speedometer arc, segmented RPM bar, Gear indicator, live FPS badge, and procedural Web Audio engine synth.
- **Keyboard Fallback**: `W/S` or `↑/↓` accelerate/brake, `A/D` or `←/→` steer, `Space` handbrake drift, `C` camera switch, `V` steering mode, `M` mute audio, `R` reset car.
- **Modular Roadmap Hooks**: `src/systems/SystemHooks.js` cleanly decouples Phase 2+ Weather, Traffic, and Fuel modules. See [GDD.md](./GDD.md) for architecture and design details.

## Local Development
```bash
npm install
npm run dev      # dev server accessible over LAN for phone testing
npm run build    # production build to dist/
npm run preview  # preview dist/ locally
```

import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { DEFAULT_PHYSICS_CONFIG } from '../physics/physicsConfig.js';

const ASSETS_BASE = `${import.meta.env.BASE_URL}assets/`;

/**
 * Vehicle visual controller powered by public/assets/SUV.fbx (with instant procedural fallback):
 *  - Auto-scales, centers, and orients SUV.fbx cleanly onto the cannon-es RaycastVehicle chassis
 *  - Glossy metallic clearcoat paint + reflective dark tinted glass reflecting Golden Bay HDRI
 *  - Keeps physics-synced 4 steering/spinning wheels, headlights, brake lights, reverse lights & skid marks
 */
export class VehicleMesh {
  constructor(scene, config = DEFAULT_PHYSICS_CONFIG) {
    this.scene = scene;
    this.config = config;

    this.root = new THREE.Group();
    this.scene.add(this.root);

    this.bodyGroup = new THREE.Group();
    this.bodyGroup.position.y = config.chassis.visualYOffset;
    this.root.add(this.bodyGroup);

    // Procedural fallback stays visible only until SUV.fbx finishes loading
    this.proceduralGroup = new THREE.Group();
    this.bodyGroup.add(this.proceduralGroup);

    this.suvGroup = new THREE.Group();
    this.suvGroup.visible = false;
    this.bodyGroup.add(this.suvGroup);
    this.suvLoaded = false;

    this.materials = {
      paint: new THREE.MeshPhysicalMaterial({
        color: 0xc82c1e,
        metalness: 0.58,
        roughness: 0.30,
        clearcoat: 0.45,
        clearcoatRoughness: 0.32,
        envMapIntensity: 0.42,
      }),
      suvGlass: new THREE.MeshPhysicalMaterial({
        color: 0x0e1824,
        metalness: 0.2,
        roughness: 0.22,
        clearcoat: 0.45,
        clearcoatRoughness: 0.28,
        reflectivity: 0.65,
        envMapIntensity: 0.48,
      }),
      trim: new THREE.MeshStandardMaterial({ color: 0x16191f, metalness: 0.22, roughness: 0.64 }),
      interior: new THREE.MeshStandardMaterial({ color: 0x22262e, roughness: 0.85, metalness: 0.05 }),
      glossBlack: new THREE.MeshPhysicalMaterial({ color: 0x141820, metalness: 0.42, roughness: 0.36, clearcoat: 0.38, envMapIntensity: 1.05 }),
      glass: new THREE.MeshPhysicalMaterial({
        color: 0x1a2c3e,
        metalness: 0.10,
        roughness: 0.14,
        clearcoat: 0.55,
        clearcoatRoughness: 0.08,
        reflectivity: 0.72,
        transparent: true,
        opacity: 0.44,
        envMapIntensity: 1.15,
        side: THREE.FrontSide,
      }),
      alloy: new THREE.MeshStandardMaterial({ color: 0xdce1e8, metalness: 0.92, roughness: 0.18 }),
      tire: new THREE.MeshStandardMaterial({ color: 0x181a1e, metalness: 0.04, roughness: 0.9 }),
      caliper: new THREE.MeshStandardMaterial({ color: 0xe63b22, metalness: 0.5, roughness: 0.3 }),
      headlight: new THREE.MeshStandardMaterial({ color: 0xfff8e8, emissive: 0xffecc0, emissiveIntensity: 0.8, roughness: 0.08 }),
      drl: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xeaf4ff, emissiveIntensity: 1.4, roughness: 0.1 }),
      taillight: new THREE.MeshStandardMaterial({ color: 0x6b0b0b, emissive: 0xd61a1a, emissiveIntensity: 0.55, roughness: 0.18 }),
      reverseLight: new THREE.MeshStandardMaterial({ color: 0xaab0b8, emissive: 0xffffff, emissiveIntensity: 0.0, roughness: 0.2 }),
      plate: this._createPlateMaterial('DD 01 NH44'),
    };

    this.headlightBeams = [];
    this.brakeGlowSprites = [];
    this.reverseLedMeshes = [];
    this.driverGroup = null;
    this.driverHead = null;
    this.steeringPivot = null;

    this._buildBody();
    this._buildInteriorAndDriver();
    this._buildCabinGlass();
    this._buildDetails();
    this._buildSharedLightingEffects();
    this._buildContactShadow();

    this.wheels = [];
    for (let i = 0; i < 4; i++) {
      const wg = this._buildWheel(config.wheels.radius, config.wheels.width);
      this.scene.add(wg);
      this.wheels.push(wg);
    }

    this._initSkidPool();
    this._loadSUVModel();

    this.hoodAnchorLocal = new THREE.Vector3(0, 1.02, 0.98);
    this.chaseAnchorLocal = new THREE.Vector3(0, 3.18, -7.5);
  }

  _buildBody() {
    const hullShape = new THREE.Shape();
    hullShape.moveTo(-2.12, -0.17);
    hullShape.lineTo(2.10, -0.17);
    hullShape.lineTo(2.16, 0.08);
    hullShape.lineTo(2.04, 0.24);
    hullShape.lineTo(0.95, 0.34);
    hullShape.lineTo(-1.72, 0.38);
    hullShape.lineTo(-2.10, 0.34);
    hullShape.lineTo(-2.16, 0.06);
    hullShape.closePath();

    const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
      depth: 1.62,
      bevelEnabled: true,
      bevelThickness: 0.11,
      bevelSize: 0.055,
      bevelSegments: 2,
    });
    hullGeo.translate(0, 0, -0.81);
    hullGeo.rotateY(-Math.PI / 2);

    const hullMesh = new THREE.Mesh(hullGeo, this.materials.paint);
    hullMesh.castShadow = true;
    hullMesh.receiveShadow = true;
    this.proceduralGroup.add(hullMesh);

    const hoodDome = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.05, 1.02), this.materials.paint);
    hoodDome.position.set(0, 0.34, 1.48);
    hoodDome.rotation.x = 0.08;
    this.proceduralGroup.add(hoodDome);

    const skirt = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.10, 4.30), this.materials.trim);
    skirt.position.set(0, -0.21, 0.0);
    skirt.castShadow = true;
    this.proceduralGroup.add(skirt);

    const wellGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.25, 16, 1, false, 0, Math.PI);
    wellGeo.rotateZ(Math.PI / 2);
    for (const [x, y, z] of [
      [0.82, -0.20, 1.38], [-0.82, -0.20, 1.38],
      [0.82, -0.20, -1.34], [-0.82, -0.20, -1.34],
    ]) {
      const well = new THREE.Mesh(wellGeo, this.materials.trim);
      well.position.set(x, y, z);
      this.proceduralGroup.add(well);
    }
  }

  _buildInteriorAndDriver() {
    const dash = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.28, 0.42), this.materials.interior);
    dash.position.set(0, 0.40, 0.52);
    this.proceduralGroup.add(dash);

    const consoleBox = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.22, 1.05), this.materials.interior);
    consoleBox.position.set(0, 0.26, -0.05);
    this.proceduralGroup.add(consoleBox);

    const clusterGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(0.32, 0.10),
      new THREE.MeshBasicMaterial({ color: 0x58e2ff })
    );
    clusterGlow.position.set(-0.36, 0.48, 0.30);
    clusterGlow.rotation.y = Math.PI;
    this.proceduralGroup.add(clusterGlow);

    const seatMat = new THREE.MeshStandardMaterial({ color: 0x2c3038, roughness: 0.9 });
    for (const sx of [-0.36, 0.36]) {
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.46, 0.12), seatMat);
      back.position.set(sx, 0.45, -0.34);
      back.rotation.x = -0.18;
      this.proceduralGroup.add(back);
      const hr = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.14, 0.10), seatMat);
      hr.position.set(sx, 0.72, -0.40);
      this.proceduralGroup.add(hr);
    }

    this.steeringPivot = new THREE.Group();
    this.steeringPivot.position.set(-0.36, 0.52, 0.24);
    this.steeringPivot.rotation.x = -0.32;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.02, 8, 16), this.materials.trim);
    this.steeringPivot.add(rim);
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.03, 0.02), this.materials.alloy);
    this.steeringPivot.add(spoke);
    const handMat = new THREE.MeshStandardMaterial({ color: 0xb67e58, roughness: 0.75 });
    for (const side of [-1, 1]) {
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.038, 6, 6), handMat);
      hand.position.set(side * 0.135, 0.02, 0);
      this.steeringPivot.add(hand);
    }
    this.proceduralGroup.add(this.steeringPivot);

    this.driverGroup = new THREE.Group();
    this.driverGroup.position.set(-0.36, 0.22, -0.18);
    const jacketMat = new THREE.MeshStandardMaterial({ color: 0x204b7a, roughness: 0.78 });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xb67e58, roughness: 0.72 });
    const hairMat = new THREE.MeshStandardMaterial({ color: 0x161210, roughness: 0.88 });

    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.42, 8), jacketMat);
    torso.position.set(0, 0.22, 0);
    this.driverGroup.add(torso);

    for (const side of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.048, 0.38, 6), jacketMat);
      arm.position.set(side * 0.15, 0.28, 0.20);
      arm.rotation.x = Math.PI * 0.42;
      arm.rotation.z = side * 0.12;
      this.driverGroup.add(arm);
    }

    this.driverHead = new THREE.Group();
    this.driverHead.position.set(0, 0.50, 0.02);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.115, 10, 8), skinMat);
    this.driverHead.add(head);
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.58), hairMat);
    hair.position.y = 0.015;
    this.driverHead.add(hair);
    const glasses = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.042, 0.04), this.materials.glossBlack);
    glasses.position.set(0, 0.01, 0.10);
    this.driverHead.add(glasses);
    this.driverGroup.add(this.driverHead);

    this.proceduralGroup.add(this.driverGroup);
  }

  _buildCabinGlass() {
    const glassShape = new THREE.Shape();
    glassShape.moveTo(-1.66, 0.35);
    glassShape.lineTo(0.96, 0.33);
    glassShape.lineTo(0.24, 0.84);
    glassShape.lineTo(-0.98, 0.86);
    glassShape.closePath();

    const glassGeo = new THREE.ExtrudeGeometry(glassShape, {
      depth: 1.44,
      bevelEnabled: true,
      bevelThickness: 0.05,
      bevelSize: 0.015,
      bevelSegments: 2,
    });
    glassGeo.translate(0, 0, -0.72);
    glassGeo.rotateY(-Math.PI / 2);

    const glassMesh = new THREE.Mesh(glassGeo, this.materials.glass);
    this.proceduralGroup.add(glassMesh);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.055, 1.28), this.materials.glossBlack);
    roof.position.set(0, 0.88, -0.37);
    roof.castShadow = true;
    roof.receiveShadow = true;
    this.proceduralGroup.add(roof);

    for (const side of [-1, 1]) {
      const cPillar = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.56, 0.16), this.materials.paint);
      cPillar.position.set(side * 0.72, 0.62, -1.28);
      cPillar.rotation.x = 0.88;
      this.proceduralGroup.add(cPillar);

      const bPillar = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.46, 0.10), this.materials.glossBlack);
      bPillar.position.set(side * 0.77, 0.60, -0.22);
      this.proceduralGroup.add(bPillar);
    }

    const finGeo = new THREE.ConeGeometry(0.048, 0.15, 4);
    finGeo.scale(0.45, 1.0, 1.6);
    const fin = new THREE.Mesh(finGeo, this.materials.glossBlack);
    fin.position.set(0, 0.96, -0.82);
    this.proceduralGroup.add(fin);
  }

  _buildDetails() {
    const spoiler = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.06, 0.22), this.materials.glossBlack);
    spoiler.position.set(0, 0.44, -2.08);
    spoiler.rotation.x = -0.18;
    spoiler.castShadow = true;
    this.proceduralGroup.add(spoiler);

    for (const side of [-1, 1]) {
      const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.095, 0.16), this.materials.glossBlack);
      mirror.position.set(side * 0.94, 0.42, 0.56);
      mirror.castShadow = true;
      this.proceduralGroup.add(mirror);
    }

    const grille = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.22, 0.08), this.materials.trim);
    grille.position.set(0, -0.02, 2.18);
    this.proceduralGroup.add(grille);

    for (const side of [-1, 1]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.10, 0.08), this.materials.headlight);
      hl.position.set(side * 0.66, 0.17, 2.15);
      hl.rotation.y = side * -0.14;
      this.proceduralGroup.add(hl);

      const drl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.028, 0.09), this.materials.drl);
      drl.position.set(side * 0.66, 0.23, 2.15);
      drl.rotation.y = side * -0.14;
      this.proceduralGroup.add(drl);
    }

    const tailHousing = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.12, 0.07), this.materials.glossBlack);
    tailHousing.position.set(0, 0.24, -2.18);
    this.proceduralGroup.add(tailHousing);

    const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.068, 0.08), this.materials.taillight);
    tailBar.position.set(0, 0.24, -2.19);
    this.proceduralGroup.add(tailBar);

    const thirdBrake = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.032, 0.06), this.materials.taillight);
    thirdBrake.position.set(0, 0.44, -2.16);
    this.proceduralGroup.add(thirdBrake);

    const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.15, 0.12), this.materials.trim);
    diffuser.position.set(0, -0.15, -2.16);
    this.proceduralGroup.add(diffuser);

    const pipeGeo = new THREE.CylinderGeometry(0.052, 0.052, 0.16, 12);
    pipeGeo.rotateX(Math.PI / 2);
    for (const side of [-0.52, 0.52]) {
      const pipe = new THREE.Mesh(pipeGeo, this.materials.alloy);
      pipe.position.set(side, -0.15, -2.23);
      this.proceduralGroup.add(pipe);
    }

    const plateGeo = new THREE.PlaneGeometry(0.54, 0.13);
    const frontPlate = new THREE.Mesh(plateGeo, this.materials.plate);
    frontPlate.position.set(0, -0.02, 2.235);
    this.proceduralGroup.add(frontPlate);
    const rearPlate = new THREE.Mesh(plateGeo, this.materials.plate);
    rearPlate.position.set(0, 0.05, -2.225);
    rearPlate.rotation.y = Math.PI;
    this.proceduralGroup.add(rearPlate);
  }

  _buildSharedLightingEffects() {
    // Feathered ground-projected headlight pool on asphalt (shared by sedan fallback & SUV!)
    const poolCanvas = document.createElement('canvas');
    poolCanvas.width = 256;
    poolCanvas.height = 256;
    const pctx = poolCanvas.getContext('2d');
    const pg = pctx.createRadialGradient(128, 224, 12, 128, 128, 126);
    pg.addColorStop(0.0, 'rgba(255, 240, 200, 0.85)');
    pg.addColorStop(0.45, 'rgba(255, 228, 175, 0.34)');
    pg.addColorStop(1.0, 'rgba(255, 220, 160, 0.0)');
    pctx.fillStyle = pg;
    pctx.fillRect(0, 0, 256, 256);

    this.headlightBeamMat = new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(poolCanvas),
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    });
    const poolMesh = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 13.5), this.headlightBeamMat);
    poolMesh.rotation.x = -Math.PI / 2;
    poolMesh.position.set(0, -0.34, 8.6);
    this.bodyGroup.add(poolMesh);

    const glowCanvas = document.createElement('canvas');
    glowCanvas.width = 64;
    glowCanvas.height = 64;
    const gctx = glowCanvas.getContext('2d');
    const gg = gctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    gg.addColorStop(0, 'rgba(255, 38, 28, 0.90)');
    gg.addColorStop(0.5, 'rgba(255, 20, 12, 0.30)');
    gg.addColorStop(1, 'rgba(255, 10, 10, 0)');
    gctx.fillStyle = gg;
    gctx.fillRect(0, 0, 64, 64);
    this.brakeGlowMat = new THREE.SpriteMaterial({
      map: new THREE.CanvasTexture(glowCanvas),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      opacity: 0,
    });
    for (const side of [-0.62, 0.62]) {
      const sprite = new THREE.Sprite(this.brakeGlowMat);
      sprite.position.set(side, 0.24, -2.28);
      sprite.scale.set(0.95, 0.55, 1);
      this.bodyGroup.add(sprite);
      this.brakeGlowSprites.push(sprite);
    }

    for (const side of [-1, 1]) {
      const rev = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.055, 0.085), this.materials.reverseLight);
      rev.position.set(side * 0.56, 0.16, -2.19);
      this.bodyGroup.add(rev);
      this.reverseLedMeshes.push(rev);
    }
  }

  _loadSUVModel() {
    const loader = new FBXLoader();
    loader.load(
      `${ASSETS_BASE}SUV.fbx`,
      (fbx) => {
        fbx.updateMatrixWorld(true);

        // Measure embedded FBX wheel centers to auto-scale & align arches cleanly onto RaycastVehicle!
        const frontCenters = [];
        const rearCenters = [];
        const wheelNodes = [];
        fbx.traverse((child) => {
          if (!child.isMesh) return;
          if (/wheel/i.test(child.name)) {
            const b = new THREE.Box3().setFromObject(child);
            const c = b.getCenter(new THREE.Vector3());
            if (/front/i.test(child.name)) frontCenters.push(c);
            else rearCenters.push(c);
            wheelNodes.push(child);
          }
        });

        const avgCenter = (arr, fallback) => {
          if (!arr.length) return fallback;
          const out = new THREE.Vector3();
          for (const v of arr) out.add(v);
          return out.divideScalar(arr.length);
        };

        const bodyBox = new THREE.Box3().setFromObject(fbx);
        const bodyCenter = bodyBox.getCenter(new THREE.Vector3());
        const fCtr = avgCenter(frontCenters, new THREE.Vector3(0, 30.9, -131.7));
        const rCtr = avgCenter(rearCenters, new THREE.Vector3(0, 30.9, 125.1));

        // Hide static baked wheels so physics-synced spinning/steering wheels drive the SUV cleanly
        for (const wn of wheelNodes) wn.visible = false;

        // Upgrade body paint to glossy metallic clearcoat + wire reflective glass & reactive lights
        fbx.traverse((child) => {
          if (!child.isMesh || /wheel/i.test(child.name)) return;
          child.castShadow = true;
          child.receiveShadow = true;
          const mapMat = (m) => {
            const n = (m?.name || '').toLowerCase();
            if (n.includes('window') || n.includes('glass')) return this.materials.suvGlass;
            if (n.includes('headlight')) return this.materials.headlight;
            if (n.includes('taillight') || n.includes('brake')) return this.materials.taillight;
            if (n.includes('black')) return this.materials.trim;
            if (n.includes('grey') || n.includes('gray') || n.includes('chrome')) return this.materials.alloy;
            return this.materials.paint; // "White" body panels -> glossy metallic clearcoat!
          };
          child.material = Array.isArray(child.material)
            ? child.material.map(mapMat)
            : mapMat(child.material);
        });

        // Wrap fbx in a pivot so its internal Z-up -> Y-up rotation.x (-PI/2) is preserved intact!
        const pivot = new THREE.Group();
        pivot.add(fbx);

        // Auto-scale so FBX wheelbase matches RaycastVehicle wheelbase (frontZ - rearZ)
        const targetWheelbase = this.config.wheels.frontZ - this.config.wheels.rearZ;
        const fbxWheelbase = Math.max(1.0, Math.abs(fCtr.z - rCtr.z));
        const scale = targetWheelbase / fbxWheelbase;

        // Orient SUV front (-Z in FBX) to game forward (+Z) via pivot around world Y
        pivot.scale.setScalar(scale);
        pivot.rotation.y = Math.PI;

        // After pivot rotates Y by 180°, world-space FBX (x, y, z) maps to (-x, y, -z)
        const targetMidZ = (this.config.wheels.frontZ + this.config.wheels.rearZ) * 0.5;
        const rotatedMidZ = -((fCtr.z + rCtr.z) * 0.5) * scale;
        const wheelCenterY = (fCtr.y + rCtr.y) * 0.5;
        pivot.position.set(
          bodyCenter.x * scale,
          -0.27 - wheelCenterY * scale,
          targetMidZ - rotatedMidZ
        );

        this.suvGroup.add(pivot);
        this.suvGroup.updateMatrixWorld(true);

        // Compute visible SUV body bounds (skip hidden wheel nodes) for taillight/reverse alignment
        const localBox = new THREE.Box3();
        fbx.traverse((child) => {
          if (child.isMesh && child.visible) localBox.expandByObject(child);
        });
        const rearZ = localBox.min.z;
        const halfWidth = (localBox.max.x - localBox.min.x) * 0.5;
        const bodyH = localBox.max.y - localBox.min.y;
        const lightY = localBox.min.y + bodyH * 0.44;
        const lx = Math.min(0.76, halfWidth * 0.72);
        this.brakeGlowSprites.forEach((sp, i) => {
          sp.position.set((i === 0 ? -1 : 1) * lx, lightY + 0.04, rearZ - 0.05);
          sp.scale.set(1.05, 0.58, 1);
        });
        this.reverseLedMeshes.forEach((m, i) => {
          m.position.set((i === 0 ? -1 : 1) * (lx - 0.14), lightY - 0.10, rearZ + 0.02);
        });

        this.proceduralGroup.visible = false;
        this.suvGroup.visible = true;
        this.suvLoaded = true;
      },
      undefined,
      (err) => {
        console.warn('Could not load SUV.fbx, keeping procedural fallback car:', err);
      }
    );
  }

  _buildWheel(radius, width) {
    const group = new THREE.Group();
    const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 20);
    tireGeo.rotateZ(Math.PI / 2);
    const tire = new THREE.Mesh(tireGeo, this.materials.tire);
    tire.castShadow = true;
    tire.receiveShadow = true;
    group.add(tire);

    const rimGeo = new THREE.CylinderGeometry(radius * 0.67, radius * 0.67, width + 0.018, 16);
    rimGeo.rotateZ(Math.PI / 2);
    group.add(new THREE.Mesh(rimGeo, this.materials.trim));

    const spokeGeo = new THREE.BoxGeometry(width + 0.036, radius * 1.18, 0.052);
    for (let s = 0; s < 5; s++) {
      const spoke = new THREE.Mesh(spokeGeo, this.materials.alloy);
      spoke.rotation.x = (s / 5) * Math.PI * 2;
      group.add(spoke);
    }
    const hubGeo = new THREE.CylinderGeometry(radius * 0.2, radius * 0.2, width + 0.055, 12);
    hubGeo.rotateZ(Math.PI / 2);
    group.add(new THREE.Mesh(hubGeo, this.materials.alloy));

    const caliper = new THREE.Mesh(new THREE.BoxGeometry(width * 0.65, 0.13, 0.10), this.materials.caliper);
    caliper.position.set(0, 0.04, 0.13);
    group.add(caliper);
    return group;
  }

  _buildContactShadow() {
    const c = document.createElement('canvas');
    c.width = 128; c.height = 128;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 14, 64, 64, 62);
    g.addColorStop(0, 'rgba(6, 8, 12, 0.62)');
    g.addColorStop(0.55, 'rgba(6, 8, 12, 0.28)');
    g.addColorStop(1, 'rgba(6, 8, 12, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(2.8, 5.25),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = -0.34;
    this.contactShadow = shadow;
    this.root.add(shadow);
  }

  _createPlateMaterial(text) {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 64;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#f2f4f7'; ctx.fillRect(0, 0, 256, 64);
    ctx.fillStyle = '#14448c'; ctx.fillRect(0, 0, 28, 64);
    ctx.fillStyle = '#ffffff'; ctx.font = 'bold 14px sans-serif'; ctx.fillText('IND', 2, 48);
    ctx.strokeStyle = '#1c2026'; ctx.lineWidth = 4; ctx.strokeRect(2, 2, 252, 60);
    ctx.fillStyle = '#111418'; ctx.font = 'bold 34px monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, 140, 34);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.35, metalness: 0.1 });
  }

  _initSkidPool() {
    this.skidMax = 140;
    this.skidIndex = 0;
    this.skidGeo = new THREE.PlaneGeometry(0.28, 0.72);
    this.skidGeo.rotateX(-Math.PI / 2);
    this.skidMat = new THREE.MeshBasicMaterial({ color: 0x0b0d10, transparent: true, opacity: 0.42, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    this.skidMesh = new THREE.InstancedMesh(this.skidGeo, this.skidMat, this.skidMax);
    this.skidMesh.frustumCulled = false;
    this.skidMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < this.skidMax; i++) this.skidMesh.setMatrixAt(i, zero);
    this.skidMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.skidMesh);
    this._skidTimer = 0;
    this._dummyMatrix = new THREE.Matrix4();
    this._dummyQuat = new THREE.Quaternion();
    this._dummyPos = new THREE.Vector3();
    this._dummyScale = new THREE.Vector3(1, 1, 1);
  }

  sync(vehiclePhysics, dt, lightingPreset = null) {
    const body = vehiclePhysics.chassisBody;
    this.root.position.set(body.position.x, body.position.y, body.position.z);
    this.root.quaternion.set(body.quaternion.x, body.quaternion.y, body.quaternion.z, body.quaternion.w);

    const tel = vehiclePhysics.telemetry;
    const isNight = lightingPreset && lightingPreset.label === 'NIGHT';
    const lightsOn = lightingPreset ? lightingPreset.headlightsOn : false;

    // Driver head & steering wheel rotate smoothly with steering!
    if (this.steeringPivot) {
      this.steeringPivot.rotation.z = -tel.steerNorm * 1.15;
    }
    if (this.driverHead) {
      this.driverHead.rotation.y = -tel.steerNorm * 0.32;
    }

    // Emissive lights & subtle headlight beams
    this.materials.taillight.emissiveIntensity = tel.isBraking ? 3.8 : lightsOn ? 1.4 : 0.45;
    this.brakeGlowMat.opacity = tel.isBraking ? 0.58 : lightsOn ? 0.12 : 0.0;
    this.materials.reverseLight.emissiveIntensity = tel.isReversing ? 2.6 : 0.0;
    this.materials.headlight.emissiveIntensity = isNight ? 2.8 : lightsOn ? 1.65 : 0.55;
    this.headlightBeamMat.opacity = isNight ? 0.42 : lightsOn ? 0.12 : 0.0;

    const v = vehiclePhysics.vehicle;
    let avgContactY = body.position.y - 0.60;
    let contactCount = 0;
    for (let i = 0; i < 4; i++) {
      v.updateWheelTransform(i);
      const t = v.wheelInfos[i].worldTransform;
      const wg = this.wheels[i];
      wg.position.set(t.position.x, t.position.y, t.position.z);
      wg.quaternion.set(t.quaternion.x, t.quaternion.y, t.quaternion.z, t.quaternion.w);
      if (v.wheelInfos[i].isInContact) {
        avgContactY = contactCount === 0 ? t.position.y - this.config.wheels.radius : avgContactY + (t.position.y - this.config.wheels.radius);
        contactCount++;
      }
    }
    if (contactCount > 0) {
      const groundY = avgContactY / contactCount;
      this.contactShadow.position.y = Math.max(-0.85, groundY - body.position.y + 0.05);
      this.contactShadow.visible = true;
    } else {
      this.contactShadow.visible = false;
    }

    const hardBrake = tel.isBraking && tel.brakeBlend > 0.6 && tel.speedKmh > 22;
    this._skidTimer += dt;
    if ((tel.isDrifting || hardBrake || (tel.handbrake && tel.speedKmh > 12)) && tel.waterDepth < 0.05 && this._skidTimer >= 0.032) {
      this._skidTimer = 0;
      for (const idx of [2, 3]) {
        const w = v.wheelInfos[idx];
        if (!w.isInContact) continue;
        const hp = w.raycastResult.hitPointWorld;
        this._dummyPos.set(hp.x, hp.y + 0.045, hp.z);
        this._dummyQuat.copy(this.root.quaternion);
        this._dummyMatrix.compose(this._dummyPos, this._dummyQuat, this._dummyScale);
        this.skidMesh.setMatrixAt(this.skidIndex, this._dummyMatrix);
        this.skidIndex = (this.skidIndex + 1) % this.skidMax;
      }
      this.skidMesh.instanceMatrix.needsUpdate = true;
    }
  }

  clearSkidMarks() {
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < this.skidMax; i++) this.skidMesh.setMatrixAt(i, zero);
    this.skidMesh.instanceMatrix.needsUpdate = true;
  }
}

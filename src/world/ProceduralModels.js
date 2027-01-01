import * as THREE from 'three';
import {
  createPlasterTextures,
  createWoodTextures,
  createTileRoofTextures,
  createShopSignTexture,
  createAwningTexture,
  createPriceTotemTexture,
  createFuelCanopyTexture,
  createPlazaConcreteTexture,
} from './textures.js';
import { SURFACE_TYPES } from './worldConfig.js';

/**
 * Rich procedural 3D architectural & roadside asset builders (NO plain boxes!):
 *  - Detailed Petrol Pump Plaza: truss canopy, glowing LED strips, dispenser pumps with TubeGeometry hoses,
 *    glowing price board totem, compound curb walls, and open-air Highway Dhaba with tables & chairs!
 *  - Village Bazaar Shops & Houses: pillars, arches, framed emissive windows, doors, balconies,
 *    sloped tiled roofs, striped cloth awnings, painted signboards, rooftop water tanks & compound walls!
 *  - Driveable Arched Lake Bridge with concrete piers, timber/stone parapets & glancing colliders
 *  - Multi-branch tree trunk geometry helper
 */
export function buildSharedArchMaterials(maxAniso = 4) {
  const plaster = createPlasterTextures(maxAniso);
  const wood = createWoodTextures(maxAniso);
  const tile = createTileRoofTextures(maxAniso);
  const concrete = createPlazaConcreteTexture(maxAniso);

  return {
    plaster,
    wood: new THREE.MeshStandardMaterial({
      map: wood.map,
      normalMap: wood.normalMap,
      roughness: 0.85,
      metalness: 0.04,
    }),
    tileRoof: new THREE.MeshStandardMaterial({
      map: tile.map,
      normalMap: tile.normalMap,
      roughness: 0.86,
      metalness: 0.02,
    }),
    concrete: new THREE.MeshStandardMaterial({
      map: concrete.map,
      normalMap: concrete.normalMap,
      roughness: 0.9,
      metalness: 0.02,
    }),
    darkMetal: new THREE.MeshStandardMaterial({
      color: 0x262c34,
      metalness: 0.72,
      roughness: 0.36,
    }),
    steelTruss: new THREE.MeshStandardMaterial({
      color: 0xd0d7e0,
      metalness: 0.7,
      roughness: 0.32,
    }),
    warmWindow: new THREE.MeshStandardMaterial({
      color: 0x243447,
      emissive: 0xffb95e,
      emissiveIntensity: 0.9,
      roughness: 0.14,
      metalness: 0.35,
    }),
    ledWhite: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xfff5e0,
      emissiveIntensity: 1.5,
      roughness: 0.1,
    }),
    lampBulb: new THREE.MeshStandardMaterial({
      color: 0xfff0c8,
      emissive: 0xffc66e,
      emissiveIntensity: 1.4,
      roughness: 0.15,
    }),
  };
}

function addLocalStaticBox(physicsWorld, origin, rotY, lx, ly, lz, hx, hy, hz) {
  if (!physicsWorld) return;
  const quat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY);
  const offset = new THREE.Vector3(lx, ly, lz).applyQuaternion(quat);
  physicsWorld.addStaticBox({
    position: { x: origin.x + offset.x, y: origin.y + offset.y, z: origin.z + offset.z },
    quaternion: quat,
    halfExtents: { x: hx, y: hy, z: hz },
    material: 'barrier',
    surface: SURFACE_TYPES.BARRIER,
  });
}

/**
 * Detailed roadside Village Shop or Traditional House (pillars, arch, framed emissive windows,
 * balcony, compound wall, sloped terracotta tiled roof, striped awning, signboard, water tank).
 */
export function buildDetailedBuilding(cfg, sharedMats, registerEmissive, physicsWorld) {
  const group = new THREE.Group();
  const isShop = cfg.type === 'bazaar_shop';

  const wallMat = new THREE.MeshStandardMaterial({
    color: cfg.color,
    map: sharedMats.plaster.map,
    normalMap: sharedMats.plaster.normalMap,
    roughness: 0.88,
  });

  // Raised stone plinth
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.55, 7.6), sharedMats.concrete);
  plinth.position.y = 0.275;
  plinth.receiveShadow = true;
  group.add(plinth);

  // Main plaster structure (single or 2-story house)
  const h = isShop ? 4.2 : 6.0;
  const body = new THREE.Mesh(new THREE.BoxGeometry(8.2, h, 5.8), wallMat);
  body.position.set(0, 0.55 + h * 0.5, -0.5);
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  // Veranda pillars across the front edge
  for (const px of [-3.6, -1.2, 1.2, 3.6]) {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 3.4, 8), wallMat);
    col.position.set(px, 2.25, 2.85);
    col.castShadow = true;
    group.add(col);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.18, 0.56), sharedMats.concrete);
    cap.position.set(px, 3.92, 2.85);
    group.add(cap);
    addLocalStaticBox(physicsWorld, cfg, cfg.rot, px, 2.0, 2.85, 0.3, 2.0, 0.3);
  }

  // Decorative arched portal frame above veranda entrance
  const archGeo = new THREE.TorusGeometry(0.95, 0.14, 6, 12, Math.PI);
  for (const ax of [-2.4, 0, 2.4]) {
    const arch = new THREE.Mesh(archGeo, wallMat);
    arch.position.set(ax, 3.05, 2.85);
    group.add(arch);
  }

  // Framed recessed door (wooden planks!)
  const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(1.65, 2.45, 0.18), sharedMats.concrete);
  doorFrame.position.set(0, 1.78, 2.42);
  group.add(doorFrame);
  const door = new THREE.Mesh(new THREE.BoxGeometry(1.32, 2.22, 0.14), sharedMats.wood);
  door.position.set(0, 1.66, 2.48);
  group.add(door);

  // Framed emissive windows (ground + upper balcony story on houses)
  const addWindow = (wx, wy, wz) => {
    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.42, 1.22, 0.16), sharedMats.concrete);
    frame.position.set(wx, wy, wz);
    group.add(frame);
    const pane = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.94, 0.14), sharedMats.warmWindow);
    pane.position.set(wx, wy, wz + 0.05);
    group.add(pane);
    const sill = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.12, 0.28), sharedMats.concrete);
    sill.position.set(wx, wy - 0.65, wz + 0.08);
    group.add(sill);
  };
  addWindow(-2.5, 2.35, 2.42);
  addWindow(2.5, 2.35, 2.42);

  if (!isShop) {
    // Upper balcony slab + iron railing + 2 upper windows
    const balc = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.22, 1.45), sharedMats.concrete);
    balc.position.set(0, 3.85, 2.95);
    group.add(balc);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(6.7, 0.08, 0.08), sharedMats.darkMetal);
    rail.position.set(0, 4.72, 3.6);
    group.add(rail);
    for (let rx = -3.1; rx <= 3.1; rx += 0.9) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.85, 0.06), sharedMats.darkMetal);
      post.position.set(rx, 4.3, 3.6);
      group.add(post);
    }
    addWindow(-1.9, 5.1, 2.42);
    addWindow(1.9, 5.1, 2.42);
  }

  // Striped colorful shop awning + painted signboard
  if (isShop) {
    const awningMat = new THREE.MeshStandardMaterial({
      map: createAwningTexture(`#${cfg.awning.toString(16).padStart(6, '0')}`),
      roughness: 0.78,
      side: THREE.DoubleSide,
    });
    const awning = new THREE.Mesh(new THREE.PlaneGeometry(8.6, 2.1), awningMat);
    awning.position.set(0, 3.35, 3.55);
    awning.rotation.x = -Math.PI / 2 + 0.36;
    awning.castShadow = true;
    group.add(awning);

    if (cfg.label) {
      const signMat = new THREE.MeshStandardMaterial({
        map: createShopSignTexture(cfg.label),
        emissive: 0xffe0a0,
        emissiveIntensity: 0.35,
        roughness: 0.35,
      });
      registerEmissive(signMat, 0.55);
      const sign = new THREE.Mesh(new THREE.BoxGeometry(5.6, 1.15, 0.16), signMat);
      sign.position.set(0, 4.75, 2.68);
      group.add(sign);
    }
  }

  // Sloped overhanging terracotta gable roof
  const roofGeo = new THREE.ConeGeometry(6.8, 2.35, 4);
  roofGeo.rotateY(Math.PI / 4);
  roofGeo.scale(1.12, 1.0, 0.92);
  const roof = new THREE.Mesh(roofGeo, sharedMats.tileRoof);
  roof.position.set(0, 0.55 + h + 1.02, -0.35);
  roof.castShadow = true;
  group.add(roof);

  // Rooftop Indian water tank
  if (!isShop) {
    const tank = new THREE.Mesh(
      new THREE.CylinderGeometry(0.68, 0.68, 1.25, 10),
      sharedMats.darkMetal
    );
    tank.position.set(-2.4, 0.55 + h + 1.25, -1.6);
    group.add(tank);
  }

  // Low perimeter compound walls with wide open front entrance + static colliders
  for (const side of [-1, 1]) {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.15, 0.34), wallMat);
    wing.position.set(side * 3.8, 0.575, 5.1);
    group.add(wing);
    const gatePillar = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.55, 0.55), sharedMats.concrete);
    gatePillar.position.set(side * 2.1, 0.775, 5.1);
    group.add(gatePillar);

    addLocalStaticBox(physicsWorld, cfg, cfg.rot, side * 3.8, 0.62, 5.1, 1.66, 0.65, 0.24);
    addLocalStaticBox(physicsWorld, cfg, cfg.rot, side * 2.1, 0.85, 5.1, 0.34, 0.85, 0.34);
  }

  // Glancing low-friction collider covering aligned main building mass
  addLocalStaticBox(physicsWorld, cfg, cfg.rot, 0, 0.55 + h * 0.5, -0.5, 4.18, h * 0.5 + 0.55, 2.98);

  group.position.set(cfg.x, cfg.y, cfg.z);
  group.rotation.y = cfg.rot;
  return group;
}

/**
 * Detailed Desi Fuel 24/7 Petrol Pump & Roadside Dhaba with trusses, LED strips,
 * fuel hoses (TubeGeometry), glowing price board, outdoor dining tables/chairs,
 * and warm local PointLight glows!
 */
export function buildDetailedPetrolPlaza(p, sharedMats, registerEmissive, addGlowLight, physicsWorld) {
  const group = new THREE.Group();
  group.position.set(p.centerX, p.elevation, p.centerZ);

  // 1. Concrete apron pad
  const apron = new THREE.Mesh(
    new THREE.PlaneGeometry(p.halfWidth * 2, p.halfLength * 2),
    sharedMats.concrete
  );
  apron.rotation.x = -Math.PI / 2;
  apron.position.y = 0.025;
  apron.receiveShadow = true;
  group.add(apron);

  physicsWorld.addStaticBox({
    position: { x: p.centerX, y: p.elevation - 0.5, z: p.centerZ },
    quaternion: { x: 0, y: 0, z: 0, w: 1 },
    halfExtents: { x: p.halfWidth, y: 0.5, z: p.halfLength },
    material: 'road',
    surface: SURFACE_TYPES.PLAZA,
  });

  // Painted parking bay lines
  const bayMat = new THREE.MeshBasicMaterial({
    color: 0xf2c94c,
    transparent: true,
    opacity: 0.8,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  for (const bz of [-18, 0, 18]) {
    const stripe = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 7.5), bayMat);
    stripe.rotation.x = -Math.PI / 2;
    stripe.position.set(-12, 0.045, bz);
    group.add(stripe);
  }

  // 2. Structural Space-Frame Canopy + Glowing LED strips
  const roof = new THREE.Mesh(new THREE.BoxGeometry(16, 0.48, 24), sharedMats.steelTruss);
  roof.position.set(2.5, 5.55, 0);
  roof.castShadow = true;
  roof.receiveShadow = true;
  group.add(roof);

  // Exposed underside cross-truss ribs for architectural realism
  for (let rz = -10; rz <= 10; rz += 5) {
    const rib = new THREE.Mesh(new THREE.BoxGeometry(15.2, 0.28, 0.28), sharedMats.darkMetal);
    rib.position.set(2.5, 5.18, rz);
    group.add(rib);
  }

  // Bright recessed canopy LED tube lights
  for (const lx of [-2.2, 2.5, 7.2]) {
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.08, 18.0), sharedMats.ledWhite);
    led.position.set(lx, 5.28, 0);
    group.add(led);
  }

  const fasciaMat = new THREE.MeshStandardMaterial({
    map: createFuelCanopyTexture(),
    emissive: 0xffe2be,
    emissiveMap: createFuelCanopyTexture(),
    emissiveIntensity: 0.22,
    roughness: 0.36,
  });
  registerEmissive(fasciaMat, 0.32);
  const fEast = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.48, 24.2), fasciaMat);
  fEast.position.set(10.55, 5.72, 0);
  group.add(fEast);
  const fWest = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.48, 24.2), fasciaMat);
  fWest.position.set(-5.55, 5.72, 0);
  group.add(fWest);
  const fSouth = new THREE.Mesh(new THREE.BoxGeometry(16.2, 1.48, 0.2), fasciaMat);
  fSouth.position.set(2.5, 5.72, -12.05);
  group.add(fSouth);
  const fNorth = new THREE.Mesh(new THREE.BoxGeometry(16.2, 1.48, 0.2), fasciaMat);
  fNorth.position.set(2.5, 5.72, 12.05);
  group.add(fNorth);

  // 3. Detailed Fuel Dispenser Islands with Curved Rubber Hoses (TubeGeometry!)
  const pumpRedMat = new THREE.MeshStandardMaterial({ color: 0xd93822, roughness: 0.32, metalness: 0.2 });
  const pumpBlueMat = new THREE.MeshStandardMaterial({ color: 0x1652a8, roughness: 0.32, metalness: 0.2 });
  const screenMat = new THREE.MeshStandardMaterial({
    color: 0x0a1c14,
    emissive: 0x52ffa0,
    emissiveIntensity: 1.0,
    roughness: 0.15,
  });
  registerEmissive(screenMat, 1.4);

  const hoseCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.42, 1.25, 0.2),
    new THREE.Vector3(0.68, 0.72, 0.24),
    new THREE.Vector3(0.62, 0.38, 0.12),
    new THREE.Vector3(0.44, 0.92, -0.05),
  ]);
  const hoseGeo = new THREE.TubeGeometry(hoseCurve, 10, 0.032, 6, false);

  for (const iz of [-6.0, 6.0]) {
    const island = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.24, 6.8), sharedMats.concrete);
    island.position.set(2.5, 0.12, iz);
    island.receiveShadow = true;
    group.add(island);

    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 5.2, 12), sharedMats.steelTruss);
    pillar.position.set(2.5, 2.7, iz);
    pillar.castShadow = true;
    group.add(pillar);

    // Base crash bollard ring
    const bollard = new THREE.Mesh(
      new THREE.CylinderGeometry(0.48, 0.52, 0.32, 10),
      new THREE.MeshStandardMaterial({ color: 0xf5be19, roughness: 0.5 })
    );
    bollard.position.set(2.5, 0.36, iz);
    group.add(bollard);

    for (const dz of [-1.85, 1.85]) {
      const pumpGroup = new THREE.Group();
      pumpGroup.position.set(2.5, 0.24, iz + dz);
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(0.88, 1.85, 0.62),
        dz < 0 ? pumpRedMat : pumpBlueMat
      );
      body.position.y = 0.925;
      body.castShadow = true;
      pumpGroup.add(body);

      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.18, 0.7), sharedMats.steelTruss);
      cap.position.y = 1.88;
      pumpGroup.add(cap);

      const screen = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.28, 0.66), screenMat);
      screen.position.y = 1.38;
      pumpGroup.add(screen);

      const hoseL = new THREE.Mesh(hoseGeo, sharedMats.darkMetal);
      pumpGroup.add(hoseL);
      const hoseR = new THREE.Mesh(hoseGeo, sharedMats.darkMetal);
      hoseR.rotation.y = Math.PI;
      pumpGroup.add(hoseR);

      group.add(pumpGroup);
    }

    physicsWorld.addStaticBox({
      position: { x: p.centerX + 2.5, y: p.elevation + 2.7, z: p.centerZ + iz },
      quaternion: { x: 0, y: 0, z: 0, w: 1 },
      halfExtents: { x: 1.05, y: 2.7, z: 3.15 },
      material: 'barrier',
      surface: SURFACE_TYPES.BARRIER,
    });
  }

  // 4. Illuminated Price Totem Board
  const totemMat = new THREE.MeshStandardMaterial({
    map: createPriceTotemTexture(),
    emissive: 0xffffff,
    emissiveMap: createPriceTotemTexture(),
    emissiveIntensity: 0.65,
    roughness: 0.28,
  });
  registerEmissive(totemMat, 1.25);
  const totemPole = new THREE.Mesh(new THREE.BoxGeometry(0.65, 4.5, 0.55), sharedMats.darkMetal);
  totemPole.position.set(19.5, 2.25, -28);
  totemPole.castShadow = true;
  group.add(totemPole);
  const totemSign = new THREE.Mesh(new THREE.BoxGeometry(2.8, 4.2, 0.46), totemMat);
  totemSign.position.set(19.5, 6.2, -28);
  group.add(totemSign);

  physicsWorld.addStaticBox({
    position: { x: p.centerX + 19.5, y: p.elevation + 4.1, z: p.centerZ - 28 },
    quaternion: { x: 0, y: 0, z: 0, w: 1 },
    halfExtents: { x: 0.55, y: 4.1, z: 0.45 },
    material: 'barrier',
    surface: SURFACE_TYPES.BARRIER,
  });

  // 5. Roadside Highway Dhaba with Veranda Pillars, Roof, Signboard & Outdoor Dining Tables/Chairs!
  const dhaba = new THREE.Group();
  dhaba.position.set(-16.5, 0, 0);
  const dWall = new THREE.MeshStandardMaterial({
    color: 0xf0e0c4,
    map: sharedMats.plaster.map,
    normalMap: sharedMats.plaster.normalMap,
    roughness: 0.88,
  });
  const mainRoom = new THREE.Mesh(new THREE.BoxGeometry(9.2, 4.0, 20.0), dWall);
  mainRoom.position.set(0, 2.0, 0);
  mainRoom.castShadow = true;
  mainRoom.receiveShadow = true;
  dhaba.add(mainRoom);

  const dRoof = new THREE.Mesh(new THREE.BoxGeometry(13.8, 0.36, 21.8), sharedMats.tileRoof);
  dRoof.position.set(2.0, 4.2, 0);
  dRoof.rotation.z = -0.10;
  dRoof.castShadow = true;
  dhaba.add(dRoof);

  for (const pz of [-9, -3, 3, 9]) {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 3.6, 8), dWall);
    col.position.set(7.6, 1.8, pz);
    col.castShadow = true;
    dhaba.add(col);
    physicsWorld.addStaticBox({
      position: { x: p.centerX - 16.5 + 7.6, y: p.elevation + 1.8, z: p.centerZ + pz },
      quaternion: { x: 0, y: 0, z: 0, w: 1 },
      halfExtents: { x: 0.3, y: 1.8, z: 0.3 },
      material: 'barrier',
      surface: SURFACE_TYPES.BARRIER,
    });
  }
  const dWin = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.9, 13.5), sharedMats.warmWindow);
  dWin.position.set(4.65, 1.95, 0);
  dhaba.add(dWin);

  const dSignMat = new THREE.MeshStandardMaterial({
    map: createShopSignTexture('HIGHWAY DHABA', '#9b2c1a', '#ffe39a'),
    emissive: 0xffd088,
    emissiveIntensity: 0.5,
    roughness: 0.3,
  });
  registerEmissive(dSignMat, 1.15);
  const dSign = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.35, 8.8), dSignMat);
  dSign.position.set(8.6, 4.1, 0);
  dhaba.add(dSign);

  // 3 Wooden dining tables & paired chairs along the shaded Dhaba veranda
  for (const tz of [-6.0, 0.0, 6.0]) {
    const tblTop = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.08, 1.4), sharedMats.wood);
    tblTop.position.set(6.4, 0.78, tz);
    dhaba.add(tblTop);
    const tblLeg = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.78, 0.18), sharedMats.darkMetal);
    tblLeg.position.set(6.4, 0.39, tz);
    dhaba.add(tblLeg);
    for (const cz of [-1.05, 1.05]) {
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.06, 0.55), sharedMats.wood);
      seat.position.set(6.4, 0.45, tz + cz);
      dhaba.add(seat);
    }
    physicsWorld.addStaticBox({
      position: { x: p.centerX - 16.5 + 6.4, y: p.elevation + 0.48, z: p.centerZ + tz },
      quaternion: { x: 0, y: 0, z: 0, w: 1 },
      halfExtents: { x: 0.72, y: 0.48, z: 0.72 },
      material: 'barrier',
      surface: SURFACE_TYPES.BARRIER,
    });
  }
  group.add(dhaba);

  physicsWorld.addStaticBox({
    position: { x: p.centerX - 16.5, y: p.elevation + 2.0, z: p.centerZ },
    quaternion: { x: 0, y: 0, z: 0, w: 1 },
    halfExtents: { x: 4.8, y: 2.1, z: 10.2 },
    material: 'barrier',
    surface: SURFACE_TYPES.BARRIER,
  });

  // Warm local canopy PointLight glow (disabled automatically on ECO/LOW!)
  addGlowLight(p.centerX + 2.5, p.elevation + 4.8, p.centerZ, 0xffdfb0, 18, 34);
  addGlowLight(p.centerX - 10.0, p.elevation + 3.4, p.centerZ, 0xffc478, 10, 22);

  return group;
}

/**
 * Scenic arched driveable Concrete & Timber Lake Bridge with piers & low-friction parapets.
 */
export function buildLakeBridge(b, openWorld, sharedMats, physicsWorld) {
  const group = new THREE.Group();
  const segs = 24;
  const span = b.endX - b.startX;
  const halfW = b.width * 0.5;

  const verts = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const x = b.startX + t * span;
    const y = openWorld.getBridgeDeckHeight(x);
    verts.push(x, y, b.zCenter - halfW, x, y, b.zCenter + halfW);
    uvs.push(t * 14, 0, t * 14, 1);
    if (i < segs) {
      const idx = i * 2;
      // Normal facing +Y: (idx+2 - idx) = +X, (idx+1 - idx) = +Z => (+Z) x (+X) = +Y!
      indices.push(idx, idx + 1, idx + 2, idx + 1, idx + 3, idx + 2);
    }
  }
  const deckGeo = new THREE.BufferGeometry();
  deckGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  deckGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  deckGeo.setIndex(indices);
  deckGeo.computeVertexNormals();
  const deckMesh = new THREE.Mesh(deckGeo, sharedMats.concrete);
  deckMesh.receiveShadow = true;
  deckMesh.castShadow = true;
  group.add(deckMesh);

  // Side timber/stone parapets & solid under-deck slab physics
  for (let i = 0; i < segs; i++) {
    const x0 = b.startX + (i / segs) * span;
    const x1 = b.startX + ((i + 1) / segs) * span;
    const y0 = openWorld.getBridgeDeckHeight(x0);
    const y1 = openWorld.getBridgeDeckHeight(x1);
    const xm = (x0 + x1) * 0.5;
    const ym = (y0 + y1) * 0.5;
    const len = Math.hypot(x1 - x0, y1 - y0);
    const pitch = Math.atan2(y1 - y0, x1 - x0);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), pitch);

    physicsWorld.addStaticBox({
      position: { x: xm, y: ym - 0.55, z: b.zCenter },
      quaternion: q,
      halfExtents: { x: len * 0.5 + 0.15, y: 0.55, z: halfW + 0.2 },
      material: 'road',
      surface: SURFACE_TYPES.BRIDGE,
    });

    // Parapet rails on north/south edges
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(len + 0.2, 0.92, 0.36), sharedMats.wood);
      rail.position.set(xm, ym + 0.46, b.zCenter + side * (halfW + 0.12));
      rail.quaternion.copy(q);
      rail.castShadow = true;
      group.add(rail);

      physicsWorld.addStaticBox({
        position: { x: xm, y: ym + 0.55, z: b.zCenter + side * (halfW + 0.28) },
        quaternion: q,
        halfExtents: { x: len * 0.5 + 0.15, y: 0.65, z: 0.28 },
        material: 'barrier',
        surface: SURFACE_TYPES.BARRIER,
      });
    }

    // Concrete piers plunging down into the lakebed
    if (i % 4 === 2) {
      for (const pz of [-halfW + 1.2, halfW - 1.2]) {
        const pier = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.78, ym + 2.8, 8), sharedMats.concrete);
        pier.position.set(xm, (ym - 2.8) * 0.5, b.zCenter + pz);
        pier.castShadow = true;
        group.add(pier);
      }
    }
  }

  return group;
}

/**
 * Creates a single merged multi-branch trunk BufferGeometry (main trunk splitting into 4 limbs)
 * WITH cylindrical UV coordinates so fissured bark PBR albedo & normal maps wrap naturally!
 */
export function createMultiBranchTrunkGeometry() {
  const parts = [];
  const pushGeo = (geo) => {
    parts.push(geo.index ? geo.toNonIndexed() : geo);
  };

  const main = new THREE.CylinderGeometry(0.16, 0.36, 3.6, 8);
  main.translate(0, 1.8, 0);
  // Tile bark vertically twice along main trunk
  const mUv = main.attributes.uv;
  for (let i = 0; i < mUv.count; i++) mUv.setXY(i, mUv.getX(i) * 1.5, mUv.getY(i) * 1.6);
  pushGeo(main);

  // Subtle flared root buttresses at ground level
  const roots = new THREE.CylinderGeometry(0.32, 0.56, 0.72, 7);
  roots.translate(0, 0.30, 0);
  pushGeo(roots);

  const branches = [
    { rotZ: 0.54, rotY: 0.15, x: 0.56, y: 3.45, z: 0.12, h: 2.35 },
    { rotZ: -0.48, rotY: 1.95, x: -0.42, y: 3.35, z: 0.44, h: 2.15 },
    { rotZ: 0.46, rotY: -1.85, x: -0.22, y: 3.60, z: -0.48, h: 2.05 },
    { rotZ: -0.28, rotY: -0.55, x: 0.12, y: 3.95, z: 0.08, h: 1.95 },
  ];
  for (const br of branches) {
    const g = new THREE.CylinderGeometry(0.065, 0.15, br.h, 6);
    g.rotateZ(br.rotZ);
    g.rotateY(br.rotY);
    g.translate(br.x, br.y, br.z);
    pushGeo(g);
  }

  let totalVerts = 0;
  for (const g of parts) totalVerts += g.attributes.position.count;
  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);
  let off3 = 0;
  let off2 = 0;
  for (const g of parts) {
    pos.set(g.attributes.position.array, off3);
    norm.set(g.attributes.normal.array, off3);
    uv.set(g.attributes.uv.array, off2);
    off3 += g.attributes.position.array.length;
    off2 += g.attributes.uv.array.length;
    g.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return merged;
}

function mergeNonIndexedParts(parts) {
  let totalVerts = 0;
  for (const g of parts) totalVerts += g.attributes.position.count;
  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);
  let off3 = 0;
  let off2 = 0;
  for (const g of parts) {
    pos.set(g.attributes.position.array, off3);
    norm.set(g.attributes.normal.array, off3);
    uv.set(g.attributes.uv.array, off2);
    off3 += g.attributes.position.array.length;
    off2 += g.attributes.uv.array.length;
    g.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return merged;
}

/**
 * Builds a single organic tree crown geometry composed of 16 angled, gently cupped
 * alpha-cutout leaf-card planes arranged around the branch tips (ZERO blob dodecahedrons!).
 * Uses radial upward-biased normals so sunlit shading wraps smoothly around the whole canopy.
 */
export function createLeafCrownGeometry() {
  const parts = [];
  const makeCard = (cx, cy, cz, size, rotX, rotY, rotZ) => {
    const plane = new THREE.PlaneGeometry(size, size, 2, 2);
    // Subtle organic dish curvature so leaf clusters catch golden sunlight from every angle
    const p = plane.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const lx = p.getX(i);
      const ly = p.getY(i);
      const bend = -0.18 * (lx * lx + ly * ly) / Math.max(0.1, size * 0.5);
      p.setZ(i, bend);
    }
    plane.rotateX(rotX);
    plane.rotateY(rotY);
    plane.rotateZ(rotZ);
    plane.translate(cx, cy, cz);

    // Blend outward/upward hemispherical normal for natural soft foliage lighting (no flat card seams!)
    const n = plane.attributes.normal;
    const v = new THREE.Vector3();
    const crownCenter = new THREE.Vector3(0, 4.35, 0);
    for (let i = 0; i < p.count; i++) {
      v.set(p.getX(i), p.getY(i) + 0.65, p.getZ(i)).sub(crownCenter).normalize();
      n.setXYZ(i, v.x, Math.max(0.28, v.y), v.z);
    }
    n.needsUpdate = true;
    parts.push(plane.toNonIndexed());
    plane.dispose();
  };

  // Lower skirt branch clusters (wider lush silhouette)
  const ring = [
    [1.45, 3.85, 0.28, 3.55, -0.35, 0.4, 0.2],
    [-1.35, 3.95, 0.68, 3.45, 0.32, 1.5, -0.18],
    [-0.48, 3.8, -1.42, 3.5, -0.28, 2.6, 0.22],
    [1.02, 4.15, -1.12, 3.35, 0.36, -0.9, -0.15],
    [-1.02, 4.2, -0.58, 3.35, -0.4, 0.9, 0.12],
    [0.38, 4.1, 1.46, 3.4, 0.28, -0.2, 0.18],
  ];
  for (const args of ring) makeCard(...args);

  // Mid canopy cross-layered volume cards
  const mid = [
    [1.02, 4.95, 0.52, 3.4, -0.62, 0.7, 0.25],
    [-0.92, 5.1, 0.68, 3.35, 0.58, 2.1, -0.2],
    [-0.28, 4.88, -1.02, 3.45, -0.55, -1.3, 0.15],
    [0.68, 5.2, -0.68, 3.25, 0.6, 3.0, -0.22],
    [0.05, 4.78, 0.08, 3.85, -0.25, 1.15, 0.08],
    [-0.08, 4.85, -0.05, 3.75, 0.22, -0.45, -0.12],
  ];
  for (const args of mid) makeCard(...args);

  // Upper airy crown cap cards
  const top = [
    [0.25, 5.9, 0.15, 3.2, -1.08, 0.3, 0.15],
    [-0.35, 5.8, -0.22, 3.1, -0.96, 2.15, -0.18],
    [0.05, 6.32, 0.02, 2.75, -0.52, 1.1, 0.1],
    [-0.12, 6.24, 0.18, 2.65, 0.5, -1.2, -0.14],
  ];
  for (const args of top) makeCard(...args);

  return mergeNonIndexedParts(parts);
}

/**
 * Crossed curved shrub cards (replaces blocky dodecahedron bushes!).
 */
export function createBushClusterGeometry() {
  const parts = [];
  const angles = [0, 0.95, 1.95, 2.8];
  for (let i = 0; i < angles.length; i++) {
    const plane = new THREE.PlaneGeometry(1.75, 1.25, 1, 1);
    plane.translate(0, 0.56, 0);
    plane.rotateX(i % 2 === 0 ? -0.16 : 0.18);
    plane.rotateY(angles[i]);
    const n = plane.attributes.normal;
    for (let k = 0; k < n.count; k++) n.setXYZ(k, Math.sin(angles[i]) * 0.25, 0.92, Math.cos(angles[i]) * 0.25);
    parts.push(plane.toNonIndexed());
    plane.dispose();
  }
  const cap = new THREE.PlaneGeometry(1.45, 1.45, 1, 1);
  cap.rotateX(-Math.PI / 2 + 0.12);
  cap.translate(0, 0.72, 0);
  parts.push(cap.toNonIndexed());
  cap.dispose();
  return mergeNonIndexedParts(parts);
}

/**
 * Crossed 3-plane meadow grass blade tuft geometry (replaces ConeGeometry tufts!).
 */
export function createGrassTuftGeometry() {
  const parts = [];
  for (let i = 0; i < 3; i++) {
    const plane = new THREE.PlaneGeometry(0.95, 0.85, 1, 1);
    plane.translate(0, 0.39, 0);
    plane.rotateY((i * Math.PI) / 3);
    const n = plane.attributes.normal;
    for (let k = 0; k < n.count; k++) n.setXYZ(k, 0, 1, 0);
    parts.push(plane.toNonIndexed());
    plane.dispose();
  }
  return mergeNonIndexedParts(parts);
}

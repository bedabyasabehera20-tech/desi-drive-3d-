import * as THREE from 'three';
import { DEFAULT_PHYSICS_CONFIG } from '../physics/physicsConfig.js';
import { createDustParticleTexture } from '../world/textures.js';

/**
 * Procedural 3D sporty compact fastback sedan ("Desi GT") crafted for low draw calls
 * (~22 core meshes with shared PBR materials) and crisp reflections at 60 FPS on mobile.
 *
 * Geometry layout (car faces +Z, +Y up, +X left, -X right):
 *  - Lower body hull sits tightly over the 4 wheels (zero lifted gap!)
 *  - Separate tapered greenhouse cabin with crisp dark tinted wrap-around glass
 *  - Gloss-black panoramic roof + shark-fin antenna + lip spoiler
 *  - Flush matte wheel arches aligned along the wheel axle (X-axis!)
 *  - Twin DRL projector headlights + full-width LED tail bar + brake/reverse lamps
 *  - 4 suspension-synced 5-spoke alloy wheels + brake calipers
 *  - Pooled instanced rear tire skid marks for drifting & hard braking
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

    // Shared PBR materials
    this.materials = {
      paint: new THREE.MeshPhysicalMaterial({
        color: 0xd13c20, // Metallic Sunset Copper-Red
        metalness: 0.68,
        roughness: 0.24,
        clearcoat: 1.0,
        clearcoatRoughness: 0.08,
      }),
      trim: new THREE.MeshStandardMaterial({
        color: 0x16191f,
        metalness: 0.30,
        roughness: 0.62,
      }),
      glossBlack: new THREE.MeshPhysicalMaterial({
        color: 0x0e1116,
        metalness: 0.6,
        roughness: 0.14,
        clearcoat: 0.95,
      }),
      glass: new THREE.MeshPhysicalMaterial({
        color: 0x0e1d2b,
        metalness: 0.22,
        roughness: 0.06,
        clearcoat: 1.0,
        reflectivity: 1.0,
        transparent: true,
        opacity: 0.92,
      }),
      alloy: new THREE.MeshStandardMaterial({
        color: 0xd2d8e2,
        metalness: 0.9,
        roughness: 0.2,
      }),
      tire: new THREE.MeshStandardMaterial({
        color: 0x181a1e,
        metalness: 0.04,
        roughness: 0.9,
      }),
      caliper: new THREE.MeshStandardMaterial({
        color: 0xe63b22,
        metalness: 0.5,
        roughness: 0.3,
      }),
      headlight: new THREE.MeshStandardMaterial({
        color: 0xfff8e8,
        emissive: 0xfff0c8,
        emissiveIntensity: 0.6,
        roughness: 0.1,
      }),
      drl: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0xeaf4ff,
        emissiveIntensity: 1.35,
        roughness: 0.1,
      }),
      taillight: new THREE.MeshStandardMaterial({
        color: 0x6b0b0b,
        emissive: 0xd61a1a,
        emissiveIntensity: 0.55,
        roughness: 0.18,
      }),
      reverseLight: new THREE.MeshStandardMaterial({
        color: 0xaab0b8,
        emissive: 0xffffff,
        emissiveIntensity: 0.0,
        roughness: 0.2,
      }),
      plate: this._createPlateMaterial('DD 01 NH44'),
    };

    this._buildBody();
    this._buildCabin();
    this._buildDetails();
    this._buildContactShadow();

    // 4 independent wheel visual groups
    this.wheels = [];
    for (let i = 0; i < 4; i++) {
      const wheelGroup = this._buildWheel(config.wheels.radius, config.wheels.width);
      this.scene.add(wheelGroup);
      this.wheels.push(wheelGroup);
    }

    this._initSkidPool();

    // Camera anchor locals (+Z forward)
    // Hood cam sits cleanly above the front hood edge looking down the road
    this.hoodAnchorLocal = new THREE.Vector3(0, 0.72, 1.05);
    this.chaseAnchorLocal = new THREE.Vector3(0, 2.85, -6.8);
  }

  _buildBody() {
    // 1. Lower sculpted beltline hull (sits low right over the axles: y=-0.18 .. +0.34)
    const hullShape = new THREE.Shape();
    // Shape plane (x, y) gets rotated -90° around Y so shape +X -> car +Z (forward)!
    hullShape.moveTo(-2.12, -0.17); // rear diffuser lower corner
    hullShape.lineTo(2.10, -0.17);  // front splitter lower corner
    hullShape.lineTo(2.16, 0.08);   // front bumper face
    hullShape.lineTo(2.04, 0.24);   // headlamp brow
    hullShape.lineTo(0.95, 0.34);   // sculpted hood rising gently to cowl
    hullShape.lineTo(-1.72, 0.38);  // high sporty beltline to rear deck
    hullShape.lineTo(-2.10, 0.34);  // rear trunk deck lip
    hullShape.lineTo(-2.16, 0.06);  // rear bumper crest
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
    this.bodyGroup.add(hullMesh);

    // 2. Sculpted center hood power-dome bulge (adds sharp highlights in Hood Cam & Chase!)
    const hoodDome = new THREE.Mesh(
      new THREE.BoxGeometry(1.16, 0.05, 1.02),
      this.materials.paint
    );
    hoodDome.position.set(0, 0.34, 1.48);
    hoodDome.rotation.x = 0.08;
    hoodDome.receiveShadow = true;
    this.bodyGroup.add(hoodDome);

    // 3. Lower matte aero side skirts & underbody tray
    const skirt = new THREE.Mesh(
      new THREE.BoxGeometry(1.88, 0.10, 4.30),
      this.materials.trim
    );
    skirt.position.set(0, -0.21, 0.0);
    skirt.castShadow = true;
    this.bodyGroup.add(skirt);

    // 4. Flush body-hugging dark wheel-well arch liners (aligned along X wheel axle!)
    const wellGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.25, 16, 1, false, 0, Math.PI);
    // Cylinder axis = Y -> rotateZ(Math.PI/2) puts axis along X, open arc curves UP (+Y) over tire!
    wellGeo.rotateZ(Math.PI / 2);
    const wellCoords = [
      [0.82, -0.22, 1.38],
      [-0.82, -0.22, 1.38],
      [0.82, -0.22, -1.34],
      [-0.82, -0.22, -1.34],
    ];
    for (const [x, y, z] of wellCoords) {
      const well = new THREE.Mesh(wellGeo, this.materials.trim);
      well.position.set(x, y, z);
      this.bodyGroup.add(well);
    }
  }

  _buildCabin() {
    // Tapered dark glass greenhouse extruded separately so windows are 100% crisp & visible!
    const glassShape = new THREE.Shape();
    glassShape.moveTo(-1.66, 0.35);  // rear glass base
    glassShape.lineTo(0.96, 0.33);   // windshield cowl base
    glassShape.lineTo(0.24, 0.84);   // windshield top header
    glassShape.lineTo(-0.98, 0.86);  // fastback roof trailing edge
    glassShape.closePath();

    const glassGeo = new THREE.ExtrudeGeometry(glassShape, {
      depth: 1.44,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.02,
      bevelSegments: 2,
    });
    glassGeo.translate(0, 0, -0.72);
    glassGeo.rotateY(-Math.PI / 2);

    const glassMesh = new THREE.Mesh(glassGeo, this.materials.glass);
    glassMesh.castShadow = true;
    this.bodyGroup.add(glassMesh);

    // Gloss-black panoramic roof cap resting cleanly on top of the greenhouse
    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(1.48, 0.055, 1.28),
      this.materials.glossBlack
    );
    roof.position.set(0, 0.88, -0.37);
    roof.castShadow = true;
    roof.receiveShadow = true;
    this.bodyGroup.add(roof);

    // Crisp body-colored C-pillars framing the rear fastback glass
    for (const side of [-1, 1]) {
      const cPillar = new THREE.Mesh(
        new THREE.BoxGeometry(0.11, 0.56, 0.16),
        this.materials.paint
      );
      cPillar.position.set(side * 0.72, 0.62, -1.28);
      cPillar.rotation.x = 0.88;
      this.bodyGroup.add(cPillar);

      // Subtle gloss-black B-pillar divider between front & rear side windows
      const bPillar = new THREE.Mesh(
        new THREE.BoxGeometry(0.04, 0.46, 0.10),
        this.materials.glossBlack
      );
      bPillar.position.set(side * 0.77, 0.60, -0.22);
      this.bodyGroup.add(bPillar);
    }

    // Shark-fin roof antenna
    const finGeo = new THREE.ConeGeometry(0.048, 0.15, 4);
    finGeo.scale(0.45, 1.0, 1.6);
    const fin = new THREE.Mesh(finGeo, this.materials.glossBlack);
    fin.position.set(0, 0.96, -0.82);
    this.bodyGroup.add(fin);
  }

  _buildDetails() {
    // Sleek rear gloss-black lip spoiler
    const spoiler = new THREE.Mesh(
      new THREE.BoxGeometry(1.58, 0.06, 0.22),
      this.materials.glossBlack
    );
    spoiler.position.set(0, 0.44, -2.08);
    spoiler.rotation.x = -0.18;
    spoiler.castShadow = true;
    this.bodyGroup.add(spoiler);

    // Aerodynamic side mirrors
    for (const side of [-1, 1]) {
      const mirror = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.095, 0.16),
        this.materials.glossBlack
      );
      mirror.position.set(side * 0.94, 0.42, 0.56);
      mirror.castShadow = true;
      this.bodyGroup.add(mirror);
    }

    // Front dark honeycomb intake grille
    const grille = new THREE.Mesh(
      new THREE.BoxGeometry(1.26, 0.22, 0.08),
      this.materials.trim
    );
    grille.position.set(0, -0.02, 2.18);
    this.bodyGroup.add(grille);

    // Twin front projector headlights + crisp white DRL strips
    for (const side of [-1, 1]) {
      const hl = new THREE.Mesh(
        new THREE.BoxGeometry(0.36, 0.10, 0.08),
        this.materials.headlight
      );
      hl.position.set(side * 0.66, 0.17, 2.15);
      hl.rotation.y = side * -0.14;
      this.bodyGroup.add(hl);

      const drl = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.028, 0.09),
        this.materials.drl
      );
      drl.position.set(side * 0.66, 0.23, 2.15);
      drl.rotation.y = side * -0.14;
      this.bodyGroup.add(drl);
    }

    // Full-width connected rear LED tail light bar + reactive reverse LEDs
    const tailHousing = new THREE.Mesh(
      new THREE.BoxGeometry(1.74, 0.12, 0.07),
      this.materials.glossBlack
    );
    tailHousing.position.set(0, 0.24, -2.18);
    this.bodyGroup.add(tailHousing);

    const tailBar = new THREE.Mesh(
      new THREE.BoxGeometry(1.66, 0.068, 0.08),
      this.materials.taillight
    );
    tailBar.position.set(0, 0.24, -2.19);
    this.bodyGroup.add(tailBar);

    // Center high-mount stop lamp (third brake light bar under spoiler!)
    const thirdBrake = new THREE.Mesh(
      new THREE.BoxGeometry(0.62, 0.032, 0.06),
      this.materials.taillight
    );
    thirdBrake.position.set(0, 0.44, -2.16);
    this.bodyGroup.add(thirdBrake);

    // Subtle soft red emissive glow sprites on rear tail lamps when braking
    const glowCanvas = document.createElement('canvas');
    glowCanvas.width = 64;
    glowCanvas.height = 64;
    const gctx = glowCanvas.getContext('2d');
    const gg = gctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    gg.addColorStop(0, 'rgba(255, 38, 28, 0.85)');
    gg.addColorStop(0.5, 'rgba(255, 20, 12, 0.28)');
    gg.addColorStop(1, 'rgba(255, 10, 10, 0)');
    gctx.fillStyle = gg;
    gctx.fillRect(0, 0, 64, 64);
    const glowMat = new THREE.SpriteMaterial({
      map: new THREE.CanvasTexture(glowCanvas),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      opacity: 0,
    });
    this.brakeGlowMat = glowMat;
    for (const side of [-0.62, 0.62]) {
      const sprite = new THREE.Sprite(glowMat);
      sprite.position.set(side, 0.24, -2.28);
      sprite.scale.set(0.95, 0.55, 1);
      this.bodyGroup.add(sprite);
    }

    for (const side of [-1, 1]) {
      const rev = new THREE.Mesh(
        new THREE.BoxGeometry(0.20, 0.048, 0.085),
        this.materials.reverseLight
      );
      rev.position.set(side * 0.56, 0.16, -2.19);
      this.bodyGroup.add(rev);
    }

    // Rear sport diffuser + dual chrome exhaust tips
    const diffuser = new THREE.Mesh(
      new THREE.BoxGeometry(1.56, 0.15, 0.12),
      this.materials.trim
    );
    diffuser.position.set(0, -0.15, -2.16);
    this.bodyGroup.add(diffuser);

    const pipeGeo = new THREE.CylinderGeometry(0.052, 0.052, 0.16, 12);
    pipeGeo.rotateX(Math.PI / 2);
    for (const side of [-0.52, 0.52]) {
      const pipe = new THREE.Mesh(pipeGeo, this.materials.alloy);
      pipe.position.set(side, -0.15, -2.23);
      this.bodyGroup.add(pipe);
    }

    // Crisp license plates ("DD 01 NH44")
    const plateGeo = new THREE.PlaneGeometry(0.54, 0.13);
    const frontPlate = new THREE.Mesh(plateGeo, this.materials.plate);
    frontPlate.position.set(0, -0.02, 2.235);
    this.bodyGroup.add(frontPlate);

    const rearPlate = new THREE.Mesh(plateGeo, this.materials.plate);
    rearPlate.position.set(0, 0.05, -2.225);
    rearPlate.rotation.y = Math.PI;
    this.bodyGroup.add(rearPlate);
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
    const rim = new THREE.Mesh(rimGeo, this.materials.trim);
    group.add(rim);

    // 5-spoke silver machined alloys
    const spokeGeo = new THREE.BoxGeometry(width + 0.036, radius * 1.18, 0.052);
    for (let s = 0; s < 5; s++) {
      const angle = (s / 5) * Math.PI * 2;
      const spoke = new THREE.Mesh(spokeGeo, this.materials.alloy);
      spoke.rotation.x = angle;
      group.add(spoke);
    }

    const hubGeo = new THREE.CylinderGeometry(radius * 0.2, radius * 0.2, width + 0.055, 12);
    hubGeo.rotateZ(Math.PI / 2);
    const hub = new THREE.Mesh(hubGeo, this.materials.alloy);
    group.add(hub);

    const caliper = new THREE.Mesh(
      new THREE.BoxGeometry(width * 0.65, 0.13, 0.10),
      this.materials.caliper
    );
    caliper.position.set(0, 0.04, 0.13);
    group.add(caliper);

    return group;
  }

  _buildContactShadow() {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    const grad = ctx.createRadialGradient(64, 64, 14, 64, 64, 62);
    grad.addColorStop(0, 'rgba(6, 8, 12, 0.62)');
    grad.addColorStop(0.55, 'rgba(6, 8, 12, 0.28)');
    grad.addColorStop(1, 'rgba(6, 8, 12, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);

    const tex = new THREE.CanvasTexture(canvas);
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    });
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 5.25), mat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = -0.34;
    this.contactShadow = shadow;
    this.root.add(shadow);
  }

  _createPlateMaterial(text) {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#f2f4f7';
    ctx.fillRect(0, 0, 256, 64);
    ctx.fillStyle = '#14448c';
    ctx.fillRect(0, 0, 28, 64);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 14px sans-serif';
    ctx.fillText('IND', 2, 48);
    ctx.strokeStyle = '#1c2026';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, 252, 60);
    ctx.fillStyle = '#111418';
    ctx.font = 'bold 34px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 140, 34);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.35, metalness: 0.1 });
  }

  _initSkidPool() {
    this.skidMax = 140;
    this.skidIndex = 0;
    this.skidGeo = new THREE.PlaneGeometry(0.28, 0.72);
    this.skidGeo.rotateX(-Math.PI / 2);
    this.skidMat = new THREE.MeshBasicMaterial({
      color: 0x0b0d10,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.skidMesh = new THREE.InstancedMesh(this.skidGeo, this.skidMat, this.skidMax);
    this.skidMesh.frustumCulled = false;
    this.skidMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < this.skidMax; i++) {
      this.skidMesh.setMatrixAt(i, zeroMat);
    }
    this.skidMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.skidMesh);

    this._skidTimer = 0;
    this._dummyMatrix = new THREE.Matrix4();
    this._dummyQuat = new THREE.Quaternion();
    this._dummyPos = new THREE.Vector3();
    this._dummyScale = new THREE.Vector3(1, 1, 1);

    // Lightweight pooled dusty tire particles (off-road dirt/grass plumes + subtle drift smoke)
    this.dustMax = 56;
    this.dustCursor = 0;
    this.dustTimer = 0;
    this.dustGeo = new THREE.PlaneGeometry(1.0, 1.0);
    this.dustMat = new THREE.MeshBasicMaterial({
      map: createDustParticleTexture(),
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.dustMesh = new THREE.InstancedMesh(this.dustGeo, this.dustMat, this.dustMax);
    this.dustMesh.frustumCulled = false;
    this.dustMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.dustPool = [];
    const white = new THREE.Color(0xcab28c);
    for (let i = 0; i < this.dustMax; i++) {
      this.dustMesh.setMatrixAt(i, zeroMat);
      this.dustMesh.setColorAt(i, white);
      this.dustPool.push({ active: false, life: 0, maxLife: 0.65, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 0.5 });
    }
    this.dustMesh.instanceMatrix.needsUpdate = true;
    if (this.dustMesh.instanceColor) this.dustMesh.instanceColor.needsUpdate = true;
    this.scene.add(this.dustMesh);
    this._dustColorDirt = new THREE.Color(0xc8ab7e);
    this._dustColorGrass = new THREE.Color(0xa6a56e);
    this._dustColorSmoke = new THREE.Color(0xe6e8eb);
  }

  sync(vehiclePhysics, dt, headlightsOn = false) {
    const body = vehiclePhysics.chassisBody;
    this.root.position.set(body.position.x, body.position.y, body.position.z);
    this.root.quaternion.set(
      body.quaternion.x,
      body.quaternion.y,
      body.quaternion.z,
      body.quaternion.w
    );

    const tel = vehiclePhysics.telemetry;

    // Vivid reactive brake lamps (tail bar + CHMSL + soft red glow) & reverse white LEDs
    const brakeActive = tel.isBraking;
    this.materials.taillight.emissiveIntensity = brakeActive ? 4.2 : headlightsOn ? 1.2 : 0.45;
    if (this.brakeGlowMat) {
      this.brakeGlowMat.opacity = brakeActive ? 0.65 : 0.0;
    }
    this.materials.reverseLight.emissiveIntensity = tel.isReversing ? 3.0 : 0.0;
    this.materials.headlight.emissiveIntensity = headlightsOn ? 2.8 : 0.6;

    const v = vehiclePhysics.vehicle;
    let avgContactY = body.position.y - 0.68;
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

    // Tire skid marks during drifting OR hard braking on asphalt/plaza/dirt
    const hardBrake = tel.isBraking && tel.brakeBlend > 0.6 && tel.speedKmh > 22;
    this._skidTimer += dt;
    if ((tel.isDrifting || hardBrake || (tel.handbrake && tel.speedKmh > 12)) && this._skidTimer >= 0.032) {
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

    // Emit & animate dusty off-road tire plumes (and light white tire smoke on asphalt drifts)
    this.dustTimer += dt;
    const emitDust = tel.isOffRoad && tel.speedKmh > 10;
    const emitSmoke = !tel.isOffRoad && (tel.isDrifting || (hardBrake && tel.speedKmh > 40));
    if ((emitDust || emitSmoke) && this.dustTimer >= 0.045) {
      this.dustTimer = 0;
      const col = emitSmoke
        ? this._dustColorSmoke
        : tel.surface === 'grass'
          ? this._dustColorGrass
          : this._dustColorDirt;
      for (const idx of [2, 3]) {
        const w = v.wheelInfos[idx];
        if (!w.isInContact) continue;
        const hp = w.raycastResult.hitPointWorld;
        const p = this.dustPool[this.dustCursor];
        p.active = true;
        p.life = 0;
        p.maxLife = emitSmoke ? 0.52 : 0.72;
        p.x = hp.x + (Math.random() - 0.5) * 0.25;
        p.y = hp.y + 0.22;
        p.z = hp.z + (Math.random() - 0.5) * 0.25;
        p.vx = (Math.random() - 0.5) * 1.1;
        p.vy = 0.8 + Math.random() * 0.9;
        p.vz = (Math.random() - 0.5) * 1.1;
        p.size = emitSmoke ? 0.55 : 0.72 + Math.min(0.6, tel.speedKmh * 0.008);
        this.dustMesh.setColorAt(this.dustCursor, col);
        this.dustCursor = (this.dustCursor + 1) % this.dustMax;
      }
      if (this.dustMesh.instanceColor) this.dustMesh.instanceColor.needsUpdate = true;
    }

    let dustDirty = false;
    for (let i = 0; i < this.dustMax; i++) {
      const p = this.dustPool[i];
      if (!p.active) continue;
      dustDirty = true;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        this._dummyMatrix.makeScale(0, 0, 0);
        this.dustMesh.setMatrixAt(i, this._dummyMatrix);
        continue;
      }
      const t = p.life / p.maxLife;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const sc = p.size * (0.65 + t * 1.5) * (1.0 - t * 0.55);
      this._dummyPos.set(p.x, p.y, p.z);
      this._dummyQuat.copy(this.root.quaternion);
      this._dummyScale.set(sc, sc, sc);
      this._dummyMatrix.compose(this._dummyPos, this._dummyQuat, this._dummyScale);
      this.dustMesh.setMatrixAt(i, this._dummyMatrix);
    }
    this._dummyScale.set(1, 1, 1);
    if (dustDirty) {
      this.dustMesh.instanceMatrix.needsUpdate = true;
    }
  }

  clearSkidMarks() {
    const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < this.skidMax; i++) {
      this.skidMesh.setMatrixAt(i, zeroMat);
    }
    this.skidMesh.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < this.dustMax; i++) {
      this.dustPool[i].active = false;
      this.dustMesh.setMatrixAt(i, zeroMat);
    }
    this.dustMesh.instanceMatrix.needsUpdate = true;
  }
}

import * as THREE from 'three';

/**
 * Instanced World NPCs (42 varied villagers, fuel attendants, bazaar shoppers & travelers).
 * Built with just 4 synchronized InstancedMesh parts (4 draw calls total for ALL 42 NPCs!):
 *  - heads, torsos, legs, hair/turbans/dupatta accents
 * Features varied heights, clothing colors, orientations, idle breathing sway & safe patrol walks.
 */
export class NPCSystem {
  constructor(scene, openWorldData, worldConfig) {
    this.scene = scene;
    this.openWorld = openWorldData;
    this.config = worldConfig;
    this.npcs = [];
    this._dummy = new THREE.Object3D();
    this._build();
  }

  _build() {
    const p = this.config.petrolPlaza;
    const spots = [];

    // 1. Fuel attendants & customers around Petrol Pump & Highway Dhaba (strictly off main driving lanes!)
    spots.push(
      { x: p.centerX + 5.2, z: p.centerZ - 5.5, walkR: 1.8, role: 'attendant' },
      { x: p.centerX + 5.2, z: p.centerZ + 6.5, walkR: 1.6, role: 'attendant' },
      { x: p.centerX - 0.5, z: p.centerZ - 6.0, walkR: 0.9, role: 'attendant' },
      { x: p.centerX - 0.5, z: p.centerZ + 6.0, walkR: 0.9, role: 'attendant' },
      { x: p.centerX - 10.2, z: p.centerZ - 6.2, walkR: 0.4 },
      { x: p.centerX - 10.2, z: p.centerZ - 0.2, walkR: 0.4 },
      { x: p.centerX - 10.2, z: p.centerZ + 6.2, walkR: 0.4 },
      { x: p.centerX - 8.5, z: p.centerZ - 11.5, walkR: 2.5 },
      { x: p.centerX - 8.5, z: p.centerZ + 12.5, walkR: 2.2 },
      { x: p.centerX - 11.5, z: p.centerZ + 19.0, walkR: 3.0 }
    );

    // 2. Village Bazaar shoppers & villagers outside each building
    for (const b of this.config.villageBuildings) {
      const fx = Math.sin(b.rot);
      const fz = Math.cos(b.rot);
      spots.push(
        { x: b.x + fx * 6.8 + fz * 1.6, z: b.z + fz * 6.8 - fx * 1.6, walkR: 1.8 },
        { x: b.x + fx * 7.4 - fz * 2.2, z: b.z + fz * 7.4 + fx * 2.2, walkR: 1.4 },
        { x: b.x + fx * 9.0, z: b.z + fz * 9.0, walkR: 3.2 }
      );
    }

    // 3. Lake shore walkers & bridge sightseers (on dry bank outside roadway!)
    for (let i = 0; i < 11; i++) {
      const a = (i / 11) * Math.PI * 2;
      const sx = this.config.water.lakeCenterX + Math.cos(a) * (this.config.water.lakeRadiusX + 14);
      const sz = this.config.water.lakeCenterZ + Math.sin(a) * (this.config.water.lakeRadiusZ + 12);
      if (this.openWorld.getClearanceFromCorridors(sx, sz) > 4.0) {
        spots.push({ x: sx, z: sz, walkR: 2.6 });
      }
    }

    const count = spots.length;
    const clothingPalette = [0xe85a2a, 0x1d68b8, 0x268255, 0xeadfc8, 0xc62d3b, 0xdf9f18, 0x3b4450, 0x9b4d7c];
    const skinPalette = [0xa86f4c, 0xbd845e, 0x8f5b3c, 0xc8926a];
    const accentPalette = [0x1c1816, 0xf2b705, 0xd13822, 0xf4eee0, 0x205d8e];

    const headGeo = new THREE.SphereGeometry(0.18, 8, 6);
    const torsoGeo = new THREE.CylinderGeometry(0.22, 0.27, 0.72, 8);
    const legGeo = new THREE.CylinderGeometry(0.14, 0.16, 0.78, 8);
    const hatGeo = new THREE.CylinderGeometry(0.19, 0.21, 0.14, 8);

    const stdMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78 });
    this.heads = new THREE.InstancedMesh(headGeo, stdMat, count);
    this.torsos = new THREE.InstancedMesh(torsoGeo, stdMat, count);
    this.legs = new THREE.InstancedMesh(legGeo, stdMat, count);
    this.hats = new THREE.InstancedMesh(hatGeo, stdMat, count);

    [this.heads, this.torsos, this.legs, this.hats].forEach((m) => {
      m.castShadow = true;
      m.frustumCulled = false;
      this.scene.add(m);
    });

    const tmpColor = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const s = spots[i];
      const scale = 0.88 + ((i * 37) % 23) * 0.01;
      this.npcs.push({
        baseX: s.x,
        baseZ: s.z,
        walkR: s.walkR || 0,
        speed: 0.45 + ((i * 19) % 11) * 0.05,
        phase: i * 1.37,
        scale,
        facing: (i * 1.1) % (Math.PI * 2),
      });

      tmpColor.setHex(skinPalette[i % skinPalette.length]);
      this.heads.setColorAt(i, tmpColor);

      tmpColor.setHex(s.role === 'attendant' ? 0x1652a8 : clothingPalette[i % clothingPalette.length]);
      this.torsos.setColorAt(i, tmpColor);

      tmpColor.setHex(s.role === 'attendant' ? 0x262d38 : i % 2 === 0 ? 0x2f3640 : 0x5c4738);
      this.legs.setColorAt(i, tmpColor);

      tmpColor.setHex(s.role === 'attendant' ? 0xe85a2a : accentPalette[i % accentPalette.length]);
      this.hats.setColorAt(i, tmpColor);
    }

    [this.heads, this.torsos, this.legs, this.hats].forEach((m) => {
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    });

    this.time = 0;
    this.update(0);
  }

  update(dt) {
    this.time += dt;
    const d = this._dummy;

    for (let i = 0; i < this.npcs.length; i++) {
      const n = this.npcs[i];
      const ang = this.time * n.speed * 0.35 + n.phase;
      const wx = n.baseX + Math.cos(ang) * n.walkR;
      const wz = n.baseZ + Math.sin(ang * 0.8) * n.walkR * 0.6;
      const wy = this.openWorld.getDrivableHeight(wx, wz);

      // Gentle breathing bob + subtle walk swing
      const bob = Math.abs(Math.sin(this.time * 3.2 + n.phase)) * (n.walkR > 0.8 ? 0.045 : 0.015);
      const yaw = n.walkR > 0.8 ? ang + Math.PI * 0.5 : n.facing + Math.sin(this.time * 0.6 + n.phase) * 0.2;
      const sc = n.scale;

      // Legs
      d.position.set(wx, wy + 0.39 * sc, wz);
      d.rotation.set(0, yaw, 0);
      d.scale.set(sc, sc, sc);
      d.updateMatrix();
      this.legs.setMatrixAt(i, d.matrix);

      // Torso
      d.position.set(wx, wy + (1.12 + bob) * sc, wz);
      d.rotation.set(Math.sin(this.time * 2.0 + n.phase) * 0.04, yaw, 0);
      d.updateMatrix();
      this.torsos.setMatrixAt(i, d.matrix);

      // Head
      d.position.set(wx, wy + (1.64 + bob) * sc, wz);
      d.updateMatrix();
      this.heads.setMatrixAt(i, d.matrix);

      // Hair / Turban / Cap accent
      d.position.set(wx, wy + (1.76 + bob) * sc, wz);
      d.updateMatrix();
      this.hats.setMatrixAt(i, d.matrix);
    }

    this.legs.instanceMatrix.needsUpdate = true;
    this.torsos.instanceMatrix.needsUpdate = true;
    this.heads.instanceMatrix.needsUpdate = true;
    this.hats.instanceMatrix.needsUpdate = true;
  }
}

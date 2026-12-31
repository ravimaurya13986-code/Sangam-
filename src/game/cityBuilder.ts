import * as THREE from 'three';
import {
  BUILDING_COLLIDERS,
  CITY_LANDMARKS,
  WATER_EDGE_Z,
} from '../../shared/protocol';
import { createCityTextures, createSignTexture, type CityTextureSet } from './textures';
import { createBoat, createParkBench, createStreetLamp, createTreeModel } from './models';

export interface TrafficSignalHandle {
  red: THREE.MeshStandardMaterial;
  amber: THREE.MeshStandardMaterial;
  green: THREE.MeshStandardMaterial;
  phaseOffset: number;
}

export interface CityHandles {
  group: THREE.Group;
  textures: CityTextureSet;
  nightGlowMaterials: THREE.MeshStandardMaterial[];
  lampBulbMat: THREE.MeshStandardMaterial;
  lampLights: THREE.PointLight[];
  waterMesh: THREE.Mesh;
  fountainDrops: THREE.Mesh[];
  landmarkRings: Map<string, THREE.Mesh>;
  deliveryBeacon: THREE.Group;
  waypointBeacon: THREE.Group;
  boats: THREE.Group[];
  clouds: THREE.Group[];
  trafficSignals: TrafficSignalHandle[];
  birds: THREE.Group[];
  dispose: () => void;
}

export function buildApnaShaharCity(
  anisotropy: number,
  castShadow: boolean
): CityHandles {
  const group = new THREE.Group();
  const textures = createCityTextures(anisotropy);
  const nightGlowMaterials: THREE.MeshStandardMaterial[] = [];
  const landmarkRings = new Map<string, THREE.Mesh>();
  const lampLights: THREE.PointLight[] = [];
  const fountainDrops: THREE.Mesh[] = [];
  const boats: THREE.Group[] = [];
  const clouds: THREE.Group[] = [];

  // Shared materials
  const grassMat = new THREE.MeshStandardMaterial({
    map: textures.grass,
    roughness: 0.94,
    metalness: 0.0,
  });
  const asphaltMat = new THREE.MeshStandardMaterial({
    map: textures.asphalt,
    roughness: 0.9,
    metalness: 0.04,
  });
  const sidewalkMat = new THREE.MeshStandardMaterial({
    map: textures.sidewalk,
    roughness: 0.86,
    metalness: 0.02,
  });
  const plazaMat = new THREE.MeshStandardMaterial({
    map: textures.plazaTile,
    roughness: 0.82,
    metalness: 0.04,
  });
  const roadLineMat = new THREE.MeshStandardMaterial({
    color: '#e2e8f0',
    roughness: 0.8,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const yellowLineMat = new THREE.MeshStandardMaterial({
    color: '#f59e0b',
    roughness: 0.78,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });

  // Ground terrain extending far beyond playable zone into horizon fog
  const terrain = new THREE.Mesh(new THREE.PlaneGeometry(540, 540), grassMat);
  terrain.rotation.x = -Math.PI / 2;
  terrain.position.y = -0.04;
  terrain.receiveShadow = true;
  group.add(terrain);

  // Subtle paved sidewalk platform across the playable city blocks
  const cityPad = new THREE.Mesh(new THREE.BoxGeometry(156, 0.14, 134), sidewalkMat);
  cityPad.position.set(0, -0.06, -9);
  cityPad.receiveShadow = true;
  group.add(cityPad);

  // Road helper (offset slightly above sidewalk pad for zero Z-fighting)
  const addRoadSegment = (cx: number, cz: number, w: number, l: number) => {
    const road = new THREE.Mesh(new THREE.BoxGeometry(w, 0.08, l), asphaltMat);
    road.position.set(cx, 0.0, cz);
    road.receiveShadow = true;
    group.add(road);
  };

  // Horizontal avenues: North (-48), Center (0), South (48)
  addRoadSegment(0, -48, 128, 11.5);
  addRoadSegment(0, 0, 118, 11.5);
  addRoadSegment(0, 48, 128, 11.5);

  // Vertical avenues: West (-48), Center (0), East (48)
  addRoadSegment(-48, 0, 11.5, 112);
  addRoadSegment(0, -2, 11.5, 110);
  addRoadSegment(48, 0, 11.5, 112);

  // Dashed lane stripes along roads
  for (let i = -54; i <= 54; i += 6) {
    if (Math.abs(i) < 16 || Math.abs(i - 48) < 7 || Math.abs(i + 48) < 7) continue;
    const h1 = new THREE.Mesh(new THREE.PlaneGeometry(3, 0.24), roadLineMat);
    h1.rotation.x = -Math.PI / 2;
    h1.position.set(i, 0.05, 0);
    const h2 = h1.clone(); h2.position.z = -48;
    const h3 = h1.clone(); h3.position.z = 48;
    group.add(h1, h2, h3);

    const v1 = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 3), roadLineMat);
    v1.rotation.x = -Math.PI / 2;
    v1.position.set(0, 0.05, i);
    const v2 = v1.clone(); v2.position.x = -48;
    const v3 = v1.clone(); v3.position.x = 48;
    group.add(v1, v2, v3);
  }

  // Crosswalk stripes at main roundabout approaches
  const addCrosswalk = (x: number, z: number, vertical: boolean) => {
    for (let k = -2.8; k <= 2.8; k += 1.4) {
      const stripe = new THREE.Mesh(
        new THREE.PlaneGeometry(vertical ? 2.4 : 0.7, vertical ? 0.7 : 2.4),
        roadLineMat
      );
      stripe.rotation.x = -Math.PI / 2;
      stripe.position.set(vertical ? x : x + k, 0.055, vertical ? z + k : z);
      group.add(stripe);
    }
  };
  addCrosswalk(0, -19, false);
  addCrosswalk(0, 19, false);
  addCrosswalk(-19, 0, true);
  addCrosswalk(19, 0, true);

  // Central roundabout asphalt ring
  const ringRoad = new THREE.Mesh(new THREE.RingGeometry(11.4, 17.6, 40), asphaltMat);
  ringRoad.rotation.x = -Math.PI / 2;
  ringRoad.position.y = 0.045;
  ringRoad.receiveShadow = true;
  group.add(ringRoad);

  const ringLine = new THREE.Mesh(new THREE.RingGeometry(14.35, 14.6, 40), yellowLineMat);
  ringLine.rotation.x = -Math.PI / 2;
  ringLine.position.y = 0.055;
  group.add(ringLine);

  // Central Fountain Park Plaza
  const plazaDisc = new THREE.Mesh(new THREE.CylinderGeometry(11.2, 11.4, 0.16, 36), plazaMat);
  plazaDisc.position.y = 0.06;
  plazaDisc.receiveShadow = true;
  group.add(plazaDisc);

  const grassRing = new THREE.Mesh(new THREE.RingGeometry(5.6, 9.8, 36), grassMat);
  grassRing.rotation.x = -Math.PI / 2;
  grassRing.position.y = 0.15;
  grassRing.receiveShadow = true;
  group.add(grassRing);

  // Fountain basin + tiered spout
  const stoneMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.75 });
  const basinOuter = new THREE.Mesh(new THREE.CylinderGeometry(3.5, 3.7, 0.85, 24), stoneMat);
  basinOuter.position.y = 0.48;
  basinOuter.castShadow = castShadow;
  basinOuter.receiveShadow = true;
  group.add(basinOuter);

  const fountainWaterMat = new THREE.MeshPhysicalMaterial({
    color: '#38bdf8',
    roughness: 0.1,
    metalness: 0.1,
    clearcoat: 1,
    transparent: true,
    opacity: 0.85,
  });
  const basinWater = new THREE.Mesh(new THREE.CylinderGeometry(3.15, 3.15, 0.12, 24), fountainWaterMat);
  basinWater.position.y = 0.84;
  group.add(basinWater);

  const spoutCol = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.62, 1.85, 16), stoneMat);
  spoutCol.position.y = 1.5;
  spoutCol.castShadow = castShadow;
  group.add(spoutCol);

  const spoutBowl = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 0.45, 0.36, 16), stoneMat);
  spoutBowl.position.y = 2.15;
  group.add(spoutBowl);

  // Animated fountain droplets
  const dropMat = new THREE.MeshBasicMaterial({ color: '#e0f2fe', transparent: true, opacity: 0.8 });
  for (let i = 0; i < 12; i++) {
    const drop = new THREE.Mesh(new THREE.SphereGeometry(0.11, 6, 6), dropMat);
    drop.position.set(0, 2.4, 0);
    drop.userData = { angle: (i / 12) * Math.PI * 2, phase: i / 12 };
    fountainDrops.push(drop);
    group.add(drop);
  }

  // Park benches facing fountain
  for (let i = 0; i < 4; i++) {
    const ang = (i * Math.PI) / 2 + Math.PI / 4;
    const bench = createParkBench(castShadow);
    bench.position.set(Math.cos(ang) * 7.6, 0.14, Math.sin(ang) * 7.6);
    bench.rotation.y = Math.atan2(-Math.cos(ang), -Math.sin(ang));
    group.add(bench);
  }

  // Helper to construct rich multi-part buildings aligned cleanly to collider bounds
  const buildArchitecturalBlock = (opts: {
    colliderId: string;
    dayMap: THREE.Texture;
    glowMap: THREE.Texture;
    tint: string;
    roofColor: string;
    style: 'glass' | 'apt' | 'shop';
    sign?: { title: string; subtitle: string; bg: string; accent: string; face: 'front' | 'back' | 'left' | 'right' };
    awningColor?: string;
    addHelipad?: boolean;
    addBalconies?: boolean;
  }) => {
    const col = BUILDING_COLLIDERS.find((b) => b.id === opts.colliderId);
    if (!col) return;
    const w = col.maxX - col.minX;
    const d = col.maxZ - col.minZ;
    const h = col.height;
    const cx = (col.minX + col.maxX) / 2;
    const cz = (col.minZ + col.maxZ) / 2;

    const bGroup = new THREE.Group();
    bGroup.position.set(cx, 0, cz);

    const facadeMat = new THREE.MeshStandardMaterial({
      color: opts.tint,
      map: opts.dayMap,
      emissiveMap: opts.glowMap,
      emissive: new THREE.Color('#ffd580'),
      emissiveIntensity: 0.08,
      roughness: opts.style === 'glass' ? 0.25 : 0.78,
      metalness: opts.style === 'glass' ? 0.55 : 0.08,
    });
    nightGlowMaterials.push(facadeMat);

    // Ground podium
    const podiumMat = new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.75 });
    const podium = new THREE.Mesh(new THREE.BoxGeometry(w + 0.5, 1.4, d + 0.5), podiumMat);
    podium.position.y = 0.7;
    podium.receiveShadow = true;
    bGroup.add(podium);

    // Main shaft
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), facadeMat);
    shaft.position.y = h / 2;
    shaft.castShadow = castShadow;
    shaft.receiveShadow = true;
    bGroup.add(shaft);

    // Roof parapet trim
    const parapet = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.55, 0.8, d + 0.55),
      new THREE.MeshStandardMaterial({ color: opts.roofColor, roughness: 0.82 })
    );
    parapet.position.y = h + 0.35;
    parapet.castShadow = castShadow;
    bGroup.add(parapet);

    // Roof HVAC / water tank accents
    const hvac = new THREE.Mesh(
      new THREE.BoxGeometry(Math.min(4, w * 0.28), 1.6, Math.min(3.5, d * 0.28)),
      new THREE.MeshStandardMaterial({ color: '#64748b', metalness: 0.45, roughness: 0.55 })
    );
    hvac.position.set(w * 0.16, h + 1.45, -d * 0.12);
    hvac.castShadow = castShadow;
    bGroup.add(hvac);

    if (opts.addHelipad) {
      const spire = new THREE.Mesh(
        new THREE.CylinderGeometry(0.12, 0.25, 6, 8),
        new THREE.MeshStandardMaterial({ color: '#94a3b8', metalness: 0.8, roughness: 0.25 })
      );
      spire.position.set(-w * 0.18, h + 3.4, 0);
      bGroup.add(spire);
      const beacon = new THREE.Mesh(
        new THREE.SphereGeometry(0.32, 10, 10),
        new THREE.MeshStandardMaterial({ color: '#ef4444', emissive: '#ef4444', emissiveIntensity: 1.5 })
      );
      beacon.position.set(-w * 0.18, h + 6.5, 0);
      bGroup.add(beacon);
    }

    if (opts.awningColor) {
      const awning = new THREE.Mesh(
        new THREE.BoxGeometry(w * 0.72, 0.28, 2.6),
        new THREE.MeshStandardMaterial({ color: opts.awningColor, roughness: 0.7 })
      );
      awning.position.set(0, 3.6, -d / 2 - 1.1);
      awning.rotation.x = 0.22;
      awning.castShadow = castShadow;
      bGroup.add(awning);
    }

    if (opts.sign) {
      const sTex = createSignTexture(
        opts.sign.title,
        opts.sign.subtitle,
        opts.sign.bg,
        opts.sign.accent,
        anisotropy
      );
      const signMesh = new THREE.Mesh(
        new THREE.BoxGeometry(Math.min(11, w * 0.82), 2.35, 0.3),
        new THREE.MeshStandardMaterial({
          map: sTex,
          emissiveMap: sTex,
          emissive: new THREE.Color('#ffffff'),
          emissiveIntensity: 0.22,
          roughness: 0.35,
        })
      );
      const f = opts.sign.face;
      if (f === 'front') {
        signMesh.position.set(0, 5.2, d / 2 + 0.24);
      } else if (f === 'back') {
        signMesh.position.set(0, 5.2, -d / 2 - 0.24);
        signMesh.rotation.y = Math.PI;
      } else if (f === 'left') {
        signMesh.position.set(-w / 2 - 0.24, 5.2, 0);
        signMesh.rotation.y = -Math.PI / 2;
      } else {
        signMesh.position.set(w / 2 + 0.24, 5.2, 0);
        signMesh.rotation.y = Math.PI / 2;
      }
      bGroup.add(signMesh);
    }

    group.add(bGroup);
  };

  // Hero City Landmarks
  buildArchitecturalBlock({
    colliderId: 'b-tech-tower',
    dayMap: textures.officeDay,
    glowMap: textures.officeGlow,
    tint: '#cbd5e1',
    roofColor: '#1e293b',
    style: 'glass',
    addHelipad: true,
    sign: { title: 'TECH TOWER', subtitle: 'CO-WORK & IT SHIFT', bg: '#0f172a', accent: '#3b82f6', face: 'front' },
  });
  buildArchitecturalBlock({
    colliderId: 'b-nw-studio',
    dayMap: textures.shopDay,
    glowMap: textures.shopGlow,
    tint: '#e2e8f0',
    roofColor: '#475569',
    style: 'shop',
  });
  buildArchitecturalBlock({
    colliderId: 'b-mart',
    dayMap: textures.shopDay,
    glowMap: textures.shopGlow,
    tint: '#ecfdf5',
    roofColor: '#047857',
    style: 'shop',
    sign: { title: 'APNA MART', subtitle: 'GROCERIES & MEAL BOX', bg: '#064e3b', accent: '#10b981', face: 'front' },
  });
  buildArchitecturalBlock({
    colliderId: 'b-fuel-kiosk',
    dayMap: textures.shopDay,
    glowMap: textures.shopGlow,
    tint: '#f8fafc',
    roofColor: '#b91c1c',
    style: 'shop',
  });
  buildArchitecturalBlock({
    colliderId: 'b-home-main',
    dayMap: textures.aptDay,
    glowMap: textures.aptGlow,
    tint: '#f5efe6',
    roofColor: '#57534e',
    style: 'apt',
    addBalconies: true,
    sign: { title: 'SHANTI RESIDENCY', subtitle: 'REST & HOME APARTMENT', bg: '#2e1065', accent: '#8b5cf6', face: 'back' },
  });
  buildArchitecturalBlock({
    colliderId: 'b-home-villa',
    dayMap: textures.aptDay,
    glowMap: textures.aptGlow,
    tint: '#fef3c7',
    roofColor: '#78350f',
    style: 'apt',
  });
  buildArchitecturalBlock({
    colliderId: 'b-cafe',
    dayMap: textures.shopDay,
    glowMap: textures.shopGlow,
    tint: '#fff7ed',
    roofColor: '#9a3412',
    style: 'shop',
    awningColor: '#d97706',
    sign: { title: 'CHAI & CAFE', subtitle: 'MASALA CHAI • SNACKS', bg: '#451a03', accent: '#f59e0b', face: 'back' },
  });
  buildArchitecturalBlock({
    colliderId: 'b-delivery',
    dayMap: textures.shopDay,
    glowMap: textures.shopGlow,
    tint: '#f1f5f9',
    roofColor: '#c2410c',
    style: 'shop',
    sign: { title: 'PARCEL HUB', subtitle: 'EXPRESS COURIER JOBS', bg: '#431407', accent: '#f97316', face: 'back' },
  });
  // Outer city blocks
  buildArchitecturalBlock({ colliderId: 'b-n-1', dayMap: textures.aptDay, glowMap: textures.aptGlow, tint: '#e2e8f0', roofColor: '#475569', style: 'apt' });
  buildArchitecturalBlock({ colliderId: 'b-n-2', dayMap: textures.officeDay, glowMap: textures.officeGlow, tint: '#cbd5e1', roofColor: '#1e293b', style: 'glass' });
  buildArchitecturalBlock({ colliderId: 'b-n-3', dayMap: textures.aptDay, glowMap: textures.aptGlow, tint: '#f1ece1', roofColor: '#52525b', style: 'apt' });
  buildArchitecturalBlock({
    colliderId: 'b-w-garage',
    dayMap: textures.shopDay,
    glowMap: textures.shopGlow,
    tint: '#e2e8f0',
    roofColor: '#0e7490',
    style: 'shop',
    sign: { title: 'AUTO GARAGE', subtitle: 'PAINT & CAR TUNING', bg: '#083344', accent: '#06b6d4', face: 'right' },
  });
  buildArchitecturalBlock({ colliderId: 'b-w-apt', dayMap: textures.aptDay, glowMap: textures.aptGlow, tint: '#e7e5e4', roofColor: '#44403c', style: 'apt' });
  buildArchitecturalBlock({
    colliderId: 'b-e-clinic',
    dayMap: textures.officeDay,
    glowMap: textures.officeGlow,
    tint: '#f8fafc',
    roofColor: '#be185d',
    style: 'glass',
    sign: { title: 'CITY CLINIC', subtitle: 'WELLNESS & CHECKUP', bg: '#500724', accent: '#ec4899', face: 'left' },
  });
  buildArchitecturalBlock({ colliderId: 'b-e-bazaar', dayMap: textures.shopDay, glowMap: textures.shopGlow, tint: '#fde68a', roofColor: '#b45309', style: 'shop' });

  // Metro Fuel Station Canopy & Pumps
  const fuelGroup = new THREE.Group();
  fuelGroup.position.set(35, 0, -24);
  const canopy = new THREE.Mesh(
    new THREE.BoxGeometry(10.5, 0.7, 7.2),
    new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.45, metalness: 0.25 })
  );
  canopy.position.y = 4.6;
  canopy.castShadow = castShadow;
  fuelGroup.add(canopy);
  [-4.2, 4.2].forEach((px) => {
    const pillar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.28, 4.6, 10),
      new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.5, roughness: 0.35 })
    );
    pillar.position.set(px, 2.3, 0);
    fuelGroup.add(pillar);
  });
  [-2.1, 2.1].forEach((px) => {
    const pump = new THREE.Mesh(
      new THREE.BoxGeometry(0.95, 1.85, 0.65),
      new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.45 })
    );
    pump.position.set(px, 0.92, 0);
    fuelGroup.add(pump);
  });
  group.add(fuelGroup);

  // Outdoor Café patio tables & umbrellas
  const tableTopMat = new THREE.MeshStandardMaterial({ color: '#f5f0e8', roughness: 0.6 });
  const umbrellaMat = new THREE.MeshStandardMaterial({ color: '#d97706', roughness: 0.78 });
  [
    { x: 13.5, z: 18.2 },
    { x: 18.5, z: 18.2 },
    { x: 16, z: 15.2 },
  ].forEach((pos) => {
    const t = new THREE.Group();
    t.position.set(pos.x, 0, pos.z);
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.08, 2.4, 8),
      new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.6 })
    );
    pole.position.y = 1.2;
    t.add(pole);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 0.08, 12), tableTopMat);
    top.position.y = 0.82;
    t.add(top);
    const umb = new THREE.Mesh(new THREE.ConeGeometry(1.45, 0.55, 8), umbrellaMat);
    umb.position.y = 2.55;
    umb.castShadow = castShadow;
    t.add(umb);
    group.add(t);
  });

  // Waterfront Boardwalk, Pier, Shimmering Lake & Boats (Natural south perimeter)
  const boardwalk = new THREE.Mesh(
    new THREE.BoxGeometry(156, 0.24, 5.2),
    new THREE.MeshStandardMaterial({ map: textures.woodDeck, roughness: 0.88 })
  );
  boardwalk.position.set(0, 0.06, WATER_EDGE_Z - 1.5);
  boardwalk.receiveShadow = true;
  group.add(boardwalk);

  const pier = new THREE.Mesh(
    new THREE.BoxGeometry(9.5, 0.22, 17),
    new THREE.MeshStandardMaterial({ map: textures.woodDeck, roughness: 0.88 })
  );
  pier.position.set(0, 0.08, WATER_EDGE_Z + 8.5);
  pier.receiveShadow = true;
  group.add(pier);

  const waterMat = new THREE.MeshPhysicalMaterial({
    color: '#0ea5e9',
    map: textures.water,
    roughness: 0.14,
    metalness: 0.18,
    clearcoat: 0.9,
  });
  const waterMesh = new THREE.Mesh(new THREE.PlaneGeometry(540, 140), waterMat);
  waterMesh.rotation.x = -Math.PI / 2;
  waterMesh.position.set(0, -0.35, WATER_EDGE_Z + 70);
  waterMesh.receiveShadow = true;
  group.add(waterMesh);

  // Pier boats bobbing gently
  const b1 = createBoat('#dc2626');
  b1.position.set(-7.5, -0.25, WATER_EDGE_Z + 11);
  b1.rotation.y = 0.2;
  const b2 = createBoat('#f59e0b');
  b2.position.set(8.5, -0.25, WATER_EDGE_Z + 13.5);
  b2.rotation.y = -0.35;
  boats.push(b1, b2);
  group.add(b1, b2);

  // Distant rolling hills for natural outdoor skyline beyond city
  const hillMat = new THREE.MeshStandardMaterial({ color: '#4d7c46', roughness: 0.96 });
  [
    { x: -120, z: -125, rx: 55, ry: 22, rz: 40 },
    { x: -20, z: -135, rx: 68, ry: 26, rz: 42 },
    { x: 95, z: -122, rx: 60, ry: 24, rz: 42 },
    { x: -135, z: -10, rx: 40, ry: 18, rz: 70 },
    { x: 135, z: -10, rx: 42, ry: 20, rz: 72 },
    { x: -90, z: 168, rx: 75, ry: 22, rz: 35 },
    { x: 80, z: 175, rx: 85, ry: 26, rz: 38 },
  ].forEach((h) => {
    const hill = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), hillMat);
    hill.scale.set(h.rx, h.ry, h.rz);
    hill.position.set(h.x, -4, h.z);
    group.add(hill);
  });

  // Streetlamps with automatic night illumination
  const lampBulbMat = new THREE.MeshStandardMaterial({
    color: '#fef3c7',
    emissive: '#fbbf24',
    emissiveIntensity: 0.1,
    roughness: 0.2,
  });
  const lampCoords = [
    [-19, -8, 0], [19, -8, Math.PI],
    [-19, 8, 0], [19, 8, Math.PI],
    [-41, -24, Math.PI], [41, -24, 0],
    [-41, 24, Math.PI], [41, 24, 0],
    [-22, 42, Math.PI / 2], [22, 42, Math.PI / 2],
    [-22, -42, -Math.PI / 2], [22, -42, -Math.PI / 2],
  ];
  lampCoords.forEach(([x, z, rot], idx) => {
    const lamp = createStreetLamp(lampBulbMat, castShadow);
    lamp.position.set(x, 0.02, z);
    lamp.rotation.y = rot;
    group.add(lamp);
    // Keep dynamic PointLight count low for GPU & software WebGL performance
    if (idx < 3) {
      const pt = new THREE.PointLight('#fbbf24', 0, 22, 1.5);
      pt.position.set(x, 5.1, z);
      lampLights.push(pt);
      group.add(pt);
    }
  });

  // Trees around park, sidewalks, and perimeter forest groves
  const leafColors = ['#3f7f38', '#4f9142', '#2f6d31', '#659e41'];
  const treeCoords: Array<[number, number, number]> = [
    [-7.5, -7.5, 0.85], [7.5, -7.5, 0.9], [-7.5, 7.5, 0.88], [7.5, 7.5, 0.84],
    [-12, -39, 1.05], [-38, -39, 1.0], [10, -39, 0.95], [39, -11, 0.9],
    [-11, 39, 1.0], [-40, 38, 1.1], [11, 39, 0.95], [39, 11, 0.92],
    [-58, 42, 1.15], [58, 42, 1.1], [-58, -42, 1.1], [58, -42, 1.05],
    [-32, 54, 1.0], [32, 54, 1.05], [-18, 54, 0.92], [18, 54, 0.9],
    // Outer ring trees
    [-82, -62, 1.35], [-85, -20, 1.4], [-84, 24, 1.3], [84, -60, 1.35],
    [85, -18, 1.4], [84, 22, 1.3], [-54, -82, 1.45], [-10, -86, 1.35],
    [35, -84, 1.4], [62, -78, 1.3],
  ];
  treeCoords.forEach(([x, z, sc], i) => {
    const t = createTreeModel(sc, leafColors[i % leafColors.length], castShadow);
    t.position.set(x, 0, z);
    t.rotation.y = (i * 1.7) % (Math.PI * 2);
    group.add(t);
  });

  // Fluffy low-poly drifting clouds
  const cloudMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.95,
    metalness: 0.0,
    transparent: true,
    opacity: 0.92,
  });
  for (let i = 0; i < 8; i++) {
    const cg = new THREE.Group();
    for (let j = 0; j < 4; j++) {
      const puff = new THREE.Mesh(
        new THREE.DodecahedronGeometry(4.5 + (j % 2) * 2.2, 1),
        cloudMat
      );
      puff.scale.set(1.3, 0.65, 1.0);
      puff.position.set((j - 1.5) * 4.6, (j % 2) * 1.2, (j % 3 - 1) * 1.6);
      cg.add(puff);
    }
    cg.position.set(-90 + i * 28, 54 + (i % 3) * 6, -65 + (i % 4) * 32);
    clouds.push(cg);
    group.add(cg);
  }

  // Interactive Landmark Rings on Ground
  CITY_LANDMARKS.forEach((lm) => {
    if (lm.kind === 'park') return;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.45, 1.85, 28),
      new THREE.MeshBasicMaterial({
        color: lm.color,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(lm.x, 0.11, lm.z);
    landmarkRings.set(lm.id, ring);
    group.add(ring);
  });

  // Dynamic Delivery Dropoff Beacon
  const makeBeacon = (colorHex: string) => {
    const bg = new THREE.Group();
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.6, 1.15, 16, 16, 1, true),
      new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    beam.position.y = 8;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.7, 2.2, 28),
      new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.14;
    const diamond = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.75, 0),
      new THREE.MeshStandardMaterial({
        color: colorHex,
        emissive: colorHex,
        emissiveIntensity: 0.85,
        roughness: 0.2,
      })
    );
    diamond.position.y = 3.2;
    bg.add(beam, ring, diamond);
    bg.visible = false;
    return bg;
  };

  const deliveryBeacon = makeBeacon('#f97316');
  const waypointBeacon = makeBeacon('#38bdf8');
  group.add(deliveryBeacon, waypointBeacon);

  // Real-life Traffic Signals around Central Roundabout
  const trafficSignals: TrafficSignalHandle[] = [];
  const signalPoleMat = new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.72, roughness: 0.35 });
  const signalConfigs = [
    { x: -7.5, z: -18.5, rot: 0, phase: 0 },
    { x: 7.5, z: 18.5, rot: Math.PI, phase: 0 },
    { x: -18.5, z: 7.5, rot: Math.PI / 2, phase: 7 },
    { x: 18.5, z: -7.5, rot: -Math.PI / 2, phase: 7 },
  ];
  signalConfigs.forEach((sc) => {
    const sg = new THREE.Group();
    sg.position.set(sc.x, 0, sc.z);
    sg.rotation.y = sc.rot;

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 4.4, 8), signalPoleMat);
    pole.position.y = 2.2;
    pole.castShadow = castShadow;
    sg.add(pole);

    const box = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.15, 0.38), signalPoleMat);
    box.position.set(0, 3.85, 0.16);
    sg.add(box);

    const red = new THREE.MeshStandardMaterial({ color: '#450a0a', emissive: '#ef4444', emissiveIntensity: 0.05 });
    const amber = new THREE.MeshStandardMaterial({ color: '#451a03', emissive: '#f59e0b', emissiveIntensity: 0.05 });
    const green = new THREE.MeshStandardMaterial({ color: '#052e16', emissive: '#22c55e', emissiveIntensity: 0.05 });

    const rLamp = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), red);
    rLamp.position.set(0, 4.2, 0.36);
    const aLamp = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), amber);
    aLamp.position.set(0, 3.85, 0.36);
    const gLamp = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), green);
    gLamp.position.set(0, 3.5, 0.36);
    sg.add(rLamp, aLamp, gLamp);

    trafficSignals.push({ red, amber, green, phaseOffset: sc.phase });
    group.add(sg);
  });

  // Ambient Circling City Birds above Fountain Park & Waterfront
  const birds: THREE.Group[] = [];
  const birdMat = new THREE.MeshStandardMaterial({ color: '#f1f5f9', roughness: 0.8 });
  for (let i = 0; i < 6; i++) {
    const bg = new THREE.Group();
    const wingGeo = new THREE.BoxGeometry(0.7, 0.05, 0.22);
    const leftWing = new THREE.Mesh(wingGeo, birdMat);
    leftWing.position.x = -0.32;
    const rightWing = new THREE.Mesh(wingGeo, birdMat);
    rightWing.position.x = 0.32;
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 0.45), birdMat);
    bg.add(body, leftWing, rightWing);
    bg.userData = {
      orbitR: 12 + (i % 3) * 8,
      height: 16 + (i % 3) * 5,
      speed: 0.36 + (i % 2) * 0.14,
      offset: (i / 6) * Math.PI * 2,
      centerZ: i < 4 ? 0 : 48,
    };
    birds.push(bg);
    group.add(bg);
  }

  return {
    group,
    textures,
    nightGlowMaterials,
    lampBulbMat,
    lampLights,
    waterMesh,
    fountainDrops,
    landmarkRings,
    deliveryBeacon,
    waypointBeacon,
    boats,
    clouds,
    trafficSignals,
    birds,
    dispose: () => {
      textures.dispose();
    },
  };
}

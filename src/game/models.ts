import * as THREE from 'three';
import type { AnimState, VehicleKind } from '../../shared/protocol';

export interface PlayerRig {
  group: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  shirtMat: THREE.MeshStandardMaterial;
  pantsMat: THREE.MeshStandardMaterial;
  hairMat: THREE.MeshStandardMaterial;
  skinMat: THREE.MeshStandardMaterial;
  waveTimer: number;
  animPhase: number;
}

export function createPlayerModel(
  opts: {
    shirtColor: string;
    pantsColor: string;
    hairColor: string;
    skinColor: string;
  },
  contactShadowTex: THREE.Texture,
  castShadow: boolean
): PlayerRig {
  const group = new THREE.Group();

  // Contact shadow disc
  const shadowMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1.15, 1.15),
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.48,
    })
  );
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = 0.025;
  group.add(shadowMesh);

  const skinMat = new THREE.MeshStandardMaterial({
    color: opts.skinColor,
    roughness: 0.62,
    metalness: 0.0,
  });
  const shirtMat = new THREE.MeshStandardMaterial({
    color: opts.shirtColor,
    roughness: 0.78,
    metalness: 0.02,
  });
  const pantsMat = new THREE.MeshStandardMaterial({
    color: opts.pantsColor,
    roughness: 0.85,
    metalness: 0.0,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: opts.hairColor,
    roughness: 0.72,
    metalness: 0.05,
  });
  const shoeMat = new THREE.MeshStandardMaterial({
    color: '#1e293b',
    roughness: 0.45,
    metalness: 0.15,
  });
  const soleMat = new THREE.MeshStandardMaterial({
    color: '#f1f5f9',
    roughness: 0.6,
    metalness: 0.0,
  });

  const body = new THREE.Group();
  body.position.y = 0.78;
  group.add(body);

  // Pelvis / belt
  const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.24), pantsMat);
  pelvis.position.y = 0.02;
  pelvis.castShadow = castShadow;
  body.add(pelvis);

  const belt = new THREE.Mesh(
    new THREE.BoxGeometry(0.44, 0.05, 0.255),
    new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.35, metalness: 0.3 })
  );
  belt.position.y = 0.11;
  body.add(belt);

  // Torso jacket
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.56, 0.26), shirtMat);
  torso.position.y = 0.41;
  torso.castShadow = castShadow;
  torso.receiveShadow = true;
  body.add(torso);

  // Collar / zipper accent
  const collar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.14, 0.06, 10),
    new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.55 })
  );
  collar.position.y = 0.7;
  body.add(collar);

  // Compact backpack detail
  const pack = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.36, 0.12),
    new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.85 })
  );
  pack.position.set(0, 0.42, -0.18);
  pack.castShadow = castShadow;
  body.add(pack);

  // Head group
  const head = new THREE.Group();
  head.position.y = 0.88;
  body.add(head);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.075, 0.11, 10), skinMat);
  neck.position.y = -0.1;
  head.add(neck);

  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.19, 14, 12), skinMat);
  skull.scale.set(0.96, 1.04, 0.98);
  skull.position.y = 0.08;
  skull.castShadow = castShadow;
  head.add(skull);

  // Hair cap
  const hairTop = new THREE.Mesh(
    new THREE.SphereGeometry(0.198, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58),
    hairMat
  );
  hairTop.position.set(0, 0.1, -0.01);
  hairTop.castShadow = castShadow;
  head.add(hairTop);

  // Eyes facing +Z
  const eyeMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.2 });
  const leftEye = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), eyeMat);
  leftEye.position.set(-0.065, 0.09, 0.172);
  const rightEye = leftEye.clone();
  rightEye.position.x = 0.065;
  head.add(leftEye, rightEye);

  // Arms
  const buildArm = (side: -1 | 1) => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.305, 0.62, 0);
    const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.135, 0.42, 0.145), shirtMat);
    sleeve.position.y = -0.2;
    sleeve.castShadow = castShadow;
    arm.add(sleeve);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.068, 10, 8), skinMat);
    hand.position.y = -0.46;
    hand.castShadow = castShadow;
    arm.add(hand);
    return arm;
  };
  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);
  body.add(leftArm, rightArm);

  // Legs (pivoted at hip height 0.78)
  const buildLeg = (side: -1 | 1) => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.125, 0.76, 0);
    const pant = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.6, 0.17), pantsMat);
    pant.position.y = -0.3;
    pant.castShadow = castShadow;
    leg.add(pant);
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.165, 0.11, 0.27), shoeMat);
    shoe.position.set(0, -0.65, 0.045);
    shoe.castShadow = castShadow;
    leg.add(shoe);
    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.035, 0.28), soleMat);
    sole.position.set(0, -0.715, 0.045);
    leg.add(sole);
    return leg;
  };
  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);
  group.add(leftLeg, rightLeg);

  return {
    group,
    body,
    head,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    shirtMat,
    pantsMat,
    hairMat,
    skinMat,
    waveTimer: 0,
    animPhase: Math.random() * Math.PI * 2,
  };
}

export function updatePlayerAnimation(rig: PlayerRig, anim: AnimState, speed: number, dt: number) {
  if (rig.waveTimer > 0) {
    rig.waveTimer = Math.max(0, rig.waveTimer - dt);
  }

  const effectiveWave = anim === 'wave' || rig.waveTimer > 0;
  if (anim === 'sit') {
    rig.body.position.y = 0.56;
    rig.leftLeg.rotation.x = -1.2;
    rig.rightLeg.rotation.x = -1.2;
    rig.leftArm.rotation.x = -0.55;
    rig.rightArm.rotation.x = -0.55;
    rig.leftArm.rotation.z = 0;
    rig.rightArm.rotation.z = 0;
    return;
  }

  rig.body.position.y = 0.78;
  const moving = speed > 0.35 && (anim === 'walk' || anim === 'run');
  if (moving) {
    const rate = anim === 'run' ? 12.5 : 8.5;
    rig.animPhase += dt * rate;
    const amp = anim === 'run' ? 0.78 : 0.48;
    const s = Math.sin(rig.animPhase);
    rig.leftLeg.rotation.x = s * amp;
    rig.rightLeg.rotation.x = -s * amp;
    rig.leftArm.rotation.x = -s * amp * 0.9;
    rig.rightArm.rotation.x = effectiveWave ? -2.4 : s * amp * 0.9;
    rig.body.position.y = 0.78 + Math.abs(Math.cos(rig.animPhase)) * (anim === 'run' ? 0.065 : 0.032);
  } else {
    rig.animPhase += dt * 2.2;
    const breathe = Math.sin(rig.animPhase) * 0.012;
    rig.body.position.y = 0.78 + breathe;
    rig.leftLeg.rotation.x = THREE.MathUtils.lerp(rig.leftLeg.rotation.x, 0, Math.min(1, dt * 10));
    rig.rightLeg.rotation.x = THREE.MathUtils.lerp(rig.rightLeg.rotation.x, 0, Math.min(1, dt * 10));
    rig.leftArm.rotation.x = THREE.MathUtils.lerp(rig.leftArm.rotation.x, 0, Math.min(1, dt * 10));
    if (!effectiveWave) {
      rig.rightArm.rotation.x = THREE.MathUtils.lerp(rig.rightArm.rotation.x, 0, Math.min(1, dt * 10));
    }
  }

  if (effectiveWave) {
    rig.rightArm.rotation.x = -2.55;
    rig.rightArm.rotation.z = -0.35 + Math.sin(rig.animPhase * 4.5) * 0.35;
  } else {
    rig.rightArm.rotation.z = THREE.MathUtils.lerp(rig.rightArm.rotation.z, 0, Math.min(1, dt * 10));
  }

  if (anim === 'jump') {
    rig.leftLeg.rotation.x = 0.35;
    rig.rightLeg.rotation.x = -0.22;
    rig.leftArm.rotation.x = -0.6;
  }
}

export interface VehicleRig {
  group: THREE.Group;
  bodyMat: THREE.MeshPhysicalMaterial;
  headlightMat: THREE.MeshStandardMaterial;
  taillightMat: THREE.MeshStandardMaterial;
  wheelMeshes: THREE.Object3D[];
  frontWheelPivots: THREE.Group[];
  headlightCones: THREE.Mesh[];
  chassisGroup: THREE.Group;
}

export function createVehicleModel(
  kind: VehicleKind,
  colorHex: string,
  contactShadowTex: THREE.Texture,
  castShadow: boolean
): VehicleRig {
  const group = new THREE.Group();

  const dims =
    kind === 'van'
      ? { w: 2.05, l: 4.9, bodyH: 0.9, cabH: 1.45, cabL: 3.9, cabZ: -0.25 }
      : kind === 'suv'
      ? { w: 2.02, l: 4.6, bodyH: 0.78, cabH: 0.85, cabL: 2.85, cabZ: -0.3 }
      : kind === 'coupe'
      ? { w: 1.92, l: 4.35, bodyH: 0.58, cabH: 0.58, cabL: 2.0, cabZ: -0.18 }
      : kind === 'hatchback'
      ? { w: 1.85, l: 3.85, bodyH: 0.65, cabH: 0.68, cabL: 2.35, cabZ: -0.25 }
      : { w: 1.92, l: 4.45, bodyH: 0.66, cabH: 0.66, cabL: 2.25, cabZ: -0.12 };

  // Contact shadow underneath car
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(dims.w * 1.45, dims.l * 1.25),
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.58,
    })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.03;
  group.add(shadow);

  const chassisGroup = new THREE.Group();
  group.add(chassisGroup);

  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: colorHex,
    metalness: 0.55,
    roughness: 0.28,
    clearcoat: 0.85,
    clearcoatRoughness: 0.14,
  });

  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: '#1e293b',
    roughness: 0.72,
    metalness: 0.2,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#0f172a',
    roughness: 0.08,
    metalness: 0.25,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.86,
  });

  const chromeMat = new THREE.MeshStandardMaterial({
    color: '#e2e8f0',
    metalness: 0.9,
    roughness: 0.18,
  });

  const headlightMat = new THREE.MeshStandardMaterial({
    color: '#fef9c3',
    emissive: '#fef08a',
    emissiveIntensity: 0.3,
    roughness: 0.15,
  });

  const taillightMat = new THREE.MeshStandardMaterial({
    color: '#ef4444',
    emissive: '#dc2626',
    emissiveIntensity: 0.35,
    roughness: 0.25,
  });

  // Lower body shell
  const lower = new THREE.Mesh(
    new THREE.BoxGeometry(dims.w, dims.bodyH, dims.l),
    bodyMat
  );
  lower.position.y = 0.42 + dims.bodyH / 2;
  lower.castShadow = castShadow;
  lower.receiveShadow = true;
  chassisGroup.add(lower);

  // Front & rear bumpers
  const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(dims.w + 0.06, 0.22, 0.22), darkTrimMat);
  frontBumper.position.set(0, 0.46, dims.l / 2 + 0.02);
  const rearBumper = frontBumper.clone();
  rearBumper.position.z = -dims.l / 2 - 0.02;
  chassisGroup.add(frontBumper, rearBumper);

  // Front grille
  const grille = new THREE.Mesh(new THREE.BoxGeometry(dims.w * 0.56, 0.24, 0.06), chromeMat);
  grille.position.set(0, 0.42 + dims.bodyH * 0.48, dims.l / 2 + 0.01);
  chassisGroup.add(grille);

  // Cabin greenhouse
  const cabin = new THREE.Mesh(
    new THREE.BoxGeometry(dims.w * 0.86, dims.cabH, dims.cabL),
    bodyMat
  );
  cabin.position.set(0, 0.42 + dims.bodyH + dims.cabH / 2 - 0.04, dims.cabZ);
  cabin.castShadow = castShadow;
  chassisGroup.add(cabin);

  // Glass band wrap around cabin
  const glassBand = new THREE.Mesh(
    new THREE.BoxGeometry(dims.w * 0.88, dims.cabH * 0.62, kind === 'van' ? 1.5 : dims.cabL * 0.88),
    glassMat
  );
  glassBand.position.set(
    0,
    0.42 + dims.bodyH + dims.cabH * 0.52,
    kind === 'van' ? dims.l / 2 - 1.3 : dims.cabZ
  );
  chassisGroup.add(glassBand);

  // Side mirrors
  [-1, 1].forEach((side) => {
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.1, 0.12), darkTrimMat);
    mirror.position.set(side * (dims.w / 2 + 0.08), 0.42 + dims.bodyH + 0.14, dims.l * 0.16);
    chassisGroup.add(mirror);
  });

  // Headlights & Taillights
  const headlightCones: THREE.Mesh[] = [];
  [-1, 1].forEach((side) => {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.16, 0.08), headlightMat);
    hl.position.set(side * (dims.w * 0.34), 0.42 + dims.bodyH * 0.62, dims.l / 2 + 0.01);
    chassisGroup.add(hl);

    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.08), taillightMat);
    tl.position.set(side * (dims.w * 0.33), 0.42 + dims.bodyH * 0.62, -dims.l / 2 - 0.01);
    chassisGroup.add(tl);

    // Subtle ground headlight beam cone (visible at night)
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(1.8, 7.5, 14, 1, true),
      new THREE.MeshBasicMaterial({
        color: '#fef3c7',
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    cone.rotation.x = -Math.PI / 2;
    cone.position.set(side * (dims.w * 0.32), 0.52, dims.l / 2 + 3.8);
    chassisGroup.add(cone);
    headlightCones.push(cone);
  });

  // Variant signature accents
  if (kind === 'taxi') {
    const taxiSign = new THREE.Mesh(
      new THREE.BoxGeometry(0.68, 0.22, 0.28),
      new THREE.MeshStandardMaterial({
        color: '#fef08a',
        emissive: '#f59e0b',
        emissiveIntensity: 0.7,
        roughness: 0.3,
      })
    );
    taxiSign.position.set(0, 0.42 + dims.bodyH + dims.cabH + 0.08, dims.cabZ + 0.15);
    chassisGroup.add(taxiSign);
  } else if (kind === 'coupe') {
    const spoiler = new THREE.Mesh(new THREE.BoxGeometry(dims.w * 0.9, 0.08, 0.32), darkTrimMat);
    spoiler.position.set(0, 0.42 + dims.bodyH + 0.22, -dims.l / 2 + 0.25);
    chassisGroup.add(spoiler);
  } else if (kind === 'suv') {
    [-1, 1].forEach((side) => {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, dims.cabL * 0.85), chromeMat);
      rail.position.set(side * (dims.w * 0.34), 0.42 + dims.bodyH + dims.cabH + 0.02, dims.cabZ);
      chassisGroup.add(rail);
    });
  }

  // Wheels (4 composite tires + rims)
  const tireMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.92, metalness: 0.05 });
  const rimMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', metalness: 0.85, roughness: 0.22 });
  const wheelR = kind === 'suv' || kind === 'van' ? 0.41 : 0.36;
  const wheelW = 0.28;
  const wheelZ = dims.l * 0.31;
  const wheelX = dims.w / 2 + 0.02;

  const wheelMeshes: THREE.Object3D[] = [];
  const frontWheelPivots: THREE.Group[] = [];

  [
    { x: -wheelX, z: wheelZ, front: true },
    { x: wheelX, z: wheelZ, front: true },
    { x: -wheelX, z: -wheelZ, front: false },
    { x: wheelX, z: -wheelZ, front: false },
  ].forEach((cfg) => {
    const pivot = new THREE.Group();
    pivot.position.set(cfg.x, wheelR, cfg.z);
    group.add(pivot);

    const spin = new THREE.Group();
    pivot.add(spin);

    const tire = new THREE.Mesh(new THREE.CylinderGeometry(wheelR, wheelR, wheelW, 14), tireMat);
    tire.rotation.z = Math.PI / 2;
    tire.castShadow = castShadow;
    spin.add(tire);

    const rim = new THREE.Mesh(
      new THREE.CylinderGeometry(wheelR * 0.58, wheelR * 0.58, wheelW + 0.025, 8),
      rimMat
    );
    rim.rotation.z = Math.PI / 2;
    spin.add(rim);

    wheelMeshes.push(spin);
    if (cfg.front) frontWheelPivots.push(pivot);
  });

  return {
    group,
    bodyMat,
    headlightMat,
    taillightMat,
    wheelMeshes,
    frontWheelPivots,
    headlightCones,
    chassisGroup,
  };
}

export function createTreeModel(scale: number, foliageHex: string, castShadow: boolean): THREE.Group {
  const g = new THREE.Group();
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#6b4a33', roughness: 0.92 });
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.3, 2.8, 7), trunkMat);
  trunk.position.y = 1.4;
  trunk.castShadow = castShadow;
  trunk.receiveShadow = true;
  g.add(trunk);

  const leafMat = new THREE.MeshStandardMaterial({ color: foliageHex, roughness: 0.88 });
  const leafDark = new THREE.MeshStandardMaterial({
    color: new THREE.Color(foliageHex).offsetHSL(0, 0.04, -0.07),
    roughness: 0.9,
  });

  const c1 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.45, 0), leafMat);
  c1.position.set(0, 3.4, 0);
  c1.scale.set(1.1, 0.88, 1.05);
  c1.castShadow = castShadow;
  g.add(c1);

  const c2 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.05, 0), leafDark);
  c2.position.set(0.65, 3.9, 0.4);
  c2.castShadow = castShadow;
  g.add(c2);

  const c3 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.95, 0), leafMat);
  c3.position.set(-0.6, 3.7, -0.35);
  c3.castShadow = castShadow;
  g.add(c3);

  g.scale.setScalar(scale);
  return g;
}

export function createStreetLamp(bulbMat: THREE.MeshStandardMaterial, castShadow: boolean): THREE.Group {
  const g = new THREE.Group();
  const metalMat = new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.72, roughness: 0.35 });

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.28, 0.45, 8), metalMat);
  base.position.y = 0.225;
  g.add(base);

  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.11, 5.2, 8), metalMat);
  pole.position.y = 2.8;
  pole.castShadow = castShadow;
  g.add(pole);

  const arm = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.1, 0.1), metalMat);
  arm.position.set(0.55, 5.35, 0);
  g.add(arm);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.14, 0.28), metalMat);
  head.position.set(1.05, 5.32, 0);
  g.add(head);

  const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.08, 0.22), bulbMat);
  bulb.position.set(1.05, 5.22, 0);
  g.add(bulb);

  return g;
}

export function createParkBench(castShadow: boolean): THREE.Group {
  const g = new THREE.Group();
  const woodMat = new THREE.MeshStandardMaterial({ color: '#8f5f38', roughness: 0.85 });
  const ironMat = new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.65, roughness: 0.4 });

  const seat = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.08, 0.55), woodMat);
  seat.position.y = 0.48;
  seat.castShadow = castShadow;
  g.add(seat);

  const back = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.46, 0.08), woodMat);
  back.position.set(0, 0.78, -0.24);
  back.rotation.x = -0.15;
  back.castShadow = castShadow;
  g.add(back);

  [-0.75, 0.75].forEach((x) => {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.48, 0.5), ironMat);
    leg.position.set(x, 0.24, 0);
    g.add(leg);
  });

  return g;
}

export function createBoat(colorHex: string): THREE.Group {
  const g = new THREE.Group();
  const hull = new THREE.Mesh(
    new THREE.BoxGeometry(1.8, 0.65, 4.2),
    new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.45, metalness: 0.1 })
  );
  hull.position.y = 0.2;
  g.add(hull);
  const cabin = new THREE.Mesh(
    new THREE.BoxGeometry(1.3, 0.75, 1.8),
    new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.55 })
  );
  cabin.position.set(0, 0.82, -0.35);
  g.add(cabin);
  const stripe = new THREE.Mesh(
    new THREE.BoxGeometry(1.86, 0.12, 4.24),
    new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.4 })
  );
  stripe.position.y = 0.35;
  g.add(stripe);
  return g;
}

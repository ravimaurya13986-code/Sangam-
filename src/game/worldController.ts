import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  type AnimState,
  type PlayerState,
  type VehicleState,
  BUILDING_COLLIDERS,
  CITY_LANDMARKS,
  CITY_LIMIT,
  DAY_CYCLE_SECONDS,
  WATER_EDGE_Z,
} from '../../shared/protocol';
import { buildApnaShaharCity, type CityHandles } from './cityBuilder';
import {
  createPlayerModel,
  createVehicleModel,
  updatePlayerAnimation,
  type PlayerRig,
  type VehicleRig,
} from './models';
import { CityAudioEngine } from './audio';

export type CameraMode = 'third' | 'top' | 'hood';

export interface NameplateData {
  id: string;
  name: string;
  color: string;
  x: number;
  y: number;
  distance: number;
  isSelf: boolean;
}

export interface NearbyPrompt {
  kind: 'vehicle' | 'landmark' | 'delivery';
  id: string;
  label: string;
  sublabel?: string;
}

export interface EngineSnapshot {
  x: number;
  z: number;
  rotY: number;
  speed: number;
  mode: 'walk' | 'drive';
  vehicleId: string | null;
  vehicleName: string | null;
  fuel: number;
  timeOfDayLabel: string;
  isNight: boolean;
  prompt: NearbyPrompt | null;
  nameplates: NameplateData[];
  remoteDots: Array<{ id: string; x: number; z: number; color: string; name: string }>;
  vehicleDots: Array<{ id: string; x: number; z: number; color: string; occupied: boolean }>;
  activeDelivery: { x: number; z: number; label: string } | null;
  waypoint: { x: number; z: number; label: string } | null;
}

export interface LocalProfile {
  name: string;
  shirtColor: string;
  pantsColor: string;
  hairColor: string;
  skinColor: string;
}

export interface EngineCallbacks {
  onSnapshot: (snap: EngineSnapshot) => void;
  onMoveEmit: (payload: {
    x: number;
    y: number;
    z: number;
    rotY: number;
    speed: number;
    anim: AnimState;
    mode: 'walk' | 'drive';
    vehicleId: string | null;
  }) => void;
  onVehicleMoveEmit: (payload: {
    vehicleId: string;
    x: number;
    z: number;
    rotY: number;
    speed: number;
    steer: number;
    fuel: number;
  }) => void;
  onInteract: (prompt: NearbyPrompt) => void;
  onWave: () => void;
  onHorn: (vehicleId: string) => void;
  onWebglError: (msg: string) => void;
}

// Pre-allocated math helpers for zero GC inside render loop
const _vec3 = new THREE.Vector3();
const _targetCamPos = new THREE.Vector3();
const _targetLook = new THREE.Vector3();
const _skyDay = new THREE.Color('#8ec5fc');
const _skyDusk = new THREE.Color('#f4a261');
const _skyNight = new THREE.Color('#0f1b33');
const _skyCurr = new THREE.Color();
const _sunDay = new THREE.Color('#fff5dc');
const _sunDusk = new THREE.Color('#ff9f5a');
const _sunNight = new THREE.Color('#7aa2f7');

function detectSoftwareGl(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function resolveCircleVsBuildings(x: number, z: number, radius: number): { x: number; z: number; hit: boolean } {
  let nx = x;
  let nz = z;
  let hit = false;

  for (let i = 0; i < BUILDING_COLLIDERS.length; i++) {
    const b = BUILDING_COLLIDERS[i];
    const closestX = Math.max(b.minX, Math.min(nx, b.maxX));
    const closestZ = Math.max(b.minZ, Math.min(nz, b.maxZ));
    const dx = nx - closestX;
    const dz = nz - closestZ;
    const distSq = dx * dx + dz * dz;

    if (distSq < radius * radius) {
      hit = true;
      if (distSq > 0.0001) {
        const dist = Math.sqrt(distSq);
        const push = radius - dist;
        nx += (dx / dist) * push;
        nz += (dz / dist) * push;
      } else {
        // Inside AABB: push out toward nearest edge
        const dLeft = Math.abs(nx - b.minX);
        const dRight = Math.abs(b.maxX - nx);
        const dTop = Math.abs(nz - b.minZ);
        const dBottom = Math.abs(b.maxZ - nz);
        const m = Math.min(dLeft, dRight, dTop, dBottom);
        if (m === dLeft) nx = b.minX - radius;
        else if (m === dRight) nx = b.maxX + radius;
        else if (m === dTop) nz = b.minZ - radius;
        else nz = b.maxZ + radius;
      }
    }
  }

  // Central fountain stone basin collision
  const fDistSq = nx * nx + nz * nz;
  const fMin = 3.8 + radius;
  if (fDistSq < fMin * fMin && fDistSq > 0.0001) {
    hit = true;
    const fDist = Math.sqrt(fDistSq);
    nx = (nx / fDist) * fMin;
    nz = (nz / fDist) * fMin;
  }

  // World borders & waterfront
  if (nx < -CITY_LIMIT + radius) { nx = -CITY_LIMIT + radius; hit = true; }
  if (nx > CITY_LIMIT - radius) { nx = CITY_LIMIT - radius; hit = true; }
  if (nz < -CITY_LIMIT + radius) { nz = -CITY_LIMIT + radius; hit = true; }
  if (nz > WATER_EDGE_Z - 1.2 - radius) { nz = WATER_EDGE_Z - 1.2 - radius; hit = true; }

  return { x: nx, z: nz, hit };
}

export class ApnaShaharEngine {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;
  public audio = new CityAudioEngine();

  private isSoftwareGl: boolean;
  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private city!: CityHandles;

  private sunLight!: THREE.DirectionalLight;
  private hemiLight!: THREE.HemisphereLight;
  private rimLight!: THREE.DirectionalLight;

  private localRig!: PlayerRig;
  private remoteRigs = new Map<string, { rig: PlayerRig; state: PlayerState; targetX: number; targetY: number; targetZ: number; targetRotY: number }>();
  private vehicleRigs = new Map<string, { rig: VehicleRig; state: VehicleState; targetX: number; targetZ: number; targetRotY: number }>();

  // Local simulation state
  private active = false;
  private playerX = 0;
  private playerY = 0;
  private playerZ = 9.2;
  private playerRotY = Math.PI;
  private playerVelY = 0;
  private playerSpeed = 0;
  private grounded = true;
  private mode: 'walk' | 'drive' = 'walk';
  private activeVehicleId: string | null = null;
  private animState: AnimState = 'idle';
  private sitTimer = 0;
  private waveTimer = 0;
  private fuelByVehicle = new Map<string, number>();

  // World clock
  private worldTimeOffsetSec = 105;
  private elapsedSec = 0;
  private frameId = 0;
  private disposed = false;
  private lastTs = 0;
  private emitTimer = 0;
  private snapshotTimer = 0;

  // Camera
  private cameraMode: CameraMode = 'third';
  private camYaw = 0;
  private camPitch = 0.28;
  private camDist = 9.5;
  private isDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private camLookSmooth = new THREE.Vector3(0, 1.5, 9.2);

  // Input state
  private keys = new Set<string>();
  private touchMove = { x: 0, y: 0 };
  private touchSprint = false;

  // Objectives
  private activeDelivery: { x: number; z: number; label: string } | null = null;
  private waypoint: { x: number; z: number; label: string } | null = null;
  private energyRef = 100;
  private currentPrompt: NearbyPrompt | null = null;

  constructor(container: HTMLElement, profile: LocalProfile, callbacks: EngineCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareGl();

    try {
      this.initThree(profile);
    } catch (err) {
      callbacks.onWebglError(
        err instanceof Error ? err.message : 'Unable to initialize 3D WebGL view.'
      );
      return;
    }

    this.bindEvents();
    this.lastTs = performance.now();
    this.scheduleNext();
  }

  private initThree(profile: LocalProfile) {
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(this.container.clientWidth || window.innerWidth, this.container.clientHeight || window.innerHeight);

    this.container.innerHTML = '';
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#8ec5fc');
    this.scene.fog = new THREE.FogExp2('#a8d2f8', 0.0052);

    // Zero-dependency procedural studio environment map for crisp vehicle paint & glass reflections
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(
      58,
      (this.container.clientWidth || window.innerWidth) / Math.max(1, this.container.clientHeight || window.innerHeight),
      0.2,
      460
    );
    this.camera.position.set(18, 12, 22);

    // Warm/Cool 3-point outdoor lighting rig
    this.hemiLight = new THREE.HemisphereLight('#c8e4ff', '#6a7c58', 0.85);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#fff5dc', 2.0);
    this.sunLight.position.set(45, 70, 35);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.width = 1024;
    this.sunLight.shadow.mapSize.height = 1024;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 220;
    const d = 62;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.03;
    this.scene.add(this.sunLight);

    this.rimLight = new THREE.DirectionalLight('#93c5fd', 0.42);
    this.rimLight.position.set(-40, 28, -45);
    this.scene.add(this.rimLight);

    // Build city
    const anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    this.city = buildApnaShaharCity(anisotropy, !this.isSoftwareGl);
    this.scene.add(this.city.group);

    // Local player rig
    this.localRig = createPlayerModel(profile, this.city.textures.contactShadow, !this.isSoftwareGl);
    this.localRig.group.position.set(this.playerX, this.playerY, this.playerZ);
    this.localRig.group.rotation.y = this.playerRotY;
    this.scene.add(this.localRig.group);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Handle context loss gracefully
    this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
    });
  }

  public setPlaying(playing: boolean) {
    this.active = playing;
    if (playing) {
      this.audio.unlock();
      this.camYaw = Math.PI;
    }
  }

  public setEnergy(energy: number) {
    this.energyRef = energy;
  }

  public setWorldTimeOffset(offsetSec: number) {
    this.worldTimeOffsetSec = offsetSec;
  }

  public setTimePeriod(period: 'morning' | 'sunset' | 'night') {
    const targetFrac = period === 'morning' ? 0.36 : period === 'sunset' ? 0.74 : 0.94;
    const currentCycle = (this.elapsedSec % DAY_CYCLE_SECONDS) / DAY_CYCLE_SECONDS;
    let delta = targetFrac - currentCycle;
    if (delta < 0) delta += 1;
    this.worldTimeOffsetSec = delta * DAY_CYCLE_SECONDS;
  }

  public updateLocalProfile(profile: LocalProfile) {
    if (!this.localRig) return;
    this.localRig.shirtMat.color.set(profile.shirtColor);
    this.localRig.pantsMat.color.set(profile.pantsColor);
    this.localRig.hairMat.color.set(profile.hairColor);
    this.localRig.skinMat.color.set(profile.skinColor);
  }

  public setCameraMode(mode: CameraMode) {
    this.cameraMode = mode;
  }

  public cycleCameraMode(): CameraMode {
    const order: CameraMode[] = ['third', 'top', 'hood'];
    const next = order[(order.indexOf(this.cameraMode) + 1) % order.length];
    this.cameraMode = next;
    return next;
  }

  public setTouchMove(x: number, y: number) {
    this.touchMove.x = Math.max(-1, Math.min(1, x));
    this.touchMove.y = Math.max(-1, Math.min(1, y));
  }

  public setTouchSprint(sprinting: boolean) {
    this.touchSprint = sprinting;
  }

  public triggerJump() {
    if (!this.active || this.mode !== 'walk' || !this.grounded) return;
    this.playerVelY = 7.4;
    this.grounded = false;
    this.sitTimer = 0;
    this.audio.playJump();
  }

  public triggerWave() {
    if (!this.active || this.mode !== 'walk') return;
    this.waveTimer = 1.6;
    this.localRig.waveTimer = 1.6;
    this.sitTimer = 0;
    this.callbacks.onWave();
  }

  public triggerSit() {
    this.sitTimer = 8;
  }

  public triggerHorn() {
    if (this.mode === 'drive' && this.activeVehicleId) {
      this.audio.playHorn();
      this.callbacks.onHorn(this.activeVehicleId);
    }
  }

  public triggerInteract() {
    if (!this.active) return;
    if (this.mode === 'drive' && this.activeVehicleId) {
      this.exitVehicle();
      return;
    }
    if (this.currentPrompt) {
      this.callbacks.onInteract(this.currentPrompt);
    }
  }

  public enterVehicleLocal(vehicleId: string) {
    const entry = this.vehicleRigs.get(vehicleId);
    if (!entry) return;
    this.mode = 'drive';
    this.activeVehicleId = vehicleId;
    this.sitTimer = 0;
    this.localRig.group.visible = false;
    this.playerX = entry.state.x;
    this.playerZ = entry.state.z;
    this.playerRotY = entry.state.rotY;
    this.camYaw = entry.state.rotY;
    this.audio.playDoor();
  }

  public exitVehicle(): { vehicleId: string; exitX: number; exitZ: number } | null {
    if (this.mode !== 'drive' || !this.activeVehicleId) return null;
    const vid = this.activeVehicleId;
    const entry = this.vehicleRigs.get(vid);
    let exitX = this.playerX + 2.2;
    let exitZ = this.playerZ;
    if (entry) {
      exitX = entry.state.x - Math.cos(entry.state.rotY) * 2.15;
      exitZ = entry.state.z + Math.sin(entry.state.rotY) * 2.15;
      const fixed = resolveCircleVsBuildings(exitX, exitZ, 0.55);
      exitX = fixed.x;
      exitZ = fixed.z;
      entry.state.speed = 0;
      entry.state.steer = 0;
      entry.state.driverId = null;
    }
    this.mode = 'walk';
    this.activeVehicleId = null;
    this.playerX = exitX;
    this.playerZ = exitZ;
    this.playerY = 0;
    this.playerSpeed = 0;
    this.localRig.group.visible = true;
    this.localRig.group.position.set(this.playerX, 0, this.playerZ);
    this.audio.playDoor();
    this.audio.updateEngine(false, 0);
    return { vehicleId: vid, exitX, exitZ };
  }

  public getActiveVehicleId(): string | null {
    return this.activeVehicleId;
  }

  public getNearestVehicleId(maxDist = 6.5): string | null {
    let bestId: string | null = null;
    let bestD = maxDist;
    for (const [id, entry] of this.vehicleRigs.entries()) {
      const d = Math.hypot(entry.state.x - this.playerX, entry.state.z - this.playerZ);
      if (d < bestD) {
        bestD = d;
        bestId = id;
      }
    }
    return bestId;
  }

  public setDeliveryTarget(target: { x: number; z: number; label: string } | null) {
    this.activeDelivery = target;
    if (this.city?.deliveryBeacon) {
      this.city.deliveryBeacon.visible = !!target;
      if (target) {
        this.city.deliveryBeacon.position.set(target.x, 0, target.z);
      }
    }
  }

  public setWaypoint(target: { x: number; z: number; label: string } | null) {
    this.waypoint = target;
    if (this.city?.waypointBeacon) {
      this.city.waypointBeacon.visible = !!target;
      if (target) {
        this.city.waypointBeacon.position.set(target.x, 0, target.z);
      }
    }
  }

  public teleportTo(x: number, z: number) {
    if (this.mode === 'drive') {
      const v = this.activeVehicleId ? this.vehicleRigs.get(this.activeVehicleId) : null;
      if (v) {
        const res = resolveCircleVsBuildings(x, z, 1.8);
        v.state.x = res.x;
        v.state.z = res.z;
        v.state.speed = 0;
        v.targetX = res.x;
        v.targetZ = res.z;
        this.playerX = res.x;
        this.playerZ = res.z;
        return;
      }
    }
    const res = resolveCircleVsBuildings(x, z, 0.6);
    this.playerX = res.x;
    this.playerZ = res.z;
    this.playerY = 0;
    this.localRig.group.position.set(this.playerX, 0, this.playerZ);
  }

  public syncRemotePlayer(p: PlayerState, isSelf: boolean) {
    if (isSelf) {
      if (!this.active) {
        this.playerX = p.x;
        this.playerZ = p.z;
        this.playerRotY = p.rotY;
      }
      return;
    }
    let entry = this.remoteRigs.get(p.id);
    if (!entry) {
      const rig = createPlayerModel(p, this.city.textures.contactShadow, !this.isSoftwareGl);
      rig.group.position.set(p.x, p.y, p.z);
      rig.group.rotation.y = p.rotY;
      this.scene.add(rig.group);
      entry = { rig, state: { ...p }, targetX: p.x, targetY: p.y, targetZ: p.z, targetRotY: p.rotY };
      this.remoteRigs.set(p.id, entry);
    } else {
      entry.state = { ...p };
      entry.targetX = p.x;
      entry.targetY = p.y;
      entry.targetZ = p.z;
      entry.targetRotY = p.rotY;
      entry.rig.shirtMat.color.set(p.shirtColor);
      entry.rig.pantsMat.color.set(p.pantsColor);
      entry.rig.hairMat.color.set(p.hairColor);
      entry.rig.skinMat.color.set(p.skinColor);
    }
    entry.rig.group.visible = p.mode !== 'drive';
  }

  public removeRemotePlayer(id: string) {
    const entry = this.remoteRigs.get(id);
    if (entry) {
      this.scene.remove(entry.rig.group);
      this.remoteRigs.delete(id);
    }
  }

  public triggerRemoteWave(id: string) {
    const entry = this.remoteRigs.get(id);
    if (entry) {
      entry.rig.waveTimer = 1.6;
    }
  }

  public syncVehicle(v: VehicleState) {
    if (!this.city) return;
    let entry = this.vehicleRigs.get(v.id);
    if (!entry) {
      const rig = createVehicleModel(v.kind, v.color, this.city.textures.contactShadow, !this.isSoftwareGl);
      rig.group.position.set(v.x, 0, v.z);
      rig.group.rotation.y = v.rotY;
      this.scene.add(rig.group);
      entry = { rig, state: { ...v }, targetX: v.x, targetZ: v.z, targetRotY: v.rotY };
      this.vehicleRigs.set(v.id, entry);
      this.fuelByVehicle.set(v.id, v.fuel);
    } else {
      entry.rig.bodyMat.color.set(v.color);
      if (this.activeVehicleId === v.id) {
        entry.state.color = v.color;
        if (v.fuel > (this.fuelByVehicle.get(v.id) ?? 0) + 10) {
          this.fuelByVehicle.set(v.id, v.fuel);
          entry.state.fuel = v.fuel;
        }
      } else {
        entry.state = { ...v };
        entry.targetX = v.x;
        entry.targetZ = v.z;
        entry.targetRotY = v.rotY;
        this.fuelByVehicle.set(v.id, v.fuel);
      }
    }
  }

  private bindEvents() {
    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);

    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    dom.addEventListener('wheel', this.onWheel, { passive: true });
  }

  private onResize = () => {
    if (!this.renderer || !this.camera) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private isTypingInInput(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
  }

  private onKeyDown = (e: KeyboardEvent) => {
    if (this.isTypingInInput(e.target)) return;
    const code = e.code;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
      e.preventDefault();
    }
    this.keys.add(code);
    if (!this.active) return;

    if (code === 'Space') {
      if (this.mode === 'walk') this.triggerJump();
    } else if (code === 'KeyE') {
      this.triggerInteract();
    } else if (code === 'KeyC') {
      this.cycleCameraMode();
    } else if (code === 'KeyG') {
      this.triggerWave();
    } else if (code === 'KeyH') {
      this.triggerHorn();
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private onPointerDown = (e: PointerEvent) => {
    this.isDragging = true;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.audio.unlock();
  };

  private onPointerMove = (e: PointerEvent) => {
    if (!this.isDragging || !this.active) return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.camYaw -= dx * 0.0055;
    this.camPitch = THREE.MathUtils.clamp(this.camPitch + dy * 0.004, 0.08, 0.85);
  };

  private onPointerUp = () => {
    this.isDragging = false;
  };

  private onWheel = (e: WheelEvent) => {
    this.camDist = THREE.MathUtils.clamp(this.camDist + e.deltaY * 0.008, 5.2, 20);
  };

  private scheduleNext() {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      if (gl && typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (this.disposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.ALREADY_SIGNALED;
          if (status === gl.UNSIGNALED) {
            this.frameId = window.setTimeout(poll, 6);
          } else {
            if (sync) gl.deleteSync(sync);
            this.frameId = window.setTimeout(this.tick, 80);
          }
        };
        this.frameId = window.setTimeout(poll, 6);
      } else {
        this.frameId = window.setTimeout(this.tick, 85);
      }
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  private getWorldClockInfo(): { label: string; sunElev: number; nightFactor: number } {
    const cyclePos = ((this.worldTimeOffsetSec + this.elapsedSec) % DAY_CYCLE_SECONDS) / DAY_CYCLE_SECONDS;
    const totalMinutes = Math.floor(cyclePos * 24 * 60);
    const hrs24 = Math.floor(totalMinutes / 60);
    const mins = totalMinutes % 60;
    const suffix = hrs24 >= 12 ? 'PM' : 'AM';
    const hrs12 = hrs24 % 12 === 0 ? 12 : hrs24 % 12;
    const label = `${hrs12}:${String(mins).padStart(2, '0')} ${suffix}`;

    const sunAngle = (cyclePos - 0.25) * Math.PI * 2;
    const sunElev = Math.sin(sunAngle); // -1 midnight to +1 noon
    const nightFactor = THREE.MathUtils.clamp(1 - (sunElev + 0.12) / 0.42, 0, 1);
    return { label, sunElev, nightFactor };
  }

  private updateDayNight(dt: number) {
    const { sunElev, nightFactor } = this.getWorldClockInfo();
    const cyclePos = ((this.worldTimeOffsetSec + this.elapsedSec) % DAY_CYCLE_SECONDS) / DAY_CYCLE_SECONDS;
    const angle = (cyclePos - 0.25) * Math.PI * 2;

    this.sunLight.position.set(Math.cos(angle) * 78, Math.max(12, sunElev * 82), Math.sin(angle) * 32 + 28);

    // Sky & fog color blending
    if (sunElev > 0.2) {
      _skyCurr.copy(_skyDay);
      this.sunLight.color.copy(_sunDay);
      this.sunLight.intensity = 2.0;
    } else if (sunElev > -0.1) {
      const t = (sunElev + 0.1) / 0.3;
      _skyCurr.lerpColors(_skyDusk, _skyDay, t);
      this.sunLight.color.lerpColors(_sunDusk, _sunDay, t);
      this.sunLight.intensity = 1.15 + t * 0.85;
    } else {
      const t = THREE.MathUtils.clamp((sunElev + 0.35) / 0.25, 0, 1);
      _skyCurr.lerpColors(_skyNight, _skyDusk, t);
      this.sunLight.color.lerpColors(_sunNight, _sunDusk, t);
      this.sunLight.intensity = 0.52 + t * 0.63;
    }

    (this.scene.background as THREE.Color).lerp(_skyCurr, Math.min(1, dt * 4));
    (this.scene.fog as THREE.FogExp2).color.copy(this.scene.background as THREE.Color);
    this.hemiLight.intensity = 0.42 + (1 - nightFactor) * 0.5;
    this.rimLight.intensity = 0.28 + nightFactor * 0.22;

    // Building windows & streetlamps glow at night
    const glowVal = 0.06 + nightFactor * 1.35;
    for (let i = 0; i < this.city.nightGlowMaterials.length; i++) {
      this.city.nightGlowMaterials[i].emissiveIntensity = glowVal;
    }
    this.city.lampBulbMat.emissiveIntensity = 0.15 + nightFactor * 2.2;
    for (let i = 0; i < this.city.lampLights.length; i++) {
      this.city.lampLights[i].intensity = nightFactor * 16;
    }

    // Car headlights & cones
    for (const entry of this.vehicleRigs.values()) {
      const occupied = !!entry.state.driverId;
      const headInt = nightFactor > 0.25 || occupied ? 0.5 + nightFactor * 2.2 : 0.25;
      entry.rig.headlightMat.emissiveIntensity = headInt;
      const coneOp = nightFactor * (occupied ? 0.2 : 0.08);
      for (const cone of entry.rig.headlightCones) {
        (cone.material as THREE.MeshBasicMaterial).opacity = coneOp;
      }
    }

    // Keep adaptive background music in sync with driving & night mood
    this.audio.updateWorldContext(this.mode === 'drive', nightFactor > 0.52);
  }

  private updateAmbientWorld(dt: number) {
    // Water shimmer scroll
    this.city.textures.water.offset.x += dt * 0.025;
    this.city.textures.water.offset.y += dt * 0.015;

    // Fountain splash droplets
    for (const drop of this.city.fountainDrops) {
      drop.userData.phase = (drop.userData.phase + dt * 0.95) % 1;
      const t = drop.userData.phase;
      const r = t * 2.4;
      const ang = drop.userData.angle;
      drop.position.set(Math.cos(ang) * r, 2.3 + Math.sin(t * Math.PI) * 1.65 - t * 1.3, Math.sin(ang) * r);
    }

    // Boats bobbing gently on lake
    this.city.boats.forEach((b, i) => {
      b.position.y = -0.25 + Math.sin(this.elapsedSec * 1.4 + i * 2) * 0.09;
      b.rotation.z = Math.sin(this.elapsedSec * 1.1 + i) * 0.035;
    });

    // Clouds drift
    for (const c of this.city.clouds) {
      c.position.x += dt * 1.1;
      if (c.position.x > 135) c.position.x = -135;
    }

    // Cycling traffic lights (14s loop: 5.5s green, 1.5s amber, 7s red)
    for (const sig of this.city.trafficSignals) {
      const cycle = (this.elapsedSec + sig.phaseOffset) % 14;
      const isGreen = cycle < 5.5;
      const isAmber = cycle >= 5.5 && cycle < 7;
      const isRed = cycle >= 7;
      sig.green.emissiveIntensity = isGreen ? 2.4 : 0.04;
      sig.amber.emissiveIntensity = isAmber ? 2.4 : 0.04;
      sig.red.emissiveIntensity = isRed ? 2.4 : 0.04;
    }

    // Gentle circling birds with wing flaps
    for (const bird of this.city.birds) {
      const { orbitR, height, speed, offset, centerZ } = bird.userData;
      const a = this.elapsedSec * speed + offset;
      bird.position.set(
        Math.cos(a) * orbitR,
        height + Math.sin(a * 2.2) * 0.85,
        centerZ + Math.sin(a) * orbitR
      );
      bird.rotation.y = -a;
      const flap = Math.sin(this.elapsedSec * 8 + offset * 3) * 0.42;
      if (bird.children[1]) bird.children[1].rotation.z = flap;
      if (bird.children[2]) bird.children[2].rotation.z = -flap;
    }

    // Spin beacon diamonds
    if (this.city.deliveryBeacon.visible) {
      this.city.deliveryBeacon.children[2].rotation.y += dt * 2.4;
      this.city.deliveryBeacon.children[2].position.y = 3.2 + Math.sin(this.elapsedSec * 3) * 0.4;
    }
    if (this.city.waypointBeacon.visible) {
      this.city.waypointBeacon.children[2].rotation.y -= dt * 2.0;
      this.city.waypointBeacon.children[2].position.y = 3.2 + Math.sin(this.elapsedSec * 2.6) * 0.35;
    }

    // Auto-clear waypoint when player arrives
    if (this.waypoint && Math.hypot(this.waypoint.x - this.playerX, this.waypoint.z - this.playerZ) < 5.2) {
      this.setWaypoint(null);
    }
  }

  private getMovementInput(): { ix: number; iz: number; sprint: boolean; brake: boolean } {
    let ix = this.touchMove.x;
    let iz = this.touchMove.y;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) iz -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) iz += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) ix -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) ix += 1;
    const len = Math.hypot(ix, iz);
    if (len > 1) {
      ix /= len;
      iz /= len;
    }
    const sprint = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchSprint;
    const brake = this.keys.has('Space');
    return { ix, iz, sprint, brake };
  }

  private updateLocalPlayer(dt: number) {
    if (!this.active) {
      this.playerSpeed = 0;
      updatePlayerAnimation(this.localRig, 'idle', 0, dt);
      return;
    }

    const { ix, iz, sprint, brake } = this.getMovementInput();

    if (this.mode === 'drive' && this.activeVehicleId) {
      const entry = this.vehicleRigs.get(this.activeVehicleId);
      if (!entry) return;
      const veh = entry.state;
      let fuel = this.fuelByVehicle.get(veh.id) ?? 100;

      const throttle = -iz;
      const steerInput = -ix;
      const maxSpeed = veh.kind === 'coupe' ? 27 : veh.kind === 'van' ? 18 : 22;
      const accel = throttle !== 0 && fuel > 0 ? (sprint ? 19 : 13) : 0;

      if (throttle > 0 && fuel > 0) {
        veh.speed += throttle * accel * dt;
      } else if (throttle < 0 && fuel > 0) {
        veh.speed += throttle * 14 * dt;
      } else {
        veh.speed *= Math.exp(-2.8 * dt);
      }

      if (brake) {
        veh.speed *= Math.exp(-8.5 * dt);
      }

      veh.speed = THREE.MathUtils.clamp(veh.speed, -10, maxSpeed);
      if (Math.abs(veh.speed) < 0.08) veh.speed = 0;

      // Consume gentle fuel while moving
      if (Math.abs(veh.speed) > 0.5) {
        fuel = Math.max(0, fuel - dt * (sprint ? 0.55 : 0.25));
      }
      this.fuelByVehicle.set(veh.id, fuel);
      veh.fuel = fuel;

      veh.steer = THREE.MathUtils.damp(veh.steer, steerInput, 10, dt);
      if (Math.abs(veh.speed) > 0.35) {
        const dir = veh.speed >= 0 ? 1 : -1;
        veh.rotY += veh.steer * 1.95 * Math.min(1, Math.abs(veh.speed) / 7) * dir * dt;
      }

      const nextX = veh.x + Math.sin(veh.rotY) * veh.speed * dt;
      const nextZ = veh.z + Math.cos(veh.rotY) * veh.speed * dt;
      const col = resolveCircleVsBuildings(nextX, nextZ, 1.55);
      veh.x = col.x;
      veh.z = col.z;
      if (col.hit) {
        veh.speed *= 0.25;
      }

      entry.rig.group.position.set(veh.x, 0, veh.z);
      entry.rig.group.rotation.y = veh.rotY;
      entry.rig.taillightMat.emissiveIntensity = brake || throttle < 0 ? 2.4 : 0.45;
      entry.rig.chassisGroup.rotation.z = THREE.MathUtils.damp(
        entry.rig.chassisGroup.rotation.z,
        -veh.steer * Math.min(1, Math.abs(veh.speed) / 16) * 0.05,
        8,
        dt
      );

      for (const w of entry.rig.wheelMeshes) {
        w.rotation.x += (veh.speed / 0.38) * dt;
      }
      for (const fp of entry.rig.frontWheelPivots) {
        fp.rotation.y = veh.steer * 0.42;
      }

      this.playerX = veh.x;
      this.playerZ = veh.z;
      this.playerRotY = veh.rotY;
      this.playerSpeed = Math.abs(veh.speed);
      this.animState = 'sit';

      if (!this.isDragging) {
        // Gently align chase camera behind vehicle
        const diff = Math.atan2(Math.sin(veh.rotY - this.camYaw), Math.cos(veh.rotY - this.camYaw));
        this.camYaw += diff * Math.min(1, dt * 3.4);
      }

      this.audio.updateEngine(true, this.playerSpeed);
      this.audio.updateFootsteps(dt, 0, false, true);
      return;
    }

    // Walking physics relative to camera yaw
    const moving = Math.hypot(ix, iz) > 0.08;
    const isRunning = moving && sprint && this.energyRef > 5;
    const targetSpeed = moving ? (isRunning ? 10.6 : 5.8) : 0;

    if (moving) {
      this.sitTimer = 0;
      const sinY = Math.sin(this.camYaw);
      const cosY = Math.cos(this.camYaw);
      // Forward vector matches camera look direction (away from camera toward origin)
      const fwdX = -sinY;
      const fwdZ = -cosY;
      const rightX = cosY;
      const rightZ = -sinY;
      const moveX = rightX * ix + fwdX * (-iz);
      const moveZ = rightZ * ix + fwdZ * (-iz);
      const mLen = Math.hypot(moveX, moveZ) || 1;
      const dx = (moveX / mLen) * targetSpeed * dt;
      const dz = (moveZ / mLen) * targetSpeed * dt;

      const resolved = resolveCircleVsBuildings(this.playerX + dx, this.playerZ + dz, 0.52);
      this.playerX = resolved.x;
      this.playerZ = resolved.z;

      const desiredRot = Math.atan2(moveX, moveZ);
      const diff = Math.atan2(Math.sin(desiredRot - this.playerRotY), Math.cos(desiredRot - this.playerRotY));
      this.playerRotY += diff * Math.min(1, dt * 14);
    }

    // Jump & gravity
    if (!this.grounded || this.playerVelY !== 0) {
      this.playerY += this.playerVelY * dt;
      this.playerVelY -= 19.5 * dt;
      if (this.playerY <= 0) {
        this.playerY = 0;
        this.playerVelY = 0;
        this.grounded = true;
      }
    }

    this.playerSpeed = THREE.MathUtils.damp(this.playerSpeed, targetSpeed, 12, dt);
    if (this.waveTimer > 0) this.waveTimer = Math.max(0, this.waveTimer - dt);
    if (this.sitTimer > 0) this.sitTimer = Math.max(0, this.sitTimer - dt);

    if (!this.grounded) this.animState = 'jump';
    else if (this.sitTimer > 0) this.animState = 'sit';
    else if (this.waveTimer > 0) this.animState = 'wave';
    else if (moving) this.animState = isRunning ? 'run' : 'walk';
    else this.animState = 'idle';

    this.localRig.group.position.set(this.playerX, this.playerY, this.playerZ);
    this.localRig.group.rotation.y = this.playerRotY;
    updatePlayerAnimation(this.localRig, this.animState, this.playerSpeed, dt);

    this.audio.updateEngine(false, 0);
    this.audio.updateFootsteps(dt, this.playerSpeed, isRunning, this.grounded);
  }

  private updateRemoteEntities(dt: number) {
    const smooth = Math.min(1, dt * 9);
    for (const entry of this.remoteRigs.values()) {
      entry.rig.group.position.x = THREE.MathUtils.lerp(entry.rig.group.position.x, entry.targetX, smooth);
      entry.rig.group.position.y = THREE.MathUtils.lerp(entry.rig.group.position.y, entry.targetY, smooth);
      entry.rig.group.position.z = THREE.MathUtils.lerp(entry.rig.group.position.z, entry.targetZ, smooth);
      const diff = Math.atan2(
        Math.sin(entry.targetRotY - entry.rig.group.rotation.y),
        Math.cos(entry.targetRotY - entry.rig.group.rotation.y)
      );
      entry.rig.group.rotation.y += diff * smooth;
      updatePlayerAnimation(entry.rig, entry.state.anim, entry.state.speed, dt);
    }

    for (const [id, entry] of this.vehicleRigs.entries()) {
      if (id === this.activeVehicleId) continue;
      entry.rig.group.position.x = THREE.MathUtils.lerp(entry.rig.group.position.x, entry.targetX, smooth);
      entry.rig.group.position.z = THREE.MathUtils.lerp(entry.rig.group.position.z, entry.targetZ, smooth);
      const diff = Math.atan2(
        Math.sin(entry.targetRotY - entry.rig.group.rotation.y),
        Math.cos(entry.targetRotY - entry.rig.group.rotation.y)
      );
      entry.rig.group.rotation.y += diff * smooth;
      for (const w of entry.rig.wheelMeshes) {
        w.rotation.x += (entry.state.speed / 0.38) * dt;
      }
      for (const fp of entry.rig.frontWheelPivots) {
        fp.rotation.y = entry.state.steer * 0.42;
      }
    }
  }

  private updateCamera(dt: number) {
    if (!this.active) {
      // Gentle cinematic showcase orbit over sunlit city behind entry card
      const ang = this.elapsedSec * 0.14;
      _targetCamPos.set(Math.sin(ang) * 38, 19, Math.cos(ang) * 38);
      _targetLook.set(0, 3.5, 0);
      this.camera.position.lerp(_targetCamPos, Math.min(1, dt * 3));
      this.camLookSmooth.lerp(_targetLook, Math.min(1, dt * 3));
      this.camera.lookAt(this.camLookSmooth);
      return;
    }

    if (this.cameraMode === 'hood' && this.mode === 'drive') {
      _targetCamPos.set(
        this.playerX + Math.sin(this.playerRotY) * 0.9,
        2.15,
        this.playerZ + Math.cos(this.playerRotY) * 0.9
      );
      _targetLook.set(
        this.playerX + Math.sin(this.playerRotY) * 16,
        1.7,
        this.playerZ + Math.cos(this.playerRotY) * 16
      );
    } else if (this.cameraMode === 'top') {
      _targetCamPos.set(this.playerX, this.mode === 'drive' ? 38 : 28, this.playerZ + 12);
      _targetLook.set(this.playerX, 0.5, this.playerZ);
    } else {
      const dist = this.mode === 'drive' ? this.camDist + 3.2 : this.camDist;
      const heightOff = this.mode === 'drive' ? 2.1 : 1.55;
      _targetCamPos.set(
        this.playerX + Math.sin(this.camYaw) * Math.cos(this.camPitch) * dist,
        this.playerY + heightOff + Math.sin(this.camPitch) * dist,
        this.playerZ + Math.cos(this.camYaw) * Math.cos(this.camPitch) * dist
      );
      _targetLook.set(this.playerX, this.playerY + heightOff, this.playerZ);
    }

    const followRate = this.cameraMode === 'hood' ? 18 : 9;
    const alpha = 1 - Math.exp(-followRate * dt);
    this.camera.position.lerp(_targetCamPos, alpha);
    this.camLookSmooth.lerp(_targetLook, alpha);
    this.camera.lookAt(this.camLookSmooth);

    // Subtle FOV widening at driving speed
    const targetFov = this.mode === 'drive' ? 58 + Math.min(12, this.playerSpeed * 0.45) : 56;
    if (Math.abs(this.camera.fov - targetFov) > 0.1) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, Math.min(1, dt * 5));
      this.camera.updateProjectionMatrix();
    }
  }

  private detectNearbyPrompt(): NearbyPrompt | null {
    if (this.activeDelivery) {
      const dDel = Math.hypot(this.activeDelivery.x - this.playerX, this.activeDelivery.z - this.playerZ);
      if (dDel < 5.2) {
        return {
          kind: 'delivery',
          id: 'delivery-dropoff',
          label: 'Complete Delivery',
          sublabel: this.activeDelivery.label,
        };
      }
    }

    if (this.mode === 'drive') {
      // Allow refueling / painting while driving close to fuel or garage
      for (const lm of CITY_LANDMARKS) {
        if (lm.kind === 'fuel' || lm.kind === 'garage') {
          const d = Math.hypot(lm.x - this.playerX, lm.z - this.playerZ);
          if (d < lm.radius + 1.5) {
            return {
              kind: 'landmark',
              id: lm.id,
              label: lm.actionText,
              sublabel: lm.name,
            };
          }
        }
      }
      return null;
    }

    // Closest unoccupied vehicle
    let bestVeh: VehicleState | null = null;
    let bestVehD = 4.4;
    for (const entry of this.vehicleRigs.values()) {
      if (entry.state.driverId) continue;
      const d = Math.hypot(entry.state.x - this.playerX, entry.state.z - this.playerZ);
      if (d < bestVehD) {
        bestVehD = d;
        bestVeh = entry.state;
      }
    }
    if (bestVeh) {
      return {
        kind: 'vehicle',
        id: bestVeh.id,
        label: `Drive ${bestVeh.name}`,
        sublabel: `Fuel ${Math.round(bestVeh.fuel)}%`,
      };
    }

    // Closest landmark
    for (const lm of CITY_LANDMARKS) {
      const d = Math.hypot(lm.x - this.playerX, lm.z - this.playerZ);
      if (d < lm.radius) {
        return {
          kind: 'landmark',
          id: lm.id,
          label: lm.actionText,
          sublabel: lm.name,
        };
      }
    }
    return null;
  }

  private emitSnapshot() {
    const { label, nightFactor } = this.getWorldClockInfo();
    this.currentPrompt = this.detectNearbyPrompt();

    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const nameplates: NameplateData[] = [];
    const remoteDots: EngineSnapshot['remoteDots'] = [];

    for (const entry of this.remoteRigs.values()) {
      remoteDots.push({
        id: entry.state.id,
        x: entry.rig.group.position.x,
        z: entry.rig.group.position.z,
        color: entry.state.shirtColor,
        name: entry.state.name,
      });

      if (entry.state.mode === 'drive') continue;
      _vec3.set(
        entry.rig.group.position.x,
        entry.rig.group.position.y + 2.25,
        entry.rig.group.position.z
      );
      const dist = _vec3.distanceTo(this.camera.position);
      if (dist > 45) continue;
      _vec3.project(this.camera);
      if (_vec3.z < 1 && _vec3.x >= -1.05 && _vec3.x <= 1.05 && _vec3.y >= -1.05 && _vec3.y <= 1.05) {
        nameplates.push({
          id: entry.state.id,
          name: entry.state.name,
          color: entry.state.shirtColor,
          x: (_vec3.x * 0.5 + 0.5) * w,
          y: (-_vec3.y * 0.5 + 0.5) * h,
          distance: dist,
          isSelf: false,
        });
      }
    }

    const vehicleDots: EngineSnapshot['vehicleDots'] = [];
    for (const entry of this.vehicleRigs.values()) {
      vehicleDots.push({
        id: entry.state.id,
        x: entry.rig.group.position.x,
        z: entry.rig.group.position.z,
        color: entry.state.color,
        occupied: !!entry.state.driverId,
      });
    }

    const activeVeh = this.activeVehicleId ? this.vehicleRigs.get(this.activeVehicleId)?.state : null;

    this.callbacks.onSnapshot({
      x: this.playerX,
      z: this.playerZ,
      rotY: this.playerRotY,
      speed: this.playerSpeed,
      mode: this.mode,
      vehicleId: this.activeVehicleId,
      vehicleName: activeVeh?.name ?? null,
      fuel: this.activeVehicleId ? this.fuelByVehicle.get(this.activeVehicleId) ?? 100 : 100,
      timeOfDayLabel: label,
      isNight: nightFactor > 0.55,
      prompt: this.currentPrompt,
      nameplates,
      remoteDots,
      vehicleDots,
      activeDelivery: this.activeDelivery,
      waypoint: this.waypoint,
    });
  }

  private tick = () => {
    if (this.disposed) return;
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTs) / 1000));
    this.lastTs = now;
    this.elapsedSec += dt;

    this.updateDayNight(dt);
    this.updateAmbientWorld(dt);
    this.updateLocalPlayer(dt);
    this.updateRemoteEntities(dt);
    this.updateCamera(dt);

    // Emit network updates at ~14Hz when playing
    this.emitTimer += dt;
    if (this.active && this.emitTimer >= 0.072) {
      this.emitTimer = 0;
      this.callbacks.onMoveEmit({
        x: this.playerX,
        y: this.playerY,
        z: this.playerZ,
        rotY: this.playerRotY,
        speed: this.playerSpeed,
        anim: this.animState,
        mode: this.mode,
        vehicleId: this.activeVehicleId,
      });
      if (this.mode === 'drive' && this.activeVehicleId) {
        const entry = this.vehicleRigs.get(this.activeVehicleId);
        if (entry) {
          this.callbacks.onVehicleMoveEmit({
            vehicleId: entry.state.id,
            x: entry.state.x,
            z: entry.state.z,
            rotY: entry.state.rotY,
            speed: entry.state.speed,
            steer: entry.state.steer,
            fuel: this.fuelByVehicle.get(entry.state.id) ?? 100,
          });
        }
      }
    }

    // Emit throttled UI snapshot at ~10Hz
    this.snapshotTimer += dt;
    if (this.snapshotTimer >= 0.1) {
      this.snapshotTimer = 0;
      this.emitSnapshot();
    }

    this.renderer.render(this.scene, this.camera);
    this.scheduleNext();
  };

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    this.city?.dispose();
    this.audio.dispose();
    this.renderer?.dispose();
  }
}

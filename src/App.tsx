import {
  Brain,
  Camera,
  Car,
  ChevronDown,
  ChevronUp,
  Compass,
  Hand,
  MapPin,
  MessageSquare,
  Moon,
  Music,
  Send,
  Sun,
  Sunrise,
  User,
  Users,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  type AssistantGameContext,
  type ChatMessage,
  type ClientToServerMessage,
  type PlayerState,
  type ServerToClientMessage,
  type VehicleState,
  CAR_PAINT_PALETTE,
  CITY_LANDMARKS,
  DELIVERY_DROPOFF_POINTS,
  INITIAL_VEHICLES,
  SHIRT_PALETTE,
} from '../shared/protocol';
import { AssistantPanel } from './components/AssistantPanel';
import { CityMinimap } from './components/CityMinimap';
import { PWAInstallButton } from './components/PWAInstallButton';
import { TouchControls } from './components/TouchControls';
import { type AudioStatus, type MusicStation } from './game/audio';
import {
  ApnaShaharEngine,
  type EngineSnapshot,
  type NearbyPrompt,
} from './game/worldController';
import { useOnlineStatus } from './hooks/usePWAInstall';

type DockTab = 'none' | 'assistant' | 'chat' | 'music' | 'city' | 'players' | 'profile';

const AUDIO_PREFS_KEY = 'apna_shahar_audio_v1';

function loadAudioPrefs(): { volume: number; station: MusicStation } {
  try {
    const raw = localStorage.getItem(AUDIO_PREFS_KEY);
    if (!raw) return { volume: 0.55, station: 'auto' };
    const p = JSON.parse(raw) as { volume?: number; station?: MusicStation };
    const validStations: MusicStation[] = ['auto', 'lofi', 'drive', 'acoustic', 'off'];
    return {
      volume: typeof p.volume === 'number' ? Math.max(0, Math.min(1, p.volume)) : 0.55,
      station: p.station && validStations.includes(p.station) ? p.station : 'auto',
    };
  } catch {
    return { volume: 0.55, station: 'auto' };
  }
}

interface SavedProfile {
  name: string;
  shirtColor: string;
  pantsColor: string;
  hairColor: string;
  skinColor: string;
  coins: number;
  level: number;
  xp: number;
  deliveries: number;
}

const PROFILE_STORAGE_KEY = 'apna_shahar_profile_v1';

const DEFAULT_PROFILE: SavedProfile = {
  name: 'Aarav',
  shirtColor: SHIRT_PALETTE[0],
  pantsColor: '#1e293b',
  hairColor: '#1c1917',
  skinColor: '#d9a077',
  coins: 500,
  level: 1,
  xp: 0,
  deliveries: 0,
};

function loadSavedProfile(): SavedProfile {
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) return DEFAULT_PROFILE;
    const parsed = JSON.parse(raw) as Partial<SavedProfile>;
    return {
      ...DEFAULT_PROFILE,
      ...parsed,
      name: typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.trim().slice(0, 20) : DEFAULT_PROFILE.name,
    };
  } catch {
    return DEFAULT_PROFILE;
  }
}

const EMPTY_SNAPSHOT: EngineSnapshot = {
  x: 0,
  z: 9.2,
  rotY: Math.PI,
  speed: 0,
  mode: 'walk',
  vehicleId: null,
  vehicleName: null,
  fuel: 100,
  timeOfDayLabel: '9:30 AM',
  isNight: false,
  prompt: null,
  nameplates: [],
  remoteDots: [],
  vehicleDots: [],
  activeDelivery: null,
  waypoint: null,
};

export default function App() {
  const mountRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<ApnaShaharEngine | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const selfIdRef = useRef<string>('');
  const chatEndRef = useRef<HTMLDivElement>(null);

  const [profile, setProfile] = useState<SavedProfile>(loadSavedProfile);
  const profileRef = useRef<SavedProfile>(profile);
  profileRef.current = profile;

  const [started, setStarted] = useState(false);
  const startedRef = useRef(false);
  startedRef.current = started;

  const [connState, setConnState] = useState<'connecting' | 'online' | 'offline'>('connecting');
  const [webglError, setWebglError] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<EngineSnapshot>(EMPTY_SNAPSHOT);
  const snapshotRef = useRef<EngineSnapshot>(EMPTY_SNAPSHOT);
  snapshotRef.current = snapshot;

  // Real-life vitals
  const [energy, setEnergy] = useState(95);
  const [hunger, setHunger] = useState(90);
  const energyRef = useRef(95);
  const hungerRef = useRef(90);
  energyRef.current = energy;
  hungerRef.current = hunger;

  // Multiplayer state
  const [players, setPlayers] = useState<PlayerState[]>([]);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');

  // UI panels & dock
  const [dockTab, setDockTab] = useState<DockTab>('none');
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [muted, setMuted] = useState(false);
  const [audioStatus, setAudioStatus] = useState<AudioStatus>(() => {
    const prefs = loadAudioPrefs();
    return {
      playing: false,
      muted: false,
      station: prefs.station,
      activeTrack: 'lofi',
      trackTitle: prefs.station === 'off' ? 'Radio Off' : 'Sunny Lo-Fi (Raag Breeze)',
      volume: prefs.volume,
    };
  });
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [showPaintModal, setShowPaintModal] = useState(false);
  const [activeDelivery, setActiveDelivery] = useState<{ label: string; x: number; z: number; reward: number } | null>(null);
  const activeDeliveryRef = useRef(activeDelivery);
  activeDeliveryRef.current = activeDelivery;

  const isBrowserOnline = useOnlineStatus();

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3400);
  }, []);

  const sendWs = useCallback((msg: ClientToServerMessage) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(msg));
    }
  }, []);

  const updateProfilePersist = useCallback(
    (updater: (prev: SavedProfile) => SavedProfile) => {
      setProfile((prev) => {
        const next = updater(prev);
        try {
          localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        sendWs({
          type: 'player:profile',
          name: next.name,
          shirtColor: next.shirtColor,
          pantsColor: next.pantsColor,
          hairColor: next.hairColor,
          skinColor: next.skinColor,
          coins: next.coins,
          level: next.level,
        });
        return next;
      });
    },
    [sendWs]
  );

  const awardCoinsAndXp = useCallback(
    (coinDelta: number, xpGain = 0) => {
      updateProfilePersist((prev) => {
        const coins = Math.max(0, prev.coins + coinDelta);
        const totalXp = prev.xp + xpGain;
        const level = Math.max(1, 1 + Math.floor(totalXp / 100));
        if (level > prev.level) {
          engineRef.current?.audio.playLevelUp();
          window.setTimeout(() => showToast(`Level Up! Welcome to Level ${level}`), 900);
        }
        const deliveries = coinDelta >= 300 ? prev.deliveries + 1 : prev.deliveries;
        return { ...prev, coins, xp: totalXp, level, deliveries };
      });
    },
    [updateProfilePersist, showToast]
  );

  // Interaction handler (vehicles, delivery, shops, home, park)
  const handleInteract = useCallback(
    (prompt: NearbyPrompt) => {
      const eng = engineRef.current;
      if (!eng) return;

      if (prompt.kind === 'vehicle') {
        eng.enterVehicleLocal(prompt.id);
        sendWs({ type: 'vehicle:enter', vehicleId: prompt.id });
        const vehName = prompt.label.replace('Drive ', '');
        if (prompt.id === 'veh-taxi-1' && !activeDeliveryRef.current) {
          const pick =
            DELIVERY_DROPOFF_POINTS[Math.floor(Math.random() * DELIVERY_DROPOFF_POINTS.length)];
          const reward = 360 + Math.floor(Math.random() * 5) * 45;
          setActiveDelivery({ label: pick.label, x: pick.x, z: pick.z, reward });
          eng.setDeliveryTarget({ x: pick.x, z: pick.z, label: pick.label });
          showToast(`Taxi Fare! Drop passenger at ${pick.label} (+₹${reward})`);
        } else {
          showToast(`Entered ${vehName} · Press H horn · R radio`);
        }
        return;
      }

      if (prompt.kind === 'delivery') {
        const del = activeDeliveryRef.current;
        if (!del) return;
        awardCoinsAndXp(del.reward, 35);
        eng.audio.playCoin();
        eng.setDeliveryTarget(null);
        setActiveDelivery(null);
        showToast(`Drop-off complete! Earned +₹${del.reward}`);
        return;
      }

      const lm = CITY_LANDMARKS.find((l) => l.id === prompt.id);
      if (!lm) return;

      const p = profileRef.current;
      switch (lm.kind) {
        case 'cafe':
          if (p.coins < (lm.cost ?? 40)) {
            showToast('Not enough cash for chai. Work a shift or delivery job!');
            return;
          }
          awardCoinsAndXp(-(lm.cost ?? 40), 5);
          setHunger((h) => Math.min(100, h + 42));
          setEnergy((e) => Math.min(100, e + 30));
          eng.audio.playSip();
          showToast('Hot Masala Chai & snack! Hunger +42%, Energy +30%');
          break;
        case 'mart':
          if (p.coins < (lm.cost ?? 60)) {
            showToast('Need ₹60 for a meal box.');
            return;
          }
          awardCoinsAndXp(-(lm.cost ?? 60), 5);
          setHunger(100);
          setEnergy((e) => Math.min(100, e + 20));
          eng.audio.playCoin();
          showToast('Meal box enjoyed! Hunger full');
          break;
        case 'office':
          if (energyRef.current < 15) {
            showToast('Too tired to work! Rest at Shanti Residency or grab chai.');
            return;
          }
          awardCoinsAndXp(lm.reward ?? 180, 25);
          setEnergy((e) => Math.max(0, e - 18));
          setHunger((h) => Math.max(0, h - 10));
          eng.audio.playCoin();
          showToast(`Quick shift complete! Earned +₹${lm.reward ?? 180}`);
          break;
        case 'delivery': {
          if (activeDeliveryRef.current) {
            showToast(`Deliver your current parcel to ${activeDeliveryRef.current.label}`);
            return;
          }
          const pick =
            DELIVERY_DROPOFF_POINTS[Math.floor(Math.random() * DELIVERY_DROPOFF_POINTS.length)];
          const reward = 280 + Math.floor(Math.random() * 5) * 35;
          const target = { label: pick.label, x: pick.x, z: pick.z, reward };
          setActiveDelivery(target);
          eng.setDeliveryTarget({ x: pick.x, z: pick.z, label: pick.label });
          showToast(`Deliver parcel to ${pick.label} for ₹${reward}`);
          break;
        }
        case 'fuel': {
          const vid = eng.getActiveVehicleId() || eng.getNearestVehicleId(8);
          if (!vid) {
            showToast('Bring a car closer to refuel.');
            return;
          }
          if (p.coins < (lm.cost ?? 50)) {
            showToast('Need ₹50 to refuel.');
            return;
          }
          awardCoinsAndXp(-(lm.cost ?? 50), 5);
          sendWs({ type: 'vehicle:refuel', vehicleId: vid });
          eng.audio.playCoin();
          showToast('Tank refilled to 100%!');
          break;
        }
        case 'garage': {
          const vid = eng.getActiveVehicleId() || eng.getNearestVehicleId(9);
          if (!vid) {
            showToast('Drive or park a car at Auto Garage to paint it.');
            return;
          }
          setShowPaintModal(true);
          break;
        }
        case 'home':
          setEnergy(100);
          eng.audio.playCoin();
          showToast('Rested at Shanti Residency · Energy 100%');
          break;
        case 'clinic':
          if (p.coins < (lm.cost ?? 70)) {
            showToast('Need ₹70 for a wellness refresh.');
            return;
          }
          awardCoinsAndXp(-(lm.cost ?? 70), 8);
          setEnergy(100);
          setHunger(100);
          eng.audio.playCoin();
          showToast('Wellness check complete! Energy & Hunger full');
          break;
        case 'park':
          eng.triggerSit();
          setEnergy((e) => Math.min(100, e + 15));
          showToast('Relaxing by Central Fountain · Energy +15%');
          break;
      }
    },
    [awardCoinsAndXp, sendWs, showToast]
  );

  // Mount Three.js engine once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const eng = new ApnaShaharEngine(container, profileRef.current, {
      onSnapshot: (snap) => setSnapshot(snap),
      onMoveEmit: (payload) => sendWs({ type: 'player:move', ...payload }),
      onVehicleMoveEmit: (payload) => sendWs({ type: 'vehicle:move', ...payload }),
      onInteract: handleInteract,
      onWave: () => sendWs({ type: 'emote:wave' }),
      onHorn: (vehicleId) => sendWs({ type: 'vehicle:horn', vehicleId }),
      onWebglError: (msg) => setWebglError(msg),
    });

    const prefs = loadAudioPrefs();
    eng.audio.setVolume(prefs.volume);
    eng.audio.setStation(prefs.station);
    eng.audio.setStatusListener((st) => setAudioStatus(st));

    // Seed initial vehicles immediately so city looks alive even offline
    INITIAL_VEHICLES.forEach((v) => eng.syncVehicle(v));
    engineRef.current = eng;

    return () => {
      eng.audio.setStatusListener(undefined);
      eng.dispose();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep engine profile & energy synced
  useEffect(() => {
    engineRef.current?.updateLocalProfile(profile);
  }, [profile]);

  useEffect(() => {
    engineRef.current?.setEnergy(energy);
  }, [energy]);

  // Passive real-life hunger & energy drift while playing
  useEffect(() => {
    if (!started) return;
    const timer = window.setInterval(() => {
      setHunger((h) => Math.max(0, h - 0.14));
      setEnergy((e) => Math.max(0, e - (snapshotRef.current.speed > 7 && snapshotRef.current.mode === 'walk' ? 0.25 : 0.06)));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [started]);

  // Keyboard shortcut T to open online chat
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!startedRef.current) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.code === 'KeyT') {
        e.preventDefault();
        setDockCollapsed(false);
        setDockTab('chat');
      } else if (e.code === 'KeyM') {
        e.preventDefault();
        setDockCollapsed(false);
        setDockTab((t) => (t === 'city' ? 'none' : 'city'));
      } else if (e.code === 'KeyR') {
        e.preventDefault();
        const nextSt = engineRef.current?.audio.cycleStation();
        if (nextSt) {
          saveAudioPrefs({ station: nextSt });
          showToast(`Radio: ${nextSt === 'auto' ? 'Auto Adaptive' : nextSt === 'lofi' ? 'Sunny Lo-Fi' : nextSt === 'drive' ? 'Night Drive' : nextSt === 'acoustic' ? 'Chai Acoustic' : 'Off'}`);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // WebSocket Multiplayer Client with reconnect
  useEffect(() => {
    let closedByUnmount = false;
    let attempt = 0;

    const connect = () => {
      if (closedByUnmount) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${window.location.host}/ws`;
      setConnState('connecting');

      let ws: WebSocket;
      try {
        ws = new WebSocket(url);
      } catch {
        setConnState('offline');
        return;
      }
      wsRef.current = ws;

      ws.onopen = () => {
        attempt = 0;
        setConnState('online');
        if (startedRef.current) {
          const p = profileRef.current;
          sendWs({
            type: 'player:join',
            name: p.name,
            shirtColor: p.shirtColor,
            pantsColor: p.pantsColor,
            hairColor: p.hairColor,
            skinColor: p.skinColor,
            coins: p.coins,
            level: p.level,
          });
        }
      };

      ws.onmessage = (ev) => {
        let msg: ServerToClientMessage;
        try {
          msg = JSON.parse(String(ev.data)) as ServerToClientMessage;
        } catch {
          return;
        }
        const eng = engineRef.current;

        switch (msg.type) {
          case 'init': {
            selfIdRef.current = msg.selfId;
            eng?.setWorldTimeOffset(msg.worldTimeOffsetSec);
            setPlayers(msg.players);
            msg.players.forEach((p) => eng?.syncRemotePlayer(p, p.id === msg.selfId));
            msg.vehicles.forEach((v) => eng?.syncVehicle(v));
            setChat(msg.chat);
            break;
          }
          case 'player:joined': {
            setPlayers((prev) => (prev.some((p) => p.id === msg.player.id) ? prev : [...prev, msg.player]));
            eng?.syncRemotePlayer(msg.player, msg.player.id === selfIdRef.current);
            break;
          }
          case 'player:updated': {
            setPlayers((prev) => {
              const idx = prev.findIndex((p) => p.id === msg.player.id);
              if (idx === -1) return [...prev, msg.player];
              const copy = [...prev];
              copy[idx] = msg.player;
              return copy;
            });
            eng?.syncRemotePlayer(msg.player, msg.player.id === selfIdRef.current);
            break;
          }
          case 'player:left': {
            setPlayers((prev) => prev.filter((p) => p.id !== msg.id));
            eng?.removeRemotePlayer(msg.id);
            break;
          }
          case 'vehicle:updated': {
            eng?.syncVehicle(msg.vehicle);
            break;
          }
          case 'vehicle:horn': {
            if (msg.byId !== selfIdRef.current) {
              eng?.audio.playHorn();
            }
            break;
          }
          case 'player:wave': {
            if (msg.id !== selfIdRef.current) {
              eng?.triggerRemoteWave(msg.id);
            }
            break;
          }
          case 'chat:message': {
            if (!msg.message.system && msg.message.playerId !== selfIdRef.current) {
              eng?.audio.playChatPop();
            }
            setChat((prev) =>
              prev.some((m) => m.id === msg.message.id)
                ? prev
                : [...prev.slice(-59), msg.message]
            );
            break;
          }
        }
      };

      ws.onclose = () => {
        if (closedByUnmount) return;
        setConnState('offline');
        const delay = Math.min(10000, 1200 * Math.pow(1.6, attempt++));
        reconnectTimerRef.current = window.setTimeout(connect, delay);
      };
    };

    connect();
    return () => {
      closedByUnmount = true;
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
    };
  }, [sendWs]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chat.length, dockTab]);

  const handleStart = () => {
    const cleanName = profile.name.trim() || 'Citizen';
    updateProfilePersist((prev) => ({ ...prev, name: cleanName }));
    setStarted(true);
    engineRef.current?.setPlaying(true);
    sendWs({
      type: 'player:join',
      name: cleanName,
      shirtColor: profile.shirtColor,
      pantsColor: profile.pantsColor,
      hairColor: profile.hairColor,
      skinColor: profile.skinColor,
      coins: profile.coins,
      level: profile.level,
    });
  };

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    const text = chatInput.trim();
    if (!text) return;
    if (connState !== 'online') {
      showToast('You are offline. Reconnect to chat with other players.');
      return;
    }
    sendWs({ type: 'chat:send', text });
    setChatInput('');
  };

  const handleSetWaypoint = useCallback(
    (landmarkId: string) => {
      const lm = CITY_LANDMARKS.find((l) => l.id === landmarkId);
      if (!lm) return;
      engineRef.current?.setWaypoint({ x: lm.x, z: lm.z, label: lm.name });
      showToast(`Waypoint set to ${lm.name}`);
    },
    [showToast]
  );

  const handlePaintVehicle = (color: string) => {
    const eng = engineRef.current;
    if (!eng) return;
    const vid = eng.getActiveVehicleId() || eng.getNearestVehicleId(9);
    if (!vid) {
      setShowPaintModal(false);
      return;
    }
    if (profile.coins < 80) {
      showToast('Need ₹80 to paint your car.');
      return;
    }
    awardCoinsAndXp(-80, 10);
    eng.syncVehicle({
      ...(INITIAL_VEHICLES.find((v) => v.id === vid) as VehicleState),
      color,
      id: vid,
      x: snapshot.x,
      z: snapshot.z,
      rotY: snapshot.rotY,
      fuel: snapshot.fuel,
    });
    sendWs({ type: 'vehicle:paint', vehicleId: vid, color });
    eng.audio.playCoin();
    setShowPaintModal(false);
    showToast('Fresh paint applied at Auto Garage!');
  };

  const getAssistantContext = useCallback((): AssistantGameContext => {
    const s = snapshotRef.current;
    const p = profileRef.current;
    let nearbyName: string | null = null;
    for (const lm of CITY_LANDMARKS) {
      if (Math.hypot(lm.x - s.x, lm.z - s.z) < lm.radius + 5) {
        nearbyName = lm.name;
        break;
      }
    }
    return {
      playerName: p.name,
      coins: p.coins,
      level: p.level,
      energy: energyRef.current,
      hunger: hungerRef.current,
      fuel: s.mode === 'drive' ? s.fuel : null,
      mode: s.mode,
      vehicleName: s.vehicleName,
      x: s.x,
      z: s.z,
      timeOfDayLabel: s.timeOfDayLabel,
      onlinePlayers: Math.max(1, players.length),
      nearbyLandmarkName: nearbyName,
      activeDeliveryLabel: activeDeliveryRef.current?.label ?? null,
    };
  }, [players.length]);

  const saveAudioPrefs = useCallback((partial: { volume?: number; station?: MusicStation }) => {
    try {
      const current = loadAudioPrefs();
      localStorage.setItem(AUDIO_PREFS_KEY, JSON.stringify({ ...current, ...partial }));
    } catch {
      // ignore
    }
  }, []);

  const handleSelectStation = (station: MusicStation) => {
    engineRef.current?.audio.setStation(station);
    saveAudioPrefs({ station });
    if (station !== 'off' && muted) {
      setMuted(false);
    }
  };

  const handleVolumeChange = (vol: number) => {
    engineRef.current?.audio.setVolume(vol);
    saveAudioPrefs({ volume: vol });
    if (vol > 0 && muted) {
      setMuted(false);
    }
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    engineRef.current?.audio.setMuted(next);
  };

  const handleDockInteract = () => {
    const eng = engineRef.current;
    if (!eng) return;
    if (snapshot.mode === 'drive') {
      const exited = eng.exitVehicle();
      if (exited) {
        sendWs({ type: 'vehicle:exit', ...exited });
      }
    } else {
      eng.triggerInteract();
    }
  };

  const onlineCount = Math.max(started ? 1 : 0, players.length);
  const speedKmh = Math.round(snapshot.speed * 3.6);

  return (
    <div className="relative h-full w-full overflow-hidden bg-slate-950 text-slate-100">
      {/* Isolated WebGL Canvas Container */}
      <div ref={mountRef} className="absolute inset-0 z-0 h-full w-full" />

      {/* Graceful WebGL fallback */}
      {webglError && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950 p-6 text-center">
          <div className="max-w-md rounded-xl border border-white/15 bg-slate-900 p-6">
            <h2 className="text-lg font-bold text-white">3D View Unavailable</h2>
            <p className="mt-2 text-sm text-slate-300">{webglError}</p>
          </div>
        </div>
      )}

      {/* Projected 3D Remote Player Nameplates */}
      {started &&
        snapshot.nameplates.map((np) => (
          <div
            key={np.id}
            className="pointer-events-none fixed z-10 -translate-x-1/2 -translate-y-full"
            style={{ left: `${np.x}px`, top: `${np.y}px` }}
          >
            <div className="flex items-center gap-1.5 rounded-md border border-white/15 bg-slate-950/80 px-2 py-0.5 text-[11px] font-semibold text-white whitespace-nowrap shadow">
              <span
                className="inline-block h-2 w-2 rounded-full"
                style={{ backgroundColor: np.color }}
              />
              <span>{np.name}</span>
            </div>
          </div>
        ))}

      {/* Welcome / Entry Screen over live 3D city orbit */}
      {!started && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-slate-950/35 p-4">
          <div className="w-full max-w-md rounded-2xl border border-white/15 bg-slate-950/88 p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h1 className="text-2xl font-extrabold tracking-tight text-white">
                  Flow Chart
                </h1>
                <p className="mt-1 text-xs text-slate-300">
                  3D Real-Life City · Online Multiplayer · Drive, Work & Chat
                </p>
              </div>
              <PWAInstallButton compact />
            </div>

            <div className="mt-5 space-y-4">
              <div>
                <label
                  htmlFor="player-name"
                  className="block text-xs font-medium text-slate-300"
                >
                  Your Name
                </label>
                <input
                  id="player-name"
                  type="text"
                  maxLength={20}
                  value={profile.name}
                  onChange={(e) => setProfile((p) => ({ ...p, name: e.target.value }))}
                  placeholder="Enter your name"
                  className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
                />
              </div>

              <div>
                <span className="block text-xs font-medium text-slate-300">
                  Outfit Color
                </span>
                <div className="mt-2 flex flex-wrap gap-2">
                  {SHIRT_PALETTE.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setProfile((p) => ({ ...p, shirtColor: hex }))}
                      className={`h-8 w-8 rounded-lg border-2 transition-transform cursor-pointer ${
                        profile.shirtColor === hex
                          ? 'border-white scale-110'
                          : 'border-white/20 hover:scale-105'
                      }`}
                      style={{ backgroundColor: hex }}
                      aria-label={`Choose outfit color ${hex}`}
                    />
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={handleStart}
                className="w-full rounded-xl bg-amber-500 py-3 text-sm font-bold text-slate-950 hover:bg-amber-400 transition-colors cursor-pointer"
              >
                {connState === 'online'
                  ? `Play Online (${onlineCount} live)`
                  : 'Enter City'}
              </button>

              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>
                  WASD move · E drive · R radio · T chat
                </span>
                <span className="font-mono-num">
                  Wallet ₹{profile.coins}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Active In-Game HUD */}
      {started && (
        <>
          {/* Minimal Top-Left Header Bar (Unboxed metadata with separators) */}
          <div className="pointer-events-auto fixed top-3.5 left-3.5 z-20 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-white/15 bg-slate-950/82 px-3.5 py-2 shadow-lg">
            <span className="text-sm font-bold tracking-tight text-white whitespace-nowrap shrink-0">
              Flow Chart
            </span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span className="font-mono-num text-xs font-medium text-amber-300 whitespace-nowrap shrink-0">
              ₹{Math.round(profile.coins)}
            </span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span className="font-mono-num text-xs text-slate-300 whitespace-nowrap shrink-0">
              Lvl {profile.level}
            </span>
            <span aria-hidden="true" className="text-slate-600 hidden sm:inline">·</span>
            <span className="font-mono-num text-xs text-slate-300 hidden sm:inline whitespace-nowrap shrink-0">
              {snapshot.timeOfDayLabel}
            </span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span className="text-xs text-slate-200 whitespace-nowrap shrink-0">
              {connState === 'online'
                ? `${onlineCount} online`
                : connState === 'connecting'
                ? 'Connecting'
                : 'Offline'}
            </span>
          </div>

          {/* Offline Notice (only when disconnected) */}
          {(!isBrowserOnline || connState === 'offline') && (
            <div className="pointer-events-none fixed top-16 left-3.5 z-20 inline-flex items-center gap-1.5 rounded-lg border border-amber-400/35 bg-slate-950/88 px-2.5 py-1 text-[11px] font-medium text-amber-200">
              <WifiOff className="h-3.5 w-3.5" />
              <span>Solo Offline Mode · Auto-reconnecting</span>
            </div>
          )}

          {/* Active Delivery / Waypoint Top-Center Banner */}
          {(activeDelivery || snapshot.waypoint) && (
            <div className="pointer-events-auto fixed top-3.5 left-1/2 z-20 hidden -translate-x-1/2 items-center gap-2 rounded-xl border border-white/15 bg-slate-950/85 px-3.5 py-2 text-xs text-white shadow-lg md:flex">
              <Compass className="h-4 w-4 text-sky-400 shrink-0" />
              <span className="truncate max-w-xs">
                {activeDelivery
                  ? `Deliver to ${activeDelivery.label} (+₹${activeDelivery.reward})`
                  : `Waypoint: ${snapshot.waypoint?.label}`}
              </span>
              {!activeDelivery && snapshot.waypoint && (
                <button
                  type="button"
                  onClick={() => engineRef.current?.setWaypoint(null)}
                  className="text-slate-400 hover:text-white cursor-pointer"
                  aria-label="Clear waypoint"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}

          {/* Transient Toast Feedback */}
          {toast && (
            <div className="pointer-events-none fixed top-20 left-1/2 z-30 -translate-x-1/2 rounded-xl border border-amber-400/30 bg-slate-950/92 px-4 py-2 text-xs font-medium text-amber-100 shadow-xl whitespace-nowrap">
              {toast}
            </div>
          )}

          {/* Minimap (Bottom-Right on Desktop) */}
          <div className="fixed right-3.5 bottom-3.5 z-20 hidden sm:block">
            <CityMinimap snapshot={snapshot} onSelectLandmark={handleSetWaypoint} />
          </div>

          {/* Contextual Interact Prompt above Bottom Dock */}
          {(snapshot.prompt || snapshot.mode === 'drive') && (
            <div className="fixed bottom-24 left-1/2 z-20 -translate-x-1/2 md:bottom-24">
              <button
                type="button"
                onClick={handleDockInteract}
                className="flex items-center gap-2 rounded-xl border border-amber-300/50 bg-slate-950/90 px-4 py-2 text-xs font-semibold text-white shadow-xl hover:bg-slate-900 transition-colors whitespace-nowrap cursor-pointer"
              >
                <span className="inline-flex h-5 w-5 items-center justify-center rounded bg-amber-500 text-[11px] font-bold text-slate-950">
                  E
                </span>
                <span>
                  {snapshot.mode === 'drive' && !snapshot.prompt
                    ? `Exit ${snapshot.vehicleName ?? 'Vehicle'}`
                    : snapshot.prompt?.label}
                </span>
                {snapshot.prompt?.sublabel && (
                  <span className="text-slate-400">· {snapshot.prompt.sublabel}</span>
                )}
              </button>
            </div>
          )}

          {/* Open Dock Panel Drawer (Anchored right above the bottom dock) */}
          {!dockCollapsed && dockTab !== 'none' && (
            <div className="fixed bottom-20 left-1/2 z-20 h-[340px] w-[min(430px,92vw)] -translate-x-1/2 overflow-hidden rounded-2xl border border-white/15 bg-slate-950/92 p-3.5 shadow-2xl">
              {dockTab === 'assistant' && (
                <AssistantPanel
                  contextProvider={getAssistantContext}
                  onSetWaypoint={handleSetWaypoint}
                />
              )}

              {dockTab === 'chat' && (
                <div className="flex h-full flex-col">
                  <div className="flex items-center justify-between border-b border-white/10 pb-2">
                    <span className="text-sm font-semibold text-white">Online City Chat</span>
                    <span className="text-[11px] text-slate-400">{onlineCount} live</span>
                  </div>
                  <div className="thin-scroll mt-2 flex-1 space-y-2 overflow-y-auto pr-1">
                    {chat.map((m) => (
                      <div key={m.id} className={m.system ? 'text-[11px] text-slate-400 italic' : 'text-xs leading-relaxed'}>
                        {!m.system && (
                          <span className="font-semibold mr-1.5" style={{ color: m.playerColor }}>
                            {m.playerName}:
                          </span>
                        )}
                        <span className={m.system ? '' : 'text-slate-200'}>{m.text}</span>
                      </div>
                    ))}
                    <div ref={chatEndRef} />
                  </div>
                  <form onSubmit={handleSendChat} className="mt-2 flex items-center gap-1.5 border-t border-white/10 pt-2">
                    <input
                      type="text"
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      maxLength={160}
                      placeholder={connState === 'online' ? 'Say hello to online players...' : 'Offline — chat unavailable'}
                      className="min-w-0 flex-1 rounded-lg border border-white/15 bg-slate-900 px-2.5 py-1.5 text-xs text-white placeholder-slate-400 focus:border-amber-400 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={!chatInput.trim() || connState !== 'online'}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500 text-slate-950 hover:bg-amber-400 disabled:opacity-40 cursor-pointer shrink-0"
                      aria-label="Send chat message"
                    >
                      <Send className="h-3.5 w-3.5" />
                    </button>
                  </form>
                </div>
              )}

              {dockTab === 'music' && (
                <div className="flex h-full flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between border-b border-white/10 pb-2">
                      <div className="flex items-center gap-1.5 text-sm font-semibold text-white">
                        <Music className="h-4 w-4 text-amber-400" />
                        <span>City Radio & Music</span>
                      </div>
                      <button
                        type="button"
                        onClick={toggleMute}
                        className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-[11px] font-medium text-slate-200 hover:bg-white/10 cursor-pointer"
                      >
                        {muted ? 'Unmute' : 'Mute'}
                      </button>
                    </div>

                    <div className="mt-3 rounded-xl border border-amber-400/20 bg-amber-500/10 px-3 py-2.5">
                      <div className="text-[10px] font-medium text-amber-300">
                        {audioStatus.station === 'off' || muted
                          ? 'Paused'
                          : audioStatus.station === 'auto'
                          ? 'Adaptive Mode · Now Playing'
                          : 'Now Playing'}
                      </div>
                      <div className="mt-0.5 text-sm font-semibold text-white truncate">
                        {audioStatus.trackTitle}
                      </div>
                    </div>

                    <div className="mt-3 grid grid-cols-2 gap-1.5">
                      {(
                        [
                          { id: 'auto', label: 'Auto Vibe', desc: 'Adapts to day & car' },
                          { id: 'lofi', label: 'Sunny Lo-Fi', desc: 'Raag breeze chill' },
                          { id: 'drive', label: 'Night Drive', desc: 'Upbeat synth groove' },
                          { id: 'acoustic', label: 'Chai Acoustic', desc: 'Calm ambient pluck' },
                        ] as const
                      ).map((st) => (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => handleSelectStation(st.id)}
                          className={`rounded-lg border px-2.5 py-2 text-left transition-colors cursor-pointer ${
                            audioStatus.station === st.id
                              ? 'border-amber-400 bg-amber-500/20 text-white'
                              : 'border-white/10 bg-white/5 text-slate-200 hover:bg-white/10'
                          }`}
                        >
                          <div className="text-xs font-semibold">{st.label}</div>
                          <div className="text-[10px] text-slate-400">{st.desc}</div>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2 border-t border-white/10 pt-2.5">
                    <div className="flex items-center gap-2.5">
                      <Volume2 className="h-4 w-4 text-slate-400 shrink-0" />
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={Math.round((muted ? 0 : audioStatus.volume) * 100)}
                        onChange={(e) => handleVolumeChange(Number(e.target.value) / 100)}
                        className="flex-1 accent-amber-400 cursor-pointer"
                        aria-label="Master volume"
                      />
                      <span className="font-mono-num w-9 text-right text-[11px] text-slate-300">
                        {Math.round((muted ? 0 : audioStatus.volume) * 100)}%
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span>Shortcut: Press R to switch station</span>
                      <button
                        type="button"
                        onClick={() => handleSelectStation('off')}
                        className="text-rose-300 hover:text-rose-200 cursor-pointer"
                      >
                        Turn Off
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {dockTab === 'city' && (
                <div className="flex h-full flex-col">
                  <div className="flex items-center justify-between border-b border-white/10 pb-2">
                    <span className="text-sm font-semibold text-white">City Places & Jobs</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          engineRef.current?.setTimePeriod('morning');
                          showToast('Time set to Morning');
                        }}
                        title="Morning"
                        className="rounded p-1 text-slate-300 hover:bg-white/10 hover:text-amber-300 cursor-pointer"
                      >
                        <Sun className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          engineRef.current?.setTimePeriod('sunset');
                          showToast('Time set to Sunset');
                        }}
                        title="Sunset"
                        className="rounded p-1 text-slate-300 hover:bg-white/10 hover:text-orange-300 cursor-pointer"
                      >
                        <Sunrise className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          engineRef.current?.setTimePeriod('night');
                          showToast('Time set to Night');
                        }}
                        title="Night"
                        className="rounded p-1 text-slate-300 hover:bg-white/10 hover:text-sky-300 cursor-pointer"
                      >
                        <Moon className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="thin-scroll mt-2 flex-1 space-y-1.5 overflow-y-auto pr-1">
                    {CITY_LANDMARKS.map((lm) => (
                      <div
                        key={lm.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/5 px-2.5 py-2"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                            <span
                              className="inline-block h-2 w-2 rounded-full shrink-0"
                              style={{ backgroundColor: lm.color }}
                            />
                            <span className="truncate">{lm.name}</span>
                          </div>
                          <div className="truncate text-[11px] text-slate-400">{lm.subtitle}</div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleSetWaypoint(lm.id)}
                            className="rounded-md border border-sky-400/30 bg-sky-500/15 px-2 py-1 text-[11px] font-medium text-sky-200 hover:bg-sky-500/25 cursor-pointer"
                          >
                            Guide
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              engineRef.current?.teleportTo(lm.x, lm.z + 2.5);
                              setDockTab('none');
                              showToast(`Arrived at ${lm.name}`);
                            }}
                            className="rounded-md bg-white/10 px-2 py-1 text-[11px] font-medium text-white hover:bg-white/20 cursor-pointer"
                          >
                            Go
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {dockTab === 'players' && (
                <div className="flex h-full flex-col">
                  <div className="flex items-center justify-between border-b border-white/10 pb-2">
                    <span className="text-sm font-semibold text-white">Online Citizens</span>
                    <span className="text-[11px] text-slate-400">{onlineCount} in city</span>
                  </div>
                  <div className="thin-scroll mt-2 flex-1 space-y-1.5 overflow-y-auto pr-1">
                    {players.length === 0 ? (
                      <div className="py-6 text-center text-xs text-slate-400">
                        You are exploring solo right now. Share the link to play live together!
                      </div>
                    ) : (
                      players.map((p) => (
                        <div
                          key={p.id}
                          className="flex items-center justify-between rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="inline-block h-2.5 w-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: p.shirtColor }}
                            />
                            <span className="font-semibold text-white truncate">
                              {p.name} {p.id === selfIdRef.current ? '(You)' : ''}
                            </span>
                          </div>
                          <span className="font-mono-num text-[11px] text-slate-400 shrink-0">
                            {p.mode === 'drive' ? 'Driving' : 'Walking'} · Lvl {p.level}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {dockTab === 'profile' && (
                <div className="flex h-full flex-col justify-between">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between border-b border-white/10 pb-2">
                      <span className="text-sm font-semibold text-white">Your Profile</span>
                      <span className="font-mono-num text-[11px] text-slate-400">
                        {profile.deliveries} deliveries
                      </span>
                    </div>
                    <div>
                      <label className="text-xs text-slate-300">Display Name</label>
                      <input
                        type="text"
                        maxLength={20}
                        value={profile.name}
                        onChange={(e) =>
                          updateProfilePersist((prev) => ({
                            ...prev,
                            name: e.target.value,
                          }))
                        }
                        className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-1.5 text-xs text-white focus:border-amber-400 focus:outline-none"
                      />
                    </div>
                    <div>
                      <span className="text-xs text-slate-300">Outfit Color</span>
                      <div className="mt-1.5 flex flex-wrap gap-2">
                        {SHIRT_PALETTE.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            onClick={() => updateProfilePersist((prev) => ({ ...prev, shirtColor: hex }))}
                            className={`h-7 w-7 rounded-md border-2 cursor-pointer ${
                              profile.shirtColor === hex ? 'border-white' : 'border-white/15'
                            }`}
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                    </div>
                    <div className="text-[11px] text-slate-400 leading-relaxed">
                      Controls: WASD / Arrows move · Shift sprint · Space jump/brake · E interact/car · H horn · R radio · C camera · G wave · T chat · M places
                    </div>
                  </div>

                  <div className="pt-2 border-t border-white/10">
                    <PWAInstallButton className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-amber-400/35 bg-amber-500/15 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 cursor-pointer" />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Unified Collapsible Bottom Control Dock */}
          <div className="fixed bottom-3.5 left-1/2 z-20 flex -translate-x-1/2 flex-col items-center">
            <button
              type="button"
              onClick={() => setDockCollapsed((c) => !c)}
              className="mb-1 inline-flex items-center gap-1 rounded-t-lg border border-b-0 border-white/15 bg-slate-950/85 px-2.5 py-0.5 text-[10px] font-medium text-slate-300 hover:text-white cursor-pointer"
            >
              {dockCollapsed ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
              <span>{dockCollapsed ? 'Show Controls' : 'Hide Controls'}</span>
            </button>

            {!dockCollapsed && (
              <div className="flex max-w-[94vw] items-center gap-2 overflow-x-auto rounded-2xl border border-white/15 bg-slate-950/88 px-3 py-2 shadow-2xl">
                {/* Compact Vitals */}
                <div className="hidden items-center gap-2.5 pr-2 border-r border-white/10 lg:flex">
                  <div className="flex flex-col gap-0.5 w-16">
                    <div className="flex justify-between text-[10px] text-slate-400">
                      <span>Energy</span>
                      <span className="font-mono-num text-slate-200">{Math.round(energy)}</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                      <div className="h-full bg-emerald-400 transition-all" style={{ width: `${energy}%` }} />
                    </div>
                  </div>
                  <div className="flex flex-col gap-0.5 w-16">
                    <div className="flex justify-between text-[10px] text-slate-400">
                      <span>Food</span>
                      <span className="font-mono-num text-slate-200">{Math.round(hunger)}</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                      <div className="h-full bg-amber-400 transition-all" style={{ width: `${hunger}%` }} />
                    </div>
                  </div>
                  {snapshot.mode === 'drive' && (
                    <div className="flex items-center gap-2 pl-1">
                      <div className="flex flex-col gap-0.5 w-14">
                        <div className="flex justify-between text-[10px] text-slate-400">
                          <span>Fuel</span>
                          <span className="font-mono-num text-slate-200">{Math.round(snapshot.fuel)}</span>
                        </div>
                        <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                          <div className="h-full bg-rose-400" style={{ width: `${snapshot.fuel}%` }} />
                        </div>
                      </div>
                      <span className="font-mono-num text-xs font-bold text-white whitespace-nowrap">
                        {speedKmh} km/h
                      </span>
                    </div>
                  )}
                </div>

                {/* Dock Panel Tabs */}
                {(
                  [
                    { id: 'assistant', label: 'AI Guide', Icon: Brain },
                    { id: 'chat', label: 'Chat', Icon: MessageSquare },
                    { id: 'music', label: 'Music', Icon: Music },
                    { id: 'city', label: 'Places', Icon: MapPin },
                    { id: 'players', label: 'Players', Icon: Users },
                    { id: 'profile', label: 'Profile', Icon: User },
                  ] as const
                ).map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setDockTab((t) => (t === id ? 'none' : id))}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      dockTab === id
                        ? id === 'assistant'
                          ? 'bg-sky-500 text-slate-950'
                          : 'bg-amber-500 text-slate-950'
                        : 'text-slate-200 hover:bg-white/10'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="hidden sm:inline">{label}</span>
                  </button>
                ))}

                {/* Action Utilities */}
                <div className="flex items-center gap-1 pl-1.5 border-l border-white/10 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      const mode = engineRef.current?.cycleCameraMode();
                      if (mode) showToast(`Camera: ${mode === 'third' ? 'Follow' : mode === 'top' ? 'Top-Down' : 'Hood View'}`);
                    }}
                    title="Switch Camera (C)"
                    className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
                  >
                    <Camera className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => engineRef.current?.triggerWave()}
                    title="Wave (G)"
                    className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
                  >
                    <Hand className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={toggleMute}
                    title={muted ? 'Unmute audio' : 'Mute audio'}
                    className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
                  >
                    {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                  </button>
                  <PWAInstallButton compact className="inline-flex items-center gap-1 rounded-lg border border-amber-400/35 bg-amber-500/15 px-2 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/25 whitespace-nowrap shrink-0 cursor-pointer" />
                </div>
              </div>
            )}
          </div>

          {/* Mobile Touch Controls */}
          <TouchControls
            isDriving={snapshot.mode === 'drive'}
            hasPrompt={!!snapshot.prompt}
            onMove={(x, y) => engineRef.current?.setTouchMove(x, y)}
            onSprint={(a) => engineRef.current?.setTouchSprint(a)}
            onJump={() => engineRef.current?.triggerJump()}
            onInteract={handleDockInteract}
            onWave={() => engineRef.current?.triggerWave()}
            onHorn={() => engineRef.current?.triggerHorn()}
          />

          {/* Auto Garage Car Paint Modal */}
          {showPaintModal && (
            <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/70 p-4">
              <div className="w-full max-w-xs rounded-2xl border border-white/15 bg-slate-900 p-5 shadow-2xl">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Car className="h-4 w-4 text-cyan-400" />
                    <h3 className="text-sm font-semibold text-white">Auto Garage Respray</h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowPaintModal(false)}
                    className="text-slate-400 hover:text-white cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <p className="mt-1 text-xs text-slate-400">Pick a fresh color (₹80)</p>
                <div className="mt-4 grid grid-cols-4 gap-2.5">
                  {CAR_PAINT_PALETTE.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => handlePaintVehicle(hex)}
                      className="h-10 rounded-lg border border-white/25 hover:scale-105 transition-transform cursor-pointer"
                      style={{ backgroundColor: hex }}
                      aria-label={`Paint car ${hex}`}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

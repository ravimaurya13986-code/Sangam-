export type PlayerMode = 'walk' | 'drive';
export type AnimState = 'idle' | 'walk' | 'run' | 'sit' | 'wave' | 'jump';
export type VehicleKind = 'sedan' | 'suv' | 'taxi' | 'van' | 'hatchback' | 'coupe';

export interface PlayerState {
  id: string;
  name: string;
  shirtColor: string;
  pantsColor: string;
  hairColor: string;
  skinColor: string;
  x: number;
  y: number;
  z: number;
  rotY: number;
  speed: number;
  mode: PlayerMode;
  vehicleId: string | null;
  anim: AnimState;
  coins: number;
  level: number;
  actionLabel?: string;
  updatedAt: number;
}

export interface VehicleState {
  id: string;
  name: string;
  kind: VehicleKind;
  color: string;
  x: number;
  z: number;
  rotY: number;
  speed: number;
  steer: number;
  fuel: number;
  driverId: string | null;
  hornAt: number;
}

export interface ChatMessage {
  id: string;
  playerId: string;
  playerName: string;
  playerColor: string;
  text: string;
  system?: boolean;
  timestamp: number;
}

export interface BuildingCollider {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  height: number;
}

export interface CityLandmark {
  id: string;
  name: string;
  subtitle: string;
  kind: 'cafe' | 'mart' | 'office' | 'home' | 'delivery' | 'fuel' | 'park' | 'garage' | 'clinic';
  x: number;
  z: number;
  radius: number;
  cost?: number;
  reward?: number;
  color: string;
  actionText: string;
}

export type ClientToServerMessage =
  | {
      type: 'player:join';
      name: string;
      shirtColor: string;
      pantsColor: string;
      hairColor: string;
      skinColor: string;
      coins: number;
      level: number;
    }
  | {
      type: 'player:profile';
      name: string;
      shirtColor: string;
      pantsColor: string;
      hairColor: string;
      skinColor: string;
      coins: number;
      level: number;
    }
  | {
      type: 'player:move';
      x: number;
      y: number;
      z: number;
      rotY: number;
      speed: number;
      anim: AnimState;
      mode: PlayerMode;
      vehicleId: string | null;
      actionLabel?: string;
    }
  | {
      type: 'vehicle:enter';
      vehicleId: string;
    }
  | {
      type: 'vehicle:exit';
      vehicleId: string;
      exitX: number;
      exitZ: number;
    }
  | {
      type: 'vehicle:move';
      vehicleId: string;
      x: number;
      z: number;
      rotY: number;
      speed: number;
      steer: number;
      fuel: number;
    }
  | {
      type: 'vehicle:horn';
      vehicleId: string;
    }
  | {
      type: 'vehicle:paint';
      vehicleId: string;
      color: string;
    }
  | {
      type: 'vehicle:refuel';
      vehicleId: string;
    }
  | {
      type: 'chat:send';
      text: string;
    }
  | {
      type: 'emote:wave';
    };

export type ServerToClientMessage =
  | {
      type: 'init';
      selfId: string;
      players: PlayerState[];
      vehicles: VehicleState[];
      chat: ChatMessage[];
      worldTimeOffsetSec: number;
    }
  | { type: 'player:joined'; player: PlayerState }
  | { type: 'player:updated'; player: PlayerState }
  | { type: 'player:left'; id: string }
  | { type: 'vehicle:updated'; vehicle: VehicleState }
  | { type: 'vehicle:horn'; vehicleId: string; byId: string }
  | { type: 'chat:message'; message: ChatMessage }
  | { type: 'player:wave'; id: string };

export const CITY_LIMIT = 74;
export const WATER_EDGE_Z = 58;
export const DAY_CYCLE_SECONDS = 300; // Full 24h day-night cycle in 5 minutes

export const INITIAL_VEHICLES: VehicleState[] = [
  {
    id: 'veh-taxi-1',
    name: 'City Taxi',
    kind: 'taxi',
    color: '#eab308',
    x: -10,
    z: 48,
    rotY: Math.PI / 2,
    speed: 0,
    steer: 0,
    fuel: 100,
    driverId: null,
    hornAt: 0,
  },
  {
    id: 'veh-sedan-1',
    name: 'Executive Sedan',
    kind: 'sedan',
    color: '#2563eb',
    x: 16,
    z: -48,
    rotY: -Math.PI / 2,
    speed: 0,
    steer: 0,
    fuel: 100,
    driverId: null,
    hornAt: 0,
  },
  {
    id: 'veh-suv-1',
    name: 'Urban SUV',
    kind: 'suv',
    color: '#e2e8f0',
    x: -48,
    z: -10,
    rotY: 0,
    speed: 0,
    steer: 0,
    fuel: 100,
    driverId: null,
    hornAt: 0,
  },
  {
    id: 'veh-van-1',
    name: 'Delivery Van',
    kind: 'van',
    color: '#f97316',
    x: 48,
    z: 20,
    rotY: Math.PI,
    speed: 0,
    steer: 0,
    fuel: 100,
    driverId: null,
    hornAt: 0,
  },
  {
    id: 'veh-hatch-1',
    name: 'Street Hatch',
    kind: 'hatchback',
    color: '#dc2626',
    x: 19,
    z: 48,
    rotY: -Math.PI / 2,
    speed: 0,
    steer: 0,
    fuel: 100,
    driverId: null,
    hornAt: 0,
  },
  {
    id: 'veh-coupe-1',
    name: 'Sport Coupe',
    kind: 'coupe',
    color: '#10b981',
    x: -48,
    z: 18,
    rotY: 0,
    speed: 0,
    steer: 0,
    fuel: 100,
    driverId: null,
    hornAt: 0,
  },
];

export const CITY_LANDMARKS: CityLandmark[] = [
  {
    id: 'lm-park',
    name: 'Central Fountain Park',
    subtitle: 'City Plaza & Meeting Point',
    kind: 'park',
    x: 0,
    z: 0,
    radius: 7.5,
    color: '#22c55e',
    actionText: 'Sit & Relax',
  },
  {
    id: 'lm-cafe',
    name: 'Chai & Cafe Corner',
    subtitle: 'Hot Masala Chai & Snacks',
    kind: 'cafe',
    x: 16,
    z: 19,
    radius: 4.5,
    cost: 40,
    color: '#f59e0b',
    actionText: 'Have Chai & Snack (₹40)',
  },
  {
    id: 'lm-delivery',
    name: 'Quick Parcel Hub',
    subtitle: 'City Courier Jobs',
    kind: 'delivery',
    x: 34,
    z: 27,
    radius: 4.5,
    reward: 320,
    color: '#f97316',
    actionText: 'Start Delivery Job (+₹320)',
  },
  {
    id: 'lm-office',
    name: 'Tech Tower',
    subtitle: 'Co-Work & IT Shift',
    kind: 'office',
    x: -22,
    z: -16,
    radius: 4.8,
    reward: 180,
    color: '#3b82f6',
    actionText: 'Work Quick Shift (+₹180)',
  },
  {
    id: 'lm-mart',
    name: 'Apna Mart',
    subtitle: 'Fresh Groceries & Drinks',
    kind: 'mart',
    x: 18,
    z: -16,
    radius: 4.6,
    cost: 60,
    color: '#10b981',
    actionText: 'Buy Meal Box (₹60)',
  },
  {
    id: 'lm-fuel',
    name: 'Metro Fuel Station',
    subtitle: 'Petrol & Express Wash',
    kind: 'fuel',
    x: 35,
    z: -24,
    radius: 6.2,
    cost: 50,
    color: '#ef4444',
    actionText: 'Refuel Vehicle (₹50)',
  },
  {
    id: 'lm-home',
    name: 'Shanti Residency',
    subtitle: 'Your Home Apartment',
    kind: 'home',
    x: -22,
    z: 18,
    radius: 4.8,
    cost: 0,
    color: '#8b5cf6',
    actionText: 'Rest at Home (Free)',
  },
  {
    id: 'lm-garage',
    name: 'City Auto Garage',
    subtitle: 'Respray & Custom Paint',
    kind: 'garage',
    x: -59,
    z: -16,
    radius: 5.5,
    cost: 80,
    color: '#06b6d4',
    actionText: 'Paint Your Car (₹80)',
  },
  {
    id: 'lm-clinic',
    name: 'City Wellness Clinic',
    subtitle: 'Full Health & Energy Checkup',
    kind: 'clinic',
    x: 59,
    z: -12,
    radius: 4.8,
    cost: 70,
    color: '#ec4899',
    actionText: 'Health Refresh (₹70)',
  },
];

export const DELIVERY_DROPOFF_POINTS: Array<{ id: string; label: string; x: number; z: number }> = [
  { id: 'drop-home', label: 'Shanti Residency Gate', x: -22, z: 18 },
  { id: 'drop-office', label: 'Tech Tower Lobby', x: -22, z: -16 },
  { id: 'drop-mart', label: 'Apna Mart Dock', x: 18, z: -16 },
  { id: 'drop-cafe', label: 'Chai & Cafe Patio', x: 16, z: 19 },
  { id: 'drop-pier', label: 'Waterfront Pier', x: 0, z: 54 },
  { id: 'drop-bazaar', label: 'East Bazaar Row', x: 59, z: 18 },
  { id: 'drop-garage', label: 'City Auto Garage', x: -59, z: -16 },
];

// Static AABB colliders for buildings so players and vehicles cannot clip inside structures
export const BUILDING_COLLIDERS: BuildingCollider[] = [
  // NW Block: Tech Tower
  { id: 'b-tech-tower', minX: -34, maxX: -14, minZ: -36, maxZ: -19, height: 32 },
  // NW Block: North annex studio
  { id: 'b-nw-studio', minX: -39, maxX: -30, minZ: -15, maxZ: -9, height: 10 },
  // NE Block: Apna Mart
  { id: 'b-mart', minX: 11, maxX: 28, minZ: -35, maxZ: -20, height: 9 },
  // NE Block: Fuel Canopy office kiosk
  { id: 'b-fuel-kiosk', minX: 34, maxX: 40, minZ: -36, maxZ: -30, height: 4.5 },
  // SW Block: Shanti Residency (Home)
  { id: 'b-home-main', minX: -36, maxX: -16, minZ: 21, maxZ: 36, height: 19 },
  // SW Block: Side villa
  { id: 'b-home-villa', minX: -39, maxX: -30, minZ: 10, maxZ: 18, height: 8 },
  // SE Block: Chai & Cafe Corner
  { id: 'b-cafe', minX: 11, maxX: 24, minZ: 22, maxZ: 34, height: 7.5 },
  // SE Block: Quick Parcel Hub
  { id: 'b-delivery', minX: 29, maxX: 40, minZ: 30, maxZ: 40, height: 8.5 },
  // Outer North row
  { id: 'b-n-1', minX: -38, maxX: -20, minZ: -68, maxZ: -56, height: 22 },
  { id: 'b-n-2', minX: -15, maxX: 15, minZ: -69, maxZ: -56, height: 15 },
  { id: 'b-n-3', minX: 20, maxX: 40, minZ: -68, maxZ: -56, height: 26 },
  // Outer West row
  { id: 'b-w-garage', minX: -72, maxX: -60, minZ: -26, maxZ: -8, height: 7.5 },
  { id: 'b-w-apt', minX: -72, maxX: -58, minZ: 12, maxZ: 34, height: 16 },
  // Outer East row
  { id: 'b-e-clinic', minX: 60, maxX: 73, minZ: -24, maxZ: -4, height: 12 },
  { id: 'b-e-bazaar', minX: 60, maxX: 73, minZ: 10, maxZ: 36, height: 9 },
];

export const SHIRT_PALETTE = [
  '#2563eb',
  '#dc2626',
  '#059669',
  '#d97706',
  '#7c3aed',
  '#0891b2',
  '#e11d48',
  '#f8fafc',
];

export const CAR_PAINT_PALETTE = [
  '#eab308',
  '#2563eb',
  '#dc2626',
  '#10b981',
  '#f97316',
  '#f8fafc',
  '#1e293b',
  '#8b5cf6',
];

export type NlpIntent =
  | 'navigation'
  | 'job_help'
  | 'vitals_care'
  | 'vehicle_help'
  | 'multiplayer_social'
  | 'memory_recall'
  | 'general_chat'
  | 'game_guide';

export type NlpSentiment = 'positive' | 'neutral' | 'curious' | 'frustrated' | 'urgent';
export type NlpLanguage = 'hinglish' | 'hindi' | 'english';

export interface NlpAnalysis {
  intent: NlpIntent;
  sentiment: NlpSentiment;
  language: NlpLanguage;
  entities: string[];
  suggestedLandmarkId: string | null;
  followUpSuggestions: string[];
  memoryFactsLearned: string[];
}

export interface AssistantTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: number;
  nlp?: NlpAnalysis;
}

export interface AssistantGameContext {
  playerName: string;
  coins: number;
  level: number;
  energy: number;
  hunger: number;
  fuel: number | null;
  mode: PlayerMode;
  vehicleName: string | null;
  x: number;
  z: number;
  timeOfDayLabel: string;
  onlinePlayers: number;
  nearbyLandmarkName: string | null;
  activeDeliveryLabel: string | null;
}

export interface AssistantChatResponse {
  sessionId: string;
  turn: AssistantTurn;
  nlp: NlpAnalysis;
  memoryFacts: string[];
  turnCount: number;
  usedStatefulMemory: boolean;
}

export interface AssistantMemoryResponse {
  sessionId: string;
  turns: AssistantTurn[];
  memoryFacts: string[];
  turnCount: number;
}


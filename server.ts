import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import {
  type ChatMessage,
  type ClientToServerMessage,
  type PlayerState,
  type ServerToClientMessage,
  type VehicleState,
  CITY_LIMIT,
  INITIAL_VEHICLES,
  WATER_EDGE_Z,
} from './shared/protocol.ts';
import {
  clearAssistantMemory,
  getAssistantMemory,
  runAssistantChat,
} from './server/aiAssistant.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

// World clock synced to morning sunlight on server start
const SERVER_BOOT_TIME = Date.now();
const INITIAL_WORLD_OFFSET_SEC = 105; // ~9:30 AM sunlit morning

const players = new Map<string, PlayerState>();
const sockets = new Map<string, WebSocket>();
const vehicles = new Map<string, VehicleState>(
  INITIAL_VEHICLES.map((v) => [v.id, { ...v }])
);
const chatHistory: ChatMessage[] = [
  {
    id: 'sys-welcome',
    playerId: 'system',
    playerName: 'Flow Chart',
    playerColor: '#f59e0b',
    text: 'Welcome to Flow Chart! Walk with WASD, press E to enter cars or visit shops, and chat with online players.',
    system: true,
    timestamp: Date.now(),
  },
];

let nextPlayerSeq = 1;
let nextMsgSeq = 1;

function clamp(val: number, min: number, max: number) {
  return Math.max(min, Math.min(max, val));
}

function sanitizeText(raw: string, maxLen: number) {
  return String(raw || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function sanitizeHexColor(raw: string, fallback: string) {
  return /^#[0-9a-fA-F]{6}$/.test(raw) ? raw : fallback;
}

function send(ws: WebSocket, payload: ServerToClientMessage) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcast(payload: ServerToClientMessage, excludeId?: string) {
  const data = JSON.stringify(payload);
  for (const [id, ws] of sockets.entries()) {
    if (id !== excludeId && ws.readyState === WebSocket.OPEN) {
      ws.send(data);
    }
  }
}

function pushChat(msg: ChatMessage) {
  chatHistory.push(msg);
  if (chatHistory.length > 60) {
    chatHistory.splice(0, chatHistory.length - 60);
  }
  broadcast({ type: 'chat:message', message: msg });
}

function releasePlayerVehicles(playerId: string) {
  for (const veh of vehicles.values()) {
    if (veh.driverId === playerId) {
      veh.driverId = null;
      veh.speed = 0;
      veh.steer = 0;
      broadcast({ type: 'vehicle:updated', vehicle: { ...veh } });
    }
  }
}

async function start() {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      onlinePlayers: players.size,
      vehicles: vehicles.size,
    });
  });

  app.get('/api/world', (_req, res) => {
    res.json({
      onlinePlayers: players.size,
      players: Array.from(players.values()),
      vehicles: Array.from(vehicles.values()),
    });
  });

  app.get('/api/assistant/memory', (req, res) => {
    const sessionId = typeof req.query.sessionId === 'string' ? req.query.sessionId : undefined;
    res.json(getAssistantMemory(sessionId));
  });

  app.delete('/api/assistant/memory', (req, res) => {
    const sessionId = typeof req.query.sessionId === 'string' ? req.query.sessionId : undefined;
    res.json(clearAssistantMemory(sessionId));
  });

  app.post('/api/assistant/chat', async (req, res) => {
    try {
      const { sessionId, message, context } = req.body ?? {};
      const result = await runAssistantChat({ sessionId, message, context });
      res.json(result);
    } catch (err) {
      const status =
        typeof (err as { status?: number })?.status === 'number'
          ? (err as { status: number }).status
          : 500;
      const msg =
        err instanceof Error ? err.message : 'Assistant request failed.';
      res.status(status).json({ error: msg });
    }
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    const playerId = `p-${Date.now().toString(36)}-${nextPlayerSeq++}`;
    sockets.set(playerId, ws);

    const worldTimeOffsetSec =
      INITIAL_WORLD_OFFSET_SEC + (Date.now() - SERVER_BOOT_TIME) / 1000;

    // Send initial world snapshot right away
    send(ws, {
      type: 'init',
      selfId: playerId,
      players: Array.from(players.values()),
      vehicles: Array.from(vehicles.values()),
      chat: chatHistory,
      worldTimeOffsetSec,
    });

    ws.on('message', (raw) => {
      let msg: ClientToServerMessage;
      try {
        msg = JSON.parse(String(raw)) as ClientToServerMessage;
      } catch {
        return;
      }

      if (!msg || typeof msg !== 'object' || !('type' in msg)) return;

      switch (msg.type) {
        case 'player:join': {
          const angle = Math.random() * Math.PI * 2;
          const spawnR = 8.5 + Math.random() * 2;
          const name = sanitizeText(msg.name, 20) || `Citizen ${nextPlayerSeq}`;
          const player: PlayerState = {
            id: playerId,
            name,
            shirtColor: sanitizeHexColor(msg.shirtColor, '#2563eb'),
            pantsColor: sanitizeHexColor(msg.pantsColor, '#1e293b'),
            hairColor: sanitizeHexColor(msg.hairColor, '#1c1917'),
            skinColor: sanitizeHexColor(msg.skinColor, '#d9a077'),
            x: Math.cos(angle) * spawnR,
            y: 0,
            z: Math.sin(angle) * spawnR,
            rotY: Math.atan2(-Math.cos(angle), -Math.sin(angle)),
            speed: 0,
            mode: 'walk',
            vehicleId: null,
            anim: 'idle',
            coins: clamp(Number(msg.coins) || 500, 0, 999999),
            level: clamp(Number(msg.level) || 1, 1, 99),
            updatedAt: Date.now(),
          };
          players.set(playerId, player);
          send(ws, { type: 'player:updated', player });
          broadcast({ type: 'player:joined', player }, playerId);
          pushChat({
            id: `sys-${nextMsgSeq++}`,
            playerId: 'system',
            playerName: 'City',
            playerColor: '#38bdf8',
            text: `${name} joined Flow Chart`,
            system: true,
            timestamp: Date.now(),
          });
          break;
        }

        case 'player:profile': {
          const p = players.get(playerId);
          if (!p) return;
          p.name = sanitizeText(msg.name, 20) || p.name;
          p.shirtColor = sanitizeHexColor(msg.shirtColor, p.shirtColor);
          p.pantsColor = sanitizeHexColor(msg.pantsColor, p.pantsColor);
          p.hairColor = sanitizeHexColor(msg.hairColor, p.hairColor);
          p.skinColor = sanitizeHexColor(msg.skinColor, p.skinColor);
          p.coins = clamp(Number(msg.coins) || p.coins, 0, 999999);
          p.level = clamp(Number(msg.level) || p.level, 1, 99);
          p.updatedAt = Date.now();
          broadcast({ type: 'player:updated', player: { ...p } });
          break;
        }

        case 'player:move': {
          const p = players.get(playerId);
          if (!p) return;
          p.x = clamp(Number(msg.x) || 0, -CITY_LIMIT, CITY_LIMIT);
          p.y = clamp(Number(msg.y) || 0, 0, 8);
          p.z = clamp(Number(msg.z) || 0, -CITY_LIMIT, WATER_EDGE_Z - 0.5);
          p.rotY = Number(msg.rotY) || 0;
          p.speed = clamp(Number(msg.speed) || 0, 0, 36);
          p.anim = msg.anim || 'idle';
          p.mode = msg.mode === 'drive' ? 'drive' : 'walk';
          p.vehicleId = msg.vehicleId || null;
          p.actionLabel = msg.actionLabel ? sanitizeText(msg.actionLabel, 24) : undefined;
          p.updatedAt = Date.now();
          broadcast({ type: 'player:updated', player: { ...p } }, playerId);
          break;
        }

        case 'vehicle:enter': {
          const p = players.get(playerId);
          const v = vehicles.get(msg.vehicleId);
          if (!p || !v) return;
          if (v.driverId && v.driverId !== playerId) return;
          releasePlayerVehicles(playerId);
          v.driverId = playerId;
          p.mode = 'drive';
          p.vehicleId = v.id;
          p.anim = 'sit';
          p.x = v.x;
          p.z = v.z;
          p.updatedAt = Date.now();
          broadcast({ type: 'vehicle:updated', vehicle: { ...v } });
          broadcast({ type: 'player:updated', player: { ...p } });
          break;
        }

        case 'vehicle:exit': {
          const p = players.get(playerId);
          const v = vehicles.get(msg.vehicleId);
          if (v && v.driverId === playerId) {
            v.driverId = null;
            v.speed = 0;
            v.steer = 0;
            broadcast({ type: 'vehicle:updated', vehicle: { ...v } });
          }
          if (p) {
            p.mode = 'walk';
            p.vehicleId = null;
            p.anim = 'idle';
            p.x = clamp(Number(msg.exitX) || p.x, -CITY_LIMIT, CITY_LIMIT);
            p.z = clamp(Number(msg.exitZ) || p.z, -CITY_LIMIT, WATER_EDGE_Z - 1);
            p.y = 0;
            p.updatedAt = Date.now();
            broadcast({ type: 'player:updated', player: { ...p } });
          }
          break;
        }

        case 'vehicle:move': {
          const v = vehicles.get(msg.vehicleId);
          if (!v || v.driverId !== playerId) return;
          v.x = clamp(Number(msg.x) || v.x, -CITY_LIMIT, CITY_LIMIT);
          v.z = clamp(Number(msg.z) || v.z, -CITY_LIMIT, WATER_EDGE_Z - 2.2);
          v.rotY = Number(msg.rotY) || v.rotY;
          v.speed = clamp(Number(msg.speed) || 0, -14, 30);
          v.steer = clamp(Number(msg.steer) || 0, -1, 1);
          v.fuel = clamp(Number(msg.fuel) ?? v.fuel, 0, 100);
          broadcast({ type: 'vehicle:updated', vehicle: { ...v } }, playerId);
          break;
        }

        case 'vehicle:horn': {
          const v = vehicles.get(msg.vehicleId);
          if (!v || v.driverId !== playerId) return;
          v.hornAt = Date.now();
          broadcast({ type: 'vehicle:horn', vehicleId: v.id, byId: playerId });
          break;
        }

        case 'vehicle:paint': {
          const v = vehicles.get(msg.vehicleId);
          if (!v) return;
          if (v.driverId && v.driverId !== playerId) return;
          v.color = sanitizeHexColor(msg.color, v.color);
          broadcast({ type: 'vehicle:updated', vehicle: { ...v } });
          break;
        }

        case 'vehicle:refuel': {
          const v = vehicles.get(msg.vehicleId);
          if (!v) return;
          v.fuel = 100;
          broadcast({ type: 'vehicle:updated', vehicle: { ...v } });
          break;
        }

        case 'chat:send': {
          const p = players.get(playerId);
          if (!p) return;
          const text = sanitizeText(msg.text, 160);
          if (!text) return;
          pushChat({
            id: `m-${nextMsgSeq++}`,
            playerId: p.id,
            playerName: p.name,
            playerColor: p.shirtColor,
            text,
            timestamp: Date.now(),
          });
          break;
        }

        case 'emote:wave': {
          const p = players.get(playerId);
          if (!p) return;
          p.anim = 'wave';
          p.updatedAt = Date.now();
          broadcast({ type: 'player:wave', id: playerId });
          break;
        }
      }
    });

    ws.on('close', () => {
      sockets.delete(playerId);
      const leaving = players.get(playerId);
      releasePlayerVehicles(playerId);
      players.delete(playerId);
      if (leaving) {
        broadcast({ type: 'player:left', id: playerId });
        pushChat({
          id: `sys-${nextMsgSeq++}`,
          playerId: 'system',
          playerName: 'City',
          playerColor: '#94a3b8',
          text: `${leaving.name} left the city`,
          system: true,
          timestamp: Date.now(),
        });
      }
    });
  });

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, watch: null },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Flow Chart server listening on http://localhost:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start Flow Chart server:', err);
  process.exit(1);
});

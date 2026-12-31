import { GoogleGenAI } from '@google/genai';
import crypto from 'crypto';
import {
  type AssistantChatResponse,
  type AssistantGameContext,
  type AssistantMemoryResponse,
  type AssistantTurn,
  type NlpAnalysis,
  type NlpIntent,
  type NlpLanguage,
  type NlpSentiment,
  CITY_LANDMARKS,
} from '../shared/protocol.ts';

interface MemorySession {
  sessionId: string;
  turns: AssistantTurn[];
  memoryFacts: string[];
  lastInteractionId: string | null;
  createdAt: number;
  updatedAt: number;
}

const MAX_SESSIONS = 200;
const MAX_TURNS_STORED = 40;
const MAX_FACTS_STORED = 16;
const SESSION_TTL_MS = 1000 * 60 * 60 * 6; // 6 hours

const sessions = new Map<string, MemorySession>();

let cachedClient: GoogleGenAI | null = null;
let cachedKey = '';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim() || '';
  if (!apiKey) {
    const err = new Error(
      'GEMINI_API_KEY is not configured. Please add your API key in Settings > Secrets.'
    ) as Error & { status?: number };
    err.status = 503;
    throw err;
  }
  if (!cachedClient || cachedKey !== apiKey) {
    cachedKey = apiKey;
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedClient;
}

function pruneSessions() {
  const now = Date.now();
  for (const [id, s] of sessions.entries()) {
    if (now - s.updatedAt > SESSION_TTL_MS) {
      sessions.delete(id);
    }
  }
  if (sessions.size > MAX_SESSIONS) {
    const ordered = Array.from(sessions.values()).sort(
      (a, b) => a.updatedAt - b.updatedAt
    );
    const removeCount = sessions.size - MAX_SESSIONS;
    for (let i = 0; i < removeCount; i++) {
      sessions.delete(ordered[i].sessionId);
    }
  }
}

function getOrCreateSession(rawSessionId?: string): MemorySession {
  pruneSessions();
  const cleanId =
    rawSessionId && /^[a-zA-Z0-9_-]{8,80}$/.test(rawSessionId)
      ? rawSessionId
      : `sess_${crypto.randomBytes(12).toString('hex')}`;

  let session = sessions.get(cleanId);
  if (!session) {
    session = {
      sessionId: cleanId,
      turns: [],
      memoryFacts: [],
      lastInteractionId: null,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    sessions.set(cleanId, session);
  }
  session.updatedAt = Date.now();
  return session;
}

const VALID_INTENTS: NlpIntent[] = [
  'navigation',
  'job_help',
  'vitals_care',
  'vehicle_help',
  'multiplayer_social',
  'memory_recall',
  'general_chat',
  'game_guide',
];

const VALID_SENTIMENTS: NlpSentiment[] = [
  'positive',
  'neutral',
  'curious',
  'frustrated',
  'urgent',
];

const VALID_LANGUAGES: NlpLanguage[] = ['hinglish', 'hindi', 'english'];
const VALID_LANDMARK_IDS = new Set(CITY_LANDMARKS.map((l) => l.id));

const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    reply: {
      type: 'string',
      description:
        'A concise, helpful, natural, context-aware reply in the exact language/style the user used (Hinglish, Hindi, or English). Reference conversation history and player state naturally when relevant. Keep to 2-4 crisp sentences.',
    },
    intent: {
      type: 'string',
      enum: VALID_INTENTS,
      description: 'Primary parsed intent of the user input.',
    },
    sentiment: {
      type: 'string',
      enum: VALID_SENTIMENTS,
      description: 'Detected tone/sentiment of the user input.',
    },
    language: {
      type: 'string',
      enum: VALID_LANGUAGES,
      description: 'Primary language style detected in the user message.',
    },
    entities: {
      type: 'array',
      items: { type: 'string' },
      description:
        'Named entities extracted from the user input (locations, vehicles, jobs, foods, items, names, or topics). Max 6 items.',
    },
    suggestedLandmarkId: {
      type: 'string',
      description:
        'If the user wants directions or a relevant city place should be highlighted, return its exact landmark id (e.g. lm-cafe, lm-office, lm-delivery, lm-mart, lm-fuel, lm-home, lm-garage, lm-clinic, lm-park). Otherwise return empty string.',
    },
    followUpSuggestions: {
      type: 'array',
      items: { type: 'string' },
      description: 'Exactly 2 short, natural follow-up questions/prompts the user might ask next (under 40 characters each).',
    },
    memoryFactsLearned: {
      type: 'array',
      items: { type: 'string' },
      description:
        'Up to 2 durable user facts, preferences, or goals newly stated in this message (e.g. "Prefers Hinglish", "Wants to buy a meal", "Likes driving the Sports Coupe", "Name is Ravi"). Return empty array if none.',
    },
  },
  required: [
    'reply',
    'intent',
    'sentiment',
    'language',
    'entities',
    'suggestedLandmarkId',
    'followUpSuggestions',
    'memoryFactsLearned',
  ],
};

function buildSystemInstruction(
  ctx: AssistantGameContext | undefined,
  memoryFacts: string[]
): string {
  const landmarkCatalog = CITY_LANDMARKS.map(
    (l) =>
      `- ${l.id}: ${l.name} (${l.subtitle}) at (${l.x}, ${l.z})${
        l.cost !== undefined ? `, cost ₹${l.cost}` : ''
      }${l.reward !== undefined ? `, pays ₹${l.reward}` : ''}`
  ).join('\n');

  const liveContext = ctx
    ? [
        `Player: ${ctx.playerName} (Level ${ctx.level})`,
        `Wallet: ₹${Math.round(ctx.coins)}`,
        `Energy: ${Math.round(ctx.energy)}% | Hunger: ${Math.round(ctx.hunger)}%`,
        `Mode: ${ctx.mode === 'drive' ? `Driving ${ctx.vehicleName ?? 'vehicle'} (Fuel ${Math.round(ctx.fuel ?? 100)}%)` : 'Walking on foot'}`,
        `Position: (${Math.round(ctx.x)}, ${Math.round(ctx.z)}) | Nearby: ${ctx.nearbyLandmarkName ?? 'Open street'}`,
        `Time of Day: ${ctx.timeOfDayLabel}`,
        `Online Players in City: ${ctx.onlinePlayers}`,
        ctx.activeDeliveryLabel
          ? `Active Delivery Destination: ${ctx.activeDeliveryLabel}`
          : 'Active Delivery: None',
      ].join('\n')
    : 'No live telemetry supplied.';

  const factsBlock =
    memoryFacts.length > 0
      ? memoryFacts.map((f) => `- ${f}`).join('\n')
      : '- No prior user facts stored yet.';

  return [
    'You are "Shahar Mitra", the intelligent NLP-powered City Assistant inside "Flow Chart", a real-time 3D open-world multiplayer life simulation game.',
    'Responsibilities:',
    '1. Parse every user message carefully for intent, sentiment, language style, and named entities.',
    '2. Generate coherent, context-aware, friendly replies matching the user language (Hinglish, Hindi, or English).',
    '3. Actively use conversation memory and remembered facts to answer follow-up questions accurately (e.g., pronouns like "it", "there", "that job", "what did I say earlier").',
    '4. Give accurate directions and tips strictly based on the real landmarks and controls below.',
    '',
    'Controls Reference:',
    '- Move/Drive: WASD or Arrow keys (mobile joystick on touch devices). Shift to sprint/boost, Space to jump/handbrake.',
    '- Interact / Enter or Exit Vehicle: E. Horn: H. Camera switch: C. Wave emote: G. Online player chat: T.',
    '- Download/Install: Players can click "Install App" to install Flow Chart as a standalone app.',
    '',
    'City Landmarks:',
    landmarkCatalog,
    '',
    'Remembered User Context & Preferences:',
    factsBlock,
    '',
    'Current Live Player Snapshot:',
    liveContext,
    '',
    'Respond strictly matching the requested JSON schema.',
  ].join('\n');
}

function buildStatelessReplayPrompt(
  recentTurns: AssistantTurn[],
  currentMessage: string
): string {
  if (recentTurns.length === 0) {
    return currentMessage;
  }
  const historyLines = recentTurns
    .slice(-12)
    .map((t) => `${t.role === 'user' ? 'User' : 'Assistant'}: ${t.text}`)
    .join('\n');
  return [
    'Conversation History (for continuity and follow-up reference):',
    historyLines,
    '',
    `Current User Message: ${currentMessage}`,
  ].join('\n');
}

function mergeMemoryFacts(existing: string[], incoming: string[]): string[] {
  const result = [...existing];
  for (const raw of incoming) {
    const clean = String(raw || '').trim().slice(0, 90);
    if (!clean) continue;
    const normalized = clean.toLowerCase();
    const exists = result.some((f) => f.toLowerCase() === normalized);
    if (!exists) {
      result.push(clean);
    }
  }
  return result.slice(-MAX_FACTS_STORED);
}

function parseModelJson(rawText: string | undefined): {
  reply: string;
  nlp: NlpAnalysis;
} {
  const fallback: { reply: string; nlp: NlpAnalysis } = {
    reply:
      rawText?.trim() ||
      'Sorry, I could not understand that clearly. Could you rephrase?',
    nlp: {
      intent: 'general_chat',
      sentiment: 'neutral',
      language: 'english',
      entities: [],
      suggestedLandmarkId: null,
      followUpSuggestions: ['Where can I earn money?', 'Show me Chai & Cafe'],
      memoryFactsLearned: [],
    },
  };

  if (!rawText) return fallback;
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawText.trim()) as Record<string, unknown>;
  } catch {
    return fallback;
  }

  const intent = VALID_INTENTS.includes(parsed.intent as NlpIntent)
    ? (parsed.intent as NlpIntent)
    : 'general_chat';
  const sentiment = VALID_SENTIMENTS.includes(parsed.sentiment as NlpSentiment)
    ? (parsed.sentiment as NlpSentiment)
    : 'neutral';
  const language = VALID_LANGUAGES.includes(parsed.language as NlpLanguage)
    ? (parsed.language as NlpLanguage)
    : 'english';
  const entities = Array.isArray(parsed.entities)
    ? parsed.entities
        .map((e) => String(e || '').trim())
        .filter(Boolean)
        .slice(0, 6)
    : [];
  const rawLandmarkId = String(parsed.suggestedLandmarkId || '').trim();
  const suggestedLandmarkId = VALID_LANDMARK_IDS.has(rawLandmarkId)
    ? rawLandmarkId
    : null;
  const followUpSuggestions = Array.isArray(parsed.followUpSuggestions)
    ? parsed.followUpSuggestions
        .map((s) => String(s || '').trim())
        .filter(Boolean)
        .slice(0, 3)
    : [];
  const memoryFactsLearned = Array.isArray(parsed.memoryFactsLearned)
    ? parsed.memoryFactsLearned
        .map((f) => String(f || '').trim())
        .filter(Boolean)
        .slice(0, 3)
    : [];

  return {
    reply:
      typeof parsed.reply === 'string' && parsed.reply.trim()
        ? parsed.reply.trim()
        : fallback.reply,
    nlp: {
      intent,
      sentiment,
      language,
      entities,
      suggestedLandmarkId,
      followUpSuggestions,
      memoryFactsLearned,
    },
  };
}

function getErrorStatus(err: unknown): number {
  if (!err || typeof err !== 'object') return 500;
  const e = err as { status?: number; statusCode?: number; code?: number };
  if (typeof e.status === 'number') return e.status;
  if (typeof e.statusCode === 'number') return e.statusCode;
  if (typeof e.code === 'number') return e.code;
  return 500;
}

export function getAssistantMemory(
  rawSessionId?: string
): AssistantMemoryResponse {
  const session = getOrCreateSession(rawSessionId);
  return {
    sessionId: session.sessionId,
    turns: session.turns,
    memoryFacts: session.memoryFacts,
    turnCount: session.turns.length,
  };
}

export function clearAssistantMemory(rawSessionId?: string): AssistantMemoryResponse {
  const session = getOrCreateSession(rawSessionId);
  session.turns = [];
  session.memoryFacts = [];
  session.lastInteractionId = null;
  session.updatedAt = Date.now();
  return {
    sessionId: session.sessionId,
    turns: [],
    memoryFacts: [],
    turnCount: 0,
  };
}

export async function runAssistantChat(params: {
  sessionId?: string;
  message: string;
  context?: AssistantGameContext;
}): Promise<AssistantChatResponse> {
  const message = String(params.message || '').trim().slice(0, 600);
  if (!message) {
    const err = new Error('Message cannot be empty.') as Error & {
      status?: number;
    };
    err.status = 400;
    throw err;
  }

  const ai = getAiClient();
  const session = getOrCreateSession(params.sessionId);
  const systemInstruction = buildSystemInstruction(
    params.context,
    session.memoryFacts
  );

  let interaction: { id?: string; output_text?: string } | null = null;
  let usedStatefulMemory = false;

  // Try stateful multi-turn chaining via previous_interaction_id first when available
  if (session.lastInteractionId) {
    try {
      interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: message,
        previous_interaction_id: session.lastInteractionId,
        system_instruction: systemInstruction,
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: RESPONSE_SCHEMA,
        },
      });
      usedStatefulMemory = true;
    } catch (err) {
      const status = getErrorStatus(err);
      // If stored previous_interaction_id expired/not found, fall back seamlessly to local history replay
      if (status === 400 || status === 404) {
        session.lastInteractionId = null;
      } else {
        throw err;
      }
    }
  }

  if (!interaction) {
    const replayPrompt = buildStatelessReplayPrompt(session.turns, message);
    interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: replayPrompt,
      system_instruction: systemInstruction,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: RESPONSE_SCHEMA,
      },
    });
    usedStatefulMemory = session.turns.length > 0;
  }

  if (interaction.id) {
    session.lastInteractionId = interaction.id;
  }

  const { reply, nlp } = parseModelJson(interaction.output_text);

  const userTurn: AssistantTurn = {
    id: `u-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    role: 'user',
    text: message,
    timestamp: Date.now(),
  };

  const assistantTurn: AssistantTurn = {
    id: `a-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    role: 'assistant',
    text: reply,
    timestamp: Date.now(),
    nlp,
  };

  session.turns.push(userTurn, assistantTurn);
  if (session.turns.length > MAX_TURNS_STORED) {
    session.turns.splice(0, session.turns.length - MAX_TURNS_STORED);
  }
  session.memoryFacts = mergeMemoryFacts(
    session.memoryFacts,
    nlp.memoryFactsLearned
  );
  session.updatedAt = Date.now();

  return {
    sessionId: session.sessionId,
    turn: assistantTurn,
    nlp,
    memoryFacts: session.memoryFacts,
    turnCount: session.turns.length,
    usedStatefulMemory,
  };
}

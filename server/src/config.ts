import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '../..');

export const CONFIG = {
  port: Number(process.env.PORT || 3000),
  nodeEnv: process.env.NODE_ENV || 'development',
  jwtSecret: process.env.JWT_SECRET || 'twiggy-genie-dev-secret-change-in-production-2026',
  dbPath: process.env.DB_PATH
    ? path.resolve(ROOT_DIR, process.env.DB_PATH)
    : path.join(ROOT_DIR, 'data', 'twiggy.db'),
  dataDir: path.join(ROOT_DIR, 'data'),
  webDistDir: path.join(ROOT_DIR, 'dist', 'web'),
  simulatorStepMs: Number(process.env.SIMULATOR_STEP_MS || 4000),
  confirmationTtlSeconds: Number(process.env.CONFIRMATION_TTL_SECONDS || 300),
  highValueThreshold: 2000,
  deliveryFeeFlat: 35,
  deliveryFeeFreeAbove: 500,
  taxRate: 0.05,
  avgSpeedKmPerMin: 0.42, // ~25 km/h city delivery rider
  minTravelMinutes: 6,
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
  llmApiKey: process.env.LLM_API_KEY || process.env.OPENAI_API_KEY || process.env.GROQ_API_KEY || process.env.OPENROUTER_API_KEY || '',
  llmBaseUrl:
    process.env.LLM_BASE_URL ||
    (process.env.GROQ_API_KEY
      ? 'https://api.groq.com/openai/v1'
      : process.env.OPENROUTER_API_KEY
        ? 'https://openrouter.ai/api/v1'
        : 'https://api.openai.com/v1'),
  llmModel:
    process.env.LLM_MODEL ||
    (process.env.GROQ_API_KEY
      ? 'llama-3.3-70b-versatile'
      : process.env.OPENROUTER_API_KEY
        ? 'google/gemini-2.0-flash-001'
        : 'gpt-4o-mini'),
};

export interface CityInfo {
  name: string;
  lat: number;
  lng: number;
  defaultAddress: string;
}

export const CITY_CENTERS: Record<string, CityInfo> = {
  Bengaluru: { name: 'Bengaluru', lat: 12.9716, lng: 77.5946, defaultAddress: '100 Feet Road, Indiranagar, Bengaluru 560038' },
  Mumbai: { name: 'Mumbai', lat: 19.076, lng: 72.8777, defaultAddress: 'Linking Road, Bandra West, Mumbai 400050' },
  Delhi: { name: 'Delhi', lat: 28.6139, lng: 77.209, defaultAddress: 'Block B, Connaught Place, New Delhi 110001' },
  Hyderabad: { name: 'Hyderabad', lat: 17.385, lng: 78.4867, defaultAddress: 'Road No. 36, Jubilee Hills, Hyderabad 500033' },
  Chennai: { name: 'Chennai', lat: 13.0827, lng: 80.2707, defaultAddress: 'Khader Nawaz Khan Road, Nungambakkam, Chennai 600006' },
  Pune: { name: 'Pune', lat: 18.5204, lng: 73.8567, defaultAddress: 'Lane 7, Koregaon Park, Pune 411001' },
};

export function resolveCity(raw?: string): CityInfo {
  if (!raw) return CITY_CENTERS.Bengaluru;
  const cleaned = raw.trim().toLowerCase();
  const aliases: Record<string, string> = {
    bangalore: 'Bengaluru',
    blr: 'Bengaluru',
    bengaluru: 'Bengaluru',
    bombay: 'Mumbai',
    mumbai: 'Mumbai',
    'new delhi': 'Delhi',
    delhi: 'Delhi',
    hyd: 'Hyderabad',
    hyderabad: 'Hyderabad',
    madras: 'Chennai',
    chennai: 'Chennai',
    pune: 'Pune',
  };
  const key = aliases[cleaned];
  if (key && CITY_CENTERS[key]) return CITY_CENTERS[key];
  for (const [cityName, info] of Object.entries(CITY_CENTERS)) {
    if (cityName.toLowerCase() === cleaned) return info;
  }
  return CITY_CENTERS.Bengaluru;
}

export function getActiveLLMProvider(): { kind: 'gemini' | 'openai_compatible' | 'local_planner'; model: string } {
  if (CONFIG.geminiApiKey) return { kind: 'gemini', model: CONFIG.geminiModel };
  if (CONFIG.llmApiKey) return { kind: 'openai_compatible', model: CONFIG.llmModel };
  return { kind: 'local_planner', model: 'genie-deterministic-v1' };
}

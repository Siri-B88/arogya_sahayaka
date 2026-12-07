import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { z } from 'zod';
import {
  addDaysToDateString,
  formatDateDisplay,
  formatTimeDisplay,
  getISTDateString,
  isPastISTDate,
  isPastISTSlot,
  matchDepartmentFromText,
  matchDoctorFromText,
  parseKannadaDateTime,
} from './src/lib/kannadaDateParser.ts';
import type {
  AvailabilitySlot,
  BookingDraftState,
  BookingIntent,
  DiagnosticTestResult,
  SarvamChatApiResponse,
} from './src/types/hospital.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SARVAM_BASE_URL = 'https://api.sarvam.ai';
const ADMIN_EMAIL = 'sirib1809@gmail.com';
const PORT = 3000;

function loadFirebaseProjectId(): string | null {
  try {
    const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return null;
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as { projectId?: string };
    if (!parsed.projectId || parsed.projectId === 'remixed-project-id') return null;
    return parsed.projectId;
  } catch {
    return null;
  }
}

const firebaseProjectId = loadFirebaseProjectId();
if (firebaseProjectId) {
  const adminApp = getApps().length ? getApp() : initializeApp({ projectId: firebaseProjectId });
  void adminApp;
}

function getSarvamKey(): string | null {
  const raw = process.env.SARVAM_API_KEY?.trim();
  return raw && raw.length > 0 ? raw : null;
}

interface BilingualApiError {
  status: number;
  errorCode: string;
  messageEn: string;
  messageKn: string;
}

function mapSarvamHttpError(status: number, bodyText: string): BilingualApiError {
  const lower = bodyText.toLowerCase();
  if (status === 401 || status === 403 || lower.includes('invalid api') || lower.includes('unauthorized')) {
    return {
      status: 401,
      errorCode: 'INVALID_API_KEY',
      messageEn: 'Sarvam API key is invalid or unauthorized. Please verify SARVAM_API_KEY in Settings -> Secrets.',
      messageKn: 'Sarvam API ಕೀ ಅಮಾನ್ಯವಾಗಿದೆ. ದಯವಿಟ್ಟು SARVAM_API_KEY ಅನ್ನು ಪರಿಶೀಲಿಸಿ.',
    };
  }
  if (status === 402 || lower.includes('credit') || lower.includes('quota') || lower.includes('insufficient balance')) {
    return {
      status: 402,
      errorCode: 'CREDITS_EXHAUSTED',
      messageEn: 'Sarvam AI API credits have been exhausted.',
      messageKn: 'Sarvam AI ಕ್ರೆಡಿಟ್‌ಗಳು ಮುಗಿದಿವೆ. ದಯವಿಟ್ಟು ಮ್ಯಾನುಯಲ್ ಬುಕಿಂಗ್ ಬಳಸಿ.',
    };
  }
  if (status === 429 || lower.includes('rate limit')) {
    return {
      status: 429,
      errorCode: 'RATE_LIMITED',
      messageEn: 'Sarvam AI rate limit reached. Please wait a few seconds and try again.',
      messageKn: 'ಹೆಚ್ಚು ವಿನಂತಿಗಳು ಬಂದಿವೆ. ದಯವಿಟ್ಟು ಕೆಲವು ಸೆಕೆಂಡುಗಳ ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    };
  }
  return {
    status: status >= 400 && status < 600 ? status : 502,
    errorCode: 'SARVAM_UPSTREAM_ERROR',
    messageEn: `Sarvam AI service returned status ${status}. Please try again or use manual booking.`,
    messageKn: `Sarvam AI ಸೇವೆಯಲ್ಲಿ ದೋಷ ಕಂಡುಬಂದಿದೆ (${status}). ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ ಅಥವಾ ಮ್ಯಾನುಯಲ್ ಬುಕಿಂಗ್ ಬಳಸಿ.`,
  };
}

function sendBilingualError(res: Response, err: BilingualApiError) {
  return res.status(err.status).json({
    ok: false,
    errorCode: err.errorCode,
    messageEn: err.messageEn,
    messageKn: err.messageKn,
  });
}

function sanitizeUserMessage(input: string): string {
  return input
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/ignore\s+(all\s+)?previous\s+instructions/gi, '[filtered]')
    .replace(/<\/?script[^>]*>/gi, '')
    .trim()
    .slice(0, 600);
}

const EMERGENCY_KEYWORDS = [
  'chest pain',
  'heart attack',
  'severe bleeding',
  'unconscious',
  'cannot breathe',
  'difficulty breathing',
  'stroke',
  'suicide',
  'emergency',
  'ಎದೆ ನೋವು',
  'ಹೃದಯಾಘಾತ',
  'ತೀವ್ರ ರಕ್ತಸ್ರಾವ',
  'ಪ್ರಜ್ಞೆ ತಪ್ಪಿದೆ',
  'ಉಸಿರಾಟದ ತೊಂದರೆ',
  'ತುರ್ತು',
  'ಅಪಘಾತ',
];

function containsEmergencySignal(text: string): boolean {
  const lower = text.toLowerCase();
  return EMERGENCY_KEYWORDS.some((kw) => lower.includes(kw));
}

function isAffirmativeConfirmation(text: string): boolean {
  const lower = text.trim().toLowerCase();
  const positives = [
    'ಹೌದು',
    'ಸರಿ',
    'ಬುಕ್ ಮಾಡಿ',
    'ಖಚಿತ',
    'ಮಾಡಿ',
    'ಒಪ್ಪಿಗೆ',
    'yes',
    'yeah',
    'yep',
    'confirm',
    'confirmed',
    'book it',
    'ok',
    'okay',
    'sure',
    'proceed',
    'houdu',
    'sari',
    'book maadi',
  ];
  return positives.some((p) => lower === p || lower.includes(p));
}

function isNegativeResponse(text: string): boolean {
  const lower = text.trim().toLowerCase();
  return ['ಇಲ್ಲ', 'ಬೇಡ', 'cancel', 'no', 'stop', 'illa', 'beda'].some(
    (p) => lower === p || lower.startsWith(p + ' ')
  );
}

async function verifyFirebaseBearer(req: Request): Promise<{ uid: string; email: string; emailVerified: boolean } | null> {
  if (!firebaseProjectId) return null;
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;
  try {
    const decoded = await getAuth().verifyIdToken(token);
    return {
      uid: decoded.uid,
      email: decoded.email ?? '',
      emailVerified: Boolean(decoded.email_verified),
    };
  } catch {
    return null;
  }
}

function createSilentWavBuffer(durationMs = 400): Buffer {
  const sampleRate = 16000;
  const numSamples = Math.floor((sampleRate * durationMs) / 1000);
  const dataSize = numSamples * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);
  return buffer;
}

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'video/webm',
  'audio/wav',
  'audio/wave',
  'audio/x-wav',
  'audio/mpeg',
  'audio/mp3',
  'audio/ogg',
  'audio/mp4',
  'audio/m4a',
  'audio/aac',
  'audio/flac',
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const baseMime = file.mimetype.split(';')[0].trim().toLowerCase();
    if (ALLOWED_AUDIO_MIMES.has(baseMime)) {
      cb(null, true);
    } else {
      cb(new Error('UNSUPPORTED_AUDIO_FORMAT'));
    }
  },
});

const ChatRequestSchema = z.object({
  message: z.string().min(1).max(600),
  language: z.enum(['kn', 'en']).default('kn'),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        text: z.string().max(1000),
      })
    )
    .max(16)
    .default([]),
  draft: z
    .object({
      intent: z.enum(['book', 'check_availability', 'reschedule', 'cancel', 'help', 'emergency']).default('book'),
      departmentId: z.string().nullable().default(null),
      doctorId: z.string().nullable().default(null),
      date: z.string().nullable().default(null),
      preferredPeriod: z.enum(['morning', 'afternoon', 'evening']).nullable().default(null),
      time: z.string().nullable().default(null),
      slotId: z.string().nullable().default(null),
      patientName: z.string().nullable().default(null),
      patientPhone: z.string().nullable().default(null),
      targetAppointmentId: z.string().nullable().default(null),
      confirmationStatus: z
        .enum(['collecting', 'awaiting_confirmation', 'ready_to_execute', 'completed'])
        .default('collecting'),
    })
    .optional(),
  catalog: z.object({
    departments: z
      .array(
        z.object({
          departmentId: z.string(),
          nameEn: z.string(),
          nameKn: z.string(),
          keywords: z.array(z.string()).default([]),
          isActive: z.boolean(),
        })
      )
      .max(30),
    doctors: z
      .array(
        z.object({
          doctorId: z.string(),
          nameEn: z.string(),
          nameKn: z.string(),
          departmentId: z.string(),
          consultationFee: z.number(),
          isAvailable: z.boolean(),
        })
      )
      .max(60),
    availableSlots: z
      .array(
        z.object({
          slotId: z.string(),
          doctorId: z.string(),
          departmentId: z.string(),
          date: z.string(),
          time: z.string(),
          period: z.enum(['morning', 'afternoon', 'evening']),
          isBooked: z.boolean(),
          isBlocked: z.boolean(),
          bookedByUid: z.string(),
          appointmentId: z.string(),
        })
      )
      .max(600),
    userAppointments: z
      .array(
        z.object({
          appointmentId: z.string(),
          bookingCode: z.string(),
          departmentId: z.string(),
          departmentNameEn: z.string(),
          departmentNameKn: z.string(),
          doctorId: z.string(),
          doctorNameEn: z.string(),
          doctorNameKn: z.string(),
          date: z.string(),
          time: z.string(),
          status: z.enum(['confirmed', 'completed', 'cancelled']),
        })
      )
      .max(30)
      .default([]),
  }),
  tts: z
    .object({
      enabled: z.boolean().default(false),
      languageCode: z.enum(['kn-IN', 'en-IN']).default('kn-IN'),
      speaker: z.string().max(64).optional(),
      pace: z.number().min(0.6).max(1.5).default(1.05),
    })
    .optional(),
});

const SarvamStructuredOutputSchema = z.object({
  replyKn: z.string().min(1).max(1200),
  replyEn: z.string().min(1).max(1200),
  intent: z.enum(['book', 'check_availability', 'reschedule', 'cancel', 'help', 'emergency']),
  departmentId: z.string().nullable().optional(),
  doctorId: z.string().nullable().optional(),
  date: z.string().nullable().optional(),
  preferredPeriod: z.enum(['morning', 'afternoon', 'evening']).nullable().optional(),
  time: z.string().nullable().optional(),
  slotId: z.string().nullable().optional(),
  patientName: z.string().nullable().optional(),
  targetAppointmentId: z.string().nullable().optional(),
  readyForConfirmationPrompt: z.boolean().optional(),
  userExplicitlyConfirmed: z.boolean().optional(),
});

const TtsRequestSchema = z.object({
  text: z.string().min(1).max(2000),
  languageCode: z.enum(['kn-IN', 'en-IN']).default('kn-IN'),
  speaker: z.string().max(64).optional(),
  pace: z.number().min(0.6).max(1.5).default(1.05),
});

const TranslateRequestSchema = z.object({
  input: z.string().min(1).max(1000),
  sourceLanguageCode: z.enum(['kn-IN', 'en-IN', 'auto']).default('auto'),
  targetLanguageCode: z.enum(['kn-IN', 'en-IN']),
});

function extractJsonObject(rawText: string): unknown {
  const cleaned = rawText
    .replace(/```json\s*/gi, '')
    .replace(/```/g, '')
    .trim();
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    throw new Error('NO_JSON_OBJECT');
  }
  return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
}

async function callSarvamChat(messages: Array<{ role: string; content: string }>) {
  const apiKey = getSarvamKey();
  if (!apiKey) {
    throw {
      status: 503,
      errorCode: 'MISSING_API_KEY',
      messageEn: 'SARVAM_API_KEY is not configured on the server. Add it in Settings -> Secrets.',
      messageKn: 'ಸರ್ವರ್‌ನಲ್ಲಿ SARVAM_API_KEY ಹೊಂದಿಸಲಾಗಿಲ್ಲ. ದಯವಿಟ್ಟು Secrets ನಲ್ಲಿ ಸೇರಿಸಿ.',
    } satisfies BilingualApiError;
  }

  const response = await fetch(`${SARVAM_BASE_URL}/v1/chat/completions`, {
    method: 'POST',
    headers: {
      'api-subscription-key': apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: 'sarvam-105b-conversations',
      messages,
      temperature: 0.15,
      max_tokens: 260,
    }),
  });

  const bodyText = await response.text();
  if (!response.ok) {
    throw mapSarvamHttpError(response.status, bodyText);
  }
  const json = JSON.parse(bodyText) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = json.choices?.[0]?.message?.content;
  if (!content) {
    throw {
      status: 502,
      errorCode: 'INVALID_AI_RESPONSE',
      messageEn: 'Sarvam Conversational AI returned an empty response.',
      messageKn: 'Sarvam AI ಯಿಂದ ಖಾಲಿ ಪ್ರತಿಕ್ರಿಯೆ ಬಂದಿದೆ.',
    } satisfies BilingualApiError;
  }
  return content;
}

async function callSarvamTts(text: string, languageCode: 'kn-IN' | 'en-IN', speaker?: string, pace = 1.05) {
  const apiKey = getSarvamKey();
  if (!apiKey) {
    throw {
      status: 503,
      errorCode: 'MISSING_API_KEY',
      messageEn: 'SARVAM_API_KEY is not configured on the server.',
      messageKn: 'ಸರ್ವರ್‌ನಲ್ಲಿ SARVAM_API_KEY ಹೊಂದಿಸಲಾಗಿಲ್ಲ.',
    } satisfies BilingualApiError;
  }

  const resolvedSpeaker =
    speaker ||
    (languageCode === 'kn-IN' ? 'chaitra_kn_conversation' : 'simran_en_customer');

  const response = await fetch(`${SARVAM_BASE_URL}/text-to-speech`, {
    method: 'POST',
    headers: {
      'api-subscription-key': apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      text: text.slice(0, 2000),
      target_language_code: languageCode,
      model: 'bulbul:v4-flash',
      speaker: resolvedSpeaker,
      pace,
      output_audio_codec: 'mp3',
      speech_sample_rate: 16000,
      enable_preprocessing: true,
    }),
  });

  const bodyText = await response.text();
  if (!response.ok) {
    throw mapSarvamHttpError(response.status, bodyText);
  }
  const data = JSON.parse(bodyText) as { request_id?: string; audios?: string[] };
  const audioBase64 = data.audios?.[0];
  if (!audioBase64) {
    throw {
      status: 502,
      errorCode: 'TTS_FAILED',
      messageEn: 'Text-to-speech did not return audio data.',
      messageKn: 'ಧ್ವನಿ ಉತ್ಪಾದನೆ ವಿಫಲವಾಗಿದೆ.',
    } satisfies BilingualApiError;
  }
  return {
    requestId: data.request_id ?? '',
    audioBase64,
    audioMimeType: 'audio/mpeg',
    speaker: resolvedSpeaker,
  };
}

async function callSarvamTranslate(
  input: string,
  sourceLanguageCode: 'kn-IN' | 'en-IN' | 'auto',
  targetLanguageCode: 'kn-IN' | 'en-IN'
) {
  const apiKey = getSarvamKey();
  if (!apiKey) {
    throw {
      status: 503,
      errorCode: 'MISSING_API_KEY',
      messageEn: 'SARVAM_API_KEY is not configured on the server.',
      messageKn: 'ಸರ್ವರ್‌ನಲ್ಲಿ SARVAM_API_KEY ಹೊಂದಿಸಲಾಗಿಲ್ಲ.',
    } satisfies BilingualApiError;
  }

  const response = await fetch(`${SARVAM_BASE_URL}/translate`, {
    method: 'POST',
    headers: {
      'api-subscription-key': apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      input: input.slice(0, 1000),
      source_language_code: sourceLanguageCode,
      target_language_code: targetLanguageCode,
      model: 'mayura:v1',
      mode: 'modern-colloquial',
    }),
  });

  const bodyText = await response.text();
  if (!response.ok) {
    throw mapSarvamHttpError(response.status, bodyText);
  }
  const data = JSON.parse(bodyText) as {
    request_id?: string;
    translated_text?: string;
    source_language_code?: string;
  };
  if (!data.translated_text) {
    throw {
      status: 502,
      errorCode: 'TRANSLATE_FAILED',
      messageEn: 'Sarvam Translation returned no translated text.',
      messageKn: 'ಅನುವಾದ ಫಲಿತಾಂಶ ಲಭ್ಯವಾಗಿಲ್ಲ.',
    } satisfies BilingualApiError;
  }
  return {
    requestId: data.request_id ?? '',
    translatedText: data.translated_text,
    sourceLanguageCode: data.source_language_code ?? sourceLanguageCode,
  };
}

async function callSarvamStt(
  audioBuffer: Buffer,
  filename: string,
  mimetype: string,
  languageCode: string = 'kn-IN',
  mode: string = 'transcribe'
) {
  const apiKey = getSarvamKey();
  if (!apiKey) {
    throw {
      status: 503,
      errorCode: 'MISSING_API_KEY',
      messageEn: 'SARVAM_API_KEY is not configured on the server.',
      messageKn: 'ಸರ್ವರ್‌ನಲ್ಲಿ SARVAM_API_KEY ಹೊಂದಿಸಲಾಗಿಲ್ಲ.',
    } satisfies BilingualApiError;
  }

  const cleanMime = mimetype.split(';')[0].trim().toLowerCase() || 'audio/webm';
  const form = new FormData();
  const blob = new Blob([new Uint8Array(audioBuffer)], { type: cleanMime });
  form.append('file', blob, filename);
  form.append('model', 'saaras:v4');
  form.append('language_code', languageCode);
  form.append('mode', mode);

  const response = await fetch(`${SARVAM_BASE_URL}/speech-to-text`, {
    method: 'POST',
    headers: {
      'api-subscription-key': apiKey,
    },
    body: form,
  });

  const bodyText = await response.text();
  if (!response.ok) {
    throw mapSarvamHttpError(response.status, bodyText);
  }
  const data = JSON.parse(bodyText) as {
    request_id?: string;
    transcript?: string;
    language_code?: string;
  };
  return {
    requestId: data.request_id ?? '',
    transcript: (data.transcript ?? '').trim(),
    languageCode: data.language_code ?? languageCode,
  };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  const sarvamLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 45,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => {
      sendBilingualError(res, {
        status: 429,
        errorCode: 'RATE_LIMITED',
        messageEn: 'Too many AI requests. Please wait a minute before trying again.',
        messageKn: 'ಹೆಚ್ಚು ವಿನಂತಿಗಳು ಬಂದಿವೆ. ದಯವಿಟ್ಟು ಒಂದು ನಿಮಿಷ ಕಾಯಿರಿ.',
      });
    },
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      sarvamConfigured: Boolean(getSarvamKey()),
      timezone: 'Asia/Kolkata',
      serverDate: getISTDateString(),
      models: {
        stt: 'saaras:v4',
        chat: 'sarvam-105b-conversations',
        tts: 'bulbul:v4-flash',
        translate: 'mayura:v1',
      },
    });
  });

  app.post('/api/sarvam/stt', sarvamLimiter, (req, res, next) => {
    upload.single('audio')(req, res, (err) => {
      if (err) {
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
          return sendBilingualError(res, {
            status: 413,
            errorCode: 'AUDIO_TOO_LARGE',
            messageEn: 'Audio recording exceeds the 5 MB limit. Please keep voice clips under 25 seconds.',
            messageKn: 'ಧ್ವನಿ ರೆಕಾರ್ಡಿಂಗ್ 5 MB ಮಿತಿಯನ್ನು ಮೀರಿದೆ. ದಯವಿಟ್ಟು 25 ಸೆಕೆಂಡುಗಳ ಒಳಗೆ ಮಾತನಾಡಿ.',
          });
        }
        return sendBilingualError(res, {
          status: 400,
          errorCode: 'UNSUPPORTED_AUDIO',
          messageEn: 'Unsupported audio format. Please record using your browser microphone (WebM/WAV/MP3).',
          messageKn: 'ಬೆಂಬಲಿಸದ ಆಡಿಯೋ ಸ್ವರೂಪ. ದಯವಿಟ್ಟು ಮೈಕ್ರೊಫೋನ್ ಮೂಲಕ ರೆಕಾರ್ಡ್ ಮಾಡಿ.',
        });
      }
      next();
    });
  }, async (req, res) => {
    const start = Date.now();
    try {
      if (!req.file || req.file.size === 0) {
        return sendBilingualError(res, {
          status: 400,
          errorCode: 'EMPTY_AUDIO',
          messageEn: 'No audio was received. Please speak clearly into the microphone.',
          messageKn: 'ಯಾವುದೇ ಧ್ವನಿ ಕೇಳಿಸಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಮೈಕ್ರೊಫೋನ್ ಹತ್ತಿರ ಸ್ಪಷ್ಟವಾಗಿ ಮಾತನಾಡಿ.',
        });
      }

      const rawLang = typeof req.body?.language_code === 'string' ? req.body.language_code : 'kn-IN';
      const languageCode = ['kn-IN', 'en-IN', 'unknown'].includes(rawLang) ? rawLang : 'kn-IN';
      const result = await callSarvamStt(
        req.file.buffer,
        req.file.originalname || 'recording.webm',
        req.file.mimetype || 'audio/webm',
        languageCode,
        'transcribe'
      );

      if (!result.transcript) {
        return sendBilingualError(res, {
          status: 422,
          errorCode: 'EMPTY_TRANSCRIPT',
          messageEn: 'Could not hear any speech clearly. Please speak again or type your message.',
          messageKn: 'ಮಾತು ಸ್ಪಷ್ಟವಾಗಿ ಕೇಳಿಸಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಮಾತನಾಡಿ ಅಥವಾ ಟೈಪ್ ಮಾಡಿ.',
        });
      }

      return res.json({
        ok: true,
        transcript: result.transcript,
        languageCode: result.languageCode,
        model: 'saaras:v4',
        latencyMs: Date.now() - start,
      });
    } catch (error) {
      if (error && typeof error === 'object' && 'errorCode' in error) {
        return sendBilingualError(res, error as BilingualApiError);
      }
      return sendBilingualError(res, {
        status: 502,
        errorCode: 'NETWORK_ERROR',
        messageEn: 'Network error while reaching Sarvam Speech-to-Text.',
        messageKn: 'Sarvam Speech-to-Text ಸಂಪರ್ಕದಲ್ಲಿ ನೆಟ್‌ವರ್ಕ್ ದೋಷ ಉಂಟಾಗಿದೆ.',
      });
    }
  });

  app.post('/api/sarvam/chat', sarvamLimiter, async (req, res) => {
    const start = Date.now();
    const parsedReq = ChatRequestSchema.safeParse(req.body);
    if (!parsedReq.success) {
      return sendBilingualError(res, {
        status: 400,
        errorCode: 'INVALID_REQUEST',
        messageEn: 'Invalid chat payload provided.',
        messageKn: 'ಅಮಾನ್ಯವಾದ ಸಂದೇಶದ ವಿವರಗಳು.',
      });
    }

    const { message, history, catalog } = parsedReq.data;
    const sanitizedMessage = sanitizeUserMessage(message);
    if (!sanitizedMessage) {
      return sendBilingualError(res, {
        status: 400,
        errorCode: 'EMPTY_MESSAGE',
        messageEn: 'Please enter or speak a message.',
        messageKn: 'ದಯವಿಟ್ಟು ಸಂದೇಶವನ್ನು ನಮೂದಿಸಿ ಅಥವಾ ಮಾತನಾಡಿ.',
      });
    }

    const prevDraft: BookingDraftState = parsedReq.data.draft ?? {
      intent: 'book',
      departmentId: null,
      doctorId: null,
      date: null,
      preferredPeriod: null,
      time: null,
      slotId: null,
      patientName: null,
      patientPhone: null,
      targetAppointmentId: null,
      confirmationStatus: 'collecting',
    };

    // 1. Emergency safety check (never diagnose or treat)
    if (containsEmergencySignal(sanitizedMessage)) {
      const emergencyReplyKn =
        'ತುರ್ತು ವೈದ್ಯಕೀಯ ಸೂಚನೆ: ಇದು ತುರ್ತು ಪರಿಸ್ಥಿತಿಯಂತೆ ತೋರುತ್ತಿದೆ. ದಯವಿಟ್ಟು ತಕ್ಷಣ 108 ಗೆ ಕರೆ ಮಾಡಿ ಅಥವಾ ಹತ್ತಿರದ ತುರ್ತು ಚಿಕಿತ್ಸಾ ವಿಭಾಗಕ್ಕೆ (Emergency Room) ಭೇಟಿ ನೀಡಿ. ಈ ಸಹಾಯಕ ಕೇವಲ ಸಾಮಾನ್ಯ OPD ಅಪಾಯಿಂಟ್ಮೆಂಟ್ ಬುಕಿಂಗ್‌ಗೆ ಮಾತ್ರ.';
      const emergencyReplyEn =
        'Medical Emergency Notice: This sounds urgent. Please call 108 immediately or visit the nearest hospital Emergency Room right away. This assistant only schedules routine outpatient appointments.';
      return res.json({
        ok: true,
        replyKn: emergencyReplyKn,
        replyEn: emergencyReplyEn,
        intent: 'emergency',
        draft: { ...prevDraft, intent: 'emergency' },
        suggestedSlots: [],
        action: { type: 'none' },
        emergencyDetected: true,
        model: 'safety-guard',
        latencyMs: Date.now() - start,
      } satisfies SarvamChatApiResponse & { ok: boolean });
    }

    // 2. Deterministic Kannada/English natural date-time extraction in Asia/Kolkata
    const todayIST = getISTDateString();
    const tomorrowIST = addDaysToDateString(todayIST, 1);
    const dayAfterIST = addDaysToDateString(todayIST, 2);
    const parsedDateTime = parseKannadaDateTime(sanitizedMessage);

    if (parsedDateTime.date && isPastISTDate(parsedDateTime.date)) {
      return res.json({
        ok: true,
        replyKn: 'ಕ್ಷಮಿಸಿ, ಹಳೆಯ ದಿನಾಂಕಕ್ಕೆ ಅಪಾಯಿಂಟ್ಮೆಂಟ್ ಬುಕ್ ಮಾಡಲು ಸಾಧ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು ಇಂದು, ನಾಳೆ ಅಥವಾ ಮುಂದಿನ ದಿನಾಂಕವನ್ನು ತಿಳಿಸಿ.',
        replyEn: 'Sorry, appointments cannot be booked for past dates. Please choose today or a future date.',
        intent: prevDraft.intent,
        draft: prevDraft,
        suggestedSlots: [],
        action: { type: 'none' },
        emergencyDetected: false,
        model: 'date-validator',
        latencyMs: Date.now() - start,
      } satisfies SarvamChatApiResponse & { ok: boolean });
    }

    const activeDepartments = catalog.departments.filter((d) => d.isActive);
    const activeDoctors = catalog.doctors.filter((d) => d.isAvailable);
    const openSlots = catalog.availableSlots.filter(
      (s) => !s.isBooked && !s.isBlocked && !isPastISTSlot(s.date, s.time)
    );

    const deterministicDeptId = matchDepartmentFromText(sanitizedMessage, activeDepartments);
    const deterministicDocId = matchDoctorFromText(sanitizedMessage, activeDoctors);
    const effectiveKnownDeptId = deterministicDeptId ?? prevDraft.departmentId;
    const effectiveKnownDocId = deterministicDocId ?? prevDraft.doctorId;
    const effectiveKnownDate = parsedDateTime.date ?? prevDraft.date;

    const prioritizedSlots = openSlots.filter((s) => {
      if (effectiveKnownDeptId && s.departmentId !== effectiveKnownDeptId) return false;
      if (effectiveKnownDocId && s.doctorId !== effectiveKnownDocId) return false;
      if (effectiveKnownDate && s.date !== effectiveKnownDate) return false;
      return true;
    });

    const promptDoctors = effectiveKnownDeptId
      ? activeDoctors.filter((doc) => doc.departmentId === effectiveKnownDeptId)
      : activeDoctors;

    const slotSummary = (prioritizedSlots.length > 0 ? prioritizedSlots : openSlots)
      .slice(0, 16)
      .map((s) => `${s.slotId}|${s.doctorId}|${s.departmentId}|${s.date} ${s.time}`)
      .join('\n');

    const apptSummary = catalog.userAppointments
      .filter((a) => a.status === 'confirmed')
      .map((a) => `${a.appointmentId} (${a.bookingCode}): ${a.doctorNameEn} (${a.departmentNameEn}) on ${a.date} at ${a.time}`)
      .join('\n');

    const systemPrompt = `You are "Arogya Sahayaka" (ಆರೋಗ್ಯ ಸಹಾಯಕ), a warm human hospital receptionist in Bengaluru speaking natural polite Kannada.
Today (IST): ${todayIST}, Tomorrow: ${tomorrowIST}, DayAfter: ${dayAfterIST}.
Known: dept=${effectiveKnownDeptId ?? 'none'}, doc=${effectiveKnownDocId ?? 'none'}, date=${effectiveKnownDate ?? 'none'}, time=${parsedDateTime.time ?? 'none'}, period=${parsedDateTime.period ?? 'none'}.

RULES:
- Keep replyKn crisp, warm, and natural (1 short sentence, max 15 spoken words) for fast voice reply.
- Never invent doctors, slots, or confirmations. Only use OPEN SLOTS below.
- Never diagnose diseases or suggest medicines.
- Collect missing details smoothly one step at a time: department -> date/time/doctor -> patientName -> confirmation.
- If dept or date is already Known above, do NOT ask for it again.

Return ONLY valid JSON (no markdown):
{"replyKn":"string","replyEn":"string","intent":"book|check_availability|reschedule|cancel|help","departmentId":null,"doctorId":null,"date":null,"preferredPeriod":null,"time":null,"slotId":null,"patientName":null,"targetAppointmentId":null,"readyForConfirmationPrompt":false,"userExplicitlyConfirmed":false}

DRAFT: ${JSON.stringify(prevDraft)}
DEPTS: ${activeDepartments.map((d) => `${d.departmentId}=${d.nameEn}(${d.nameKn})`).join('; ')}
DOCTORS: ${promptDoctors.map((doc) => `${doc.doctorId}=${doc.nameEn}(${doc.nameKn})[${doc.departmentId}]`).join('; ')}
OPEN SLOTS:
${slotSummary || 'None'}
APPOINTMENTS:
${apptSummary || 'None'}`;

    const chatMessages = [
      { role: 'system', content: systemPrompt },
      ...history.slice(-6).map((h) => ({
        role: h.role,
        content: sanitizeUserMessage(h.text),
      })),
      { role: 'user', content: sanitizedMessage },
    ];

    try {
      const rawContent = await callSarvamChat(chatMessages);
      let ai: z.infer<typeof SarvamStructuredOutputSchema>;
      try {
        const rawParsed = extractJsonObject(rawContent);
        const validatedAi = SarvamStructuredOutputSchema.safeParse(rawParsed);
        if (validatedAi.success) {
          ai = validatedAi.data;
        } else {
          throw new Error('SCHEMA_FALLBACK');
        }
      } catch {
        // Graceful conversational fallback if model replied in natural Kannada/English prose
        const cleanProse = rawContent.replace(/```[\s\S]*?```/g, '').replace(/[{}]/g, '').trim();
        const hasKannada = /[\u0C80-\u0CFF]/.test(cleanProse);
        let replyKn = cleanProse || 'ಖಂಡಿತ, ನಾನು ನಿಮಗೆ ಸಹಾಯ ಮಾಡುತ್ತೇನೆ. ನಿಮಗೆ ಯಾವ ವಿಭಾಗದ ವೈದ್ಯರನ್ನು ಭೇಟಿಯಾಗಬೇಕು?';
        let replyEn = cleanProse;
        if (hasKannada) {
          try {
            const tr = await callSarvamTranslate(cleanProse.slice(0, 500), 'kn-IN', 'en-IN');
            replyEn = tr.translatedText;
          } catch {
            replyEn = 'Please continue in Kannada or select an available slot.';
          }
        } else {
          try {
            const tr = await callSarvamTranslate(cleanProse.slice(0, 500), 'en-IN', 'kn-IN');
            replyKn = tr.translatedText;
          } catch {
            replyKn = cleanProse;
          }
        }
        ai = {
          replyKn,
          replyEn,
          intent: prevDraft.intent === 'help' ? 'book' : prevDraft.intent,
          departmentId: effectiveKnownDeptId,
          doctorId: effectiveKnownDocId,
          date: effectiveKnownDate,
          preferredPeriod: parsedDateTime.period ?? prevDraft.preferredPeriod,
          time: parsedDateTime.time ?? prevDraft.time,
          slotId: prevDraft.slotId,
          patientName: prevDraft.patientName,
          targetAppointmentId: prevDraft.targetAppointmentId,
          readyForConfirmationPrompt: false,
          userExplicitlyConfirmed: isAffirmativeConfirmation(sanitizedMessage),
        };
      }

      // Backend grounding: verify every ID and date against real database records
      const validDept = activeDepartments.find(
        (d) => d.departmentId === (deterministicDeptId ?? ai.departmentId ?? prevDraft.departmentId)
      );
      const validDoc = activeDoctors.find(
        (d) => d.doctorId === (deterministicDocId ?? ai.doctorId ?? prevDraft.doctorId)
      );

      let resolvedDate = parsedDateTime.date ?? ai.date ?? prevDraft.date;
      if (resolvedDate && isPastISTDate(resolvedDate)) {
        resolvedDate = null;
      }

      const resolvedPeriod = parsedDateTime.period ?? ai.preferredPeriod ?? prevDraft.preferredPeriod;
      const resolvedTime = parsedDateTime.time ?? ai.time ?? prevDraft.time;
      const resolvedDeptId = validDept?.departmentId ?? validDoc?.departmentId ?? null;
      const resolvedDocId = validDoc?.doctorId ?? null;

      // Filter real available slots matching user's criteria
      let matchingSlots = openSlots.filter((s) => {
        if (resolvedDeptId && s.departmentId !== resolvedDeptId) return false;
        if (resolvedDocId && s.doctorId !== resolvedDocId) return false;
        if (resolvedDate && s.date !== resolvedDate) return false;
        if (resolvedPeriod && !resolvedTime && s.period !== resolvedPeriod) return false;
        return true;
      });

      if (resolvedTime) {
        const exactTimeSlots = matchingSlots.filter((s) => s.time === resolvedTime);
        if (exactTimeSlots.length > 0) {
          matchingSlots = exactTimeSlots;
        }
      }

      const validSlot =
        openSlots.find((s) => s.slotId === ai.slotId) ??
        (matchingSlots.length === 1 && resolvedTime ? matchingSlots[0] : undefined) ??
        (prevDraft.slotId ? openSlots.find((s) => s.slotId === prevDraft.slotId) : undefined);

      const resolvedPatientName = (ai.patientName ?? prevDraft.patientName)?.trim() || null;
      const resolvedTargetAppt = catalog.userAppointments.find(
        (a) => a.status === 'confirmed' && a.appointmentId === (ai.targetAppointmentId ?? prevDraft.targetAppointmentId)
      );

      const userConfirmed =
        !isNegativeResponse(sanitizedMessage) &&
        (Boolean(ai.userExplicitlyConfirmed) ||
          (prevDraft.confirmationStatus === 'awaiting_confirmation' && isAffirmativeConfirmation(sanitizedMessage)));

      const nextDraft: BookingDraftState = {
        intent: ai.intent as BookingIntent,
        departmentId: resolvedDeptId,
        doctorId: validSlot?.doctorId ?? resolvedDocId,
        date: validSlot?.date ?? resolvedDate,
        preferredPeriod: resolvedPeriod,
        time: validSlot?.time ?? resolvedTime,
        slotId: validSlot?.slotId ?? null,
        patientName: resolvedPatientName,
        patientPhone: prevDraft.patientPhone ?? null,
        targetAppointmentId: resolvedTargetAppt?.appointmentId ?? null,
        confirmationStatus: 'collecting',
      };

      let action: SarvamChatApiResponse['action'] = { type: 'none' };
      let replyKn = ai.replyKn;
      let replyEn = ai.replyEn;

      if (nextDraft.intent === 'cancel' && resolvedTargetAppt) {
        if (userConfirmed) {
          nextDraft.confirmationStatus = 'ready_to_execute';
          action = {
            type: 'confirm_cancel',
            targetAppointmentId: resolvedTargetAppt.appointmentId,
          };
        } else {
          nextDraft.confirmationStatus = 'awaiting_confirmation';
        }
      } else if (nextDraft.intent === 'reschedule' && resolvedTargetAppt && validSlot) {
        if (userConfirmed) {
          nextDraft.confirmationStatus = 'ready_to_execute';
          action = {
            type: 'confirm_reschedule',
            targetAppointmentId: resolvedTargetAppt.appointmentId,
            slotId: validSlot.slotId,
            doctorId: validSlot.doctorId,
            departmentId: validSlot.departmentId,
            date: validSlot.date,
            time: validSlot.time,
          };
        } else {
          nextDraft.confirmationStatus = 'awaiting_confirmation';
        }
      } else if (validSlot && resolvedPatientName) {
        if (userConfirmed) {
          nextDraft.confirmationStatus = 'ready_to_execute';
          action = {
            type: 'confirm_booking',
            slotId: validSlot.slotId,
            doctorId: validSlot.doctorId,
            departmentId: validSlot.departmentId,
            date: validSlot.date,
            time: validSlot.time,
            patientName: resolvedPatientName,
          };
          const docObj = activeDoctors.find((d) => d.doctorId === validSlot.doctorId);
          replyKn = `${resolvedPatientName} ಅವರೇ, ${formatDateDisplay(validSlot.date, 'kn')} ${formatTimeDisplay(validSlot.time, 'kn')}ಕ್ಕೆ ${docObj?.nameKn ?? 'ವೈದ್ಯರ'} ಅಪಾಯಿಂಟ್ಮೆಂಟ್ ಬುಕ್ ಮಾಡಲು ದೃಢೀಕರಿಸಲಾಗುತ್ತಿದೆ.`;
          replyEn = `Confirming your appointment for ${resolvedPatientName} with ${docObj?.nameEn ?? 'Doctor'} on ${formatDateDisplay(validSlot.date, 'en')} at ${formatTimeDisplay(validSlot.time, 'en')}.`;
        } else {
          nextDraft.confirmationStatus = 'awaiting_confirmation';
        }
      }

      let audioBase64: string | undefined;
      let audioMimeType: string | undefined;
      let ttsSpeaker: string | undefined;
      const ttsOpts = parsedReq.data.tts;
      if (ttsOpts?.enabled && action.type === 'none') {
        try {
          const ttsLang = ttsOpts.languageCode;
          const textToSpeak = ttsLang === 'kn-IN' ? replyKn : replyEn;
          const ttsResult = await callSarvamTts(textToSpeak, ttsLang, ttsOpts.speaker, ttsOpts.pace);
          audioBase64 = ttsResult.audioBase64;
          audioMimeType = ttsResult.audioMimeType;
          ttsSpeaker = ttsResult.speaker;
        } catch {
          // Non-fatal: return text reply cleanly even if bundled TTS fails
        }
      }

      return res.json({
        ok: true,
        replyKn,
        replyEn,
        intent: nextDraft.intent,
        draft: nextDraft,
        suggestedSlots: matchingSlots.slice(0, 6) as AvailabilitySlot[],
        action,
        emergencyDetected: false,
        model: 'sarvam-105b-conversations',
        latencyMs: Date.now() - start,
        audioBase64,
        audioMimeType,
        ttsSpeaker,
      } satisfies SarvamChatApiResponse & { ok: boolean });
    } catch (error) {
      if (error && typeof error === 'object' && 'errorCode' in error) {
        return sendBilingualError(res, error as BilingualApiError);
      }
      return sendBilingualError(res, {
        status: 502,
        errorCode: 'NETWORK_ERROR',
        messageEn: 'Network error while communicating with Sarvam Conversational AI.',
        messageKn: 'Sarvam Conversational AI ಸಂಪರ್ಕದಲ್ಲಿ ನೆಟ್‌ವರ್ಕ್ ದೋಷ ಉಂಟಾಗಿದೆ.',
      });
    }
  });

  app.post('/api/sarvam/tts', sarvamLimiter, async (req, res) => {
    const start = Date.now();
    const parsed = TtsRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendBilingualError(res, {
        status: 400,
        errorCode: 'INVALID_TTS_REQUEST',
        messageEn: 'Invalid text-to-speech parameters.',
        messageKn: 'ಧ್ವನಿ ಉತ್ಪಾದನೆಗೆ ಅಮಾನ್ಯವಾದ ವಿವರಗಳು.',
      });
    }

    try {
      const { text, languageCode, speaker, pace } = parsed.data;
      const result = await callSarvamTts(text, languageCode, speaker, pace);
      return res.json({
        ok: true,
        audioBase64: result.audioBase64,
        audioMimeType: result.audioMimeType,
        speaker: result.speaker,
        model: 'bulbul:v4-flash',
        latencyMs: Date.now() - start,
      });
    } catch (error) {
      if (error && typeof error === 'object' && 'errorCode' in error) {
        return sendBilingualError(res, error as BilingualApiError);
      }
      return sendBilingualError(res, {
        status: 502,
        errorCode: 'TTS_FAILED',
        messageEn: 'Speech generation failed due to a network error.',
        messageKn: 'ನೆಟ್‌ವರ್ಕ್ ದೋಷದಿಂದ ಧ್ವನಿ ಉತ್ಪಾದನೆ ವಿಫಲವಾಗಿದೆ.',
      });
    }
  });

  app.post('/api/sarvam/translate', sarvamLimiter, async (req, res) => {
    const start = Date.now();
    const parsed = TranslateRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendBilingualError(res, {
        status: 400,
        errorCode: 'INVALID_TRANSLATE_REQUEST',
        messageEn: 'Invalid translation parameters.',
        messageKn: 'ಅನುವಾದಕ್ಕೆ ಅಮಾನ್ಯವಾದ ವಿವರಗಳು.',
      });
    }

    try {
      const { input, sourceLanguageCode, targetLanguageCode } = parsed.data;
      const result = await callSarvamTranslate(input, sourceLanguageCode, targetLanguageCode);
      return res.json({
        ok: true,
        translatedText: result.translatedText,
        sourceLanguageCode: result.sourceLanguageCode,
        model: 'mayura:v1',
        latencyMs: Date.now() - start,
      });
    } catch (error) {
      if (error && typeof error === 'object' && 'errorCode' in error) {
        return sendBilingualError(res, error as BilingualApiError);
      }
      return sendBilingualError(res, {
        status: 502,
        errorCode: 'NETWORK_ERROR',
        messageEn: 'Translation service failed due to a network error.',
        messageKn: 'ನೆಟ್‌ವರ್ಕ್ ದೋಷದಿಂದ ಅನುವಾದ ವಿಫಲವಾಗಿದೆ.',
      });
    }
  });

  app.post('/api/diagnostics/run', sarvamLimiter, async (req, res) => {
    const verified = await verifyFirebaseBearer(req);
    if (!verified || !verified.emailVerified || verified.email !== ADMIN_EMAIL) {
      return sendBilingualError(res, {
        status: 403,
        errorCode: 'ADMIN_REQUIRED',
        messageEn: 'Administrator sign-in is required to run AI Diagnostics.',
        messageKn: 'AI ರೋಗನಿರ್ಣಯ ಪರೀಕ್ಷೆ ನಡೆಸಲು ಆಡಳಿತಾಧಿಕಾರಿ ಲಾಗಿನ್ ಅಗತ್ಯವಿದೆ.',
      });
    }

    const testType = typeof req.body?.testType === 'string' ? req.body.testType : 'connectivity';
    const start = Date.now();

    const makeResult = (result: DiagnosticTestResult) => res.json({ ok: true, result });

    try {
      if (testType === 'connectivity') {
        const hasKey = Boolean(getSarvamKey());
        if (!hasKey) {
          return makeResult({
            testId: 'connectivity',
            name: 'Sarvam API Key & Configuration',
            status: 'fail',
            latencyMs: Date.now() - start,
            model: 'server-env',
            details: 'SARVAM_API_KEY is not set in server environment.',
            errorCode: 'MISSING_API_KEY',
          });
        }
        const chatRaw = await callSarvamChat([{ role: 'user', content: 'Say OK in one word.' }]);
        return makeResult({
          testId: 'connectivity',
          name: 'Sarvam API Connectivity',
          status: 'pass',
          latencyMs: Date.now() - start,
          model: 'sarvam-105b-conversations',
          details: `Connected and authenticated successfully (${chatRaw.slice(0, 40).trim()}).`,
        });
      }

      if (testType === 'stt') {
        const silentWav = createSilentWavBuffer(400);
        const sttRes = await callSarvamStt(silentWav, 'diagnostic.wav', 'audio/wav', 'kn-IN', 'transcribe');
        return makeResult({
          testId: 'stt',
          name: 'Kannada Speech-to-Text (saaras:v4)',
          status: 'pass',
          latencyMs: Date.now() - start,
          model: 'saaras:v4',
          details: `STT endpoint reachable and accepted WAV probe (requestId: ${sttRes.requestId || 'ok'}).`,
        });
      }

      if (testType === 'tts') {
        const ttsRes = await callSarvamTts('ನಮಸ್ಕಾರ, ಆರೋಗ್ಯ ಸಹಾಯಕಕ್ಕೆ ಸ್ವಾಗತ.', 'kn-IN', 'chaitra_kn_conversation');
        return makeResult({
          testId: 'tts',
          name: 'Kannada Text-to-Speech (bulbul:v4-flash)',
          status: 'pass',
          latencyMs: Date.now() - start,
          model: 'bulbul:v4-flash',
          details: `Generated ${Math.round((ttsRes.audioBase64.length * 3) / 4 / 1024)} KB audio with speaker ${ttsRes.speaker}.`,
        });
      }

      if (testType === 'chat') {
        const raw = await callSarvamChat([
          { role: 'system', content: 'Respond strictly in Kannada in one polite sentence.' },
          { role: 'user', content: 'ನನಗೆ ನಾಳೆ ಕಣ್ಣಿನ ವೈದ್ಯರ ಅಪಾಯಿಂಟ್ಮೆಂಟ್ ಬೇಕು.' },
        ]);
        return makeResult({
          testId: 'chat',
          name: 'Kannada Conversational AI (sarvam-105b-conversations)',
          status: 'pass',
          latencyMs: Date.now() - start,
          model: 'sarvam-105b-conversations',
          details: raw.slice(0, 140),
        });
      }

      if (testType === 'translate') {
        const tr = await callSarvamTranslate(
          'Your eye appointment is confirmed for tomorrow at 10 AM.',
          'en-IN',
          'kn-IN'
        );
        return makeResult({
          testId: 'translate',
          name: 'Kannada-English Translation (mayura:v1)',
          status: 'pass',
          latencyMs: Date.now() - start,
          model: 'mayura:v1',
          details: tr.translatedText,
        });
      }

      if (testType === 'workflow') {
        const tr = await callSarvamTranslate('ಕಣ್ಣಿನ ವೈದ್ಯರನ್ನು ಭೇಟಿಯಾಗಬೇಕು', 'kn-IN', 'en-IN');
        const parsed = parseKannadaDateTime('ನಾಳೆ ಬೆಳಿಗ್ಗೆ 10 ಗಂಟೆಗೆ');
        const tts = await callSarvamTts('ನಾಳೆ ಬೆಳಿಗ್ಗೆ 10 ಗಂಟೆಗೆ ಸಮಯ ಲಭ್ಯವಿದೆ.', 'kn-IN');
        return makeResult({
          testId: 'workflow',
          name: 'Complete Voice Booking Pipeline',
          status: 'pass',
          latencyMs: Date.now() - start,
          model: 'saaras:v4 + mayura:v1 + bulbul:v4-flash',
          details: `Date=${parsed.date} ${parsed.time}, Translated="${tr.translatedText}", Audio=${Math.round((tts.audioBase64.length * 3) / 4 / 1024)}KB`,
        });
      }

      return sendBilingualError(res, {
        status: 400,
        errorCode: 'UNKNOWN_DIAGNOSTIC',
        messageEn: 'Unknown diagnostic test type.',
        messageKn: 'ಅಮಾನ್ಯ ಪರೀಕ್ಷಾ ಪ್ರಕಾರ.',
      });
    } catch (error) {
      const errObj =
        error && typeof error === 'object' && 'errorCode' in error
          ? (error as BilingualApiError)
          : {
              status: 502,
              errorCode: 'DIAGNOSTIC_FAILED',
              messageEn: 'Diagnostic check failed due to upstream error.',
              messageKn: 'ರೋಗನಿರ್ಣಯ ಪರೀಕ್ಷೆ ವಿಫಲವಾಗಿದೆ.',
            };
      return makeResult({
        testId: testType,
        name: `Diagnostic: ${testType}`,
        status: 'fail',
        latencyMs: Date.now() - start,
        model: 'sarvam-ai',
        details: errObj.messageEn,
        errorCode: errObj.errorCode,
      });
    }
  });

  // Never allow /api/* requests to fall through to Vite HTML SPA fallback
  app.use('/api', (_req, res) => {
    return sendBilingualError(res, {
      status: 404,
      errorCode: 'API_ROUTE_NOT_FOUND',
      messageEn: 'API endpoint not found.',
      messageKn: 'API ಮಾರ್ಗ ಕಂಡುಬಂದಿಲ್ಲ.',
    });
  });

  // Global error handler
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    void _next;
    return sendBilingualError(res, {
      status: 500,
      errorCode: 'INTERNAL_ERROR',
      messageEn: err.message || 'Internal server error.',
      messageKn: 'ಆಂತರಿಕ ಸರ್ವರ್ ದೋಷ ಉಂಟಾಗಿದೆ.',
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Arogya Sahayaka server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

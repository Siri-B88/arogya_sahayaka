import type {
  AvailabilitySlot,
  BookingDraftState,
  Department,
  Doctor,
  Language,
  SarvamChatApiResponse,
  Appointment,
} from '../types/hospital';

export interface BilingualErrorPayload {
  errorCode: string;
  messageEn: string;
  messageKn: string;
}

export class SarvamClientError extends Error {
  errorCode: string;
  messageKn: string;

  constructor(payload: BilingualErrorPayload) {
    super(payload.messageEn);
    this.errorCode = payload.errorCode;
    this.messageKn = payload.messageKn;
  }
}

async function parseApiResponse<T>(res: Response): Promise<T> {
  const rawText = await res.text();
  let data: Record<string, unknown> | null = null;
  try {
    data = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : null;
  } catch {
    data = null;
  }

  if (!data) {
    const looksLikeHtml = rawText.trim().startsWith('<');
    throw new SarvamClientError({
      errorCode: looksLikeHtml ? 'NON_JSON_HTML_RESPONSE' : 'INVALID_JSON_RESPONSE',
      messageEn: looksLikeHtml
        ? `Server returned an HTML page instead of API JSON (HTTP ${res.status}). Please refresh the page and try again.`
        : `Unexpected empty or invalid response from server (HTTP ${res.status}).`,
      messageKn: looksLikeHtml
        ? `ಸರ್ವರ್‌ನಿಂದ API ಬದಲು HTML ಪುಟ ಬಂದಿದೆ (${res.status}). ದಯವಿಟ್ಟು ಪುಟವನ್ನು ಮರುಲೋಡ್ ಮಾಡಿ.`
        : `ಸರ್ವರ್‌ನಿಂದ ಅಮಾನ್ಯ ಪ್ರತಿಕ್ರಿಯೆ ಬಂದಿದೆ (${res.status}).`,
    });
  }

  if (!res.ok || data.ok === false) {
    throw new SarvamClientError({
      errorCode: typeof data.errorCode === 'string' ? data.errorCode : 'HTTP_ERROR',
      messageEn: typeof data.messageEn === 'string' ? data.messageEn : `Request failed (${res.status})`,
      messageKn: typeof data.messageKn === 'string' ? data.messageKn : `ವಿನಂತಿ ವಿಫಲವಾಗಿದೆ (${res.status})`,
    });
  }

  return data as T;
}

export async function transcribeVoiceClip(
  audioBlob: Blob,
  languageCode: 'kn-IN' | 'en-IN' | 'unknown' = 'kn-IN'
): Promise<{ transcript: string; languageCode: string; latencyMs: number }> {
  const formData = new FormData();
  const baseMime = audioBlob.type.split(';')[0].trim().toLowerCase();
  const ext = baseMime.includes('wav')
    ? 'wav'
    : baseMime.includes('mp4')
      ? 'm4a'
      : baseMime.includes('ogg')
        ? 'ogg'
        : 'webm';
  const normalizedBlob = new Blob([audioBlob], { type: baseMime || 'audio/webm' });
  formData.append('audio', normalizedBlob, `voice.${ext}`);
  formData.append('language_code', languageCode);

  const res = await fetch('/api/sarvam/stt', {
    method: 'POST',
    body: formData,
  });

  return parseApiResponse(res);
}

export async function sendSarvamChat(params: {
  message: string;
  language: Language;
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
  draft: BookingDraftState;
  departments: Department[];
  doctors: Doctor[];
  slots: AvailabilitySlot[];
  userAppointments: Appointment[];
  tts?: {
    enabled: boolean;
    languageCode: 'kn-IN' | 'en-IN';
    speaker?: string;
    pace?: number;
  };
}): Promise<SarvamChatApiResponse> {
  const openOnly = params.slots.filter((s) => !s.isBooked && !s.isBlocked);
  const prioritized = params.draft.departmentId
    ? [
        ...openOnly.filter((s) => s.departmentId === params.draft.departmentId),
        ...openOnly.filter((s) => s.departmentId !== params.draft.departmentId),
      ]
    : openOnly;

  const res = await fetch('/api/sarvam/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: params.message,
      language: params.language,
      history: params.history,
      draft: params.draft,
      tts: params.tts,
      catalog: {
        departments: params.departments.map((d) => ({
          departmentId: d.departmentId,
          nameEn: d.nameEn,
          nameKn: d.nameKn,
          keywords: d.keywords,
          isActive: d.isActive,
        })),
        doctors: params.doctors.map((doc) => ({
          doctorId: doc.doctorId,
          nameEn: doc.nameEn,
          nameKn: doc.nameKn,
          departmentId: doc.departmentId,
          consultationFee: doc.consultationFee,
          isAvailable: doc.isAvailable,
        })),
        availableSlots: prioritized.slice(0, 150).map((s) => ({
          slotId: s.slotId,
          doctorId: s.doctorId,
          departmentId: s.departmentId,
          date: s.date,
          time: s.time,
          period: s.period,
          isBooked: s.isBooked,
          isBlocked: s.isBlocked,
          bookedByUid: s.bookedByUid,
          appointmentId: s.appointmentId,
        })),
        userAppointments: params.userAppointments.map((a) => ({
          appointmentId: a.appointmentId,
          bookingCode: a.bookingCode,
          departmentId: a.departmentId,
          departmentNameEn: a.departmentNameEn,
          departmentNameKn: a.departmentNameKn,
          doctorId: a.doctorId,
          doctorNameEn: a.doctorNameEn,
          doctorNameKn: a.doctorNameKn,
          date: a.date,
          time: a.time,
          status: a.status,
        })),
      },
    }),
  });

  return parseApiResponse(res);
}

export async function synthesizeSarvamSpeech(params: {
  text: string;
  languageCode: 'kn-IN' | 'en-IN';
  speaker?: string;
  pace?: number;
}): Promise<{ audioBase64: string; audioMimeType?: string; speaker: string; latencyMs: number }> {
  const res = await fetch('/api/sarvam/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseApiResponse(res);
}

export async function translateWithMayura(params: {
  input: string;
  sourceLanguageCode: 'kn-IN' | 'en-IN' | 'auto';
  targetLanguageCode: 'kn-IN' | 'en-IN';
}): Promise<{ translatedText: string; latencyMs: number }> {
  const res = await fetch('/api/sarvam/translate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseApiResponse(res);
}

export function base64WavToObjectUrl(base64: string, mimeType = 'audio/mpeg'): string {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType });
  return URL.createObjectURL(blob);
}

export type Language = 'kn' | 'en';

export type BookingIntent =
  | 'book'
  | 'check_availability'
  | 'reschedule'
  | 'cancel'
  | 'help'
  | 'emergency';

export type SlotPeriod = 'morning' | 'afternoon' | 'evening';

export type AppointmentStatus = 'confirmed' | 'completed' | 'cancelled';

export type BookingSource = 'voice' | 'manual';

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  phone?: string;
  preferredLanguage: Language;
  role: 'patient';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Department {
  departmentId: string;
  nameEn: string;
  nameKn: string;
  descriptionEn: string;
  descriptionKn: string;
  keywords: string[];
  isActive: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Doctor {
  doctorId: string;
  nameEn: string;
  nameKn: string;
  departmentId: string;
  qualification: string;
  experienceYears: number;
  consultationFee: number;
  languages: string[];
  availableDates: string[];
  availableTimeSlots: string[];
  isAvailable: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AvailabilitySlot {
  slotId: string;
  doctorId: string;
  departmentId: string;
  date: string; // YYYY-MM-DD in Asia/Kolkata
  time: string; // HH:MM 24h
  period: SlotPeriod;
  isBooked: boolean;
  isBlocked: boolean;
  bookedByUid: string;
  appointmentId: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Appointment {
  appointmentId: string;
  bookingCode: string;
  patientUid: string;
  patientName: string;
  patientPhone: string;
  departmentId: string;
  departmentNameEn: string;
  departmentNameKn: string;
  doctorId: string;
  doctorNameEn: string;
  doctorNameKn: string;
  slotId: string;
  date: string;
  time: string;
  consultationFee: number;
  status: AppointmentStatus;
  bookingSource: BookingSource;
  notes: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AppNotification {
  notificationId: string;
  userId: string;
  appointmentId: string;
  titleEn: string;
  titleKn: string;
  messageEn: string;
  messageKn: string;
  type: 'booked' | 'rescheduled' | 'cancelled' | 'reminder';
  isRead: boolean;
  createdAt?: unknown;
}

export interface AuditLog {
  logId: string;
  actorUid: string;
  action:
    | 'appointment_created'
    | 'appointment_rescheduled'
    | 'appointment_cancelled'
    | 'appointment_completed'
    | 'doctor_updated'
    | 'department_updated'
    | 'slot_updated'
    | 'seed_initialized';
  targetCollection: string;
  targetId: string;
  summary: string;
  createdAt?: unknown;
}

export interface BookingDraftState {
  intent: BookingIntent;
  departmentId: string | null;
  doctorId: string | null;
  date: string | null;
  preferredPeriod: SlotPeriod | null;
  time: string | null;
  slotId: string | null;
  patientName: string | null;
  patientPhone: string | null;
  targetAppointmentId: string | null;
  confirmationStatus: 'collecting' | 'awaiting_confirmation' | 'ready_to_execute' | 'completed';
}

export interface AssistantActionSuggestion {
  type: 'none' | 'confirm_booking' | 'confirm_cancel' | 'confirm_reschedule';
  slotId?: string;
  doctorId?: string;
  departmentId?: string;
  date?: string;
  time?: string;
  patientName?: string;
  targetAppointmentId?: string;
}

export interface SarvamChatApiResponse {
  replyKn: string;
  replyEn: string;
  intent: BookingIntent;
  draft: BookingDraftState;
  suggestedSlots: AvailabilitySlot[];
  action: AssistantActionSuggestion;
  emergencyDetected: boolean;
  model: string;
  latencyMs: number;
  audioBase64?: string;
  audioMimeType?: string;
  ttsSpeaker?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  translatedText?: string;
  detectedLanguage?: Language;
  suggestedSlots?: AvailabilitySlot[];
  action?: AssistantActionSuggestion;
  timestamp: string;
}

export interface DiagnosticTestResult {
  testId: string;
  name: string;
  status: 'pass' | 'fail' | 'skipped';
  latencyMs: number;
  model: string;
  details: string;
  errorCode?: string;
}

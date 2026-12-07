import { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  CheckCircle2,
  Edit3,
  Languages,
  Mic,
  Pause,
  PhoneOff,
  Play,
  RotateCcw,
  Send,
  ShieldAlert,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { t } from '../lib/i18n';
import {
  bookAppointmentTransaction,
  cancelAppointmentTransaction,
  rescheduleAppointmentTransaction,
} from '../lib/hospitalService';
import { formatDateDisplay, formatTimeDisplay } from '../lib/kannadaDateParser';
import {
  base64WavToObjectUrl,
  SarvamClientError,
  sendSarvamChat,
  synthesizeSarvamSpeech,
  transcribeVoiceClip,
  translateWithMayura,
} from '../lib/sarvamAudio';
import type {
  Appointment,
  AvailabilitySlot,
  BookingDraftState,
  ChatMessage,
  Department,
  Doctor,
  Language,
} from '../types/hospital';

interface VoiceAssistantPageProps {
  lang: Language;
  user: User | null;
  departments: Department[];
  doctors: Doctor[];
  slots: AvailabilitySlot[];
  userAppointments: Appointment[];
  onSignIn: () => Promise<void>;
  onBookingCompleted: () => Promise<void>;
  onNavigateManual: () => void;
}

const INITIAL_DRAFT: BookingDraftState = {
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

const WELCOME_MSG: ChatMessage = {
  id: 'welcome_1',
  role: 'assistant',
  text: 'ನಮಸ್ಕಾರ! ಆರೋಗ್ಯ ಸಹಾಯಕಕ್ಕೆ ಸ್ವಾಗತ. ನಾನು ನಿಮಗೆ ಹೇಗೆ ಸಹಾಯ ಮಾಡಲಿ?',
  translatedText: 'Namaskara! Welcome to Arogya Sahayaka. How may I help you today?',
  timestamp: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
};

const SUGGESTED_PROMPTS = [
  {
    kn: 'ನನಗೆ ನಾಳೆ ಕಣ್ಣಿನ ವೈದ್ಯರ ಅಪಾಯಿಂಟ್ಮೆಂಟ್ ಬೇಕು.',
    en: 'I need an eye doctor appointment tomorrow.',
  },
  {
    kn: 'ನಾಳೆ ಬೆಳಿಗ್ಗೆ ಹೃದ್ರೋಗ ವೈದ್ಯರು ಲಭ್ಯವಿದ್ದಾರೆಯೇ?',
    en: 'Are cardiology doctors available tomorrow morning?',
  },
  {
    kn: 'ನಾಡಿದ್ದು ಸಂಜೆ ದಂತ ವೈದ್ಯರ ಸಮಯ ತಿಳಿಸಿ.',
    en: 'Show dentist slots for day after tomorrow evening.',
  },
  {
    kn: 'ಮುಂದಿನ ಸೋಮವಾರ ಸಾಮಾನ್ಯ ವೈದ್ಯರನ್ನು ಭೇಟಿಯಾಗಬೇಕು.',
    en: 'I want to see a General Medicine doctor next Monday.',
  },
];

export function VoiceAssistantPage({
  lang,
  user,
  departments,
  doctors,
  slots,
  userAppointments,
  onSignIn,
  onBookingCompleted,
  onNavigateManual,
}: VoiceAssistantPageProps) {
  const copy = t(lang);
  const [messages, setMessages] = useState<ChatMessage[]>([WELCOME_MSG]);
  const [draft, setDraft] = useState<BookingDraftState>(INITIAL_DRAFT);
  const [inputText, setInputText] = useState('');
  const [voicePhase, setVoicePhase] = useState<'idle' | 'listening' | 'transcribing' | 'thinking' | 'speaking'>('idle');
  const [liveCallActive, setLiveCallActive] = useState(false);
  const [handsFreeMode, setHandsFreeMode] = useState(true);
  const [errorBanner, setErrorBanner] = useState<{ en: string; kn: string } | null>(null);
  const [autoPlay, setAutoPlay] = useState(true);
  const [isMuted, setIsMuted] = useState(false);
  const [speaker, setSpeaker] = useState<'chaitra_kn_conversation' | 'chetan_kn_conversation'>('chaitra_kn_conversation');
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [waveformBars, setWaveformBars] = useState<number[]>(Array(16).fill(0.25));
  const [bookingBusy, setBookingBusy] = useState(false);
  const [bookedReceipt, setBookedReceipt] = useState<Appointment | null>(null);
  const [pendingAuthAction, setPendingAuthAction] = useState<(() => Promise<void>) | null>(null);

  // Audio playback state
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Refs to prevent stale closures in hands-free voice loops
  const messagesRef = useRef<ChatMessage[]>(messages);
  const draftRef = useRef<BookingDraftState>(draft);
  const liveCallRef = useRef<boolean>(liveCallActive);
  const handsFreeRef = useRef<boolean>(handsFreeMode);
  const autoPlayRef = useRef<boolean>(autoPlay);
  const isMutedRef = useRef<boolean>(isMuted);
  const voicePhaseRef = useRef(voicePhase);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);
  useEffect(() => {
    liveCallRef.current = liveCallActive;
  }, [liveCallActive]);
  useEffect(() => {
    handsFreeRef.current = handsFreeMode;
  }, [handsFreeMode]);
  useEffect(() => {
    autoPlayRef.current = autoPlay;
  }, [autoPlay]);
  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);
  useEffect(() => {
    voicePhaseRef.current = voicePhase;
  }, [voicePhase]);

  // MediaRecorder & persistent live-call audio refs
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const analyserRafRef = useRef<number | null>(null);
  const bargeInRafRef = useRef<number | null>(null);
  const recordingTimerRef = useRef<number | null>(null);
  const [liveEnergy, setLiveEnergy] = useState(0);
  const chatListRef = useRef<HTMLDivElement | null>(null);
  const prevMsgCountRef = useRef<number>(messages.length);
  const turnIdRef = useRef<number>(0);

  useEffect(() => {
    // Scroll ONLY the internal chat list when a new message arrives — never jump the outer browser window!
    if (messages.length > prevMsgCountRef.current && chatListRef.current) {
      chatListRef.current.scrollTo({
        top: chatListRef.current.scrollHeight,
        behavior: 'smooth',
      });
    }
    prevMsgCountRef.current = messages.length;
  }, [messages.length]);

  useEffect(() => {
    // Pre-warm microphone stream silently if permission was already granted so mic starts instantaneously
    let cancelled = false;
    if (navigator.permissions && navigator.permissions.query) {
      navigator.permissions
        .query({ name: 'microphone' as PermissionName })
        .then((status) => {
          if (!cancelled && status.state === 'granted') {
            void ensureVoiceSessionStream().catch(() => undefined);
          }
        })
        .catch(() => undefined);
    }

    return () => {
      cancelled = true;
      liveCallRef.current = false;
      turnIdRef.current += 1;
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
      if (analyserRafRef.current) cancelAnimationFrame(analyserRafRef.current);
      if (bargeInRafRef.current) cancelAnimationFrame(bargeInRafRef.current);
      if (recordingTimerRef.current) window.clearTimeout(recordingTimerRef.current);
      if (mediaRecorderRef.current?.state === 'recording') {
        mediaRecorderRef.current.onstop = null;
        mediaRecorderRef.current.stop();
      }
      mediaStreamRef.current?.getTracks().forEach((tr) => tr.stop());
      mediaStreamRef.current = null;
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        void audioCtxRef.current.close().catch(() => undefined);
      }
      audioCtxRef.current = null;
      analyserRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (user && pendingAuthAction) {
      const fn = pendingAuthAction;
      setPendingAuthAction(null);
      void fn();
    }
  }, [user, pendingAuthAction]);

  const stopBargeInMonitor = () => {
    if (bargeInRafRef.current) {
      cancelAnimationFrame(bargeInRafRef.current);
      bargeInRafRef.current = null;
    }
  };

  const stopAiSpeechAndListen = () => {
    stopBargeInMonitor();
    if (audioRef.current) {
      audioRef.current.onended = null;
      audioRef.current.pause();
      setIsPlayingAudio(false);
    }
    if (liveCallRef.current && handsFreeRef.current) {
      void startListeningTurn();
    } else {
      setVoicePhase('idle');
    }
  };

  const startBargeInMonitor = (myTurnId: number) => {
    stopBargeInMonitor();
    const analyser = analyserRef.current;
    if (!analyser || !liveCallRef.current || !handsFreeRef.current) return;

    const timeData = new Uint8Array(analyser.fftSize);
    const freqData = new Uint8Array(analyser.frequencyBinCount);
    const startedAt = Date.now();
    let baselineSum = 0;
    let baselineCount = 0;
    let loudStreak = 0;
    let quietStreak = 0;

    const tick = () => {
      if (
        !liveCallRef.current ||
        !handsFreeRef.current ||
        myTurnId !== turnIdRef.current ||
        voicePhaseRef.current !== 'speaking'
      ) {
        stopBargeInMonitor();
        return;
      }

      analyser.getByteFrequencyData(freqData);
      const phase = Date.now() / 160;
      const bars = Array.from({ length: 16 }, (_, idx) => {
        const micVal = (freqData[idx + 2] ?? 20) / 140;
        const speechWave = 0.42 + 0.38 * Math.abs(Math.sin(phase + idx * 0.55));
        return Math.max(0.28, Math.min(1, Math.max(micVal, speechWave)));
      });
      setWaveformBars(bars);

      analyser.getByteTimeDomainData(timeData);
      let sumSq = 0;
      for (let i = 0; i < timeData.length; i++) {
        const norm = (timeData[i] - 128) / 128;
        sumSq += norm * norm;
      }
      const rms = Math.sqrt(sumSq / timeData.length);
      setLiveEnergy(Math.min(1, Math.max(0.25, rms * 8)));
      const elapsed = Date.now() - startedAt;

      if (elapsed < 380) {
        baselineSum += rms;
        baselineCount += 1;
      } else {
        const avgBleed = baselineCount > 0 ? baselineSum / baselineCount : 0.02;
        const threshold = Math.min(0.12, Math.max(0.048, avgBleed * 1.9));
        if (rms > threshold) {
          loudStreak += 1;
          quietStreak = 0;
          if (loudStreak >= 6) {
            // User raised their voice -> stop AI speech immediately and listen
            stopAiSpeechAndListen();
            return;
          }
        } else {
          quietStreak += 1;
          if (quietStreak >= 3) {
            loudStreak = 0;
          }
        }
      }

      bargeInRafRef.current = requestAnimationFrame(tick);
    };

    bargeInRafRef.current = requestAnimationFrame(tick);
  };

  const stopAllVoiceActivity = () => {
    liveCallRef.current = false;
    setLiveCallActive(false);
    turnIdRef.current += 1;
    stopBargeInMonitor();
    if (recordingTimerRef.current) {
      window.clearTimeout(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    if (analyserRafRef.current) {
      cancelAnimationFrame(analyserRafRef.current);
      analyserRafRef.current = null;
    }
    if (mediaRecorderRef.current?.state === 'recording') {
      mediaRecorderRef.current.onstop = null;
      mediaRecorderRef.current.stop();
    }
    mediaStreamRef.current?.getTracks().forEach((tr) => tr.stop());
    mediaStreamRef.current = null;
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      void audioCtxRef.current.close().catch(() => undefined);
    }
    audioCtxRef.current = null;
    analyserRef.current = null;
    if (audioRef.current) {
      audioRef.current.onended = null;
      audioRef.current.pause();
      setIsPlayingAudio(false);
    }
    setWaveformBars(Array(16).fill(0.25));
    setLiveEnergy(0);
    voicePhaseRef.current = 'idle';
    setVoicePhase('idle');
  };

  const playListeningTone = () => {
    const ctx = audioCtxRef.current;
    if (!ctx || ctx.state !== 'running' || isMutedRef.current) return;
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.07);
      gain.gain.setValueAtTime(0.04, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.09);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.09);
    } catch {
      // Ignore tone errors
    }
  };

  const playKannadaResponse = async (
    text: string,
    targetLang: 'kn-IN' | 'en-IN' = 'kn-IN',
    resumeListeningAfter = false,
    myTurnId = turnIdRef.current,
    precomputedAudio?: { audioBase64: string; mimeType?: string }
  ) => {
    if (isMutedRef.current) {
      if (resumeListeningAfter && liveCallRef.current && handsFreeRef.current) {
        void startListeningTurn();
      } else {
        voicePhaseRef.current = 'idle';
        setVoicePhase('idle');
      }
      return;
    }
    voicePhaseRef.current = 'speaking';
    setVoicePhase('speaking');
    try {
      let audioBase64 = precomputedAudio?.audioBase64;
      let mimeType = precomputedAudio?.mimeType || 'audio/mpeg';
      if (!audioBase64) {
        const tts = await synthesizeSarvamSpeech({
          text,
          languageCode: targetLang,
          speaker: targetLang === 'kn-IN' ? speaker : 'simran_en_customer',
          pace: 1.05,
        });
        audioBase64 = tts.audioBase64;
        mimeType = tts.audioMimeType || 'audio/mpeg';
      }
      if (myTurnId !== turnIdRef.current) return;
      const url = base64WavToObjectUrl(audioBase64, mimeType);
      if (audioUrlRef.current) {
        URL.revokeObjectURL(audioUrlRef.current);
      }
      audioUrlRef.current = url;
      setAudioUrl(url);
      if (audioRef.current) {
        audioRef.current.src = url;
        audioRef.current.onended = () => {
          stopBargeInMonitor();
          setIsPlayingAudio(false);
          if (myTurnId !== turnIdRef.current) return;
          if (resumeListeningAfter && liveCallRef.current && handsFreeRef.current) {
            void startListeningTurn();
          } else {
            setVoicePhase('idle');
          }
        };
        try {
          await audioRef.current.play();
          if (myTurnId !== turnIdRef.current) {
            audioRef.current.pause();
            return;
          }
          setIsPlayingAudio(true);
          if (resumeListeningAfter && liveCallRef.current && handsFreeRef.current) {
            startBargeInMonitor(myTurnId);
          }
        } catch {
          stopBargeInMonitor();
          setIsPlayingAudio(false);
          if (resumeListeningAfter && liveCallRef.current && handsFreeRef.current) {
            void startListeningTurn();
          } else {
            setVoicePhase('idle');
          }
        }
      } else if (resumeListeningAfter && liveCallRef.current && handsFreeRef.current) {
        void startListeningTurn();
      } else {
        setVoicePhase('idle');
      }
    } catch (err) {
      stopBargeInMonitor();
      if (err instanceof SarvamClientError) {
        setErrorBanner({ en: err.message, kn: err.messageKn });
      }
      if (resumeListeningAfter && liveCallRef.current && handsFreeRef.current) {
        void startListeningTurn();
      } else {
        setVoicePhase('idle');
      }
    }
  };

  const togglePlayPause = () => {
    if (!audioRef.current || !audioUrl) return;
    if (isPlayingAudio) {
      audioRef.current.pause();
      setIsPlayingAudio(false);
      setVoicePhase('idle');
    } else {
      void audioRef.current.play();
      setIsPlayingAudio(true);
      setVoicePhase('speaking');
    }
  };

  const replayAudio = () => {
    if (!audioRef.current || !audioUrl) return;
    audioRef.current.currentTime = 0;
    void audioRef.current.play();
    setIsPlayingAudio(true);
    setVoicePhase('speaking');
  };

  type SarvamChatApiResponseAction = {
    type: 'none' | 'confirm_booking' | 'confirm_cancel' | 'confirm_reschedule';
    slotId?: string;
    doctorId?: string;
    departmentId?: string;
    date?: string;
    time?: string;
    patientName?: string;
    targetAppointmentId?: string;
  };

  const executeValidatedAction = async (
    action: SarvamChatApiResponseAction,
    currentDraft: BookingDraftState
  ) => {
    if (action.type === 'none') return;

    const runAction = async () => {
      const currentUser = user;
      if (!currentUser) return;
      setBookingBusy(true);
      try {
        if (action.type === 'confirm_booking' && action.slotId && action.doctorId && action.departmentId) {
          const dept = departments.find((d) => d.departmentId === action.departmentId);
          const docObj = doctors.find((d) => d.doctorId === action.doctorId);
          if (!dept || !docObj) throw new Error('Doctor or department not found.');

          const created = await bookAppointmentTransaction({
            patientUid: currentUser.uid,
            patientName: action.patientName || currentDraft.patientName || currentUser.displayName || 'Patient',
            patientPhone: currentDraft.patientPhone || '',
            department: dept,
            doctor: docObj,
            slotId: action.slotId,
            bookingSource: 'voice',
            notes: 'Booked via Kannada AI Voice Assistant',
          });
          setBookedReceipt(created);
          setDraft({ ...currentDraft, confirmationStatus: 'completed' });
          liveCallRef.current = false;
          setLiveCallActive(false);
          await onBookingCompleted();

          const confirmKn = `ನಿಮ್ಮ ಅಪಾಯಿಂಟ್ಮೆಂಟ್ ಯಶಸ್ವಿಯಾಗಿ ಬುಕ್ ಆಗಿದೆ! ಬುಕಿಂಗ್ ಕೋಡ್: ${created.bookingCode}. ${docObj.nameKn}, ${formatDateDisplay(created.date, 'kn')} ${formatTimeDisplay(created.time, 'kn')}ಕ್ಕೆ.`;
          const confirmEn = `Your appointment is confirmed! Booking code: ${created.bookingCode} with ${docObj.nameEn} on ${formatDateDisplay(created.date, 'en')} at ${formatTimeDisplay(created.time, 'en')}.`;
          setMessages((prev) => [
            ...prev,
            {
              id: `booked_${Date.now()}`,
              role: 'assistant',
              text: confirmKn,
              translatedText: confirmEn,
              timestamp: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
            },
          ]);
          if (autoPlayRef.current && !isMutedRef.current) {
            await playKannadaResponse(confirmKn, 'kn-IN', false);
          }
        } else if (action.type === 'confirm_cancel' && action.targetAppointmentId) {
          const appt = userAppointments.find((a) => a.appointmentId === action.targetAppointmentId);
          if (!appt) throw new Error('Appointment not found.');
          await cancelAppointmentTransaction(currentUser.uid, appt);
          await onBookingCompleted();
          const msgKn = `${appt.bookingCode} ಅಪಾಯಿಂಟ್ಮೆಂಟ್ ಯಶಸ್ವಿಯಾಗಿ ರದ್ದುಗೊಂಡಿದೆ.`;
          setMessages((prev) => [
            ...prev,
            {
              id: `cancel_${Date.now()}`,
              role: 'assistant',
              text: msgKn,
              translatedText: `Appointment ${appt.bookingCode} has been cancelled.`,
              timestamp: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
            },
          ]);
          if (autoPlayRef.current && !isMutedRef.current) {
            await playKannadaResponse(msgKn, 'kn-IN', false);
          }
        } else if (action.type === 'confirm_reschedule' && action.targetAppointmentId && action.slotId) {
          const appt = userAppointments.find((a) => a.appointmentId === action.targetAppointmentId);
          const newSlot = slots.find((s) => s.slotId === action.slotId);
          if (!appt || !newSlot) throw new Error('Appointment or new slot not found.');
          await rescheduleAppointmentTransaction(currentUser.uid, appt, newSlot);
          await onBookingCompleted();
          const msgKn = `ನಿಮ್ಮ ಅಪಾಯಿಂಟ್ಮೆಂಟ್ ಹೊಸ ಸಮಯಕ್ಕೆ (${formatDateDisplay(newSlot.date, 'kn')} ${formatTimeDisplay(newSlot.time, 'kn')}) ಬದಲಾಗಿದೆ.`;
          setMessages((prev) => [
            ...prev,
            {
              id: `resched_${Date.now()}`,
              role: 'assistant',
              text: msgKn,
              translatedText: `Appointment rescheduled to ${formatDateDisplay(newSlot.date, 'en')} at ${formatTimeDisplay(newSlot.time, 'en')}.`,
              timestamp: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
            },
          ]);
          if (autoPlayRef.current && !isMutedRef.current) {
            await playKannadaResponse(msgKn, 'kn-IN', false);
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Booking failed';
        const friendlyKn =
          msg === 'SLOT_ALREADY_BOOKED'
            ? 'ಕ್ಷಮಿಸಿ, ಈ ಸಮಯವನ್ನು ಈಗಾಗಲೇ ಬೇರೊಬ್ಬರು ಬುಕ್ ಮಾಡಿದ್ದಾರೆ. ದಯವಿಟ್ಟು ಬೇರೆ ಸಮಯ ಆಯ್ಕೆಮಾಡಿ.'
            : msg === 'DUPLICATE_BOOKING'
              ? 'ನೀವು ಈಗಾಗಲೇ ಇದೇ ದಿನಾಂಕಕ್ಕೆ ಈ ವೈದ್ಯರ ಅಪಾಯಿಂಟ್ಮೆಂಟ್ ಹೊಂದಿದ್ದೀರಿ.'
              : 'ಬುಕಿಂಗ್ ಪೂರ್ಣಗೊಳಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.';
        setErrorBanner({ en: msg, kn: friendlyKn });
      } finally {
        setBookingBusy(false);
      }
    };

    if (!user) {
      liveCallRef.current = false;
      setLiveCallActive(false);
      setPendingAuthAction(() => runAction);
      setErrorBanner({
        kn: 'ಬುಕಿಂಗ್ ಖಚಿತಪಡಿಸಲು ದಯವಿಟ್ಟು Google ಮೂಲಕ ಸೈನ್ ಇನ್ ಮಾಡಿ.',
        en: 'Please sign in with Google to save your confirmed appointment.',
      });
      return;
    }

    await runAction();
  };

  const handleSendMessage = async (textToSend: string, fromVoiceTurn = false) => {
    const trimmed = textToSend.trim();
    if (!trimmed) return;
    setErrorBanner(null);
    setInputText('');

    const userMsg: ChatMessage = {
      id: `user_${Date.now()}`,
      role: 'user',
      text: trimmed,
      timestamp: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
    };
    const nextMessages = [...messagesRef.current, userMsg];
    messagesRef.current = nextMessages;
    setMessages(nextMessages);
    const myTurnId = ++turnIdRef.current;
    voicePhaseRef.current = 'thinking';
    setVoicePhase('thinking');

    try {
      const wantsAudio = autoPlayRef.current && !isMutedRef.current;
      const targetTtsLang: 'kn-IN' | 'en-IN' = lang === 'kn' ? 'kn-IN' : 'en-IN';
      const response = await sendSarvamChat({
        message: trimmed,
        language: lang,
        history: nextMessages.slice(-8).map((m) => ({ role: m.role, text: m.text })),
        draft: draftRef.current,
        departments,
        doctors,
        slots,
        userAppointments,
        tts: wantsAudio
          ? {
              enabled: true,
              languageCode: targetTtsLang,
              speaker: lang === 'kn' ? speaker : 'simran_en_customer',
              pace: 1.05,
            }
          : undefined,
      });

      if (myTurnId !== turnIdRef.current) return;

      draftRef.current = response.draft;
      setDraft(response.draft);

      const replyText = lang === 'kn' ? response.replyKn : response.replyEn;
      const assistantMsg: ChatMessage = {
        id: `asst_${Date.now()}`,
        role: 'assistant',
        text: response.replyKn,
        translatedText: response.replyEn,
        suggestedSlots: response.suggestedSlots,
        action: response.action,
        timestamp: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
      };
      const updatedMsgs = [...messagesRef.current, assistantMsg];
      messagesRef.current = updatedMsgs;
      setMessages(updatedMsgs);

      if (response.action.type !== 'none') {
        await executeValidatedAction(response.action, response.draft);
      } else if (wantsAudio) {
        await playKannadaResponse(
          replyText,
          targetTtsLang,
          liveCallRef.current && handsFreeRef.current,
          myTurnId,
          response.audioBase64
            ? { audioBase64: response.audioBase64, mimeType: response.audioMimeType }
            : undefined
        );
      } else if (liveCallRef.current && handsFreeRef.current) {
        void startListeningTurn();
      } else {
        voicePhaseRef.current = 'idle';
        setVoicePhase('idle');
      }
    } catch (err) {
      setVoicePhase('idle');
      liveCallRef.current = false;
      setLiveCallActive(false);
      if (err instanceof SarvamClientError) {
        setErrorBanner({ en: err.message, kn: err.messageKn });
      } else {
        setErrorBanner({
          en: 'Failed to reach AI Assistant. You can use Manual Booking anytime.',
          kn: 'AI ಸಹಾಯಕವನ್ನು ಸಂಪರ್ಕಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಮ್ಯಾನುಯಲ್ ಬುಕಿಂಗ್ ಬಳಸಿ.',
        });
      }
    }
  };

  const ensureVoiceSessionStream = async (): Promise<{ stream: MediaStream; analyser: AnalyserNode }> => {
    const existingStream = mediaStreamRef.current;
    const hasLiveTrack = Boolean(existingStream?.getAudioTracks().some((t) => t.readyState === 'live'));
    if (hasLiveTrack && existingStream && audioCtxRef.current && analyserRef.current) {
      if (audioCtxRef.current.state === 'suspended') {
        await audioCtxRef.current.resume().catch(() => undefined);
      }
      return { stream: existingStream, analyser: analyserRef.current };
    }

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    mediaStreamRef.current = stream;

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const audioCtx = new AudioCtx();
    if (audioCtx.state === 'suspended') {
      await audioCtx.resume().catch(() => undefined);
    }
    const source = audioCtx.createMediaStreamSource(stream);
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 256;
    source.connect(analyser);

    audioCtxRef.current = audioCtx;
    analyserRef.current = analyser;
    return { stream, analyser };
  };

  const startListeningTurn = async () => {
    setErrorBanner(null);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setErrorBanner({
        en: 'Microphone recording is not supported in this browser.',
        kn: 'ಈ ಬ್ರೌಸರ್‌ನಲ್ಲಿ ಮೈಕ್ರೊಫೋನ್ ರೆಕಾರ್ಡಿಂಗ್ ಬೆಂಬಲಿತವಾಗಿಲ್ಲ.',
      });
      return;
    }

    try {
      voicePhaseRef.current = 'listening';
      setVoicePhase('listening');
      const { stream, analyser } = await ensureVoiceSessionStream();
      if (!liveCallRef.current) return;
      playListeningTone();

      const freqData = new Uint8Array(analyser.frequencyBinCount);
      const timeData = new Uint8Array(analyser.fftSize);

      let speechDetected = false;
      let speechStartTime = 0;
      let lastLoudTime = Date.now();
      let recycleSilentChunk = false;
      const turnStartTime = Date.now();

      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];

      const monitorAudio = () => {
        if (recorder.state !== 'recording' || !liveCallRef.current) return;

        analyser.getByteFrequencyData(freqData);
        const bars = Array.from({ length: 16 }, (_, idx) => {
          const v = freqData[idx + 2] ?? 20;
          return Math.max(0.22, Math.min(1, Math.pow(v / 130, 0.8)));
        });
        setWaveformBars(bars);

        // Compute RMS volume for Voice Activity Detection (VAD)
        analyser.getByteTimeDomainData(timeData);
        let sumSq = 0;
        for (let i = 0; i < timeData.length; i++) {
          const norm = (timeData[i] - 128) / 128;
          sumSq += norm * norm;
        }
        const rms = Math.sqrt(sumSq / timeData.length);
        setLiveEnergy(Math.min(1, rms * 10));
        const now = Date.now();

        if (rms > 0.020) {
          if (!speechDetected) {
            speechDetected = true;
            speechStartTime = now;
          }
          lastLoudTime = now;
        } else if (
          handsFreeRef.current &&
          speechDetected &&
          now - speechStartTime > 260 &&
          now - lastLoudTime > 650
        ) {
          // User paused after speaking -> send immediately
          if (recorder.state === 'recording') {
            recorder.stop();
            return;
          }
        } else if (handsFreeRef.current && !speechDetected && now - turnStartTime > 14000) {
          // Silently recycle buffer on long quiet pause without ending the live conversation
          recycleSilentChunk = true;
          if (recorder.state === 'recording') {
            recorder.stop();
            return;
          }
        }

        analyserRafRef.current = requestAnimationFrame(monitorAudio);
      };

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        if (analyserRafRef.current) cancelAnimationFrame(analyserRafRef.current);
        if (recordingTimerRef.current) {
          window.clearTimeout(recordingTimerRef.current);
          recordingTimerRef.current = null;
        }
        setWaveformBars(Array(16).fill(0.25));

        if (!liveCallRef.current) {
          return;
        }

        if (recycleSilentChunk || !speechDetected) {
          if (liveCallRef.current && handsFreeRef.current) {
            void startListeningTurn();
          } else {
            voicePhaseRef.current = 'idle';
            setVoicePhase('idle');
          }
          return;
        }

        const audioBlob = new Blob(audioChunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });

        if (audioBlob.size < 300) {
          if (liveCallRef.current && handsFreeRef.current) {
            void startListeningTurn();
          } else {
            voicePhaseRef.current = 'idle';
            setVoicePhase('idle');
          }
          return;
        }

        voicePhaseRef.current = 'transcribing';
        setVoicePhase('transcribing');
        try {
          const stt = await transcribeVoiceClip(audioBlob, 'kn-IN');
          await handleSendMessage(stt.transcript, true);
        } catch (err) {
          if (
            err instanceof SarvamClientError &&
            err.errorCode === 'EMPTY_TRANSCRIPT' &&
            liveCallRef.current &&
            handsFreeRef.current
          ) {
            // Softly keep listening if silence/noise produced empty transcript
            void startListeningTurn();
            return;
          }
          voicePhaseRef.current = 'idle';
          setVoicePhase('idle');
          liveCallRef.current = false;
          setLiveCallActive(false);
          if (err instanceof SarvamClientError) {
            setErrorBanner({ en: err.message, kn: err.messageKn });
          } else {
            setErrorBanner({
              en: 'Speech-to-text failed. Please type your message below.',
              kn: 'ಧ್ವನಿ ಪಠ್ಯ ಪರಿವರ್ತನೆ ವಿಫಲವಾಗಿದೆ. ದಯವಿಟ್ಟು ಕೆಳಗೆ ಟೈಪ್ ಮಾಡಿ.',
            });
          }
        }
      };

      recorder.start();
      voicePhaseRef.current = 'listening';
      setVoicePhase('listening');
      monitorAudio();

      recordingTimerRef.current = window.setTimeout(() => {
        if (mediaRecorderRef.current?.state === 'recording') {
          mediaRecorderRef.current.stop();
        }
      }, 24000);
    } catch {
      stopAllVoiceActivity();
      setErrorBanner({
        en: 'Microphone permission was denied. Please allow microphone access or type your message.',
        kn: 'ಮೈಕ್ರೊಫೋನ್ ಅನುಮತಿ ನಿರಾಕರಿಸಲಾಗಿದೆ. ದಯವಿಟ್ಟು ಅನುಮತಿ ನೀಡಿ ಅಥವಾ ಪಠ್ಯದಲ್ಲಿ ಟೈಪ್ ಮಾಡಿ.',
      });
    }
  };

  const handleMicButtonClick = () => {
    if (voicePhase === 'speaking') {
      // Allow interrupting AI speech to speak immediately
      stopAiSpeechAndListen();
      return;
    }
    if (voicePhase === 'transcribing' || voicePhase === 'thinking') {
      return;
    }
    if (voicePhase === 'listening') {
      if (mediaRecorderRef.current?.state === 'recording') {
        // User manually tapped to send right away
        mediaRecorderRef.current.stop();
      }
      return;
    }
    liveCallRef.current = true;
    setLiveCallActive(true);
    void startListeningTurn();
  };

  const handleTranslateMessage = async (msg: ChatMessage) => {
    try {
      const res = await translateWithMayura({
        input: msg.text,
        sourceLanguageCode: 'auto',
        targetLanguageCode: 'en-IN',
      });
      setMessages((prev) =>
        prev.map((m) => (m.id === msg.id ? { ...m, translatedText: res.translatedText } : m))
      );
    } catch (err) {
      if (err instanceof SarvamClientError) {
        setErrorBanner({ en: err.message, kn: err.messageKn });
      }
    }
  };

  const handleSelectSlotCard = (slot: AvailabilitySlot) => {
    const docObj = doctors.find((d) => d.doctorId === slot.doctorId);
    const updatedDraft: BookingDraftState = {
      ...draft,
      departmentId: slot.departmentId,
      doctorId: slot.doctorId,
      date: slot.date,
      time: slot.time,
      slotId: slot.slotId,
    };
    draftRef.current = updatedDraft;
    setDraft(updatedDraft);
    const promptText =
      lang === 'kn'
        ? `${docObj?.nameKn ?? ''} ಅವರ ${formatDateDisplay(slot.date, 'kn')} ${formatTimeDisplay(slot.time, 'kn')} ಸಮಯವನ್ನು ಆಯ್ಕೆ ಮಾಡಿದ್ದೇನೆ.`
        : `I choose ${docObj?.nameEn ?? 'Doctor'} on ${formatDateDisplay(slot.date, 'en')} at ${formatTimeDisplay(slot.time, 'en')}.`;
    void handleSendMessage(promptText);
  };

  const activeDept = departments.find((d) => d.departmentId === draft.departmentId);
  const activeDoc = doctors.find((d) => d.doctorId === draft.doctorId);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <audio ref={audioRef} className="hidden" />

      {/* Page Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">{copy.assistant.title}</h1>
          <p className="text-slate-600 mt-1">
            {lang === 'kn'
              ? 'ಒಮ್ಮೆ ಮೈಕ್ರೊಫೋನ್ ಒತ್ತಿ ಸಹಜವಾಗಿ ಮಾತನಾಡಿ — ಮಾತು ಮುಗಿಸಿದ ತಕ್ಷಣ AI ತಾನೇ ಉತ್ತರಿಸುತ್ತದೆ'
              : 'Tap the microphone once and speak naturally — AI automatically listens, replies, and continues the conversation'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Kannada voice speaker"
            value={speaker}
            onChange={(e) => setSpeaker(e.target.value as 'chaitra_kn_conversation' | 'chetan_kn_conversation')}
            className="px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm text-slate-800"
          >
            <option value="chaitra_kn_conversation">Chaitra (Kannada Female)</option>
            <option value="chetan_kn_conversation">Chetan (Kannada Male)</option>
          </select>

          <button
            type="button"
            onClick={() => setHandsFreeMode((v) => !v)}
            className={`px-3.5 py-2 rounded-lg text-sm font-medium border cursor-pointer whitespace-nowrap ${
              handsFreeMode
                ? 'bg-teal-50 border-teal-300 text-teal-900'
                : 'bg-white border-slate-300 text-slate-700'
            }`}
          >
            {lang === 'kn' ? 'ನಿರಂತರ ಸಂವಾದ' : 'Hands-Free'}: {handsFreeMode ? 'ON' : 'OFF'}
          </button>

          <button
            type="button"
            onClick={() => setAutoPlay((v) => !v)}
            className={`px-3.5 py-2 rounded-lg text-sm font-medium border cursor-pointer whitespace-nowrap ${
              autoPlay
                ? 'bg-teal-50 border-teal-300 text-teal-900'
                : 'bg-white border-slate-300 text-slate-700'
            }`}
          >
            {copy.assistant.autoPlay}: {autoPlay ? 'ON' : 'OFF'}
          </button>

          <button
            type="button"
            onClick={() => {
              const nextMuted = !isMuted;
              isMutedRef.current = nextMuted;
              setIsMuted(nextMuted);
              if (nextMuted && audioRef.current) {
                audioRef.current.onended = null;
                audioRef.current.pause();
                setIsPlayingAudio(false);
                if (liveCallRef.current && handsFreeRef.current) {
                  void startListeningTurn();
                } else {
                  setVoicePhase('idle');
                }
              }
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-slate-300 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            {isMuted ? <VolumeX className="w-4 h-4 text-rose-600" /> : <Volume2 className="w-4 h-4 text-teal-700" />}
            <span>{isMuted ? 'Muted' : 'Audio On'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              stopAllVoiceActivity();
              messagesRef.current = [WELCOME_MSG];
              draftRef.current = INITIAL_DRAFT;
              setMessages([WELCOME_MSG]);
              setDraft(INITIAL_DRAFT);
              setBookedReceipt(null);
              setErrorBanner(null);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-slate-300 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
            <span>{copy.assistant.clear}</span>
          </button>
        </div>
      </div>

      {/* Microphone Privacy Consent */}
      <div className="p-4 bg-sky-50 border border-sky-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm text-sky-950">
        <span>{copy.assistant.micConsent}</span>
        <button
          type="button"
          onClick={onNavigateManual}
          className="text-sky-800 font-semibold underline underline-offset-2 shrink-0 cursor-pointer text-left"
        >
          {lang === 'kn' ? 'ಮ್ಯಾನುಯಲ್ ಬುಕಿಂಗ್ ಬಳಸಿ →' : 'Switch to Manual Form →'}
        </button>
      </div>

      {/* Error Banner */}
      {errorBanner && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm text-rose-900">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="w-5 h-5 text-rose-700 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold">{errorBanner.kn}</div>
              <div className="text-rose-700">{errorBanner.en}</div>
            </div>
          </div>
          {!user && pendingAuthAction && (
            <button
              type="button"
              onClick={() => void onSignIn()}
              className="px-4 py-2 bg-rose-700 text-white rounded-lg font-semibold hover:bg-rose-800 shrink-0 cursor-pointer"
            >
              {copy.assistant.signInToBook}
            </button>
          )}
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="grid lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col">
          {/* Voice Bar & Lively Waveform */}
          <div className="p-5 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-5">
              <div className="relative flex items-center justify-center shrink-0">
                {voicePhase === 'listening' && (
                  <>
                    <span
                      style={{ transform: `scale(${1.12 + liveEnergy * 0.45})` }}
                      className="absolute inset-0 rounded-full bg-rose-400/25 transition-transform duration-75 pointer-events-none"
                      aria-hidden="true"
                    />
                    <span
                      className="absolute -inset-2 rounded-full border-2 border-rose-400/50 animate-ping pointer-events-none"
                      aria-hidden="true"
                    />
                  </>
                )}
                {voicePhase === 'speaking' && (
                  <span
                    style={{ transform: `scale(${1.12 + liveEnergy * 0.35})` }}
                    className="absolute -inset-1.5 rounded-full bg-teal-400/25 border border-teal-500/40 transition-transform duration-100 pointer-events-none"
                    aria-hidden="true"
                  />
                )}
                {(voicePhase === 'transcribing' || voicePhase === 'thinking') && (
                  <span
                    className="absolute -inset-1.5 rounded-full border-2 border-teal-600 border-t-transparent animate-spin pointer-events-none"
                    aria-hidden="true"
                  />
                )}
                <button
                  type="button"
                  onClick={handleMicButtonClick}
                  disabled={voicePhase === 'transcribing' || voicePhase === 'thinking'}
                  aria-label={voicePhase === 'listening' ? copy.assistant.stopMic : copy.assistant.startMic}
                  className={`relative z-10 w-16 h-16 rounded-full flex items-center justify-center text-white transition-all cursor-pointer shrink-0 shadow-sm ${
                    voicePhase === 'listening'
                      ? 'bg-rose-600 hover:bg-rose-700 scale-105'
                      : voicePhase === 'speaking'
                        ? 'bg-emerald-600 hover:bg-emerald-700'
                        : 'bg-teal-700 hover:bg-teal-800'
                  } disabled:opacity-70`}
                >
                  {voicePhase === 'listening' ? <Send className="w-6 h-6" /> : <Mic className="w-7 h-7" />}
                </button>
              </div>

              <div>
                <div className="font-bold text-slate-900 text-base">
                  {voicePhase === 'listening' && (
                    handsFreeMode
                      ? lang === 'kn'
                        ? 'ಕೇಳಿಸಿಕೊಳ್ಳುತ್ತಿದೆ... (ಸಹಜವಾಗಿ ಮಾತನಾಡಿ)'
                        : 'Listening live... (speak naturally)'
                      : copy.assistant.listening
                  )}
                  {voicePhase === 'transcribing' && copy.assistant.transcribing}
                  {voicePhase === 'thinking' && copy.assistant.thinking}
                  {voicePhase === 'speaking' && (
                    liveCallActive && handsFreeMode
                      ? lang === 'kn'
                        ? 'AI ಮಾತನಾಡುತ್ತಿದೆ... (ಮಧ್ಯದಲ್ಲಿ ಜೋರಾಗಿ ಮಾತನಾಡಿದರೆ ನಿಲ್ಲುತ್ತದೆ)'
                        : 'AI is speaking... (speak louder anytime to interrupt)'
                      : copy.assistant.speaking
                  )}
                  {voicePhase === 'idle' && (
                    lang === 'kn'
                      ? 'ನೇರ ಸಂವಾದ ಪ್ರಾರಂಭಿಸಲು ಒತ್ತಿ'
                      : 'Tap to start live voice conversation'
                  )}
                </div>
                <div className="text-xs text-slate-500 mt-0.5">
                  Sarvam Saaras v4 · Sarvam 105B Conversations · Bulbul v4 Flash
                </div>

                {/* Audio Waveform */}
                <div className="flex items-center gap-1 h-7 mt-2" aria-hidden="true">
                  {waveformBars.map((level, idx) => (
                    <span
                      key={idx}
                      style={{
                        transform: `scaleY(${
                          voicePhase === 'listening' || voicePhase === 'speaking'
                            ? level
                            : voicePhase === 'transcribing' || voicePhase === 'thinking'
                              ? 0.45
                              : 0.25
                        })`,
                        animationDelay: `${idx * 50}ms`,
                      }}
                      className={`w-1.5 h-6 rounded-full transition-transform duration-75 ${
                        voicePhase === 'listening'
                          ? 'bg-rose-600'
                          : voicePhase === 'speaking'
                            ? 'bg-emerald-600'
                            : voicePhase === 'transcribing' || voicePhase === 'thinking'
                              ? 'bg-teal-600 animate-pulse'
                              : 'bg-slate-300'
                      }`}
                    />
                  ))}
                </div>
              </div>
            </div>

            {/* Playback & End Conversation Controls */}
            <div className="flex flex-wrap items-center gap-2">
              {liveCallActive && (
                <button
                  type="button"
                  onClick={stopAllVoiceActivity}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 cursor-pointer"
                >
                  <PhoneOff className="w-4 h-4" />
                  <span>{lang === 'kn' ? 'ಸಂವಾದ ನಿಲ್ಲಿಸಿ' : 'End Conversation'}</span>
                </button>
              )}
              <button
                type="button"
                disabled={!audioUrl}
                onClick={togglePlayPause}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
              >
                {isPlayingAudio ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                <span>{isPlayingAudio ? 'Pause' : 'Play'}</span>
              </button>
              <button
                type="button"
                disabled={!audioUrl}
                onClick={replayAudio}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Replay</span>
              </button>
            </div>
          </div>

          {/* Conversation History */}
          <div ref={chatListRef} className="p-5 space-y-4 h-[430px] overflow-y-auto bg-white">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-teal-700 text-white'
                      : 'bg-slate-100 text-slate-900 border border-slate-200'
                  }`}
                >
                  <p className="text-base">{msg.text}</p>
                  {msg.translatedText && (
                    <p
                      className={`text-xs mt-1.5 pt-1.5 border-t ${
                        msg.role === 'user'
                          ? 'border-teal-600 text-teal-100'
                          : 'border-slate-200 text-slate-600'
                      }`}
                    >
                      {msg.translatedText}
                    </p>
                  )}

                  {msg.suggestedSlots && msg.suggestedSlots.length > 0 && (
                    <div className="mt-3 pt-3 border-t border-slate-200 grid sm:grid-cols-2 gap-2">
                      {msg.suggestedSlots.map((slot) => {
                        const doc = doctors.find((d) => d.doctorId === slot.doctorId);
                        return (
                          <button
                            key={slot.slotId}
                            type="button"
                            onClick={() => handleSelectSlotCard(slot)}
                            className="text-left p-2.5 bg-white border border-slate-300 rounded-lg hover:border-teal-600 transition-colors cursor-pointer"
                          >
                            <div className="text-xs font-bold text-slate-900">
                              {lang === 'kn' ? doc?.nameKn : doc?.nameEn}
                            </div>
                            <div className="text-xs text-teal-700 font-semibold mt-0.5 tabular-nums">
                              {formatDateDisplay(slot.date, lang)} · {formatTimeDisplay(slot.time, lang)}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-3 mt-1 px-1 text-xs text-slate-500">
                  <span className="tabular-nums">{msg.timestamp}</span>
                  {msg.role === 'user' && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingMsgId(msg.id);
                        setEditingText(msg.text);
                      }}
                      className="inline-flex items-center gap-1 hover:text-teal-700 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>{lang === 'kn' ? 'ಪಠ್ಯ ತಿದ್ದಿ' : 'Edit'}</span>
                    </button>
                  )}
                  {msg.role === 'assistant' && (
                    <>
                      <button
                        type="button"
                        onClick={() => void playKannadaResponse(msg.text, 'kn-IN', false)}
                        className="inline-flex items-center gap-1 hover:text-teal-700 cursor-pointer"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        <span>{lang === 'kn' ? 'ಕೇಳಿ' : 'Listen'}</span>
                      </button>
                      {!msg.translatedText && (
                        <button
                          type="button"
                          onClick={() => void handleTranslateMessage(msg)}
                          className="inline-flex items-center gap-1 hover:text-sky-700 cursor-pointer"
                        >
                          <Languages className="w-3.5 h-3.5" />
                          <span>Translate</span>
                        </button>
                      )}
                    </>
                  )}
                </div>

                {editingMsgId === msg.id && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const corrected = editingText.trim();
                      setEditingMsgId(null);
                      if (corrected) void handleSendMessage(corrected);
                    }}
                    className="mt-2 flex items-center gap-2 w-full max-w-[85%]"
                  >
                    <input
                      type="text"
                      value={editingText}
                      onChange={(e) => setEditingText(e.target.value)}
                      className="flex-1 px-3 py-1.5 bg-white border border-teal-400 rounded-lg text-sm"
                    />
                    <button
                      type="submit"
                      className="px-3 py-1.5 bg-teal-700 text-white rounded-lg text-xs font-semibold cursor-pointer"
                    >
                      {lang === 'kn' ? 'ಮತ್ತೆ ಕಳುಹಿಸಿ' : 'Resend'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingMsgId(null)}
                      className="px-2.5 py-1.5 bg-slate-100 text-slate-700 rounded-lg text-xs cursor-pointer"
                    >
                      {lang === 'kn' ? 'ರದ್ದು' : 'Cancel'}
                    </button>
                  </form>
                )}
              </div>
            ))}
            {(voicePhase === 'listening' || voicePhase === 'transcribing' || voicePhase === 'thinking') && (
              <div className="flex items-start">
                <div className="px-4 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs font-medium text-slate-600 flex items-center gap-2">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      voicePhase === 'listening' ? 'bg-rose-500 animate-ping' : 'bg-teal-600 animate-pulse'
                    }`}
                  />
                  <span>
                    {voicePhase === 'listening'
                      ? lang === 'kn'
                        ? 'ನಿಮ್ಮ ಮಾತು ಕೇಳಿಸಿಕೊಳ್ಳುತ್ತಿದೆ...'
                        : 'Listening to you...'
                      : voicePhase === 'transcribing'
                        ? lang === 'kn'
                          ? 'ಕನ್ನಡ ಧ್ವನಿಯನ್ನು ಪಠ್ಯಕ್ಕೆ ಪರಿವರ್ತಿಸಲಾಗುತ್ತಿದೆ...'
                          : 'Converting speech to text...'
                        : lang === 'kn'
                          ? 'ಉತ್ತರ ಸಿದ್ಧಪಡಿಸಲಾಗುತ್ತಿದೆ...'
                          : 'Preparing reply...'}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Text Input */}
          <div className="p-4 bg-slate-50 border-t border-slate-200">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSendMessage(inputText, false);
              }}
              className="flex gap-3"
            >
              <input
                type="text"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder={copy.assistant.placeholder}
                className="flex-1 px-4 py-3 bg-white border border-slate-300 rounded-xl text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
              <button
                type="submit"
                disabled={!inputText.trim() || voicePhase === 'thinking' || bookingBusy}
                className="inline-flex items-center gap-2 px-5 py-3 min-h-[48px] bg-teal-700 text-white rounded-xl font-semibold hover:bg-teal-800 disabled:bg-slate-300 cursor-pointer shrink-0"
              >
                <Send className="w-4 h-4" />
                <span>{copy.assistant.send}</span>
              </button>
            </form>
          </div>
        </div>

        {/* Right Sidebar */}
        <div className="lg:col-span-4 space-y-5">
          <div className="p-5 bg-white border border-slate-200 rounded-2xl space-y-4">
            <h2 className="text-lg font-bold text-slate-900">
              {lang === 'kn' ? 'ಅಪಾಯಿಂಟ್ಮೆಂಟ್ ವಿವರಗಳು' : 'Extracted Booking Summary'}
            </h2>
            <dl className="space-y-2.5 text-sm">
              <div className="flex justify-between gap-2 py-1.5 border-b border-slate-100">
                <dt className="text-slate-500">{lang === 'kn' ? 'ಉದ್ದೇಶ' : 'Intent'}</dt>
                <dd className="font-semibold text-slate-900 capitalize">{draft.intent}</dd>
              </div>
              <div className="flex justify-between gap-2 py-1.5 border-b border-slate-100">
                <dt className="text-slate-500">{lang === 'kn' ? 'ವಿಭಾಗ' : 'Department'}</dt>
                <dd className="font-semibold text-slate-900 text-right">
                  {activeDept ? (lang === 'kn' ? activeDept.nameKn : activeDept.nameEn) : '—'}
                </dd>
              </div>
              <div className="flex justify-between gap-2 py-1.5 border-b border-slate-100">
                <dt className="text-slate-500">{lang === 'kn' ? 'ವೈದ್ಯರು' : 'Doctor'}</dt>
                <dd className="font-semibold text-slate-900 text-right">
                  {activeDoc ? (lang === 'kn' ? activeDoc.nameKn : activeDoc.nameEn) : '—'}
                </dd>
              </div>
              <div className="flex justify-between gap-2 py-1.5 border-b border-slate-100">
                <dt className="text-slate-500">{lang === 'kn' ? 'ದಿನಾಂಕ' : 'Date'}</dt>
                <dd className="font-semibold text-slate-900 tabular-nums">
                  {draft.date ? formatDateDisplay(draft.date, lang) : '—'}
                </dd>
              </div>
              <div className="flex justify-between gap-2 py-1.5 border-b border-slate-100">
                <dt className="text-slate-500">{lang === 'kn' ? 'ಸಮಯ' : 'Time'}</dt>
                <dd className="font-semibold text-slate-900 tabular-nums">
                  {draft.time ? formatTimeDisplay(draft.time, lang) : '—'}
                </dd>
              </div>
              <div className="flex justify-between gap-2 py-1.5">
                <dt className="text-slate-500">{lang === 'kn' ? 'ರೋಗಿಯ ಹೆಸರು' : 'Patient Name'}</dt>
                <dd className="font-semibold text-slate-900">{draft.patientName || '—'}</dd>
              </div>
            </dl>

            {draft.slotId && draft.patientName && draft.confirmationStatus !== 'completed' && (
              <button
                type="button"
                disabled={bookingBusy}
                onClick={() => void handleSendMessage(lang === 'kn' ? 'ಹೌದು, ಬುಕ್ ಮಾಡಿ' : 'Yes, confirm booking')}
                className="w-full py-3 px-4 bg-teal-700 text-white rounded-xl font-semibold hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
              >
                {bookingBusy
                  ? lang === 'kn'
                    ? 'ಬುಕ್ ಮಾಡಲಾಗುತ್ತಿದೆ...'
                    : 'Booking...'
                  : copy.assistant.confirmSlotBtn}
              </button>
            )}

            {bookedReceipt && (
              <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl space-y-1.5 text-sm text-emerald-950">
                <div className="flex items-center gap-2 font-bold">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                  <span>{bookedReceipt.bookingCode}</span>
                </div>
                <div>{lang === 'kn' ? bookedReceipt.doctorNameKn : bookedReceipt.doctorNameEn}</div>
                <div className="tabular-nums">
                  {formatDateDisplay(bookedReceipt.date, lang)} · {formatTimeDisplay(bookedReceipt.time, lang)}
                </div>
              </div>
            )}
          </div>

          <div className="p-5 bg-white border border-slate-200 rounded-2xl space-y-3">
            <h2 className="text-base font-bold text-slate-900">{copy.assistant.suggestedTitle}</h2>
            <div className="space-y-2">
              {SUGGESTED_PROMPTS.map((p, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => void handleSendMessage(lang === 'kn' ? p.kn : p.en)}
                  className="w-full text-left p-3 rounded-xl bg-slate-50 border border-slate-200 hover:border-teal-600 text-sm text-slate-800 transition-colors cursor-pointer"
                >
                  <div className="font-medium">{p.kn}</div>
                  <div className="text-xs text-slate-500 mt-0.5">{p.en}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

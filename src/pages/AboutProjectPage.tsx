import { ArrowRight } from 'lucide-react';
import type { Language } from '../types/hospital';

export function AboutProjectPage({ lang }: { lang: Language }) {
  const flowSteps = [
    'Kannada Voice',
    'Sarvam Speech-to-Text (saaras:v4)',
    'Sarvam Conversational AI (sarvam-105b-conversations)',
    'Backend Validation',
    'Firestore Transaction',
    'Kannada Response',
    'Sarvam Text-to-Speech (bulbul:v4-flash)',
  ];

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 space-y-10">
      <div className="space-y-3">
        <p className="text-sm font-semibold text-teal-700">
          {lang === 'kn' ? 'ಶೈಕ್ಷಣಿಕ ಯೋಜನಾ ವರದಿ' : 'Academic Project Architecture & Documentation'}
        </p>
        <h1 className="text-3xl sm:text-4xl font-bold text-slate-900">
          ಆರೋಗ್ಯ ಸಹಾಯಕ — Kannada AI Hospital Appointment Booking System
        </h1>
        <p className="text-slate-600 leading-relaxed">
          An academic full-stack demonstration showcasing indigenous Kannada speech and language AI
          powered by Sarvam AI integrated with transactional Cloud Firestore scheduling.
        </p>
      </div>

      {/* System Architecture Flow Diagram */}
      <section className="p-6 sm:p-8 bg-white border border-slate-200 rounded-2xl space-y-5">
        <h2 className="text-xl font-bold text-slate-900">System Architecture Flow Diagram</h2>
        <div className="flex flex-wrap items-center gap-2.5">
          {flowSteps.map((step, idx) => (
            <div key={step} className="flex items-center gap-2.5">
              <div className="px-3.5 py-2.5 bg-teal-50 border border-teal-200 rounded-xl text-xs sm:text-sm font-semibold text-teal-950">
                {step}
              </div>
              {idx < flowSteps.length - 1 && (
                <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
              )}
            </div>
          ))}
        </div>
      </section>

      <div className="grid md:grid-cols-2 gap-6">
        <section className="p-6 bg-white border border-slate-200 rounded-2xl space-y-3">
          <h2 className="text-lg font-bold text-slate-900">1. Project Objective & Importance of Kannada AI</h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Millions of elderly patients and Kannada-speaking citizens in Karnataka face digital barriers
            when healthcare portals rely exclusively on English forms. By combining Kannada speech recognition
            and conversational AI, patients can speak naturally in their mother tongue to schedule, check,
            reschedule, or cancel hospital visits.
          </p>
        </section>

        <section className="p-6 bg-white border border-slate-200 rounded-2xl space-y-3">
          <h2 className="text-lg font-bold text-slate-900">2. Role of Sarvam AI Models</h2>
          <ul className="text-sm text-slate-600 space-y-2">
            <li><strong className="text-slate-900">saaras:v4:</strong> Kannada and Kannada-English code-mixed Speech-to-Text (`kn-IN`).</li>
            <li><strong className="text-slate-900">sarvam-105b-conversations:</strong> Multi-turn context-aware dialogue, intent detection, and structured slot extraction.</li>
            <li><strong className="text-slate-900">bulbul:v4-flash:</strong> Low-latency natural Kannada voice synthesis (`chaitra_kn_conversation`, `chetan_kn_conversation`).</li>
            <li><strong className="text-slate-900">mayura:v1:</strong> Contextual Kannada-to-English and English-to-Kannada translation.</li>
          </ul>
        </section>

        <section className="p-6 bg-white border border-slate-200 rounded-2xl space-y-3">
          <h2 className="text-lg font-bold text-slate-900">3. NLP, Intent Recognition & Date Extraction</h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Relative Kannada temporal phrases such as <span className="font-semibold">ಇಂದು</span> (today),{' '}
            <span className="font-semibold">ನಾಳೆ</span> (tomorrow), <span className="font-semibold">ನಾಡಿದ್ದು</span>{' '}
            (day after tomorrow), <span className="font-semibold">ಬೆಳಿಗ್ಗೆ / ಮಧ್ಯಾಹ್ನ / ಸಂಜೆ</span>, and{' '}
            <span className="font-semibold">ಮುಂದಿನ ಸೋಮವಾರ</span> are deterministically resolved against the{' '}
            <code className="font-mono-tabular">Asia/Kolkata</code> clock before backend grounding.
          </p>
        </section>

        <section className="p-6 bg-white border border-slate-200 rounded-2xl space-y-3">
          <h2 className="text-lg font-bold text-slate-900">4. Appointment Booking Algorithm</h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            The LLM never writes directly to Firestore. Instead, the Node.js backend validates structured JSON
            against live database catalogs, presents open slots, awaits explicit user confirmation, and executes
            an atomic Firestore <code className="font-mono-tabular">runTransaction</code> locking{' '}
            <code className="font-mono-tabular">availability_slots</code> and creating{' '}
            <code className="font-mono-tabular">appointments</code> simultaneously.
          </p>
        </section>

        <section className="p-6 bg-white border border-slate-200 rounded-2xl space-y-3">
          <h2 className="text-lg font-bold text-slate-900">5. Advantages & Limitations</h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            <strong>Advantages:</strong> Elderly accessibility, zero double-booking, strict API key isolation, and
            AI-independent manual fallback.<br />
            <strong>Limitations:</strong> Requires active microphone access and Sarvam API credits for voice mode;
            background noise can affect ASR accuracy (mitigated via transcript editing).
          </p>
        </section>

        <section className="p-6 bg-white border border-slate-200 rounded-2xl space-y-3">
          <h2 className="text-lg font-bold text-slate-900">6. Future Scope</h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Integration with hospital ABDM/ABHA health IDs, WhatsApp Kannada voice bots, telephony IVR calling
            via Sarvam WebSockets, SMS appointment reminders, and multi-district Karnataka dialect tuning.
          </p>
        </section>
      </div>
    </div>
  );
}

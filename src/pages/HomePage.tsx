import { ArrowRight, Calendar, CheckCircle2, Mic, PhoneCall, ShieldAlert, Stethoscope } from 'lucide-react';
import { t } from '../lib/i18n';
import type { AvailabilitySlot, Department, Doctor, Language } from '../types/hospital';

interface HomePageProps {
  lang: Language;
  departments: Department[];
  doctors: Doctor[];
  slots: AvailabilitySlot[];
  onNavigate: (page: string, opts?: { departmentId?: string; doctorId?: string }) => void;
}

export function HomePage({ lang, departments, doctors, slots, onNavigate }: HomePageProps) {
  const copy = t(lang);
  const openSlotCount = slots.filter((s) => !s.isBooked && !s.isBlocked).length;

  const instructions =
    lang === 'kn'
      ? [
          {
            step: '01',
            title: 'ಕನ್ನಡದಲ್ಲಿ ಮಾತನಾಡಿ ಅಥವಾ ಟೈಪ್ ಮಾಡಿ',
            desc: 'ಮೈಕ್ರೊಫೋನ್ ಒತ್ತಿ "ನಾಳೆ ಕಣ್ಣಿನ ವೈದ್ಯರ ಅಪಾಯಿಂಟ್ಮೆಂಟ್ ಬೇಕು" ಎಂದು ಸಹಜವಾಗಿ ಹೇಳಿ.',
          },
          {
            step: '02',
            title: 'ಲಭ್ಯವಿರುವ ವೈದ್ಯರು ಮತ್ತು ಸಮಯ ನೋಡಿ',
            desc: 'AI ಸಹಾಯಕವು ಡೇಟಾಬೇಸ್‌ನಿಂದ ನಿಜವಾದ ವೈದ್ಯರು ಮತ್ತು ಖಾಲಿ ಸಮಯವನ್ನು ತೋರಿಸುತ್ತದೆ.',
          },
          {
            step: '03',
            title: 'ಒಪ್ಪಿಗೆ ನೀಡಿ ಮತ್ತು ರಸೀದಿ ಪಡೆಯಿರಿ',
            desc: 'ನಿಮ್ಮ ಹೆಸರನ್ನು ತಿಳಿಸಿ "ಹೌದು" ಎಂದರೆ ತಕ್ಷಣ ಅಪಾಯಿಂಟ್ಮೆಂಟ್ ದೃಢೀಕರಣ ಸಿಗುತ್ತದೆ.',
          },
        ]
      : [
          {
            step: '01',
            title: 'Speak or Type Naturally in Kannada',
            desc: 'Tap the microphone and say what you need, such as "I need an eye doctor tomorrow morning."',
          },
          {
            step: '02',
            title: 'Review Real Doctor Availability',
            desc: 'The assistant checks live Firestore doctor schedules and presents open slots.',
          },
          {
            step: '03',
            title: 'Confirm & Hear Kannada Receipt',
            desc: 'Confirm your details to atomically lock your slot and receive a printable receipt.',
          },
        ];

  const benefits =
    lang === 'kn'
      ? [
          'ಇಂಗ್ಲಿಷ್ ಜ್ಞಾನವಿಲ್ಲದ ಹಿರಿಯ ನಾಗರಿಕರಿಗೆ ಸುಲಭವಾದ ಕನ್ನಡ ಧ್ವನಿ ಸಂವಾದ.',
          'ನಾಳೆ, ನಾಡಿದ್ದು, ಬೆಳಿಗ್ಗೆ, ಸಂಜೆ ಮುಂತಾದ ಕನ್ನಡ ಪದಗಳನ್ನು ಸ್ವಯಂಚಾಲಿತವಾಗಿ ಅರ್ಥೈಸುತ್ತದೆ.',
          'ಒಂದೇ ಸಮಯಕ್ಕೆ ಇಬ್ಬರು ಬುಕ್ ಮಾಡದಂತೆ ಸುರಕ್ಷಿತ ಡೇಟಾಬೇಸ್ ವಹಿವಾಟು.',
          'AI ಲಭ್ಯವಿಲ್ಲದಿದ್ದರೂ ಮ್ಯಾನುಯಲ್ ಬುಕಿಂಗ್ ಫಾರ್ಮ್ ಸದಾ ಕಾರ್ಯನಿರ್ವಹಿಸುತ್ತದೆ.',
        ]
      : [
          'Accessible Kannada voice-first navigation designed for elderly patients and rural families.',
          'Understands natural Kannada expressions like ನಾಳೆ, ನಾಡಿದ್ದು, ಬೆಳಿಗ್ಗೆ, and ಮುಂದಿನ ಸೋಮವಾರ in Asia/Kolkata time.',
          'Atomic Firestore slot transactions eliminate double-booking conflicts.',
          'Full manual appointment form remains available as an AI-independent fallback.',
        ];

  return (
    <div className="space-y-16 pb-16">
      {/* Academic Notice + Emergency Disclaimer Strip */}
      <div className="bg-teal-50 border-b border-teal-100">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-col md:flex-row md:items-center md:justify-between gap-2 text-xs sm:text-sm text-teal-950">
          <div className="font-medium">{copy.hero.academicBadge}</div>
          <div className="flex items-center gap-2 text-rose-800 font-medium">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>{copy.hero.emergencyNotice}</span>
          </div>
        </div>
      </div>

      {/* Hero Section */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6">
        <div className="grid lg:grid-cols-12 gap-8 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center py-4 space-y-6">
            <p className="text-sm font-semibold text-teal-700 tracking-tight">
              {lang === 'kn'
                ? 'ಆರೋಗ್ಯ ಸಹಾಯಕ ಮಲ್ಟಿ-ಸ್ಪೆಷಾಲಿಟಿ ಆಸ್ಪತ್ರೆ · ಬೆಂಗಳೂರು'
                : 'Arogya Sahayaka Multi-Specialty Hospital · Bengaluru'}
            </p>
            <h1 className="text-4xl sm:text-5xl font-bold text-slate-900 leading-tight text-balance">
              {copy.hero.headline}
            </h1>
            <p className="text-lg text-slate-600 leading-relaxed max-w-xl">
              {copy.hero.subtitle}
            </p>
            <div className="flex flex-col sm:flex-row gap-4 pt-2">
              <button
                type="button"
                onClick={() => onNavigate('assistant')}
                className="inline-flex items-center justify-center gap-3 px-6 py-4 min-h-[52px] rounded-xl bg-teal-700 text-white font-semibold text-base hover:bg-teal-800 transition-colors cursor-pointer"
              >
                <Mic className="w-5 h-5 shrink-0" />
                <span>{copy.hero.primaryCta}</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('appointments')}
                className="inline-flex items-center justify-center gap-2 px-6 py-4 min-h-[52px] rounded-xl bg-white border border-slate-300 text-slate-900 font-semibold text-base hover:bg-slate-50 transition-colors cursor-pointer"
              >
                <Calendar className="w-5 h-5 text-sky-700 shrink-0" />
                <span>{copy.hero.secondaryCta}</span>
              </button>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="relative h-72 sm:h-96 lg:h-full min-h-[340px] rounded-2xl overflow-hidden border border-slate-200 bg-gradient-to-br from-teal-50 to-sky-100">
              <img
                src="/src/assets/images/hero_hospital_reception_1796580900108.jpg"
                alt="Arogya Sahayaka hospital reception welcoming an elderly Kannada patient"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/80 via-slate-950/35 to-transparent p-6 text-white">
                <p className="text-sm font-medium">
                  {lang === 'kn'
                    ? '24/7 ಕನ್ನಡ ಧ್ವನಿ ಸಹಾಯ · ಹಿರಿಯ ನಾಗರಿಕ ಸ್ನೇಹಿ OPD ಬುಕಿಂಗ್'
                    : '24/7 Kannada Voice Desk · Senior-Friendly Outpatient Scheduling'}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* 4-column summary metrics row */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-10 pt-8 border-t border-slate-200">
          <div className="p-4 bg-white border border-slate-200 rounded-xl">
            <div className="text-2xl font-bold text-slate-900 tabular-nums">{departments.length}</div>
            <div className="text-sm text-slate-600 mt-1">
              {lang === 'kn' ? 'ವಿಶೇಷ ವಿಭಾಗಗಳು' : 'Specialty Departments'}
            </div>
          </div>
          <div className="p-4 bg-white border border-slate-200 rounded-xl">
            <div className="text-2xl font-bold text-slate-900 tabular-nums">{doctors.length}</div>
            <div className="text-sm text-slate-600 mt-1">
              {lang === 'kn' ? 'ತಜ್ಞ ವೈದ್ಯರು' : 'Specialist Doctors'}
            </div>
          </div>
          <div className="p-4 bg-white border border-slate-200 rounded-xl">
            <div className="text-2xl font-bold text-teal-700 tabular-nums">{openSlotCount}</div>
            <div className="text-sm text-slate-600 mt-1">
              {lang === 'kn' ? 'ಲಭ್ಯವಿರುವ ಸಮಯಗಳು' : 'Open Appointment Slots'}
            </div>
          </div>
          <div className="p-4 bg-white border border-slate-200 rounded-xl">
            <div className="text-2xl font-bold text-sky-700">Sarvam AI</div>
            <div className="text-sm text-slate-600 mt-1">
              {lang === 'kn' ? 'ಕನ್ನಡ ಧ್ವನಿ ಮತ್ತು ಸಂವಾದ' : 'Kannada STT · LLM · TTS'}
            </div>
          </div>
        </div>
      </section>

      {/* Departments Grid */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">
              {copy.sections.departmentsTitle}
            </h2>
            <p className="text-slate-600 mt-1">{copy.sections.departmentsSubtitle}</p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('doctors')}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-teal-700 hover:text-teal-800 cursor-pointer whitespace-nowrap"
          >
            <span>{lang === 'kn' ? 'ಎಲ್ಲಾ ವೈದ್ಯರನ್ನು ನೋಡಿ' : 'View All Doctors'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {departments.map((dept) => {
            const deptDoctors = doctors.filter((d) => d.departmentId === dept.departmentId && d.isAvailable);
            return (
              <button
                key={dept.departmentId}
                type="button"
                onClick={() => onNavigate('appointments', { departmentId: dept.departmentId })}
                className="text-left p-5 bg-white border border-slate-200 rounded-xl hover:border-teal-600 transition-colors cursor-pointer flex flex-col justify-between gap-3"
              >
                <div>
                  <h3 className="text-lg font-bold text-slate-900">{dept.nameKn}</h3>
                  <p className="text-sm font-medium text-sky-700 mt-0.5">{dept.nameEn}</p>
                  <p className="text-sm text-slate-600 mt-2 line-clamp-2">
                    {lang === 'kn' ? dept.descriptionKn : dept.descriptionEn}
                  </p>
                </div>
                <div className="text-xs text-slate-500 pt-2 border-t border-slate-100 flex items-center justify-between">
                  <span className="tabular-nums">
                    {deptDoctors.length} {lang === 'kn' ? 'ವೈದ್ಯರು' : 'Doctors'}
                  </span>
                  <span className="text-teal-700 font-semibold">
                    {lang === 'kn' ? 'ಬುಕ್ ಮಾಡಿ →' : 'Book →'}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Featured Doctors */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">
              {copy.sections.doctorsTitle}
            </h2>
            <p className="text-slate-600 mt-1">{copy.sections.doctorsSubtitle}</p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('doctors')}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-teal-700 hover:text-teal-800 cursor-pointer whitespace-nowrap"
          >
            <span>{lang === 'kn' ? '16 ವೈದ್ಯರ ಪಟ್ಟಿ' : 'Browse All 16 Doctors'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {doctors.slice(0, 8).map((doc) => {
            const dept = departments.find((d) => d.departmentId === doc.departmentId);
            const openCount = slots.filter(
              (s) => s.doctorId === doc.doctorId && !s.isBooked && !s.isBlocked
            ).length;
            return (
              <div
                key={doc.doctorId}
                className="p-5 bg-white border border-slate-200 rounded-xl flex flex-col justify-between gap-4"
              >
                <div className="space-y-1.5">
                  <div className="text-xs text-slate-500">
                    {lang === 'kn' ? dept?.nameKn : dept?.nameEn} · {doc.experienceYears}{' '}
                    {lang === 'kn' ? 'ವರ್ಷ ಅನುಭವ' : 'yrs exp'}
                  </div>
                  <h3 className="text-base font-bold text-slate-900">
                    {lang === 'kn' ? doc.nameKn : doc.nameEn}
                  </h3>
                  <p className="text-xs text-slate-600">{doc.qualification}</p>
                  <p className="text-sm font-semibold text-slate-900 tabular-nums pt-1">
                    ₹{doc.consultationFee} ·{' '}
                    <span className="text-teal-700">
                      {openCount} {lang === 'kn' ? 'ಸಮಯ ಲಭ್ಯ' : 'slots open'}
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onNavigate('appointments', {
                      departmentId: doc.departmentId,
                      doctorId: doc.doctorId,
                    })
                  }
                  className="w-full py-2.5 px-4 min-h-[42px] rounded-lg bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  {lang === 'kn' ? 'ಸಮಯ ಆಯ್ಕೆಮಾಡಿ' : 'Select Slot'}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Instructions & Benefits Split */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6">
        <div className="grid lg:grid-cols-12 gap-8 items-stretch bg-white border border-slate-200 rounded-2xl p-6 sm:p-10">
          <div className="lg:col-span-7 space-y-8">
            <div>
              <h2 className="text-2xl font-bold text-slate-900">{copy.sections.howItWorksTitle}</h2>
              <div className="mt-5 space-y-4">
                {instructions.map((item) => (
                  <div key={item.step} className="flex gap-4">
                    <div className="text-sm font-bold text-teal-700 font-mono-tabular pt-0.5">
                      {item.step}.
                    </div>
                    <div>
                      <h3 className="font-semibold text-slate-900">{item.title}</h3>
                      <p className="text-sm text-slate-600 mt-0.5">{item.desc}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="pt-6 border-t border-slate-200">
              <h2 className="text-2xl font-bold text-slate-900">{copy.sections.benefitsTitle}</h2>
              <ul className="mt-4 space-y-3">
                {benefits.map((b, i) => (
                  <li key={i} className="flex items-start gap-2.5 text-sm text-slate-700">
                    <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                    <span>{b}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="lg:col-span-5 flex flex-col justify-between gap-6">
            <div className="rounded-xl overflow-hidden border border-slate-200 h-64 lg:h-full min-h-[260px] bg-slate-100">
              <img
                src="/src/assets/images/doctor_consultation_care_1796580899970.jpg"
                alt="Doctor consulting warmly with elderly patient"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 text-sm text-slate-600">
              <span className="inline-flex items-center gap-2">
                <Stethoscope className="w-4 h-4 text-teal-700" />
                {lang === 'kn' ? '8 ವಿಭಾಗಗಳು · 16 ವೈದ್ಯರು' : '8 Departments · 16 Doctors'}
              </span>
              <span className="inline-flex items-center gap-2">
                <PhoneCall className="w-4 h-4 text-rose-700" />
                {lang === 'kn' ? 'ತುರ್ತು ಸಹಾಯವಾಣಿ: 108' : 'Emergency Helpline: 108'}
              </span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

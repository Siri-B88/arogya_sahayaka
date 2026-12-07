import { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { Calendar, CheckCircle2, Clock, Printer, ShieldAlert, Volume2 } from 'lucide-react';
import { t } from '../lib/i18n';
import { bookAppointmentTransaction } from '../lib/hospitalService';
import { formatDateDisplay, formatTimeDisplay, getISTDateString, isPastISTSlot } from '../lib/kannadaDateParser';
import { base64WavToObjectUrl, synthesizeSarvamSpeech } from '../lib/sarvamAudio';
import type { Appointment, AvailabilitySlot, Department, Doctor, Language } from '../types/hospital';

interface ManualBookingPageProps {
  lang: Language;
  user: User | null;
  departments: Department[];
  doctors: Doctor[];
  slots: AvailabilitySlot[];
  initialDepartmentId?: string;
  initialDoctorId?: string;
  onSignIn: () => Promise<void>;
  onBookingCompleted: () => Promise<void>;
}

export function ManualBookingPage({
  lang,
  user,
  departments,
  doctors,
  slots,
  initialDepartmentId,
  initialDoctorId,
  onSignIn,
  onBookingCompleted,
}: ManualBookingPageProps) {
  const copy = t(lang);
  const todayIST = getISTDateString();

  const [departmentId, setDepartmentId] = useState(
    initialDepartmentId || departments[0]?.departmentId || ''
  );
  const [doctorId, setDoctorId] = useState(initialDoctorId || '');
  const [selectedDate, setSelectedDate] = useState(todayIST);
  const [selectedSlotId, setSelectedSlotId] = useState('');
  const [patientName, setPatientName] = useState(user?.displayName || '');
  const [patientPhone, setPatientPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<{ kn: string; en: string } | null>(null);
  const [confirmedAppt, setConfirmedAppt] = useState<Appointment | null>(null);
  const [speaking, setSpeaking] = useState(false);

  const deptDoctors = useMemo(
    () => doctors.filter((d) => d.departmentId === departmentId && d.isAvailable),
    [doctors, departmentId]
  );

  useEffect(() => {
    if (!departmentId && departments.length > 0) {
      setDepartmentId(departments[0].departmentId);
    }
  }, [departments, departmentId]);

  useEffect(() => {
    if (deptDoctors.length > 0 && !deptDoctors.some((d) => d.doctorId === doctorId)) {
      setDoctorId(deptDoctors[0].doctorId);
      setSelectedSlotId('');
    }
  }, [deptDoctors, doctorId]);

  useEffect(() => {
    if (user?.displayName && !patientName) {
      setPatientName(user.displayName);
    }
  }, [user, patientName]);

  const availableDatesForDoctor = useMemo(() => {
    const docSlots = slots.filter(
      (s) => s.doctorId === doctorId && !s.isBooked && !s.isBlocked && !isPastISTSlot(s.date, s.time)
    );
    return Array.from(new Set(docSlots.map((s) => s.date))).sort();
  }, [slots, doctorId]);

  useEffect(() => {
    if (availableDatesForDoctor.length > 0 && !availableDatesForDoctor.includes(selectedDate)) {
      setSelectedDate(availableDatesForDoctor[0]);
    }
  }, [availableDatesForDoctor, selectedDate]);

  const openSlotsForDate = useMemo(
    () =>
      slots
        .filter(
          (s) =>
            s.doctorId === doctorId &&
            s.date === selectedDate &&
            !s.isBooked &&
            !s.isBlocked &&
            !isPastISTSlot(s.date, s.time)
        )
        .sort((a, b) => a.time.localeCompare(b.time)),
    [slots, doctorId, selectedDate]
  );

  const selectedDept = departments.find((d) => d.departmentId === departmentId);
  const selectedDoc = doctors.find((d) => d.doctorId === doctorId);
  const selectedSlot = openSlotsForDate.find((s) => s.slotId === selectedSlotId);

  const handleBook = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!user) {
      await onSignIn();
      return;
    }

    if (!selectedDept || !selectedDoc || !selectedSlot) {
      setErrorMsg({
        kn: 'ದಯವಿಟ್ಟು ವಿಭಾಗ, ವೈದ್ಯರು ಮತ್ತು ಲಭ್ಯವಿರುವ ಸಮಯವನ್ನು ಆಯ್ಕೆಮಾಡಿ.',
        en: 'Please select a department, doctor, and available time slot.',
      });
      return;
    }

    if (!patientName.trim()) {
      setErrorMsg({
        kn: 'ದಯವಿಟ್ಟು ರೋಗಿಯ ಹೆಸರನ್ನು ನಮೂದಿಸಿ.',
        en: 'Please enter the patient name.',
      });
      return;
    }

    setSubmitting(true);
    try {
      const appt = await bookAppointmentTransaction({
        patientUid: user.uid,
        patientName,
        patientPhone,
        department: selectedDept,
        doctor: selectedDoc,
        slotId: selectedSlot.slotId,
        bookingSource: 'manual',
        notes,
      });
      setConfirmedAppt(appt);
      setSelectedSlotId('');
      await onBookingCompleted();
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      if (code === 'SLOT_ALREADY_BOOKED') {
        setErrorMsg({
          kn: 'ಈ ಸಮಯವನ್ನು ಈಗಾಗಲೇ ಬುಕ್ ಮಾಡಲಾಗಿದೆ. ದಯವಿಟ್ಟು ಬೇರೆ ಸಮಯ ಆಯ್ಕೆಮಾಡಿ.',
          en: 'This slot was just booked by another patient. Please pick another slot.',
        });
      } else if (code === 'DUPLICATE_BOOKING') {
        setErrorMsg({
          kn: 'ನೀವು ಈಗಾಗಲೇ ಇದೇ ದಿನಾಂಕಕ್ಕೆ ಈ ವೈದ್ಯರ ಅಪಾಯಿಂಟ್ಮೆಂಟ್ ಹೊಂದಿದ್ದೀರಿ.',
          en: 'You already have a confirmed appointment with this doctor on this date.',
        });
      } else if (code === 'PAST_SLOT') {
        setErrorMsg({
          kn: 'ಹಳೆಯ ದಿನಾಂಕ/ಸಮಯಕ್ಕೆ ಬುಕ್ ಮಾಡಲು ಸಾಧ್ಯವಿಲ್ಲ.',
          en: 'Cannot book a slot in the past.',
        });
      } else {
        setErrorMsg({
          kn: 'ಅಪಾಯಿಂಟ್ಮೆಂಟ್ ಬುಕ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
          en: 'Failed to create booking. Please ensure hospital catalog is seeded and try again.',
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const speakReceiptKannada = async (appt: Appointment) => {
    setSpeaking(true);
    try {
      const text = `${appt.patientName} ಅವರೇ, ನಿಮ್ಮ ಅಪಾಯಿಂಟ್ಮೆಂಟ್ ಯಶಸ್ವಿಯಾಗಿ ಬುಕ್ ಆಗಿದೆ. ಬುಕಿಂಗ್ ಸಂಖ್ಯೆ ${appt.bookingCode}. ${appt.doctorNameKn}, ${formatDateDisplay(appt.date, 'kn')} ${formatTimeDisplay(appt.time, 'kn')}ಕ್ಕೆ.`;
      const tts = await synthesizeSarvamSpeech({ text, languageCode: 'kn-IN' });
      const url = base64WavToObjectUrl(tts.audioBase64);
      const audio = new Audio(url);
      audio.onended = () => {
        URL.revokeObjectURL(url);
        setSpeaking(false);
      };
      await audio.play();
    } catch {
      setSpeaking(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div>
        <h1 className="text-3xl font-bold text-slate-900">{copy.manual.title}</h1>
        <p className="text-slate-600 mt-1">{copy.manual.subtitle}</p>
      </div>

      {confirmedAppt ? (
        <div className="bg-white border border-emerald-200 rounded-2xl p-8 space-y-6">
          <div className="flex items-center gap-3 text-emerald-800">
            <CheckCircle2 className="w-8 h-8 text-emerald-700 shrink-0" />
            <div>
              <h2 className="text-2xl font-bold">
                {lang === 'kn' ? 'ನಿಮ್ಮ ಅಪಾಯಿಂಟ್ಮೆಂಟ್ ಯಶಸ್ವಿಯಾಗಿ ಬುಕ್ ಆಗಿದೆ!' : 'Appointment Confirmed!'}
              </h2>
              <p className="text-sm text-emerald-700 font-mono-tabular">
                Booking ID: {confirmedAppt.bookingCode}
              </p>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4 py-6 border-y border-slate-200 text-sm">
            <div>
              <div className="text-slate-500">{lang === 'kn' ? 'ರೋಗಿಯ ಹೆಸರು' : 'Patient Name'}</div>
              <div className="font-semibold text-slate-900 text-base mt-0.5">{confirmedAppt.patientName}</div>
            </div>
            <div>
              <div className="text-slate-500">{lang === 'kn' ? 'ವಿಭಾಗ' : 'Department'}</div>
              <div className="font-semibold text-slate-900 text-base mt-0.5">
                {confirmedAppt.departmentNameKn} · {confirmedAppt.departmentNameEn}
              </div>
            </div>
            <div>
              <div className="text-slate-500">{lang === 'kn' ? 'ವೈದ್ಯರು' : 'Doctor'}</div>
              <div className="font-semibold text-slate-900 text-base mt-0.5">
                {confirmedAppt.doctorNameKn} · {confirmedAppt.doctorNameEn}
              </div>
            </div>
            <div>
              <div className="text-slate-500">{lang === 'kn' ? 'ದಿನಾಂಕ ಮತ್ತು ಸಮಯ' : 'Date & Time'}</div>
              <div className="font-semibold text-slate-900 text-base mt-0.5 tabular-nums">
                {formatDateDisplay(confirmedAppt.date, lang)} · {formatTimeDisplay(confirmedAppt.time, lang)}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-3 no-print">
            <button
              type="button"
              disabled={speaking}
              onClick={() => void speakReceiptKannada(confirmedAppt)}
              className="inline-flex items-center gap-2 px-5 py-3 bg-teal-700 text-white rounded-xl font-semibold hover:bg-teal-800 cursor-pointer"
            >
              <Volume2 className="w-4 h-4" />
              <span>{speaking ? 'Speaking...' : lang === 'kn' ? 'ಕನ್ನಡ ಧ್ವನಿಯಲ್ಲಿ ಕೇಳಿ' : 'Play Kannada Confirmation'}</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 px-5 py-3 bg-white border border-slate-300 text-slate-800 rounded-xl font-semibold hover:bg-slate-50 cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>{lang === 'kn' ? 'ರಸೀದಿ ಮುದ್ರಿಸಿ' : 'Print Receipt'}</span>
            </button>
            <button
              type="button"
              onClick={() => setConfirmedAppt(null)}
              className="px-5 py-3 bg-slate-100 text-slate-800 rounded-xl font-semibold hover:bg-slate-200 cursor-pointer"
            >
              {lang === 'kn' ? 'ಮತ್ತೊಂದು ಬುಕ್ ಮಾಡಿ' : 'Book Another'}
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleBook} className="grid lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6">
            {errorMsg && (
              <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl flex items-start gap-2.5 text-sm text-rose-900">
                <ShieldAlert className="w-5 h-5 text-rose-700 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold">{errorMsg.kn}</div>
                  <div>{errorMsg.en}</div>
                </div>
              </div>
            )}

            <div className="grid sm:grid-cols-2 gap-5">
              <div>
                <label className="block text-sm font-semibold text-slate-800 mb-2">
                  {copy.manual.selectDepartment}
                </label>
                <select
                  value={departmentId}
                  onChange={(e) => {
                    setDepartmentId(e.target.value);
                    setSelectedSlotId('');
                  }}
                  className="w-full px-4 py-3 bg-white border border-slate-300 rounded-xl text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
                >
                  {departments
                    .filter((d) => d.isActive)
                    .map((d) => (
                      <option key={d.departmentId} value={d.departmentId}>
                        {d.nameKn} — {d.nameEn}
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="block text-sm font-semibold text-slate-800 mb-2">
                  {copy.manual.selectDoctor}
                </label>
                <select
                  value={doctorId}
                  onChange={(e) => {
                    setDoctorId(e.target.value);
                    setSelectedSlotId('');
                  }}
                  className="w-full px-4 py-3 bg-white border border-slate-300 rounded-xl text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
                >
                  {deptDoctors.map((doc) => (
                    <option key={doc.doctorId} value={doc.doctorId}>
                      {doc.nameKn} ({doc.nameEn}) — ₹{doc.consultationFee}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-800 mb-2">
                {copy.manual.selectDate}
              </label>
              <div className="flex flex-wrap gap-2">
                {availableDatesForDoctor.map((dateStr) => (
                  <button
                    key={dateStr}
                    type="button"
                    onClick={() => {
                      setSelectedDate(dateStr);
                      setSelectedSlotId('');
                    }}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-sm font-medium cursor-pointer transition-colors ${
                      selectedDate === dateStr
                        ? 'bg-teal-700 text-white'
                        : 'bg-slate-50 border border-slate-200 text-slate-800 hover:border-teal-600'
                    }`}
                  >
                    <Calendar className="w-4 h-4" />
                    <span className="tabular-nums">{formatDateDisplay(dateStr, lang)}</span>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-800 mb-2">
                {copy.manual.selectTime}
              </label>
              {openSlotsForDate.length === 0 ? (
                <p className="text-sm text-slate-500 p-4 bg-slate-50 border border-slate-200 rounded-xl">
                  {copy.manual.noSlots}
                </p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {openSlotsForDate.map((slot) => (
                    <button
                      key={slot.slotId}
                      type="button"
                      onClick={() => setSelectedSlotId(slot.slotId)}
                      className={`inline-flex items-center justify-center gap-2 px-4 py-3 min-h-[46px] rounded-xl text-sm font-semibold cursor-pointer transition-colors tabular-nums ${
                        selectedSlotId === slot.slotId
                          ? 'bg-sky-700 text-white'
                          : 'bg-white border border-slate-300 text-slate-800 hover:border-sky-600'
                      }`}
                    >
                      <Clock className="w-4 h-4" />
                      <span>{formatTimeDisplay(slot.time, lang)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="grid sm:grid-cols-2 gap-5 pt-2">
              <div>
                <label className="block text-sm font-semibold text-slate-800 mb-2">
                  {copy.manual.patientName} *
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={patientName}
                  onChange={(e) => setPatientName(e.target.value)}
                  placeholder={lang === 'kn' ? 'ಉದಾ: ರಮೇಶ್ ಕುಮಾರ್' : 'e.g., Ramesh Kumar'}
                  className="w-full px-4 py-3 bg-white border border-slate-300 rounded-xl text-base focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-slate-800 mb-2">
                  {copy.manual.patientPhone}
                </label>
                <input
                  type="tel"
                  maxLength={20}
                  value={patientPhone}
                  onChange={(e) => setPatientPhone(e.target.value)}
                  placeholder="+91 98XXXXXXXX"
                  className="w-full px-4 py-3 bg-white border border-slate-300 rounded-xl text-base focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-800 mb-2">
                {copy.manual.notes}
              </label>
              <textarea
                rows={2}
                maxLength={350}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={lang === 'kn' ? 'ಯಾವುದೇ ವಿಶೇಷ ವಿನಂತಿ ಇದ್ದರೆ ಬರೆಯಿರಿ...' : 'Optional visit notes...'}
                className="w-full px-4 py-3 bg-white border border-slate-300 rounded-xl text-base focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
          </div>

          {/* Review & Submit Panel */}
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
            <h2 className="text-lg font-bold text-slate-900">
              {lang === 'kn' ? 'ಬುಕಿಂಗ್ ಪರಿಶೀಲನೆ' : 'Appointment Review'}
            </h2>
            <dl className="space-y-3 text-sm">
              <div className="flex justify-between gap-2 pb-2 border-b border-slate-100">
                <dt className="text-slate-500">{lang === 'kn' ? 'ವಿಭಾಗ' : 'Department'}</dt>
                <dd className="font-semibold text-slate-900 text-right">
                  {selectedDept ? (lang === 'kn' ? selectedDept.nameKn : selectedDept.nameEn) : '—'}
                </dd>
              </div>
              <div className="flex justify-between gap-2 pb-2 border-b border-slate-100">
                <dt className="text-slate-500">{lang === 'kn' ? 'ವೈದ್ಯರು' : 'Doctor'}</dt>
                <dd className="font-semibold text-slate-900 text-right">
                  {selectedDoc ? (lang === 'kn' ? selectedDoc.nameKn : selectedDoc.nameEn) : '—'}
                </dd>
              </div>
              <div className="flex justify-between gap-2 pb-2 border-b border-slate-100">
                <dt className="text-slate-500">{lang === 'kn' ? 'ದಿನಾಂಕ' : 'Date'}</dt>
                <dd className="font-semibold text-slate-900 tabular-nums">
                  {selectedSlot ? formatDateDisplay(selectedSlot.date, lang) : '—'}
                </dd>
              </div>
              <div className="flex justify-between gap-2 pb-2 border-b border-slate-100">
                <dt className="text-slate-500">{lang === 'kn' ? 'ಸಮಯ' : 'Time'}</dt>
                <dd className="font-semibold text-slate-900 tabular-nums">
                  {selectedSlot ? formatTimeDisplay(selectedSlot.time, lang) : '—'}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">{lang === 'kn' ? 'ಶುಲ್ಕ' : 'Fee'}</dt>
                <dd className="font-bold text-slate-900 tabular-nums">
                  {selectedDoc ? `₹${selectedDoc.consultationFee}` : '—'}
                </dd>
              </div>
            </dl>

            <button
              type="submit"
              disabled={submitting || !selectedSlot}
              className="w-full py-3.5 px-5 min-h-[50px] bg-teal-700 text-white rounded-xl font-semibold text-base hover:bg-teal-800 disabled:bg-slate-300 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              {!user
                ? lang === 'kn'
                  ? 'Google ಸೈನ್ ಇನ್ ಮಾಡಿ ಬುಕ್ ಮಾಡಿ'
                  : 'Sign In & Confirm Booking'
                : submitting
                  ? lang === 'kn'
                    ? 'ಬುಕ್ ಮಾಡಲಾಗುತ್ತಿದೆ...'
                    : 'Confirming...'
                  : copy.manual.confirmBtn}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

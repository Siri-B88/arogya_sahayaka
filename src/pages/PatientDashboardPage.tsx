import { useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { Bell, CalendarClock, Download, Volume2, XCircle } from 'lucide-react';
import { t } from '../lib/i18n';
import {
  cancelAppointmentTransaction,
  markNotificationRead,
  rescheduleAppointmentTransaction,
} from '../lib/hospitalService';
import { formatDateDisplay, formatTimeDisplay, getISTDateString, isPastISTSlot } from '../lib/kannadaDateParser';
import { base64WavToObjectUrl, synthesizeSarvamSpeech } from '../lib/sarvamAudio';
import type { AppNotification, Appointment, AvailabilitySlot, Language } from '../types/hospital';

interface PatientDashboardPageProps {
  lang: Language;
  user: User | null;
  appointments: Appointment[];
  notifications: AppNotification[];
  slots: AvailabilitySlot[];
  onSignIn: () => Promise<void>;
  onRefresh: () => Promise<void>;
}

export function PatientDashboardPage({
  lang,
  user,
  appointments,
  notifications,
  slots,
  onSignIn,
  onRefresh,
}: PatientDashboardPageProps) {
  const copy = t(lang);
  const todayIST = getISTDateString();
  const [activeTab, setActiveTab] = useState<'upcoming' | 'completed' | 'cancelled' | 'all'>('upcoming');
  const [rescheduleTarget, setRescheduleTarget] = useState<Appointment | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const filteredAppointments = useMemo(() => {
    return appointments.filter((a) => {
      if (activeTab === 'upcoming') return a.status === 'confirmed' && a.date >= todayIST;
      if (activeTab === 'completed') return a.status === 'completed';
      if (activeTab === 'cancelled') return a.status === 'cancelled';
      return true;
    });
  }, [appointments, activeTab, todayIST]);

  const upcomingReminders = useMemo(
    () =>
      appointments.filter(
        (a) => a.status === 'confirmed' && a.date >= todayIST
      ),
    [appointments, todayIST]
  );

  const availableRescheduleSlots = useMemo(() => {
    if (!rescheduleTarget) return [];
    return slots
      .filter(
        (s) =>
          s.doctorId === rescheduleTarget.doctorId &&
          !s.isBooked &&
          !s.isBlocked &&
          !isPastISTSlot(s.date, s.time)
      )
      .slice(0, 12);
  }, [rescheduleTarget, slots]);

  if (!user) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-5">
          <h1 className="text-2xl font-bold text-slate-900">{copy.patient.title}</h1>
          <p className="text-slate-600">{copy.patient.signInPrompt}</p>
          <button
            type="button"
            onClick={() => void onSignIn()}
            className="px-6 py-3 bg-teal-700 text-white rounded-xl font-semibold hover:bg-teal-800 cursor-pointer"
          >
            {lang === 'kn' ? 'Google ಮೂಲಕ ಸೈನ್ ಇನ್ ಮಾಡಿ' : 'Sign in with Google'}
          </button>
        </div>
      </div>
    );
  }

  const handleCancel = async (appt: Appointment) => {
    setBusyId(appt.appointmentId);
    setStatusMessage(null);
    try {
      await cancelAppointmentTransaction(user.uid, appt);
      await onRefresh();
      setStatusMessage({
        type: 'ok',
        text:
          lang === 'kn'
            ? `${appt.bookingCode} ಅಪಾಯಿಂಟ್ಮೆಂಟ್ ರದ್ದುಗೊಂಡಿದೆ.`
            : `Appointment ${appt.bookingCode} cancelled.`,
      });
    } catch {
      setStatusMessage({
        type: 'err',
        text: lang === 'kn' ? 'ರದ್ದುಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.' : 'Failed to cancel appointment.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleReschedule = async (newSlot: AvailabilitySlot) => {
    if (!rescheduleTarget) return;
    setBusyId(rescheduleTarget.appointmentId);
    setStatusMessage(null);
    try {
      await rescheduleAppointmentTransaction(user.uid, rescheduleTarget, newSlot);
      setRescheduleTarget(null);
      await onRefresh();
      setStatusMessage({
        type: 'ok',
        text:
          lang === 'kn'
            ? `ಹೊಸ ಸಮಯಕ್ಕೆ (${formatDateDisplay(newSlot.date, 'kn')} ${formatTimeDisplay(newSlot.time, 'kn')}) ಬದಲಾಗಿದೆ.`
            : `Rescheduled to ${formatDateDisplay(newSlot.date, 'en')} at ${formatTimeDisplay(newSlot.time, 'en')}.`,
      });
    } catch {
      setStatusMessage({
        type: 'err',
        text: lang === 'kn' ? 'ಸಮಯ ಬದಲಾಯಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.' : 'Could not reschedule slot.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleSpeakConfirmation = async (appt: Appointment) => {
    try {
      const text = `${appt.patientName} ಅವರೇ, ನಿಮ್ಮ ಬುಕಿಂಗ್ ಸಂಖ್ಯೆ ${appt.bookingCode}. ${appt.doctorNameKn}, ${formatDateDisplay(appt.date, 'kn')} ${formatTimeDisplay(appt.time, 'kn')}ಕ್ಕೆ ದೃಢೀಕರಿಸಲಾಗಿದೆ.`;
      const res = await synthesizeSarvamSpeech({ text, languageCode: 'kn-IN' });
      const url = base64WavToObjectUrl(res.audioBase64);
      const audio = new Audio(url);
      audio.onended = () => URL.revokeObjectURL(url);
      await audio.play();
    } catch {
      setStatusMessage({
        type: 'err',
        text: lang === 'kn' ? 'ಧ್ವನಿ ಪ್ಲೇ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.' : 'Could not play voice confirmation.',
      });
    }
  };

  const handleDownloadReceipt = (appt: Appointment) => {
    const content = [
      'AROGYA SAHAYAKA HOSPITAL (Academic Demonstration)',
      '==================================================',
      `Booking Code   : ${appt.bookingCode}`,
      `Status         : ${appt.status.toUpperCase()}`,
      `Patient Name   : ${appt.patientName}`,
      `Department     : ${appt.departmentNameKn} (${appt.departmentNameEn})`,
      `Doctor         : ${appt.doctorNameKn} (${appt.doctorNameEn})`,
      `Date           : ${appt.date} (Asia/Kolkata)`,
      `Time           : ${appt.time}`,
      `Consultation   : INR ${appt.consultationFee}`,
      `Booking Source : ${appt.bookingSource}`,
      '==================================================',
      'Note: Please arrive 15 minutes prior to your scheduled time.',
    ].join('\n');

    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `receipt_${appt.bookingCode}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">{copy.patient.title}</h1>
          <p className="text-slate-600 mt-1">
            {user.displayName} · <span className="text-slate-500">{user.email}</span>
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {(['upcoming', 'completed', 'cancelled', 'all'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              className={`px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer transition-colors ${
                activeTab === tab
                  ? 'bg-teal-700 text-white'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              {tab === 'upcoming' && copy.patient.upcoming}
              {tab === 'completed' && copy.patient.completed}
              {tab === 'cancelled' && copy.patient.cancelled}
              {tab === 'all' && (lang === 'kn' ? 'ಎಲ್ಲಾ ಇತಿಹಾಸ' : 'All History')}
            </button>
          ))}
        </div>
      </div>

      {statusMessage && (
        <div
          className={`p-4 rounded-xl border text-sm font-medium ${
            statusMessage.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {statusMessage.text}
        </div>
      )}

      {/* In-app Appointment Reminders */}
      {upcomingReminders.length > 0 && (
        <div className="p-5 bg-sky-50 border border-sky-200 rounded-2xl space-y-2">
          <div className="flex items-center gap-2 font-bold text-sky-950">
            <Bell className="w-4 h-4 text-sky-700" />
            <span>
              {lang === 'kn' ? 'ಮುಂಬರುವ ಅಪಾಯಿಂಟ್ಮೆಂಟ್ ಜ್ಞಾಪನೆಗಳು' : 'Upcoming Appointment Reminders'}
            </span>
          </div>
          <div className="grid sm:grid-cols-2 gap-3 pt-1">
            {upcomingReminders.slice(0, 4).map((r) => (
              <div key={r.appointmentId} className="p-3 bg-white border border-sky-200 rounded-xl text-sm">
                <div className="font-semibold text-slate-900">
                  {lang === 'kn' ? r.doctorNameKn : r.doctorNameEn} · {r.bookingCode}
                </div>
                <div className="text-sky-800 tabular-nums mt-0.5">
                  {formatDateDisplay(r.date, lang)} · {formatTimeDisplay(r.time, lang)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-8 items-start">
        {/* Appointments List */}
        <div className="lg:col-span-8 space-y-4">
          {filteredAppointments.length === 0 ? (
            <div className="p-10 bg-white border border-slate-200 rounded-2xl text-center text-slate-600">
              {lang === 'kn'
                ? 'ಈ ವಿಭಾಗದಲ್ಲಿ ಯಾವುದೇ ಅಪಾಯಿಂಟ್ಮೆಂಟ್‌ಗಳು ಕಂಡುಬಂದಿಲ್ಲ.'
                : 'No appointments found in this view.'}
            </div>
          ) : (
            filteredAppointments.map((appt) => (
              <div
                key={appt.appointmentId}
                className="p-6 bg-white border border-slate-200 rounded-2xl space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="text-xs text-slate-500 font-mono-tabular">
                    {appt.bookingCode} · {appt.bookingSource === 'voice' ? 'Kannada Voice AI' : 'Manual Form'}
                  </div>
                  <span
                    className={`text-xs font-bold uppercase tracking-wide ${
                      appt.status === 'confirmed'
                        ? 'text-teal-700'
                        : appt.status === 'completed'
                          ? 'text-sky-700'
                          : 'text-rose-700'
                    }`}
                  >
                    {appt.status}
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h2 className="text-xl font-bold text-slate-900">
                      {lang === 'kn' ? appt.doctorNameKn : appt.doctorNameEn}
                    </h2>
                    <p className="text-sm text-slate-600">
                      {lang === 'kn' ? appt.departmentNameKn : appt.departmentNameEn} · {appt.patientName}
                    </p>
                  </div>
                  <div className="text-left sm:text-right">
                    <div className="font-bold text-slate-900 tabular-nums">
                      {formatDateDisplay(appt.date, lang)}
                    </div>
                    <div className="text-sm text-teal-700 font-semibold tabular-nums">
                      {formatTimeDisplay(appt.time, lang)} · ₹{appt.consultationFee}
                    </div>
                  </div>
                </div>

                <div className="pt-4 border-t border-slate-100 flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleDownloadReceipt(appt)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-100 text-slate-800 text-xs font-semibold hover:bg-slate-200 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{copy.patient.receipt}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleSpeakConfirmation(appt)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-50 text-teal-900 border border-teal-200 text-xs font-semibold hover:bg-teal-100 cursor-pointer"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>{copy.patient.speakConfirmation}</span>
                  </button>

                  {appt.status === 'confirmed' && (
                    <>
                      <button
                        type="button"
                        disabled={busyId === appt.appointmentId}
                        onClick={() => setRescheduleTarget(appt)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white border border-slate-300 text-slate-800 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
                      >
                        <CalendarClock className="w-3.5 h-3.5" />
                        <span>{copy.patient.reschedule}</span>
                      </button>

                      <button
                        type="button"
                        disabled={busyId === appt.appointmentId}
                        onClick={() => void handleCancel(appt)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold hover:bg-rose-100 cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>{copy.patient.cancel}</span>
                      </button>
                    </>
                  )}
                </div>

                {rescheduleTarget?.appointmentId === appt.appointmentId && (
                  <div className="mt-4 p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold text-slate-900">
                        {lang === 'kn' ? 'ಹೊಸ ಸಮಯ ಆಯ್ಕೆಮಾಡಿ' : 'Select New Slot'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setRescheduleTarget(null)}
                        className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
                      >
                        Close
                      </button>
                    </div>
                    {availableRescheduleSlots.length === 0 ? (
                      <p className="text-xs text-slate-600">No alternative slots available for this doctor.</p>
                    ) : (
                      <div className="grid sm:grid-cols-3 gap-2">
                        {availableRescheduleSlots.map((slot) => (
                          <button
                            key={slot.slotId}
                            type="button"
                            disabled={busyId === appt.appointmentId}
                            onClick={() => void handleReschedule(slot)}
                            className="p-2.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-800 hover:border-teal-600 cursor-pointer tabular-nums"
                          >
                            {formatDateDisplay(slot.date, lang)} · {formatTimeDisplay(slot.time, lang)}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        {/* Notifications Panel */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <h2 className="text-lg font-bold text-slate-900">{copy.patient.notifications}</h2>
          {notifications.length === 0 ? (
            <p className="text-sm text-slate-500">
              {lang === 'kn' ? 'ಯಾವುದೇ ಹೊಸ ಅಧಿಸೂಚನೆಗಳಿಲ್ಲ.' : 'No notifications yet.'}
            </p>
          ) : (
            <div className="space-y-3">
              {notifications.map((n) => (
                <div
                  key={n.notificationId}
                  className={`p-3.5 rounded-xl border text-sm ${
                    n.isRead ? 'bg-slate-50 border-slate-200' : 'bg-teal-50 border-teal-200'
                  }`}
                >
                  <div className="font-semibold text-slate-900">
                    {lang === 'kn' ? n.titleKn : n.titleEn}
                  </div>
                  <div className="text-xs text-slate-600 mt-1">
                    {lang === 'kn' ? n.messageKn : n.messageEn}
                  </div>
                  {!n.isRead && (
                    <button
                      type="button"
                      onClick={() => void markNotificationRead(n.notificationId).then(onRefresh)}
                      className="text-xs font-semibold text-teal-800 mt-2 underline cursor-pointer"
                    >
                      {lang === 'kn' ? 'ಓದಿದ್ದೇನೆ ಎಂದು ಗುರುತಿಸಿ' : 'Mark as read'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

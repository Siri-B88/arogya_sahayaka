import { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  CheckCircle2,
  Database,
  Download,
  Plus,
  Search,
  ShieldAlert,
  UserPlus,
} from 'lucide-react';
import { ADMIN_EMAIL } from '../lib/firebase';
import {
  adminAddCustomSlot,
  adminSaveDoctor,
  adminToggleDepartmentActive,
  adminToggleSlotBlock,
  adminUpdateAppointmentStatus,
  fetchAllAppointmentsAdmin,
  fetchAllAuditLogsAdmin,
  seedHospitalCatalog,
} from '../lib/hospitalService';
import { addDaysToDateString, getISTDateString } from '../lib/kannadaDateParser';
import type {
  Appointment,
  AuditLog,
  AvailabilitySlot,
  Department,
  Doctor,
  Language,
} from '../types/hospital';

interface AdminDashboardPageProps {
  lang: Language;
  user: User | null;
  departments: Department[];
  doctors: Doctor[];
  slots: AvailabilitySlot[];
  isSeeded: boolean;
  onRefreshCatalog: () => Promise<void>;
}

export function AdminDashboardPage({
  lang,
  user,
  departments,
  doctors,
  slots,
  isSeeded,
  onRefreshCatalog,
}: AdminDashboardPageProps) {
  const isAdmin = Boolean(user && user.emailVerified && user.email === ADMIN_EMAIL);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [loadingAdmin, setLoadingAdmin] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [activeTab, setActiveTab] = useState<'overview' | 'doctors' | 'departments' | 'slots' | 'audit'>('overview');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'confirmed' | 'completed' | 'cancelled'>('all');
  const [adminMsg, setAdminMsg] = useState<string | null>(null);

  // Add Doctor Form State
  const [showAddDoc, setShowAddDoc] = useState(false);
  const [newDocNameEn, setNewDocNameEn] = useState('');
  const [newDocNameKn, setNewDocNameKn] = useState('');
  const [newDocDeptId, setNewDocDeptId] = useState(departments[0]?.departmentId || 'dept_general');
  const [newDocQual, setNewDocQual] = useState('MBBS, MD');
  const [newDocExp, setNewDocExp] = useState(10);
  const [newDocFee, setNewDocFee] = useState(500);

  // Add Slot State
  const [slotDocId, setSlotDocId] = useState(doctors[0]?.doctorId || '');
  const [slotDate, setSlotDate] = useState(getISTDateString());
  const [slotTime, setSlotTime] = useState('10:30');

  const loadAdminData = async () => {
    if (!isAdmin) return;
    setLoadingAdmin(true);
    try {
      const [appts, logs] = await Promise.all([
        fetchAllAppointmentsAdmin(),
        fetchAllAuditLogsAdmin(),
      ]);
      setAppointments(appts);
      setAuditLogs(logs);
    } finally {
      setLoadingAdmin(false);
    }
  };

  useEffect(() => {
    void loadAdminData();
  }, [isAdmin]);

  useEffect(() => {
    if (!slotDocId && doctors.length > 0) setSlotDocId(doctors[0].doctorId);
  }, [doctors, slotDocId]);

  const todayIST = getISTDateString();

  const stats = useMemo(() => {
    const total = appointments.length;
    const today = appointments.filter((a) => a.date === todayIST).length;
    const upcoming = appointments.filter((a) => a.status === 'confirmed' && a.date >= todayIST).length;
    const completed = appointments.filter((a) => a.status === 'completed').length;
    const cancelled = appointments.filter((a) => a.status === 'cancelled').length;
    const voice = appointments.filter((a) => a.bookingSource === 'voice').length;
    const manual = appointments.filter((a) => a.bookingSource === 'manual').length;
    return { total, today, upcoming, completed, cancelled, voice, manual };
  }, [appointments, todayIST]);

  // 7-day booking chart data
  const weeklyChartData = useMemo(() => {
    return Array.from({ length: 7 }, (_, i) => {
      const dateStr = addDaysToDateString(todayIST, i - 3);
      const count = appointments.filter((a) => a.date === dateStr).length;
      return { dateStr, label: dateStr.slice(5), count };
    });
  }, [appointments, todayIST]);

  const filteredAppointments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return appointments.filter((a) => {
      if (statusFilter !== 'all' && a.status !== statusFilter) return false;
      if (!q) return true;
      return (
        a.bookingCode.toLowerCase().includes(q) ||
        a.patientName.toLowerCase().includes(q) ||
        a.doctorNameEn.toLowerCase().includes(q) ||
        a.departmentNameEn.toLowerCase().includes(q)
      );
    });
  }, [appointments, searchQuery, statusFilter]);

  if (!isAdmin) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16">
        <div className="bg-white border border-rose-200 rounded-2xl p-8 text-center space-y-4">
          <ShieldAlert className="w-10 h-10 text-rose-700 mx-auto" />
          <h1 className="text-2xl font-bold text-slate-900">
            {lang === 'kn' ? 'ಆಡಳಿತಾಧಿಕಾರಿ ಪ್ರವೇಶ ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ' : 'Admin Access Required'}
          </h1>
          <p className="text-sm text-slate-600">
            {lang === 'kn'
              ? `ಈ ವಿಭಾಗವನ್ನು ಪ್ರವೇಶಿಸಲು ಅಧಿಕೃತ ಆಡಳಿತಾಧಿಕಾರಿ (${ADMIN_EMAIL}) Google ಖಾತೆಯಿಂದ ಲಾಗಿನ್ ಆಗಬೇಕು.`
              : `Only the verified hospital administrator (${ADMIN_EMAIL}) can access this console.`}
          </p>
        </div>
      </div>
    );
  }

  const handleSeedCatalog = async () => {
    if (!user) return;
    setSeeding(true);
    setAdminMsg(null);
    try {
      await seedHospitalCatalog(user.uid);
      await onRefreshCatalog();
      await loadAdminData();
      setAdminMsg('Seeded 8 departments, 16 doctors, and 7-day slots into Firestore.');
    } catch (err) {
      setAdminMsg(err instanceof Error ? err.message : 'Seeding failed');
    } finally {
      setSeeding(false);
    }
  };

  const handleExportCsv = () => {
    const headers = ['BookingCode', 'Date', 'Time', 'PatientName', 'Department', 'Doctor', 'Status', 'Source', 'FeeINR'];
    const rows = filteredAppointments.map((a) => [
      a.bookingCode,
      a.date,
      a.time,
      `"${a.patientName.replace(/"/g, '""')}"`,
      `"${a.departmentNameEn}"`,
      `"${a.doctorNameEn}"`,
      a.status,
      a.bookingSource,
      String(a.consultationFee),
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `arogya_appointments_${todayIST}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleCreateDoctor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !newDocNameEn.trim() || !newDocNameKn.trim()) return;
    const baseDate = getISTDateString();
    const dates = Array.from({ length: 7 }, (_, i) => addDaysToDateString(baseDate, i));
    const doctor: Doctor = {
      doctorId: `doc_custom_${Date.now()}`,
      nameEn: newDocNameEn.trim(),
      nameKn: newDocNameKn.trim(),
      departmentId: newDocDeptId,
      qualification: newDocQual.trim(),
      experienceYears: Number(newDocExp),
      consultationFee: Number(newDocFee),
      languages: ['Kannada', 'English'],
      availableDates: dates,
      availableTimeSlots: ['10:00', '11:30', '15:30', '17:30'],
      isAvailable: true,
    };
    await adminSaveDoctor(user.uid, doctor, true);
    setNewDocNameEn('');
    setNewDocNameKn('');
    setShowAddDoc(false);
    await onRefreshCatalog();
    await loadAdminData();
    setAdminMsg(`Added ${doctor.nameEn} and generated 7-day slots.`);
  };

  const maxChart = Math.max(1, ...weeklyChartData.map((d) => d.count));

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">
            {lang === 'kn' ? 'ಆಸ್ಪತ್ರೆ ಆಡಳಿತ ಡ್ಯಾಶ್‌ಬೋರ್ಡ್' : 'Hospital Admin Dashboard'}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            {user?.email} · {lang === 'kn' ? 'ಸುರಕ್ಷಿತ ಪಾತ್ರ-ಆಧಾರಿತ ನಿಯಂತ್ರಣ' : 'Role-protected Firestore Operations'}
          </p>
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            disabled={seeding}
            onClick={() => void handleSeedCatalog()}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-teal-700 text-white rounded-xl text-sm font-semibold hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
          >
            <Database className="w-4 h-4" />
            <span>
              {seeding
                ? 'Seeding...'
                : isSeeded
                  ? 'Re-Seed / Refresh 16 Doctors'
                  : 'Initialize Hospital Database (8 Depts, 16 Doctors)'}
            </span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-white border border-slate-300 text-slate-800 rounded-xl text-sm font-semibold hover:bg-slate-50 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {adminMsg && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-sm text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-700" />
          <span>{adminMsg}</span>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
        {[
          { label: 'Total', val: stats.total },
          { label: 'Today (IST)', val: stats.today },
          { label: 'Upcoming', val: stats.upcoming },
          { label: 'Completed', val: stats.completed },
          { label: 'Cancelled', val: stats.cancelled },
          { label: 'Voice / Manual', val: `${stats.voice} / ${stats.manual}` },
        ].map((k) => (
          <div key={k.label} className="p-4 bg-white border border-slate-200 rounded-xl">
            <div className="text-xs text-slate-500">{k.label}</div>
            <div className="text-2xl font-bold text-slate-900 tabular-nums mt-1">{k.val}</div>
          </div>
        ))}
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {(['overview', 'doctors', 'departments', 'slots', 'audit'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setActiveTab(tab)}
            className={`px-4 py-2 rounded-lg text-sm font-semibold capitalize cursor-pointer ${
              activeTab === tab
                ? 'bg-slate-900 text-white'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            {tab === 'overview' ? 'Appointments & Charts' : tab}
          </button>
        ))}
      </div>

      {activeTab === 'overview' && (
        <div className="space-y-8">
          {/* Weekly & Source Charts */}
          <div className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8 bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <h2 className="text-lg font-bold text-slate-900">Daily & Weekly Booking Volume</h2>
              <div className="grid grid-cols-7 gap-3 items-end h-44 pt-4">
                {weeklyChartData.map((d) => (
                  <div key={d.dateStr} className="flex flex-col items-center gap-2 h-full justify-end">
                    <span className="text-xs font-semibold text-slate-700 tabular-nums">{d.count}</span>
                    <div
                      style={{ height: `${Math.max(8, (d.count / maxChart) * 100)}%` }}
                      className="w-full max-w-[36px] bg-teal-600 rounded-t-md transition-all"
                    />
                    <span className="text-xs text-slate-500 font-mono-tabular">{d.label}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-4 bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <h2 className="text-lg font-bold text-slate-900">Voice AI vs Manual Bookings</h2>
              <div className="space-y-4 pt-2">
                <div>
                  <div className="flex justify-between text-sm mb-1">
                    <span className="font-medium text-slate-700">Kannada Voice AI</span>
                    <span className="font-bold tabular-nums">{stats.voice}</span>
                  </div>
                  <div className="h-3 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      style={{ width: `${stats.total ? (stats.voice / stats.total) * 100 : 0}%` }}
                      className="h-full bg-teal-600"
                    />
                  </div>
                </div>
                <div>
                  <div className="flex justify-between text-sm mb-1">
                    <span className="font-medium text-slate-700">Manual Form</span>
                    <span className="font-bold tabular-nums">{stats.manual}</span>
                  </div>
                  <div className="h-3 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      style={{ width: `${stats.total ? (stats.manual / stats.total) * 100 : 0}%` }}
                      className="h-full bg-sky-600"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Search & Filter Appointments Table */}
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="p-5 border-b border-slate-200 flex flex-col sm:flex-row gap-3 justify-between">
              <div className="relative flex-1 max-w-sm">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search booking code, patient, doctor..."
                  className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
                className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
              >
                <option value="all">All Statuses</option>
                <option value="confirmed">Confirmed</option>
                <option value="completed">Completed</option>
                <option value="cancelled">Cancelled</option>
              </select>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Code</th>
                    <th className="py-3 px-4 font-semibold">Patient</th>
                    <th className="py-3 px-4 font-semibold">Doctor / Dept</th>
                    <th className="py-3 px-4 font-semibold">Date & Time</th>
                    <th className="py-3 px-4 font-semibold">Source</th>
                    <th className="py-3 px-4 font-semibold">Status</th>
                    <th className="py-3 px-4 font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loadingAdmin ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-500">
                        Loading appointments...
                      </td>
                    </tr>
                  ) : filteredAppointments.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-500">
                        No appointments match the current filter.
                      </td>
                    </tr>
                  ) : (
                    filteredAppointments.map((a) => (
                      <tr key={a.appointmentId} className="hover:bg-slate-50">
                        <td className="py-3 px-4 font-mono-tabular font-semibold">{a.bookingCode}</td>
                        <td className="py-3 px-4">{a.patientName}</td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">{a.doctorNameEn}</div>
                          <div className="text-xs text-slate-500">{a.departmentNameEn}</div>
                        </td>
                        <td className="py-3 px-4 tabular-nums">
                          {a.date} · {a.time}
                        </td>
                        <td className="py-3 px-4 capitalize">{a.bookingSource}</td>
                        <td className="py-3 px-4 font-semibold capitalize">{a.status}</td>
                        <td className="py-3 px-4">
                          {a.status === 'confirmed' && user && (
                            <div className="flex gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  void adminUpdateAppointmentStatus(user.uid, a, 'completed').then(loadAdminData)
                                }
                                className="px-2.5 py-1 bg-sky-50 text-sky-800 border border-sky-200 rounded text-xs font-semibold cursor-pointer"
                              >
                                Complete
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void adminUpdateAppointmentStatus(user.uid, a, 'cancelled').then(loadAdminData)
                                }
                                className="px-2.5 py-1 bg-rose-50 text-rose-800 border border-rose-200 rounded text-xs font-semibold cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'doctors' && (
        <div className="space-y-6">
          <div className="flex justify-between items-center">
            <h2 className="text-xl font-bold text-slate-900">Manage Doctors ({doctors.length})</h2>
            <button
              type="button"
              onClick={() => setShowAddDoc((s) => !s)}
              className="inline-flex items-center gap-2 px-4 py-2 bg-teal-700 text-white rounded-xl text-sm font-semibold cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
              <span>Add Doctor</span>
            </button>
          </div>

          {showAddDoc && (
            <form onSubmit={handleCreateDoctor} className="p-6 bg-white border border-slate-200 rounded-2xl grid sm:grid-cols-3 gap-4">
              <input
                type="text"
                required
                placeholder="Name (English)"
                value={newDocNameEn}
                onChange={(e) => setNewDocNameEn(e.target.value)}
                className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
              <input
                type="text"
                required
                placeholder="Name (Kannada)"
                value={newDocNameKn}
                onChange={(e) => setNewDocNameKn(e.target.value)}
                className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
              <select
                value={newDocDeptId}
                onChange={(e) => setNewDocDeptId(e.target.value)}
                className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
              >
                {departments.map((d) => (
                  <option key={d.departmentId} value={d.departmentId}>
                    {d.nameEn}
                  </option>
                ))}
              </select>
              <input
                type="text"
                required
                placeholder="Qualification"
                value={newDocQual}
                onChange={(e) => setNewDocQual(e.target.value)}
                className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
              <input
                type="number"
                min={1}
                max={60}
                placeholder="Experience (yrs)"
                value={newDocExp}
                onChange={(e) => setNewDocExp(Number(e.target.value))}
                className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
              <div className="flex gap-2">
                <input
                  type="number"
                  min={100}
                  max={10000}
                  placeholder="Fee (INR)"
                  value={newDocFee}
                  onChange={(e) => setNewDocFee(Number(e.target.value))}
                  className="flex-1 px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
                <button
                  type="submit"
                  className="px-4 py-2 bg-slate-900 text-white rounded-lg text-sm font-semibold cursor-pointer"
                >
                  Save
                </button>
              </div>
            </form>
          )}

          <div className="grid md:grid-cols-2 gap-4">
            {doctors.map((doc) => (
              <div key={doc.doctorId} className="p-5 bg-white border border-slate-200 rounded-xl flex items-center justify-between gap-4">
                <div>
                  <div className="font-bold text-slate-900">{doc.nameKn} · {doc.nameEn}</div>
                  <div className="text-xs text-slate-600 mt-0.5">
                    {doc.qualification} · ₹{doc.consultationFee} · {doc.experienceYears} yrs
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    user &&
                    void adminSaveDoctor(
                      user.uid,
                      { ...doc, isAvailable: !doc.isAvailable },
                      false
                    ).then(onRefreshCatalog)
                  }
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                    doc.isAvailable
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                      : 'bg-rose-50 text-rose-800 border border-rose-200'
                  }`}
                >
                  {doc.isAvailable ? 'Active (Deactivate)' : 'Inactive (Activate)'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'departments' && (
        <div className="grid md:grid-cols-2 gap-4">
          {departments.map((d) => (
            <div key={d.departmentId} className="p-5 bg-white border border-slate-200 rounded-xl flex items-center justify-between gap-4">
              <div>
                <div className="font-bold text-slate-900">{d.nameKn}</div>
                <div className="text-sm text-slate-600">{d.nameEn}</div>
              </div>
              <button
                type="button"
                onClick={() =>
                  user && void adminToggleDepartmentActive(user.uid, d).then(onRefreshCatalog)
                }
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                  d.isActive
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                    : 'bg-slate-100 text-slate-600 border border-slate-200'
                }`}
              >
                {d.isActive ? 'Active' : 'Disabled'}
              </button>
            </div>
          ))}
        </div>
      )}

      {activeTab === 'slots' && (
        <div className="space-y-6">
          <div className="p-5 bg-white border border-slate-200 rounded-2xl flex flex-wrap items-end gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Doctor</label>
              <select
                value={slotDocId}
                onChange={(e) => setSlotDocId(e.target.value)}
                className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
              >
                {doctors.map((d) => (
                  <option key={d.doctorId} value={d.doctorId}>
                    {d.nameEn}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Date</label>
              <input
                type="date"
                value={slotDate}
                min={todayIST}
                onChange={(e) => setSlotDate(e.target.value)}
                className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Time (HH:MM)</label>
              <input
                type="time"
                value={slotTime}
                onChange={(e) => setSlotTime(e.target.value)}
                className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                const docObj = doctors.find((d) => d.doctorId === slotDocId);
                if (user && docObj) {
                  void adminAddCustomSlot(user.uid, docObj, slotDate, slotTime).then(onRefreshCatalog);
                }
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-teal-700 text-white rounded-lg text-sm font-semibold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add Slot</span>
            </button>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {slots
              .filter((s) => s.doctorId === slotDocId)
              .slice(0, 24)
              .map((s) => (
                <div key={s.slotId} className="p-3.5 bg-white border border-slate-200 rounded-xl flex items-center justify-between text-xs">
                  <div className="tabular-nums">
                    <div className="font-bold text-slate-900">{s.date} · {s.time}</div>
                    <div className="text-slate-500">
                      {s.isBooked ? 'Booked' : s.isBlocked ? 'Blocked' : 'Open'}
                    </div>
                  </div>
                  {!s.isBooked && (
                    <button
                      type="button"
                      onClick={() =>
                        user && void adminToggleSlotBlock(user.uid, s).then(onRefreshCatalog)
                      }
                      className="px-2.5 py-1 border border-slate-300 rounded font-semibold hover:bg-slate-50 cursor-pointer"
                    >
                      {s.isBlocked ? 'Unblock' : 'Block'}
                    </button>
                  )}
                </div>
              ))}
          </div>
        </div>
      )}

      {activeTab === 'audit' && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="py-3 px-4 font-semibold">Action</th>
                <th className="py-3 px-4 font-semibold">Collection</th>
                <th className="py-3 px-4 font-semibold">Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {auditLogs.map((log) => (
                <tr key={log.logId}>
                  <td className="py-3 px-4 font-mono-tabular text-xs font-semibold">{log.action}</td>
                  <td className="py-3 px-4 text-xs text-slate-500">{log.targetCollection}</td>
                  <td className="py-3 px-4 text-slate-700">{log.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { Globe, Menu, X } from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ADMIN_EMAIL, auth, googleProvider } from './lib/firebase';
import { buildSeedDoctors, buildSeedSlots, SEED_DEPARTMENTS } from './lib/hospitalSeedData';
import {
  ensureUserProfile,
  fetchHospitalCatalog,
  fetchUserAppointments,
  fetchUserNotifications,
} from './lib/hospitalService';
import { t } from './lib/i18n';
import { AboutProjectPage } from './pages/AboutProjectPage';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { AiDiagnosticsPage } from './pages/AiDiagnosticsPage';
import { ContactPage } from './pages/ContactPage';
import { DoctorsPage } from './pages/DoctorsPage';
import { HomePage } from './pages/HomePage';
import { ManualBookingPage } from './pages/ManualBookingPage';
import { PatientDashboardPage } from './pages/PatientDashboardPage';
import { VoiceAssistantPage } from './pages/VoiceAssistantPage';
import type {
  AppNotification,
  Appointment,
  AvailabilitySlot,
  Department,
  Doctor,
  Language,
} from './types/hospital';

type PageId =
  | 'home'
  | 'doctors'
  | 'appointments'
  | 'assistant'
  | 'my-appointments'
  | 'contact'
  | 'about'
  | 'admin'
  | 'diagnostics';

const FALLBACK_DOCTORS = buildSeedDoctors();
const FALLBACK_SLOTS = buildSeedSlots(FALLBACK_DOCTORS);

function AppContent() {
  const [lang, setLang] = useState<Language>('kn');
  const [page, setPage] = useState<PageId>('home');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [departments, setDepartments] = useState<Department[]>(SEED_DEPARTMENTS);
  const [doctors, setDoctors] = useState<Doctor[]>(FALLBACK_DOCTORS);
  const [slots, setSlots] = useState<AvailabilitySlot[]>(FALLBACK_SLOTS);
  const [isSeeded, setIsSeeded] = useState(false);

  const [userAppointments, setUserAppointments] = useState<Appointment[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  const [preselectedDept, setPreselectedDept] = useState<string | undefined>(undefined);
  const [preselectedDoctor, setPreselectedDoctor] = useState<string | undefined>(undefined);

  const copy = t(lang);
  const isAdmin = Boolean(user && user.emailVerified && user.email === ADMIN_EMAIL);

  const refreshCatalog = useCallback(async () => {
    try {
      const cat = await fetchHospitalCatalog();
      if (cat.isSeeded) {
        setDepartments(cat.departments);
        setDoctors(cat.doctors);
        setSlots(cat.slots);
        setIsSeeded(true);
      } else {
        setDepartments(SEED_DEPARTMENTS);
        setDoctors(FALLBACK_DOCTORS);
        setSlots(FALLBACK_SLOTS);
        setIsSeeded(false);
      }
    } catch {
      // Keep fallback read-only catalog if offline or unseeded
    }
  }, []);

  const refreshUserData = useCallback(async (currentUser: User | null) => {
    if (!currentUser) {
      setUserAppointments([]);
      setNotifications([]);
      return;
    }
    try {
      const [appts, notifs] = await Promise.all([
        fetchUserAppointments(currentUser.uid),
        fetchUserNotifications(currentUser.uid),
      ]);
      setUserAppointments(appts);
      setNotifications(notifs);
    } catch {
      // Handled by handleFirestoreError logging
    }
  }, []);

  useEffect(() => {
    void refreshCatalog();
  }, [refreshCatalog]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (firebaseUser) {
        void ensureUserProfile(firebaseUser, lang).catch(() => undefined);
        void refreshUserData(firebaseUser);
      } else {
        setUserAppointments([]);
        setNotifications([]);
      }
    });
    return unsub;
  }, [lang, refreshUserData]);

  const handleSignIn = async () => {
    await signInWithPopup(auth, googleProvider);
  };

  const handleSignOut = async () => {
    await signOut(auth);
    if (page === 'admin' || page === 'diagnostics') {
      setPage('home');
    }
  };

  const navigateTo = (target: string, opts?: { departmentId?: string; doctorId?: string }) => {
    setPreselectedDept(opts?.departmentId);
    setPreselectedDoctor(opts?.doctorId);
    setPage(target as PageId);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const navItems: Array<{ id: PageId; label: string }> = [
    { id: 'home', label: copy.nav.home },
    { id: 'doctors', label: copy.nav.doctors },
    { id: 'appointments', label: copy.nav.appointments },
    { id: 'assistant', label: copy.nav.assistant },
    { id: 'my-appointments', label: copy.nav.myAppointments },
    { id: 'contact', label: copy.nav.contact },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-40 bg-white border-b border-slate-200 no-print">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-6">
          <button
            type="button"
            onClick={() => navigateTo('home')}
            className="text-lg font-bold tracking-tight text-teal-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copy.brand}
          </button>

          <nav className="hidden xl:flex items-center gap-5 text-sm font-medium text-slate-700">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTo(item.id)}
                className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
                  page === item.id
                    ? 'border-teal-700 text-teal-800 font-semibold'
                    : 'border-transparent hover:text-slate-950'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            {authReady && (
              user ? (
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="px-4 py-2 text-xs sm:text-sm font-semibold bg-slate-100 text-slate-800 rounded-lg hover:bg-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copy.nav.logout}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleSignIn()}
                  className="px-4 py-2 text-xs sm:text-sm font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copy.nav.login}
                </button>
              )
            )}

            <button
              type="button"
              aria-label="Toggle menu"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="xl:hidden p-2 rounded-lg border border-slate-200 text-slate-700 cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="xl:hidden bg-white border-t border-slate-200 px-4 py-3 space-y-1">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTo(item.id)}
                className={`block w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium ${
                  page === item.id ? 'bg-teal-50 text-teal-800 font-semibold' : 'text-slate-700'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        )}
      </header>

      {/* Utility Sub-Bar: Language Toggle, About, and Admin Links */}
      <div className="bg-white border-b border-slate-200 no-print">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-4 text-slate-600">
            <button
              type="button"
              onClick={() => navigateTo('about')}
              className={`hover:text-teal-800 cursor-pointer ${page === 'about' ? 'font-semibold text-teal-800 underline' : ''}`}
            >
              {copy.nav.about}
            </button>
            {isAdmin && (
              <>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => navigateTo('admin')}
                  className={`hover:text-teal-800 cursor-pointer ${page === 'admin' ? 'font-semibold text-teal-800 underline' : ''}`}
                >
                  {copy.nav.admin}
                </button>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => navigateTo('diagnostics')}
                  className={`hover:text-teal-800 cursor-pointer ${page === 'diagnostics' ? 'font-semibold text-teal-800 underline' : ''}`}
                >
                  {copy.nav.diagnostics}
                </button>
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Globe className="w-3.5 h-3.5 text-slate-500" />
            <div className="inline-flex p-0.5 bg-slate-100 rounded-lg border border-slate-200">
              <button
                type="button"
                onClick={() => setLang('kn')}
                className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                  lang === 'kn' ? 'bg-white text-teal-800 shadow-xs' : 'text-slate-600'
                }`}
              >
                ಕನ್ನಡ
              </button>
              <button
                type="button"
                onClick={() => setLang('en')}
                className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                  lang === 'en' ? 'bg-white text-teal-800 shadow-xs' : 'text-slate-600'
                }`}
              >
                English
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <main className="flex-1">
        {page === 'home' && (
          <HomePage
            lang={lang}
            departments={departments}
            doctors={doctors}
            slots={slots}
            onNavigate={navigateTo}
          />
        )}
        {page === 'doctors' && (
          <DoctorsPage
            lang={lang}
            departments={departments}
            doctors={doctors}
            slots={slots}
            initialDepartmentId={preselectedDept}
            onBookDoctor={(departmentId, doctorId) =>
              navigateTo('appointments', { departmentId, doctorId })
            }
          />
        )}
        {page === 'appointments' && (
          <ManualBookingPage
            lang={lang}
            user={user}
            departments={departments}
            doctors={doctors}
            slots={slots}
            initialDepartmentId={preselectedDept}
            initialDoctorId={preselectedDoctor}
            onSignIn={handleSignIn}
            onBookingCompleted={async () => {
              await Promise.all([refreshCatalog(), refreshUserData(user)]);
            }}
          />
        )}
        {page === 'assistant' && (
          <VoiceAssistantPage
            lang={lang}
            user={user}
            departments={departments}
            doctors={doctors}
            slots={slots}
            userAppointments={userAppointments}
            onSignIn={handleSignIn}
            onBookingCompleted={async () => {
              await Promise.all([refreshCatalog(), refreshUserData(user)]);
            }}
            onNavigateManual={() => navigateTo('appointments')}
          />
        )}
        {page === 'my-appointments' && (
          <PatientDashboardPage
            lang={lang}
            user={user}
            appointments={userAppointments}
            notifications={notifications}
            slots={slots}
            onSignIn={handleSignIn}
            onRefresh={async () => {
              await Promise.all([refreshCatalog(), refreshUserData(user)]);
            }}
          />
        )}
        {page === 'contact' && <ContactPage lang={lang} />}
        {page === 'about' && <AboutProjectPage lang={lang} />}
        {page === 'admin' && (
          <AdminDashboardPage
            lang={lang}
            user={user}
            departments={departments}
            doctors={doctors}
            slots={slots}
            isSeeded={isSeeded}
            onRefreshCatalog={refreshCatalog}
          />
        )}
        {page === 'diagnostics' && (
          <AiDiagnosticsPage
            lang={lang}
            user={user}
            catalogCount={{
              departments: departments.length,
              doctors: doctors.length,
              slots: slots.length,
            }}
          />
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="bg-white border-t border-slate-200 py-8 no-print">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-500">
          <div>
            <span className="font-semibold text-slate-800">ಆರೋಗ್ಯ ಸಹಾಯಕ (Arogya Sahayaka)</span> · Academic Project Demonstration with Fictional Hospital Data
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <button type="button" onClick={() => navigateTo('about')} className="hover:text-slate-800 cursor-pointer">
              {copy.nav.about}
            </button>
            <button type="button" onClick={() => navigateTo('contact')} className="hover:text-slate-800 cursor-pointer">
              {copy.nav.contact}
            </button>
            <span>Time Zone: Asia/Kolkata</span>
          </div>
        </div>
      </footer>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}

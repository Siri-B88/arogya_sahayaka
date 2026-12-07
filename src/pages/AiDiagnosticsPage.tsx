import { useState } from 'react';
import type { User } from 'firebase/auth';
import { Activity, CheckCircle2, Play, ShieldAlert, XCircle } from 'lucide-react';
import { ADMIN_EMAIL, testFirestoreConnection } from '../lib/firebase';
import type { DiagnosticTestResult, Language } from '../types/hospital';

interface AiDiagnosticsPageProps {
  lang: Language;
  user: User | null;
  catalogCount: { departments: number; doctors: number; slots: number };
}

const DIAGNOSTIC_TESTS = [
  { id: 'connectivity', label: '1. Sarvam API Connectivity' },
  { id: 'stt', label: '2. Kannada Speech-to-Text (saaras:v4)' },
  { id: 'tts', label: '3. Kannada Text-to-Speech (bulbul:v4-flash)' },
  { id: 'chat', label: '4. Kannada Conversational AI (sarvam-105b-conversations)' },
  { id: 'translate', label: '5. Kannada-English Translation (mayura:v1)' },
  { id: 'firestore', label: '6. Firestore Connectivity' },
  { id: 'workflow', label: '7. Complete Voice Booking Workflow' },
] as const;

export function AiDiagnosticsPage({ lang, user, catalogCount }: AiDiagnosticsPageProps) {
  const isAdmin = Boolean(user && user.emailVerified && user.email === ADMIN_EMAIL);
  const [results, setResults] = useState<Record<string, DiagnosticTestResult>>({});
  const [runningId, setRunningId] = useState<string | null>(null);

  if (!isAdmin) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16">
        <div className="bg-white border border-rose-200 rounded-2xl p-8 text-center space-y-4">
          <ShieldAlert className="w-10 h-10 text-rose-700 mx-auto" />
          <h1 className="text-2xl font-bold text-slate-900">AI Diagnostics — Admin Only</h1>
          <p className="text-sm text-slate-600">
            {lang === 'kn'
              ? `ಈ ಪರೀಕ್ಷಾ ಪುಟವು ಕೇವಲ ಆಡಳಿತಾಧಿಕಾರಿಗೆ (${ADMIN_EMAIL}) ಮಾತ್ರ ಲಭ್ಯವಿದೆ.`
              : `Sign in with the verified admin account (${ADMIN_EMAIL}) to run live Sarvam AI & Firestore diagnostics.`}
          </p>
        </div>
      </div>
    );
  }

  const runSingleTest = async (testId: string) => {
    setRunningId(testId);
    const start = performance.now();
    try {
      if (testId === 'firestore') {
        const fsCheck = await testFirestoreConnection();
        const latencyMs = Math.round(performance.now() - start);
        setResults((prev) => ({
          ...prev,
          firestore: {
            testId: 'firestore',
            name: 'Firestore Connectivity',
            status: fsCheck.ok ? 'pass' : 'fail',
            latencyMs,
            model: 'cloud-firestore',
            details: fsCheck.ok
              ? `Connected. Loaded ${catalogCount.departments} departments, ${catalogCount.doctors} doctors, ${catalogCount.slots} slots.`
              : fsCheck.error || 'Firestore connection failed.',
          },
        }));
        return;
      }

      const token = await user!.getIdToken();
      const res = await fetch('/api/diagnostics/run', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ testType: testId }),
      });

      const data = await res.json();
      if (!res.ok || !data.result) {
        setResults((prev) => ({
          ...prev,
          [testId]: {
            testId,
            name: testId,
            status: 'fail',
            latencyMs: Math.round(performance.now() - start),
            model: 'sarvam-ai',
            details: data?.messageEn || `HTTP ${res.status}`,
            errorCode: data?.errorCode,
          },
        }));
      } else {
        setResults((prev) => ({ ...prev, [testId]: data.result as DiagnosticTestResult }));
      }
    } catch (err) {
      setResults((prev) => ({
        ...prev,
        [testId]: {
          testId,
          name: testId,
          status: 'fail',
          latencyMs: Math.round(performance.now() - start),
          model: 'network',
          details: err instanceof Error ? err.message : 'Diagnostic request failed.',
        },
      }));
    } finally {
      setRunningId(null);
    }
  };

  const runAll = async () => {
    for (const item of DIAGNOSTIC_TESTS) {
      await runSingleTest(item.id);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">AI Diagnostics</h1>
          <p className="text-slate-600 mt-1">
            Live verification of Sarvam AI models and Firestore connectivity (no credentials exposed)
          </p>
        </div>

        <button
          type="button"
          disabled={runningId !== null}
          onClick={() => void runAll()}
          className="inline-flex items-center gap-2 px-5 py-3 bg-teal-700 text-white rounded-xl font-semibold hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
        >
          <Activity className="w-4 h-4" />
          <span>Run All Diagnostics</span>
        </button>
      </div>

      <div className="space-y-3">
        {DIAGNOSTIC_TESTS.map((item) => {
          const res = results[item.id];
          const isRunning = runningId === item.id;
          return (
            <div
              key={item.id}
              className="p-5 bg-white border border-slate-200 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="space-y-1">
                <div className="font-bold text-slate-900">{item.label}</div>
                {res ? (
                  <div className="text-sm text-slate-600 space-y-1">
                    <div className="flex flex-wrap items-center gap-3 text-xs">
                      <span
                        className={`inline-flex items-center gap-1 font-bold ${
                          res.status === 'pass' ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {res.status === 'pass' ? (
                          <CheckCircle2 className="w-4 h-4" />
                        ) : (
                          <XCircle className="w-4 h-4" />
                        )}
                        {res.status.toUpperCase()}
                      </span>
                      <span className="font-mono-tabular">Latency: {res.latencyMs} ms</span>
                      <span className="font-mono-tabular">Model: {res.model}</span>
                      {res.errorCode && <span className="text-rose-700">Code: {res.errorCode}</span>}
                    </div>
                    <p className="text-xs text-slate-700 break-words">{res.details}</p>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">Not tested yet in this session.</p>
                )}
              </div>

              <button
                type="button"
                disabled={runningId !== null}
                onClick={() => void runSingleTest(item.id)}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 text-white rounded-lg text-xs font-semibold hover:bg-slate-800 disabled:opacity-40 cursor-pointer shrink-0"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{isRunning ? 'Running...' : 'Run Test'}</span>
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

import { useMemo, useState } from 'react';
import { Calendar, Search, Stethoscope } from 'lucide-react';
import { formatTimeDisplay } from '../lib/kannadaDateParser';
import type { AvailabilitySlot, Department, Doctor, Language } from '../types/hospital';

interface DoctorsPageProps {
  lang: Language;
  departments: Department[];
  doctors: Doctor[];
  slots: AvailabilitySlot[];
  initialDepartmentId?: string;
  onBookDoctor: (departmentId: string, doctorId: string) => void;
}

export function DoctorsPage({
  lang,
  departments,
  doctors,
  slots,
  initialDepartmentId = 'all',
  onBookDoctor,
}: DoctorsPageProps) {
  const [selectedDept, setSelectedDept] = useState<string>(initialDepartmentId);
  const [searchQuery, setSearchQuery] = useState('');

  const filteredDoctors = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return doctors.filter((doc) => {
      if (selectedDept !== 'all' && doc.departmentId !== selectedDept) return false;
      if (!q) return true;
      const dept = departments.find((d) => d.departmentId === doc.departmentId);
      return (
        doc.nameEn.toLowerCase().includes(q) ||
        doc.nameKn.toLowerCase().includes(q) ||
        doc.qualification.toLowerCase().includes(q) ||
        (dept?.nameEn.toLowerCase().includes(q) ?? false) ||
        (dept?.nameKn.toLowerCase().includes(q) ?? false)
      );
    });
  }, [doctors, departments, selectedDept, searchQuery]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">
            {lang === 'kn' ? 'ಆಸ್ಪತ್ರೆ ವೈದ್ಯರು ಮತ್ತು ಸಮಯಗಳು' : 'Hospital Doctors & Availability'}
          </h1>
          <p className="text-slate-600 mt-1">
            {lang === 'kn'
              ? 'ವಿಭಾಗದ ಪ್ರಕಾರ ಹುಡುಕಿ ಮತ್ತು ಲಭ್ಯವಿರುವ ಅಪಾಯಿಂಟ್ಮೆಂಟ್ ಸಮಯವನ್ನು ಆಯ್ಕೆಮಾಡಿ'
              : 'Filter by clinical department and choose an available outpatient slot'}
          </p>
        </div>

        <div className="relative w-full md:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={lang === 'kn' ? 'ವೈದ್ಯರು ಅಥವಾ ವಿಭಾಗ ಹುಡುಕಿ...' : 'Search doctor or department...'}
            className="w-full pl-10 pr-4 py-2.5 bg-white border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
        </div>
      </div>

      {/* Department Filter Tabs */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setSelectedDept('all')}
          className={`px-3.5 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
            selectedDept === 'all'
              ? 'bg-teal-700 text-white'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          {lang === 'kn' ? 'ಎಲ್ಲಾ ವಿಭಾಗಗಳು' : 'All Departments'}
        </button>
        {departments.map((dept) => (
          <button
            key={dept.departmentId}
            type="button"
            onClick={() => setSelectedDept(dept.departmentId)}
            className={`px-3.5 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
              selectedDept === dept.departmentId
                ? 'bg-teal-700 text-white'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            {lang === 'kn' ? dept.nameKn : dept.nameEn}
          </button>
        ))}
      </div>

      {/* Doctors Grid */}
      {filteredDoctors.length === 0 ? (
        <div className="p-10 bg-white border border-slate-200 rounded-xl text-center text-slate-600">
          {lang === 'kn' ? 'ಯಾವುದೇ ವೈದ್ಯರು ಕಂಡುಬಂದಿಲ್ಲ.' : 'No doctors match your search criteria.'}
        </div>
      ) : (
        <div className="grid md:grid-cols-2 gap-6">
          {filteredDoctors.map((doc) => {
            const dept = departments.find((d) => d.departmentId === doc.departmentId);
            const openSlots = slots.filter(
              (s) => s.doctorId === doc.doctorId && !s.isBooked && !s.isBlocked
            );
            return (
              <div
                key={doc.doctorId}
                className="p-6 bg-white border border-slate-200 rounded-xl flex flex-col justify-between gap-5"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                    <span>
                      {dept?.nameKn} · {dept?.nameEn}
                    </span>
                    <span className={doc.isAvailable ? 'text-teal-700 font-semibold' : 'text-rose-700 font-semibold'}>
                      {doc.isAvailable
                        ? lang === 'kn'
                          ? 'ಲಭ್ಯವಿದ್ದಾರೆ'
                          : 'Available'
                        : lang === 'kn'
                          ? 'ಲಭ್ಯವಿಲ್ಲ'
                          : 'Unavailable'}
                    </span>
                  </div>

                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <h2 className="text-xl font-bold text-slate-900">{doc.nameKn}</h2>
                      <p className="text-sm font-medium text-slate-700">{doc.nameEn}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-lg font-bold text-slate-900 tabular-nums">
                        ₹{doc.consultationFee}
                      </div>
                      <div className="text-xs text-slate-500">
                        {lang === 'kn' ? 'ಶುಲ್ಕ' : 'Consultation'}
                      </div>
                    </div>
                  </div>

                  <div className="text-sm text-slate-600 flex flex-wrap items-center gap-2 pt-1">
                    <span className="inline-flex items-center gap-1.5">
                      <Stethoscope className="w-4 h-4 text-sky-700" />
                      {doc.qualification}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {doc.experienceYears} {lang === 'kn' ? 'ವರ್ಷ ಅನುಭವ' : 'years experience'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{doc.languages.join(', ')}</span>
                  </div>
                </div>

                <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="text-xs text-slate-600">
                    <span className="font-semibold text-slate-800">
                      {lang === 'kn' ? 'ದಿನದ ಸಮಯಗಳು: ' : 'Daily times: '}
                    </span>
                    {doc.availableTimeSlots.slice(0, 4).map((tm) => formatTimeDisplay(tm, lang)).join(' · ')}
                    <div className="mt-1 text-teal-700 font-medium tabular-nums">
                      {openSlots.length} {lang === 'kn' ? 'ಖಾಲಿ ಸಮಯಗಳು ಲಭ್ಯ' : 'open slots this week'}
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={!doc.isAvailable}
                    onClick={() => onBookDoctor(doc.departmentId, doc.doctorId)}
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] rounded-xl bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 disabled:bg-slate-300 disabled:cursor-not-allowed transition-colors cursor-pointer shrink-0"
                  >
                    <Calendar className="w-4 h-4" />
                    <span>{lang === 'kn' ? 'ಬುಕ್ ಮಾಡಿ' : 'Book Appointment'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

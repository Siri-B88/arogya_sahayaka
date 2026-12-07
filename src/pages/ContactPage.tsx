import { Clock, MapPin, Phone, ShieldAlert } from 'lucide-react';
import type { Language } from '../types/hospital';

export function ContactPage({ lang }: { lang: Language }) {
  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div>
        <h1 className="text-3xl font-bold text-slate-900">
          {lang === 'kn' ? 'ಸಂಪರ್ಕಿಸಿ · ಆಸ್ಪತ್ರೆ ಮಾಹಿತಿ' : 'Contact & Hospital Information'}
        </h1>
        <p className="text-slate-600 mt-1">
          {lang === 'kn'
            ? 'ಶೈಕ್ಷಣಿಕ ಪ್ರದರ್ಶನಕ್ಕಾಗಿ ಕಾಲ್ಪನಿಕ ಆಸ್ಪತ್ರೆ ವಿಳಾಸ ಮತ್ತು ಸಹಾಯವಾಣಿ'
            : 'Fictional hospital campus details for academic demonstration'}
        </p>
      </div>

      <div className="grid lg:grid-cols-12 gap-8 items-stretch">
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="space-y-4 text-sm">
            <div className="flex items-start gap-3">
              <MapPin className="w-5 h-5 text-teal-700 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold text-slate-900">
                  {lang === 'kn' ? 'ಆರೋಗ್ಯ ಸಹಾಯಕ ಆಸ್ಪತ್ರೆ (ಕಾಲ್ಪನಿಕ)' : 'Arogya Sahayaka Specialty Hospital (Fictional)'}
                </div>
                <div className="text-slate-600 mt-0.5">
                  #42, Jayanagar 4th Block, Bengaluru, Karnataka 560011
                </div>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <Clock className="w-5 h-5 text-teal-700 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold text-slate-900">
                  {lang === 'kn' ? 'ಹೊರರೋಗಿ (OPD) ಸಮಯ' : 'Outpatient Clinic Hours (Asia/Kolkata)'}
                </div>
                <div className="text-slate-600 mt-0.5 tabular-nums">
                  Monday – Sunday · 09:00 AM – 06:30 PM IST
                </div>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <Phone className="w-5 h-5 text-teal-700 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold text-slate-900">
                  {lang === 'kn' ? 'ಸಹಾಯವಾಣಿ (ಪ್ರದರ್ಶನ)' : 'Helpdesk (Demonstration)'}
                </div>
                <div className="text-slate-600 mt-0.5 tabular-nums">080-2000-0108 (Demo)</div>
              </div>
            </div>
          </div>

          <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl flex items-start gap-3 text-sm text-rose-950">
            <ShieldAlert className="w-5 h-5 text-rose-700 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold">
                {lang === 'kn' ? 'ತುರ್ತು ವೈದ್ಯಕೀಯ ಸಹಾಯ' : 'Emergency Medical Disclaimer'}
              </div>
              <p className="mt-1">
                {lang === 'kn'
                  ? 'ಈ ವೇದಿಕೆಯು ವೈದ್ಯಕೀಯ ರೋಗನಿರ್ಣಯ ಅಥವಾ ಚಿಕಿತ್ಸಾ ಸಲಹೆ ನೀಡುವುದಿಲ್ಲ. ತುರ್ತು ಪರಿಸ್ಥಿತಿಯಲ್ಲಿ ತಕ್ಷಣ 108 ಗೆ ಕರೆ ಮಾಡಿ.'
                  : 'This platform does not provide medical diagnosis or treatment advice. For medical emergencies, call 108 immediately.'}
              </p>
            </div>
          </div>
        </div>

        <div className="lg:col-span-6">
          <div className="h-72 lg:h-full min-h-[280px] rounded-2xl overflow-hidden border border-slate-200 bg-slate-100">
            <img
              src="/src/assets/images/campus_medical_center_1796580899826.jpg"
              alt="Arogya Sahayaka hospital campus exterior"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
        </div>
      </div>
    </div>
  );
}

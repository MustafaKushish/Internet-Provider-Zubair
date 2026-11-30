import React, { useState } from 'react';
import { Crosshair, ExternalLink, Loader2, MapPin, X } from 'lucide-react';
import { formatLatLng, navigationUrl, parseLatLng, type LatLng } from '../utils/geo';

/** موقع على الخريطة: GPS من الهاتف عند التركيب، أو لصق رابط خرائط / إحداثيات */
export const LocationField: React.FC<{ value: LatLng | null; onChange: (v: LatLng | null) => void; label?: string }> = ({ value, onChange, label = 'الموقع على الخريطة' }) => {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const gps = () => {
    if (!navigator.geolocation) { setErr('هذا الجهاز لا يدعم تحديد الموقع.'); return; }
    setBusy(true); setErr(null);
    navigator.geolocation.getCurrentPosition(
      p => { setBusy(false); onChange({ lat: Math.round(p.coords.latitude * 1e6) / 1e6, lng: Math.round(p.coords.longitude * 1e6) / 1e6 }); },
      e => { setBusy(false); setErr(e.code === 1 ? 'اسمح للمتصفح بالوصول إلى الموقع ثم أعد المحاولة.' : 'تعذر تحديد الموقع. جرّب في مكان مفتوح.'); },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  };
  const paste = (t: string) => {
    setText(t);
    const p = parseLatLng(t);
    if (p) { onChange(p); setText(''); setErr(null); }
  };

  return (
    <div className="space-y-1.5">
      <span className="block text-xs font-semibold text-slate-300">{label}</span>
      {value ? (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 text-emerald-200 flex items-center gap-1" dir="ltr"><MapPin className="w-3.5 h-3.5" /> {formatLatLng(value)}</span>
          <a href={navigationUrl(value)} target="_blank" rel="noreferrer" className="px-2.5 py-1.5 rounded-lg bg-slate-800 text-slate-200 flex items-center gap-1"><ExternalLink className="w-3.5 h-3.5" /> افتح في الخرائط</a>
          <button type="button" onClick={() => onChange(null)} className="px-2.5 py-1.5 rounded-lg bg-slate-800 text-slate-300 flex items-center gap-1 cursor-pointer"><X className="w-3.5 h-3.5" /> امسح</button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={gps} disabled={busy} className="h-10 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-100 flex items-center gap-1.5 cursor-pointer disabled:opacity-60">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Crosshair className="w-4 h-4 text-cyan-300" />} موقعي الحالي
          </button>
          <input value={text} onChange={e => paste(e.target.value)} placeholder="أو الصق رابط خرائط أو إحداثيات" dir="ltr"
            autoCapitalize="none" autoCorrect="off" spellCheck={false}
            className="flex-1 min-w-[12rem] h-10 bg-slate-950 border border-slate-700 rounded-lg px-3 text-xs text-white focus:outline-none focus:border-cyan-500" />
        </div>
      )}
      {text && !parseLatLng(text) && <p className="text-xs text-amber-300">لم أجد إحداثيات في هذا النص.</p>}
      {err && <p className="text-xs text-rose-300">{err}</p>}
    </div>
  );
};

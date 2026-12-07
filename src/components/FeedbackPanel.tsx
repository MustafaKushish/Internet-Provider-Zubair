import React from 'react';
import { MessageSquare, Star } from 'lucide-react';
import type { Feedback } from '../types/isp';
import { STAR_LABELS } from '../utils/feedback';

/**
 * طلب تقييم بالواتساب ثم تسجيل رد المشترك (1–5 نجوم).
 * يُستعمل في بطاقة البلاغ (بعد الحل) وفي ملف المشترك (بعد التركيب).
 */
export const FeedbackPanel: React.FC<{
  title: string;
  feedback?: Feedback;
  onSend: () => void;
  onRate: (stars: number) => void;
}> = ({ title, feedback, onSend, onRate }) => {
  const stars = feedback?.stars || 0;
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-2.5 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-bold text-slate-200 flex-1">{title}</span>
        <button type="button" onClick={onSend}
          className="h-9 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-emerald-300 flex items-center gap-1.5 cursor-pointer">
          <MessageSquare className="w-3.5 h-3.5" />{feedback?.sentAt ? 'أرسل الطلب مجدداً' : 'اطلب التقييم بالواتساب'}
        </button>
      </div>
      {(feedback?.sentAt || stars > 0) && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-slate-400">{stars ? 'تقييم المشترك:' : 'سجّل الرقم الذي ردّ به:'}</span>
          <div className="flex" role="radiogroup" aria-label="تقييم المشترك">
            {[1, 2, 3, 4, 5].map(n => (
              <button key={n} type="button" role="radio" aria-checked={stars === n} aria-label={`${n} — ${STAR_LABELS[n]}`} onClick={() => onRate(n)}
                className="p-1 cursor-pointer">
                <Star className={`w-5 h-5 ${n <= stars ? (stars <= 2 ? 'text-rose-400 fill-rose-400' : 'text-amber-300 fill-amber-300') : 'text-slate-600'}`} />
              </button>
            ))}
          </div>
          {stars > 0 && <span className={`text-[11px] font-bold ${stars <= 2 ? 'text-rose-300' : 'text-amber-200'}`}>{STAR_LABELS[stars]}</span>}
          {!stars && feedback?.sentAt && <span className="text-[11px] text-slate-500" dir="ltr">{feedback.sentAt}</span>}
        </div>
      )}
      {stars > 0 && stars <= 2 && <p className="text-[11px] text-rose-300">تقييم منخفض: اتصل بالمشترك واسأله عن السبب.</p>}
    </div>
  );
};

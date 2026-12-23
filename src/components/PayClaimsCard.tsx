import React, { useState } from 'react';
import { CheckCircle2, CreditCard } from 'lucide-react';
import type { PayClaim, PaymentRecord, Subscriber, SystemSettings } from '../types/isp';
import { formatCurrency, getRemainingDebt } from '../utils/storage';
import { claimRoute, recentReceipt, type OpenClaim } from '../utils/payClaims';

interface Props {
  items: OpenClaim[];
  payments: PaymentRecord[];
  currency: SystemSettings['currency'];
  onReceived: (claim: PayClaim, sub: Subscriber) => void;
  onClose: (claim: PayClaim, status: 'already' | 'rejected') => void;
}

const FEW = 3;

/** بلاغات «دفعت» التي تنتظر التأكيد: فوق الرئيسية في الوضعين (المكتب فقط) */
export const PayClaimsCard: React.FC<Props> = ({ items, payments, currency, onReceived, onClose }) => {
  const [all, setAll] = useState(false);
  if (!items.length) return null;
  const money = (n: number) => formatCurrency(n, currency);
  return (
    <section aria-label="دفعات تنتظر التأكيد" className="max-w-5xl mx-auto mb-5 bg-slate-900 border border-slate-700 rounded-2xl p-4 space-y-3">
      <div>
        <h2 className="text-lg font-bold text-white flex items-center gap-2"><CreditCard className="w-5 h-5 text-cyan-300" /> أبلغوا أنهم دفعوا</h2>
        <p className="text-sm text-slate-400">افتح سوبر كي وتأكد أن المبلغ وصل، ثم أكّده هنا. الوصل يُنشأ بعد التأكيد فقط.</p>
      </div>
      <ul className="space-y-2">
        {(all ? items : items.slice(0, FEW)).map(({ claim, sub }) => {
          const debt = getRemainingDebt(sub);
          const before = recentReceipt(claim, payments);
          return (
            <li key={claim.id} className="rounded-xl bg-slate-950/50 border border-slate-700 p-3 flex flex-wrap items-center gap-3">
              <div className="flex-1 min-w-52">
                <p className="text-base font-bold text-white">{sub.name} <span className="text-cyan-200 tabular-nums" dir="ltr">{money(claim.amount)}</span></p>
                <p className="text-sm text-slate-400">
                  {claim.date}{claim.note ? ` • حوّل باسم: ${claim.note}` : ''} • {debt > 0 ? <>عليه <span dir="ltr">{money(debt)}</span></> : 'لا دين عليه'}
                </p>
                {before && (
                  <p className="text-sm text-amber-200 mt-1">انتبه: سُجّل له وصل {before.receiptNumber} بمبلغ <span dir="ltr">{money(before.amount)}</span> في {before.date}. تأكد أنه ليس نفس التحويل.</p>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => onReceived(claim, sub)}
                  className="min-h-11 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold flex items-center gap-1.5 cursor-pointer">
                  <CheckCircle2 className="w-4 h-4" /> {claimRoute(claim.amount, debt) === 'payment' ? 'وصل المبلغ' : 'وصل المبلغ، جدّد'}
                </button>
                {before && (
                  <button type="button" onClick={() => onClose(claim, 'already')} className="min-h-11 px-3 rounded-xl bg-slate-800 border border-slate-700 text-slate-100 text-sm font-semibold cursor-pointer">مسجّل سابقاً</button>
                )}
                <button type="button" onClick={() => onClose(claim, 'rejected')} className="min-h-11 px-3 rounded-xl bg-slate-800 border border-slate-700 text-slate-100 text-sm font-semibold cursor-pointer">لم يصل</button>
              </div>
            </li>
          );
        })}
      </ul>
      {!all && items.length > FEW && (
        <button type="button" onClick={() => setAll(true)} className="w-full min-h-11 rounded-xl bg-slate-800 border border-slate-700 text-slate-100 text-sm font-semibold cursor-pointer">اعرض الكل ({items.length})</button>
      )}
    </section>
  );
};

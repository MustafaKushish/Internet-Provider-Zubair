import React from 'react';

/** توقيع المطوّر (إعلان): رابط يفتح في المتصفح، وفي تطبيق ويندوز في المتصفح الافتراضي */
export const DEVELOPER = { name: 'Code Kontor', url: 'https://codekontor.net', host: 'codekontor.net' } as const;
export const CREDIT_LABEL = 'تصميم وتطوير:';

export const PoweredBy: React.FC<{ className?: string }> = ({ className = '' }) => (
  <p className={`text-xs text-slate-400 ${className}`}>
    {CREDIT_LABEL}{' '}
    <a href={DEVELOPER.url} target="_blank" rel="noopener" dir="ltr" className="font-semibold text-cyan-300 hover:text-cyan-200 underline-offset-2 hover:underline">
      {DEVELOPER.name}
    </a>
  </p>
);

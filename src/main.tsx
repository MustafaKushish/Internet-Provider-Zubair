import React from 'react';
import {createRoot} from 'react-dom/client';
import { parsePortalPath } from './utils/portal';
import App from './App.tsx';
import { StorageBlocked } from './components/StorageWarning';
import { OtherWindow } from './components/OtherWindow';
import { DialogHost } from './components/ui/Dialogs';
import { setupOverlayExitAnimations } from './components/ui/overlayExit';
import './index.css';
import { setupPwa } from './pwa';
import { watchForUpdates } from './utils/appUpdate';
import { initLocalDb } from './utils/localDb';
import { requestTakeover, takeoverRequested, takeWindow, waitForWindow } from './utils/oneWindow';
import { PREVIEW_MODE } from './sync/api';
import { applyUiScale, loadUiScale } from './utils/uiScale';

applyUiScale(loadUiScale());
setupPwa();
setupOverlayExitAnimations();

// صفحة المشترك العامة (/k/…): بدون دخول ولا مزامنة، تُحمَّل وحدها
const portal = parsePortalPath(location.pathname);
const CustomerPortal = React.lazy(() => import('./components/CustomerPortal').then(m => ({ default: m.CustomerPortal })));

const root = createRoot(document.getElementById('root')!);
const showApp = () => root.render(<><App /><DialogHost /></>);

if (portal) {
  root.render(<React.Suspense fallback={null}><CustomerPortal id={portal.id} sig={portal.sig} /></React.Suspense>);
} else {
  watchForUpdates();
  // بيانات الجهاز تُحمَّل إلى الذاكرة أولاً، ثم يُعرض التطبيق
  const start = () => {
    let lost = false;
    void initLocalDb(PREVIEW_MODE, unsaved => {
      lost = true;
      root.render(<OtherWindow moved unsaved={unsaved} onUse={() => { requestTakeover(); location.reload(); }} />);
    }).then(ok => { if (lost) return; if (ok) showApp(); else root.render(<StorageBlocked onContinue={showApp} />); });
  };
  // نافذة واحدة فعالة لكل جهاز (المعاينة بلا هذا القيد)
  if (PREVIEW_MODE) start();
  else if (takeoverRequested()) takeWindow(start);
  else waitForWindow(start, () => root.render(<OtherWindow onUse={() => takeWindow(start)} />));
}

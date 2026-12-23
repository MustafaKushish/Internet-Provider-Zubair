import React from 'react';
import {createRoot} from 'react-dom/client';
import { parsePortalPath } from './utils/portal';
import App from './App.tsx';
import { StorageBlocked } from './components/StorageWarning';
import { DialogHost } from './components/ui/Dialogs';
import { setupOverlayExitAnimations } from './components/ui/overlayExit';
import './index.css';
import { setupPwa } from './pwa';
import { initLocalDb } from './utils/localDb';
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
  // بيانات الجهاز تُحمَّل إلى الذاكرة أولاً، ثم يُعرض التطبيق
  void initLocalDb(PREVIEW_MODE).then(ok => { if (ok) showApp(); else root.render(<StorageBlocked onContinue={showApp} />); });
}

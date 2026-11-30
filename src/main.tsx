import React from 'react';
import {createRoot} from 'react-dom/client';
import { parsePortalPath } from './utils/portal';
import App from './App.tsx';
import { DialogHost } from './components/ui/Dialogs';
import { setupOverlayExitAnimations } from './components/ui/overlayExit';
import './index.css';
import { setupPwa } from './pwa';
import { applyUiScale, loadUiScale } from './utils/uiScale';

applyUiScale(loadUiScale());
setupPwa();
setupOverlayExitAnimations();

// صفحة المشترك العامة (/k/…): بدون دخول ولا مزامنة، تُحمَّل وحدها
const portal = parsePortalPath(location.pathname);
const CustomerPortal = React.lazy(() => import('./components/CustomerPortal').then(m => ({ default: m.CustomerPortal })));

createRoot(document.getElementById('root')!).render(
  portal ? (
    <React.Suspense fallback={null}><CustomerPortal id={portal.id} sig={portal.sig} /></React.Suspense>
  ) : (
    <>
      <App />
      <DialogHost />
    </>
  ),
);

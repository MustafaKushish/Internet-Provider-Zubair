/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo } from 'react';
import {
  Subscriber,
  PaymentRecord,
  SupportTicket,
  UpstreamProvider,
  SystemSettings,
  StaffUser,
  TowerPoint,
  Expense,
  Device,
  Lead,
  CashClose,
  PayClaim,
  InstallmentPlan,
  UserRole
} from './types/isp';
import {
  loadSubscribers,
  saveSubscribers,
  loadPayments,
  savePayments,
  loadTickets,
  saveTickets,
  loadProviders,
  saveProviders,
  loadSettings,
  saveSettings,
  loadActiveStaffUser,
  saveActiveStaffUser,
  exportSubscribersToExcel,
  formatCurrency,
  calculateSubscriptionStatus,
  calculatePaymentStatus,
  generateWhatsAppLink,
  getWhatsAppTemplates,
  loadTowers,
  saveTowers,
  loadExpenses,
  saveExpenses,
  loadDevices,
  saveDevices,
  loadLeads,
  saveLeads,
  loadCashCloses,
  saveCashCloses,
  loadPayClaims,
  savePayClaims,
  getRemainingDebt,
  getDaysRemaining,
  refreshSubscriberStatus,
  nextReceiptNumber,
  nextTicketNumber,
  normalizeNameKey
} from './utils/storage';
import { todayStr, addMonthsToDateStr, parseLocalDate, uid, diffDays } from './utils/dates';
import {
  checkAndTriggerExpiryNotifications,
  getNotificationPermission
} from './utils/notifications';
import {
  INITIAL_SUBSCRIBERS,
  INITIAL_PAYMENTS,
  INITIAL_TICKETS,
  INITIAL_PROVIDERS,
  INITIAL_SETTINGS,
  INITIAL_STAFF_USERS
} from './data/initialData';

// Components & Modals
import { Header, SubNav, TAB_ORDER } from './components/Header';
import { useDeviceActions } from './hooks/useDeviceActions';
import { canAccessTab, canSeeMoney, canUseAdvisor } from '../shared/access';
import { AdvisorFab } from './components/AdvisorFab';
import { PoweredBy } from './components/PoweredBy';
import { ViewLoader } from './components/ui/ViewLoader';
import { pushTabHistory, setTabBackHandler } from './components/ui/backStack';
import { useUndo } from './hooks/useUndo';
import { UndoBar } from './components/UndoBar';
import { SimpleHomeView } from './components/views/SimpleHomeView';
import { SubscriberModal } from './components/SubscriberModal';
import { QuickRenewModal } from './components/QuickRenewModal';
import { WhatsAppReminderModal } from './components/WhatsAppReminderModal';
import { ReceiptModal } from './components/ReceiptModal';
import { QiPayHost } from './components/QiPayModal';
import { TicketModal } from './components/TicketModal';
import { ExcelImportModal } from './components/ExcelImportModal';
import { PaymentHistoryModal } from './components/PaymentHistoryModal';
import { UserLoginModal } from './components/UserLoginModal';
import { LockScreen } from './components/LockScreen';
import { ProviderModal } from './components/ProviderModal';
import { TowerModal } from './components/TowerModal';
import { ForcePasswordChange } from './components/ForcePasswordChange';
import { SyncStatusBadge } from './components/SyncStatusBadge';
import { PayClaimsCard } from './components/PayClaimsCard';
import { claimReceiptId, claimRoute, closeClaim, openClaims } from './utils/payClaims';
import { mergeMaintenanceDone } from '../shared/maintenance';
import { StorageWarning } from './components/StorageWarning';
import { UpdateBanner } from './components/UpdateBanner';
import { QuickSearch } from './components/QuickSearch';
import { SubscriberProfile } from './components/SubscriberProfile';
import { DataHealthPanel } from './components/DataHealthPanel';
import { backupReminder, backupSnoozedUntil, daysAgoAr, snoozeBackupReminder } from './utils/backup';
import { authApi, usersApi, getToken, setToken, setRemembered, isRemembered, ApiError, PREVIEW_MODE, apiRequest } from './sync/api';
import { setPortalSigs } from './utils/portal';
import { clearNotices } from './utils/notificationCenter';
import { keepProtected, redact } from '../shared/techView';
import { FullDataWait } from './components/FullDataWait';
import { refreshPush } from './utils/push';
import { useCloudSync } from './sync/useCloudSync';

// Views
// التقارير تحتوي على مكتبة الرسوم البيانية؛ تُحمَّل عند فتح التبويب فقط
const ReportsView = React.lazy(() => import('./components/views/ReportsView').then(m => ({ default: m.ReportsView })));
// المستشار الذكي يُحمَّل عند فتح التبويب فقط
const CashView = React.lazy(() => import('./components/views/CashView').then(m => ({ default: m.CashView })));
import { NO_TOWER_LABEL, normTower } from './utils/towers';
import { withRemainingDebt } from './utils/debt';
import { splitImportDuplicates } from './utils/importDedupe';
import { addDebt, applyDebtAdjustment, buildPayment, buildRenewal, reversePayment, type RenewalInput } from './utils/ledger';
import { pendingReferrals } from './utils/marketing';
import { planAlertCount } from './utils/marketingPlan';
import { buildAlerts } from './utils/alerts';
import { downTowerNames, getTowerState, subscribeTowers } from './utils/towerMonitor';
import { useTowerMonitor } from './hooks/useTowerMonitor';
import { usePersist } from './hooks/usePersist';
import { useRecordHandlers } from './hooks/useRecordHandlers';
import { loanedDevicesOf } from './utils/devices';
import { dueLabel, dueTasks, taskLabel } from './utils/maintenance';
import { CASH_ALERT_HOUR, openHandovers } from './utils/cashClose';
import { markSent as markFeedbackSent, rate as rateFeedback } from './utils/feedback';
import { DebtModal } from './components/DebtModal';
import { appConfirm, notify } from './components/ui/Dialogs';

import {
  MapView, DevicesView, LeadsView, HomeView, MoreView, SubscribersView, DebtsView, MarketingView, DashboardView, RemindersView, TicketsView, ProvidersView, UsersManagementView, TowersView, SettingsView, AuditLogView, preloadViews,
} from './components/views/registry';

export default function App() {
  const [subscribers, setSubscribers] = useState<Subscriber[]>(() => loadSubscribers(loadSettings().warningDaysBeforeExpiry));
  const [payments, setPayments] = useState<PaymentRecord[]>(loadPayments);
  const [tickets, setTickets] = useState<SupportTicket[]>(loadTickets);
  const [providers, setProviders] = useState<UpstreamProvider[]>(loadProviders);
  const [settings, setSettings] = useState<SystemSettings>(loadSettings);
  // قائمة الموظفين تأتي من الخادم بعد تسجيل الدخول (بدون كلمات مرور)
  const [staffUsers, setStaffUsers] = useState<StaffUser[]>([]);
  const [currentUser, setCurrentUser] = useState<StaffUser>(loadActiveStaffUser);
  const [towerPoints, setTowerPoints] = useState<TowerPoint[]>(loadTowers);
  const [expenses, setExpenses] = useState<Expense[]>(loadExpenses);
  const [devices, setDevices] = useState<Device[]>(loadDevices);
  const [leads, setLeads] = useState<Lead[]>(loadLeads);
  const [cashCloses, setCashCloses] = useState<CashClose[]>(loadCashCloses);
  const [payClaims, setPayClaims] = useState<PayClaim[]>(loadPayClaims);
  /** فتح التسويق مباشرة على حملة (من لوحة المؤشرات) */
  const [marketingSegment, setMarketingSegment] = useState<'lost' | undefined>(undefined);

  // الوضع البسيط (شاشة واحدة بأزرار كبيرة) يُحفظ لكل مستخدم على هذا الجهاز، ويبدأ مفعلاً
  const simpleKey = `sas_simple_mode_${currentUser.username}`;
  const readSimple = () => {
    try { return localStorage.getItem(simpleKey) !== 'off'; } catch { return true; }
  };
  const [simpleMode, setSimpleModeRaw] = useState<boolean>(readSimple);
  useEffect(() => { setSimpleModeRaw(readSimple()); }, [simpleKey]);
  const setSimpleMode = (on: boolean) => {
    setSimpleModeRaw(on);
    try { localStorage.setItem(simpleKey, on ? 'on' : 'off'); } catch { /* الوضع يبقى لهذه الجلسة فقط */ }
    window.scrollTo({ top: 0 });
  };

  useEffect(preloadViews, []);

  const [activeTab, setActiveTabRaw] = useState<string>('home');
  // اتجاه حركة دخول القسم: من جهة التبويب الجديد في شريط التنقل (من اليمين لليسار)
  const [viewDir, setViewDir] = useState<1 | -1>(1);
  // لا يمكن فتح تبويب غير مسموح لدور المستخدم الحالي
  const showTab = (tab: string) => {
    const next = canAccessTab(currentUser.role, tab) ? tab : 'home';
    setViewDir(TAB_ORDER.indexOf(next) >= TAB_ORDER.indexOf(activeTab) ? 1 : -1);
    setActiveTabRaw(next);
    return next;
  };
  const setActiveTab = (tab: string) => pushTabHistory(showTab(tab));
  // زر رجوع في الهاتف/المتصفح يعود للقسم السابق
  const showTabRef = React.useRef(showTab);
  showTabRef.current = showTab;
  useEffect(() => {
    pushTabHistory(activeTab, true);
    setTabBackHandler(tab => showTabRef.current(tab));
    return () => setTabBackHandler(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const safeActiveTab = canAccessTab(currentUser.role, activeTab) ? activeTab : 'home';
  // الحملة المختارة من اللوحة تُستعمل مرة واحدة: عند مغادرة التسويق يعود لفتح «التخطيط»
  useEffect(() => { if (safeActiveTab !== 'marketing') setMarketingSegment(undefined); }, [safeActiveTab]);

  const [isTowerModalOpen, setIsTowerModalOpen] = useState(false);
  const [towerToEdit, setTowerToEdit] = useState<TowerPoint | null>(null);
  // مشترك جديد من قائمة المهتمين
  const [subscriberPrefill, setSubscriberPrefill] = useState<{ lead: Lead; data: Partial<Subscriber> } | null>(null);

  // Modals state
  const [isSubscriberModalOpen, setIsSubscriberModalOpen] = useState(false);
  const [subscriberToEdit, setSubscriberToEdit] = useState<Subscriber | null>(null);

  const [isRenewModalOpen, setIsRenewModalOpen] = useState(false);
  const [subscriberToRenew, setSubscriberToRenew] = useState<Subscriber | null>(null);
  /** بلاغ «دفعت» يُؤكَّد الآن بالتجديد */
  const [claimToRenew, setClaimToRenew] = useState<PayClaim | null>(null);

  const [isWhatsAppModalOpen, setIsWhatsAppModalOpen] = useState(false);
  const [subscriberForWhatsApp, setSubscriberForWhatsApp] = useState<Subscriber | null>(null);
  const [whatsAppDefaultTab, setWhatsAppDefaultTab] = useState<any>('expiry');

  const [isReceiptModalOpen, setIsReceiptModalOpen] = useState(false);
  const [subscriberForReceipt, setSubscriberForReceipt] = useState<Subscriber | null>(null);
  const [receiptCustomAmount, setReceiptCustomAmount] = useState<number | undefined>(undefined);

  const [isTicketModalOpen, setIsTicketModalOpen] = useState(false);
  const [ticketToEdit, setTicketToEdit] = useState<SupportTicket | null>(null);

  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [ticketPrefillSubscriberId, setTicketPrefillSubscriberId] = useState<string | null>(null);

  const [isHistoryModalOpen, setIsHistoryModalOpen] = useState(false);
  const [subscriberForHistory, setSubscriberForHistory] = useState<Subscriber | null>(null);

  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);
  const [isQuickSearchOpen, setIsQuickSearchOpen] = useState(false);
  const [profileSubscriberId, setProfileSubscriberId] = useState<string | null>(null);
  // تذكير النسخ الاحتياطي حسب آخر نسخة على الخادم (undefined = لم نعرف بعد)
  const [serverBackupAt, setServerBackupAt] = useState<number | null | undefined>(undefined);
  const [backupSnooze, setBackupSnooze] = useState(backupSnoozedUntil);
  const [backupBusy, setBackupBusy] = useState(false);

  const [isProviderModalOpen, setIsProviderModalOpen] = useState(false);
  const [providerToEdit, setProviderToEdit] = useState<UpstreamProvider | null>(null);

  // Security Lock & Inactivity Auto-logout (60 minutes)
  // By default when opening the app, username and password are required
  // «تذكرني على هذا الجهاز» (localStorage) يبقي الدخول بعد إغلاق التطبيق؛ بدونه لا يبقى إلا ما دامت الصفحة مفتوحة (sessionStorage)
  const hasActiveSession = () =>
    PREVIEW_MODE || (!!getToken() && (isRemembered() || sessionStorage.getItem('sas_plus_authenticated_session') === 'active'));
  const [isLocked, setIsLocked] = useState<boolean>(() => !hasActiveSession());
  const [lockReason, setLockReason] = useState<'manual' | 'inactivity' | 'auth_required' | 'session_expired' | null>(() => {
    return hasActiveSession() ? null : 'auth_required';
  });

  const [forceOpenAddUserModal, setForceOpenAddUserModal] = useState(false);

  // البحث السريع: Ctrl+K (أو ⌘K) من أي مكان، أو «/» خارج حقول الكتابة
  useEffect(() => {
    if (isLocked) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsQuickSearchOpen(true);
      } else if (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setIsQuickSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isLocked]);

  useEffect(() => {
    // الجهاز المحفوظ لا يُقفل بسبب الخمول (القفل اليدوي «خروج» يبقى متاحاً)
    if (isLocked || PREVIEW_MODE || isRemembered()) return;

    let timeoutId: any;

    const resetInactivityTimer = () => {
      clearTimeout(timeoutId);
      timeoutId = setTimeout(() => {
        lockApp('inactivity');
      }, 60 * 60 * 1000); // 60 minutes of no activity
    };

    const activityEvents = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll', 'click'];
    activityEvents.forEach(evt => window.addEventListener(evt, resetInactivityTimer, { passive: true }));

    // Start timer
    resetInactivityTimer();

    return () => {
      clearTimeout(timeoutId);
      activityEvents.forEach(evt => window.removeEventListener(evt, resetInactivityTimer));
    };
  }, [isLocked]);

  // القفل = إنهاء الجلسة على الخادم أيضاً؛ البيانات غير المرفوعة تبقى على الجهاز وتُرفع بعد الدخول
  function lockApp(reason: 'manual' | 'inactivity' | 'session_expired') {
    if (PREVIEW_MODE) {
      notify('وضع المعاينة: لا يوجد تسجيل دخول أو خروج. بعد النشر على Cloudflare يعمل الدخول بكلمة المرور.', 'info');
      return;
    }
    if (getToken()) authApi.logout().catch(() => undefined);
    setToken(null);
    setRemembered(false);
    sessionStorage.removeItem('sas_plus_authenticated_session');
    setIsLocked(true);
    setLockReason(reason);
  }

  const handleLogout = () => lockApp('manual');

  const refreshStaffUsers = () => {
    usersApi.list().then(r => setStaffUsers(r.users)).catch(() => undefined);
  };

  // يُستدعى بعد نجاح تسجيل الدخول على الخادم (رمز الجلسة محفوظ مسبقاً)
  const handleUnlock = (user: StaffUser) => {
    setCurrentUser(user);
    saveActiveStaffUser(user);
    setActiveTabRaw('home');
    sessionStorage.setItem('sas_plus_authenticated_session', 'active');
    setIsLocked(false);
    setLockReason(null);
    if (!user.mustChangePassword) refreshStaffUsers();
  };

  // عند إعادة تحميل الصفحة: التأكد من أن الجلسة ما زالت صالحة (بدون إنترنت نكمل بالبيانات المحفوظة)
  useEffect(() => {
    if (PREVIEW_MODE) {
      const previewAdmin = { ...INITIAL_STAFF_USERS[0], mustChangePassword: false };
      setCurrentUser(previewAdmin);
      setStaffUsers([previewAdmin]);
      return;
    }
    if (isLocked) return;
    authApi.me()
      .then(r => {
        setCurrentUser(r.user);
        saveActiveStaffUser(r.user);
        if (!r.user.mustChangePassword) refreshStaffUsers();
      })
      .catch((e: ApiError) => {
        if (e.status === 401) lockApp('session_expired');
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // حفظ كل البيانات على الجهاز عند كل تغيير (قبل المزامنة: ما تستعيده المزامنة يُكتب بعدها)
  usePersist(subscribers, saveSubscribers);
  usePersist(payments, savePayments);
  usePersist(tickets, saveTickets);
  usePersist(providers, saveProviders);
  usePersist(settings, saveSettings);
  usePersist(currentUser, saveActiveStaffUser);
  usePersist(towerPoints, saveTowers);
  usePersist(expenses, saveExpenses);
  usePersist(devices, saveDevices);
  usePersist(leads, saveLeads);
  usePersist(cashCloses, saveCashCloses);
  usePersist(payClaims, savePayClaims);

  // ---------- المزامنة مع الخادم ----------
  const settingsAsList = useMemo(() => [{ ...settings, id: 'main' }], [settings]);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const { status: syncStatus, syncNow, waitingForFullData } = useCloudSync({
    role: currentUser.role,
    enabled: !PREVIEW_MODE && !isLocked && !currentUser.mustChangePassword,
    sources: {
      subscribers: {
        value: subscribers,
        set: setSubscribers,
        save: saveSubscribers,
        fromServer: (d: any) => refreshSubscriberStatus(d as Subscriber, settings.warningDaysBeforeExpiry),
      },
      payments: { value: payments, set: setPayments, save: savePayments },
      tickets: { value: tickets, set: setTickets, save: saveTickets },
      providers: { value: providers, set: setProviders, save: saveProviders },
      towers: { value: towerPoints, set: setTowerPoints, save: saveTowers },
      expenses: { value: expenses, set: setExpenses, save: saveExpenses },
      devices: { value: devices, set: setDevices, save: saveDevices },
      leads: { value: leads, set: setLeads, save: saveLeads },
      cashCloses: { value: cashCloses, set: setCashCloses, save: saveCashCloses },
      payClaims: { value: payClaims, set: setPayClaims, save: savePayClaims },
      settings: {
        value: settingsAsList,
        save: ([main]: any[]) => {
          if (!main) return;
          const { id: _id, ...rest } = main;
          saveSettings({ ...INITIAL_SETTINGS, ...rest });
        },
        set: (updater: any) => setSettings(prev => {
          const list = typeof updater === 'function' ? updater([{ ...prev, id: 'main' }]) : updater;
          const main = list.find((x: any) => x.id === 'main');
          if (!main) return prev;
          const { id: _id, ...rest } = main;
          return { ...INITIAL_SETTINGS, ...rest };
        }),
      },
    },
    onAuthError: () => lockApp('session_expired'),
    onViewChanged: view => {
      if (view !== 'tech') return;
      // جهاز كان للمكتب: ما بقي عليه خارج البيانات وفيه مبالغ يُمسح أيضاً
      clearNotices();
      setPortalSigs({});
      try { localStorage.removeItem('sas_plus_advisor_chat_v1'); sessionStorage.removeItem('sas_undo_stack_v1'); } catch { /* التخزين غير متاح */ }
    },
    onRecovered: n => setSyncNotice(`استُعيدت بيانات كانت ناقصة على هذا الجهاز (${n} سجل). لم يُحذف شيء من الخادم.`),
    onRejected: msgs => setSyncNotice(`تم إلغاء تغيير لم يقبله الخادم: ${msgs.join(' ')}`),
  });

  // إعادة حساب الحالات عند تغيير أيام التنبيه، ومرة كل ساعة (لتحديث الحالات بعد منتصف الليل)
  useEffect(() => {
    const recompute = () =>
      setSubscribers(prev => prev.map(s => refreshSubscriberStatus(s, settings.warningDaysBeforeExpiry)));
    recompute();
    const intervalId = setInterval(recompute, 60 * 60 * 1000);
    return () => clearInterval(intervalId);
  }, [settings.warningDaysBeforeExpiry]);

  // بعد الدخول (أو فتح التطبيق المحفوظ): نتأكد أن هذا الجهاز ما زال مسجلاً لإشعارات الخلفية
  useEffect(() => {
    if (!isLocked && !PREVIEW_MODE && currentUser.role !== 'technician') void refreshPush();
  }, [isLocked, currentUser.id]);

  // روابط صفحة المشترك في رسائل الواتساب: التواقيع من الخادم (للمكتب فقط)، تُحدَّث عند تغيّر عدد المشتركين
  useEffect(() => {
    if (isLocked || PREVIEW_MODE || currentUser.role === 'technician') return;
    const t = setTimeout(() => {
      apiRequest<{ sigs: Record<string, string> }>('/api/portal/sigs').then(r => setPortalSigs(r.sigs)).catch(() => undefined);
    }, 1500);
    return () => clearTimeout(t);
  }, [isLocked, currentUser.id, subscribers.length]);

  // آخر نسخة على الخادم (للمدير): تُقرأ عند الدخول وعند عودة الاتصال
  useEffect(() => {
    if (currentUser.role !== 'admin' || PREVIEW_MODE || isLocked) return;
    let alive = true;
    const check = () => apiRequest<{ backups: Array<{ at: number }> }>('/api/backups')
      .then(r => { if (alive) setServerBackupAt(r.backups?.length ? Math.max(...r.backups.map(b => b.at)) : null); })
      .catch(() => undefined);
    void check();
    window.addEventListener('online', check);
    return () => { alive = false; window.removeEventListener('online', check); };
  }, [currentUser.role, currentUser.id, isLocked]);
  const backupState = backupReminder(serverBackupAt, Date.now(), backupSnooze);


  // Automatically check and trigger browser notifications for subscribers about to expire if permission granted
  useEffect(() => {
    if (getNotificationPermission() === 'granted') {
      checkAndTriggerExpiryNotifications(subscribers, settings, false);
    }
  }, [subscribers, settings.warningDaysBeforeExpiry]);

  // قائمة الأبراج للاختيار والفلترة: المسجلة أولاً، ثم أسماء موجودة عند مشتركين ولم تُسجَّل بعد
  const towers = React.useMemo(() => {
    const registered = towerPoints.map(t => normTower(t.name)).filter(Boolean);
    const known = new Set(registered);
    const orphans = new Set<string>();
    subscribers.forEach(s => {
      const n = normTower(s.towerName);
      if (n && !known.has(n)) orphans.add(n);
    });
    return [...registered, ...[...orphans].sort((x, y) => x.localeCompare(y, 'ar'))];
  }, [subscribers, towerPoints]);

  const canEditTowers = currentUser.role === 'admin' || currentUser.role === 'accountant';

  // يسجّل اسم برج جديد تلقائياً عند استخدامه لأول مرة (من نموذج المشترك أو النقل الجماعي)
  const ensureTowerRegistered = (name: string) => {
    const n = normTower(name);
    if (!n || !canEditTowers) return;
    setTowerPoints(prev => prev.some(t => normTower(t.name) === n)
      ? prev
      : [...prev, { id: uid('tow'), name: n }]);
  };

  // نقل مشتركين محددين إلى برج (أو بدون برج عند الاسم الفارغ)
  // التراجع عن العمليات: للمدير فقط (begin يُستدعى في أول كل عملية تغيّر البيانات)
  const { begin: beginUndo, undo: handleUndo, last: lastUndo, count: undoCount } = useUndo({
    enabled: currentUser.role === 'admin' && !isLocked,
    state: { subscribers, payments, tickets, providers, towers: towerPoints, expenses, devices, leads, cashCloses, payClaims },
    setters: { subscribers: setSubscribers, payments: setPayments, tickets: setTickets, providers: setProviders, towers: setTowerPoints, expenses: setExpenses, devices: setDevices, leads: setLeads, cashCloses: setCashCloses, payClaims: setPayClaims },
    by: currentUser.name,
  });

  const handleAssignTower = (subscriberIds: string[], towerName: string) => {
    const ids = new Set(subscriberIds);
    const n = normTower(towerName);
    beginUndo(`نقل ${ids.size} مشترك إلى ${n || NO_TOWER_LABEL}`);
    setSubscribers(prev => prev.map(s => ids.has(s.id) ? { ...s, towerName: n } : s));
    ensureTowerRegistered(n);
    notify(`تم نقل ${ids.size} مشترك إلى ${n || NO_TOWER_LABEL}.`, 'success');
  };

  // طلب فتح قائمة المشتركين مفلترة على برج معيّن (من تبويب الأبراج)
  const [towerFilterRequest, setTowerFilterRequest] = useState<{ name: string; nonce: number } | null>(null);


  // آخر وصل مطابق للمشترك المعروض في نافذة الطباعة
  const receiptPayment = React.useMemo(() => {
    if (!subscriberForReceipt) return undefined;
    const subPays = payments
      .filter(p => p.subscriberId === subscriberForReceipt.id)
      .sort((a, b) => b.date.localeCompare(a.date) || (b.receiptNumber || '').localeCompare(a.receiptNumber || ''));
    if (receiptCustomAmount !== undefined) {
      // مبلغ بلا وصل مطابق: البون يعرض المبلغ نفسه، لا وصلاً آخر
      return subPays.find(p => p.amount === receiptCustomAmount);
    }
    return subPays[0];
  }, [subscriberForReceipt, receiptCustomAmount, payments]);

  // Overall statistics
  // المؤرشفون (غادروا) خارج الإحصائيات والتذكيرات والأبراج، ويبقون في البحث والتقارير
  const activeSubscribers = React.useMemo(() => subscribers.filter(s => !s.archived), [subscribers]);

  const stats = React.useMemo(() => {
    const subscribers = activeSubscribers;
    const totalSubscribers = subscribers.length;
    const activeCount = subscribers.filter(s => s.status === 'active').length;
    const expiringSoonCount = subscribers.filter(s => s.status === 'expiring_soon').length;
    const expiredCount = subscribers.filter(s => s.status === 'expired').length;

    const totalSales = subscribers.reduce((acc, s) => acc + s.salePrice, 0);
    const totalWholesale = subscribers.reduce((acc, s) => acc + s.costPrice, 0);
    const totalProfit = totalSales - totalWholesale;

    const totalDebts = subscribers.reduce((acc, s) => acc + getRemainingDebt(s), 0);
    const openTicketsCount = tickets.filter(t => t.status === 'open' || t.status === 'in_progress').length;

    return {
      totalSubscribers,
      activeCount,
      expiringSoonCount,
      expiredCount,
      totalProfit,
      totalDebts,
      openTicketsCount,
    };
  }, [activeSubscribers, tickets]);

  // أرشفة مشتركين غادروا أو إعادتهم (للمدير فقط، والخادم يفرض ذلك)
  const handleArchive = (ids: string[], archive: boolean, reason?: string) => {
    if (currentUser.role !== 'admin') {
      notify('أرشفة المشتركين مخصصة للمدير العام فقط.', 'error');
      return;
    }
    beginUndo(archive ? `أرشفة ${ids.length} مشترك` : `إعادة ${ids.length} مشترك من الأرشيف`);
    const set = new Set(ids);
    const now = new Date().toISOString();
    setSubscribers(prev => prev.map(s => {
      if (!set.has(s.id)) return s;
      const { archived: _a, archivedAt: _b, archivedBy: _c, archiveReason: _d, ...rest } = s;
      return archive ? { ...rest, archived: true, archivedAt: now, archivedBy: currentUser.name, archiveReason: reason || undefined } : rest;
    }));
    notify(archive ? `تمت أرشفة ${ids.length} مشترك. تجدهم في فلتر «مؤرشف».` : `تمت إعادة ${ids.length} مشترك من الأرشيف.`, 'success');
    if (archive) {
      const loaned = ids.flatMap(id => loanedDevicesOf(devices, id));
      if (loaned.length) notify(`استرجع الأجهزة المعارة: ${loaned.map(d => `${d.model}${d.subscriberName ? ` (${d.subscriberName})` : ''}`).join('، ')}`, 'warning');
    }
  };

  // البلاغات والأجهزة والمهتمون
  const {
    handleSaveTicket, handleQuickResolveTicket, handleQuickCloseTicket, handleDeleteTicket, handleTicketFeedback,
    handleSaveDevices, handleDeleteDevice, handleSaveLead, handleDeleteLead, handleConvertLead,
  } = useRecordHandlers({
    currentUser, beginUndo, setTickets, setDevices, setLeads,
    openNewSubscriber: (lead, data) => {
      setSubscriberToEdit(null);
      setSubscriberPrefill({ lead, data });
      setIsSubscriberModalOpen(true);
    },
  });

  // Handlers: Subscribers
  const handleSaveSubscriber = (subData: Partial<Subscriber>) => {
    beginUndo(subData.id ? `تعديل المشترك ${subData.name || ''}` : `إضافة مشترك ${subData.name || ''}`);
    const warn = settings.warningDaysBeforeExpiry;
    if (subData.towerName !== undefined) {
      subData = { ...subData, towerName: normTower(subData.towerName) };
      ensureTowerRegistered(subData.towerName || '');
    }
    if (subData.id) {
      // المبلغ المدفوع لا يُعدَّل من نموذج المشترك؛ أي دفعة تمر عبر سجل الدفعات حتى يبقى الدفتر مطابقاً
      const { paidAmount: _ignoredPaid, ...rest } = subData;
      setSubscribers(prev => prev.map(s => {
        if (s.id === subData.id) {
          const next = { ...s, ...(rest as Subscriber), paidAmount: s.paidAmount };
          return refreshSubscriberStatus(canSeeMoney(currentUser.role) ? next : keepProtected('subscribers', s, next), warn);
        }
        return s;
      }));
    } else {
      const today = todayStr();
      const subId = uid('sub');
      const cycleId = uid('cycle');
      const paid = Math.max(0, Number(subData.paidAmount) || 0);
      const draft: Subscriber = {
        id: subId,
        name: subData.name || 'مشترك جديد',
        phone: subData.phone || '',
        username: subData.username || `user_${Date.now().toString().slice(-6)}`,
        password: subData.password || '',
        upstreamProvider: subData.upstreamProvider || 'إيرثلنك (Earthlink)',
        planName: subData.planName || 'ستاندرد (Standard)',
        costPrice: subData.costPrice ?? 24000,
        salePrice: subData.salePrice ?? 35000,
        paidAmount: paid,
        startDate: subData.startDate || today,
        expiryDate: subData.expiryDate || addMonthsToDateStr(subData.startDate || today, 1),
        status: 'active',
        paymentStatus: 'pending',
        towerName: normTower(subData.towerName),
        ipAddress: subData.ipAddress || '',
        macAddress: subData.macAddress || '',
        address: subData.address || '',
        notes: subData.notes || '',
        createdAt: today,
        lastPaymentDate: paid > 0 ? today : undefined,
        cycleMonths: 1,
        carriedDebt: 0,
        currentCycleId: cycleId,
        // حقول التسويق: «جاء عن طريق»، «انتقل من شبكة أخرى»، وعرض المشتركين الجدد (خصم الشهر الأول)
        ...(subData.referredBy ? { referredBy: subData.referredBy } : {}),
        ...(subData.switchedFrom ? { switchedFrom: subData.switchedFrom } : {}),
        ...(subData.cycleDiscount && subData.cycleDiscount > 0 && subData.cyclePromotionId
          ? { cycleDiscount: subData.cycleDiscount, cyclePromotionId: subData.cyclePromotionId, renewedOn: today } : {}),
      };
      // الفني: بلا سعر ولا وصل على جهازه، الخادم يضيف سعر الباقة (والوصل إن استلم المبلغ)
      if (!canSeeMoney(currentUser.role)) {
        const own = { ...redact('subscribers', draft), ...(subData.cashReceived ? { cashReceived: subData.cashReceived } : {}) };
        setSubscribers(prev => [refreshSubscriberStatus(own, warn), ...prev]);
        return;
      }
      const newSub = refreshSubscriberStatus(draft, warn);
      setSubscribers(prev => [newSub, ...prev]);

      // تسجيل الدفعة الأولى في الدفتر حتى تظهر في التقارير والأرباح
      if (paid > 0) {
        setPayments(prev => [{
          id: uid('pay'),
          receiptNumber: nextReceiptNumber(prev, today),
          subscriberId: subId,
          subscriberName: newSub.name,
          amount: paid,
          date: today,
          paymentMethod: 'cash',
          paymentType: 'initial',
          cycleMonths: 1,
          notes: newSub.cycleDiscount ? `دفعة الاشتراك الأولي • عرض: ${settings.promotions?.find(p => p.id === newSub.cyclePromotionId)?.name || ''}` : 'دفعة الاشتراك الأولي',
          ...(newSub.cycleDiscount ? { promotionId: newSub.cyclePromotionId, promotionName: settings.promotions?.find(p => p.id === newSub.cyclePromotionId)?.name, discount: newSub.cycleDiscount } : {}),
          collectedBy: currentUser.name || settings.agentName,
          remainingBalanceAfter: getRemainingDebt(newSub),
          costAmount: newSub.costPrice,
          provider: newSub.upstreamProvider,
          towerName: newSub.towerName,
          cycleId,
        }, ...prev]);
      }
    }
  };

  const handleDeleteSubscriber = async (id: string) => {
    if (currentUser.role !== 'admin') {
      notify('عذراً: صلاحية حذف المشتركين مخصصة للمدير العام فقط!');
      return;
    }
    if (await appConfirm('هل أنت متأكد من حذف هذا المشترك نهائياً من المنظومة؟\n(تبقى وصولاته المالية محفوظة في التقارير)')) {
      beginUndo(`حذف المشترك ${subscribers.find(s => s.id === id)?.name || ''}`);
      setSubscribers(prev => prev.filter(s => s.id !== id));
    }
  };

  // Handlers: Quick Renewal
  const ledgerCtx = () => ({ warningDays: settings.warningDaysBeforeExpiry, collectedBy: currentUser.name || settings.agentName });

  const handleConfirmRenewal = (
    subId: string,
    renewalData: RenewalInput & { sendWhatsAppReceipt: boolean }
  ) => {
    if (!canSeeMoney(currentUser.role)) return;
    const sub = subscribers.find(s => s.id === subId);
    if (!sub) return;
    const claim = claimToRenew?.subscriberId === subId ? claimToRenew : null;
    if (claim && claimBooked(claim)) return;
    beginUndo(`تجديد اشتراك ${sub.name}`);
    const { updatedSub, payment } = buildRenewal(sub, payments, claim ? { ...renewalData, paymentId: claimReceiptId(claim.id) } : renewalData, ledgerCtx());
    if (claim) setPayClaims(prev => closeClaim(prev, claim.id, 'confirmed', currentUser.name));
    setPayments(prev => [payment, ...prev]);
    // مكافأة دعوة الأصدقاء طُبّقت في هذا التجديد: نعلّم المدعوين حتى لا تُمنح مرتين
    const rewardedIds = new Set(payment.bonusDays ? pendingReferrals(sub, subscribers).map(s => s.id) : []);
    setSubscribers(prev => prev.map(s => s.id === subId ? updatedSub : rewardedIds.has(s.id) ? { ...s, referralRewarded: true } : s));

    if (renewalData.sendWhatsAppReceipt) {
      setTimeout(() => {
        const templates = getWhatsAppTemplates(updatedSub, settings, { paid: payment.amount });
        const link = generateWhatsAppLink(updatedSub.phone, templates.paymentReceipt);
        window.open(link, '_blank');
      }, 500);
    }
  };

  // بلاغات «دفعت» من صفحة المشترك: الوصل يُنشأ عند التأكيد فقط
  /** البلاغ أُغلق أو له وصل (أكّده جهاز آخر): لا يُسجَّل مرتين */
  const claimBooked = (claim: PayClaim): boolean => {
    const booked = payments.some(p => p.id === claimReceiptId(claim.id));
    if (!booked && payClaims.some(c => c.id === claim.id && c.status === 'open')) return false;
    if (booked) setPayClaims(prev => closeClaim(prev, claim.id, 'confirmed', currentUser.name));
    notify('هذا البلاغ عولج من قبل.', 'info');
    return true;
  };

  const handleClaimReceived = async (claim: PayClaim, sub: Subscriber) => {
    if (currentUser.role === 'technician' || claimBooked(claim)) return;
    if (claimRoute(claim.amount, getRemainingDebt(sub)) === 'renewal') {
      setClaimToRenew(claim);
      setSubscriberToRenew(sub);
      setIsRenewModalOpen(true);
      return;
    }
    if (!(await appConfirm(`هل وصل مبلغ ${formatCurrency(claim.amount, settings.currency)} من ${sub.name} في سوبر كي؟\nسيُسجَّل بوصل ويُخصم من دينه.`, { title: 'تأكيد الدفعة', confirmLabel: 'نعم، وصل', danger: false }))) return;
    confirmClaimRef.current(claim.id);
  };

  // بعد نافذة التأكيد: نقرأ أحدث البيانات (قد تكون المزامنة غيّرتها أثناء انتظار الجواب)
  const confirmClaimRef = React.useRef<(id: string) => void>(() => {});
  confirmClaimRef.current = (id) => {
    const claim = payClaims.find(c => c.id === id && c.status === 'open');
    const sub = claim && subscribers.find(s => s.id === claim.subscriberId);
    if (!claim || !sub || claimBooked(claim)) return;
    if (claimRoute(claim.amount, getRemainingDebt(sub)) === 'renewal') { notify('تغيّر دين المشترك الآن. راجع البلاغ مرة أخرى.', 'error'); return; }
    handleAddPayment(sub.id, { id: claimReceiptId(claim.id), amount: claim.amount, paymentMethod: 'qi_card', paymentType: 'debt_installment', notes: claim.note ? `سوبر كي • حوّل باسم: ${claim.note}` : 'سوبر كي' });
    setPayClaims(prev => closeClaim(prev, claim.id, 'confirmed', currentUser.name));
  };

  const handleClaimClose = async (claim: PayClaim, status: 'already' | 'rejected') => {
    if (status === 'rejected' && !(await appConfirm(`لم يصل المبلغ من ${claim.subscriberName}؟\nسيرى المشترك في صفحته أن التحويل لم يصل.`, { title: 'المبلغ لم يصل', confirmLabel: 'لم يصل' }))) return;
    beginUndo(`إغلاق بلاغ دفع ${claim.subscriberName}`);
    setPayClaims(prev => closeClaim(prev, claim.id, status, currentUser.name));
  };

  // Handlers: Add manual payment from Payment History
  // تسجيل دفعة لمشترك (قسط دين أو إضافة) من سجل الدفعات أو نافذة الديون
  const handleAddPayment = (subscriberId: string, paymentData: Partial<PaymentRecord>) => {
    const sub = subscribers.find(s => s.id === subscriberId);
    if (!sub) return;
    beginUndo(`تسجيل دفعة ${sub.name}`);
    const result = buildPayment(sub, payments, paymentData, ledgerCtx());
    if (!result) return;
    const { updatedSub, payment: newRec } = result;
    setPayments(prev => [newRec, ...prev]);
    setSubscribers(prev => prev.map(s => s.id === sub.id ? updatedSub : s));
    setSubscriberForHistory(prev => (prev && prev.id === sub.id ? updatedSub : prev));
    notify(`تم تسجيل وصل ${newRec.receiptNumber} بمبلغ ${formatCurrency(newRec.amount, settings.currency)}. المتبقي: ${formatCurrency(getRemainingDebt(updatedSub), settings.currency)}`, 'success');
  };

  const handleAddPaymentFromHistory = (paymentData: Partial<PaymentRecord>) => {
    if (subscriberForHistory) handleAddPayment(subscriberForHistory.id, paymentData);
  };

  // إضافة مبلغ إلى دين مشترك (راوتر، كيبل…): للمدير فقط
  const handleAddDebt = (subscriberId: string, amount: number, reason: string) => {
    if (currentUser.role !== 'admin') {
      notify('إضافة الديون مخصصة للمدير العام فقط.', 'error');
      return;
    }
    const sub = subscribers.find(s => s.id === subscriberId);
    const updated = sub && addDebt(sub, amount, reason, currentUser.name, settings.warningDaysBeforeExpiry);
    if (!sub || !updated) return;
    beginUndo(`إضافة دين ${sub.name}`);
    setSubscribers(prev => prev.map(s => s.id === subscriberId ? updated : s));
    notify(`أُضيف ${formatCurrency(amount, settings.currency)}. دين ${sub.name} أصبح ${formatCurrency(getRemainingDebt(updated), settings.currency)}.`, 'success');
  };

  // تعديل أو حذف دين مشترك: للمدير فقط (والخادم يرفض أي تخفيض للدين من غير المدير)
  const handleAdjustDebt = (subscriberId: string, newDebt: number, reason: string) => {
    if (currentUser.role !== 'admin') {
      notify('تعديل الديون وحذفها مخصص للمدير العام فقط.', 'error');
      return;
    }
    const sub = subscribers.find(s => s.id === subscriberId);
    if (!sub) return;
    beginUndo(`تعديل دين ${sub.name}`);
    const from = getRemainingDebt(sub);
    const updated = applyDebtAdjustment(sub, newDebt, reason, currentUser.name, settings.warningDaysBeforeExpiry);
    setSubscribers(prev => prev.map(s => s.id === subscriberId ? updated : s));
    notify(newDebt <= 0
      ? `تم حذف دين ${sub.name} (${formatCurrency(from, settings.currency)}).`
      : `دين ${sub.name} أصبح ${formatCurrency(getRemainingDebt(updated), settings.currency)}.`, 'success');
  };

  // وعد المشترك بالتسديد في تاريخ محدد: يُؤجَّل في صفحة الديون حتى ذلك التاريخ
  const handleSetPromise = (subId: string, date: string | null) => {
    if (currentUser.role === 'technician') return;
    const sub = subscribers.find(s => s.id === subId);
    if (!sub) return;
    beginUndo(date ? `وعد ${sub.name} بالدفع` : `إلغاء وعد ${sub.name}`);
    setSubscribers(prev => prev.map(s => {
      if (s.id !== subId) return s;
      const { promiseDate: _a, promiseSetAt: _b, ...rest } = s;
      return date ? { ...rest, promiseDate: date, promiseSetAt: todayStr() } : rest;
    }));
    notify(date ? `سُجّل الوعد: لن تظهر مطالبة ${sub.name} حتى ${date}.` : 'تم إلغاء الوعد.', 'success');
  };

  // خطة تقسيط دين: إنشاء أو إلغاء (للمدير فقط، والخادم يرفضها من غيره)
  const handleSetInstallmentPlan = (subscriberId: string, plan: InstallmentPlan | null) => {
    if (currentUser.role !== 'admin') {
      notify('إنشاء خطط التقسيط وإلغاؤها مخصص للمدير العام فقط.', 'error');
      return;
    }
    beginUndo(plan ? 'إنشاء خطة تقسيط' : 'إلغاء خطة تقسيط');
    setSubscribers(prev => prev.map(s => {
      if (s.id !== subscriberId) return s;
      const { installmentPlan: _old, ...rest } = s;
      return plan ? { ...rest, installmentPlan: plan } : rest;
    }));
    notify(plan ? `تم إنشاء خطة تقسيط: ${plan.count} أقساط × ${formatCurrency(plan.amount, settings.currency)}.` : 'تم إلغاء خطة التقسيط.', 'success');
  };

  const [debtSubscriberId, setDebtSubscriberId] = useState<string | null>(null);
  const debtSubscriber = debtSubscriberId ? subscribers.find(s => s.id === debtSubscriberId) || null : null;

  // Handler: Delete payment/invoice (Admin only)
  const handleDeletePayment = (paymentId: string) => {
    if (currentUser.role !== 'admin') {
      notify('عذراً، فقط المدير العام يمتلك صلاحية حذف الفواتير ووصولات الدفع!');
      return;
    }

    const pay = payments.find(p => p.id === paymentId);
    if (!pay) return;

    beginUndo(`حذف الوصل ${pay.receiptNumber}`);
    const sub = subscribers.find(s => s.id === pay.subscriberId);
    // يُخصم من رصيد المشترك فقط إذا كان الوصل تابعاً للدورة الحالية
    const updatedSub = sub ? reversePayment(sub, pay, settings.warningDaysBeforeExpiry) : null;
    if (updatedSub) {
      setSubscribers(prev => prev.map(s => s.id === updatedSub.id ? updatedSub : s));
      setSubscriberForHistory(prev => (prev && prev.id === updatedSub.id ? updatedSub : prev));
    }

    setPayments(prev => prev.filter(p => p.id !== paymentId));

    if (updatedSub) {
      notify('تم حذف الوصل المالي وخصم مبلغه من رصيد الدورة الحالية للمشترك.' +
        (pay.paymentType === 'renewal' ? '\nتنبيه: تاريخ انتهاء الاشتراك لم يتغير، عدّله يدوياً إذا كان التجديد ملغياً.' : ''));
    } else {
      notify('تم حذف الوصل المالي. الوصل يعود لدورة سابقة لذلك لم يتغير رصيد الدورة الحالية للمشترك.');
    }
  };

  // Handlers: Staff Users (للمدير فقط) — تُنفَّذ على الخادم الذي يتحقق من الصلاحيات أيضاً
  const handleSaveStaffUser = async (userData: Partial<StaffUser>) => {
    if (currentUser.role !== 'admin') {
      setSyncNotice('عذراً: إدارة المستخدمين مخصصة للمدير العام فقط!');
      return;
    }
    try {
      const payload: Partial<StaffUser> = {
        name: userData.name,
        username: userData.username,
        role: userData.role,
        phone: userData.phone,
        isActive: userData.isActive,
      };
      if (userData.password && userData.password.trim()) payload.password = userData.password.trim();
      const res = userData.id
        ? await usersApi.update(userData.id, payload)
        : await usersApi.create(payload);
      setStaffUsers(res.users);
      const me = res.users.find(u => u.id === currentUser.id);
      if (me) {
        setCurrentUser(me);
        saveActiveStaffUser(me);
      }
    } catch (e) {
      setSyncNotice((e as Error).message);
    }
  };

  const handleDeleteStaffUser = async (userId: string) => {
    if (currentUser.role !== 'admin') {
      setSyncNotice('عذراً: حذف المستخدمين مخصص للمدير العام فقط!');
      return;
    }
    if (userId === currentUser.id) {
      setSyncNotice('لا يمكنك حذف الحساب الذي تستخدمه حالياً.');
      return;
    }
    const target = staffUsers.find(u => u.id === userId);
    if (await appConfirm(`هل أنت متأكد من حذف حساب (${target?.name || ''})؟`)) {
      try {
        const res = await usersApi.remove(userId);
        setStaffUsers(res.users);
      } catch (e) {
        setSyncNotice((e as Error).message);
      }
    }
  };

  // تبديل المستخدم يتم فقط بعد تسجيل الدخول على الخادم (عبر نافذة تسجيل الدخول)
  const handleSwitchStaffUser = (user: StaffUser) => {
    handleUnlock(user);
  };

  const requestSwitchUser = () => {
    setIsLoginModalOpen(true);
  };

  // تغيير كلمة مرور المستخدم الحالي؛ يعيد رسالة خطأ أو null عند النجاح
  const changeCurrentUserPassword = async (currentPassword: string, newPassword: string): Promise<string | null> => {
    try {
      const res = await authApi.changePassword(currentPassword, newPassword);
      setCurrentUser(res.user);
      saveActiveStaffUser(res.user);
      refreshStaffUsers();
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  };

  const handleUpdateAdminPassword = (currentPassword: string, newPassword: string) =>
    changeCurrentUserPassword(currentPassword, newPassword);

  const handleForcedPasswordChange = (newPassword: string) => changeCurrentUserPassword('', newPassword);

  // Handlers: Provider Management & Renaming across Zubair
  const handleSaveProvider = (updatedProvider: UpstreamProvider, oldName?: string) => {
    beginUndo(`حفظ المزود ${updatedProvider.name}`);
    // If provider was renamed, update all Zubair subscribers linked to oldName
    if (oldName && oldName.trim() !== updatedProvider.name.trim()) {
      setSubscribers(prev => prev.map(sub => {
        if (sub.upstreamProvider === oldName) {
          return { ...sub, upstreamProvider: updatedProvider.name };
        }
        return sub;
      }));
    }

    setProviders(prev => {
      const exists = prev.some(p => p.id === updatedProvider.id);
      if (exists) {
        return prev.map(p => p.id === updatedProvider.id ? updatedProvider : p);
      }
      return [...prev, updatedProvider];
    });
  };

  // سعر جديد لباقة: يبدأ لكل مشتركيها عند تجديدهم القادم، ويصبح السعر الافتراضي للباقة
  const handleSchedulePrice = (providerName: string, planName: string, price: { salePrice: number; costPrice: number } | null) => {
    if (currentUser.role === 'technician') return;
    beginUndo(price ? `جدولة سعر ${planName}` : `إلغاء جدولة سعر ${planName}`);
    const matches = (s: Subscriber) => !s.archived && s.upstreamProvider === providerName && (s.planName === planName || s.planName.includes(planName));
    const changes = (s: Subscriber) => price ? !(s.salePrice === price.salePrice && s.costPrice === price.costPrice) : !!s.pendingPrice;
    const count = subscribers.filter(s => matches(s) && changes(s)).length;
    setSubscribers(prev => prev.map(s => {
      if (!matches(s)) return s;
      const { pendingPrice: _old, ...rest } = s;
      if (!price || s.salePrice === price.salePrice && s.costPrice === price.costPrice) return _old ? rest : s;
      return { ...rest, pendingPrice: { ...price, from: todayStr(), by: currentUser.name } };
    }));
    if (price) {
      setProviders(prev => prev.map(p => p.name !== providerName ? p : {
        ...p,
        plans: p.plans.map(pl => pl.name === planName ? { ...pl, defaultSalePrice: price.salePrice, defaultCost: price.costPrice } : pl),
      }));
    }
    notify(price
      ? `السعر الجديد ${formatCurrency(price.salePrice, settings.currency)} لباقة ${planName} يبدأ عند التجديد القادم (${count} مشترك).`
      : `تم إلغاء السعر المجدول لباقة ${planName} (${count} مشترك).`, 'success');
  };

  // Handlers: Towers (الأبراج ونقاط البث)
  const handleSaveTower = (tower: TowerPoint, oldName?: string) => {
    const name = normTower(tower.name);
    beginUndo(`حفظ البرج ${name}`);
    const duplicate = towerPoints.some(t => normTower(t.name) === name && t.id !== tower.id);
    if (duplicate) {
      notify(`يوجد برج آخر بنفس الاسم «${name}».`, 'error');
      return;
    }
    const old = normTower(oldName);
    if (old && old !== name) {
      // تغيير الاسم ينعكس على كل مشتركي البرج
      setSubscribers(prev => prev.map(sub => normTower(sub.towerName) === old ? { ...sub, towerName: name } : sub));
    }
    setTowerPoints(prev => {
      const exists = prev.some(t => t.id === tower.id);
      const clean = { ...tower, name };
      return exists ? prev.map(t => t.id === tower.id ? clean : t) : [...prev, { ...clean, id: tower.id || uid('tow') }];
    });
    notify(oldName ? 'تم حفظ تعديلات البرج.' : `تمت إضافة البرج «${name}».`, 'success');
  };

  // حذف برج (تفكيك): مشتركوه ينتقلون إلى برج آخر أو يصبحون بدون برج
  const handleDeleteTower = (tower: TowerPoint, moveTo: string) => {
    beginUndo(`حذف البرج ${tower.name}`);
    const from = normTower(tower.name);
    const to = normTower(moveTo);
    const count = subscribers.filter(s => normTower(s.towerName) === from).length;
    if (count > 0) {
      setSubscribers(prev => prev.map(s => normTower(s.towerName) === from ? { ...s, towerName: to } : s));
    }
    setTowerPoints(prev => prev.filter(t => t.id !== tower.id));
    notify(`تم حذف البرج «${from}»${count ? ` ونقل ${count} مشترك إلى ${to || NO_TOWER_LABEL}` : ''}.`, 'success');
  };

  const handleRegisterTower = (name: string) => {
    beginUndo(`تسجيل البرج ${normTower(name)}`);
    ensureTowerRegistered(name);
    notify(`تم تسجيل «${normTower(name)}» كبرج.`, 'success');
  };

  const handleMoveTowerSubscribers = (fromName: string, toName: string) => {
    const from = normTower(fromName);
    const ids = subscribers.filter(s => (normTower(s.towerName) || NO_TOWER_LABEL) === from).map(s => s.id);
    handleAssignTower(ids, toName);
  };

  // Handlers: Excel Import
  const handleImportComplete = (importedRows: Partial<Subscriber>[], replaceAll: boolean) => {
    if (!canSeeMoney(currentUser.role)) return;
    beginUndo(replaceAll ? 'استيراد إكسل (استبدال الكل)' : `استيراد ${importedRows.length} مشترك من إكسل`);
    // Auto-discover and register any new providers found in the imported Excel file
    const existingProviderNames = new Set(providers.map(p => p.name.trim().toLowerCase()));
    const newProvidersToRegister: UpstreamProvider[] = [];

    importedRows.forEach((row) => {
      const pName = row.upstreamProvider?.trim();
      if (pName && !existingProviderNames.has(pName.toLowerCase())) {
        existingProviderNames.add(pName.toLowerCase());
        newProvidersToRegister.push({
          id: uid('prov_imported'),
          name: pName,
          plans: [
            {
              id: uid('plan_imp'),
              name: row.planName?.trim() || 'ستاندرد (Standard)',
              defaultCost: row.costPrice ?? 24000,
              defaultSalePrice: row.salePrice ?? 35000,
              speed: '30 Mbps',
            },
          ],
        });
      }
    });

    if (newProvidersToRegister.length > 0) {
      setProviders(prev => [...prev, ...newProvidersToRegister]);
    }

    // منع التكرار: نتجاوز أي صف يطابق مشتركاً موجوداً (أو صفاً سابقاً في نفس الملف) باليوزر تماماً أو بالاسم
    const { unique: uniqueRows, skipped: skippedNames } = splitImportDuplicates(importedRows, replaceAll ? [] : subscribers);

    const today = todayStr();
    const formatted: Subscriber[] = uniqueRows.map((row, idx) => {
      const sub: Subscriber = {
        id: uid(`sub_${idx}`),
        name: row.name || `مشترك ${idx + 1}`,
        phone: row.phone || '',
        username: row.username || `user_${Date.now().toString(36)}_${idx}`,
        password: row.password || '',
        upstreamProvider: row.upstreamProvider || 'إيرثلنك (Earthlink)',
        planName: row.planName || 'ستاندرد (Standard)',
        costPrice: row.costPrice ?? 24000,
        salePrice: row.salePrice ?? 35000,
        paidAmount: row.paidAmount ?? 0,
        startDate: row.startDate || today,
        expiryDate: row.expiryDate || today,
        status: 'active',
        paymentStatus: 'pending',
        towerName: normTower(row.towerName),
        ipAddress: row.ipAddress || '',
        macAddress: row.macAddress || '',
        address: row.address || '',
        notes: row.notes || 'مستورد من إكسل',
        createdAt: today,
        source: 'import',
        cycleMonths: 1,
        carriedDebt: Math.max(0, row.carriedDebt ?? 0),
        currentCycleId: uid('cycle'),
      };
      return refreshSubscriberStatus(sub, settings.warningDaysBeforeExpiry);
    });

    if (skippedNames.length > 0) {
      notify(`تم استيراد ${formatted.length} مشترك. تم تجاوز ${skippedNames.length} مكرر:\n${skippedNames.slice(0, 20).join('، ')}${skippedNames.length > 20 ? ' …' : ''}`);
    }

    if (replaceAll) {
      setSubscribers(formatted);
    } else {
      setSubscribers(prev => [...formatted, ...prev]);
    }
  };

  // Handlers: Full Backup Restore & Empty Database
  const handleRestoreFullBackup = (data: {
    subscribers: Subscriber[];
    payments: PaymentRecord[];
    tickets: SupportTicket[];
    providers: UpstreamProvider[];
    settings: SystemSettings;
    staffUsers?: StaffUser[];
    towers?: TowerPoint[];
    expenses?: Expense[];
    devices?: Device[];
    leads?: Lead[];
    cashCloses?: CashClose[];
    payClaims?: PayClaim[];
  }) => {
    if (currentUser.role !== 'admin') return;
    beginUndo('استعادة نسخة احتياطية');
    const restoredSettings = { ...INITIAL_SETTINGS, ...(data.settings || {}) };
    setSubscribers((data.subscribers || []).map(s => refreshSubscriberStatus(s, restoredSettings.warningDaysBeforeExpiry)));
    setPayments(data.payments || []);
    setTickets(data.tickets || []);
    setProviders(data.providers || INITIAL_PROVIDERS);
    setSettings(restoredSettings);
    if (Array.isArray(data.towers)) setTowerPoints(data.towers);
    if (Array.isArray(data.expenses)) setExpenses(data.expenses);
    if (Array.isArray(data.devices)) setDevices(data.devices);
    if (Array.isArray(data.leads)) setLeads(data.leads);
    if (Array.isArray(data.cashCloses)) setCashCloses(data.cashCloses);
    if (Array.isArray(data.payClaims)) setPayClaims(data.payClaims);
    // حسابات الموظفين تُدار على الخادم ولا تُستعاد من ملف النسخة الاحتياطية
  };

  const handleClearAllData = () => {
    if (currentUser.role !== 'admin') return;
    beginUndo('مسح كل البيانات');
    setSubscribers([]);
    setPayments([]);
    setTickets([]);
    setExpenses([]);
    setCashCloses([]);
    setPayClaims([]);
    setDevices([]);
    setLeads([]);
    notify('تم مسح البيانات. بقيت الأبراج والمزودون والإعدادات وحسابات الموظفين.', 'success');
  };

  // الجرس وتثبيت التطبيق (الرأس وصفحة «المزيد»)
  const device = useDeviceActions(currentUser, () => checkAndTriggerExpiryNotifications(subscribers, settings, true));
  // نافذة الجرس: تنبيهات مجمّعة حسب ما يحق للمستخدم رؤيته
  const towerMon = React.useSyncExternalStore(subscribeTowers, getTowerState);
  useTowerMonitor(towerPoints, !isLocked && currentUser.role !== 'technician');
  const downTowers = React.useMemo(() => downTowerNames(towerMon.status, towerPoints), [towerMon.status, towerPoints]);
  const waitingClaims = React.useMemo(() => (currentUser.role === 'technician' ? [] : openClaims(payClaims, subscribers)), [payClaims, subscribers, currentUser.role]);
  const bellAlerts = React.useMemo(() => buildAlerts(subscribers, tickets, {
    today: todayStr(),
    warningDays: settings.warningDaysBeforeExpiry || 3,
    showMoney: currentUser.role !== 'technician',
    planItems: settings.marketingPlan,
    downTowers,
    dueLeads: leads.filter(l => l.status === 'scheduled' && l.appointment && l.appointment <= todayStr()).map(l => l.name),
    dueMaintenance: dueTasks(towerPoints, todayStr()).map(d => `${d.tower.name}: ${taskLabel(d.task)} (${dueLabel(d.days)})`),
    openCash: new Date().getHours() >= CASH_ALERT_HOUR ? openHandovers(payments, expenses, cashCloses, todayStr()) : [],
    payClaims: waitingClaims.map(({ claim, sub }) => ({ id: claim.id, name: sub.name })),
  }).filter(a => canAccessTab(currentUser.role, a.tab)), [subscribers, tickets, settings.warningDaysBeforeExpiry, settings.marketingPlan, currentUser.role, downTowers, leads, towerPoints, payments, expenses, cashCloses, waitingClaims]);
  const openWhatsApp = (sub: Subscriber, tab?: 'debt' | 'expired' | 'expiry') => {
    setSubscriberForWhatsApp(sub);
    setWhatsAppDefaultTab(tab || (getRemainingDebt(sub) > 0 ? 'debt' : getDaysRemaining(sub.expiryDate) < 0 ? 'expired' : 'expiry'));
    setIsWhatsAppModalOpen(true);
  };

  if (isLocked) {
    return (
      <LockScreen
        currentUser={currentUser}
        lockReason={lockReason}
        ispName={settings.ispName}
        onUnlock={handleUnlock}
      />
    );
  }

  if (currentUser.mustChangePassword) {
    return (
      <ForcePasswordChange
        user={currentUser}
        ispName={settings.ispName}
        onChangePassword={handleForcedPasswordChange}
        onLogout={handleLogout}
      />
    );
  }

  if (waitingForFullData) {
    return <FullDataWait status={syncStatus} onRetry={() => { void syncNow(); }} onLogout={handleLogout} />;
  }

  const claimsCard = <PayClaimsCard items={waitingClaims} payments={payments} currency={settings.currency} onReceived={(c, sub) => { void handleClaimReceived(c, sub); }} onClose={(c, st) => { void handleClaimClose(c, st); }} />;

  return (
    <div className="relative isolate min-h-screen text-slate-100 flex flex-col font-sans selection:bg-cyan-500 selection:text-white">
      {/* خلفية متحركة هادئة */}
      <div className="app-aurora no-print" aria-hidden="true" />
      <div className="app-grid-bg no-print" aria-hidden="true" />

      {/* Top Header */}
      <Header
        activeTab={safeActiveTab}
        setActiveTab={setActiveTab}
        openTickets={stats.openTicketsCount}
        ispName={settings.ispName}
        currentUser={currentUser}
        onOpenAddModal={() => {
          setSubscriberToEdit(null);
          setIsSubscriberModalOpen(true);
        }}
        notificationsOn={device.permission === 'granted'}
        onBell={() => { void device.enableNotifications(); }}
        alerts={bellAlerts}
        onOpenLoginModal={() => setIsLoginModalOpen(true)}
        onOpenSearch={() => setIsQuickSearchOpen(true)}
        onLogout={handleLogout}
        simpleMode={simpleMode}
        onToggleSimpleMode={() => setSimpleMode(!simpleMode)}
        planAlerts={currentUser.role === 'technician' ? 0 : planAlertCount(settings.marketingPlan, todayStr())}
      />

      {device.iosHelp}

      <QuickSearch
        open={isQuickSearchOpen}
        onClose={() => setIsQuickSearchOpen(false)}
        subscribers={subscribers}
        currentUser={currentUser}
        currency={settings.currency}
        onRenew={(sub) => { setSubscriberToRenew(sub); setIsRenewModalOpen(true); }}
        onWhatsApp={(sub) => {
          setSubscriberForWhatsApp(sub);
          setWhatsAppDefaultTab(getRemainingDebt(sub) > 0 ? 'debt' : getDaysRemaining(sub.expiryDate) < 0 ? 'expired' : 'expiry');
          setIsWhatsAppModalOpen(true);
        }}
        onHistory={(sub) => { setSubscriberForHistory(sub); setIsHistoryModalOpen(true); }}
        onDebt={(sub) => setDebtSubscriberId(sub.id)}
        onEdit={(sub) => { setSubscriberToEdit(sub); setIsSubscriberModalOpen(true); }}
        onTicket={(sub) => { setTicketToEdit(null); setTicketPrefillSubscriberId(sub.id); setIsTicketModalOpen(true); }}
        onProfile={(sub) => setProfileSubscriberId(sub.id)}
      />

      <SubscriberProfile
        subscriber={profileSubscriberId ? subscribers.find(s => s.id === profileSubscriberId) || null : null}
        payments={payments}
        tickets={tickets}
        settings={settings}
        currentUser={currentUser}
        onClose={() => setProfileSubscriberId(null)}
        onRenew={(sub) => { setSubscriberToRenew(sub); setIsRenewModalOpen(true); }}
        onWhatsApp={(sub) => {
          setSubscriberForWhatsApp(sub);
          setWhatsAppDefaultTab(getRemainingDebt(sub) > 0 ? 'debt' : getDaysRemaining(sub.expiryDate) < 0 ? 'expired' : 'expiry');
          setIsWhatsAppModalOpen(true);
        }}
        onDebt={(sub) => setDebtSubscriberId(sub.id)}
        onEdit={(sub) => { setSubscriberToEdit(sub); setIsSubscriberModalOpen(true); }}
        onTicket={(sub) => { setTicketToEdit(null); setTicketPrefillSubscriberId(sub.id); setIsTicketModalOpen(true); }}
        onPrintReceipt={(sub) => { setSubscriberForReceipt(sub); setReceiptCustomAmount(undefined); setIsReceiptModalOpen(true); }}
        onArchive={currentUser.role === 'admin' ? handleArchive : undefined}
        devices={devices}
        simple={simpleMode}
        onToggleMarketing={(sub) => {
          if (currentUser.role === 'technician') return;
          beginUndo(sub.noMarketing ? `السماح بالعروض لـ ${sub.name}` : `إيقاف العروض لـ ${sub.name}`);
          setSubscribers(prev => prev.map(s => s.id === sub.id ? { ...s, noMarketing: !s.noMarketing } : s));
          notify(sub.noMarketing ? `${sub.name} سيستقبل رسائل العروض.` : `${sub.name} لن تصله رسائل العروض.`, 'success');
        }}
        onInstallFeedback={(sub, action) => {
          beginUndo('stars' in action ? `تقييم التركيب لـ ${sub.name}` : `طلب تقييم من ${sub.name}`);
          setSubscribers(prev => prev.map(s => s.id !== sub.id ? s : {
            ...s, installFeedback: 'stars' in action ? rateFeedback(s.installFeedback, action.stars, todayStr(), currentUser.name) : markFeedbackSent(s.installFeedback, todayStr()),
          }));
          if ('stars' in action) notify('تم تسجيل تقييم المشترك.', 'success');
        }}
      />

      <UpdateBanner className="sticky top-[calc(env(safe-area-inset-top)+0.5rem)] lg:top-20 z-40 px-3 pt-2" />

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-6">
        {/* تذكير المدير فقط إذا توقفت نسخ الخادم الليلية (أو لا توجد نسخة) */}
        {currentUser.role === 'admin' && backupState.due && subscribers.length > 0 && !PREVIEW_MODE && (
          <div className="animate-rise mb-4 bg-amber-950/50 border border-amber-800 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs no-print">
            <span className="text-amber-200">
              {backupState.days === null ? 'لا توجد نسخة احتياطية على الخادم بعد.' : `آخر نسخة احتياطية على الخادم ${daysAgoAr(backupState.days)}، والنسخ الليلية التلقائية لم تعمل.`}
              {' '}خذ نسخة الآن حتى تبقى بياناتك آمنة.
            </span>
            <span className="flex gap-2">
              <button
                type="button"
                disabled={backupBusy}
                onClick={async () => {
                  setBackupBusy(true);
                  try {
                    const r = await apiRequest<{ backup: { at: number } }>('/api/backups', { method: 'POST', body: {} });
                    setServerBackupAt(r.backup?.at || Date.now());
                    notify('تم حفظ نسخة احتياطية على الخادم.', 'success');
                  } catch (e) {
                    notify((e as Error).message || 'تعذر حفظ النسخة. تحقق من الاتصال.', 'error');
                  } finally { setBackupBusy(false); }
                }}
                className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-60 text-white font-bold cursor-pointer"
              >
                {backupBusy ? 'جارٍ الحفظ…' : 'خذ نسخة الآن'}
              </button>
              <button type="button" onClick={() => { snoozeBackupReminder(); setBackupSnooze(backupSnoozedUntil()); }} className="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-300 cursor-pointer">
                لاحقاً
              </button>
            </span>
          </div>
        )}
        <StorageWarning />
        {simpleMode ? (
          <div key="simple" className="view-enter">
            {claimsCard}
            <SimpleHomeView
              subscribers={activeSubscribers}
              settings={settings}
              currentUser={currentUser}
              onAdd={() => { setSubscriberToEdit(null); setIsSubscriberModalOpen(true); }}
              onRenew={(sub) => { setSubscriberToRenew(sub); setIsRenewModalOpen(true); }}
              onWhatsApp={(sub) => {
                setSubscriberForWhatsApp(sub);
                setWhatsAppDefaultTab(getRemainingDebt(sub) > 0 ? 'debt' : getDaysRemaining(sub.expiryDate) < 0 ? 'expired' : 'expiry');
                setIsWhatsAppModalOpen(true);
              }}
              onProfile={(sub) => setProfileSubscriberId(sub.id)}
            />
          </div>
        ) : (
        <React.Suspense fallback={<ViewLoader />}>
        <SubNav activeTab={safeActiveTab} role={currentUser.role} onSelect={setActiveTab} />
        <div
          key={safeActiveTab}
          className="view-enter"
          style={{ '--view-from': `${viewDir * -24}px` } as React.CSSProperties}
        >
        {safeActiveTab === 'home' && claimsCard}
        {safeActiveTab === 'home' && (
          <HomeView
            subscribers={activeSubscribers}
            payments={payments}
            tickets={tickets}
            settings={settings}
            currentUser={currentUser}
            onSearch={() => setIsQuickSearchOpen(true)}
            onRenew={(sub) => { setSubscriberToRenew(sub); setIsRenewModalOpen(true); }}
            onRemind={(sub) => openWhatsApp(sub, getDaysRemaining(sub.expiryDate) < 0 ? 'expired' : 'expiry')}
            onDebt={(sub) => openWhatsApp(sub, 'debt')}
            onProfile={(sub) => setProfileSubscriberId(sub.id)}
            onOpenTab={setActiveTab}
          />
        )}
        {safeActiveTab === 'more' && (
          <MoreView
            currentUser={currentUser}
            openTickets={stats.openTicketsCount}
            onOpenTab={setActiveTab}
            onToggleSimpleMode={() => setSimpleMode(true)}
            onExport={() => exportSubscribersToExcel(subscribers, `${settings.ispName}_مشتركون.xlsx`)}
            onImport={() => setIsImportModalOpen(true)}
            onSwitchUser={() => setIsLoginModalOpen(true)}
            onLogout={handleLogout}
            notificationsOn={device.permission === 'granted'}
            onBell={() => { void device.enableNotifications(); }}
            canInstall={device.canInstall}
            onInstall={() => { void device.install(); }}
          />
        )}
        {safeActiveTab === 'subscribers' && (
          <SubscribersView
            subscribers={subscribers}
            settings={settings}
            providers={providers}
            towers={towers}
            currentUser={currentUser}
            towerFilterRequest={towerFilterRequest}
            onOpenDebt={(sub) => setDebtSubscriberId(sub.id)}
            onOpenProfile={(sub) => setProfileSubscriberId(sub.id)}
            onArchive={currentUser.role === 'admin' ? handleArchive : undefined}
            onTowerFilterApplied={() => setTowerFilterRequest(null)}
            onAssignTower={handleAssignTower}
            onRenew={(sub) => {
              setSubscriberToRenew(sub);
              setIsRenewModalOpen(true);
            }}
            onSendWhatsApp={(sub, defaultTab) => {
              setSubscriberForWhatsApp(sub);
              setWhatsAppDefaultTab(defaultTab || 'expiry');
              setIsWhatsAppModalOpen(true);
            }}
            onPrintReceipt={(sub) => {
              setSubscriberForReceipt(sub);
              setReceiptCustomAmount(undefined);
              setIsReceiptModalOpen(true);
            }}
            onEdit={(sub) => {
              setSubscriberToEdit(sub);
              setIsSubscriberModalOpen(true);
            }}
            onDelete={handleDeleteSubscriber}
            onAddTicketForSubscriber={(sub) => {
              setTicketToEdit(null);
              setTicketPrefillSubscriberId(sub.id);
              setIsTicketModalOpen(true);
            }}
            onViewPaymentHistory={(sub) => {
              setSubscriberForHistory(sub);
              setIsHistoryModalOpen(true);
            }}
            onBatchReminderForOverdue={() => {
              setActiveTab('reminders');
            }}
            onOpenAddModal={() => {
              setSubscriberToEdit(null);
              setIsSubscriberModalOpen(true);
            }}
            onOpenImportModal={canSeeMoney(currentUser.role) ? () => setIsImportModalOpen(true) : undefined}
            onOpenManageProviders={() => {
              setProviderToEdit(null);
              setIsProviderModalOpen(true);
            }}
          />
        )}

        {safeActiveTab === 'dashboard' && (
          <div className="space-y-6">
          <DashboardView
            subscribers={activeSubscribers}
            payments={payments}
            expenses={expenses}
            onOpenCash={() => setActiveTab('cash')}
            tickets={tickets}
            currentUser={currentUser}
            onSetTarget={currentUser.role === 'admin' ? (t) => { setSettings(prev => ({ ...prev, monthlyTarget: t || undefined })); notify(t ? `هدف الشهر: ${formatCurrency(t, settings.currency)}` : 'الهدف تلقائي حسب المشتركين.', 'success'); } : undefined}
            towerPoints={towerPoints}
            settings={settings}
            leads={leads}
            onOpenCampaign={(seg) => { setMarketingSegment(seg); setActiveTab('marketing'); }}
            onOpenDebts={() => setActiveTab('debts')}
            onSetAdSpend={currentUser.role === 'admin' ? (month, amount) => { setSettings(prev => { const next = { ...(prev.adSpend || {}) }; if (amount) next[month] = amount; else delete next[month]; return { ...prev, adSpend: next }; }); notify(amount ? `كلفة الإعلانات هذا الشهر: ${formatCurrency(amount, settings.currency)}` : 'حُذفت كلفة الإعلانات لهذا الشهر.', 'success'); } : undefined}
            onOpenTowers={() => setActiveTab('towers')}
            onOpenDebt={(sub) => setDebtSubscriberId(sub.id)}
          />
          <DataHealthPanel
            subscribers={subscribers}
            settings={settings}
            currentUser={currentUser}
            onOpenProfile={(sub) => setProfileSubscriberId(sub.id)}
            onEdit={(sub) => { setSubscriberToEdit(sub); setIsSubscriberModalOpen(true); }}
            onArchive={currentUser.role === 'admin' ? handleArchive : undefined}
          />
          </div>
        )}

        {safeActiveTab === 'reports' && (
          <React.Suspense fallback={<ViewLoader label="جارٍ تحميل التقارير…" />}>
          <ReportsView
            subscribers={activeSubscribers}
            allSubscribers={subscribers}
            payments={payments}
            settings={settings}
            currentUser={currentUser}
            onDeletePayment={handleDeletePayment}
            expenses={expenses}
          />
          </React.Suspense>
        )}

        {safeActiveTab === 'reminders' && (
          <RemindersView
            showMoney={canSeeMoney(currentUser.role)}
            subscribers={activeSubscribers}
            settings={settings}
            payments={payments}
            onOpenProfile={(sub) => setProfileSubscriberId(sub.id)}
            onOpenDebt={(sub) => setDebtSubscriberId(sub.id)}
            onRenew={(sub) => {
              setSubscriberToRenew(sub);
              setIsRenewModalOpen(true);
            }}
            onOpenMessageModal={(sub, defaultTab) => {
              setSubscriberForWhatsApp(sub);
              setWhatsAppDefaultTab(defaultTab);
              setIsWhatsAppModalOpen(true);
            }}
          />
        )}

        {safeActiveTab === 'marketing' && (
          <MarketingView
            subscribers={activeSubscribers}
            payments={payments}
            providers={providers}
            settings={settings}
            currentUser={currentUser}
            onSaveSettings={(patch) => {
              if (currentUser.role !== 'admin') { notify('تعديل العروض والإعدادات للمدير العام فقط.', 'error'); return; }
              setSettings(prev => ({ ...prev, ...patch }));
            }}
            onOpenProfile={(sub) => setProfileSubscriberId(sub.id)}
            initialSegment={marketingSegment}
          />
        )}

        {safeActiveTab === 'debts' && (
          <DebtsView
            subscribers={activeSubscribers}
            payments={payments}
            settings={settings}
            onOpenDebt={(sub) => setDebtSubscriberId(sub.id)}
            onOpenProfile={(sub) => setProfileSubscriberId(sub.id)}
            onSetPromise={handleSetPromise}
          />
        )}

        {safeActiveTab === 'tickets' && (
          <TicketsView
            tickets={tickets}
            subscribers={subscribers}
            onOpenCreateModal={() => {
              setTicketToEdit(null);
              setIsTicketModalOpen(true);
            }}
            onEditTicket={(ticket) => {
              setTicketToEdit(ticket);
              setIsTicketModalOpen(true);
            }}
            onDeleteTicket={handleDeleteTicket}
            onQuickResolve={handleQuickResolveTicket}
            onQuickClose={handleQuickCloseTicket}
            settings={settings}
            onFeedback={handleTicketFeedback}
          />
        )}

        {safeActiveTab === 'providers' && (
          <ProvidersView
            providers={providers}
            subscribers={activeSubscribers}
            settings={settings}
            towers={towerPoints}
            onSaveProviders={(v) => { beginUndo('تعديل المزودين'); setProviders(v); }}
            onSaveTowers={(v) => { beginUndo('تعديل الأبراج'); setTowerPoints(v); }}
            onSchedulePrice={currentUser.role === 'technician' ? undefined : handleSchedulePrice}
            onOpenEditTowerModal={(tow) => {
              setTowerToEdit(tow);
              setIsTowerModalOpen(true);
            }}
            onOpenAddTowerModal={() => {
              setTowerToEdit(null);
              setIsTowerModalOpen(true);
            }}
            onOpenTowersTab={() => setActiveTab('towers')}
            onOpenEditProviderModal={(prov) => {
              setProviderToEdit(prov);
              setIsProviderModalOpen(true);
            }}
            onOpenAddProviderModal={() => {
              setProviderToEdit(null);
              setIsProviderModalOpen(true);
            }}
            onNavigateToSubscribersWithProvider={() => {
              setActiveTab('subscribers');
            }}
          />
        )}

        {safeActiveTab === 'cash' && (
          <React.Suspense fallback={<ViewLoader />}>
            <CashView
              payments={payments}
              expenses={expenses}
              subscribers={subscribers}
              towers={towerPoints}
              settings={settings}
              currentUser={currentUser}
              cashCloses={cashCloses}
              onSaveCashClose={(close) => {
                if (currentUser.role === 'technician') return;
                beginUndo(`استلام صندوق ${close.staffName}`);
                setCashCloses(prev => prev.some(c => c.id === close.id) ? prev.map(c => (c.id === close.id ? close : c)) : [close, ...prev]);
                notify(`تم تسجيل استلام ${formatCurrency(close.counted, settings.currency)} من ${close.staffName}.`, 'success');
              }}
              onSaveExpense={(exp) => {
                if (currentUser.role === 'technician') return;
                beginUndo('حفظ مصروف');
                setExpenses(prev => prev.some(e => e.id === exp.id) ? prev.map(e => (e.id === exp.id ? exp : e)) : [exp, ...prev]);
              }}
              onSaveExpenses={(list) => {
                if (currentUser.role === 'technician') return;
                beginUndo(`إضافة ${list.length} مصروف`);
                setExpenses(prev => [...list, ...prev]);
              }}
              onDeleteExpense={(id) => {
                if (currentUser.role !== 'admin') return;
                beginUndo('حذف مصروف');
                setExpenses(prev => prev.filter(e => e.id !== id));
              }}
            />
          </React.Suspense>
        )}

        {safeActiveTab === 'towers' && (
          <TowersView
            subscribers={activeSubscribers}
            payments={canSeeMoney(currentUser.role) ? payments : []}
            expenses={canEditTowers ? expenses : []}
            leads={leads}
            onOpenLeads={() => setActiveTab('leads')}
            onOpenMap={() => setActiveTab('map')}
            towers={towerPoints}
            settings={settings}
            canEdit={canEditTowers}
            showMoney={canSeeMoney(currentUser.role)}
            onAddTower={() => {
              setTowerToEdit(null);
              setIsTowerModalOpen(true);
            }}
            onEditTower={(tow) => {
              setTowerToEdit(tow);
              setIsTowerModalOpen(true);
            }}
            onDeleteTower={handleDeleteTower}
            userName={currentUser.name}
            onSaveMaintenance={(tower, label) => {
              beginUndo(label);
              // الفني: تاريخ التنفيذ فقط (الخادم يفرض الشيء نفسه)
              setTowerPoints(prev => prev.map(t => t.id !== tower.id ? t : canEditTowers ? tower : mergeMaintenanceDone(t, tower, currentUser.name, todayStr()) || t));
              if (!canEditTowers) notify('تم تسجيل تنفيذ الصيانة.', 'success');
            }}
            onRegisterTower={handleRegisterTower}
            onMoveSubscribers={handleMoveTowerSubscribers}
            onShowSubscribers={(name) => {
              setTowerFilterRequest({ name, nonce: Date.now() });
              setActiveTab('subscribers');
            }}
          />
        )}

        {safeActiveTab === 'map' && (
          <MapView subscribers={subscribers} towers={towerPoints} tickets={tickets} leads={leads} onOpenProfile={(sub) => setProfileSubscriberId(sub.id)} />
        )}
        {safeActiveTab === 'devices' && (
          <DevicesView
            devices={devices}
            subscribers={activeSubscribers}
            currency={settings.currency}
            canDelete={currentUser.role !== 'technician'}
            showMoney={currentUser.role !== 'technician'}
            onSave={handleSaveDevices}
            onDelete={handleDeleteDevice}
          />
        )}
        {safeActiveTab === 'leads' && (
          <LeadsView
            leads={leads}
            towers={towers}
            ispName={settings.ispName}
            userName={currentUser.name}
            canDelete={currentUser.role !== 'technician'}
            onSave={handleSaveLead}
            onDelete={handleDeleteLead}
            onConvert={handleConvertLead}
          />
        )}

        {safeActiveTab === 'users' && (
          <UsersManagementView
            currentUser={currentUser}
            users={staffUsers}
            onSaveUser={handleSaveStaffUser}
            onDeleteUser={handleDeleteStaffUser}
            onSwitchUser={requestSwitchUser}
            forceOpenAddModal={forceOpenAddUserModal}
            onResetForceOpenAddModal={() => setForceOpenAddUserModal(false)}
          />
        )}
        {safeActiveTab === 'users' && currentUser.role === 'admin' && <AuditLogView />}

        {safeActiveTab === 'settings' && (
          <SettingsView
            settings={settings}
            subscribers={subscribers}
            payments={payments}
            tickets={tickets}
            providers={providers}
            currentUser={currentUser}
            adminUser={currentUser}
            onSaveSettings={setSettings}
            onRestoreFullBackup={handleRestoreFullBackup}
            onResetToDemoData={handleClearAllData}
            onUpdateAdminPassword={handleUpdateAdminPassword}
            onNavigateToProviders={() => setActiveTab('providers')}
            staffUsers={staffUsers}
            towers={towerPoints}
            expenses={expenses}
            devices={devices}
            leads={leads}
            cashCloses={cashCloses}
            payClaims={payClaims}
          />
        )}
        </div>
        </React.Suspense>
        )}
      </main>
      {lastUndo && <div className="h-16 no-print" aria-hidden="true" />}

      {/* Footer */}
      <footer className={`relative border-t border-slate-800/60 bg-slate-950/70 backdrop-blur-sm py-4 ${simpleMode ? 'pb-6' : 'pb-[calc(7.5rem+env(safe-area-inset-bottom))]'} lg:pb-4 text-center text-xs text-slate-400 no-print`}>
        <p>
          {settings.ispName} (العراق - البصرة - قضاء الزبير) © {new Date().getFullYear()}
          {settings.contactPhone && <> • هاتف وواتساب:{' '}<span className="font-mono text-cyan-400 font-semibold" dir="ltr">{settings.contactPhone}</span></>}
        </p>
        <PoweredBy className="mt-1.5" />
      </footer>

      {canUseAdvisor(currentUser.role) && (
        <AdvisorFab
          raised={!simpleMode}
          subscribers={activeSubscribers}
          payments={payments}
          tickets={tickets}
          providers={providers}
          towers={towerPoints}
          settings={settings}
          expenses={expenses}
          currentUser={currentUser}
          onChangeProvider={(p) => {
            if (currentUser.role !== 'admin') return;
            setSettings(prev => ({ ...prev, advisorProvider: p }));
            notify('تم تغيير محرك المستشار الذكي.', 'success');
          }}
          onSaveNotes={(notes) => {
            if (currentUser.role !== 'admin') return;
            setSettings(prev => ({ ...prev, advisorNotes: notes }));
            notify('تم حفظ معلومات العمل للمستشار.', 'success');
          }}
        />
      )}

      <UndoBar entry={lastUndo} count={undoCount} raised={!simpleMode} onUndo={handleUndo} />

      <DebtModal
        subscriber={debtSubscriber}
        payments={payments}
        settings={settings}
        currentUser={currentUser}
        onClose={() => setDebtSubscriberId(null)}
        onAddPayment={(id, data) => handleAddPayment(id, { ...data, paymentType: 'debt_installment' })}
        onAdjustDebt={handleAdjustDebt}
        onAddDebt={handleAddDebt}
        onSetPlan={handleSetInstallmentPlan}
      />

      <SyncStatusBadge
        previewMode={PREVIEW_MODE}
        status={syncStatus}
        notice={syncNotice}
        onDismissNotice={() => setSyncNotice(null)}
        onSyncNow={() => { void syncNow(); }}
      />

      {/* Modals */}
      <SubscriberModal
        isOpen={isSubscriberModalOpen}
        onClose={() => {
          setIsSubscriberModalOpen(false);
          setSubscriberToEdit(null);
          setSubscriberPrefill(null);
        }}
        onSave={(sub) => {
          handleSaveSubscriber(sub);
          if (subscriberPrefill && !sub.id) {
            const lead = subscriberPrefill.lead;
            setLeads(prev => prev.map(l => (l.id === lead.id ? { ...l, status: 'installed', updatedAt: new Date().toISOString() } : l)));
            setSubscriberPrefill(null);
          }
        }}
        prefill={subscriberPrefill?.data}
        subscriberToEdit={subscriberToEdit}
        subscribers={activeSubscribers}
        promotions={settings.promotions}
        providers={providers}
        towers={towers}
        currentUser={currentUser}
        onOpenManageProviders={() => {
          setProviderToEdit(null);
          setIsProviderModalOpen(true);
        }}
      />

      <QuickRenewModal
        isOpen={isRenewModalOpen}
        onClose={() => {
          setIsRenewModalOpen(false);
          setSubscriberToRenew(null);
          setClaimToRenew(null);
        }}
        subscriber={subscriberToRenew}
        received={claimToRenew}
        onConfirmRenewal={handleConfirmRenewal}
        promotions={settings.promotions}
        referralBonus={(() => {
          if (!subscriberToRenew) return null;
          const pend = pendingReferrals(subscriberToRenew, subscribers);
          const days = (settings.referralRewardDays ?? 10) * pend.length;
          return days > 0 ? { days, names: pend.map(s => s.name) } : null;
        })()}
      />

      <WhatsAppReminderModal
        isOpen={isWhatsAppModalOpen}
        onClose={() => {
          setIsWhatsAppModalOpen(false);
          setSubscriberForWhatsApp(null);
        }}
        subscriber={subscriberForWhatsApp}
        settings={settings}
        defaultTab={whatsAppDefaultTab}
        showMoney={canSeeMoney(currentUser.role)}
      />

      <QiPayHost settings={settings} />

      <ReceiptModal
        isOpen={isReceiptModalOpen}
        onClose={() => {
          setIsReceiptModalOpen(false);
          setSubscriberForReceipt(null);
        }}
        subscriber={subscriberForReceipt}
        settings={settings}
        customAmount={receiptCustomAmount}
        payment={receiptPayment}
      />

      <TicketModal
        isOpen={isTicketModalOpen}
        onClose={() => {
          setIsTicketModalOpen(false);
          setTicketToEdit(null);
          setTicketPrefillSubscriberId(null);
        }}
        ticketToEdit={ticketToEdit}
        initialSubscriberId={ticketPrefillSubscriberId}
        subscribers={subscribers}
        settings={settings}
        onSaveTicket={handleSaveTicket}
      />

      <ExcelImportModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        onImportComplete={handleImportComplete}
      />

      <PaymentHistoryModal
        isOpen={isHistoryModalOpen}
        onClose={() => {
          setIsHistoryModalOpen(false);
          setSubscriberForHistory(null);
        }}
        subscriber={subscriberForHistory}
        payments={payments}
        settings={settings}
        currentUser={currentUser}
        onAddPayment={handleAddPaymentFromHistory}
        onPrintReceipt={(sub, customAmt) => {
          setSubscriberForReceipt(sub);
          setReceiptCustomAmount(customAmt);
          setIsReceiptModalOpen(true);
        }}
        onDeletePayment={handleDeletePayment}
      />

      <UserLoginModal
        isOpen={isLoginModalOpen}
        onClose={() => setIsLoginModalOpen(false)}
        users={staffUsers}
        currentUser={currentUser}
        onLoginSuccess={handleSwitchStaffUser}
      />

      <ProviderModal
        isOpen={isProviderModalOpen}
        onClose={() => {
          setIsProviderModalOpen(false);
          setProviderToEdit(null);
        }}
        providerToEdit={providerToEdit}
        subscribers={subscribers}
        onSave={handleSaveProvider}
      />

      <TowerModal
        isOpen={isTowerModalOpen}
        onClose={() => {
          setIsTowerModalOpen(false);
          setTowerToEdit(null);
        }}
        towerToEdit={towerToEdit}
        subscribers={subscribers}
        onSave={handleSaveTower}
      />
    </div>
  );
}

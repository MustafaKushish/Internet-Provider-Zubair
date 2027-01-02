# CLAUDE.md

ISP manager for شبكة أولاد كشيش (Basra, Zubair): subscribers, renewals, debts, towers, cash.
UI is **Arabic, RTL**. README, chat replies to the owner: **German**. Commit messages: English.

## Workflow
- After every finished piece of work: commit, push and open (or update) the pull request right away, without asking. Don't offer to watch it.

## Save tokens
- Never read `package-lock.json`, `dist/`, `dist-preview/`, `.wrangler/`, `node_modules/`.
- `src/App.tsx` (~1700 lines) and the views are big: `grep -n` first, then read only the needed line range.
- Don't re-read a file after editing it. (Preview build forces the admin user; to test other roles temporarily patch `previewAdmin` in App.tsx and revert.) Batch edits per file.
- Check with `npm run lint` (tsc for app + worker), `npm test` (vitest, money math) and `npm run build`. CI runs all three on every pull request (`ci.yml`) and before each deploy.
- Browser check only when UI changed: `VITE_PREVIEW_MODE=true npx vite build --outDir <tmp>` then
  `npx vite preview --outDir <tmp>` (works without server, no login, empty data — seed localStorage key
  `sas_plus_subscribers_kashish_v1`).

## Layout
- Navigation: 5 sections in `src/components/nav.ts` (`NAV_GROUPS`: الرئيسية, المشتركون, المال = debts/cash/reports/dashboard,
  التسويق = marketing/reminders, المزيد = more page + tickets/towers/providers/users/settings). Pages (tabs) are unchanged and
  keep their access rules; a new page needs an entry in a group, `TAB_LABEL` and `TAB_ACCESS`. `SubNav` (in Header) shows the pages
  of the active section. Start page = `HomeView` (3 numbers + one "today" list from pure `utils/today.ts`); `MoreView` holds device
  and account actions (simple mode, bell, install, Excel, switch user, logout) via `hooks/useDeviceActions`.
- `src/App.tsx` (~1700 lines) — app state, thin handlers (set state + notify), tab routing, simple mode, modals. Views are
  `React.lazy` in `components/views/registry.ts` (preloaded when idle) and receive data + callbacks as props. Local persistence
  via `hooks/usePersist`; ticket/device/lead handlers live in `hooks/useRecordHandlers` (tested). Move further handler groups the same way.
- `src/utils/ledger.ts` — **pure money functions** (`buildRenewal`, `buildPayment`, `applyDebtAdjustment`,
  `reversePayment`). Change money behavior here and add a case in `src/utils/__tests__/ledger.test.ts`.
- `src/utils/undo.ts` + `src/hooks/useUndo.ts` + `components/UndoBar.tsx` — admin-only undo. Call `beginUndo('label')`
  as the first line of **every handler that changes subscribers/payments/tickets/providers/towers/expenses**; the hook
  diffs before/after and stores only the changed records (settings and staff users are not covered).
- `src/utils/debtBoard.ts` (pure: ranking, promise/plan/cool-down states, suggested amount, summary) + `views/DebtsView.tsx`
  (debts tab: 3 buttons per debtor: طالب / سدّد / وعد). `reminders.ts` builds WhatsApp text. Subscriber fields
  `promiseDate`/`promiseSetAt` hold a promise-to-pay; a later payment cancels it. Reminder history is device-local
  (`sas_plus_debt_reminded_v1`). `RemindersView` is now renewals only.
- Sessions/notifications: login has "remember this device" (`isRemembered` in `sync/api.ts`, localStorage). Remembered =
  60-day server session that renews on use (`authenticate` in worker) and **no idle lock**; otherwise 24 h + page-session
  + 60 min idle lock. Background notifications = Web Push without a payload: `worker/push.ts` (daily cron in
  `wrangler*.jsonc`, VAPID keys auto-created in `meta`, table `push_subs`), `shared/digest.ts` (counts only, no names) and
  `shared/vapid.ts`; `public/sw.js` fetches `/api/push/digest` on `push`; `src/utils/push.ts` subscribes (bell button).
  Only admin/accountant receive pushes. Bell = `components/NotificationBell.tsx` (popover portaled to body): grouped
  «now» alerts from pure `utils/alerts.ts` (one line per kind, not per subscriber) + log of every `notify()` in
  `utils/notificationCenter.ts` (device-local, merges repeats) + device-push row. Toasts: max 2, no duplicates. Local test: `wrangler dev --test-scheduled`, trigger `/cdn-cgi/handler/scheduled?cron=...`.
- Marketing tab `views/MarketingView.tsx` (offers in `settings.promotions`, admin edits; WhatsApp campaigns by segment with
  daily limit + 7-day cool-down, device-local history; referrals). Pure logic: `utils/marketing.ts` (segments lost/loyal/
  upgrade/tower, `pendingReferrals`, `referralBoard`, `fillTemplate`). Subscriber fields `referredBy`, `referralRewarded`,
  `noMarketing` (opt-out, also excluded from campaigns). Renewal dialog shows offers + upsell hint + referral bonus days.
- Marketing plan (first tab «التخطيط»): `utils/marketingPlan.ts` = readable idea library (`ACTION_IDEAS`, Arabic texts),
  `upcomingOccasions` (Ramadan/Eids via `Intl` islamic-umalqura, approximate; school start fixed), plan items in
  `settings.marketingPlan` (admin edits). Adding an offer idea can create a dated, linked promotion. Header badge =
  `planAlertCount` (items starting within 3 days).
- Year plan: `buildYearPlan(year)` / `missingYearPlan` (items carry `templateKey`, starts with December of the previous year).
  Offer kind `new_price` (`planPrices`, first month only, new subscribers only, never at renewal): `newCustomerDiscount`/
  `bestNewCustomerOffer` in `shared/promotions.ts`; `SubscriberModal` stores `cycleDiscount`+`cyclePromotionId`; worker
  `newCustomerViolation` checks non-admin creates. Subscriber field `switchedFrom` = came from a competitor.
- `shared/access.ts` — roles, tab access, collection rules (`COLLECTION_RULES`, `HIDDEN_FROM`). Used by UI **and**
  worker; edit only here. Don't import from `src`/`worker` in it.
- `src/components/views/*View.tsx` — one per tab; `SimpleHomeView` = simple mode home.
- Subscriber rows: only «تجديد», WhatsApp and «⋯» (`RowMenu` in `SubscribersView`: profile, debt, history, edit, receipt, ticket, delete). Keep new
  per-subscriber actions in that menu. Dashboard: no lists that exist elsewhere (urgent → Home, debtors → Debts, towers → Towers); empty cards are hidden.
- Labels are Arabic only (no «(Overdue)»/«(Paid)» in the UI).
- Receipt = thermal bon (80/58 mm, never an A4 invoice): pure `utils/receipt.ts` (`buildReceipt` from the `PaymentRecord` first: amount,
  method, months, offer, `remainingBalanceAfter`; ads = running offers max 3 + referral line; **no phone number and no PPPoE username on the bon**, privacy) + `ReceiptModal.tsx` (`ThermalReceipt`,
  `.thermal*` CSS in `index.css`, black on white only). Printing portals `.receipt-print` to body and sets `body.receipt-printing`.
  Copies (default 2: customer/shop, `copyLabels`) and printer prefs per device in `utils/printer.ts`. Windows app prints without dialog via
  `window.kashishDesktop` (`desktop/preload.js` → `desktop/print.js`): network mode renders each copy offscreen at 203 dpi and sends
  ESC/POS raster + cut to IP:9100 (pure `desktop/escpos.js`, private IPv4 only, tested); windows mode = silent `webContents.print`.
  Browser falls back to one print dialog for all copies.
- Qi card payments: `settings.qiPay` (`QiPaySettings`: `receiveNumber` = Super Qi receive/wallet number shown everywhere (the
  16-digit `cardNumber` is legacy and no longer used or saved), holder, official Super Qi QR as small B/W PNG data URL ≤40 KB;
  **never CVV or expiry**). Pure `utils/qiPay.ts` (Luhn, format, `qiPayReady`, WhatsApp line in `getWhatsAppTemplates`),
  `utils/qrImage.ts` (threshold + trim + nearest-neighbour scale), `QiPaySettingsCard` (Settings), `QiPayModal` (`openQiPay(sub)`
  from RowMenu/profile, host in App), bon block «ادفع بكي كارد». Staff still records the payment with method «كي كارد».
  Super Qi only accepts its own receive QR. Its content is an opaque numeric ID (e.g. 26 digits, no amount field, so no
  prefilled amount). Preferred storage `qiPay.qrText` (decoded via BarcodeDetector or lazy `jsqr` in `utils/qrCode.ts`, or typed)
  and re-rendered as crisp SVG (`qrSvg`, `qrcode-generator`); `qr` image is only the fallback (`qiQrSrc`). `isSelfMadeCardQr`
  rejects a QR that is just the card number («غير متاح»).
- Customer messages (WhatsApp) are templates: `utils/messageTemplates.ts` (`DEFAULT_TEMPLATES`, `TEMPLATE_META` with Arabic
  `{variables}`, `renderTemplate` drops a line whose variable is empty, `renderMessage`). `settings.messageTemplates` stores only
  changed texts; edited in Settings via `MessageTemplatesCard` (with footer `whatsappFooter`). `getWhatsAppTemplates`,
  `reminderMessage`, `installmentMessage`, `qiPayMessage`, `ticketMessage` (ticket status, in `feedback.ts`) all render through it. Never hard-code customer texts elsewhere.
- `src/components/*Modal.tsx`, `SubscriberProfile.tsx`, `QuickSearch.tsx`, `Header.tsx` (tabs, mobile bottom nav).
- `src/components/ui/` — `Dialogs.tsx` (`appConfirm`, `notify` instead of confirm/alert), `overlayExit.ts`, `CountUp`, `ViewLoader`,
  `BackButton` ("رجوع" in every dialog header), `backStack.ts` + `useEscapeKey` (Escape / phone back closes the top dialog;
  back with no dialog goes to the previous tab).
- `src/utils/localDb.ts` — device storage: all synced collections + sync state live in IndexedDB (`kashish`/`kv`, one value per key), read from
  an in-memory cache loaded by `initLocalDb` in `main.tsx` before the app renders. Everything changed in one tick goes out in **one transaction**
  (`writeLocal`, `tx.commit()` right away), so the sync state is never ahead of the data; keep it that way (never save one without the other, no
  debounce). Only one window per device is active (`utils/oneWindow.ts`, Web Lock; `OtherWindow` screen with «استخدمه هنا»): a replaced window
  stops writing (`checkWindow` before every write) and syncing (`engine.stop`), and never logs out the shared session. Failed save = keys stay dirty, retry, `StorageWarning` banner. Old
  localStorage data moves once, all or nothing (`verify` = check everything with the server once if it was nearly full). New synced collection: add
  its key to `LOCAL_KEYS` and `save` to its `useCloudSync` source. Small device prefs, token and active user stay in localStorage. Preview mode
  stays on localStorage completely (so seeding it works).
- `src/utils/storage.ts` — load/save of the collections (on `localDb`), money math (`getAmountDue`, `getRemainingDebt`), formatting, WhatsApp, Excel.
- `src/utils/debt.ts` (months-based debt), `installments.ts` (plans), `search.ts` (Arabic-tolerant search), `dates.ts` (local dates, `todayStr`).
- `src/sync/` — offline-first sync: local data + shadow copy, push diffs / pull by cursor to `/api/sync`. Deletes are pushed only when seen
  happening on this device (`trackDeletes`, stored in `pendingDeletes`); a record missing at app start without that is restored from the shadow
  (`recover`), never deleted on the server.
  `/api/sync` returns `cols` (collections this role may see); a device whose stored `cols` lacks one pulls everything once, because its cursor already
  passed those records (new collection after an app update, or office login after a technician).
- Technician data has no amounts: pure `shared/techView.ts`. The worker sends technicians `redact()`ed records (`payments` not at all, `HIDDEN_FROM`) and on
  every push restores money, cycle dates and archive fields from the stored record (`keepProtected`), so a new money field on a synced record **must** be added to `HIDDEN` there.
  A plan change or a new subscriber by a technician is priced by the server (`repriceForPlan`, `priceNewSubscriber`; `cashReceived` = technician name → first receipt with fixed id, dated `createdAt`; unknown plan → note in `notes`).
  Requests carry `view` (`full`/`tech`); a technician request without `tech` (old app version) gets 409. The device stores its `view` in the sync state; another role
  logging in runs `switchView` (push, full pull, replace all). Office login on a technician copy is blocked by `FullDataWait` until the full data is there; unsent office
  work blocks the switch to technician (`needsOffice`). On technician devices prices are `undefined`, never 0. Tests: `worker/__tests__/techView.test.ts` (real worker + SQLite + sync engine).
- `worker/sequence.ts` — receipt/ticket numbering and receipt lookups through two partial expression indexes. The query must repeat the index
  expression and `collection = 'payments'` literally; `worker/__tests__/sequence.test.ts` checks the query plans with `node:sqlite`. The schema is
  created only when its hash (`SCHEMA_TAG`, meta `schema`) changed, so a normal request costs one query for it (limit 50 per request).
- `worker/index.ts` — Cloudflare Worker + D1: auth (PBKDF2), roles, sync, audit log. `worker/advisor.ts` — AI advisor. UI = floating button bottom-right `components/AdvisorFab.tsx` (lazy `AdvisorPanel` in `views/AdvisorView.tsx`, chat stays alive when closed; bottom-left is the sync badge; `canUseAdvisor` in `shared/access.ts`). It is no page/tab anymore.
- Developer credit (advertising), Arabic: «تصميم وتطوير: Code Kontor» → https://codekontor.net in `components/PoweredBy.tsx` (`DEVELOPER`):
  app footer, login/lock screen and a text line at the bottom of the bon. Keep it.
- Server backups: `worker/backup.ts` (tables `backups` + `backup_chunks`, gzip via CompressionStream, 800 KB chunks, keep 14).
  Daily cron runs `createBackup('auto')` before the push digest; `/api/backups` (admin: list, POST = now, `/:id` = JSON in the
  manual-backup format, so the normal restore button works; no staff password hashes). UI `ServerBackupsCard` in Settings.
  Admin banner in App only when the newest server backup is older than 50 h or none exists (pure `backupReminder` in `utils/backup.ts`,
  reads `/api/backups`; unknown/offline = no banner; «خذ نسخة الآن» = POST). Local downloads don't count (they were per device).
- Customer portal (no login): `/k/<id>/<sig>` → `components/CustomerPortal.tsx` (route in `main.tsx`), data from public
  `/api/public/account/:id/:sig` (`worker/portal.ts`: HMAC-SHA256 with `meta.portal_secret`, 80-bit sig; returns name, plan, expiry,
  debt via `remainingDebtOf`, Qi info; **never phone/username/password**). Office fetches `/api/portal/sigs` into `utils/portal.ts`
  (cache) so templates stay sync: variable `{رابط_الحساب}`; line disappears without a sig. Admin `/api/portal/rotate` revokes all links.
  «بلّغ عن عطل» on the portal → `POST /api/public/account/:id/:sig/ticket` (one open ticket at a time, max 3/day) creates the ticket
  server-side via `writeServerRecord` (same version counter as sync, audit «صفحة المشترك») and `sendLiveAlert` pushes the office
  (meta `live_alert`, shown by the digest until `until`; no subscriber name on the lock screen).
- «دفعت المبلغ» on the portal (Qi section) → `POST /api/public/account/:id/:sig/paid` creates a `payClaims` record (`PayClaim`; one open at a time, max 3/day, push without
  name or amount). It is only a notice: **no debt changes until the office confirms** in `PayClaimsCard` (above both home views, bell kind `claim`). Pure `utils/payClaims.ts`:
  amount ≤ debt → `handleAddPayment`, more → `QuickRenewModal` with `received`; receipt id is fixed (`claimReceiptId`), so two devices confirming one claim give one receipt.
  Hidden from technicians; in sync, undo, backups and restore. The portal shows the latest claim's status.
- Tower monitoring: `TowerPoint.monitorHost` (private IPv4). The Windows app (`desktop/probe.js`, bridge `checkHosts`, app 1.2.0) does a
  TCP probe (port 80, then 8291; connect or refused = alive). `hooks/useTowerMonitor` checks every 2 min, pure `utils/towerMonitor.ts`
  (`applyCheck`: down only after 2 failed checks), notify + bell group `tower`, chip in `TowersView`. On change it POSTs
  `/api/towers/status` → `reportTowers` (meta `tower_alert`) pushes admins on a newly down tower; the digest shows it for 30 min.
- Two-factor login (optional per account): `worker/totp.ts` (RFC 6238 SHA-1, ±1 step, replay blocked via `last_step`, 8 one-time
  recovery codes stored as SHA-256). Login returns `{totpRequired:true}` 401 → `LockScreen`/`UserLoginModal` show the code field
  (`ApiError.data`). `/api/auth/totp` (status, setup, enable, disable with password); admin `DELETE /api/users/:id/totp` resets.
  UI `TwoFactorCard` in Settings, «2FA» badge + reset in users list. Failed codes count as login failures (lockout).
- New synced collection: also add it to undo, `worker/backup.ts`, manual backup export + restore (`SettingsView`) and `handleClearAllData`
  (clears everything except towers, providers, settings and staff).
- Devices & leads: collections `devices` (stock / installed with `ownership` loan|sold / faulty) and `leads` (new → contacted →
  scheduled → installed | lost), all roles create/update, office deletes. Pure `utils/devices.ts` (summary, `assignDevice`,
  `loanedDevicesOf`, `sortLeads`). Pages `DevicesView` (المزيد) and `LeadsView` (المشتركون group). Lead → «حوّل إلى
  مشترك» opens `SubscriberModal` with `prefill` and marks the lead installed on save. Archiving warns about loaned devices; profile
  lists the subscriber's devices; bell group `lead` for appointments due. Both are in sync, undo, backups and restore.
- Next tower («أين البرج القادم؟», `TowerPlanCard` in TowersView, office only): pure `utils/towerPlan.ts`. Ranking = only leads with
  `Lead.noCoverage` (button «خارج التغطية», also closed ones; `isUncovered`) per written area (`areaDemand` merges spellings; «أقرب برج» is no area),
  named as candidate from `MIN_UNCOVERED`. Calculator: `averageMargin`, `averageTowerCost` (last 3 **full** months, without `equipment`), `calcTower`;
  build cost is never prefilled. Distance to a tower is information, not coverage. Map layer «المهتمون» (violet, filled = no coverage).
- Map: `lat`/`lng` on `Subscriber` and `TowerPoint`, set via `LocationField` (GPS «موقعي الحالي» or pasted map link / coordinates,
  pure `utils/geo.ts` `parseLatLng`). Page `MapView` (tab `map`, all roles, lazy Leaflet + OSM tiles, circle markers coloured by
  status, ring = open ticket, red tower = down from tower monitoring; popups built with DOM, never HTML from data; «الطريق» link).
- Monthly report: on the 1st (Baghdad) the cron runs `runMonthlyPush` (once per month, meta `monthly_sent`) instead of the daily
  digest: pure `computeMonthly`/`monthlyText` in `shared/digest.ts` (revenue, cost, expenses, profit, new subscribers, debts) sent
  via `sendLiveAlert` (12 h). `GET /api/reports/monthly?month=YYYY-MM` (office) returns the numbers.
- Dashboard (`DashboardInsights`): KPI tiles with period toggle (month-to-date / last full month, each vs. the month before), growth card
  (`subscriberMovement` 6 months + `recentlyLapsed`, button opens the «lost» WhatsApp campaign via `MarketingView initialSegment`), debt aging
  and marketing result from pure `utils/dashboardStats.ts` (`debtAging`: payments clear carried debt first; `marketingStats`: new subs by
  offer/switch/referral, lead funnel, cost per new sub from `settings.adSpend[YYYY-MM]` (admin edits; fallback = «marketing» expenses);
  `customerValue` (ARPU, churn → lifetime, value, max cost per new sub), `costBreakdown` (wholesale + expense categories), `towerHealth`
  (load = subs ÷ `TowerPoint.capacity`, warn ≥85%; uptime from server outage log). Cards are hideable/reorderable per user+device
  (`utils/dashboardLayout.ts`, `Card cid` + `LayoutCtx`, CSS `order`). Tower outage log: `shared/towerUptime.ts`, meta `tower_outages`
  updated in `reportTowers`, `GET /api/towers/uptime` (office), `hooks/useTowerUptime`; the monitor reports once at start.
- Server errors: the worker catch-all logs to meta `error_log` (`shared/serverErrors.ts`: `safePath` strips ids/sigs, max 30, 6-char `ref`);
  transient D1/network errors return 503 (client treats as retry), others 500 «خطأ داخلي في الخادم (رمز …)». Admin `GET/DELETE /api/errors`,
  UI `ServerErrorsCard` in Settings. `syncEngine` splits a failing push chunk into single changes and skips a change that still fails
  (`stuck`, retried next sync) so one bad record never blocks the rest. If the failing change is a receipt, its subscriber is held back too
  (`held`), otherwise the server would reject the uncovered `paidAmount` and the debt would return. Tests: `src/sync/__tests__`. Pull skips records with corrupt JSON.
- Customer feedback: template `feedback` (variable `{سبب_التقييم}`), pure `utils/feedback.ts` (`feedbackMessage`, `feedbackStats`,
  `showInstallFeedback` = new non-imported subscriber ≤30 days). `Feedback {sentAt, stars 1–5, at, by}` on `SupportTicket.feedback`
  (resolved/closed cards, `handleTicketFeedback`) and `Subscriber.installFeedback` (profile). `FeedbackPanel` = WhatsApp ask + stars.
  Dashboard card `satisfaction` (3 months, unhappy ≤2★ listed).
- Tower maintenance: `TowerPoint.maintenance: MaintenanceTask[]` (kind, everyDays, lastDone, lastBy); pure `utils/maintenance.ts`
  (`nextDue`, `dueTasks` soon = 3 days, `markDone`). `TowerMaintenanceModal` from TowersView («الصيانة», due banner); office edits
  (towers rule), technicians only mark tasks done: `shared/maintenance.ts` `mergeMaintenanceDone` puts newer `lastDone` dates on the **current**
  server record and ignores the rest of the technician's (maybe outdated) copy. Bell group `maintenance` (from 3 days before, detail with `dueLabel`). `TowerModal` keeps `maintenance` on save.
- Evening cash close: collection `cashCloses` (`CashClose`: date, staffName, expected = cash hand-over from receipts − expenses,
  counted, note, closedBy; look up only via `findClose` (date + full name; ids before 2026-12-23 are truncated), a recount reuses the
  record's id, new ids = `closeId` name hash). Office creates/updates, admin deletes, hidden from
  technicians; in sync, undo, server backups and restore. Pure `utils/cashClose.ts` (`diffKind` ±250 tolerance, `closeSummary`,
  `monthlyShortages`, `openHandovers`). UI `HandoverStrip` per staff in CashView «تسليم الصندوق». Bell group `cash` after 20:00.
- App update notice: pure `buildTag` + `watchForUpdates` in `utils/appUpdate.ts` compare the running `/assets/` files with the served `/` (5 s after start, on return to the
  app, back online, every 10 min) → `UpdateBanner` (below the header, lock screen). Never reload without a tap; the tap flushes local data first.
- `desktop/` — Electron shell that only loads the hosted URL.
- Deploy: push to `main` → GitHub Action → `wrangler deploy`.

## Domain rules (don't break)
- Debt = `salePrice × cycleMonths + carriedDebt − cycleDiscount − paidAmount`. Offers: free months go into `cycleMonths`
  (longer expiry) and their value into `cycleDiscount`; never lower debt any other way. Rules in `shared/promotions.ts`
  (UI and worker); the worker rejects non-admin renewals whose discount does not match an offer, or that drop old debt. Payments only via receipts (`PaymentRecord`);
  never edit `paidAmount` directly in a form. Partial payments: `handleAddPayment` adds to `paidAmount`.
- Extra amounts (router, cable): in the renewal dialog → `RenewalInput.extraCharge` (goes into `carriedDebt`, kept on the receipt as `extraCharge`/`extraChargeNote`,
  **no `debtLog`**, so accountants may use it); outside a renewal «إضافة دين» in `DebtModal` → `addDebt` (admin only, logged in `debtLog`, leaves `paidAmount` alone).
- Renewal carries unpaid debt into `carriedDebt`. Only admin may lower debt (`handleAdjustDebt`, logged in `debtLog`);
  the server rejects a `paidAmount` increase not covered by payment records in the same push.
- Roles: `admin`, `accountant`, `technician`. Technicians see no money and cannot renew (`canSeeMoney`; WhatsApp texts for them use `hideMoney`, which drops every line with an amount). Rules live in `shared/access.ts`.
- Subscriber usernames (PPPoE) are **case-sensitive** (`Ali` ≠ `ali`): never `.toLowerCase()` them for comparing or storing.
  Search uses smart case (`search.ts`: a capital letter in the query = exact username); import dedupe is `importDedupe.ts`.
  Username/search/password inputs need `autoCapitalize="none" autoCorrect="off" spellCheck={false}`. Names stay
  tolerant (`normalizeNameKey`). Staff login names are case-insensitive on purpose (D1 `COLLATE NOCASE`).
- Archived subscribers (`archived`) are excluded from lists/stats (`activeSubscribers` in App).

## UI conventions
- Tailwind 4 classes, dark slate theme. Overlays: root div gets `app-overlay` (animations are automatic), call
  `useEscapeKey(onClose)` in the dialog and use `<BackButton>` in its header. Scrolling is global in `index.css`
  (overlay scrolls, page behind is locked); long forms use `max-h-full flex flex-col` with a scrolling body and fixed footer (`QuickRenewModal`).
- Simple mode (default per user/device): big labeled buttons, ≥16px text. Keep new features reachable from
  `SubscriberProfile` instead of adding buttons to the simple list.
- Labels visible on inputs; buttons start with a verb; Arabic number/day forms (`formatMonthsAr`, `daysAr`).
- Glass design lives in `src/index.css` ("التصميم الزجاجي"): Tailwind `slate-900/800/700` are redefined as translucent, so
  `bg-slate-900` = glass card, `bg-slate-800` = glass chip/button, `border-slate-700` = soft white border. Don't use
  `text-slate-700..900` outside `.bg-white` paper (it would be translucent). `bg-slate-950` stays opaque (inputs, page).
  Blur only on header, bottom nav and dialogs (performance). One glass surface for all windows (`--glass-*` vars:
  every `.app-overlay > *`, `.glass-popover`, `.glass-toast`); don't give dialogs their own border colors/radius. Primary `bg-cyan/emerald/indigo-600|700` buttons get gradients.
- Color meaning: cyan = brand/primary, rose = expired/danger only, amber = expiring soon or debt, emerald = active/paid.
  Show a status color once per row (pill), keep avatars/secondary buttons neutral. Logout is neutral with a rose icon.
- Sizes: everything is rem. Type tokens (`--text-xs..2xl`) and tiny `text-[10/11px]` are raised in `index.css` ("مقياس الخط"); touch devices get 44px min tap targets. The user picks the root scale (4 steps, device-local) in «المزيد» (`utils/uiScale.ts`, applied in `main.tsx`). Don't use fixed px sizes for text or controls.
- Motion: transform/opacity only, honor `prefers-reduced-motion` (already global in `index.css`).

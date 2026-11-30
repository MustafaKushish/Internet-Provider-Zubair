import React from 'react';

// الأقسام تُحمَّل عند فتحها فقط (تسريع فتح المنظومة)، وتُحمَّل مسبقاً في وقت الفراغ
const viewLoaders = {
  HomeView: () => import('./HomeView').then(m => ({ default: m.HomeView })),
  MoreView: () => import('./MoreView').then(m => ({ default: m.MoreView })),
  MarketingView: () => import('./MarketingView').then(m => ({ default: m.MarketingView })),
  DebtsView: () => import('./DebtsView').then(m => ({ default: m.DebtsView })),
  SubscribersView: () => import('./SubscribersView').then(m => ({ default: m.SubscribersView })),
  DashboardView: () => import('./DashboardView').then(m => ({ default: m.DashboardView })),
  RemindersView: () => import('./RemindersView').then(m => ({ default: m.RemindersView })),
  TicketsView: () => import('./TicketsView').then(m => ({ default: m.TicketsView })),
  ProvidersView: () => import('./ProvidersView').then(m => ({ default: m.ProvidersView })),
  UsersManagementView: () => import('./UsersManagementView').then(m => ({ default: m.UsersManagementView })),
  TowersView: () => import('./TowersView').then(m => ({ default: m.TowersView })),
  SettingsView: () => import('./SettingsView').then(m => ({ default: m.SettingsView })),
  AuditLogView: () => import('./AuditLogView').then(m => ({ default: m.AuditLogView })),
  DevicesView: () => import('./DevicesView').then(m => ({ default: m.DevicesView })),
  LeadsView: () => import('./LeadsView').then(m => ({ default: m.LeadsView })),
  MapView: () => import('./MapView').then(m => ({ default: m.MapView })),
};
export const MapView = React.lazy(viewLoaders.MapView);
export const DevicesView = React.lazy(viewLoaders.DevicesView);
export const LeadsView = React.lazy(viewLoaders.LeadsView);
export const HomeView = React.lazy(viewLoaders.HomeView);
export const MoreView = React.lazy(viewLoaders.MoreView);
export const SubscribersView = React.lazy(viewLoaders.SubscribersView);
export const DebtsView = React.lazy(viewLoaders.DebtsView);
export const MarketingView = React.lazy(viewLoaders.MarketingView);
export const DashboardView = React.lazy(viewLoaders.DashboardView);
export const RemindersView = React.lazy(viewLoaders.RemindersView);
export const TicketsView = React.lazy(viewLoaders.TicketsView);
export const ProvidersView = React.lazy(viewLoaders.ProvidersView);
export const UsersManagementView = React.lazy(viewLoaders.UsersManagementView);
export const TowersView = React.lazy(viewLoaders.TowersView);
export const SettingsView = React.lazy(viewLoaders.SettingsView);
export const AuditLogView = React.lazy(viewLoaders.AuditLogView);

export function preloadViews() {
  const run = () => Object.values(viewLoaders).forEach(load => { void load().catch(() => {}); });
  const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
  if (w.requestIdleCallback) w.requestIdleCallback(run, { timeout: 8000 });
  else setTimeout(run, 4000);
}


import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Map as MapIcon } from 'lucide-react';
import type { Lead, Subscriber, SupportTicket, TowerPoint } from '../../types/isp';
import { ZUBAIR_CENTER, hasLocation, navigationUrl } from '../../utils/geo';
import { LEAD_OPEN, LEAD_STATUS_LABEL } from '../../utils/devices';
import { isUncovered } from '../../utils/towerPlan';
import { getDaysRemaining } from '../../utils/storage';
import { getTowerState, subscribeTowers } from '../../utils/towerMonitor';

interface Props {
  subscribers: Subscriber[];
  towers: TowerPoint[];
  tickets: SupportTicket[];
  leads: Lead[];
  onOpenProfile: (sub: Subscriber) => void;
}

type Layer = 'towers' | 'active' | 'expiring' | 'expired' | 'tickets' | 'leads';
const LAYER_LABEL: Record<Layer, string> = { towers: 'الأبراج', active: 'نشط', expiring: 'ينتهي قريباً', expired: 'منتهي', tickets: 'بلاغات مفتوحة', leads: 'المهتمون' };
const COLOR = { tower: '#22d3ee', towerDown: '#f43f5e', active: '#34d399', expiring: '#fbbf24', expired: '#fb7185', ticket: '#f43f5e', lead: '#a78bfa' };

/** عنصر نافذة الخريطة بالـ DOM مباشرة (لا HTML من بيانات المستخدم) */
function popup(title: string, lines: string[], actions: Array<{ label: string; href?: string; onClick?: () => void }>): HTMLElement {
  const box = document.createElement('div');
  box.dir = 'rtl';
  box.style.cssText = 'font-family:Cairo,system-ui,sans-serif;min-width:11rem;text-align:right';
  const h = document.createElement('div');
  h.textContent = title;
  h.style.cssText = 'font-weight:800;font-size:14px;margin-bottom:4px';
  box.appendChild(h);
  for (const l of lines) {
    const p = document.createElement('div');
    p.textContent = l;
    p.style.cssText = 'font-size:12px;color:#334155';
    box.appendChild(p);
  }
  const row = document.createElement('div');
  row.style.cssText = 'display:flex;gap:6px;margin-top:8px;flex-wrap:wrap';
  for (const a of actions) {
    const el = document.createElement(a.href ? 'a' : 'button');
    el.textContent = a.label;
    el.style.cssText = 'font-size:12px;font-weight:700;padding:6px 10px;border-radius:8px;background:#0e7490;color:#fff;border:0;cursor:pointer;text-decoration:none';
    if (a.href && el instanceof HTMLAnchorElement) { el.href = a.href; el.target = '_blank'; el.rel = 'noreferrer'; }
    if (a.onClick) el.addEventListener('click', a.onClick);
    row.appendChild(el);
  }
  box.appendChild(row);
  return box;
}

/** خريطة الأبراج والمشتركين والبلاغات (OpenStreetMap) */
export const MapView: React.FC<Props> = ({ subscribers, towers, tickets, leads, onOpenProfile }) => {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const group = useRef<L.LayerGroup | null>(null);
  const fitted = useRef(false);
  const [layers, setLayers] = useState<Record<Layer, boolean>>({ towers: true, active: true, expiring: true, expired: true, tickets: true, leads: true });
  const mon = useSyncExternalStore(subscribeTowers, getTowerState);

  const located = useMemo(() => subscribers.filter(s => !s.archived && hasLocation(s)), [subscribers]);
  const missing = subscribers.filter(s => !s.archived).length - located.length;
  const openTicketSubs = useMemo(() => new Set(tickets.filter(t => t.status === 'open' || t.status === 'in_progress').map(t => t.subscriberId)), [tickets]);
  const leadsLocated = useMemo(() => leads.filter(l => hasLocation(l) && (isUncovered(l) || LEAD_OPEN.includes(l.status))), [leads]);
  const towersLocated = towers.filter(hasLocation);

  useEffect(() => {
    if (!el.current || map.current) return;
    map.current = L.map(el.current, { zoomControl: true, attributionControl: true }).setView([ZUBAIR_CENTER.lat, ZUBAIR_CENTER.lng], 13);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap',
    }).addTo(map.current);
    group.current = L.layerGroup().addTo(map.current);
    return () => { map.current?.remove(); map.current = null; };
  }, []);

  useEffect(() => {
    const m = map.current, g = group.current;
    if (!m || !g) return;
    g.clearLayers();
    const pts: L.LatLngExpression[] = [];
    for (const s of located) {
      const days = getDaysRemaining(s.expiryDate);
      const kind: Layer = days < 0 ? 'expired' : days <= 3 ? 'expiring' : 'active';
      const hasTicket = openTicketSubs.has(s.id);
      if (!layers[kind] && !(hasTicket && layers.tickets)) continue;
      const ll: L.LatLngExpression = [s.lat!, s.lng!];
      pts.push(ll);
      if (hasTicket && layers.tickets) L.circleMarker(ll, { radius: 13, color: COLOR.ticket, weight: 3, fill: false }).addTo(g);
      L.circleMarker(ll, { radius: 7, color: '#0f172a', weight: 1.5, fillColor: COLOR[kind], fillOpacity: 0.95 })
        .bindPopup(() => popup(s.name, [
          `${s.planName}${s.towerName ? ` • ${s.towerName}` : ''}`,
          days < 0 ? `منتهي منذ ${-days} يوم` : `ينتهي ${s.expiryDate}`,
          ...(hasTicket ? ['⚠ بلاغ مفتوح'] : []),
        ], [
          { label: 'الملف', onClick: () => onOpenProfile(s) },
          { label: 'الطريق', href: navigationUrl({ lat: s.lat!, lng: s.lng! }) },
        ]))
        .addTo(g);
    }
    // المهتمون: ممتلئة = خارج التغطية، مفرغة = تصلهم التغطية
    if (layers.leads) {
      for (const l of leadsLocated) {
        const ll: L.LatLngExpression = [l.lat!, l.lng!];
        pts.push(ll);
        L.circleMarker(ll, { radius: 7, color: COLOR.lead, weight: 3, fillColor: isUncovered(l) ? COLOR.lead : '#ffffff', fillOpacity: 0.95 })
          .bindPopup(() => popup(l.name, [
            `مهتم • ${isUncovered(l) ? 'خارج التغطية' : LEAD_STATUS_LABEL[l.status]}`,
            ...(l.area ? [l.area] : []),
          ], [{ label: 'الطريق', href: navigationUrl({ lat: l.lat!, lng: l.lng! }) }]))
          .addTo(g);
      }
    }
    if (layers.towers) {
      for (const t of towersLocated) {
        const down = mon.status[t.id] && !mon.status[t.id].up;
        const ll: L.LatLngExpression = [t.lat!, t.lng!];
        pts.push(ll);
        L.circleMarker(ll, { radius: 11, color: '#0f172a', weight: 2, fillColor: down ? COLOR.towerDown : COLOR.tower, fillOpacity: 1 })
          .bindPopup(() => popup(`📡 ${t.name}`, [
            `${subscribers.filter(s => !s.archived && s.towerName === t.name).length} مشترك`,
            ...(down ? ['⚠ لا يستجيب'] : []),
          ], [{ label: 'الطريق', href: navigationUrl({ lat: t.lat!, lng: t.lng! }) }]))
          .addTo(g);
      }
    }
    // التكبير على النقاط مرة واحدة فقط (لا يقفز عند تبديل الطبقات)
    if (pts.length && !fitted.current) { m.fitBounds(L.latLngBounds(pts).pad(0.15), { maxZoom: 16 }); fitted.current = true; }
  }, [located, leadsLocated, towersLocated, layers, openTicketSubs, mon.status, subscribers, onOpenProfile]);

  const chip = (on: boolean) => `h-10 px-3 rounded-xl text-sm font-semibold cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${on ? 'bg-slate-700 text-white' : 'bg-slate-800/60 text-slate-500 line-through'}`;
  const dot = (c: string) => <span className="w-3 h-3 rounded-full inline-block" style={{ background: c }} aria-hidden="true" />;

  return (
    <div className="space-y-3">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl p-4 space-y-3">
        <div className="flex items-center gap-3">
          <span className="w-11 h-11 rounded-2xl bg-cyan-500/15 text-cyan-300 flex items-center justify-center"><MapIcon className="w-5 h-5" /></span>
          <div className="flex-1 min-w-0">
            <h1 className="text-lg font-bold text-white">الخريطة</h1>
            <p className="text-sm text-slate-400">الأبراج والمشتركون والمهتمون والبلاغات المفتوحة. اضغط على نقطة لفتح الملف أو الطريق إليها.</p>
          </div>
        </div>
        <div className="flex gap-2 overflow-x-auto no-scrollbar">
          {(Object.keys(LAYER_LABEL) as Layer[]).map(k => (
            <button key={k} type="button" aria-pressed={layers[k]} onClick={() => setLayers(x => ({ ...x, [k]: !x[k] }))} className={chip(layers[k])}>
              {dot(k === 'towers' ? COLOR.tower : k === 'tickets' ? COLOR.ticket : k === 'leads' ? COLOR.lead : COLOR[k])} {LAYER_LABEL[k]}
            </button>
          ))}
        </div>
        {(missing > 0 || towers.length > towersLocated.length) && (
          <p className="text-xs text-slate-400">
            {missing > 0 && <>{missing} مشترك بدون موقع. </>}
            {towers.length > towersLocated.length && <>{towers.length - towersLocated.length} برج بدون موقع. </>}
            أضف الموقع من «تعديل» بزر «موقعي الحالي» عند التركيب.
          </p>
        )}
      </div>
      <div ref={el} className="w-full h-[min(70vh,40rem)] rounded-2xl overflow-hidden border border-slate-700" style={{ background: '#e5e7eb' }} />
    </div>
  );
};

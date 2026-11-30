import { StaffUser } from '../types/isp';

// عنوان الخادم: نفس الموقع افتراضياً، ويمكن تغييره عند البناء عبر VITE_API_BASE
export const API_BASE: string = (import.meta as any).env?.VITE_API_BASE || '';
const TOKEN_KEY = 'sas_plus_api_token_v1';

/**
 * وضع المعاينة: نسخة تعمل بدون خادم (للتجربة فقط). تُبنى بـ VITE_PREVIEW_MODE=true
 * لا تسجيل دخول ولا مزامنة؛ البيانات محفوظة في هذا المتصفح فقط.
 */
export const PREVIEW_MODE: boolean = (import.meta as any).env?.VITE_PREVIEW_MODE === 'true';

export class ApiError extends Error {
  constructor(public status: number, message: string, public offline = false, public data?: any) {
    super(message);
  }
}

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // التخزين غير متاح
  }
}

const REMEMBER_KEY = 'sas_plus_remember_device';

/** «تذكرني على هذا الجهاز»: يبقى الدخول بعد إغلاق التطبيق، بلا قفل بسبب الخمول */
export function isRemembered(): boolean {
  try { return localStorage.getItem(REMEMBER_KEY) === '1'; } catch { return false; }
}

export function setRemembered(on: boolean): void {
  try {
    if (on) localStorage.setItem(REMEMBER_KEY, '1');
    else localStorage.removeItem(REMEMBER_KEY);
  } catch { /* التخزين غير متاح */ }
}

export async function apiRequest<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers.authorization = `Bearer ${token}`;
  if (options.body !== undefined) headers['content-type'] = 'application/json';

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method: options.method || (options.body !== undefined ? 'POST' : 'GET'),
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'لا يوجد اتصال بالخادم. تحقق من الإنترنت.', true);
  }

  let data: any = null;
  try {
    data = await res.json();
  } catch {
    // ليس JSON (مثلاً صفحة خطأ من الشبكة)
  }
  if (!res.ok) {
    const fallback = res.status >= 500
      ? `الخادم لم يكمل الطلب (${res.status}). حاول مرة أخرى بعد قليل.`
      : `خطأ من الخادم (${res.status})`;
    throw new ApiError(res.status, data?.error || fallback, res.status >= 502 && res.status <= 504, data);
  }
  return data as T;
}

type AuthResult = { token: string; user: StaffUser };

export const authApi = {
  status: () => apiRequest<{ ok: boolean; needsSetup: boolean }>('/api/status'),
  setup: (name: string, username: string, password: string, remember = false) =>
    apiRequest<AuthResult>('/api/setup', { body: { name, username, password, remember } }),
  login: (username: string, password: string, remember = false, totp?: string) =>
    apiRequest<AuthResult>('/api/auth/login', { body: { username, password, remember, totp } }),
  logout: () => apiRequest<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  me: () => apiRequest<{ user: StaffUser }>('/api/auth/me'),
  changePassword: (currentPassword: string, newPassword: string) =>
    apiRequest<{ user: StaffUser }>('/api/auth/password', { body: { currentPassword, newPassword } }),
};

export const usersApi = {
  list: () => apiRequest<{ users: StaffUser[] }>('/api/users'),
  create: (u: Partial<StaffUser>) => apiRequest<{ users: StaffUser[] }>('/api/users', { body: u }),
  update: (id: string, u: Partial<StaffUser>) =>
    apiRequest<{ users: StaffUser[] }>(`/api/users/${encodeURIComponent(id)}`, { method: 'PUT', body: u }),
  remove: (id: string) => apiRequest<{ users: StaffUser[] }>(`/api/users/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};

/** تسجيل الدخول وحفظ رمز الجلسة */
export async function loginAndStore(username: string, password: string, remember: boolean = isRemembered(), totp?: string): Promise<StaffUser> {
  const res = await authApi.login(username, password, remember, totp);
  setToken(res.token);
  setRemembered(remember);
  return res.user;
}

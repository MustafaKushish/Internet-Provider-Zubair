import { describe, expect, it } from 'vitest';
import { appendError, ERROR_LOG_MAX, isTransientError, safePath } from '../../../shared/serverErrors';

describe('server error log', () => {
  it('detects transient database/network errors', () => {
    expect(isTransientError('D1_ERROR: D1 DB is overloaded. Requests queued for too long.')).toBe(true);
    expect(isTransientError('Network connection lost.')).toBe(true);
    expect(isTransientError("TypeError: Cannot read properties of undefined (reading 'slice')")).toBe(false);
  });
  it('strips ids and signatures from paths', () => {
    expect(safePath('/api/public/account/sub_123/abcdef0123')).toBe('/api/public/account/:id/:sig');
    expect(safePath('/api/backups/42')).toBe('/api/backups/:n');
    expect(safePath('/api/users/u_9/totp')).toBe('/api/users/:id/totp');
  });
  it('keeps the newest entries first and caps the log', () => {
    let log = appendError(null, { at: 1, method: 'POST', path: '/api/sync', message: 'a', ref: 'A', transient: false });
    for (let i = 2; i <= ERROR_LOG_MAX + 5; i++) log = appendError(log, { at: i, method: 'GET', path: '/x', message: 'm', ref: String(i), transient: false });
    expect(log).toHaveLength(ERROR_LOG_MAX);
    expect(log[0].at).toBe(ERROR_LOG_MAX + 5);
  });
});

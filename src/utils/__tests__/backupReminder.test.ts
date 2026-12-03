import { describe, expect, it } from 'vitest';
import { backupReminder, daysAgoAr, SERVER_STALE_HOURS } from '../backup';

const H = 3_600_000;
const NOW = Date.parse('2026-12-03T14:00:00Z');

describe('backupReminder', () => {
  it('stays quiet while the nightly server backups run', () => {
    expect(backupReminder(NOW - 20 * H, NOW)).toEqual({ due: false, days: 0 });
    expect(backupReminder(NOW - (SERVER_STALE_HOURS - 1) * H, NOW).due).toBe(false);
  });
  it('warns when the server backups stopped or none exists', () => {
    expect(backupReminder(NOW - 55 * 24 * H, NOW)).toEqual({ due: true, days: 55 });
    expect(backupReminder(null, NOW)).toEqual({ due: true, days: null });
  });
  it('does not warn when the server state is unknown or the reminder is snoozed', () => {
    expect(backupReminder(undefined, NOW).due).toBe(false);
    expect(backupReminder(null, NOW, NOW + H).due).toBe(false);
    expect(backupReminder(null, NOW, NOW - H).due).toBe(true);
  });
});

describe('daysAgoAr', () => {
  it('uses Arabic number forms', () => {
    expect([0, 1, 2, 5, 11].map(daysAgoAr)).toEqual(['اليوم', 'أمس', 'قبل يومين', 'قبل 5 أيام', 'قبل 11 يوماً']);
  });
});

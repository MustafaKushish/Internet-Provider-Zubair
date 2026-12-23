import { describe, expect, it } from 'vitest';
import { mergeMaintenanceDone } from '../../../shared/maintenance';

const tower = { id: 'w', name: 'New name', capacity: 90, maintenance: [{ id: 'a', everyDays: 30, lastDone: '2026-12-01', lastBy: 'x' }, { id: 'b', everyDays: 90 }] };
const sent = (over: object, a?: string, b?: string) => ({ id: 'w', name: 'Old name', ...over, maintenance: [{ id: 'a', everyDays: 1, lastDone: a }, { id: 'b', lastDone: b }, { id: 'new', lastDone: '2026-12-20' }] });

describe('mergeMaintenanceDone', () => {
  it('takes only newer dates of existing tasks and keeps office edits', () => {
    const r = mergeMaintenanceDone(tower, sent({ capacity: 1 }, '2026-12-20', '2026-12-19'), 'فني', '2026-12-20')!;
    expect(r).toEqual({ ...tower, maintenance: [{ id: 'a', everyDays: 30, lastDone: '2026-12-20', lastBy: 'فني' }, { id: 'b', everyDays: 90, lastDone: '2026-12-19', lastBy: 'فني' }] });
  });
  it('ignores older, future and invalid dates', () => {
    expect(mergeMaintenanceDone(tower, sent({}, '2026-11-01', '2027-01-01'), 'f', '2026-12-20')).toBeNull();
    expect(mergeMaintenanceDone(tower, sent({}, 'gestern'), 'f', '2026-12-20')).toBeNull();
    expect(mergeMaintenanceDone(tower, null, 'f', '2026-12-20')).toBeNull();
    expect(mergeMaintenanceDone({ id: 'x' } as any, sent({}, '2026-12-20'), 'f', '2026-12-20')).toBeNull();
  });
});

import { buildPublicSchedule } from './public-schedule';

const weeklyHours = [{ dayOfWeek: 7, opensAt: '22:00', closesAt: '02:00' }];
describe('public monthly schedule', () => {
  it('includes overnight hours and suppresses carry after a special closure', () => {
    const base = { weeklyHours, open24Hours: false, specialHours: [] };
    expect(buildPublicSchedule(base, 2026, 12, [])[6].intervals).toEqual([{ opensAt: '00:00', closesAt: '02:00' }]);
    const closed = { ...base, specialHours: [{ date: '2026-12-06', open24Hours: false, intervals: [] }] };
    expect(buildPublicSchedule(closed, 2026, 12, [])[6].intervals).toEqual([]);
  });
  it('combines guard carry at month boundary with special closures and daily hours', () => {
    const base = { weeklyHours: [], open24Hours: false, specialHours: [{ date: '2026-12-01', open24Hours: false, intervals: [] }] };
    const days = buildPublicSchedule(base, 2026, 12, ['2026-11-30', '2026-12-01']);
    expect(days[0].intervals).toEqual([{ opensAt: '00:00', closesAt: '24:00' }]);
    expect(days[1].dutyIntervals).toEqual([{ opensAt: '00:00', closesAt: '08:00' }]);
    expect(days[2].intervals).toEqual([]);
  });
  it('supports leap years and 24 hour exceptions', () => {
    const days = buildPublicSchedule({ weeklyHours: [], open24Hours: false, specialHours: [{ date: '2028-02-29', open24Hours: true, intervals: [] }] }, 2028, 2, []);
    expect(days).toHaveLength(29);
    expect(days[28].intervals).toEqual([{ opensAt: '00:00', closesAt: '24:00' }]);
  });
});

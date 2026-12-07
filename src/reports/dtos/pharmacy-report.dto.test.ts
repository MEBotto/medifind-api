import { comparisonPeriod, PharmacyReportSchema } from './pharmacy-report.dto';

describe('pharmacy report filters', () => {
  it('accepts a bounded range and rejects invalid or reversed dates', () => {
    const good = { dateFrom: '2026-12-01', dateTo: '2026-12-31' };
    expect(PharmacyReportSchema.parse(good).groupBy).toBe('day');
    for (const input of [
      { ...good, dateFrom: '2026-02-30' }, { ...good, dateTo: '2026-11-30' },
      { ...good, dateFrom: '2025-01-01' }, { ...good, groupBy: 'hour' },
      { ...good, pharmacyId: 'other' },
    ]) expect(PharmacyReportSchema.safeParse(input).success).toBe(false);
  });
  it('computes a preceding period with the same number of inclusive days', () => {
    expect(comparisonPeriod({ dateFrom: '2026-12-01', dateTo: '2026-12-31', groupBy: 'week' }))
      .toEqual({ dateFrom: '2026-10-31', dateTo: '2026-11-30' });
    expect(comparisonPeriod({ dateFrom: '2028-03-01', dateTo: '2028-03-01', groupBy: 'day' }))
      .toEqual({ dateFrom: '2028-02-29', dateTo: '2028-02-29' });
  });
});

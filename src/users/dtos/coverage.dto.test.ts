import { UpdateMyCoverageSchema } from './coverage.dto';
const insurancePlanId = '123e4567-e89b-42d3-a456-426614174000';

describe('UpdateMyCoverageSchema', () => {
  it('preserves leading zeros and permits no membership number', () => {
    expect(UpdateMyCoverageSchema.parse({ insurancePlanId, membershipNumber: ' 00123-4 ' }))
      .toEqual({ insurancePlanId, membershipNumber: '00123-4' });
    expect(UpdateMyCoverageSchema.safeParse({ insurancePlanId, membershipNumber: null }).success).toBe(true);
  });
  it.each([{}, { insurancePlanId: 'invalid', membershipNumber: null },
    { insurancePlanId, membershipNumber: '' }, { insurancePlanId, membershipNumber: 'x'.repeat(65) },
    { insurancePlanId, membershipNumber: null, userId: 'other' },
    { insurancePlanId, membershipNumber: null, discount: 100 }])('rejects %j', value => {
    expect(UpdateMyCoverageSchema.safeParse(value).success).toBe(false);
  });
});

import { UpdateMyProfileSchema } from './profile.dto';

describe('UpdateMyProfileSchema', () => {
  it('accepts partial updates, normalizes whitespace and permits clearing optional fields', () => {
    expect(UpdateMyProfileSchema.parse({ username: '  tester  ', dni: null, phone: '+54 341 5551234' }))
      .toEqual({ username: 'tester', dni: null, phone: '+54 341 5551234' });
  });
  it.each([{}, { role: 'ADMIN' }, { email: 'a@b.com' }, { password: 'new-password' },
    { userId: 'someone' }, { personId: 'someone' }, { avatarId: null },
    { username: 'a' }, { firstName: '' }, { dni: '123' }, { dni: '00000000' },
    { phone: 'abc' }, { phone: '123' }])('rejects invalid or privileged fields: %j', value => {
    expect(UpdateMyProfileSchema.safeParse(value).success).toBe(false);
  });
});

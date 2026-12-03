import { ChangePasswordSchema } from './password.dto';

describe('ChangePasswordSchema', () => {
  it('preserves spaces in passwords and accepts a long passphrase', () => {
    const data = { currentPassword: 'old password', newPassword: '  new long password  ' };
    expect(ChangePasswordSchema.parse(data)).toEqual(data);
  });
  it.each([{}, { currentPassword: '', newPassword: 'long password' },
    { currentPassword: 'old', newPassword: 'short' },
    { currentPassword: 'same-password', newPassword: 'same-password' },
    { currentPassword: 'old', newPassword: 'あ'.repeat(25) },
    { currentPassword: 'old', newPassword: 'long password', userId: 'other' },
  ])('rejects invalid inputs', data => {
    expect(ChangePasswordSchema.safeParse(data).success).toBe(false);
  });
});

import { withUploadLimit } from './MediaUploadGuard';
describe('media upload guard', () => {
  it('limits concurrent work and releases capacity after failure', async () => {
    let release!: () => void;
    const waiting = new Promise<void>(resolve => { release = resolve; });
    const jobs = Array.from({ length: 4 }, (_, i) => withUploadLimit('guard-' + i, () => waiting));
    await expect(withUploadLimit('guard-extra', async () => true)).rejects.toMatchObject({ statusCode: 429 });
    release(); await Promise.all(jobs);
    await expect(withUploadLimit('guard-extra', async () => { throw new Error('failed'); })).rejects.toThrow('failed');
    await expect(withUploadLimit('guard-extra', async () => true)).resolves.toBe(true);
  });
  it('limits attempts per account', async () => {
    for (let i = 0; i < 30; i++) await withUploadLimit('rate-test', async () => true);
    await expect(withUploadLimit('rate-test', async () => true)).rejects.toMatchObject({ statusCode: 429 });
  });
});

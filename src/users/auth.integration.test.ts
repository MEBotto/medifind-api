import 'reflect-metadata';
import sharp from 'sharp';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MediaAsset } from '@/media/models/MediaAsset';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { randomUUID } from 'crypto';
import app from '@/app';
import AppDataSource from '@/data-source';
import { User } from './models/User';
import { Role } from '@/roles/models/Role';
import { DEFAULT_ROLES } from '@/roles/constants/role-codes';
import { getJwtSecret } from '@/utils/jwt-secret';

const suite = process.env.RUN_DB_INTEGRATION === 'true' ? describe : describe.skip;

suite('Authentication API (isolated PostgreSQL)', () => {
  const suffix = randomUUID();
  const credentials = {
    username: `test_${suffix}`,
    email: `test_${suffix}@example.test`,
    password: 'TestPassword123!',
    firstName: 'Test',
    lastName: 'User',
  };

  let userId: string;
  let token: string;

  beforeAll(async () => {
    if (process.env.NODE_ENV !== 'test' || process.env.DB_INTEGRATION_ISOLATED !== 'true') {
      throw new Error('Requires isolated test database');
    }

    await AppDataSource.initialize();

    const repository = AppDataSource.getRepository(Role);

    for (const role of DEFAULT_ROLES) {
      const existing = await repository.findOneBy({
        code: role.code,
      });

      if (!existing) {
        await repository.save(repository.create(role));
      }
    }
  });

  afterAll(async () => {
    if (!AppDataSource.isInitialized) return;

    try {
      await AppDataSource.getRepository(User).delete({
        email: credentials.email,
      });
    } finally {
      await AppDataSource.destroy();
    }
  });

  it('registers a customer without exposing the password', async () => {
    const response = await request(app).post('/api/auth/register').send(credentials);

    expect(response.status).toBe(201);
    expect(response.body.code).toBe('AUTH_REGISTER_SUCCESS');
    expect(response.body.data.user.id).toEqual(expect.any(String));
    expect(response.body.data.user.id).not.toBe('');
    expect(response.body.data.user.password).toBeUndefined();

    userId = response.body.data.user.id;
  });

  it('authenticates a customer and returns a valid JWT', async () => {
    const response = await request(app).post('/api/auth/login').send({
      email: credentials.email,
      password: credentials.password,
    });

    expect(response.status).toBe(200);
    expect(response.body.data.token).toEqual(expect.any(String));
    expect(response.body.data.user.id).toBe(userId);
    expect(response.body.data.user.email).toBe(credentials.email);
    expect(response.body.data.user.password).toBeUndefined();

    token = response.body.data.token;

    expect(() => jwt.verify(token, getJwtSecret())).not.toThrow();
  });

  it('rejects an incorrect password', async () => {
    const response = await request(app).post('/api/auth/login').send({
      email: credentials.email,
      password: 'IncorrectPassword123!',
    });

    expect(response.status).toBe(401);
  });

  it('rejects requests without an access token', async () => {
    const response = await request(app).get(`/api/users/${userId}`);

    expect(response.status).toBe(401);
  });

  it('rejects invalid tokens without exposing sensitive data', async () => {
    const response = await request(app)
      .get(`/api/users/${userId}`)
      .set('Authorization', 'Bearer invalid.token.value');

    expect(response.status).toBe(401);
    expect(response.body.status).toBe('error');
    expect(response.body.code).toBe('REQUEST_FAILED');
    expect(response.body.data).toBeUndefined();
    expect(response.body.token).toBeUndefined();
  });

  it('prevents customers from accessing administrative endpoints', async () => {
    const response = await request(app)
      .get(`/api/users/${userId}`)
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(403);
  });
  it('uploads, replaces, privately serves and removes avatars', async () => {
    const root = await mkdtemp(join(tmpdir(), 'medifind-avatar-test-'));
    const oldPath = process.env.STORAGE_LOCAL_PATH;
    const oldProvider = process.env.STORAGE_PROVIDER;
    process.env.STORAGE_LOCAL_PATH = root;
    process.env.STORAGE_PROVIDER = 'local';
    const auth = 'Bearer ' + token;
    const picture = await sharp({ create: { width: 32, height: 64, channels: 3, background: 'blue' } }).png().toBuffer();
    try {
      const upload = () => request(app).put('/api/users/me/avatar').set('Authorization', auth).set('Content-Type', 'image/png').send(picture);
      await request(app).put('/api/users/me/avatar').set('Content-Type', 'image/png').send(picture).expect(401);
      await request(app).put('/api/users/me/avatar').set('Authorization', auth).set('Content-Type', 'image/png').send(Buffer.from('invalid')).expect(422);
      const first = await upload().expect(200);
      const firstId = first.body.data.avatarId;
      const path = first.body.data.avatarUrl;
      expect(path).toBe('/api/media/' + firstId);
      await request(app).get(path).expect(401);
      await request(app).get(path).set('Authorization', auth).expect('Content-Type', /image\/webp/).expect(200);
      const me = await request(app).get('/api/auth/me').set('Authorization', auth).expect(200);
      expect(me.body.data.avatarId).toBe(firstId);
      const second = await upload().expect(200);
      expect(second.body.data.avatarId).not.toBe(firstId);
      await request(app).get(path).set('Authorization', auth).expect(404);
      expect(await AppDataSource.getRepository(MediaAsset).findOneBy({ id: firstId })).toBeNull();
      await request(app).delete('/api/users/me/avatar').set('Authorization', auth).expect(200);
      await request(app).delete('/api/users/me/avatar').set('Authorization', auth).expect(200);
      await request(app).get(second.body.data.avatarUrl).set('Authorization', auth).expect(404);
      expect(await AppDataSource.getRepository(MediaAsset).countBy({ uploadedBy: userId })).toBe(0);
    } finally {
      await AppDataSource.getRepository(User).update(userId, { avatarId: null });
      await AppDataSource.getRepository(MediaAsset).delete({ uploadedBy: userId });
      await rm(root, { recursive: true, force: true });
      if (oldPath === undefined) delete process.env.STORAGE_LOCAL_PATH; else process.env.STORAGE_LOCAL_PATH = oldPath;
      if (oldProvider === undefined) delete process.env.STORAGE_PROVIDER; else process.env.STORAGE_PROVIDER = oldProvider;
    }
  });
});

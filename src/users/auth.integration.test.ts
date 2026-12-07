import 'reflect-metadata';
import sharp from 'sharp';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CatalogProduct } from '@/products/models/CatalogProduct';
import { Pharmacy } from '@/pharmacies/models/Pharmacy';
import { CatalogRequest, CatalogRequestStatus, CatalogRequestType } from '@/products/models/CatalogRequest';
import { MediaAsset } from '@/media/models/MediaAsset';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { randomUUID } from 'crypto';
import app from '@/app';
import AppDataSource from '@/data-source';
import { Person } from '@/customers/models/Person';
import { AuditLog } from '@/audit/models/AuditLog';
import { User } from './models/User';
import { RefreshSession } from './models/RefreshSession';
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
      const user = await AppDataSource.getRepository(User).findOne({ where: { email: credentials.email }, relations: { person: true } });
      await AppDataSource.getRepository(User).delete({ email: credentials.email });
      if (user?.person) await AppDataSource.getRepository(Person).delete(user.person.id);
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

  it('creates staff, changes pharmacy, disables access and reactivates accounts without deleting history', async () => {
    const users = AppDataSource.getRepository(User);
    const roles = AppDataSource.getRepository(Role);
    const pharmacies = AppDataSource.getRepository(Pharmacy);
    const adminRole = await roles.findOneByOrFail({ code: 'ADMIN' });
    const own = await pharmacies.save({ name: 'Admin access test A' });
    const other = await pharmacies.save({ name: 'Admin access test B' });
    const unique = randomUUID();
    const actor = await users.save({ username: unique, email: unique + '@example.test', password: 'test-only', role: adminRole });
    const auth = 'Bearer ' + jwt.sign({ id: actor.id, email: actor.email }, getJwtSecret(), { expiresIn: '5m' });
    const ids = [actor.id];
    const create = async (roleCode: 'ADMIN' | 'PHARMACIST', pharmacyId?: string) => {
      const key = randomUUID();
      const response = await request(app).post('/api/users').set('Authorization', auth).send({
        username: key, email: key + '@example.test', password: 'TestPassword123!',
        firstName: 'Ana', lastName: 'Test', roleCode, ...(pharmacyId ? { pharmacyId } : {}),
      }).expect(201);
      ids.push(response.body.data.id);
      expect(response.body.data).toMatchObject({ firstName: 'Ana', lastName: 'Test', active: true, role: roleCode, pharmacyId: pharmacyId ?? null });
      expect(response.body.data.password).toBeUndefined();
      return response.body.data as { id: string; email: string; username: string };
    };
    try {
      const admin = await create('ADMIN');
      const staff = await create('PHARMACIST', own.id);
      const login = () => request(app).post('/api/auth/login').send({ email: staff.email, password: 'TestPassword123!' });
      const logged = await login().expect(200);
      const staffAuth = 'Bearer ' + logged.body.data.token;
      const access = '/api/users/' + staff.id + '/access';
      await request(app).patch(access).set('Authorization', staffAuth).send({ active: false }).expect(403);
      await request(app).patch('/api/users/' + actor.id + '/access').set('Authorization', auth).send({ active: false }).expect(403);
      await request(app).patch(access).set('Authorization', auth).send({ pharmacyId: null }).expect(400);
      await request(app).patch(access).set('Authorization', auth).send({ pharmacyId: other.id }).expect(200);
      await request(app).get('/api/auth/me').set('Authorization', staffAuth).expect(401);
      const loggedAgain = await login().expect(200);
      const newAuth = 'Bearer ' + loggedAgain.body.data.token;
      const me = await request(app).get('/api/auth/me').set('Authorization', newAuth).expect(200);
      expect(me.body.data.pharmacyId).toBe(other.id);
      const list = await request(app).get('/api/users').query({ search: staff.username, role: 'PHARMACIST', active: 'true', pharmacyId: other.id }).set('Authorization', auth).expect(200);
      expect(list.body.data.total).toBe(1);
      await request(app).delete('/api/users/' + staff.id).set('Authorization', auth).expect(200);
      await request(app).get('/api/auth/me').set('Authorization', newAuth).expect(401);
      await login().expect(401);
      expect((await users.findOneByOrFail({ id: staff.id })).active).toBe(false);
      await request(app).patch(access).set('Authorization', auth).send({ active: true }).expect(200);
      await login().expect(200);
      await request(app).put('/api/users/' + staff.id + '/password').set('Authorization', auth).send({ password: 'AnotherPassword123!' }).expect(200);
      await login().expect(401);
      await request(app).post('/api/auth/login').send({ email: staff.email, password: 'AnotherPassword123!' }).expect(200);
      await request(app).patch('/api/users/' + admin.id + '/access').set('Authorization', auth).send({ roleCode: 'PHARMACIST', pharmacyId: own.id }).expect(200);
      expect((await users.findOne({ where: { id: admin.id }, relations: { role: true } }))?.role.code).toBe('PHARMACIST');
    } finally {
      for (const id of ids) {
        const user = await users.findOne({ where: { id }, relations: { person: true } });
        await AppDataSource.getRepository(RefreshSession).delete({ userId: id });
        await AppDataSource.getRepository(AuditLog).delete({ entityType: 'User', entityId: id });
        await users.delete(id);
        if (user?.person) await AppDataSource.getRepository(Person).delete(user.person.id);
      }
      await pharmacies.delete([own.id, other.id]);
    }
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
  it('persists registration names and allows only authenticated self-profile updates', async () => {
    const auth = 'Bearer ' + token;
    const me = await request(app).get('/api/auth/me').set('Authorization', auth).expect(200);
    expect(me.body.data).toMatchObject({ firstName: credentials.firstName, lastName: credentials.lastName, dni: null, phone: null });
    expect(me.body.data.password).toBeUndefined();
    await request(app).patch('/api/users/me').send({ username: 'blocked' }).expect(401);
    await request(app).patch('/api/users/me').set('Authorization', auth).send({ firstName: 'Changed', role: 'ADMIN' }).expect(400);
    await request(app).patch('/api/users/me').set('Authorization', auth).send({ email: 'other@example.test' }).expect(400);
    await request(app).get('/api/persons').set('Authorization', auth).expect(403);
    const updated = await request(app).patch('/api/users/me').set('Authorization', auth)
      .send({ username: 'updated_' + suffix, firstName: 'Updated', lastName: 'Customer', dni: '12345678', phone: '+54 341 5551234' }).expect(200);
    expect(updated.body.data).toMatchObject({ username: 'updated_' + suffix, firstName: 'Updated', lastName: 'Customer', dni: '12345678', phone: '+54 341 5551234', role: 'CUSTOMER', email: credentials.email });
    expect((await request(app).get('/api/auth/me').set('Authorization', auth).expect(200)).body.data).toEqual(updated.body.data);
    const log = await AppDataSource.getRepository(AuditLog).findOneByOrFail({ entityId: userId, action: 'MY_PROFILE_UPDATED' });
    expect(log.metadata).toMatchObject({ changedFields: expect.arrayContaining(['username', 'firstName', 'lastName', 'dni', 'phone']) });
    expect(JSON.stringify(log)).not.toContain('12345678');
    await request(app).patch('/api/users/me').set('Authorization', auth).send({ dni: null, phone: null }).expect(200);
    await request(app).patch('/api/users/me').set('Authorization', auth).send({ username: credentials.username }).expect(200);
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
  it('keeps pending gallery images private, publishes approval and serves pharmacy branding', async () => {
    const root = await mkdtemp(join(tmpdir(), 'medifind-gallery-test-'));
    const previousPath = process.env.STORAGE_LOCAL_PATH;
    const previousProvider = process.env.STORAGE_PROVIDER;
    process.env.STORAGE_LOCAL_PATH = root; process.env.STORAGE_PROVIDER = 'local';
    const roles = AppDataSource.getRepository(Role);
    const adminRole = await roles.findOneByOrFail({ code: 'ADMIN' });
    const pharmacistRole = await roles.findOneByOrFail({ code: 'PHARMACIST' });
    const users = AppDataSource.getRepository(User);
    const pharmacies = AppDataSource.getRepository(Pharmacy);
    const requests = AppDataSource.getRepository(CatalogRequest);
    const products = AppDataSource.getRepository(CatalogProduct);
    const pharmacy = await pharmacies.save(pharmacies.create({ name: 'Gallery ' + suffix }));
    const other = await pharmacies.save(pharmacies.create({ name: 'Other ' + suffix }));
    const admin = await users.save(users.create({ username: 'admin_' + suffix, email: 'admin_' + credentials.email, password: 'unused', role: adminRole }));
    const pharmacist = await users.save(users.create({ username: 'pharm_' + suffix, email: 'pharm_' + credentials.email, password: 'unused', role: pharmacistRole, pharmacy }));
    const otherPharmacist = await users.save(users.create({ username: 'other_' + suffix, email: 'other_' + credentials.email, password: 'unused', role: pharmacistRole, pharmacy: other }));
    const authFor = (u: User) => 'Bearer ' + jwt.sign({ id: u.id, email: u.email }, getJwtSecret());
    const picture = await sharp({ create: { width: 32, height: 64, channels: 3, background: 'red' } }).png().toBuffer();
    const pending = await requests.save(requests.create({ type: CatalogRequestType.PRODUCT, status: CatalogRequestStatus.PENDING, payload: { name: 'Gallery ' + suffix }, pharmacy, requestedBy: pharmacist }));
    const gallery = '/api/catalog-requests/' + pending.id + '/images';
    const upload = (path: string, auth: string) => request(app).post(path).set('Authorization', auth).set('Content-Type', 'image/png').send(picture);
    try {
      await upload(gallery, 'Bearer ' + token).expect(403);
      await upload(gallery, authFor(otherPharmacist)).expect(404);
      const first = await upload(gallery, authFor(pharmacist)).expect(201);
      const second = await upload(gallery, authFor(pharmacist)).expect(201);
      const asset = first.body.id;
      await request(app).get('/api/media/public/' + asset).expect(404);
      await request(app).get(first.body.imageUrl).set('Authorization', authFor(otherPharmacist)).expect(404);
      await request(app).get(first.body.imageUrl).set('Authorization', authFor(admin)).expect(200);
      await request(app).put(gallery + '/order').set('Authorization', authFor(pharmacist)).send({ imageIds: [second.body.id, asset] }).expect(200);
      await request(app).patch('/api/catalog-requests/' + pending.id + '/review').set('Authorization', authFor(admin)).send({ decision: 'APPROVE' }).expect(200);
      const product = await products.findOneByOrFail({ name: 'Gallery ' + suffix });
      const detail = await request(app).get('/api/catalog/' + product.id).expect(200);
      expect(detail.body.imageUrl).toBe('/api/media/public/' + second.body.id);
      expect(detail.body.images).toHaveLength(2);
      const published = await request(app).get('/api/media/public/' + asset).expect('Content-Type', /image\/webp/).expect(200);
      await request(app).get('/api/media/public/' + asset).set('If-None-Match', published.headers.etag).expect(304);
      await request(app).put('/api/pharmacys/' + pharmacy.id + '/logo').set('Authorization', authFor(otherPharmacist)).set('Content-Type', 'image/png').send(picture).expect(403);
      const logo = await request(app).put('/api/pharmacys/' + pharmacy.id + '/logo').set('Authorization', authFor(pharmacist)).set('Content-Type', 'image/png').send(picture).expect(200);
      await request(app).get(logo.body.logoUrl).expect(200);
      await request(app).delete('/api/pharmacys/' + pharmacy.id + '/logo').set('Authorization', authFor(pharmacist)).expect(200);
      await request(app).get(logo.body.logoUrl).expect(404);
    } finally {
      await AppDataSource.query('DELETE FROM "product_images" WHERE "assetId" IN (SELECT "id" FROM "media_assets" WHERE "uploadedBy" = $1)', [pharmacist.id]);
      await pharmacies.update(pharmacy.id, { logoId: null, coverId: null });
      await AppDataSource.getRepository(MediaAsset).delete({ uploadedBy: pharmacist.id });
      await AppDataSource.query('DELETE FROM "pharmacy_products" WHERE "pharmacyId" = $1', [pharmacy.id]);
      await requests.delete(pending.id);
      await products.delete({ name: 'Gallery ' + suffix });
      await users.delete(otherPharmacist.id); await users.delete(pharmacist.id); await users.delete(admin.id);
      await pharmacies.delete(other.id); await pharmacies.delete(pharmacy.id);
      await rm(root, { recursive: true, force: true });
      if (previousPath === undefined) delete process.env.STORAGE_LOCAL_PATH; else process.env.STORAGE_LOCAL_PATH = previousPath;
      if (previousProvider === undefined) delete process.env.STORAGE_PROVIDER; else process.env.STORAGE_PROVIDER = previousProvider;
    }
  });
});

import 'reflect-metadata';
import CartService from '@/cart/services/CartService';
import { CartMergeIdempotency1800000004000 } from '@/migrations/1800000004000-CartMergeIdempotency';
import { CartIncrementIdempotency1800000005000 } from '@/migrations/1800000005000-CartIncrementIdempotency';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import app from '@/app';
import { getJwtSecret } from '@/utils/jwt-secret';
import { randomUUID } from 'node:crypto';
import AppDataSource from '@/data-source';
import { Role } from '@/roles/models/Role';
import { User } from '@/users/models/User';
import { Pharmacy } from '@/pharmacies/models/Pharmacy';
import { CatalogRequest } from '@/products/models/CatalogRequest';
import { Laboratory } from '@/products/models/Laboratory';
import { CatalogProduct } from '@/products/models/CatalogProduct';
import { MediaAsset } from '@/media/models/MediaAsset';
import { ProductImage } from '@/media/models/ProductImage';
import { StockMovement } from '@/products/models/StockMovement';
import { PharmacyProduct } from '@/products/models/PharmacyProduct';
import { Customer } from '@/customers/models/Customer';
import { Order, OrderState } from './models/Order';
import { OrderItem } from './models/OrderItem';
import { Notification } from '@/notifications/models/Notification';
import { AuditLog } from '@/audit/models/AuditLog';
import CheckoutService from './services/CheckoutService';
import CancelOrderService from './services/CancelOrderService';
import CustomerOrdersRepository from './repositories/CustomerOrdersRepository';
import PharmacyOrdersService from './services/PharmacyOrdersService';
import { CheckoutIdempotency1796000000001 } from '@/migrations/1796000000001-CheckoutIdempotency';

const suite = process.env.RUN_DB_INTEGRATION === 'true' ? describe : describe.skip;
suite('Reservations (isolated PostgreSQL)', () => {
  const checkout = new CheckoutService();
  const cancellation = new CancelOrderService();
  let user: User, other: User, pharmacy: Pharmacy, listing: PharmacyProduct, product: CatalogProduct;
  let role: Role;
  let createdRole = false;
  let createdTable = false;
  let createdMergeTable = false;
  let createdIncrementTable = false;
  const cart = new CartService();
  const input = (quantity: number) => [{ pharmacyId: pharmacy.id, items: [{ listingId: listing.id, quantity }] }];
  const stock = async () => (await AppDataSource.getRepository(PharmacyProduct).findOneByOrFail({ id: listing.id })).quantity;

  beforeAll(async () => {
    if (process.env.NODE_ENV !== 'test' || process.env.DB_INTEGRATION_ISOLATED !== 'true') throw new Error('Requires isolated test database');
    await AppDataSource.initialize();
    const runner = AppDataSource.createQueryRunner();
    try {
      if (!(await runner.hasTable('checkout_idempotency'))) {
        await new CheckoutIdempotency1796000000001().up(runner);
        createdTable = true;
      }
      if (!(await runner.hasTable('cart_merge_idempotency'))) {
        await new CartMergeIdempotency1800000004000().up(runner);
        createdMergeTable = true;
      }
      if (!(await runner.hasTable('cart_increment_idempotency'))) {
        await new CartIncrementIdempotency1800000005000().up(runner);
        createdIncrementTable = true;
      }
    } finally { await runner.release(); }
    const roles = AppDataSource.getRepository(Role);
    const existing = await roles.findOneBy({ code: 'CUSTOMER' });
    role = existing ?? await roles.save({ code: 'CUSTOMER' });
    createdRole = !existing;
    const users = AppDataSource.getRepository(User);
    const makeUser = () => {
      const id = randomUUID();
      return users.save({ username: id, email: id + '@example.test', password: 'test-only', role });
    };
    user = await makeUser();
    other = await makeUser();
    pharmacy = await AppDataSource.getRepository(Pharmacy).save({ name: 'Reservation test', adress: 'Test only' });
    product = await AppDataSource.getRepository(CatalogProduct).save({ name: 'Test medicine' });
    listing = await AppDataSource.getRepository(PharmacyProduct).save({ pharmacy, product, price: null, active: true, quantity: 10 });
  });

  afterAll(async () => {
    if (!AppDataSource.isInitialized) return;
    try {
      if (user && other) {
        const ids = [user.id, other.id];
        for (const id of ids) {
          const customers = await AppDataSource.getRepository(Customer).find({ where: { user: { id } } });
          for (const customer of customers) {
            const orders = await AppDataSource.getRepository(Order).find({ where: { customer: { id: customer.id } } });
            for (const order of orders) {
              await AppDataSource.getRepository(AuditLog).delete({ entityType: 'Order', entityId: order.id });
              await AppDataSource.getRepository(OrderItem).delete({ order: { id: order.id } });
              await AppDataSource.getRepository(Order).delete(order.id);
            }
            await AppDataSource.getRepository(Customer).delete(customer.id);
          }
          await AppDataSource.query('DELETE FROM "checkout_idempotency" WHERE "userId" = $1', [id]);
        }
        await AppDataSource.getRepository(User).delete(ids);
      }
      if (listing) {
        await AppDataSource.getRepository(StockMovement).delete({listingId:listing.id});
        await AppDataSource.getRepository(PharmacyProduct).delete(listing.id);
      }
      if (product) await AppDataSource.getRepository(CatalogProduct).delete(product.id);
      if (pharmacy) await AppDataSource.getRepository(Pharmacy).delete(pharmacy.id);
      if (createdRole) await AppDataSource.getRepository(Role).delete(role.id);
      if (createdTable) await AppDataSource.query('DROP TABLE "checkout_idempotency"');
      if (createdIncrementTable) await AppDataSource.query('DROP TABLE "cart_increment_idempotency"');
      if (createdMergeTable) await AppDataSource.query('DROP TABLE "cart_merge_idempotency"');
    } finally { await AppDataSource.destroy(); }
  });

  it('blocks public catalog, cart mutations and checkout for a disabled master without altering local inventory', async () => {
    const products = AppDataSource.getRepository(CatalogProduct);
    const original = await products.findOneByOrFail({ id: product.id });
    const before = await stock();
    await cart.setQuantity(user.id, listing.id, 1);
    try {
      await products.update(product.id, { active: false, deactivationReason: 'Retirado para revisión', statusChangedAt: new Date() });
      await request(app).get('/api/catalog/' + product.id).expect(404);
      await request(app).get('/api/catalog/listings/' + listing.id).expect(404);
      const current = await cart.get(user.id);
      expect(current.items.find(item => item.listingId === listing.id)).toMatchObject({ available: false, sufficientStock: false, unavailableReason: 'CATALOG_PRODUCT_DISABLED' });
      await expect(cart.setQuantity(user.id, listing.id, 2)).rejects.toMatchObject({ statusCode: 409 });
      await expect(checkout.checkout(user.id, input(1), randomUUID())).rejects.toMatchObject({ code: 'CHECKOUT_LISTING_UNAVAILABLE' });
      expect(await stock()).toBe(before);
      expect((await AppDataSource.getRepository(PharmacyProduct).findOneByOrFail({ id: listing.id })).active).toBe(true);
      await products.update(product.id, { active: true, deactivationReason: null, statusChangedAt: new Date() });
      await request(app).get('/api/catalog/' + product.id).expect(200);
      expect((await cart.get(user.id)).items.find(item => item.listingId === listing.id)?.available).toBe(true);
    } finally {
      await products.update(product.id, { active: original.active, deactivationReason: original.deactivationReason, statusChangedAt: original.statusChangedAt });
      await cart.remove(user.id, listing.id);
    }
  });

  it('aggregates owned pharmacy reports, fills empty dates and rejects foreign access', async () => {
    const roles = AppDataSource.getRepository(Role);
    const users = AppDataSource.getRepository(User);
    const pharmacies = AppDataSource.getRepository(Pharmacy);
    const orders = AppDataSource.getRepository(Order);
    const items = AppDataSource.getRepository(OrderItem);
    const logs = AppDataSource.getRepository(AuditLog);
    const movements = AppDataSource.getRepository(StockMovement);
    const staffRole = await roles.findOneBy({ code: 'PHARMACIST' }) ?? await roles.save({ code: 'PHARMACIST' });
    const own = await pharmacies.save({ name: 'Report test' });
    const foreign = await pharmacies.save({ name: 'Foreign report test' });
    const key = randomUUID();
    const staff = await users.save({ username: key, email: key + '@example.test', password: 'test-only', role: staffRole, pharmacy: own });
    const auth = 'Bearer ' + jwt.sign({ id: staff.id, email: staff.email }, getJwtSecret(), { expiresIn: '5m' });
    const url = '/api/reports/pharmacy/' + own.id + '?dateFrom=2026-12-01&dateTo=2026-12-03';
    const owned = await orders.save([
      { pharmacy: own, date: new Date('2026-12-01T12:00:00Z'), state: OrderState.DELIVERED, estimatedKnownSubtotal: '120.50', hasUnknownPrice: true },
      { pharmacy: own, date: new Date('2026-12-03T12:00:00Z'), state: OrderState.CANCELLED, estimatedKnownSubtotal: '999.00' },
      { pharmacy: own, date: new Date('2026-11-30T12:00:00Z'), state: OrderState.PENDING },
      { pharmacy: foreign, date: new Date('2026-12-01T12:00:00Z'), state: OrderState.DELIVERED },
    ]);
    try {
      await items.save({ order: owned[0], productName: 'Report sample', amount: 3 });
      await logs.save([
        { pharmacyId: own.id, entityType: 'Order', entityId: owned[0].id, action: 'PHARMACY_ORDER_TRANSITION', newValues: { state: 'preparing' }, createdAt: new Date('2026-12-01T15:00:00Z') },
        { pharmacyId: own.id, entityType: 'Order', entityId: owned[0].id, action: 'PHARMACY_ORDER_TRANSITION', newValues: { state: 'ready' }, createdAt: new Date('2026-12-01T15:30:00Z') },
      ]);
      await movements.save({ pharmacyId: own.id, listingId: randomUUID(), productName: 'Report sample', kind: 'RESTOCK', beforeQuantity: 0, afterQuantity: 5, delta: 5, actorKind: 'SYSTEM', createdAt: new Date('2026-12-01T12:00:00Z') });
      await request(app).get(url).expect(401);
      await request(app).get(url.replace(own.id, foreign.id)).set('Authorization', auth).expect(403);
      await request(app).get(url.replace('2026-12-03', '2025-12-03')).set('Authorization', auth).expect(400);
      const response = await request(app).get(url).set('Authorization', auth).expect(200);
      expect(response.body.data).toMatchObject({
        current: { total: 2, delivered: 1, cancelled: 1, estimatedKnownSubtotal: '120.50', ordersWithUnknownPrice: 1 },
        previous: { total: 1 }, products: [{ name: 'Report sample', units: 3, orders: 1 }],
        inventory: { active: 0, low: 0, out: 0 },
        movements: [{ kind: 'RESTOCK', incoming: 5, outgoing: 0 }],
        preparation: { samples: 1, averageMinutes: 30 },
      });
      expect(response.body.data.series.map((row: {total: number}) => row.total)).toEqual([1, 0, 1]);
    } finally {
      await movements.delete({ pharmacyId: own.id });
      await logs.delete({ pharmacyId: own.id });
      await items.delete({ order: { id: owned[0].id } });
      await orders.delete(owned.map(order => order.id));
      await users.delete(staff.id);
      await pharmacies.delete([own.id, foreign.id]);
    }
  });

  it('marks the complete owned inbox as read, preserves timestamps and isolates other accounts', async () => {
    const repo = AppDataSource.getRepository(Notification);
    const auth = 'Bearer ' + jwt.sign({ id: user.id, email: user.email }, getJwtSecret(), { expiresIn: '5m' });
    const create = (userId: string, readAt: Date | null = null) => repo.create({
      userId, type: 'TEST_READ', title: 'Read test', message: 'Test only', readAt,
    });
    const alreadyRead = new Date('2025-01-01T00:00:00.000Z');
    const owned = await repo.save(Array.from({ length: 102 }, () => create(user.id)));
    const previous = await repo.save(create(user.id, alreadyRead));
    const foreign = await repo.save(create(other.id));
    try {
      await request(app).patch('/api/notifications/read-all').expect(401);
      await request(app).patch('/api/notifications/' + foreign.id + '/read').set('Authorization', auth).expect(404);
      await request(app).patch('/api/notifications/' + owned[0].id + '/read').set('Authorization', auth).expect(200);
      const firstRead = (await repo.findOneByOrFail({ id: owned[0].id })).readAt;
      await request(app).patch('/api/notifications/' + owned[0].id + '/read').set('Authorization', auth).expect(200);
      const response = await request(app).patch('/api/notifications/read-all').set('Authorization', auth).expect(200);
      expect(response.body).toEqual({ success: true, updated: 101 });
      const unread = await request(app).get('/api/notifications?unread=true').set('Authorization', auth).expect(200);
      expect(unread.body).toMatchObject({ total: 0, data: [] });
      expect((await repo.findOneByOrFail({ id: owned[0].id })).readAt).toEqual(firstRead);
      expect((await repo.findOneByOrFail({ id: previous.id })).readAt).toEqual(alreadyRead);
      expect((await repo.findOneByOrFail({ id: foreign.id })).readAt).toBeNull();
      const retry = await request(app).patch('/api/notifications/read-all').set('Authorization', auth).expect(200);
      expect(retry.body).toEqual({ success: true, updated: 0 });
    } finally {
      await repo.delete([...owned.map(n => n.id), previous.id, foreign.id]);
    }
  });

  it('paginates the scoped inventory with global stock counts and rejects stale stock edits', async () => {
    const roles = AppDataSource.getRepository(Role);
    const users = AppDataSource.getRepository(User);
    const pharmacies = AppDataSource.getRepository(Pharmacy);
    const products = AppDataSource.getRepository(CatalogProduct);
    const inventory = AppDataSource.getRepository(PharmacyProduct);
    const existing = await roles.findOneBy({ code: 'PHARMACIST' });
    const staffRole = existing ?? await roles.save({ code: 'PHARMACIST' });
    const own = await pharmacies.save({ name: 'Inventory test', adress: 'Test' });
    const foreign = await pharmacies.save({ name: 'Inventory foreign', adress: 'Test' });
    const staff = await users.save({ username: randomUUID(), email: randomUUID() + '@example.test', password: 'test-only', role: staffRole, pharmacy: own });
    const catalog = await products.save([{ name: 'Ácido test' }, { name: 'Beta test' }, { name: 'Gamma test' }]);
    const searchPrefix = 'Ácsearch' + randomUUID().slice(0, 8);
    const extra = await products.save(Array.from({ length: 23 }, (_, i) => ({
      name: searchPrefix + ' ' + String(i).padStart(2, '0'), presentation: 'Inventory selector package',
    })));
    const rows: PharmacyProduct[] = await inventory.save([
      { pharmacy: own, product: catalog[0], quantity: 2, active: true, price: '10.00' },
      { pharmacy: own, product: catalog[1], quantity: 0, active: false, price: null },
      { pharmacy: own, product: catalog[2], quantity: 8, active: true, price: '20.00' },
      { pharmacy: foreign, product: catalog[0], quantity: 1, active: true, price: '15.00' },
    ]);
    const auth = 'Bearer ' + jwt.sign({ id: staff.id, email: staff.email }, getJwtSecret(), { expiresIn: '5m' });
    const path = '/api/pharmacy-inventory';
    const get = (query = '') => request(app).get(path + '/page' + query).set('Authorization', auth);
    try {
      const available = (query: string) => request(app).get(path + '/catalog/search' + query).set('Authorization', auth);
      const q = encodeURIComponent(searchPrefix.replace('Á', 'a'));
      const first = (await available('?search=' + q).expect(200)).body;
      expect(first.data).toHaveLength(20);
      expect(first.pagination).toEqual({ page: 1, limit: 20, hasMore: true });
      const second = (await available('?search=' + q + '&page=2').expect(200)).body;
      expect(second.data).toHaveLength(3);
      expect(second.pagination.hasMore).toBe(false);
      expect(new Set([...first.data, ...second.data].map((row: CatalogProduct) => row.id)).size).toBe(23);
      const excluded = (await available('?search=acido%20test').expect(200)).body;
      expect(excluded.data.some((row: CatalogProduct) => row.id === catalog[0].id)).toBe(false);
      const foreignOnly = await inventory.save({ pharmacy: foreign, product: extra[0], quantity: 1, active: false });
      rows.push(foreignOnly);
      expect((await available('?search=' + q).expect(200)).body.data[0].id).toBe(extra[0].id);
      await available('?search=' + q + '&pharmacyId=' + foreign.id).expect(403);
      await available('?search=a').expect(400);
      await available('?search=abc&limit=21').expect(400);
      await request(app).get(path + '/catalog/search?search=abc').expect(401);
      const added = (await request(app).post(path).set('Authorization', auth).send({ productId: extra[0].id, active: false }).expect(201)).body;
      rows.push(added);
      expect((await available('?search=' + q).expect(200)).body.data.some((row: CatalogProduct) => row.id === extra[0].id)).toBe(false);
      await request(app).post(path).set('Authorization', auth).send({ productId: extra[0].id }).expect(409);
      await inventory.delete(added.id);
      const page = (await get('?page=99&limit=2&sort=stock_asc').expect(200)).body;
      expect(page).toMatchObject({ total: 3, page: 2, totalPages: 2, summary: { total: 3, active: 2, inactive: 1, low: 1, out: 1, unpriced: 1 }, lowStockThreshold: 5 });
      expect(page.listings.map((row: PharmacyProduct) => row.id)).toEqual([rows[2].id]);
      const low = (await get('?status=low&search=acido').expect(200)).body;
      expect(low.total).toBe(1);
      expect(low.summary.total).toBe(3);
      expect(low.listings[0].id).toBe(rows[0].id);
      await get('?pharmacyId=' + foreign.id).expect(403);
      await get('?limit=101').expect(400);
      await request(app).get(path + '/page').expect(401);
      await request(app).patch(path + '/' + rows[0].id).set('Authorization', auth).send({ quantity: 5, expectedQuantity: 3 }).expect(409);
      await request(app).patch(path + '/' + rows[0].id).set('Authorization', auth).send({ quantity: 5, expectedQuantity: 2 }).expect(200);
      await request(app).patch(path + '/' + rows[0].id).set('Authorization', auth).send({ price: '15.00' }).expect(200);
      expect(await inventory.findOneByOrFail({ id: rows[0].id })).toMatchObject({ quantity: 5, price: '15.00' });
      await request(app).patch(path + '/' + rows[3].id).set('Authorization', auth).send({ active: false }).expect(403);
      const move = (body: object) => request(app).post(path + '/' + rows[0].id + '/stock').set('Authorization', auth).send(body);
      await move({operation:'remove',quantity:3,expectedQuantity:5,reason:'EXPIRED'}).expect(200);
      await move({operation:'remove',quantity:3,expectedQuantity:5,reason:'EXPIRED'}).expect(409);
      await move({operation:'remove',quantity:3,expectedQuantity:2,reason:'EXPIRED'}).expect(409);
      await move({operation:'remove',quantity:2,expectedQuantity:2,reason:'DAMAGED'}).expect(200);
      const history = (await request(app).get(path + '/movements?listingId=' + rows[0].id).set('Authorization',auth).expect(200)).body;
      expect(history).toMatchObject({total:3,summary:{entries:3,exits:5,count:3}});
      expect(history.movements.map((row:StockMovement)=>row.kind)).toEqual(['DAMAGED','EXPIRED','ADJUSTMENT']);
      expect(history.movements[0]).not.toHaveProperty('actorId');
      const empty = (await request(app).get(path + '/movements?listingId=' + rows[3].id).set('Authorization',auth).expect(200)).body;
      expect(empty.total).toBe(0);
      await request(app).get(path + '/movements?pharmacyId=' + foreign.id).set('Authorization',auth).expect(403);
      const alerts = await AppDataSource.getRepository(Notification).findBy({userId:staff.id,type:'INVENTORY_OUT_OF_STOCK'});
      expect(alerts).toHaveLength(1);
      await request(app).patch(path + '/' + rows[0].id).set('Authorization',auth).send({lowStockThreshold:1}).expect(200);
      expect((await inventory.findOneByOrFail({id:rows[0].id})).lowStockThreshold).toBe(1);
    } finally {
      await AppDataSource.getRepository(AuditLog).delete({ userId: staff.id });
      await AppDataSource.getRepository(StockMovement).delete({pharmacyId:own.id});
      await inventory.delete(rows.map(row => row.id));
      await products.delete([...catalog, ...extra].map(product => product.id));
      await users.delete(staff.id);
      await pharmacies.delete([own.id, foreign.id]);
      if (!existing) await roles.delete(staffRole.id);
    }
  });

  it('creates and paginates pharmacy catalog requests without exposing credentials', async () => {
    const roles = AppDataSource.getRepository(Role);
    const users = AppDataSource.getRepository(User);
    const pharmacies = AppDataSource.getRepository(Pharmacy);
    const requests = AppDataSource.getRepository(CatalogRequest);
    const labs = AppDataSource.getRepository(Laboratory);
    const staffRole = await roles.findOneByOrFail({ code: 'PHARMACIST' });
    const own = await pharmacies.save({ name: 'Request test', adress: 'Test' });
    const foreign = await pharmacies.save({ name: 'Foreign request test', adress: 'Test' });
    const makeStaff = (assigned: Pharmacy) => users.save({ username: randomUUID(), email: randomUUID() + '@example.test', password: 'test-only', role: staffRole, pharmacy: assigned });
    const staff = await makeStaff(own);
    const outsider = await makeStaff(foreign);
    const adminRole = await roles.findOneByOrFail({ code: 'ADMIN' });
    const reviewer = await users.save({ username: randomUUID(), email: randomUUID() + '@example.test', password: 'test-only', role: adminRole });
    const auth = (account: User) => 'Bearer ' + jwt.sign({ id: account.id, email: account.email }, getJwtSecret(), { expiresIn: '5m' });
    const path = '/api/catalog-requests';
    const name = 'ÁcLab' + randomUUID();
    const lab = await labs.save({ name });
    const submit = (account: User) => request(app).post(path).set('Authorization', auth(account));
    try {
      const created = (await submit(staff).send({ type: 'PRODUCT', payload: { name: 'New test product', laboratoryId: lab.id } }).expect(201)).body;
      expect(created.requestedBy).toBeUndefined();
      expect(created.status).toBe('PENDING');
      await submit(staff).send({ type: 'PRODUCT', payload: { name: 'New test product', laboratoryId: lab.id } }).expect(409);
      await submit(staff).send({ type: 'CATEGORY', payload: { name: 'Test category' } }).expect(201);
      await submit(outsider).send({ type: 'LABORATORY', payload: { name: 'Foreign lab' } }).expect(201);
      const page = (await request(app).get(path + '/page?type=PRODUCT&limit=1').set('Authorization', auth(staff)).expect(200)).body;
      expect(page).toMatchObject({ total: 1, summary: { PENDING: 2, APPROVED: 0, REJECTED: 0 } });
      expect(page.requests[0]).toMatchObject({ id: created.id, laboratoryName: name });
      const refs = (await request(app).get(path + '/references/search?type=LABORATORY&search=' + encodeURIComponent(name.replace('Á', 'a'))).set('Authorization', auth(staff)).expect(200)).body;
      expect(refs.data).toContainEqual({ id: lab.id, name });
      await request(app).get(path + '/page').set('Authorization', auth(user)).expect(403);
      await request(app).post('/api/categorys').set('Authorization', auth(staff)).send({ name: 'Bypass' }).expect(403);
      await request(app).post('/api/laboratorys').set('Authorization', auth(staff)).send({ name: 'Bypass' }).expect(403);
      await request(app).patch(path + '/' + created.id + '/review').set('Authorization', auth(staff)).send({ decision: 'APPROVE' }).expect(403);
      const proposed = (await submit(staff).send({ type: 'LABORATORY', payload: { name: 'Wrong ' + name } }).expect(201)).body;
      const linked = (await request(app).patch(path + '/' + proposed.id + '/review').set('Authorization', auth(reviewer))
        .send({ decision: 'LINK', entityId: lab.id, notes: 'Existing laboratory' }).expect(200)).body;
      expect(linked).toMatchObject({ status: 'APPROVED', resolution: 'LINKED', resolvedEntityId: lab.id, reviewedPayload: { name }, payload: { name: 'Wrong ' + name } });
      await submit(staff).send({ type: 'LABORATORY', payload: { name: name.toUpperCase() } }).expect(409);
      const corrected = (await submit(staff).send({ type: 'PRODUCT', payload: { name: 'wrong ' + name, unit: 'MG', dose: 400, laboratoryId: lab.id } }).expect(201)).body;
      const approved = (await request(app).patch(path + '/' + corrected.id + '/review').set('Authorization', auth(reviewer))
        .send({ decision: 'APPROVE', payload: { name: 'Correct ' + name, unit: 'mg', dose: 400, laboratoryId: lab.id } }).expect(200)).body;
      expect(approved).toMatchObject({ resolution: 'CREATED', payload: { name: 'wrong ' + name, unit: 'MG' }, reviewedPayload: { name: 'Correct ' + name, unit: 'mg' } });
      const listingRepo = AppDataSource.getRepository(PharmacyProduct);
      const listing = await listingRepo.findOneOrFail({ where: { product: { id: approved.resolvedEntityId }, pharmacy: { id: own.id } } });
      expect(listing).toMatchObject({ active: false, quantity: 0, price: null });
      await listingRepo.update(listing.id, { quantity: 9, active: true, price: '15.00' });
      const another = (await submit(staff).send({ type: 'PRODUCT', payload: { name: 'Another ' + name } }).expect(201)).body;
      await request(app).patch(path + '/' + another.id + '/review').set('Authorization', auth(reviewer))
        .send({ decision: 'LINK', entityId: approved.resolvedEntityId }).expect(200);
      expect(await listingRepo.findOneByOrFail({ id: listing.id })).toMatchObject({ active: true, quantity: 9, price: '15.00' });
      // Stage fixture rows directly to test association/authorization without remote storage.
      const assets = AppDataSource.getRepository(MediaAsset);
      const assetIds = [randomUUID(),randomUUID(),randomUUID()];
      await assets.insert(assetIds.map((id,index) => ({
        id, provider:'local', storageKey:'test/' + id, category:'product' as const, state:'staged' as const,
        mimeType:'image/webp',size:20,width:800,height:800,checksum:'test',uploadedBy:index === 2 ? outsider.id : staff.id,
      })));
      try {
        const imageBody = { type:'PRODUCT_IMAGES', payload:{name:'Ignored client name',productId:approved.resolvedEntityId}, imageIds:[assetIds[0]] };
        await submit(outsider).send(imageBody).expect(404);
        await submit(staff).send({...imageBody,imageIds:[assetIds[2]]}).expect(409);
        const imageRequest = (await submit(staff).send(imageBody).expect(201)).body;
        expect(imageRequest.payload.name).toBe('Correct ' + name);
        const imagePath = path + '/' + imageRequest.id + '/images';
        expect((await request(app).get(imagePath).set('Authorization',auth(staff)).expect(200)).body).toMatchObject([{id:assetIds[0],position:0}]);
        await request(app).get(imagePath).set('Authorization',auth(outsider)).expect(404);
        await submit(staff).send({...imageBody,imageIds:[assetIds[1]]}).expect(409);
        await request(app).patch(path+'/'+imageRequest.id+'/review').set('Authorization',auth(reviewer)).send({decision:'APPROVE'}).expect(200);
        expect(await AppDataSource.getRepository(ProductImage).findOneByOrFail({assetId:assetIds[0]})).toMatchObject({productId:approved.resolvedEntityId,requestId:null,position:0});
        const second = (await submit(staff).send({...imageBody,imageIds:[assetIds[1]]}).expect(201)).body;
        await request(app).patch(path+'/'+second.id+'/review').set('Authorization',auth(reviewer)).send({decision:'REJECT',reason:'Not the correct packaging'}).expect(200);
        expect((await assets.findOneByOrFail({id:assetIds[1]})).state).toBe('deleting');
        expect(await AppDataSource.getRepository(ProductImage).findOneBy({assetId:assetIds[1]})).toBeNull();
        expect(await listingRepo.findOneByOrFail({id:listing.id})).toMatchObject({quantity:9,active:true,price:'15.00'});
      } finally {
        for(const assetId of assetIds) await AppDataSource.getRepository(ProductImage).delete(assetId);
        await assets.delete(assetIds);
      }
      await listingRepo.delete(listing.id);
      await AppDataSource.getRepository(CatalogProduct).delete(approved.resolvedEntityId);
    } finally {
      const rows = await requests.find({ where: [{ pharmacy: { id: own.id } }, { pharmacy: { id: foreign.id } }] });
      for (const row of rows) {
        await AppDataSource.getRepository(Notification).delete({ catalogRequestId: row.id });
        await AppDataSource.getRepository(AuditLog).delete({ entityId: row.id });
        await requests.delete(row.id);
      }
      await labs.delete(lab.id);
      await users.delete([staff.id, outsider.id, reviewer.id]);
      await pharmacies.delete([own.id, foreign.id]);
    }
  });

  it('rejects unauthenticated and cross-pharmacy HTTP requests', async () => {
    const token = jwt.sign({ id: user.id, email: user.email }, getJwtSecret(), { expiresIn: '5m' });
    expect((await request(app).get('/api/orders/me')).status).toBe(401);
    expect((await request(app).get('/api/orders/pharmacy/' + pharmacy.id)
      .set('Authorization', 'Bearer ' + token)).status).toBe(403);
  });

  it('filters and sorts the entire owned history before paginating, with global counts', async () => {
    const customers = AppDataSource.getRepository(Customer);
    const orders = AppDataSource.getRepository(Order);
    const customer = await customers.save({ user });
    const foreignCustomer = await customers.save({ user: other });
    const token = jwt.sign({ id: user.id, email: user.email }, getJwtSecret(), { expiresIn: '5m' });
    const list = (query: string) => request(app).get('/api/orders/me' + query).set('Authorization', 'Bearer ' + token);
    const created: Order[] = [];
    try {
      for (let i = 0; i < 9; i++) {
        created.push(await orders.save({
          customer, pharmacy, date: new Date(Date.UTC(2025, 0, i + 1)),
          state: i < 2 ? OrderState.PENDING : OrderState.CANCELLED,
        }));
      }
      created.push(await orders.save({ customer: foreignCustomer, pharmacy, state: OrderState.PENDING }));
      const initial = (await list('').expect(200)).body.data;
      expect(initial).toMatchObject({ total: 9, limit: 6, page: 1, totalPages: 2, historyTotal: 9,
        stateCounts: { pending: 2, preparing: 0, ready: 0, delivered: 0, cancelled: 7 } });
      expect(initial.orders).toHaveLength(6);
      expect(initial.orders.every((row: { state: string }) => row.state === 'cancelled')).toBe(true);
      const pending = (await list('?state=pending&page=2').expect(200)).body.data;
      expect(pending).toMatchObject({ total: 2, page: 1, totalPages: 1 });
      expect(pending.orders.map((row: { id: string }) => row.id)).toEqual([created[1].id, created[0].id]);
      const empty = (await list('?state=ready&page=4').expect(200)).body.data;
      expect(empty).toMatchObject({ total: 0, page: 1, totalPages: 0, orders: [], historyTotal: 9 });
      const oldest = (await list('?sort=oldest&limit=3').expect(200)).body.data;
      expect(oldest.orders.map((row: { id: string }) => row.id)).toEqual(created.slice(0, 3).map(row => row.id));
      const last = (await list('?limit=6&page=99').expect(200)).body.data;
      expect(last).toMatchObject({ page: 2, total: 9 });
      expect(last.orders).toHaveLength(3);
      const byId = (await list('?search=' + created[0].id).expect(200)).body.data;
      expect(byId).toMatchObject({ total: 1, historyTotal: 9, stateCounts: { pending: 1, cancelled: 0 } });
      const byNumber = (await list('?search=' + encodeURIComponent('#' + created[0].number)).expect(200)).body.data;
      expect(byNumber.total).toBe(1);
      expect(byNumber.orders.map((row: { id: string }) => row.id)).toEqual([created[0].id]);
      const byPharmacy = (await list('?search=RESERVATION%20TEST&state=pending').expect(200)).body.data;
      expect(byPharmacy).toMatchObject({ total: 2, historyTotal: 9, stateCounts: { pending: 2, cancelled: 7 } });
      expect((await list('?search=%25').expect(200)).body.data.total).toBe(0);
      expect((await list('?search=' + created[9].id).expect(200)).body.data.total).toBe(0);
      await list('?sort=invalid').expect(400);
      await list('?state=invalid').expect(400);
      await list('?limit=0').expect(400);
    } finally {
      if (created.length) await orders.delete(created.map(order => order.id));
      await customers.delete([customer.id, foreignCustomer.id]);
    }
  });

  it('reserves unpriced medication, protects ownership and restores stock only once', async () => {
    const key = randomUUID();
    const result = await checkout.checkout(user.id, input(3), key);
    expect(result[0]).toMatchObject({ estimatedTotal: null, hasUnknownPrice: true });
    expect(await stock()).toBe(7);
    expect(await checkout.checkout(user.id, input(3), key)).toEqual(result);
    expect(await stock()).toBe(7);
    await expect(checkout.checkout(user.id, input(2), key)).rejects.toThrow();
    const id = result[0].id;
    expect(await new CustomerOrdersRepository().findById(other.id, id)).toBeNull();
    await expect(new PharmacyOrdersService().detail(randomUUID(), id)).rejects.toThrow();
    await expect(cancellation.cancel(other.id, id, 'Not mine')).rejects.toThrow();
    await Promise.all([cancellation.cancel(user.id, id, 'Test'), cancellation.cancel(user.id, id, 'Retry')]);
    expect(await stock()).toBe(10);
  });

  it('rolls back all reservations when a second pharmacy has insufficient stock', async () => {
    const pharmacies = AppDataSource.getRepository(Pharmacy);
    const inventory = AppDataSource.getRepository(PharmacyProduct);
    const second = await pharmacies.save({ name: 'Rollback test', adress: 'Test only' });
    const secondListing = await inventory.save({ pharmacy: second, product, price: '12.50', active: true, quantity: 1 });
    try {
      const before = await AppDataSource.getRepository(Order).count();
      await expect(checkout.checkout(user.id, [...input(2), {
        pharmacyId: second.id, items: [{ listingId: secondListing.id, quantity: 2 }],
      }], randomUUID())).rejects.toThrow();
      expect(await stock()).toBe(10);
      expect(await AppDataSource.getRepository(Order).count()).toBe(before);
      expect((await inventory.findOneByOrFail({ id: secondListing.id })).quantity).toBe(1);
    } finally {
      await inventory.delete(secondListing.id);
      await pharmacies.delete(second.id);
    }
  });

  it('isolates carts and merges guest quantities only once, even concurrently', async () => {
    await cart.setQuantity(user.id, listing.id, 2);
    await cart.setQuantity(other.id, listing.id, 1);
    const key = randomUUID();
    const payload = { items: [{ listingId: listing.id, quantity: 9 }] };
    const results = await Promise.all([cart.merge(user.id, key, payload), cart.merge(user.id, key, payload)]);
    expect(results.map(result => result.replayed).sort()).toEqual([false, true]);
    expect(results[0].adjustments).toEqual([{ listingId: listing.id, requestedQuantity: 9, addedQuantity: 8, reason: 'insufficient_stock' }]);
    expect((await cart.get(user.id)).items[0].quantity).toBe(10);
    expect((await cart.get(other.id)).items[0].quantity).toBe(1);
    expect(await stock()).toBe(10);
    await expect(cart.merge(user.id, key, { items: [{ listingId: listing.id, quantity: 1 }] })).rejects.toThrow();
    await cart.clear(user.id);
    await cart.clear(other.id);
  });

  it('increments atomically and persists successful and rejected retries', async () => {
    await cart.setQuantity(user.id, listing.id, 2);
    const key = randomUUID();
    const rejected = randomUUID();
    try {
      await Promise.all([
        cart.increment(user.id, listing.id, 1, key),
        cart.increment(user.id, listing.id, 1, key),
        cart.increment(user.id, listing.id, 1, randomUUID()),
      ]);
      expect((await cart.get(user.id)).items[0].quantity).toBe(4);
      await expect(cart.increment(user.id, listing.id, 2, key)).rejects.toMatchObject({ code: 'CART_INCREMENT_CONFLICT' });
      await expect(cart.increment(user.id, listing.id, 7, rejected)).rejects.toMatchObject({ code: 'CART_INCREMENT_REJECTED' });
      await cart.clear(user.id);
      await expect(cart.increment(user.id, listing.id, 7, rejected)).rejects.toMatchObject({ code: 'CART_INCREMENT_REJECTED' });
      await cart.increment(user.id, listing.id, 1, key);
      expect((await cart.get(user.id)).items).toHaveLength(0);
      expect(await stock()).toBe(10);
    } finally { await cart.clear(user.id); }
  });

  it('consumes purchased quantities atomically and does not consume them again on replay', async () => {
    await cart.setQuantity(user.id, listing.id, 5);
    await cart.setQuantity(other.id, listing.id, 2);
    await expect(checkout.checkout(user.id, input(11), randomUUID())).rejects.toThrow();
    expect((await cart.get(user.id)).items[0].quantity).toBe(5);
    const key = randomUUID();
    const result = await checkout.checkout(user.id, input(3), key);
    expect((await cart.get(user.id)).items[0].quantity).toBe(2);
    expect((await cart.get(other.id)).items[0].quantity).toBe(2);
    await checkout.checkout(user.id, input(3), key);
    expect((await cart.get(user.id)).items[0].quantity).toBe(2);
    await cancellation.cancel(user.id, result[0].id, 'Cleanup');
    await cart.clear(user.id);
    await cart.clear(other.id);
    expect(await stock()).toBe(10);
  });

  it('persists terminal rejection even after stock is restored', async () => {
    const key = randomUUID();
    const inventory = AppDataSource.getRepository(PharmacyProduct);
    await expect(checkout.checkout(user.id, input(11), key)).rejects.toMatchObject({ code: 'CHECKOUT_LISTING_UNAVAILABLE' });
    try {
      await inventory.update(listing.id, { quantity: 12 });
      await expect(checkout.checkout(user.id, input(11), key)).rejects.toMatchObject({ code: 'CHECKOUT_LISTING_UNAVAILABLE' });
      expect(await stock()).toBe(12);
    } finally {
      await inventory.update(listing.id, { quantity: 10 });
    }
  });

  it('allows only one concurrent checkout of the same persisted cart', async () => {
    await cart.setQuantity(user.id, listing.id, 2);
    const keys = [randomUUID(), randomUUID()];
    const results = await Promise.allSettled(keys.map(key => checkout.checkout(user.id, input(2), key, 'cart')));
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    const winner = results.find(result => result.status === 'fulfilled');
    if (!winner || winner.status !== 'fulfilled') throw new Error('No successful reservation');
    const loserIndex = results.findIndex(result => result.status === 'rejected');
    try {
      expect(await stock()).toBe(8);
      expect((await cart.get(user.id)).items).toHaveLength(0);
      await cart.setQuantity(user.id, listing.id, 2);
      await expect(checkout.checkout(user.id, input(2), keys[loserIndex], 'cart')).rejects.toMatchObject({ code: 'CHECKOUT_CART_CHANGED' });
      expect(await stock()).toBe(8);
    } finally {
      await cancellation.cancel(user.id, winner.value[0].id, 'Cleanup');
      await cart.clear(user.id);
    }
  });

  it('isolates pharmacy order searches, enforces transitions and restores stock once on pharmacy cancellation', async () => {
    const pharmacies = AppDataSource.getRepository(Pharmacy);
    const roles = AppDataSource.getRepository(Role);
    const users = AppDataSource.getRepository(User);
    const existing = await roles.findOneBy({ code: 'PHARMACIST' });
    const pharmacistRole = existing ?? await roles.save({ code: 'PHARMACIST' });
    const foreign = await pharmacies.save({ name: 'Other pharmacy', adress: 'Test only' });
    const actor = await users.save({ username: randomUUID(), email: randomUUID() + '@example.test', password: 'test-only', role: pharmacistRole, pharmacy });
    const token = jwt.sign({ id: actor.id, email: actor.email }, getJwtSecret(), { expiresIn: '5m' });
    const auth = 'Bearer ' + token;
    const path = '/api/orders/pharmacy/' + pharmacy.id;
    let cleanupOrderId: string | undefined;
    try {
      const result = await checkout.checkout(user.id, input(2), randomUUID());
      const candidate = result[0]?.id;
      if (typeof candidate !== 'string' || candidate.length === 0) throw new Error('Checkout returned no order ID');
      const orderId: string = candidate;
      cleanupOrderId = orderId;
      await AppDataSource.query('UPDATE orders SET date = $1::timestamp WHERE id = $2', ['2026-02-28 23:59:59.999', orderId]);
      const filtered = await request(app).get(path + '?dateFrom=2026-02-28&dateTo=2026-02-28&state=pending&search=' + orderId).set('Authorization', auth).expect(200);
      expect(filtered.body.data).toMatchObject({ total: 1, totalPages: 1, stateCounts: { pending: 1 } });
      expect(filtered.body.data.orders[0].customer.username).toBe(user.username);
      expect(filtered.body.data.orders[0].customer.email).toBeUndefined();
      const outside = await request(app).get(path + '?dateFrom=2026-03-01&search=' + orderId).set('Authorization', auth).expect(200);
      expect(outside.body.data).toMatchObject({ total: 0, stateCounts: { pending: 0 } });
      await request(app).get(path + '?dateFrom=2026-02-30').set('Authorization', auth).expect(400);
      await request(app).get('/api/orders/pharmacy/' + foreign.id).set('Authorization', auth).expect(403);
      const notifications = AppDataSource.getRepository(Notification);
      expect(await notifications.countBy({ orderId, userId: actor.id, type: 'ORDER_PENDING' })).toBe(1);
      expect(await notifications.countBy({ orderId, userId: user.id, type: 'ORDER_PENDING' })).toBe(1);
      expect(await notifications.countBy({ orderId, userId: other.id })).toBe(0);
      const original = await request(app).get(path + '/' + orderId).set('Authorization', auth).expect(200);
      expect(original.body.data.activity).toEqual([expect.objectContaining({ kind: 'registered', state: null })]);
      await request(app).get('/api/orders/pharmacy/' + foreign.id + '/' + orderId).set('Authorization', auth).expect(403);
      await request(app).patch(path + '/' + orderId + '/state').set('Authorization', auth).send({ state: 'delivered' }).expect(409);
      await request(app).patch(path + '/' + orderId + '/state').set('Authorization', auth).send({ state: 'preparing' }).expect(200);
      await request(app).patch(path + '/' + orderId + '/state').set('Authorization', auth).send({ state: 'preparing' }).expect(200);
      expect(await notifications.countBy({ orderId, userId: user.id, type: 'ORDER_PREPARING' })).toBe(1);
      const preparing = await request(app).get(path + '/' + orderId).set('Authorization', auth).expect(200);
      expect(preparing.body.data.activity).toEqual([expect.objectContaining({ kind: 'registered' }), expect.objectContaining({ kind: 'state_changed', state: 'preparing', actor: { kind: 'staff', username: actor.username } })]);
      await expect(cancellation.cancel(user.id, orderId, 'Too late')).rejects.toThrow();
      await expect(cancellation.cancelForPharmacy(actor.id, foreign.id, orderId, 'Wrong pharmacy')).rejects.toThrow();
      await Promise.all([request(app).post(path + '/' + orderId + '/cancel').set('Authorization', auth).send({ reason: 'Unavailable' }).expect(200),
        request(app).post(path + '/' + orderId + '/cancel').set('Authorization', auth).send({ reason: 'Retry' }).expect(200)]);
      expect(await stock()).toBe(10);
      const empty = await request(app).get(path + '?state=pending&search=' + orderId).set('Authorization', auth).expect(200);
      expect(empty.body.data).toMatchObject({ total: 0, totalPages: 0, stateCounts: { cancelled: 1 } });
      expect((await new CustomerOrdersRepository().findById(user.id, orderId))?.state).toBe(OrderState.CANCELLED);
      expect(await notifications.countBy({ orderId, userId: actor.id, type: 'ORDER_CANCELLED' })).toBe(1);
      expect(await notifications.countBy({ orderId, userId: user.id, type: 'ORDER_CANCELLED' })).toBe(1);
      const inbox = await request(app).get('/api/notifications').set('Authorization', auth).expect(200);
      expect(inbox.body.data.some((entry: Notification) => entry.orderId === orderId && entry.type === 'ORDER_CANCELLED')).toBe(true);
      const cancelled = await request(app).get(path + '/' + orderId).set('Authorization', auth).expect(200);
      expect(cancelled.body.data.activity).toEqual([expect.objectContaining({ kind: 'registered' }), expect.objectContaining({ kind: 'state_changed', state: 'preparing' }), expect.objectContaining({ kind: 'cancelled', state: 'cancelled', actor: { kind: 'staff', username: actor.username } })]);
    } finally {
      if (cleanupOrderId) {
        const id: string = cleanupOrderId;
        const order = await AppDataSource.getRepository(Order).findOneBy({ id });
        if (order && [OrderState.PENDING, OrderState.PREPARING, OrderState.READY].includes(order.state)) await cancellation.cancelForPharmacy(actor.id, pharmacy.id, id, 'Cleanup');
      }
      // The order retains its cancellation metadata until suite cleanup.
      await AppDataSource.getRepository(Order).createQueryBuilder().update(Order).set({ voidedByUser: null as unknown as User }).where('"voidedBy" = :actorId', { actorId: actor.id }).execute();
      await users.delete(actor.id);
      await pharmacies.delete(foreign.id);
      if (!existing) await roles.delete(pharmacistRole.id);
    }
  });

  it('prevents concurrent reservations from overselling stock', async () => {
    const results = await Promise.allSettled([
      checkout.checkout(user.id, input(7), randomUUID()),
      checkout.checkout(other.id, input(7), randomUUID()),
    ]);
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect(await stock()).toBe(3);
    const winner = results[0].status === 'fulfilled' ? results[0] : results[1];
    if (winner.status !== 'fulfilled') throw new Error('No successful reservation');
    await cancellation.cancel(results[0].status === 'fulfilled' ? user.id : other.id, winner.value[0].id, 'Cleanup');
    expect(await stock()).toBe(10);
  });
});

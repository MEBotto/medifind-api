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
import { CatalogProduct } from '@/products/models/CatalogProduct';
import { PharmacyProduct } from '@/products/models/PharmacyProduct';
import { Customer } from '@/customers/models/Customer';
import { Order } from './models/Order';
import { OrderItem } from './models/OrderItem';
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
              await AppDataSource.getRepository(OrderItem).delete({ order: { id: order.id } });
              await AppDataSource.getRepository(Order).delete(order.id);
            }
            await AppDataSource.getRepository(Customer).delete(customer.id);
          }
          await AppDataSource.query('DELETE FROM "checkout_idempotency" WHERE "userId" = $1', [id]);
        }
        await AppDataSource.getRepository(User).delete(ids);
      }
      if (listing) await AppDataSource.getRepository(PharmacyProduct).delete(listing.id);
      if (product) await AppDataSource.getRepository(CatalogProduct).delete(product.id);
      if (pharmacy) await AppDataSource.getRepository(Pharmacy).delete(pharmacy.id);
      if (createdRole) await AppDataSource.getRepository(Role).delete(role.id);
      if (createdTable) await AppDataSource.query('DROP TABLE "checkout_idempotency"');
      if (createdIncrementTable) await AppDataSource.query('DROP TABLE "cart_increment_idempotency"');
      if (createdMergeTable) await AppDataSource.query('DROP TABLE "cart_merge_idempotency"');
    } finally { await AppDataSource.destroy(); }
  });

  it('rejects unauthenticated and cross-pharmacy HTTP requests', async () => {
    const token = jwt.sign({ id: user.id, email: user.email }, getJwtSecret(), { expiresIn: '5m' });
    expect((await request(app).get('/api/orders/me')).status).toBe(401);
    expect((await request(app).get('/api/orders/pharmacy/' + pharmacy.id)
      .set('Authorization', 'Bearer ' + token)).status).toBe(403);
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

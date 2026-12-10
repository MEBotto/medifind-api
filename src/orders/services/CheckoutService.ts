import { lockCatalogAvailability } from '@/products/services/catalog-availability';
import { recordStockMovement, notifyStockThreshold } from '@/products/services/StockMovementService';
import { notifyOrderChange } from './OrderNotificationService';
import { CartItem } from '@/cart/models/CartItem';
import { User } from '@/users/models/User';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import AppDataSource from '@/data-source';
import { AppError } from '@/middleware/error.middleware';
import { Customer } from '@/customers/models/Customer';
import { PharmacyProduct } from '@/products/models/PharmacyProduct';
import { CheckoutSchema, CheckoutDTO } from '../dtos/checkout.dto';
import { Order, OrderState } from '../models/Order';
import { OrderItem } from '../models/OrderItem';
import { calculateReservationEstimate } from '../utils/reservation-estimates';

export default class CheckoutService {
  async checkout(userId: string, input: CheckoutDTO, idempotencyKey: string, mode: 'direct' | 'cart' = 'direct') {
    const parsed = CheckoutSchema.safeParse(input);
    if (!parsed.success) throw new AppError(400, 'Invalid checkout');
    const key = z.string().uuid().safeParse(idempotencyKey);
    if (!key.success) throw new AppError(400, 'Invalid Idempotency-Key');
    const normalizedKey = key.data.toLowerCase();
    const groups = parsed.data;
    const canonical = groups.map(group => ({
      pharmacyId: group.pharmacyId,
      items: [...group.items].sort((a, b) => a.listingId.localeCompare(b.listingId)),
    })).sort((a, b) => a.pharmacyId.localeCompare(b.pharmacyId));
    const hash = createHash('sha256').update(JSON.stringify(mode === 'direct' ? canonical : { mode, groups: canonical })).digest('hex');
    const outcome = await AppDataSource.transaction('READ COMMITTED', async manager => {
      await manager.query(
        'INSERT INTO "checkout_idempotency" ("userId", "key", "requestHash") VALUES ($1, $2, $3) ON CONFLICT ("userId", "key") DO NOTHING',
        [userId, normalizedKey, hash],
      );
      const [record] = await manager.query(
        'SELECT "requestHash", "response" FROM "checkout_idempotency" WHERE "userId" = $1 AND "key" = $2 FOR UPDATE',
        [userId, normalizedKey],
      );
      if (!record || record.requestHash !== hash) {
        throw new AppError(409, 'Idempotency key already used for a different checkout', undefined, 'CHECKOUT_IDEMPOTENCY_CONFLICT');
      }
      if (record.response !== null) return record.response;
      await manager.query('SAVEPOINT checkout_work');
      try {
        // Serialize profile provisioning for this account.
        const user = await manager.getRepository(User).createQueryBuilder('account')
          .leftJoinAndSelect('account.role', 'role')
          .leftJoinAndSelect('account.person', 'person')
          .where('account.id = :userId', { userId })
          .setLock('for_no_key_update', undefined, ['account'])
          .getOne();
        if (!user || user.role?.code !== 'CUSTOMER') {
          throw new AppError(403, 'Only customer accounts can checkout');
        }
        if (mode === 'cart') {
          const cartItems = await manager.getRepository(CartItem).findBy({ userId });
          const requested = groups.flatMap(group => group.items);
          const quantities = new Map(cartItems.map(item => [item.listingId, item.quantity]));
          if (cartItems.length !== requested.length ||
              requested.some(item => quantities.get(item.listingId) !== item.quantity)) {
            throw new AppError(409, 'Cart changed before checkout', undefined, 'CHECKOUT_CART_CHANGED');
          }
        }
        const customerRepo = manager.getRepository(Customer);
        const customers = await customerRepo.find({
          where: { user: { id: userId } },
          take: 2,
        });
        if (customers.length > 1) {
          throw new AppError(409, 'Multiple customer profiles require administrator review', undefined, 'CHECKOUT_PROFILE_CONFLICT');
        }
        const customer = customers[0] ?? await customerRepo.save(customerRepo.create({
          user: { id: userId },
          ...(user.person ? { person: { id: user.person.id } } : {}),
        }));
        const listingIds = groups.flatMap(group => group.items.map(item => item.listingId)).sort();
        const listings = await manager.getRepository(PharmacyProduct)
          .createQueryBuilder('listing')
          .innerJoinAndSelect('listing.product', 'product')
          .innerJoinAndSelect('listing.pharmacy', 'pharmacy')
          .where('listing.id IN (:...listingIds)', { listingIds })
          .orderBy('listing.id', 'ASC')
          .setLock('pessimistic_write', undefined, ['listing'])
          .getMany();
        const activeProducts = await lockCatalogAvailability(manager, listings.map(listing => listing.product.id));
        const byId = new Map(listings.map(listing => [listing.id, listing]));
        const orderRepo = manager.getRepository(Order);
        const itemRepo = manager.getRepository(OrderItem);
        const result = [];
        for (const group of groups) {
          const lines = group.items.map(item => {
            const listing = byId.get(item.listingId);
            if (!listing || listing.pharmacy.id !== group.pharmacyId ||
                !listing.active || !activeProducts.has(listing.product.id) || listing.quantity < item.quantity ||
                (listing.price !== null && !/^\d{1,10}\.\d{2}$/.test(listing.price))) {
              throw new AppError(409, 'Listing unavailable or insufficient stock', undefined, 'CHECKOUT_LISTING_UNAVAILABLE');
            }
            return { listing, quantity: item.quantity, price: listing.price };
          });
          const { estimatedTotal: checkoutTotal, estimatedKnownSubtotal: knownSubtotal, hasUnknownPrice } = calculateReservationEstimate(lines);
          const order = await orderRepo.save(orderRepo.create({
            customer, pharmacy: { id: group.pharmacyId },
            checkoutTotal, estimatedKnownSubtotal: knownSubtotal, hasUnknownPrice, state: OrderState.PENDING,
          }));
          for (const line of lines) {
            await itemRepo.save(itemRepo.create({
              order, listing: { id: line.listing.id }, amount: line.quantity,
              unitPrice: line.price, productName: line.listing.product.name,
            }));
            const before = {...line.listing};
            await manager.getRepository(PharmacyProduct).decrement({id:line.listing.id},'quantity',line.quantity);
            line.listing.quantity -= line.quantity;
            await recordStockMovement(manager,line.listing,before.quantity,{kind:'RESERVATION',actorKind:'CUSTOMER',actorId:userId,orderId:order.id});
            await notifyStockThreshold(manager,line.listing,before);
          }
          await notifyOrderChange(manager, order, group.pharmacyId, OrderState.PENDING);
          result.push({ id: order.id, number: order.number, date: order.date.toISOString(),
            estimatedTotal: checkoutTotal, estimatedKnownSubtotal: knownSubtotal, hasUnknownPrice, totalPrice: checkoutTotal, state: order.state, voidedAt: null, voidReason: null });
        }
        // Consume only purchased quantities, preserving unrelated or remaining cart items.
        // The account lock above serializes this with cart mutations.
        const cartRepo = manager.getRepository(CartItem);
        for (const group of groups) {
          for (const item of group.items) {
            const cartItem = await cartRepo.findOneBy({ userId, listingId: item.listingId });
            if (!cartItem) continue;
            if (cartItem.quantity <= item.quantity) {
              await cartRepo.delete({ userId, listingId: item.listingId });
            } else {
              await cartRepo.save({ ...cartItem, quantity: cartItem.quantity - item.quantity });
            }
          }
        }
        await manager.query(
          'UPDATE "checkout_idempotency" SET "response" = $3::jsonb WHERE "userId" = $1 AND "key" = $2',
          [userId, normalizedKey, JSON.stringify(result)],
        );
        await manager.query('RELEASE SAVEPOINT checkout_work');
        return result;
      } catch (error) {
        if (!(error instanceof AppError) || error.statusCode !== 409 ||
            !['CHECKOUT_PROFILE_CONFLICT', 'CHECKOUT_LISTING_UNAVAILABLE', 'CHECKOUT_CART_CHANGED'].includes(error.code ?? '')) {
          throw error;
        }
        await manager.query('ROLLBACK TO SAVEPOINT checkout_work');
        await manager.query('RELEASE SAVEPOINT checkout_work');
        const rejection = { rejected: true, code: error.code, message: error.message };
        await manager.query(
          'UPDATE "checkout_idempotency" SET "response" = $3::jsonb WHERE "userId" = $1 AND "key" = $2',
          [userId, normalizedKey, JSON.stringify(rejection)],
        );
        return rejection;
      }
    });
    if (outcome?.rejected === true) {
      throw new AppError(409, outcome.message, undefined, outcome.code);
    }
    return outcome;
  }
}

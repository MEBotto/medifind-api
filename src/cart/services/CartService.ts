import { lockCatalogAvailability } from '@/products/services/catalog-availability';
import { productImages } from '@/media/services/MediaPresentation';
import { EntityManager, In } from 'typeorm';
import { createHash } from 'node:crypto';
import AppDataSource from '@/data-source';
import { AppError } from '@/middleware/error.middleware';
import { PharmacyProduct } from '@/products/models/PharmacyProduct';
import { CartItem } from '../models/CartItem';
import { MAX_CART_ITEMS, CartMergeDTO } from '../dtos/cart.dto';

export default class CartService {
  private async snapshot(manager: EntityManager, userId: string) {
    const rows = await manager.getRepository(CartItem).find({
      where: { userId },
      relations: { listing: { product: true, pharmacy: true } },
      order: { listingId: 'ASC' },
    });
    const galleries = await productImages(rows.map(row => row.listing.product.id), manager);
    return { items: rows.map(row => {
      const { listing } = row;
      return {
        listingId: row.listingId,
        productId: listing.product.id,
        imageUrl: galleries.get(listing.product.id)?.[0]?.imageUrl ?? null,
        pharmacyId: listing.pharmacy.id,
        name: listing.product.name,
        pharmacyName: listing.pharmacy.name,
        presentation: listing.product.presentation,
        quantity: row.quantity,
        price: listing.price,
        unavailableReason: !listing.product.active ? 'CATALOG_PRODUCT_DISABLED' : !listing.active ? 'LISTING_INACTIVE' : listing.quantity === 0 ? 'OUT_OF_STOCK' : null,
        available: listing.product.active && listing.active && listing.quantity > 0,
        sufficientStock: listing.product.active && listing.active && listing.quantity >= row.quantity,
        updatedAt: row.updatedAt,
      };
    }) };
  }

  async get(userId: string) {
    return this.snapshot(AppDataSource.manager, userId);
  }

  private async mutate(userId: string, action: (manager: EntityManager) => Promise<void>) {
    return AppDataSource.transaction('READ COMMITTED', async manager => {
      // Serialize mutations per account, including the maximum item count.
      const accounts = await manager.query('SELECT "id" FROM "users" WHERE "id" = $1 FOR NO KEY UPDATE', [userId]);
      if (!accounts.length) throw new AppError(401, 'Account no longer available');
      await action(manager);
      return this.snapshot(manager, userId);
    });
  }

  async setQuantity(userId: string, listingId: string, quantity: number) {
    return this.mutate(userId, async manager => {
      const listing = await manager.getRepository(PharmacyProduct).findOne({ where: { id: listingId }, relations: { product: true } });
      if (!listing || !listing.active || listing.quantity < quantity || !(await lockCatalogAvailability(manager, [listing.product.id])).has(listing.product.id)) {
        throw new AppError(409, 'Listing unavailable or insufficient stock');
      }
      const repo = manager.getRepository(CartItem);
      const existing = await repo.findOneBy({ userId, listingId });
      if (!existing && await repo.countBy({ userId }) >= MAX_CART_ITEMS) {
        throw new AppError(409, 'Cart cannot contain more than 100 listings');
      }
      await repo.save(repo.create({ userId, listingId, quantity }));
    });
  }

  async increment(userId: string, listingId: string, quantity: number, key: string) {
    const hash = createHash('sha256').update(JSON.stringify({ listingId, quantity })).digest('hex');
    const outcome = await AppDataSource.transaction('READ COMMITTED', async manager => {
      const accounts = await manager.query('SELECT "id" FROM "users" WHERE "id" = $1 FOR NO KEY UPDATE', [userId]);
      if (!accounts.length) throw new AppError(401, 'Account no longer available');
      const [record] = await manager.query(
        'SELECT "requestHash", "rejection" FROM "cart_increment_idempotency" WHERE "userId" = $1 AND "key" = $2',
        [userId, key],
      );
      if (record) {
        if (record.requestHash !== hash) throw new AppError(409, 'Idempotency key already used for a different increment', undefined, 'CART_INCREMENT_CONFLICT');
        return { rejection: record.rejection as string | null, snapshot: await this.snapshot(manager, userId) };
      }
      const repo = manager.getRepository(CartItem);
      const existing = await repo.findOneBy({ userId, listingId });
      const listing = await manager.getRepository(PharmacyProduct).findOne({ where: { id: listingId }, relations: { product: true } });
      const total = (existing?.quantity ?? 0) + quantity;
      let rejection: string | null = null;
      if (!listing?.active || listing.quantity < total || !(await lockCatalogAvailability(manager, [listing.product.id])).has(listing.product.id)) rejection = 'Listing unavailable or insufficient stock';
      else if (total > 999) rejection = 'Maximum quantity exceeded';
      else if (!existing && await repo.countBy({ userId }) >= MAX_CART_ITEMS) rejection = 'Cart cannot contain more than 100 listings';
      if (!rejection) await repo.save(repo.create({ userId, listingId, quantity: total }));
      await manager.query(
        'INSERT INTO "cart_increment_idempotency" ("userId", "key", "requestHash", "rejection") VALUES ($1, $2, $3, $4)',
        [userId, key, hash, rejection],
      );
      return { rejection, snapshot: await this.snapshot(manager, userId) };
    });
    if (outcome.rejection) throw new AppError(409, outcome.rejection, undefined, 'CART_INCREMENT_REJECTED');
    return outcome.snapshot;
  }

  async merge(userId: string, key: string, input: CartMergeDTO) {
    const items = [...input.items].sort((a, b) => a.listingId.localeCompare(b.listingId));
    const hash = createHash('sha256').update(JSON.stringify(items)).digest('hex');
    return AppDataSource.transaction('READ COMMITTED', async manager => {
      const accounts = await manager.query('SELECT "id" FROM "users" WHERE "id" = $1 FOR NO KEY UPDATE', [userId]);
      if (!accounts.length) throw new AppError(401, 'Account no longer available');
      const [record] = await manager.query(
        'SELECT "requestHash", "adjustments" FROM "cart_merge_idempotency" WHERE "userId" = $1 AND "key" = $2',
        [userId, key],
      );
      if (record) {
        if (record.requestHash !== hash) throw new AppError(409, 'Idempotency key already used for a different cart merge');
        return { ...await this.snapshot(manager, userId), adjustments: record.adjustments, replayed: true };
      }
      const repo = manager.getRepository(CartItem);
      const existing = await repo.findBy({ userId });
      const byId = new Map(existing.map(item => [item.listingId, item]));
      const listings = await manager.getRepository(PharmacyProduct).find({ where: { id: In(items.map(item => item.listingId)) }, relations: { product: true } });
      const activeProducts = await lockCatalogAvailability(manager, listings.map(item => item.product.id));
      const available = new Map(listings.map(item => [item.id, item]));
      let count = existing.length;
      const adjustments: { listingId: string; requestedQuantity: number; addedQuantity: number; reason: string }[] = [];
      for (const item of items) {
        const previous = byId.get(item.listingId);
        const listing = available.get(item.listingId);
        const current = previous?.quantity ?? 0;
        let added = 0;
        let reason = 'insufficient_stock';
        if (!listing?.active || !activeProducts.has(listing.product.id) || listing.quantity === 0) reason = 'unavailable';
        else if (!previous && count >= MAX_CART_ITEMS) reason = 'cart_limit';
        else {
          added = Math.min(item.quantity, Math.max(0, Math.min(999, listing.quantity) - current));
          if (added > 0) {
            await repo.save(repo.create({ userId, listingId: item.listingId, quantity: current + added }));
            if (!previous) count++;
          }
          if (listing.quantity >= 999 && current + added === 999) reason = 'quantity_limit';
        }
        if (added < item.quantity) adjustments.push({ listingId: item.listingId, requestedQuantity: item.quantity, addedQuantity: added, reason });
      }
      await manager.query(
        'INSERT INTO "cart_merge_idempotency" ("userId", "key", "requestHash", "adjustments") VALUES ($1, $2, $3, $4::jsonb)',
        [userId, key, hash, JSON.stringify(adjustments)],
      );
      return { ...await this.snapshot(manager, userId), adjustments, replayed: false };
    });
  }

  async remove(userId: string, listingId: string) {
    return this.mutate(userId, async manager => {
      await manager.getRepository(CartItem).delete({ userId, listingId });
    });
  }

  async clear(userId: string) {
    return this.mutate(userId, async manager => {
      await manager.getRepository(CartItem).delete({ userId });
    });
  }
}

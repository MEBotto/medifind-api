import { EntityManager } from 'typeorm';
import AppDataSource from '@/data-source';
import { AppError } from '@/middleware/error.middleware';
import { PharmacyProduct } from '@/products/models/PharmacyProduct';
import { CartItem } from '../models/CartItem';
import { MAX_CART_ITEMS } from '../dtos/cart.dto';

export default class CartService {
  private async snapshot(manager: EntityManager, userId: string) {
    const rows = await manager.getRepository(CartItem).find({
      where: { userId },
      relations: { listing: { product: true, pharmacy: true } },
      order: { listingId: 'ASC' },
    });
    return { items: rows.map(row => {
      const { listing } = row;
      return {
        listingId: row.listingId,
        productId: listing.product.id,
        pharmacyId: listing.pharmacy.id,
        name: listing.product.name,
        pharmacyName: listing.pharmacy.name,
        presentation: listing.product.presentation,
        quantity: row.quantity,
        price: listing.price,
        available: listing.active && listing.quantity > 0,
        sufficientStock: listing.active && listing.quantity >= row.quantity,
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
      const listing = await manager.getRepository(PharmacyProduct).findOneBy({ id: listingId });
      if (!listing || !listing.active || listing.quantity < quantity) {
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

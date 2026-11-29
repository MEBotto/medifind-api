import AppDataSource from '@/data-source';
import { AppError } from '@/middleware/error.middleware';
import { Customer } from '@/customers/models/Customer';
import { PharmacyProduct } from '@/products/models/PharmacyProduct';
import { CheckoutSchema, CheckoutDTO } from '../dtos/checkout.dto';
import { Order, OrderState } from '../models/Order';
import { OrderItem } from '../models/OrderItem';

export default class CheckoutService {
  async checkout(userId: string, input: CheckoutDTO) {
    const parsed = CheckoutSchema.safeParse(input);
    if (!parsed.success) throw new AppError(400, 'Invalid checkout');
    const groups = parsed.data;
    return AppDataSource.transaction(async manager => {
      const customers = await manager.getRepository(Customer).find({
        where: { user: { id: userId } },
        take: 2,
      });
      if (customers.length !== 1) {
        throw new AppError(409, 'Checkout requires exactly one customer profile');
      }
      const listingIds = groups.flatMap(group => group.items.map(item => item.listingId)).sort();
      const listings = await manager.getRepository(PharmacyProduct)
        .createQueryBuilder('listing')
        .innerJoinAndSelect('listing.product', 'product')
        .innerJoinAndSelect('listing.pharmacy', 'pharmacy')
        .where('listing.id IN (:...listingIds)', { listingIds })
        .orderBy('listing.id', 'ASC')
        .setLock('pessimistic_write', undefined, ['listing'])
        .getMany();
      const byId = new Map(listings.map(listing => [listing.id, listing]));
      const orderRepo = manager.getRepository(Order);
      const itemRepo = manager.getRepository(OrderItem);
      const result = [];
      for (const group of groups) {
        let total = 0n;
        const lines = group.items.map(item => {
          const listing = byId.get(item.listingId);
          if (!listing || listing.pharmacy.id !== group.pharmacyId ||
              !listing.active || listing.quantity < item.quantity ||
              listing.price === null || !/^\d{1,10}\.\d{2}$/.test(listing.price)) {
            throw new AppError(409, 'Listing unavailable or insufficient stock');
          }
          total += BigInt(listing.price.replace('.', '')) * BigInt(item.quantity);
          return { listing, quantity: item.quantity, price: listing.price };
        });
        const checkoutTotal = (total / 100n).toString() + '.' + (total % 100n).toString().padStart(2, '0');
        const order = await orderRepo.save(orderRepo.create({
          customer: customers[0], pharmacy: { id: group.pharmacyId },
          checkoutTotal, state: OrderState.PENDING,
        }));
        for (const line of lines) {
          await itemRepo.save(itemRepo.create({
            order, listing: { id: line.listing.id }, amount: line.quantity,
            unitPrice: line.price, productName: line.listing.product.name,
          }));
          await manager.getRepository(PharmacyProduct).decrement(
            { id: line.listing.id }, 'quantity', line.quantity,
          );
        }
        result.push({ id: order.id, number: order.number, date: order.date,
          totalPrice: checkoutTotal, state: order.state, voidedAt: null, voidReason: null });
      }
      return result;
    });
  }
}

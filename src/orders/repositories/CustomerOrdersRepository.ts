import { pharmacyImages, productImages } from '@/media/services/MediaPresentation';
import AppDataSource from '@/data-source';
import { Order } from '../models/Order';

export default class CustomerOrdersRepository {
  private ownedOrders(userId: string) {
    return AppDataSource.getRepository(Order)
      .createQueryBuilder('orders')
      .innerJoin('orders.customer', 'customer')
      .innerJoin('customer.user', 'owner')
      .leftJoin('orders.pharmacy', 'pharmacy')
      .where('owner.id = :userId', { userId })
      .select(['orders.id', 'orders.number', 'orders.date', 'orders.totalPrice',
        'orders.checkoutTotal', 'orders.estimatedKnownSubtotal', 'orders.hasUnknownPrice', 'orders.state', 'orders.voidedAt', 'orders.voidReason',
        'pharmacy.id', 'pharmacy.name', 'pharmacy.adress', 'pharmacy.logoId', 'pharmacy.coverId']);
  }

  private serialize(order: Order) {
    return {
      id: order.id,
      number: order.number,
      date: order.date,
      estimatedTotal: order.checkoutTotal,
      estimatedKnownSubtotal: order.estimatedKnownSubtotal,
      hasUnknownPrice: order.hasUnknownPrice,
      totalPrice: order.pharmacy ? order.checkoutTotal : order.totalPrice,
      state: order.state,
      voidedAt: order.voidedAt,
      voidReason: order.voidReason,
      pharmacy: order.pharmacy ? {
        ...pharmacyImages(order.pharmacy), id: order.pharmacy.id,
        name: order.pharmacy.name,
        address: order.pharmacy.adress,
      } : null,
    };
  }

  async findAll(userId: string, page: number, limit: number) {
    const [orders, total] = await this.ownedOrders(userId)
      .orderBy('orders.date', 'DESC')
      .addOrderBy('orders.id', 'ASC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();
    return [orders.map(order => this.serialize(order)), total] as const;
  }

  async findById(userId: string, id: string) {
    const order = await this.ownedOrders(userId)
      .andWhere('orders.id = :id', { id })
      .leftJoin('orders.items', 'item')
      .leftJoin('item.listing', 'listing')
      .leftJoin('listing.product', 'catalogProduct')
      .addSelect(['item.id', 'item.amount', 'item.price', 'item.unitPrice',
        'item.productName', 'listing.id', 'catalogProduct.id'])
      .orderBy('item.id', 'ASC')
      .getOne();
    if (!order) return null;
    const galleries = await productImages(order.items.flatMap(item => item.listing?.product?.id ? [item.listing.product.id] : []));
    return {
      ...this.serialize(order),
      items: order.items.map(item => ({
        id: item.id,
        amount: item.amount,
        estimatedUnitPrice: item.unitPrice,
        price: item.listing ? item.unitPrice : item.price,
        productName: item.productName,
        listingId: item.listing?.id ?? null,
        imageUrl: galleries.get(item.listing?.product?.id ?? '')?.[0]?.imageUrl ?? null,
      })),
    };
  }
}

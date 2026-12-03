import { pharmacyImages, productImages } from '@/media/services/MediaPresentation';
import AppDataSource from '@/data-source';
import { Order, OrderState } from '../models/Order';
import { EntityManager } from 'typeorm';
import type { CustomerOrdersQuery } from '../dtos/customer-orders-query.dto';

export default class CustomerOrdersRepository {
  private ownedOrders(userId: string, manager: EntityManager = AppDataSource.manager) {
    return manager.getRepository(Order)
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

  async findPage(userId: string, filters: CustomerOrdersQuery) {
    // Counts and rows must describe the same snapshot, even during a cancellation.
    return AppDataSource.transaction('REPEATABLE READ', async manager => {
      const owned = this.ownedOrders(userId, manager);
      const matching = owned.clone();
      const search = filters.search.trim();
      const exactNumber = /^#\s*(\d+)$/.exec(search);
      if (exactNumber) {
        matching.andWhere('CAST(orders.number AS text) = :number', { number: exactNumber[1].replace(/^0+(?=\d)/, '') });
      } else if (search) {
        // Literal substring matching (no wildcard interpretation), case and accent insensitive.
        const normalize = (expression: string) =>
          "translate(lower(" + expression + "), 'áéíóúüñ', 'aeiouun')";
        const fields = ['CAST(orders.number AS text)', 'CAST(orders.id AS text)',
          "COALESCE(pharmacy.name, '')", "COALESCE(pharmacy.adress, '')"];
        matching.andWhere('(' + fields.map(field =>
          'strpos(' + normalize(field) + ', ' + normalize(':search') + ') > 0'
        ).join(' OR ') + ')', { search });
      }
      const groups = await matching.clone()
        .select('orders.state', 'state').addSelect('COUNT(*)', 'count')
        .groupBy('orders.state').getRawMany<{ state: OrderState; count: string }>();
      const stateCounts = {
        pending: 0, preparing: 0, ready: 0, delivered: 0, cancelled: 0,
      };
      for (const group of groups) stateCounts[group.state] = Number(group.count);
      const searchTotal = Object.values(stateCounts).reduce((sum, count) => sum + count, 0);
      const historyTotal = search ? await owned.getCount() : searchTotal;
      const total = filters.state ? stateCounts[filters.state] : searchTotal;
      const totalPages = Math.ceil(total / filters.limit);
      const page = Math.min(filters.page, Math.max(1, totalPages));
      const results = matching.clone();
      if (filters.state) results.andWhere('orders.state = :state', { state: filters.state });
      const orders = total === 0 ? [] : await results
        .orderBy('orders.date', filters.sort === 'oldest' ? 'ASC' : 'DESC')
        .addOrderBy('orders.id', 'ASC')
        .skip((page - 1) * filters.limit).take(filters.limit).getMany();
      return {
        orders: orders.map(order => this.serialize(order)),
        total, page, limit: filters.limit, totalPages, historyTotal, stateCounts,
      };
    });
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

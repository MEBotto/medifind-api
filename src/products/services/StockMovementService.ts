import type { EntityManager } from 'typeorm';
import AppDataSource from '@/data-source';
import { AppError } from '@/middleware/error.middleware';
import { User } from '@/users/models/User';
import { Notification } from '@/notifications/models/Notification';
import { publishNotifications } from '@/notifications/realtime/notification-publisher';
import { PharmacyProduct } from '../models/PharmacyProduct';
import { StockMovement, StockMovementKind } from '../models/StockMovement';
import type { StockChangeDTO, StockMovementPageQuery } from '../dtos/pharmacy-inventory.dto';
import { ProductActor, resolveProductPharmacy } from './ProductsService';
import { normalizeCatalogSearchField } from './inventory-search';

export type StockSnapshot = Pick<PharmacyProduct,'quantity'|'active'|'lowStockThreshold'>;
type MovementInput = { kind: StockMovementKind; actorId?: string; actorKind: StockMovement['actorKind']; orderId?: string; notes?: string };
export function stockAlertLevel(listing: StockSnapshot): number {
  if (!listing.active) return 0;
  if (listing.quantity === 0) return 2;
  return listing.quantity <= listing.lowStockThreshold ? 1 : 0;
}
export function calculateStockChange(before: number, data: StockChangeDTO): number {
  const after = data.operation === 'add' ? before + data.quantity : data.operation === 'remove' ? before - data.quantity : data.quantity;
  if (!Number.isInteger(after) || after < 0 || after > 2147483647) throw new AppError(409, 'Invalid resulting stock', undefined, 'INVENTORY_STOCK_INVALID');
  if (after === before) throw new AppError(400, 'Stock did not change', undefined, 'INVENTORY_STOCK_UNCHANGED');
  return after;
}
/** Only call while holding the listing lock (or creating the listing) inside its transaction. */
export async function recordStockMovement(manager: EntityManager, listing: PharmacyProduct, beforeQuantity: number, input: MovementInput) {
  if (listing.quantity === beforeQuantity && input.kind !== 'INITIAL') return;
  await manager.getRepository(StockMovement).insert({
    pharmacyId: listing.pharmacy.id, listingId: listing.id, productName: listing.product.name,
    kind: input.kind, beforeQuantity, afterQuantity: listing.quantity, delta: listing.quantity - beforeQuantity,
    actorId: input.actorId ?? null, actorKind: input.actorKind, orderId: input.orderId ?? null, notes: input.notes ?? null,
  });
}
export async function notifyStockThreshold(manager: EntityManager, listing: PharmacyProduct, before: StockSnapshot) {
  const level = stockAlertLevel(listing);
  if (!level || level <= stockAlertLevel(before)) return;
  const users = await manager.getRepository(User).createQueryBuilder('account')
    .innerJoin('account.role','role').innerJoin('account.pharmacy','pharmacy')
    .where('pharmacy.id = :id AND role.code = :role',{id:listing.pharmacy.id,role:'PHARMACIST'})
    .select('account.id','id').getRawMany<{id:string}>();
  if (!users.length) return;
  const notifications = await manager.getRepository(Notification).save(users.map(user => ({
    userId:user.id, type:level === 2 ? 'INVENTORY_OUT_OF_STOCK' : 'INVENTORY_LOW_STOCK',
    title:level === 2 ? 'Producto agotado' : 'Stock bajo',
    message:listing.product.name + ' · Stock disponible: ' + listing.quantity + ' unidades.',
    orderId:null,catalogRequestId:null,readAt:null,
  })));
  await publishNotifications(manager,notifications);
}
export class StockMovementService {
  async change(id: string, data: StockChangeDTO, actor: ProductActor) {
    return AppDataSource.transaction(async manager => {
      const repo = manager.getRepository(PharmacyProduct);
      const listing = await repo.createQueryBuilder('listing')
        .innerJoinAndSelect('listing.pharmacy','pharmacy').innerJoinAndSelect('listing.product','product')
        .where('listing.id = :id',{id}).setLock('pessimistic_write',undefined,['listing']).getOne();
      if (!listing) throw new AppError(404,'Inventory listing not found');
      resolveProductPharmacy(actor,listing.pharmacy.id);
      if (listing.quantity !== data.expectedQuantity) throw new AppError(409,'Stock changed since the listing was opened',undefined,'INVENTORY_STOCK_CHANGED');
      const before = {...listing};
      listing.quantity = calculateStockChange(before.quantity,data);
      await repo.save(listing);
      await recordStockMovement(manager,listing,before.quantity,{kind:data.reason,actorKind:'STAFF',actorId:actor.id,notes:data.notes});
      await notifyStockThreshold(manager,listing,before);
      return {id:listing.id,quantity:listing.quantity};
    });
  }
  async findPage(actor: ProductActor, filters: StockMovementPageQuery) {
    const pharmacyId = resolveProductPharmacy(actor,filters.pharmacyId);
    return AppDataSource.transaction('REPEATABLE READ',async manager => {
      const query = manager.getRepository(StockMovement).createQueryBuilder('movement').where('movement.pharmacyId = :pharmacyId',{pharmacyId});
      if(filters.listingId) query.andWhere('movement.listingId = :listingId',{listingId:filters.listingId});
      if(filters.kind) query.andWhere('movement.kind = :kind',{kind:filters.kind});
      if(filters.direction) query.andWhere(filters.direction === 'in' ? 'movement.delta > 0' : 'movement.delta < 0');
      if(filters.search) query.andWhere('strpos(' + normalizeCatalogSearchField('movement.productName') + ', ' + normalizeCatalogSearchField(':search') + ') > 0',{search:filters.search});
      if(filters.dateFrom) query.andWhere("movement.createdAt >= (CAST(:dateFrom AS date)::timestamp AT TIME ZONE 'America/Argentina/Buenos_Aires')",{dateFrom:filters.dateFrom});
      if(filters.dateTo) query.andWhere("movement.createdAt < ((CAST(:dateTo AS date)+1)::timestamp AT TIME ZONE 'America/Argentina/Buenos_Aires')",{dateTo:filters.dateTo});
      const summary = await query.clone().select('COUNT(*)','count')
        .addSelect("COALESCE(SUM(movement.delta) FILTER (WHERE movement.delta > 0 AND movement.kind <> 'OPENING'),0)",'entries')
        .addSelect('COALESCE(SUM(-movement.delta) FILTER (WHERE movement.delta < 0),0)','exits')
        .getRawOne<{count:string;entries:string;exits:string}>();
      const total = Number(summary?.count ?? 0);
      const totalPages = Math.ceil(total/filters.limit);
      const page = Math.min(filters.page,Math.max(1,totalPages));
      const rows = total ? await query.orderBy('movement.createdAt','DESC').addOrderBy('movement.id','DESC').skip((page-1)*filters.limit).take(filters.limit).getMany() : [];
      // Return actor category only for customers; never expose customer account IDs.
      const staffIds = [...new Set(rows.filter(row=>row.actorKind==='STAFF' && row.actorId).map(row=>row.actorId!))];
      const staff = staffIds.length ? await manager.getRepository(User).createQueryBuilder('account').select(['account.id','account.username']).where('account.id IN (:...staffIds)',{staffIds}).getMany() : [];
      return {movements:rows.map(({actorId,...row})=>({...row,actorName:row.actorKind==='STAFF'?staff.find(a=>a.id===actorId)?.username??null:null})),total,page,limit:filters.limit,totalPages,summary:{entries:Number(summary?.entries??0),exits:Number(summary?.exits??0),count:total}};
    });
  }
}

import AppDataSource from '@/data-source';
import { AuditLog } from '@/audit/models/AuditLog';
import { AppError } from '@/middleware/error.middleware';
import { pharmacyImages } from '@/media/services/MediaPresentation';
import type { AuthRequest } from '@/middleware/auth.middleware';
import { Pharmacy } from '../models/Pharmacy';
import type { PharmacyCommercialDTO } from '../dtos/pharmacy-commercial.dto';
type Actor = NonNullable<AuthRequest['user']>;
function authorize(id: string, actor: Actor) {
  if (actor.role !== 'ADMIN' && (actor.role !== 'PHARMACIST' || actor.pharmacyId !== id)) throw new AppError(403,'Pharmacy access denied');
}
export function commercialFields(p: Pharmacy) {
  return {name:p.name ?? '', description:p.description ?? null, phone:p.phone ?? null,
    commercialEmail:p.commercialEmail ?? null, whatsapp:p.whatsapp ?? null, website:p.website ?? null};
}
function present(p: Pharmacy) {
  return {id:p.id,...commercialFields(p),...pharmacyImages(p),address:p.adress ?? null,
    lat:p.lat == null ? null : Number(p.lat),lng:p.lng == null ? null : Number(p.lng),
    weeklyHours:p.weeklyHours ?? [],open24Hours:p.open24Hours,shiftCode:p.shift?.code?.trim() ?? null};
}
export class PharmacyCommercialService {
  async get(id: string, actor: Actor) {
    authorize(id,actor);
    const p = await AppDataSource.getRepository(Pharmacy).findOne({where:{id},relations:{shift:true}});
    if (!p) throw new AppError(404,'Pharmacy not found');
    return present(p);
  }
  async update(id: string, data: PharmacyCommercialDTO, actor: Actor) {
    authorize(id,actor);
    return AppDataSource.transaction(async manager => {
      const repo = manager.getRepository(Pharmacy);
      const p = await repo.findOne({where:{id},lock:{mode:'pessimistic_write'}});
      if (!p) throw new AppError(404,'Pharmacy not found');
      const before = commercialFields(p);
      Object.assign(p,data);
      const after = commercialFields(p);
      if (JSON.stringify(before) !== JSON.stringify(after)) {
        await repo.save(p);
        await manager.getRepository(AuditLog).save({action:'PHARMACY_COMMERCIAL_UPDATED',entityType:'Pharmacy',entityId:id,pharmacyId:id,userId:actor.id,oldValues:before,newValues:after});
      }
      return present(await repo.findOneOrFail({where:{id},relations:{shift:true}}));
    });
  }
}

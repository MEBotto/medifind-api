import AppDataSource from '@/data-source';
import { AuditLog } from '@/audit/models/AuditLog';
import { AppError } from '@/middleware/error.middleware';
import { pharmacyImages } from '@/media/services/MediaPresentation';
import type { AuthRequest } from '@/middleware/auth.middleware';
import { Pharmacy } from '../models/Pharmacy';
import type { PharmacyCommercialDTO } from '../dtos/pharmacy-commercial.dto';
import type { PharmacyLocationDTO } from '../dtos/pharmacy-location.dto';
import type { PharmacyHoursDTO, PharmacySpecialHoursDTO } from '../dtos/pharmacy-hours.dto';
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
    weeklyHours:p.weeklyHours ?? [],specialHours:p.specialHours ?? [],open24Hours:p.open24Hours,shiftCode:p.shift?.code?.trim() ?? null};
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

  private async changeSection(id: string, actor: Actor, action: string, fields: Partial<Pharmacy>, snapshot: (p: Pharmacy) => Record<string, unknown>) {
    authorize(id,actor);
    return AppDataSource.transaction(async manager => {
      const repo=manager.getRepository(Pharmacy);
      const p=await repo.findOne({where:{id},lock:{mode:'pessimistic_write'}});
      if(!p) throw new AppError(404,'Pharmacy not found');
      const before=snapshot(p);
      Object.assign(p,fields);
      const after=snapshot(p);
      if(JSON.stringify(before)!==JSON.stringify(after)) {
        await repo.save(p);
        await manager.getRepository(AuditLog).save({action,entityType:'Pharmacy',entityId:id,pharmacyId:id,userId:actor.id,oldValues:before,newValues:after});
      }
      return present(await repo.findOneOrFail({where:{id},relations:{shift:true}}));
    });
  }
  async updateLocation(id:string,data:PharmacyLocationDTO,actor:Actor) {
    const round=(n:number|null)=>n===null?null:Math.round(n*1e6)/1e6;
    // Legacy columns are nullable in PostgreSQL despite their original TS declarations.
    const fields={adress:data.address,lat:round(data.lat),lng:round(data.lng)} as Partial<Pharmacy>;
    return this.changeSection(id,actor,'PHARMACY_LOCATION_UPDATED',fields,p=>({address:p.adress,lat:p.lat==null?null:Number(p.lat),lng:p.lng==null?null:Number(p.lng)}));
  }
  async updateHours(id:string,data:PharmacyHoursDTO,actor:Actor) {
    const weeklyHours=[...data.weeklyHours].sort((a,b)=>a.dayOfWeek-b.dayOfWeek || a.opensAt.localeCompare(b.opensAt));
    return this.changeSection(id,actor,'PHARMACY_HOURS_UPDATED',{weeklyHours,open24Hours:data.open24Hours},p=>({weeklyHours:p.weeklyHours,open24Hours:p.open24Hours}));
  }
  async updateSpecialHours(id:string,data:PharmacySpecialHoursDTO,actor:Actor) {
    const specialHours=data.specialHours.map(row=>({...row,intervals:[...row.intervals].sort((a,b)=>a.opensAt.localeCompare(b.opensAt))})).sort((a,b)=>a.date.localeCompare(b.date));
    return this.changeSection(id,actor,'PHARMACY_SPECIAL_HOURS_UPDATED',{specialHours},p=>({specialHours:p.specialHours??[]}));
  }
}

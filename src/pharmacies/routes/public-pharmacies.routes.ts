import { pharmacyImages } from '@/media/services/MediaPresentation';
import { geoFields, validateGeo, distanceKm, pharmacyDistanceSql } from '../utils/public-geo';
import { Router } from 'express';
import { z } from 'zod';
import AppDataSource from '@/data-source';
import { AppError } from '@/middleware/error.middleware';
import { Pharmacy } from '../models/Pharmacy';
import { PharmacyProduct } from '@/products/models/PharmacyProduct';
import { localScheduleParts, isRegularlyOpen } from '../utils/availability';
import { activeDutyDate } from '@/shifts/utils/active-duty-date';
import { CalendarQuerySchema } from '@/shifts/dtos/annual-shift-config.dto';
import { buildPublicSchedule } from '../utils/public-schedule';
import { ShiftCalendarService } from '@/shifts/services/ShiftCalendarService';

const router = Router();
export const querySchema = z.object({
  ...geoFields,
  orderBy: z.enum(['name', 'distance']).default('name'),
  order: z.enum(['ASC', 'DESC']).default('ASC'),
  search: z.string().trim().max(100).optional(),
  openNow: z.enum(['true', 'false']).optional(),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
}).strict().superRefine(validateGeo);

async function context() {
  const now = new Date();
  const [year, month, day] = activeDutyDate(now).split('-').map(Number);
  let shiftId: string | undefined;
  try {
    shiftId = (await new ShiftCalendarService().getCalendar(year, month)).days[day - 1]?.shiftId;
  } catch (error) {
    if (!(error instanceof AppError && error.statusCode === 404)) throw error;
  }
  return { local: localScheduleParts(now), shiftId };
}

function serialize(p: Pharmacy, ctx: Awaited<ReturnType<typeof context>>) {
  const onDuty = Boolean(ctx.shiftId && p.shift?.id === ctx.shiftId);
  const isOpen = onDuty || isRegularlyOpen(p,ctx.local);
  return {
    ...pharmacyImages(p), id: p.id, name: p.name ?? 'Farmacia', address: p.adress, phone: p.phone,
    lat: p.lat == null ? null : Number(p.lat), lng: p.lng == null ? null : Number(p.lng),
    weeklyHours: p.weeklyHours, open24Hours: p.open24Hours, onDuty, isOpen,
  };
}

router.get('/', async (req, res, next) => {
  try {
    const parsed = querySchema.safeParse(req.query);
    if (!parsed.success) throw new AppError(400, 'Invalid pharmacy search parameters');
    const { search, openNow, page, limit, lat, lng, radiusKm, orderBy, order } = parsed.data;
    const qb = AppDataSource.getRepository(Pharmacy).createQueryBuilder('pharmacy')
      .leftJoinAndSelect('pharmacy.shift', 'shift').orderBy('pharmacy.name', order).addOrderBy('pharmacy.id', 'ASC');
    if (search) qb.andWhere('(pharmacy.name ILIKE :term OR pharmacy.adress ILIKE :term)', { term: '%' + search.replace(/[\\%_]/g, '\\$&') + '%' });
    if (lat !== undefined && lng !== undefined) {
      qb.andWhere('pharmacy.lat IS NOT NULL AND pharmacy.lng IS NOT NULL').setParameters({ lat, lng });
      if (radiusKm !== undefined) qb.andWhere(`${pharmacyDistanceSql} <= :radiusKm`, { radiusKm });
      if (orderBy === 'distance') qb.addSelect(pharmacyDistanceSql, 'distance_km').orderBy('distance_km', order).addOrderBy('pharmacy.id', 'ASC');
    }
    const ctx = await context();
    const map = (p: Pharmacy) => ({
      ...serialize(p, ctx),
      distanceKm: lat !== undefined && lng !== undefined && p.lat != null && p.lng != null
        ? distanceKm(lat, lng, Number(p.lat), Number(p.lng)) : null,
    });
    if (openNow !== undefined) {
      const rows = (await qb.getMany()).map(map).filter(p => p.isOpen === (openNow === 'true'));
      res.json({ data: rows.slice((page - 1) * limit, page * limit), total: rows.length, page, limit, totalPages: Math.ceil(rows.length / limit) });
      return;
    }
    const [rows, total] = await qb.skip((page - 1) * limit).take(limit).getManyAndCount();
    res.json({ data: rows.map(map), total, page, limit, totalPages: Math.ceil(total / limit) });
  } catch (error) { next(error); }
});

router.get('/:id/schedule', async (req, res, next) => {
  try {
    const id = z.string().uuid().safeParse(req.params.id);
    const query = CalendarQuerySchema.safeParse(req.query);
    if (!id.success || !query.success) throw new AppError(400, 'Invalid pharmacy schedule parameters');
    const pharmacy = await AppDataSource.getRepository(Pharmacy).findOne({ where: { id: id.data }, relations: { shift: true } });
    if (!pharmacy) throw new AppError(404, 'Pharmacy not found');
    const { year, month } = query.data;
    const previous = new Date(Date.UTC(year, month - 2, 1));
    const service = new ShiftCalendarService();
    async function calendar(y: number, m: number) {
      try { return await service.getCalendar(y, m); }
      catch (error) {
        if (error instanceof AppError && error.statusCode === 404) return null;
        throw error;
      }
    }
    const [current, prior] = pharmacy.shift
      ? await Promise.all([calendar(year, month), calendar(previous.getUTCFullYear(), previous.getUTCMonth() + 1)])
      : [null, null];
    const dutyDates = [...(prior?.days ?? []), ...(current?.days ?? [])]
      .filter(day => day.shiftId === pharmacy.shift?.id).map(day => day.date);
    res.json({ year, month, today: localScheduleParts(new Date()).date,
      dutyCalendarConfigured: Boolean(!pharmacy.shift || current),
      previousDutyCalendarConfigured: Boolean(!pharmacy.shift || prior),
      days: buildPublicSchedule(pharmacy, year, month, dutyDates),
    });
  } catch (error) { next(error); }
});

router.get('/:id', async (req, res, next) => {
  try {
    const parsed = z.string().uuid().safeParse(req.params.id);
    if (!parsed.success) throw new AppError(400, 'Invalid pharmacy id');
    const pharmacy = await AppDataSource.getRepository(Pharmacy).findOne({ where: { id: parsed.data }, relations: { shift: true } });
    if (!pharmacy) throw new AppError(404, 'Pharmacy not found');
    const [ctx, productsCount] = await Promise.all([
      context(),
      AppDataSource.getRepository(PharmacyProduct).count({ where: { pharmacy: { id: parsed.data }, active: true, product: { active: true } } }),
    ]);
    res.json({ ...serialize(pharmacy, ctx), productsCount, specialHours: (pharmacy.specialHours ?? []).filter(row=>row.date >= ctx.local.date), description: pharmacy.description ?? null,
      commercialEmail: pharmacy.commercialEmail ?? null, whatsapp: pharmacy.whatsapp ?? null, website: pharmacy.website ?? null });
  } catch (error) { next(error); }
});

export default router;

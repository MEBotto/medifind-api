import { Router } from 'express';
import { z } from 'zod';
import AppDataSource from '@/data-source';
import { AppError } from '@/middleware/error.middleware';
import { Pharmacy } from '../models/Pharmacy';
import { PharmacyProduct } from '@/products/models/PharmacyProduct';
import { localParts } from '../utils/availability';
import { isOpenAt } from '../utils/opening-hours';
import { activeDutyDate } from '@/shifts/utils/active-duty-date';
import { ShiftCalendarService } from '@/shifts/services/ShiftCalendarService';

const router = Router();
const querySchema = z.object({
  search: z.string().trim().max(100).optional(),
  openNow: z.enum(['true', 'false']).optional(),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
}).strict();

async function context() {
  const now = new Date();
  const [year, month, day] = activeDutyDate(now).split('-').map(Number);
  let shiftId: string | undefined;
  try {
    shiftId = (await new ShiftCalendarService().getCalendar(year, month)).days[day - 1]?.shiftId;
  } catch (error) {
    if (!(error instanceof AppError && error.statusCode === 404)) throw error;
  }
  return { local: localParts(now), shiftId };
}

function serialize(p: Pharmacy, ctx: Awaited<ReturnType<typeof context>>) {
  const onDuty = Boolean(ctx.shiftId && p.shift?.id === ctx.shiftId);
  const isOpen = onDuty || p.open24Hours || isOpenAt(p.weeklyHours ?? [], ctx.local.dayOfWeek, ctx.local.time);
  return {
    id: p.id, name: p.name ?? 'Farmacia', address: p.adress, phone: p.phone,
    lat: p.lat == null ? null : Number(p.lat), lng: p.lng == null ? null : Number(p.lng),
    weeklyHours: p.weeklyHours, open24Hours: p.open24Hours, onDuty, isOpen,
  };
}

router.get('/', async (req, res, next) => {
  try {
    const parsed = querySchema.safeParse(req.query);
    if (!parsed.success) throw new AppError(400, 'Invalid pharmacy search parameters');
    const { search, openNow, page, limit } = parsed.data;
    const qb = AppDataSource.getRepository(Pharmacy).createQueryBuilder('pharmacy')
      .leftJoinAndSelect('pharmacy.shift', 'shift').orderBy('pharmacy.name', 'ASC').addOrderBy('pharmacy.id', 'ASC');
    if (search) qb.andWhere('(pharmacy.name ILIKE :term OR pharmacy.adress ILIKE :term)', { term: '%' + search.replace(/[\\%_]/g, '\\$&') + '%' });
    const ctx = await context();
    if (openNow !== undefined) {
      const rows = (await qb.getMany()).map(p => serialize(p, ctx)).filter(p => p.isOpen === (openNow === 'true'));
      res.json({ data: rows.slice((page - 1) * limit, page * limit), total: rows.length, page, limit, totalPages: Math.ceil(rows.length / limit) });
      return;
    }
    const [rows, total] = await qb.skip((page - 1) * limit).take(limit).getManyAndCount();
    res.json({ data: rows.map(p => serialize(p, ctx)), total, page, limit, totalPages: Math.ceil(total / limit) });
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
      AppDataSource.getRepository(PharmacyProduct).count({ where: { pharmacy: { id: parsed.data }, active: true } }),
    ]);
    res.json({ ...serialize(pharmacy, ctx), productsCount });
  } catch (error) { next(error); }
});

export default router;

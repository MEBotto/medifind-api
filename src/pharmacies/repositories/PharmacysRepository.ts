import { Repository, DeepPartial } from 'typeorm';
import { Shift } from '@/shifts/models/Shift';
import { ShiftCalendarService } from '@/shifts/services/ShiftCalendarService';
import { activeDutyDate } from '@/shifts/utils/active-duty-date';
import { Pharmacy } from '../models/Pharmacy';
import AppDataSource from '@/data-source';
import { CreatePharmacyDTO, UpdatePharmacyDTO } from '../dtos/pharmacy.dto';
import { PharmacySearchDTO } from '../dtos/pharmacy-search.dto';
import { AppError } from '@/middleware/error.middleware';
import { logger } from '@/utils/logger';

class PharmacysRepository {
  private ormRepository: Repository<Pharmacy>;

  constructor() {
    this.ormRepository = AppDataSource.getRepository(Pharmacy);
  }

  private async resolveShift(idShift: string | null | undefined): Promise<Shift | null> {
    if (!idShift) return null;
    const shift = await AppDataSource.getRepository(Shift).findOneBy({ id: idShift });
    if (!shift) throw new AppError(400, 'El turno indicado no existe');
    return shift;
  }

  async create(data: CreatePharmacyDTO): Promise<Pharmacy> {
    try {
      const { idShift, ...fields } = data;
      const entity = this.ormRepository.create(fields as DeepPartial<Pharmacy>);
      if (idShift !== undefined) entity.shift = await this.resolveShift(idShift);
      return await this.ormRepository.save(entity);
    } catch (error) {
      if (error instanceof AppError) throw error;
      logger.error('Error al crear Pharmacy:', error);
      throw new AppError(500, 'Error al crear la entidad');
    }
  }

  async findById(id: string): Promise<Pharmacy | null> {
    try {
      return await this.ormRepository.findOne({ where: { id }, relations: { shift: true } });
    } catch (error) {
      logger.error(`Error al buscar Pharmacy ${id}:`, error);
      throw new AppError(500, 'Error al buscar la entidad');
    }
  }

  async findAll(filters: PharmacySearchDTO, userId: string, now: Date = new Date()): Promise<{ data: Pharmacy[]; total: number; page: number; limit: number; totalPages: number }> {
    try {
      const qb = this.ormRepository.createQueryBuilder('pharmacy')
        .leftJoinAndSelect('pharmacy.shift', 'shift');
      if (filters.onDuty !== undefined || filters.openNow !== undefined) {
        // Historical dutyDate denotes the guard beginning at 08:00 on that date.
        // Real-time filters use the guard active now, which may be yesterday's group.
        const date = filters.dutyDate ?? activeDutyDate(now);
        const [year, month, day] = date.split('-').map(Number);
        let dutyShiftId: string | undefined;
        try {
          const calendar = await new ShiftCalendarService().getCalendar(year, month);
          dutyShiftId = calendar.days[day - 1]?.shiftId;
        } catch (error) {
          if (!(error instanceof AppError && error.statusCode === 404 && filters.onDuty === undefined)) throw error;
        }
        if (filters.onDuty !== undefined) {
          if (!dutyShiftId) throw new AppError(422, 'Fecha fuera del calendario');
          qb.andWhere(filters.onDuty ? 'shift.id = :dutyShiftId' : '(shift.id IS NULL OR shift.id <> :dutyShiftId)', { dutyShiftId });
        }
        if (filters.openNow !== undefined) {
          const localNow = "timezone('America/Argentina/Buenos_Aires', CAST(:currentInstant AS timestamptz))";
          qb.setParameter('currentInstant', now.toISOString());
          const weekday = `EXTRACT(ISODOW FROM ${localNow})`;
          const clock = `to_char(${localNow}, 'HH24:MI')`;
          const regularHoursOpen = `(pharmacy."open24Hours" = true OR EXISTS (
            SELECT 1 FROM jsonb_array_elements(pharmacy."weeklyHours") AS hours(entry)
            WHERE (
              ((hours.entry->>'dayOfWeek')::int = ${weekday}
                AND hours.entry->>'opensAt' <= ${clock}
                AND (hours.entry->>'closesAt' > ${clock} OR hours.entry->>'closesAt' < hours.entry->>'opensAt'))
              OR (NOT EXISTS (SELECT 1 FROM jsonb_array_elements(pharmacy."specialHours") previous(entry)
                  WHERE previous.entry->>'date' = to_char(${localNow} - interval '1 day','YYYY-MM-DD'))
                AND (hours.entry->>'dayOfWeek')::int = CASE WHEN ${weekday} = 1 THEN 7 ELSE ${weekday} - 1 END
                AND hours.entry->>'closesAt' < hours.entry->>'opensAt'
                AND hours.entry->>'closesAt' > ${clock})
            )
          ))`;
          const today = `to_char(${localNow}, 'YYYY-MM-DD')`;
          const hoursOpen = `COALESCE((
            SELECT (exception.entry->>'open24Hours')::boolean OR EXISTS (
              SELECT 1 FROM jsonb_array_elements(exception.entry->'intervals') AS slot(entry)
              WHERE slot.entry->>'opensAt' <= ${clock} AND slot.entry->>'closesAt' > ${clock}
            ) FROM jsonb_array_elements(pharmacy."specialHours") AS exception(entry)
            WHERE exception.entry->>'date' = ${today} LIMIT 1
          ), ${regularHoursOpen})`;
          const dutyOpen = dutyShiftId ? 'COALESCE(shift.id = :openDutyShiftId,FALSE)' : 'FALSE';
          qb.andWhere(filters.openNow ? `(${hoursOpen} OR ${dutyOpen})` : `(NOT ${hoursOpen} AND NOT (${dutyOpen}))`,
            dutyShiftId ? { openDutyShiftId: dutyShiftId } : {});
        }
      }
      if (filters.favoritesOnly === true) {
        qb.andWhere(`EXISTS (
          SELECT 1 FROM favourite_pharmacies favorite
          WHERE favorite."idPharmacy" = pharmacy.id
            AND favorite."idUser" = :favoriteUserId
            AND favorite.active = true
        )`, { favoriteUserId: userId });
      }
      // Escape LIKE wildcards so user input is treated as literal text.
      const escapeLike = (value: string) => value.replace(/[\\%_]/g, '\\$&');
      if (filters.search) {
        qb.andWhere('(pharmacy.name ILIKE :search OR pharmacy.adress ILIKE :search)', {
          search: `%${escapeLike(filters.search)}%`,
        });
      }
      if (filters.name) {
        qb.andWhere('pharmacy.name ILIKE :name', { name: `%${escapeLike(filters.name)}%` });
      }
      if (filters.address) {
        qb.andWhere('pharmacy.adress ILIKE :address', { address: `%${escapeLike(filters.address)}%` });
      }
      if (filters.idShift) qb.andWhere('shift.id = :idShift', { idShift: filters.idShift });
      if (filters.shiftCode) qb.andWhere('shift.code = :shiftCode', { shiftCode: filters.shiftCode });
      if (filters.hasShift !== undefined) {
        qb.andWhere(filters.hasShift ? 'shift.id IS NOT NULL' : 'shift.id IS NULL');
      }
      if (filters.hasCoordinates !== undefined) {
        qb.andWhere(filters.hasCoordinates
          ? 'pharmacy.lat IS NOT NULL AND pharmacy.lng IS NOT NULL'
          : '(pharmacy.lat IS NULL OR pharmacy.lng IS NULL)');
      }
      const hasProductFilter = filters.productName !== undefined ||
        filters.idCategory !== undefined || filters.idLaboratory !== undefined;
      if (hasProductFilter || filters.hasProducts !== undefined) {
        // EXISTS avoids duplicate pharmacy rows and keeps pagination/count correct.
        const subquery = qb.subQuery()
          .select('1')
          .from('products', 'product')
          .where('product."idPharmacy" = pharmacy.id')
          .andWhere('product.active = true');
        if (filters.productName) {
          subquery.andWhere('product.name ILIKE :productName');
          qb.setParameter('productName', `%${escapeLike(filters.productName)}%`);
        }
        if (filters.idCategory) {
          subquery.andWhere('product."idCategory" = :idCategory');
          qb.setParameter('idCategory', filters.idCategory);
        }
        if (filters.idLaboratory) {
          subquery.andWhere('product."idLabo" = :idLaboratory');
          qb.setParameter('idLaboratory', filters.idLaboratory);
        }
        const expression = `EXISTS ${subquery.getQuery()}`;
        qb.andWhere(filters.hasProducts === false ? `NOT ${expression}` : expression);
      }
      if (filters.lat !== undefined && filters.lng !== undefined) {
        // Great-circle distance in km; clamp acos input for floating-point safety.
        const distance = `(6371 * acos(LEAST(1, GREATEST(-1,
          cos(radians(:lat)) * cos(radians(pharmacy.lat)) *
          cos(radians(pharmacy.lng) - radians(:lng)) +
          sin(radians(:lat)) * sin(radians(pharmacy.lat))
        ))))`;
        qb.andWhere('pharmacy.lat IS NOT NULL AND pharmacy.lng IS NOT NULL')
          .setParameters({ lat: filters.lat, lng: filters.lng });
        if (filters.radiusKm !== undefined) {
          qb.andWhere(`${distance} <= :radiusKm`, { radiusKm: filters.radiusKm });
        }
        if (filters.orderBy === 'distance') {
          qb.addSelect(distance, 'distance_km').orderBy('distance_km', filters.order);
        }
      }
      if (filters.orderBy === 'name') qb.orderBy('pharmacy.name', filters.order, 'NULLS LAST');
      if (filters.orderBy === 'address') qb.orderBy('pharmacy.adress', filters.order, 'NULLS LAST');
      if (filters.orderBy === 'id') qb.orderBy('pharmacy.id', filters.order);
      qb.addOrderBy('pharmacy.id', 'ASC');
      const total = await qb.getCount();
      const data = await qb.skip((filters.page - 1) * filters.limit)
        .take(filters.limit).getMany();
      return { data, total, page: filters.page, limit: filters.limit,
        totalPages: Math.ceil(total / filters.limit) };
    } catch (error) {
      if (error instanceof AppError) throw error;
      logger.error('Error al buscar farmacias:', error);
      throw new AppError(500, 'Error al listar las farmacias');
    }
  }

  async update(id: string, data: UpdatePharmacyDTO): Promise<Pharmacy> {
    try {
      const { idShift, ...fields } = data;
      const shift = idShift === undefined ? undefined : await this.resolveShift(idShift);
      return await AppDataSource.transaction(async manager => {
        const repo = manager.getRepository(Pharmacy);
        const entity = await repo.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
        if (!entity) throw new AppError(404, 'Pharmacy no encontrado');
        // Read the current entity under the same row lock used by media updates.
        // The DTO deliberately permits null coordinates and other nullable columns;
        // save the entity rather than passing that DTO to TypeORM's update type.
        Object.assign(entity, fields);
        if (idShift !== undefined) entity.shift = shift ?? null;
        await repo.save(entity);
        return repo.findOneOrFail({ where: { id }, relations: { shift: true } });
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      logger.error(`Error al actualizar Pharmacy ${id}:`, error);
      throw new AppError(500, 'Error al actualizar la entidad');
    }
  }

  async delete(id: string): Promise<void> {
    try {
      const entity = await this.findById(id);
      if (!entity) {
        throw new AppError(404, 'Pharmacy no encontrado');
      }

      await this.ormRepository.remove(entity);
    } catch (error) {
      if (error instanceof AppError) throw error;
      logger.error(`Error al eliminar Pharmacy ${id}:`, error);
      throw new AppError(500, 'Error al eliminar la entidad');
    }
  }
}

export default PharmacysRepository;

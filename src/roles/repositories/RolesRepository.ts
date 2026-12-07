import { Repository } from 'typeorm';
import { Role } from '../models/Role';
import AppDataSource from '@/data-source';
import { CreateRoleDTO, UpdateRoleDTO } from '../dtos/role.dto';
import { AppError } from '@/middleware/error.middleware';
import { logger } from '@/utils/logger';

class RolesRepository {
  private ormRepository: Repository<Role>;

  constructor() {
    this.ormRepository = AppDataSource.getRepository(Role);
  }

  async create(data: CreateRoleDTO): Promise<Role> {
    try {
      const entity = this.ormRepository.create(data);
      return await this.ormRepository.save(entity);
    } catch (error) {
      logger.error('Error al crear Role:', error);
      throw new AppError(500, 'Error al crear la entidad');
    }
  }

  async findById(id: string): Promise<Role | null> {
    try {
      return await this.ormRepository.findOneBy({ id });
    } catch (error) {
      logger.error(`Error al buscar Role ${id}:`, error);
      throw new AppError(500, 'Error al buscar la entidad');
    }
  }

  async findAll(): Promise<Role[]> {
    try {
      return await this.ormRepository.find();
    } catch (error) {
      logger.error('Error al buscar roles:', error);
      throw new AppError(500, 'Error al listar las entidades');
    }
  }

  async update(id: string, data: UpdateRoleDTO): Promise<Role> {
    try {
      const entity = await this.findById(id);
      if (!entity) {
        throw new AppError(404, 'Role no encontrado');
      }

      if (['ADMIN', 'PHARMACIST', 'CUSTOMER'].includes(entity.code) && data.code !== undefined && data.code !== entity.code) {
        throw new AppError(403, 'Core role codes are protected');
      }
      Object.assign(entity, data);
      return await this.ormRepository.save(entity);
    } catch (error) {
      if (error instanceof AppError) throw error;
      logger.error(`Error al actualizar Role ${id}:`, error);
      throw new AppError(500, 'Error al actualizar la entidad');
    }
  }

  async delete(id: string): Promise<void> {
    try {
      const entity = await this.findById(id);
      if (!entity) {
        throw new AppError(404, 'Role no encontrado');
      }

      if (['ADMIN', 'PHARMACIST', 'CUSTOMER'].includes(entity.code)) throw new AppError(403, 'Core roles are protected');
      await this.ormRepository.remove(entity);
    } catch (error) {
      if (error instanceof AppError) throw error;
      logger.error(`Error al eliminar Role ${id}:`, error);
      throw new AppError(500, 'Error al eliminar la entidad');
    }
  }
}

export default RolesRepository;

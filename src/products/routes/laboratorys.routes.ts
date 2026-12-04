import { Router } from 'express';
import LaboratorysController from '../controllers/LaboratorysController';
import LaboratorysRepository from '../repositories/LaboratorysRepository';
import LaboratorysService from '../services/LaboratorysService';
import { validate } from '@/middleware/validation.middleware';
import { authenticateJWT, requireRole } from '@/middleware/auth.middleware';
import { CreateLaboratorySchema, UpdateLaboratorySchema } from '../dtos/laboratory.dto';

const router = Router();

const repository = new LaboratorysRepository();
const service = new LaboratorysService(repository);
const controller = new LaboratorysController(service);

router.post('/', authenticateJWT, requireRole('ADMIN'), validate(CreateLaboratorySchema), controller.create);
router.get('/', authenticateJWT, controller.getAll);
router.get('/:id', authenticateJWT, controller.getById);
router.put('/:id', authenticateJWT, requireRole('ADMIN'), validate(UpdateLaboratorySchema), controller.update);
router.delete('/:id', authenticateJWT, requireRole('ADMIN'), controller.delete);

export default router;

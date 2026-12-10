import { Router, Response, NextFunction } from 'express';
import { z } from 'zod';
import { authenticateJWT, requireRole, AuthRequest } from '@/middleware/auth.middleware';
import { AppError } from '@/middleware/error.middleware';
import {
  AdminCatalogIdSchema, AdminProductCreateSchema, AdminProductUpdateSchema, AdminProductStatusSchema,
  AdminProductPageSchema, AdminReferencePageSchema, AdminReferenceSchema,
} from '../dtos/admin-catalog.dto';
import { AdminCatalogService } from '../services/AdminCatalogService';

const router = Router();
const service = new AdminCatalogService();
router.use(authenticateJWT, requireRole('ADMIN'));

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new AppError(400, 'Invalid catalog parameters');
  return result.data;
}

const handle = (operation: (req: AuthRequest, res: Response, actorId: string) => Promise<unknown>) =>
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      if (!req.user) throw new AppError(401, 'Authentication required');
      if (req.user.role !== 'ADMIN') throw new AppError(403, 'Admin access required');
      res.setHeader('Cache-Control', 'no-store');
      await operation(req, res, req.user.id);
    } catch (error) { next(error); }
  };

router.get('/products', handle(async (req, res) =>
  res.json(await service.products(parse(AdminProductPageSchema, req.query)))));
router.get('/products/:id', handle(async (req, res) =>
  res.json(await service.product(parse(AdminCatalogIdSchema, req.params.id)))));
router.post('/products', handle(async (req, res, actorId) =>
  res.status(201).json(await service.saveProduct(parse(AdminProductCreateSchema, req.body), actorId))));
router.patch('/products/:id', handle(async (req, res, actorId) =>
  res.json(await service.saveProduct(parse(AdminProductUpdateSchema, req.body), actorId, parse(AdminCatalogIdSchema, req.params.id)))));

router.patch('/products/:id/status', handle(async (req, res, actorId) =>
  res.json(await service.changeStatus(parse(AdminCatalogIdSchema, req.params.id), parse(AdminProductStatusSchema, req.body), actorId))));

for (const kind of ['categories', 'laboratories'] as const) {
  router.get('/' + kind, handle(async (req, res) =>
    res.json(await service.references(kind, parse(AdminReferencePageSchema, req.query)))));
  router.post('/' + kind, handle(async (req, res, actorId) =>
    res.status(201).json(await service.saveReference(kind, parse(AdminReferenceSchema, req.body).name, actorId))));
  router.patch('/' + kind + '/:id', handle(async (req, res, actorId) =>
    res.json(await service.saveReference(kind, parse(AdminReferenceSchema, req.body).name, actorId, parse(AdminCatalogIdSchema, req.params.id)))));
}

export default router;

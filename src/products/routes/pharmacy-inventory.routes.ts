import { Router, Response, NextFunction } from 'express';
import { authenticateJWT, requireRole, AuthRequest } from '@/middleware/auth.middleware';
import { validate } from '@/middleware/validation.middleware';
import { AppError } from '@/middleware/error.middleware';
import { AddInventorySchema, UpdateInventorySchema, InventoryPageSchema, InventoryCatalogSearchSchema, StockChangeSchema, StockMovementPageSchema } from '../dtos/pharmacy-inventory.dto';
import { PharmacyInventoryService } from '../services/PharmacyInventoryService';

import { StockMovementService } from '../services/StockMovementService';
import { InventorySearchLimiter } from '../services/inventory-search';

const router = Router();
const searchLimiter = new InventorySearchLimiter();
const service = new PharmacyInventoryService();
const stockService = new StockMovementService();
const actor = (req: AuthRequest) => {
  if (!req.user) throw new AppError(401, 'Authentication required');
  return req.user;
};

router.get('/catalog/search', authenticateJWT, requireRole('ADMIN', 'PHARMACIST'),
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = InventoryCatalogSearchSchema.safeParse(req.query);
      if (!parsed.success) throw new AppError(400, 'Invalid catalog search');
      const user = actor(req);
      const retryAfter = searchLimiter.consume(user.id);
      res.setHeader('Cache-Control', 'no-store');
      if (retryAfter) {
        res.setHeader('Retry-After', String(retryAfter));
        throw new AppError(429, 'Too many catalog searches', undefined, 'INVENTORY_SEARCH_RATE_LIMIT');
      }
      res.json(await service.searchAvailableCatalog(user, parsed.data));
    } catch (error) { next(error); }
  });

router.get('/catalog', authenticateJWT, requireRole('ADMIN', 'PHARMACIST'),
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      if (req.query.search !== undefined && typeof req.query.search !== 'string') throw new AppError(400, 'Invalid search');
      res.json(await service.catalog(req.query.search as string | undefined));
    } catch (error) { next(error); }
  });

router.get('/page', authenticateJWT, requireRole('ADMIN', 'PHARMACIST'),
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = InventoryPageSchema.safeParse(req.query);
      if (!parsed.success) throw new AppError(400, 'Invalid inventory filters');
      res.setHeader('Cache-Control', 'no-store');
      res.json(await service.findPage(actor(req), parsed.data));
    } catch (error) { next(error); }
  });

router.get('/movements', authenticateJWT, requireRole('ADMIN','PHARMACIST'),
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = StockMovementPageSchema.safeParse(req.query);
      if (!parsed.success) throw new AppError(400,'Invalid movement filters');
      res.setHeader('Cache-Control','no-store');
      res.json(await stockService.findPage(actor(req),parsed.data));
    } catch(error) { next(error); }
  });

router.post('/:id/stock', authenticateJWT, requireRole('ADMIN','PHARMACIST'), validate(StockChangeSchema),
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try { res.json(await stockService.change(req.params.id,req.body,actor(req))); } catch(error) { next(error); }
  });

router.get('/', authenticateJWT, requireRole('ADMIN', 'PHARMACIST'),
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      if (req.query.pharmacyId !== undefined && typeof req.query.pharmacyId !== 'string') throw new AppError(400, 'Invalid pharmacyId');
      res.json(await service.list(actor(req), req.query.pharmacyId as string | undefined));
    } catch (error) { next(error); }
  });

router.post('/', authenticateJWT, requireRole('ADMIN', 'PHARMACIST'), validate(AddInventorySchema),
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try { res.status(201).json(await service.add(req.body, actor(req))); } catch (error) { next(error); }
  });

router.patch('/:id', authenticateJWT, requireRole('ADMIN', 'PHARMACIST'), validate(UpdateInventorySchema),
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try { res.json(await service.update(req.params.id, req.body, actor(req))); } catch (error) { next(error); }
  });

router.delete('/:id', authenticateJWT, requireRole('ADMIN', 'PHARMACIST'),
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try { res.json(await service.deactivate(req.params.id, actor(req))); } catch (error) { next(error); }
  });

export default router;

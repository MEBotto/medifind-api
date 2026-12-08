import { Router, Response, NextFunction } from 'express';
import { authenticateJWT, requireRole, AuthRequest } from '@/middleware/auth.middleware';
import { validate } from '@/middleware/validation.middleware';
import { AppError } from '@/middleware/error.middleware';
import { CatalogRequestStatus } from '../models/CatalogRequest';
import { CreateCatalogRequestSchema, ReviewCatalogRequestSchema, CatalogRequestPageSchema, CatalogReferenceSearchSchema } from '../dtos/catalog-request.dto';
import { CatalogRequestsService } from '../services/CatalogRequestsService';

import { presentCatalogRequest } from '../services/catalog-request-presentation';
import { InventorySearchLimiter } from '../services/inventory-search';

import { SuggestionQuerySchema } from '../services/catalog-suggestion-score';
import { catalogSuggestions } from '../services/catalog-suggestions';

const router = Router();
const limiter = new InventorySearchLimiter();
const service = new CatalogRequestsService();

router.post('/', authenticateJWT, requireRole('PHARMACIST'), validate(CreateCatalogRequestSchema),
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      if (!req.user) throw new AppError(401, 'Authentication required');
      res.status(201).json(presentCatalogRequest(await service.create(req.body, req.user)));
    } catch (error) { next(error); }
  });

router.get('/page', authenticateJWT, requireRole('ADMIN', 'PHARMACIST'),
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      if (!req.user) throw new AppError(401, 'Authentication required');
      const parsed = CatalogRequestPageSchema.safeParse(req.query);
      if (!parsed.success) throw new AppError(400, 'Invalid request filters');
      res.setHeader('Cache-Control', 'no-store');
      res.json(await service.findPage(req.user, parsed.data));
    } catch (error) { next(error); }
  });

router.get('/suggestions', authenticateJWT, requireRole('ADMIN', 'PHARMACIST'),
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      if (!req.user) throw new AppError(401, 'Authentication required');
      if (req.user.role === 'PHARMACIST' && !req.user.pharmacyId) throw new AppError(403, 'Pharmacy access required');
      const parsed = SuggestionQuerySchema.safeParse(req.query);
      if (!parsed.success) throw new AppError(400, 'Invalid suggestion parameters');
      const retry = limiter.consume(req.user.id);
      if (retry) {
        res.setHeader('Retry-After', String(retry));
        throw new AppError(429, 'Too many searches');
      }
      res.setHeader('Cache-Control', 'no-store');
      res.json(await catalogSuggestions(parsed.data));
    } catch (error) { next(error); }
  });

router.get('/references/search', authenticateJWT, requireRole('PHARMACIST', 'ADMIN'),
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      if (!req.user) throw new AppError(401, 'Authentication required');
      const parsed = CatalogReferenceSearchSchema.safeParse(req.query);
      if (!parsed.success) throw new AppError(400, 'Invalid reference search');
      const retry = limiter.consume(req.user.id);
      if (retry) {
        res.setHeader('Retry-After', String(retry));
        throw new AppError(429, 'Too many searches');
      }
      res.setHeader('Cache-Control', 'no-store');
      res.json(await service.searchReferences(req.user, parsed.data));
    } catch (error) { next(error); }
  });

router.get('/', authenticateJWT, requireRole('ADMIN', 'PHARMACIST'),
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      if (!req.user) throw new AppError(401, 'Authentication required');
      const rawStatus = req.query.status;
      if (rawStatus !== undefined && (typeof rawStatus !== 'string' ||
          !Object.values(CatalogRequestStatus).includes(rawStatus as CatalogRequestStatus))) {
        throw new AppError(400, 'Invalid status');
      }
      res.setHeader('Cache-Control', 'no-store');
      res.json((await service.list(req.user, rawStatus as CatalogRequestStatus | undefined)).map(presentCatalogRequest));
    } catch (error) { next(error); }
  });

router.patch('/:id/review', authenticateJWT, requireRole('ADMIN'), validate(ReviewCatalogRequestSchema),
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      if (!req.user) throw new AppError(401, 'Authentication required');
      res.json(presentCatalogRequest(await service.review(req.params.id, req.body, req.user)));
    } catch (error) { next(error); }
  });

export default router;

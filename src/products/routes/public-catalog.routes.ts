import { Router, Request, Response, NextFunction } from 'express';
import { AppError } from '@/middleware/error.middleware';
import { PublicCatalogQuerySchema, PublicProductIdSchema, ProductPharmaciesQuerySchema, PublicListingsQuerySchema, PublicCatalogFiltersQuerySchema } from '../dtos/public-catalog.dto';
import { PublicCatalogService } from '../services/PublicCatalogService';

const router = Router();
const service = new PublicCatalogService();

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = PublicCatalogQuerySchema.safeParse(req.query);
    if (!parsed.success) throw new AppError(400, 'Invalid search parameters');
    res.json(await service.search(parsed.data));
  } catch (error) { next(error); }
});


router.get('/filters', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = PublicCatalogFiltersQuerySchema.safeParse(req.query);
    if (!parsed.success) throw new AppError(400, 'Invalid catalog filter parameters');
    res.json(await service.filters(parsed.data.pharmacyId));
  } catch (error) { next(error); }
});

router.get('/listings', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = PublicListingsQuerySchema.safeParse(req.query);
    if (!parsed.success) throw new AppError(400, 'Invalid listing search parameters');
    res.json(await service.listings(parsed.data));
  } catch (error) { next(error); }
});

router.get('/:productId/pharmacies/:pharmacyId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const product = PublicProductIdSchema.safeParse(req.params.productId);
    const pharmacy = PublicProductIdSchema.safeParse(req.params.pharmacyId);
    if (!product.success || !pharmacy.success) throw new AppError(400, 'Invalid product or pharmacy id');
    res.json(await service.pharmacyListingDetail(product.data, pharmacy.data));
  } catch (error) { next(error); }
});

router.get('/:productId/pharmacies', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = PublicProductIdSchema.safeParse(req.params.productId);
    if (!parsed.success) throw new AppError(400, 'Invalid product id');
    const filters = ProductPharmaciesQuerySchema.safeParse(req.query);
    if (!filters.success) throw new AppError(400, 'Invalid pharmacy search parameters');
    res.json(await service.pharmacies(parsed.data, filters.data));
  } catch (error) { next(error); }
});

router.get('/listings/:listingId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = PublicProductIdSchema.safeParse(req.params.listingId);
    if (!parsed.success) throw new AppError(400, 'Invalid listing id');
    res.json(await service.listingDetail(parsed.data));
  } catch (error) { next(error); }
});

router.get('/:productId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = PublicProductIdSchema.safeParse(req.params.productId);
    if (!parsed.success) throw new AppError(400, 'Invalid product id');
    res.json(await service.detail(parsed.data));
  } catch (error) { next(error); }
});

export default router;

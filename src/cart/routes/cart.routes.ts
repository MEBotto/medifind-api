import { Router } from 'express';
import { authenticateJWT, AuthRequest } from '@/middleware/auth.middleware';
import { AppError } from '@/middleware/error.middleware';
import { sendSuccess } from '@/utils/api.utils';
import { CartListingIdSchema, CartQuantitySchema, CartMergeSchema } from '../dtos/cart.dto';
import CartService from '../services/CartService';

const router = Router();
const service = new CartService();

router.use(authenticateJWT);
router.use((req: AuthRequest, _res, next) => {
  if (!req.user) return next(new AppError(401, 'Authentication required'));
  if (req.user.role !== 'CUSTOMER') return next(new AppError(403, 'Only customer accounts can use the cart'));
  next();
});

router.get('/', async (req: AuthRequest, res, next) => {
  try { sendSuccess(res, await service.get(req.user!.id)); }
  catch (error) { next(error); }
});

router.post('/merge', async (req: AuthRequest, res, next) => {
  try {
    const key = CartListingIdSchema.safeParse(req.get('Idempotency-Key'));
    const body = CartMergeSchema.safeParse(req.body);
    if (!key.success || !body.success) throw new AppError(400, 'Invalid cart merge');
    sendSuccess(res, await service.merge(req.user!.id, key.data, body.data));
  } catch (error) { next(error); }
});

router.post('/items/:listingId/increment', async (req: AuthRequest, res, next) => {
  try {
    const id = CartListingIdSchema.safeParse(req.params.listingId);
    const key = CartListingIdSchema.safeParse(req.get('Idempotency-Key'));
    const body = CartQuantitySchema.safeParse(req.body);
    if (!id.success || !key.success || !body.success) throw new AppError(400, 'Invalid cart increment');
    sendSuccess(res, await service.increment(req.user!.id, id.data, body.data.quantity, key.data));
  } catch (error) { next(error); }
});

router.put('/items/:listingId', async (req: AuthRequest, res, next) => {
  try {
    const id = CartListingIdSchema.safeParse(req.params.listingId);
    const body = CartQuantitySchema.safeParse(req.body);
    if (!id.success || !body.success) throw new AppError(400, 'Invalid cart item');
    sendSuccess(res, await service.setQuantity(req.user!.id, id.data, body.data.quantity));
  } catch (error) { next(error); }
});

router.delete('/items/:listingId', async (req: AuthRequest, res, next) => {
  try {
    const id = CartListingIdSchema.safeParse(req.params.listingId);
    if (!id.success) throw new AppError(400, 'Invalid listing ID');
    sendSuccess(res, await service.remove(req.user!.id, id.data));
  } catch (error) { next(error); }
});

router.delete('/', async (req: AuthRequest, res, next) => {
  try { sendSuccess(res, await service.clear(req.user!.id)); }
  catch (error) { next(error); }
});

export default router;

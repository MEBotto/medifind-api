import express, { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { authenticateJWT, AuthRequest, requireRole, requirePharmacyAccess } from '@/middleware/auth.middleware';
import { AppError } from '@/middleware/error.middleware';
import { MediaService } from '../services/MediaService';
import { CatalogMediaService } from '../services/CatalogMediaService';
import { IMAGE_PRESETS, ImageCategory } from '../config/image-presets';

const router = Router();
const service = new CatalogMediaService();
const types = ['image/jpeg', 'image/png', 'image/webp', 'application/octet-stream'];
function binary(category: ImageCategory) {
  const parse = express.raw({ type: types, limit: IMAGE_PRESETS[category].maxBytes, inflate: false });
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.is(types)) { next(new AppError(415, 'Unsupported image content type')); return; }
    parse(req, res, (error?: { status?: number }) => next(error ? new AppError(error.status === 413 ? 413 : 400, 'Invalid image request') : undefined));
  };
}
function id(value: string) {
  const parsed = z.uuid().safeParse(value);
  if (!parsed.success) throw new AppError(400, 'Invalid identifier');
  return parsed.data;
}
function actor(req: AuthRequest) {
  if (!req.user) throw new AppError(401, 'Authentication required');
  return req.user;
}
type Handler = (req: AuthRequest, res: Response) => Promise<unknown>;
const handle = (handler: Handler) => async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.setHeader('Cache-Control', 'no-store'); await handler(req, res); } catch (error) { next(error); }
};
const staging = new MediaService();
// Authenticated binary uploads; only a subsequent request transaction can publish them.
router.post('/catalog-requests/images/stage', authenticateJWT, requireRole('PHARMACIST'), binary('product'),
  handle(async (req,res) => {
    const user = actor(req);
    if (!user.pharmacyId) throw new AppError(403, 'Pharmacy access required');
    res.status(201).json({ id: await staging.stage(user.id,req.body,'product') });
  }));
// Review uploads stay staged until the administrator confirms approval.
router.post('/catalog-requests/:id/review-images/stage', authenticateJWT, requireRole('ADMIN'), binary('product'),
  handle(async (req, res) => {
    const user = actor(req);
    await service.gallery('request', id(req.params.id), user);
    res.status(201).json({ id: await staging.stage(user.id, req.body, 'product') });
  }));
for (const owner of ['product', 'request'] as const) {
  const path = owner === 'product' ? '/catalog/:id/images' : '/catalog-requests/:id/images';
  const auth = [authenticateJWT, owner === 'product' ? requireRole('ADMIN') : requireRole('ADMIN', 'PHARMACIST')];
  router.get(path, ...auth, handle(async (req, res) => res.json(await service.gallery(owner, id(req.params.id), actor(req)))));
  router.post(path, ...auth, binary('product'), handle(async (req, res) => res.status(201).json(await service.add(owner, id(req.params.id), actor(req), req.body))));
  router.put(path + '/order', ...auth, handle(async (req, res) => {
    const parsed = z.object({ imageIds: z.array(z.uuid()).max(8) }).strict().safeParse(req.body);
    if (!parsed.success) throw new AppError(400, 'Invalid image order');
    res.json(await service.reorder(owner, id(req.params.id), parsed.data.imageIds, actor(req)));
  }));
  router.put(path + '/:assetId', ...auth, binary('product'), handle(async (req, res) => res.json(await service.replace(owner, id(req.params.id), id(req.params.assetId), actor(req), req.body))));
  router.delete(path + '/:assetId', ...auth, handle(async (req, res) => {
    await service.remove(owner, id(req.params.id), id(req.params.assetId), actor(req)); res.status(204).end();
  }));
}
for (const slot of ['logo', 'cover'] as const) {
  const path = '/pharmacys/:pharmacyId/' + slot;
  router.put(path, authenticateJWT, requirePharmacyAccess, binary(slot === 'logo' ? 'pharmacy-logo' : 'pharmacy-cover'),
    handle(async (req, res) => res.json(await service.setPharmacy(id(req.params.pharmacyId), slot, actor(req), req.body))));
  router.delete(path, authenticateJWT, requirePharmacyAccess,
    handle(async (req, res) => res.json(await service.setPharmacy(id(req.params.pharmacyId), slot, actor(req)))));
}
export default router;

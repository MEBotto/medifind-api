import { Router } from 'express';
import { z } from 'zod';
import { authenticateJWT, AuthRequest, requirePharmacyAccess } from '@/middleware/auth.middleware';
import { sendError, sendSuccess } from '@/utils/api.utils';
import CustomerOrdersRepository from '../repositories/CustomerOrdersRepository';

import CheckoutController from '../controllers/CheckoutController';
import CheckoutService from '../services/CheckoutService';

import CancelOrderService from '../services/CancelOrderService';

import PharmacyOrdersService from '../services/PharmacyOrdersService';
import { OrderState } from '../models/Order';
import { CustomerOrdersQuerySchema } from '../dtos/customer-orders-query.dto';
import { PharmacyOrdersQuerySchema } from '../dtos/pharmacy-orders-query.dto';

const pharmacyOrders = new PharmacyOrdersService();
const cancellation = new CancelOrderService();
const router = Router();
const checkoutController = new CheckoutController(new CheckoutService());
const repository = new CustomerOrdersRepository();

router.use(authenticateJWT);
router.post('/checkout', checkoutController.checkout);

router.get('/me', async (req: AuthRequest, res, next) => {
  try {
    if (!req.user) { sendError(res, 'Authentication required', 401); return; }
    const parsed = CustomerOrdersQuerySchema.safeParse(req.query);
    if (!parsed.success) { sendError(res, 'Invalid order filters', 400); return; }
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await repository.findPage(req.user.id, parsed.data));
  } catch (error) { next(error); }
});

router.get('/me/:id', async (req: AuthRequest, res, next) => {
  try {
    if (!req.user) { sendError(res, 'Authentication required', 401); return; }
    const parsed = z.string().uuid().safeParse(req.params.id);
    if (!parsed.success) { sendError(res, 'Invalid order ID', 400); return; }
    res.setHeader('Cache-Control', 'no-store');
    const order = await repository.findById(req.user.id, parsed.data);
    if (!order) { sendError(res, 'Order not found', 404); return; }
    sendSuccess(res, order);
  } catch (error) { next(error); }
});

router.post('/me/:id/cancel', async (req: AuthRequest, res, next) => {
  try {
    if (!req.user) { sendError(res, 'Authentication required', 401); return; }
    const id = z.string().uuid().safeParse(req.params.id);
    const body = z.object({ reason: z.string().trim().min(1).max(500) }).strict().safeParse(req.body);
    if (!id.success || !body.success) { sendError(res, 'Invalid cancellation', 400); return; }
    const result = await cancellation.cancel(req.user.id, id.data, body.data.reason);
    sendSuccess(res, result);
  } catch (error) { next(error); }
});

const pharmacyParams = z.object({ pharmacyId: z.string().uuid() });
const pharmacyOrderParams = pharmacyParams.extend({ id: z.string().uuid() });

router.get('/pharmacy/:pharmacyId', requirePharmacyAccess, async (req, res, next) => {
  try {
    const params = pharmacyParams.safeParse(req.params);
    const query = PharmacyOrdersQuerySchema.safeParse(req.query);
    if (!params.success || !query.success) { sendError(res, 'Invalid order filters', 400); return; }
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await pharmacyOrders.findPage(params.data.pharmacyId, query.data));
  } catch (error) { next(error); }
});

router.get('/pharmacy/:pharmacyId/:id', requirePharmacyAccess, async (req, res, next) => {
  try {
    const params = pharmacyOrderParams.safeParse(req.params);
    if (!params.success) { sendError(res, 'Invalid order ID', 400); return; }
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await pharmacyOrders.detail(params.data.pharmacyId, params.data.id));
  } catch (error) { next(error); }
});

router.patch('/pharmacy/:pharmacyId/:id/state', requirePharmacyAccess, async (req: AuthRequest, res, next) => {
  try {
    const params = pharmacyOrderParams.safeParse(req.params);
    const body = z.object({ state: z.enum(['preparing', 'ready', 'delivered']) }).strict().safeParse(req.body);
    if (!params.success || !body.success) { sendError(res, 'Invalid order transition', 400); return; }
    sendSuccess(res, await pharmacyOrders.transition(params.data.pharmacyId, params.data.id, body.data.state as OrderState, req.user?.id));
  } catch (error) { next(error); }
});

router.post('/pharmacy/:pharmacyId/:id/cancel', requirePharmacyAccess, async (req: AuthRequest, res, next) => {
  try {
    if (!req.user) { sendError(res, 'Authentication required', 401); return; }
    const params = pharmacyOrderParams.safeParse(req.params);
    const body = z.object({ reason: z.string().trim().min(1).max(500) }).strict().safeParse(req.body);
    if (!params.success || !body.success) { sendError(res, 'Invalid cancellation', 400); return; }
    sendSuccess(res, await cancellation.cancelForPharmacy(req.user.id, params.data.pharmacyId, params.data.id, body.data.reason));
  } catch (error) { next(error); }
});

// Legacy unrestricted CRUD remains disabled.
router.use((_req, res) => {
  sendError(res, 'Operaciones de pedidos temporalmente no disponibles', 503);
});

export default router;

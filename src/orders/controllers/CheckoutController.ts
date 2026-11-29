import { Response, NextFunction } from 'express';
import { z } from 'zod';
import { AuthRequest } from '@/middleware/auth.middleware';
import { sendCreated, sendError } from '@/utils/api.utils';
import { CheckoutSchema } from '../dtos/checkout.dto';
import CheckoutService from '../services/CheckoutService';

export default class CheckoutController {
  constructor(private readonly service: CheckoutService) {}

  checkout = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) { sendError(res, 'Authentication required', 401); return; }
      const key = z.string().uuid().safeParse(req.get('Idempotency-Key'));
      if (!key.success) { sendError(res, 'Invalid Idempotency-Key', 400); return; }
      const input = CheckoutSchema.safeParse(req.body);
      if (!input.success) { sendError(res, 'Invalid checkout', 400); return; }
      const orders = await this.service.checkout(req.user.id, input.data, key.data);
      sendCreated(res, orders);
    } catch (error) { next(error); }
  };
}

import { Router } from 'express';
import { authenticateJWT } from '@/middleware/auth.middleware';
import { sendError } from '@/utils/api.utils';

const router = Router();

// Legacy unrestricted CRUD is intentionally unavailable until scoped
// reads and transactional writes replace it.
router.use(authenticateJWT);
router.use((_req, res) => {
  sendError(res, 'Operaciones de pedidos temporalmente no disponibles', 503);
});

export default router;

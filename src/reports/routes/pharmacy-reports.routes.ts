import { Router } from 'express';
import { z } from 'zod';
import { authenticateJWT, requirePharmacyAccess } from '@/middleware/auth.middleware';
import { sendError, sendSuccess } from '@/utils/api.utils';
import { PharmacyReportSchema } from '../dtos/pharmacy-report.dto';
import { getPharmacyReport } from '../services/PharmacyReportService';

const router = Router();
router.get('/pharmacy/:pharmacyId', authenticateJWT, requirePharmacyAccess, async (req, res, next) => {
  try {
    const id = z.string().uuid().safeParse(req.params.pharmacyId);
    const query = PharmacyReportSchema.safeParse(req.query);
    if (!id.success || !query.success) { sendError(res, 'Invalid report filters', 400); return; }
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await getPharmacyReport(id.data, query.data));
  } catch (error) { next(error); }
});
export default router;

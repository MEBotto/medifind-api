import { getEffectivePermissions } from '@/roles/services/EffectivePermissionsService';
import { getJwtSecret } from '@/utils/jwt-secret';
import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import AppDataSource from '@/data-source';
import { IsNull, MoreThan } from 'typeorm';
import { RefreshSession } from '@/users/models/RefreshSession';
import { User } from '@/users/models/User';
import { AppError } from './error.middleware';

export interface AuthRequest extends Request {
  user?: { id: string; email: string; role: string | null; pharmacyId: string | null; credentialVersion?: number; sessionId?: string };
}

export const authenticateJWT = async (req: AuthRequest, _res: Response, next: NextFunction): Promise<void> => {
  const match = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? '');
  if (!match) { next(new AppError(401, 'Authorization token is missing or malformed')); return; }
  let decoded: jwt.JwtPayload;
  try {
    const payload = jwt.verify(match[1], getJwtSecret());
    if (typeof payload === 'string' || typeof payload.id !== 'string' || typeof payload.email !== 'string') {
      next(new AppError(401, 'Invalid authentication token')); return;
    }
    decoded = payload;
  } catch {
    next(new AppError(401, 'Invalid or expired authentication token')); return;
  }
  try {
    const user = await AppDataSource.getRepository(User).findOne({
      where: { id: decoded.id }, relations: { role: true, pharmacy: true },
    });
    if (!user || !user.active || user.email !== decoded.email || (decoded.cv ?? 0) !== user.credentialVersion) { next(new AppError(401, 'Account no longer available')); return; }
    // Legacy JWTs without sid are allowed until their original expiry.
    if (decoded.sid !== undefined) {
      if (typeof decoded.sid !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(decoded.sid)) {
        next(new AppError(401, 'Invalid session')); return;
      }
      const active = await AppDataSource.getRepository(RefreshSession).existsBy({
        userId: user.id, familyId: decoded.sid, revokedAt: IsNull(), expiresAt: MoreThan(new Date()),
      });
      if (!active) { next(new AppError(401, 'Session revoked')); return; }
    }
    req.user = {
      id: user.id, email: user.email, role: user.role?.code ?? null,
      pharmacyId: user.pharmacy?.id ?? null, credentialVersion: user.credentialVersion,
      sessionId: decoded.sid,
    };
    next();
  } catch (error) { next(error); }
};

export const requireRole = (...allowedRoles: string[]) =>
  (req: AuthRequest, _res: Response, next: NextFunction): void => {
    if (!req.user) { next(new AppError(401, 'Authentication required')); return; }
    if (!req.user.role || (!allowedRoles.includes(req.user.role) && req.user.role !== 'ADMIN')) {
      next(new AppError(403, 'Insufficient permissions')); return;
    }
    next();
  };

/** Apply to routes with a :pharmacyId parameter; ADMIN may manage any pharmacy. */
export const requirePharmacyAccess = (req: AuthRequest, _res: Response, next: NextFunction): void => {
  if (!req.user) { next(new AppError(401, 'Authentication required')); return; }
  if (req.user.role === 'ADMIN') { next(); return; }
  if (req.user.role !== 'PHARMACIST' || !req.user.pharmacyId ||
      req.user.pharmacyId !== req.params.pharmacyId) {
    next(new AppError(403, 'Pharmacy access denied')); return;
  }
  next();
};

export const requirePermission = (...codes: string[]) =>
  async (req: AuthRequest, _res: Response, next: NextFunction): Promise<void> => {
    if (!req.user) { next(new AppError(401, 'Authentication required')); return; }
    try {
      const permissions = await getEffectivePermissions(req.user.id);
      if (!codes.every(code => permissions.includes(code))) {
        next(new AppError(403, 'Insufficient permissions')); return;
      }
      next();
    } catch (error) { next(error); }
  };

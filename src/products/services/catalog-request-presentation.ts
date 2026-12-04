import { CatalogRequest } from '../models/CatalogRequest';

// Never serialize the User relation (contains password hash and credential metadata).
export function presentCatalogRequest(request: CatalogRequest) {
  return {
    id: request.id, type: request.type, status: request.status, payload: request.payload,
    createdAt: request.createdAt, reviewedAt: request.reviewedAt ?? null,
    rejectionReason: request.rejectionReason ?? null,
    ...(request.pharmacy ? { pharmacy: { id: request.pharmacy.id, name: request.pharmacy.name } } : {}),
    ...(request.parentRequest ? { parentRequest: { id: request.parentRequest.id, status: request.parentRequest.status } } : {}),
  };
}

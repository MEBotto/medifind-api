import { AppError } from '@/middleware/error.middleware';

const attempts = new Map<string, { count: number; expires: number }>();
let active = 0;
let nextPrune = 0;
export async function withUploadLimit<T>(actorId: string, task: () => Promise<T>): Promise<T> {
  const now = Date.now();
  if (now >= nextPrune) {
    for (const [id, entry] of attempts) if (entry.expires <= now) attempts.delete(id);
    nextPrune = now + 60000;
  }
  let entry = attempts.get(actorId);
  if (!entry || entry.expires <= now) {
    if (attempts.size >= 10000 && !entry) throw new AppError(429, 'Upload rate limit exceeded');
    entry = { count: 0, expires: now + 60000 }; attempts.set(actorId, entry);
  }
  if (entry.count >= 30 || active >= 4) throw new AppError(429, 'Upload rate limit exceeded');
  entry.count++; active++;
  try { return await task(); } finally { active--; }
}

import { MediaService } from './MediaService';
import { logger } from '@/utils/logger';

export function startMediaCleanup(): () => Promise<void> {
  const minutes = Number(process.env.MEDIA_CLEANUP_INTERVAL_MINUTES ?? '60');
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > 10080) throw new Error('Invalid MEDIA_CLEANUP_INTERVAL_MINUTES');
  if (minutes === 0) return async () => {};
  let running: Promise<void> | undefined;
  const timer = setInterval(() => {
    if (running) return;
    running = new MediaService().cleanupPending()
      .then(removed => { if (removed) logger.info('Removed media assets: ' + removed); })
      .catch(error => { logger.error('Scheduled media cleanup failed:', error); })
      .finally(() => { running = undefined; });
  }, minutes * 60000);
  timer.unref();
  return async () => { clearInterval(timer); await running; };
}

import AppDataSource from '@/data-source';
import { MediaService } from '@/media/services/MediaService';

async function main() {
  await AppDataSource.initialize();
  try {
    const removed = await new MediaService().cleanupPending();
    console.log('Removed media assets: ' + removed);
  } finally {
    await AppDataSource.destroy();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });

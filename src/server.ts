import { startMediaCleanup } from '@/media/services/MediaCleanupScheduler';
import { getJwtSecret } from '@/utils/jwt-secret';
import 'dotenv/config';
import 'reflect-metadata';
import app from './app';
import AppDataSource, { initializeDatabase } from '@/data-source';
import { logger } from '@/utils/logger';
import { Server } from 'http';
import { startNotificationStream, stopNotificationStream } from '@/notifications/realtime/notification-stream';

const PORT = process.env.PORT || 3000;

let server: Server;
let stopMediaCleanup: (() => Promise<void>) | undefined;

// Inicialización de la base de datos y servidor
const startServer = async () => {
  try {
    getJwtSecret();
    await initializeDatabase();
    await startNotificationStream();
    stopMediaCleanup = startMediaCleanup();

    server = app.listen(PORT, () => {
      logger.info(`Servidor corriendo en el puerto ${PORT}`);
    });
  } catch (error) {
    logger.error('Error al iniciar el servidor:', error);
    process.exit(1);
  }
};

// Manejador de señales para cierre graceful
const gracefulShutdown = async () => {
  logger.info('Recibida señal de cierre. Cerrando servidor...');

  if (server) {
    // End long-lived SSE responses before waiting for HTTP connections to drain.
    const stopping = stopNotificationStream();
    server.close(() => {
      logger.info('Servidor HTTP cerrado');
      Promise.all([stopping, stopMediaCleanup?.()])
        .then(() => AppDataSource.destroy())
        .then(() => {
          logger.info('Conexión a la base de datos cerrada');
          process.exit(0);
        })
        .catch((error: Error) => {
          logger.error('Error al cerrar la conexión a la base de datos:', error);
          process.exit(1);
        });
    });
  }
};

// Manejadores de señales
process.on('SIGTERM', gracefulShutdown);
process.on('SIGINT', gracefulShutdown);

startServer();

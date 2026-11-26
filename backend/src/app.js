import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { env, isProd } from './config/env.js';
import { PUBLIC_DIR } from './services/storageService.js';
import { requestLogger } from './middlewares/requestLogger.js';
import { generalLimiter } from './middlewares/rateLimiters.js';
import { notFound, errorHandler } from './middlewares/errorHandler.js';
import routes from './routes/index.js';

export function createApp() {
  const app = express();

  if (isProd) app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // Images are loaded cross-origin by the Next.js app.
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cors({ origin: env.CLIENT_URL, credentials: true }));
  app.use(requestLogger);
  app.use(generalLimiter);
  // Webhooks need the exact raw bytes to verify the provider's signature.
  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        if (req.originalUrl.startsWith('/api/v1/webhooks/')) req.rawBody = buf;
      },
    }),
  );
  app.use(cookieParser());

  app.use('/uploads', express.static(PUBLIC_DIR, { maxAge: '7d', index: false }));
  app.use('/api/v1', routes);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}

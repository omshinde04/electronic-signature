import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { env } from './config/env.js';
import healthRoutes from './routes/healthRoutes.js';
import authRoutes from './routes/authRoutes.js';
import orgRoutes from './routes/orgRoutes.js';
import templateRoutes from './routes/templateRoutes.js';
import documentRoutes from './routes/documentRoutes.js';
import downloadRoutes from './routes/downloadRoutes.js';
import signingRoutes from './routes/signingRoutes.js';
import dashboardRoutes from './routes/dashboardRoutes.js';
import billingRoutes from './routes/billingRoutes.js';
import billingWebhookRoutes from './routes/billingWebhookRoutes.js';
import developerRoutes from './routes/developerRoutes.js';
import v1Routes from './routes/v1Routes.js';
import esignRoutes from './routes/esignRoutes.js';
import esignWebhookRoutes from './routes/esignWebhookRoutes.js';
import { notFoundHandler } from './middleware/notFound.js';
import { errorHandler } from './middleware/errorHandler.js';

/**
 * Builds and configures the Express modular monolith application.
 * Kept separate from server.js so Supertest can test routes without binding a port.
 */
export function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || env.corsOriginsList.includes(origin)) {
          return callback(null, true);
        }
        return callback(new Error(`Origin ${origin} blocked by CORS policy`));
      },
      credentials: true,
    })
  );

  app.use(cookieParser());

  // Provider webhooks require unparsed raw body bytes before express.json()
  app.use('/api/webhooks/billing', billingWebhookRoutes);
  app.use('/api/webhooks/esign', esignWebhookRoutes);

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));

  app.use(healthRoutes);
  app.use('/api/auth', authRoutes);
  app.use('/api/org', orgRoutes);
  app.use('/api/templates', templateRoutes);
  app.use('/api/documents', documentRoutes);
  app.use('/api/downloads', downloadRoutes);
  app.use('/api/signing', signingRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/billing', billingRoutes);
  app.use('/api/developers', developerRoutes);
  app.use('/api/v1', v1Routes);
  app.use('/api/esign', esignRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

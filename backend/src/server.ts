import cors from 'cors';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config/env.js';
import { connectMongo } from './db/mongo.js';
import { attachAuthContext } from './auth/auth-context.js';
import { airtableAuthRouter } from './auth/airtable-oauth.routes.js';
import { syncRouter } from './sync/sync.routes.js';

async function bootstrap(): Promise<void> {
  await connectMongo();

  const app = express();
  app.use(helmet());
  app.use(cors({ origin: env.FRONTEND_URL, credentials: true }));
  app.use(express.json());
  app.use(cookieParser());
  app.use(morgan('dev'));

  app.get('/health', (_req, res) => {
    res.json({ ok: true, service: 'playwright-airtable-backend' });
  });

  app.use('/api', attachAuthContext);
  app.use('/api/auth/airtable', airtableAuthRouter);
  app.use('/api/sync', syncRouter);

  app.listen(env.PORT, () => {
    console.log(`Backend listening on http://localhost:${env.PORT}`);
  });
}

bootstrap().catch(error => {
  console.error(error);
  process.exit(1);
});

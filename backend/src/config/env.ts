import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const moduleDir = path.dirname(fileURLToPath(import.meta.url));
const envCandidates = [
  path.resolve(process.cwd(), '.env'),
  path.resolve(process.cwd(), 'backend/.env'),
  path.resolve(moduleDir, '../../.env'),
];

const envPath = envCandidates.find(candidate => fs.existsSync(candidate));
dotenv.config(envPath ? { path: envPath } : undefined);

const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().default(4000),
  FRONTEND_URL: z.string().url().default('http://localhost:4200'),
  MONGODB_URI: z.string().min(1),
  AIRTABLE_CLIENT_ID: z.string().min(1),
  AIRTABLE_CLIENT_SECRET: z.string().min(1),
  AIRTABLE_REDIRECT_URI: z.string().url(),
  AIRTABLE_SCOPES: z.string().default('data.records:read schema.bases:read'),
  AIRTABLE_TOKEN_ENCRYPTION_KEY: z.string().min(32),
  AIRTABLE_SECRET_SOCKET_ID: z.string().optional(),
  AIRTABLE_BROWSER_HEADLESS: z
    .enum(['true', 'false'])
    .default('true')
    .transform(value => value === 'true'),
  AIRTABLE_BROWSER_TIMEOUT_MS: z.coerce.number().default(60000),
  REVISION_SYNC_MAX_RECORDS: z.coerce.number().default(500),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  // Fail fast so OAuth/API calls don't run with partial configuration.
  throw new Error(`Invalid environment configuration: ${parsed.error.message}`);
}

export const env = parsed.data;

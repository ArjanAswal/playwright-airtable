import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().default(4000),
  FRONTEND_URL: z.string().url().default('http://localhost:4200'),
  MONGODB_URI: z.string().min(1),
  AUTH_JWT_SECRET: z.string().min(32),
  AUTH_ALLOW_DEV_FALLBACK: z.coerce.boolean().default(false),
  AUTH_DEFAULT_USER_ID: z.string().min(1).default('demo-user'),
  AIRTABLE_CLIENT_ID: z.string().min(1),
  AIRTABLE_CLIENT_SECRET: z.string().min(1),
  AIRTABLE_REDIRECT_URI: z.string().url(),
  AIRTABLE_SCOPES: z.string().default('data.records:read schema.bases:read'),
  AIRTABLE_TOKEN_ENCRYPTION_KEY: z.string().min(32),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  // Fail fast so OAuth/API calls don't run with partial configuration.
  throw new Error(`Invalid environment configuration: ${parsed.error.message}`);
}

export const env = parsed.data;

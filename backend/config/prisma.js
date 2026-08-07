// config/prisma.js
import { PrismaClient } from '@prisma/client';
import { PrismaNeon } from '@prisma/adapter-neon';
import { neonConfig } from '@neondatabase/serverless';
import ws from 'ws';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

// Fallback: load .env manually in case --env-file wasn't used.
// Resolve relative to this file, not process.cwd(), so the server works
// no matter which directory it is started from.
const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

// Required for Node.js environments
neonConfig.webSocketConstructor = ws;

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error(
    'DATABASE_URL is not set. Add it to your .env file and restart the server.'
  );
}

// adapter-neon v7 takes a PoolConfig and creates the Pool internally.
// Passing a Pool instance here makes it call `new Pool(pool)`, which finds no
// top-level connectionString and silently falls back to libpq defaults.
const adapter = new PrismaNeon({ connectionString });

export const prisma = new PrismaClient({ adapter });
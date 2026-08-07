// config/prisma.js
import { PrismaClient } from '@prisma/client';
import { PrismaNeon } from '@prisma/adapter-neon';
import { Pool, neonConfig } from '@neondatabase/serverless';
import dotenv from 'dotenv';
import ws from 'ws';

dotenv.config();

const connectionString = process.env.DATABASE_URL; // The Pooled URL

if (!connectionString) {
   console.error("DATABASE_URL is missing!");
}

// Required for Node.js environments
neonConfig.webSocketConstructor = ws;

const pool = new Pool({ connectionString });
const adapter = new PrismaNeon(pool);

// In Prisma 7, you MUST pass the adapter here
export const prisma = new PrismaClient({ adapter });
import {drizzle} from 'drizzle-orm/node-postgres';
import {Pool} from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const createPool = () => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool({
      host: process.env['SQL_HOST'],
      user: process.env['SQL_USER'],
      password: process.env['SQL_PASSWORD'],
      database: process.env['SQL_DB_NAME'],
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 15000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10000,
    });

    global._postgresPool.on('error', (err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      const code = (err as {code?: string})?.code;
      // Les fermetures de connexion inactive par Cloud SQL ou le scale-to-zero sont normales dans pg.Pool
      if (
        msg.includes('Connection terminated unexpectedly') ||
        code === 'ECONNRESET' ||
        code === '57P01' ||
        code === 'EPIPE'
      ) {
        console.warn('Postgres pool client inactif fermé (reconnexion automatique à la prochaine requête):', msg);
        return;
      }
      console.error('Unexpected error on active SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

const pool = createPool();
export const db = drizzle(pool, {schema});

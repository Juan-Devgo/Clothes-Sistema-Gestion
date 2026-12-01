import { loadEnv } from '@/config/env';
import { openDatabase } from './database';
import { migrate } from './migrator';

const env = loadEnv();
const db = openDatabase(env.DATABASE_PATH);
const applied = migrate(db);

console.log(
  applied.length > 0
    ? `Migraciones aplicadas: ${applied.join(', ')}`
    : 'La base ya estaba al día.',
);

db.close();

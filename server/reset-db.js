import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config();
const sqlitePath = path.resolve(process.cwd(), process.env.SQLITE_PATH || './data/bsm_hris.db');
for (const ext of ['', '-wal', '-shm']) {
  const f = sqlitePath + ext;
  if (fs.existsSync(f)) fs.unlinkSync(f);
}
await import('./db.js');
console.log('Database berhasil di-reset dan di-seed ulang:', sqlitePath);

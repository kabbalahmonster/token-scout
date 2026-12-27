import Database from 'better-sqlite3';
import { constants, zstdCompressSync, zstdDecompressSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';

// Only superseded studies. Never touch the live latest record or market samples.
export function compact(db, seconds = 210) {
  if (db.pragma('auto_vacuum', {simple:true}) !== 2) throw Error('incremental vacuum required');
  db.pragma('busy_timeout=4000');
  db.pragma('wal_autocheckpoint=512');
  db.pragma('temp_store=MEMORY');
  const end = Date.now() + seconds * 1000;
  db.exec('CREATE TABLE IF NOT EXISTS study_compaction (id INTEGER PRIMARY KEY, through_id INTEGER NOT NULL)');
  const cursor = db.prepare('SELECT through_id FROM study_compaction WHERE id=1').get()?.through_id ?? 0;
  // Each new insertion makes its predecessor eligible. Include out-of-order imports.
  const ids = db.prepare(`WITH ordered AS (
    SELECT id, lead(id) OVER (PARTITION BY chain_id,token_address ORDER BY generated_at,id) AS successor
    FROM swing_studies INDEXED BY idx_swing_studies_retention
  ) SELECT id,successor FROM ordered WHERE successor IS NOT NULL AND max(id,successor)>?
    ORDER BY max(id,successor), id`).all(cursor);
  const read = db.prepare('SELECT result_json FROM swing_studies WHERE id=?');
  const write = db.prepare(`UPDATE swing_studies AS s SET result_json=? WHERE id=? AND result_json=?
    AND EXISTS (SELECT 1 FROM swing_studies n WHERE n.chain_id=s.chain_id AND n.token_address=s.token_address
    AND n.generated_at>s.generated_at)`);
  const save = db.prepare('INSERT OR REPLACE INTO study_compaction VALUES(1,?)');
  const pause = new Int32Array(new SharedArrayBuffer(4));
  let done=0, changed=0;
  const commit = db.transaction((batch, mark) => {
    for (const args of batch) changed += write.run(...args).changes;
    save.run(mark);
  });
  const recycle = () => {
    if (db.pragma('freelist_count',{simple:true})>0) db.pragma('incremental_vacuum(512)');
    db.pragma('wal_checkpoint(PASSIVE)');
  };
  recycle();
  while (done < ids.length && Date.now()<end) {
    const batch=[];
    let bytes=0, mark=cursor;
    do {
      const {id,successor}=ids[done++];
      mark=Math.max(id,successor);
      const raw=read.get(id)?.result_json;
      if (!raw || raw.length<1024 || raw.startsWith('{"_zstd1":')) continue;
      const packed=JSON.stringify({_zstd1:zstdCompressSync(raw,{params:{[constants.ZSTD_c_compressionLevel]:1}}).toString('base64')});
      if (packed.length>=raw.length) continue;
      if (zstdDecompressSync(Buffer.from(JSON.parse(packed)._zstd1,'base64')).toString()!==raw) throw Error('round trip failed');
      batch.push([packed,id,raw]);
      bytes+=Buffer.byteLength(raw);
    } while (done<ids.length && (bytes<1000000 || Math.max(ids[done].id,ids[done].successor)===mark));
    commit.immediate(batch,mark);
    // Yield to queued writers between short maintenance transactions.
    Atomics.wait(pause, 0, 0, 8);
    if (db.pragma('freelist_count',{simple:true})>=1024) recycle();
  }
  while (Date.now()<end && db.pragma('freelist_count',{simple:true})>0) {
    recycle();
    Atomics.wait(pause, 0, 0, 8);
  }
  return {changed,done,pending:ids.length-done};
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  if (process.argv[2]!=='--apply') throw Error('requires --apply');
  const db=new Database(process.env.DATABASE_PATH,{fileMustExist:true});
  try { console.log(compact(db)); } finally { db.close(); }
}

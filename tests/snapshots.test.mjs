import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {runtime} from './runtime.mjs';
let r;
before(async()=>r=await runtime());after(async()=>await r?.close());
const sha=b=>createHash('sha256').update(b).digest('hex');
test('snapshot archive exports exact bytes only to its verified owner',async()=>{
  const bytes=Buffer.from(JSON.stringify({message:'Arquivo íntegro 🌸',books:[1,2,3]})),parts=[bytes.subarray(0,12),bytes.subarray(12)],bucket=await r.mf.getR2Bucket('FILES');
  const manifests=[];
  for(let i=0;i<parts.length;i++){const key='archive/part-00'+i;await bucket.put(key,parts[i]);manifests.push({key,bytes:parts[i].length,sha256:sha(parts[i])});}
  await bucket.put('archive/manifest.json',JSON.stringify({version:1,sha256:sha(bytes),bytes:bytes.length,parts:manifests}));
  await r.insert('snapshot_archives',{source_table:'entrel_user_snapshot_v260',source_primary_key:'original-id',owner_id:'alice',object_key:'archive/manifest.json',sha256:sha(bytes),size_bytes:bytes.length,source_updated_at:'2026-11-01T00:00:00Z',created_at:'2026-11-11T00:00:00Z'});
  const response=await r.api('/api/v1/me/snapshots/v260','alice');assert.equal(response.status,200);assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes);
  assert.equal((await r.api('/api/v1/me/snapshots/v260','bob')).status,404);
  assert.equal((await r.api('/api/v1/me/snapshots/v260','admin')).status,404);
});
test('corrupted snapshot part fails verification before export',async()=>{
  await (await r.mf.getR2Bucket('FILES')).put('archive/part-000','corrupted');
  assert.equal((await r.api('/api/v1/me/snapshots/v260','alice')).status,503);
});
test('library snapshot archive is private to its verified owner and preserves exact bytes',async()=>{
  const bytes=Buffer.from(JSON.stringify({library:[{id:'book-1',title:'Livro 🌿'}],large:true})),bucket=await r.mf.getR2Bucket('FILES');
  const key='library-archive/part-000';await bucket.put(key,bytes);
  await bucket.put('library-archive/manifest.json',JSON.stringify({version:1,sha256:sha(bytes),bytes:bytes.length,parts:[{key,bytes:bytes.length,sha256:sha(bytes)}]}));
  await r.insert('snapshot_archives',{source_table:'entrel_user_library_snapshot_v259',source_primary_key:'alice',owner_id:'alice',object_key:'library-archive/manifest.json',sha256:sha(bytes),size_bytes:bytes.length,source_updated_at:'2026-11-28T00:00:00Z',created_at:'2026-11-28T00:00:00Z'});
  const response=await r.api('/api/v1/me/snapshots/library-v259','alice');assert.equal(response.status,200,await response.clone().text());assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes);
  assert.match(response.headers.get('content-disposition')||'',/entrelinhas-library-snapshot-v259\.json/);
  assert.equal((await r.api('/api/v1/me/snapshots/library-v259','bob')).status,404);
  assert.equal((await r.api('/api/v1/me/snapshots/library-v259','admin')).status,404);
});
test('corrupted library snapshot part fails verification before export',async()=>{
  await (await r.mf.getR2Bucket('FILES')).put('library-archive/part-000','corrupted');
  assert.equal((await r.api('/api/v1/me/snapshots/library-v259','alice')).status,503);
});
test('library snapshot larger than a D1 row is reconstructed from verified R2 parts',async()=>{
  const bytes=Buffer.from(JSON.stringify({payload:'x'.repeat(2_100_000)})),bucket=await r.mf.getR2Bucket('FILES'),parts=[];
  for(let offset=0,index=0;offset<bytes.length;index++){
    const part=bytes.subarray(offset,offset+100_000),key=`large-library/part-${index}`;await bucket.put(key,part);parts.push({key,bytes:part.length,sha256:sha(part)});offset+=part.length;
  }
  await bucket.put('large-library/manifest.json',JSON.stringify({version:1,sha256:sha(bytes),bytes:bytes.length,parts}));
  await r.insert('snapshot_archives',{source_table:'entrel_user_library_snapshot_v259',source_primary_key:'bob-large',owner_id:'bob',object_key:'large-library/manifest.json',sha256:sha(bytes),size_bytes:bytes.length,source_updated_at:'2026-11-28T00:00:00Z',created_at:'2026-11-28T00:00:00Z'});
  const response=await r.api('/api/v1/me/snapshots/library-v259','bob');assert.equal(response.status,200,await response.clone().text());assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes);
});

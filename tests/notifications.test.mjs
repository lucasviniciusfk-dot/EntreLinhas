import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {runtime} from './runtime.mjs';
let r;
before(async()=>r=await runtime());after(async()=>await r?.close());
test('global read and hide state are individual and repeatable',async()=>{
  await r.insert('app_notificacoes',{id:'global',usuario_id:'all',target_id:'all',titulo:'Global',lida:0,lida_por:'[]',ocultada_por:'[]',criada_em:'2026-11-11T00:00:00Z'});
  await Promise.all(Array.from({length:6},()=>r.api('/api/v1/notifications/global/read','alice','POST',{})));
  const a=await (await r.api('/api/v1/notifications','alice')).json(),b=await (await r.api('/api/v1/notifications','bob')).json();
  assert.equal(a.items[0].lida,true);assert.equal(b.items[0].lida,false);
  await r.api('/api/v1/notifications/global/hide','alice','POST',{});
  assert.equal((await (await r.api('/api/v1/notifications','alice')).json()).items.length,0);
  assert.equal((await (await r.api('/api/v1/notifications','bob')).json()).items.length,1);
  assert.deepEqual(JSON.parse((await r.db.prepare('SELECT lida_por FROM app_notificacoes WHERE id=?').bind('global').first()).lida_por),['alice']);
});
test('notification pagination has no duplicates for identical timestamps',async()=>{
  for(let i=0;i<6;i++)await r.insert('app_notificacoes',{id:'page-'+i,usuario_id:'alice',target_id:'alice',titulo:'Notice',lida:0,lida_por:'[]',ocultada_por:'[]',criada_em:'2026-11-12T00:00:00Z'});
  const a=await (await r.api('/api/v1/notifications?limit=3')).json();
  const b=await (await r.api('/api/v1/notifications?limit=3&before='+encodeURIComponent(a.nextCursor.before)+'&before_id='+a.nextCursor.before_id)).json();
  assert.equal(a.items.length,3);assert.equal(b.items.length,3);assert.equal(a.items.some(x=>b.items.some(y=>y.id===x.id)),false);
});

test('admin can publish an in-app notification to an active member or everyone',async()=>{
  const member={id:'admin-to-alice',target_id:'alice',title:'Aviso',message:'Mensagem de teste',type:'clube',destination:'club'};
  assert.equal((await r.api('/api/v1/admin/notifications','alice','POST',member)).status,403);
  const personal=await r.api('/api/v1/admin/notifications','admin','POST',member);
  assert.equal(personal.status,200,await personal.clone().text());
  const first=await personal.json();assert.equal(first.delivery,'in_app_only');assert.equal(first.already_set,false);
  const visible=await (await r.api('/api/v1/notifications','alice')).json();
  assert.equal(visible.items[0].id,'admin-to-alice');
  assert.equal(visible.items[0].mensagem,'Mensagem de teste');
  const duplicate=await r.api('/api/v1/admin/notifications','admin','POST',member);
  assert.equal(duplicate.status,200);assert.equal((await duplicate.json()).already_set,true);
  const count=await r.db.prepare("SELECT COUNT(*) AS count FROM app_notificacoes WHERE id='admin-to-alice'").first();assert.equal(count.count,1);
  const global=await r.api('/api/v1/admin/notifications','admin','POST',{...member,id:'admin-to-all',target_id:'all',title:'Geral',message:'Para todos'});
  assert.equal(global.status,200);
  assert.equal((await (await r.api('/api/v1/notifications','bob')).json()).items.some(x=>x.id==='admin-to-all'),true);
});

test('admin notification route validates recipients, fields, test audience and ID collisions',async()=>{
  assert.equal((await r.api('/api/v1/admin/notifications',null,'POST',{id:'x',target_id:'all',title:'T',message:'M'})).status,401);
  assert.equal((await r.api('/api/v1/admin/notifications','admin','POST',{id:'x',target_id:'missing',title:'T',message:'M'})).status,404);
  assert.equal((await r.api('/api/v1/admin/notifications','admin','POST',{id:'x',target_id:'all',title:'T',message:'M',type:'unknown'})).status,400);
  assert.equal((await r.api('/api/v1/admin/notifications','admin','POST',{id:'x',target_id:'alice',title:'T',message:'M',test_only:true})).status,400);
  const base={id:'collision',target_id:'all',title:'Original',message:'M',type:'clube'};
  assert.equal((await r.api('/api/v1/admin/notifications','admin','POST',base)).status,200);
  assert.equal((await r.api('/api/v1/admin/notifications','admin','POST',{...base,title:'Alterado'})).status,409);
});

import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {runtime} from './runtime.mjs';

let r;
before(async()=>r=await runtime());
after(async()=>await r?.close());

const key='clube_ciclo_flexivel_v434',route='/api/v1/admin/club/cycle/meeting',cycleId='cycle-meeting-settings';
const initial={version:4,active:{id:cycleId,mode:'single',status:'active',name:'Ciclo atual',book:{title:'Livro atual'},meeting:{name:'Encontro atual',theme:'Tema inicial',date:'2026-12-20',time:'18:00',endTime:'20:00',place:'Biblioteca',description:'Descrição',dressCode:'Casual',bring:'Livro',confirmDeadline:'2026-12-18',cover:'cover-existing',albumId:'album-existing',extension:'preservar'},participants:[{userId:'alice',meeting:{confirmed:true,confirmedAt:'2026-12-01T12:00:00Z',present:true,presentAt:'2026-12-01T13:00:00Z',extension:'preservar'}}],stats:{participants:1,confirmed:1,present:1},extension:'preservar'},history:[{id:'prior-cycle',status:'closed'}],extension:'preservar'};
async function storeBoth(config,{scopedAt='2026-12-03T00:00:00Z',legacyAt='2026-12-02T00:00:00Z'}={}){
  const raw=JSON.stringify(config);
  await r.db.prepare("INSERT INTO clube_livro_atual(id,titulo,paginas_total,xp_recompensa,pontos_recompensa,data_encontro,local_encontro,status,ativo,criado_em,atualizado_em) VALUES('atual','Livro atual',300,25,10,'2026-12-20','Biblioteca','active',1,'2026-12-01T00:00:00Z','2026-12-03T00:00:00Z') ON CONFLICT(id) DO UPDATE SET titulo=excluded.titulo,paginas_total=excluded.paginas_total,xp_recompensa=excluded.xp_recompensa,pontos_recompensa=excluded.pontos_recompensa,data_encontro=excluded.data_encontro,local_encontro=excluded.local_encontro,status=excluded.status,ativo=1").run();
  await r.db.prepare("INSERT INTO app_configuracoes(usuario_id,id,chave,valor,ativo,atualizado_em) VALUES('global','club-meeting-legacy',?,?,1,?) ON CONFLICT(usuario_id) DO UPDATE SET id=excluded.id,chave=excluded.chave,valor=excluded.valor,ativo=1,atualizado_em=excluded.atualizado_em").bind(key,raw,legacyAt).run();
  await r.db.prepare("INSERT INTO scoped_settings(scope,owner_id,key,value,legacy_user_id,legacy_id,active,updated_at) VALUES('global','global',? ,?,'global','club-meeting-legacy',1,?) ON CONFLICT(scope,owner_id,key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at").bind(key,raw,scopedAt).run();
  return raw;
}

test('admin meeting settings change only meeting fields and preserve participant, history and stale mirror',async()=>{
  const raw=await storeBoth(initial);
  assert.equal((await r.api(route,null,'PATCH',{cycle_id:cycleId,meeting:{theme:'Tema novo'}})).status,401);
  assert.equal((await r.api(route,'bob','PATCH',{cycle_id:cycleId,meeting:{theme:'Tema novo'}})).status,403);
  assert.equal((await r.api(route,'admin','PATCH',{cycle_id:'wrong-cycle',meeting:{theme:'Tema novo'}})).status,409);
  assert.equal((await r.api(route,'admin','PATCH',{cycle_id:cycleId,meeting:{theme:'Tema novo',book:{title:'Outro livro'}}})).status,400);
  assert.equal((await r.api(route,'admin','PATCH',{cycle_id:cycleId,meeting:{cover:'new-cover',theme:'Tema novo'}})).status,409);
  const saved=await r.api(route,'admin','PATCH',{cycle_id:cycleId,meeting:{theme:'Tema novo',date:'2026-12-21',time:'19:00',endTime:'20:30'}});
  assert.equal(saved.status,200,await saved.clone().text());
  const result=await saved.json();assert.equal(result.meeting.theme,'Tema novo');assert.equal(result.meeting.cover,'cover-existing');assert.equal(result.meeting.extension,'preservar');
  const mirrored=await r.db.prepare("SELECT data_encontro,local_encontro FROM clube_livro_atual WHERE id='atual'").first();assert.equal(mirrored.data_encontro,'2026-12-21');assert.equal(mirrored.local_encontro,'Biblioteca');
  const row=await r.db.prepare("SELECT value FROM scoped_settings WHERE scope='global' AND owner_id='global' AND key=?").bind(key).first(),config=JSON.parse(row.value);
  assert.equal(config.active.name,'Ciclo atual');assert.equal(config.active.book.title,'Livro atual');assert.equal(config.active.extension,'preservar');assert.equal(config.active.stats.present,1);assert.equal(config.active.participants[0].meeting.confirmed,true);assert.equal(config.active.participants[0].meeting.confirmedAt,'2026-12-01T12:00:00Z');assert.equal(config.active.participants[0].meeting.presentAt,'2026-12-01T13:00:00Z');assert.equal(config.history[0].id,'prior-cycle');assert.equal(config.extension,'preservar');
  assert.equal((await r.db.prepare("SELECT valor FROM app_configuracoes WHERE usuario_id='global' AND chave=?").bind(key).first()).valor,raw);
  const again=await r.api(route,'admin','PATCH',{cycle_id:cycleId,meeting:{theme:'Tema novo',date:'2026-12-21',time:'19:00',endTime:'20:30'}});assert.equal(again.status,200);assert.equal((await again.json()).already_set,true);
});

test('admin meeting settings validate times, deadlines and cycle mode',async()=>{
  await storeBoth(initial);
  for(const time of ['-1:00','24:00','12:-1','12:60'])assert.equal((await r.api(route,'admin','PATCH',{cycle_id:cycleId,meeting:{time}})).status,400,time);
  assert.equal((await r.api(route,'admin','PATCH',{cycle_id:cycleId,meeting:{date:'2026-12-19',confirmDeadline:'2026-12-20'}})).status,400);
  const free={...initial,active:{...initial.active,mode:'free'}};
  await r.db.prepare("UPDATE scoped_settings SET value=?,updated_at='2026-12-04T00:00:00Z' WHERE scope='global' AND owner_id='global' AND key=?").bind(JSON.stringify(free),key).run();
  assert.equal((await r.api(route,'admin','PATCH',{cycle_id:cycleId,meeting:{theme:'Não atualizar'}})).status,409);
});

test('admin meeting settings reject an already divergent legacy book mirror',async()=>{
  await storeBoth(initial);
  await r.db.prepare("UPDATE clube_livro_atual SET data_encontro='2026-12-22' WHERE id='atual'").run();
  const response=await r.api(route,'admin','PATCH',{cycle_id:cycleId,meeting:{theme:'Não atualizar'}});
  assert.equal(response.status,409);assert.match((await response.json()).error,/divergem/);
  const canonical=JSON.parse((await r.db.prepare("SELECT value FROM scoped_settings WHERE scope='global' AND owner_id='global' AND key=?").bind(key).first()).value);assert.equal(canonical.active.meeting.theme,'Tema inicial');
});

test('admin meeting settings update the freshest legacy record without rewriting scoped mirror',async()=>{
  await storeBoth(initial,{scopedAt:'2026-12-02T00:00:00Z',legacyAt:'2026-12-03T00:00:00Z'});
  const response=await r.api(route,'admin','PATCH',{cycle_id:cycleId,meeting:{place:'Centro cultural'}});
  assert.equal(response.status,200,await response.clone().text());
  const legacy=JSON.parse((await r.db.prepare("SELECT valor FROM app_configuracoes WHERE usuario_id='global' AND chave=?").bind(key).first()).valor),scoped=JSON.parse((await r.db.prepare("SELECT value FROM scoped_settings WHERE scope='global' AND owner_id='global' AND key=?").bind(key).first()).value);
  assert.equal(legacy.active.meeting.place,'Centro cultural');assert.equal(scoped.active.meeting.place,'Biblioteca');assert.equal(legacy.history[0].id,'prior-cycle');
  assert.equal((await r.db.prepare("SELECT local_encontro FROM clube_livro_atual WHERE id='atual'").first()).local_encontro,'Centro cultural');
});

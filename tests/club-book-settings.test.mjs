import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {runtime} from './runtime.mjs';

let r;
before(async()=>r=await runtime());
after(async()=>await r?.close());

const route='/api/v1/admin/club/cycle/book',cycleId='cycle-book-settings',key='clube_ciclo_flexivel_v434';
const initial={version:4,active:{id:cycleId,mode:'single',status:'active',name:'Ciclo atual',startedAt:'2026-12-01',deadline:'2026-12-31',xp:25,points:10,book:{title:'Livro atual',author:'Autora',genre:'Fantasia',pages:300,description:'Descrição atual',cover:'cover-preservada',epub:'epub-preservado',fileName:'livro.epub',extension:'preservar'},meeting:{name:'Encontro',date:'2026-12-20',place:'Biblioteca',extension:'preservar'},participants:[{userId:'alice',page:0,progress:0,totalPages:300,extension:'preservar'}],stats:{participants:1,confirmed:0,present:0},extension:'preservar'},history:[{id:'ciclo-anterior',status:'closed'}],extension:'preservar'};
async function storeBoth(config=initial,{scopedAt='2026-12-03T00:00:00Z',legacyAt='2026-12-02T00:00:00Z'}={}){
  const raw=JSON.stringify(config);
  await r.db.prepare("INSERT INTO clube_livro_atual(id,titulo,autor,genero,paginas_total,data_encontro,horario_encontro,local_encontro,xp_recompensa,capa_url,epub_storage_path,nome_arquivo,status,ativo,criado_em,atualizado_em,prazo,descricao,pontos_recompensa) VALUES('atual','Livro atual','Autora','Fantasia',300,'2026-12-20','18:00','Biblioteca',25,'cover-preservada','epub-preservado','livro.epub','ativo',1,'2026-12-01T00:00:00Z','2026-12-03T00:00:00Z','2026-12-31','Descrição atual',10) ON CONFLICT(id) DO UPDATE SET titulo=excluded.titulo,autor=excluded.autor,genero=excluded.genero,paginas_total=excluded.paginas_total,data_encontro=excluded.data_encontro,local_encontro=excluded.local_encontro,xp_recompensa=excluded.xp_recompensa,prazo=excluded.prazo,descricao=excluded.descricao,pontos_recompensa=excluded.pontos_recompensa,ativo=1,status='ativo',atualizado_em=excluded.atualizado_em").run();
  await r.db.prepare("INSERT INTO app_configuracoes(usuario_id,id,chave,valor,ativo,atualizado_em) VALUES('global','club-book-settings',?,?,1,?) ON CONFLICT(usuario_id) DO UPDATE SET id=excluded.id,chave=excluded.chave,valor=excluded.valor,ativo=1,atualizado_em=excluded.atualizado_em").bind(key,raw,legacyAt).run();
  await r.db.prepare("INSERT INTO scoped_settings(scope,owner_id,key,value,legacy_user_id,legacy_id,active,updated_at) VALUES('global','global',? ,?,'global','club-book-settings',1,?) ON CONFLICT(scope,owner_id,key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at").bind(key,raw,scopedAt).run();
  return raw;
}
const request={cycle_id:cycleId,settings:{name:'Ciclo atualizado',started_at:'2026-12-02',deadline:'2027-01-15',xp:30,points:12},book:{title:'Novo título',author:'Novo autor',genre:'Romance',pages:320,description:'Nova descrição'}};

test('admin edits single-book cycle metadata in D1 and preserves adjacent data and assets',async()=>{
  const raw=await storeBoth();
  assert.equal((await r.api(route,null,'PATCH',request)).status,401);
  assert.equal((await r.api(route,'bob','PATCH',request)).status,403);
  const response=await r.api(route,'admin','PATCH',request);assert.equal(response.status,200,await response.clone().text());
  const result=await response.json();assert.equal(result.already_set,false);assert.equal(result.active.book.title,'Novo título');assert.equal(result.active.book.cover,'cover-preservada');assert.equal(result.active.book.epub,'epub-preservado');assert.equal(result.active.book.extension,'preservar');
  assert.equal(result.active.meeting.place,'Biblioteca');assert.equal(result.active.meeting.extension,'preservar');assert.equal(result.active.participants[0].extension,'preservar');assert.equal(result.active.participants[0].totalPages,320);assert.equal(result.active.stats.present,0);assert.equal(result.active.extension,'preservar');
  const savedConfig=JSON.parse((await r.db.prepare("SELECT value FROM scoped_settings WHERE scope='global' AND owner_id='global' AND key=?").bind(key).first()).value);assert.equal(savedConfig.history[0].id,'ciclo-anterior');assert.equal(savedConfig.extension,'preservar');
  const mirror=await r.db.prepare("SELECT titulo,autor,genero,paginas_total,prazo,xp_recompensa,pontos_recompensa,descricao,capa_url,epub_storage_path,nome_arquivo,data_encontro,local_encontro FROM clube_livro_atual WHERE id='atual'").first();
  assert.deepEqual(mirror,{titulo:'Novo título',autor:'Novo autor',genero:'Romance',paginas_total:320,prazo:'2027-01-15',xp_recompensa:30,pontos_recompensa:12,descricao:'Nova descrição',capa_url:'cover-preservada',epub_storage_path:'epub-preservado',nome_arquivo:'livro.epub',data_encontro:'2026-12-20',local_encontro:'Biblioteca'});
  assert.equal((await r.db.prepare("SELECT valor FROM app_configuracoes WHERE usuario_id='global' AND chave=?").bind(key).first()).valor,raw);
  const repeated=await r.api(route,'admin','PATCH',request);assert.equal(repeated.status,200);assert.equal((await repeated.json()).already_set,true);
});

test('book page count and cycle start cannot change after progress exists',async()=>{
  const config=structuredClone(initial);config.active.participants[0].page=40;config.active.participants[0].progress=13;
  await storeBoth(config);
  await r.db.prepare("INSERT INTO clube_livro_participantes(id,livro_id,ciclo_id,usuario_id,usuario_nome,pagina_atual,progresso_pct,xp_recebido,criado_em,atualizado_em,finalizado,recompensa_recebida) VALUES('book-settings-progress','atual',?,'alice','Alice',40,13,0,'2026-12-01','2026-12-03',0,0) ON CONFLICT(id) DO UPDATE SET pagina_atual=40,progresso_pct=13,ciclo_id=excluded.ciclo_id").bind(cycleId).run();
  const pageChange={...request,book:{...request.book,pages:400}};
  assert.equal((await r.api(route,'admin','PATCH',pageChange)).status,409);
  const dateChange={...request,settings:{...request.settings,started_at:'2026-12-03'}};
  assert.equal((await r.api(route,'admin','PATCH',dateChange)).status,409);
  const mirror=await r.db.prepare("SELECT titulo,paginas_total FROM clube_livro_atual WHERE id='atual'").first();assert.equal(mirror.titulo,'Livro atual');assert.equal(mirror.paginas_total,300);
});

test('book settings reject invalid fields, stale mirrors and free cycles',async()=>{
  await storeBoth();
  assert.equal((await r.api(route,'admin','PATCH',{...request,book:{...request.book,pages:0}})).status,400);
  assert.equal((await r.api(route,'admin','PATCH',{...request,settings:{...request.settings,unexpected:'x'}})).status,400);
  await r.db.prepare("UPDATE clube_livro_atual SET autor='Divergente' WHERE id='atual'").run();
  assert.equal((await r.api(route,'admin','PATCH',request)).status,409);
  const free=structuredClone(initial);free.active.mode='free';const raw=JSON.stringify(free);
  await r.db.prepare("UPDATE scoped_settings SET value=?,updated_at='2026-12-04T00:00:00Z' WHERE scope='global' AND owner_id='global' AND key=?").bind(raw,key).run();
  assert.equal((await r.api(route,'admin','PATCH',request)).status,409);
});

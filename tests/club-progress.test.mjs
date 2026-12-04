import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {runtime} from './runtime.mjs';

let r;
before(async()=>r=await runtime());
after(async()=>await r?.close());

test('admin progress correction updates D1 and the canonical cycle without losing adjacent data',async()=>{
  const userId='club-progress-member',cycleId='cycle-progress',key='clube_ciclo_flexivel_v434';
  await r.db.prepare("INSERT INTO clube_livro_atual(id,titulo,paginas_total,xp_recompensa,pontos_recompensa,status,ativo,criado_em,atualizado_em) VALUES('atual','Livro ativo',120,25,10,'active',1,?,?) ON CONFLICT(id) DO UPDATE SET titulo=excluded.titulo,paginas_total=excluded.paginas_total,status=excluded.status,ativo=1").bind('2026-12-01T00:00:00Z','2026-12-03T00:00:00Z').run();
  await r.insert('clube_livro_participantes',{id:'participant-progress-member',livro_id:'atual',usuario_id:userId,usuario_nome:'Progress Member',pagina_atual:20,progresso_pct:17,finalizado:0,recompensa_recebida:0,ciclo_id:cycleId});
  const initial={version:4,active:{id:cycleId,mode:'single',status:'active',book:{title:'Livro ativo',pages:120},participants:[{id:'participant-progress-member',userId,userName:'Progress Member',page:12,totalPages:120,progress:10,finished:false,rewarded:false,meeting:{confirmed:true,present:true,presentAt:'keep-this-time',extra:'keep-this-field'},extra:'keep-this-member-field'}],removedUserIds:[],stats:{participants:1,finished:0,average:10,rewarded:0,confirmed:1,present:1},extra:'keep-this-cycle-field'},history:[{id:'prior-cycle',status:'closed'}]},raw=JSON.stringify(initial);
  await r.db.prepare("INSERT INTO app_configuracoes(usuario_id,id,chave,valor,ativo,atualizado_em) VALUES('global','club-progress-legacy',?,?,1,'2026-12-01T00:00:00Z') ON CONFLICT(usuario_id) DO UPDATE SET id=excluded.id,chave=excluded.chave,valor=excluded.valor,ativo=1,atualizado_em=excluded.atualizado_em").bind(key,raw).run();
  await r.db.prepare("INSERT INTO scoped_settings(scope,owner_id,key,value,legacy_user_id,legacy_id,active,updated_at) VALUES('global','global',?,?,'global','club-progress-legacy',1,'2026-12-03T00:00:00Z') ON CONFLICT(scope,owner_id,key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at").bind(key,raw).run();
  const route='/api/v1/admin/club/participants/progress';
  assert.equal((await r.api(route,'bob','POST',{ref:userId,cycle_id:cycleId,page:60})).status,403);
  assert.equal((await r.api(route,'admin','POST',{ref:userId,cycle_id:'wrong-cycle',page:60})).status,409);
  assert.equal((await r.api(route,'admin','POST',{ref:userId,cycle_id:cycleId,page:121})).status,400);
  const concurrent=await Promise.all(Array.from({length:2},()=>r.api(route,'admin','POST',{ref:userId,cycle_id:cycleId,page:60})));
  for(const response of concurrent)assert.equal(response.status,200,await response.clone().text());
  const outcomes=await Promise.all(concurrent.map(response=>response.json()));
  assert.equal(outcomes.filter(item=>item.already_set===false).length,1);
  assert.equal(outcomes.filter(item=>item.already_set===true).length,1);
  const row=await r.db.prepare("SELECT pagina_atual,progresso_pct,finalizado,recompensa_recebida FROM clube_livro_participantes WHERE id='participant-progress-member'").first();
  assert.deepEqual(row,{pagina_atual:60,progresso_pct:50,finalizado:0,recompensa_recebida:0});
  const canonical=JSON.parse((await r.db.prepare("SELECT value FROM scoped_settings WHERE scope='global' AND owner_id='global' AND key=?").bind(key).first()).value),member=canonical.active.participants[0];
  assert.equal(member.page,60);assert.equal(member.progress,50);assert.equal(member.meeting.presentAt,'keep-this-time');assert.equal(member.meeting.extra,'keep-this-field');assert.equal(member.extra,'keep-this-member-field');assert.equal(canonical.active.extra,'keep-this-cycle-field');assert.equal(canonical.history[0].id,'prior-cycle');assert.equal(canonical.active.stats.average,50);assert.equal(canonical.active.stats.confirmed,1);assert.equal(canonical.active.stats.present,1);
  assert.equal((await r.db.prepare("SELECT valor FROM app_configuracoes WHERE usuario_id='global' AND chave=?").bind(key).first()).valor,raw);
  const free={...canonical,active:{...canonical.active,mode:'free'}};
  await r.db.prepare("UPDATE scoped_settings SET value=?,updated_at='2026-12-04T12:00:00Z' WHERE scope='global' AND owner_id='global' AND key=?").bind(JSON.stringify(free),key).run();
  assert.equal((await r.api(route,'admin','POST',{ref:userId,cycle_id:cycleId,page:70})).status,409);
  await r.db.prepare("UPDATE scoped_settings SET value=?,updated_at='2026-12-04T13:00:00Z' WHERE scope='global' AND owner_id='global' AND key=?").bind(JSON.stringify({...canonical,active:{...canonical.active,mode:'single',participants:[{...member,finished:true}]}}),key).run();
  await r.db.prepare("UPDATE clube_livro_participantes SET finalizado=1 WHERE id='participant-progress-member'").run();
  assert.equal((await r.api(route,'admin','POST',{ref:userId,cycle_id:cycleId,page:70})).status,409);
});

test('admin progress correction rejects duplicate settings members',async()=>{
  const userId='club-progress-duplicate',cycleId='cycle-progress-duplicate',key='clube_ciclo_flexivel_v434';
  await r.db.prepare("INSERT INTO clube_livro_atual(id,titulo,paginas_total,xp_recompensa,pontos_recompensa,status,ativo,criado_em,atualizado_em) VALUES('atual','Livro ativo',120,25,10,'active',1,?,?) ON CONFLICT(id) DO UPDATE SET paginas_total=120,status='active',ativo=1").bind('2026-12-01T00:00:00Z','2026-12-03T00:00:00Z').run();
  await r.insert('clube_livro_participantes',{id:'participant-progress-duplicate',livro_id:'atual',usuario_id:userId,usuario_nome:'Duplicate Member',pagina_atual:10,progresso_pct:8,finalizado:0,recompensa_recebida:0,ciclo_id:cycleId});
  const config={active:{id:cycleId,mode:'single',status:'active',participants:[{userId,page:10,progress:8},{userId,page:10,progress:8}]},history:[]},raw=JSON.stringify(config);
  await r.db.prepare("INSERT INTO app_configuracoes(usuario_id,id,chave,valor,ativo,atualizado_em) VALUES('global','club-progress-duplicate',?,?,1,'2026-12-01T00:00:00Z') ON CONFLICT(usuario_id) DO UPDATE SET id=excluded.id,chave=excluded.chave,valor=excluded.valor,ativo=1,atualizado_em=excluded.atualizado_em").bind(key,raw).run();
  await r.db.prepare("INSERT INTO scoped_settings(scope,owner_id,key,value,legacy_user_id,legacy_id,active,updated_at) VALUES('global','global',?,?,'global','club-progress-duplicate',1,'2026-12-03T00:00:00Z') ON CONFLICT(scope,owner_id,key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at").bind(key,raw).run();
  const response=await r.api('/api/v1/admin/club/participants/progress','admin','POST',{ref:userId,cycle_id:cycleId,page:20});
  assert.equal(response.status,409);assert.match((await response.json()).error,/duplicadas/);
});

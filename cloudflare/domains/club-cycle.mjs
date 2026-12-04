import {DomainError,all,body,first,integer,object,reply,requireAdmin,result,stamp,text} from './http.mjs';

const CONFIG_KEY='clube_ciclo_flexivel_v434';
const time=row=>Date.parse(String(row?.updated_at||row?.atualizado_em||''));
function latest(scoped,legacy){if(!scoped)return legacy;if(!legacy)return scoped;const a=time(scoped),b=time(legacy);return Number.isFinite(a)&&(!Number.isFinite(b)||a>b)?scoped:legacy;}
const presentValue=value=>value===true||value===1||value==='true'||value==='1';
const participantUserId=participant=>String(participant?.userId||participant?.usuario_id||participant?.user_id||'');
function clubStats(participants,previous={}){const active=participants.filter(p=>p?.active!==false),progress=p=>Math.max(0,Number(p?.progress??p?.progresso_pct??p?.progresso)||0);return {...object(previous),participants:active.length,finished:active.filter(p=>p?.finished||progress(p)>=100).length,average:active.length?Math.round(active.reduce((sum,p)=>sum+progress(p),0)/active.length):0,rewarded:active.filter(p=>p?.rewarded||presentValue(p?.recompensa_recebida)).length};}
async function clubCycleConfigRecord(db){
  const [scoped,legacy]=await Promise.all([
    first(db,'SELECT value,updated_at FROM scoped_settings WHERE scope=\'global\' AND owner_id=\'global\' AND key=?',CONFIG_KEY),
    first(db,"SELECT id,usuario_id,valor AS value,atualizado_em AS updated_at FROM app_configuracoes WHERE chave=? AND (usuario_id='global' OR usuario_id LIKE '00000000-0000-0000-0000-000000000%') ORDER BY COALESCE(atualizado_em,criado_em,'') DESC LIMIT 1",CONFIG_KEY)
  ]);
  const record=latest(scoped,legacy);
  return {record,source:record===scoped?'scoped':'legacy',config:object(record?.value)};
}
export async function activeClubCycle(db){return (await clubCycleConfigRecord(db)).config;}
function isCurrentParticipant(config,userId){return (config.active?.participants||[]).some(p=>String(p?.userId||p?.usuario_id||p?.user_id||'')===userId&&p.active!==false);}

export function handleClubCycle(request,env,context){
  const {uid,headers,isAdmin}=context,url=new URL(request.url);
  if(!['/api/v1/club/participants','/api/v1/club/participants/me','/api/v1/club/participants/join','/api/v1/club/participants/meeting-confirmation','/api/v1/admin/club/participants/presence','/api/v1/admin/club/participants/remove','/api/v1/admin/club/participants/add','/api/v1/admin/club/participants/progress','/api/v1/admin/club/cycle/meeting','/api/v1/admin/club/cycle/book'].includes(url.pathname))return null;
  return result(headers,async()=>{
    if(url.pathname==='/api/v1/club/participants/join'&&request.method==='POST'){
      const b=await body(request,8192),cycle=text(b.cycle_id,160,'Identificador do ciclo',true),{record,source,config}=await clubCycleConfigRecord(env.DB),active=config.active;
      if(!active||String(active.id||'')!==cycle||active.status&& !['active','ativo','em_andamento'].includes(String(active.status).toLowerCase()))throw new DomainError('O ciclo solicitado não está ativo.',409);
      if(String(active.mode||'single')!=='single')throw new DomainError('A participação neste canário está disponível apenas para ciclos de livro único.',409);
      if((Array.isArray(active.removedUserIds)?active.removedUserIds:[]).includes(uid))throw new DomainError('Você foi removido deste ciclo; fale com a administração para regularizar a participação.',409);
      const members=Array.isArray(active.participants)?active.participants:[],matches=members.filter(p=>participantUserId(p)===uid);
      if(matches.length>1)throw new DomainError('Há participações duplicadas na configuração; peça a reconciliação antes de entrar.',409);
      if(matches.length===1&&matches[0]?.active===false)throw new DomainError('A participação está inativa neste ciclo.',409);
      const rows=await all(env.DB,"SELECT id,livro_id,ciclo_id,usuario_id,usuario_nome,pagina_atual,progresso_pct,finalizado,recompensa_recebida,xp_recebido,criado_em,atualizado_em FROM clube_livro_participantes WHERE livro_id='atual' AND usuario_id=? ORDER BY atualizado_em DESC,id LIMIT 3",uid);
      if(rows.length>1)throw new DomainError('Há participações D1 duplicadas; peça a reconciliação antes de entrar.',409);
      const row=rows[0]||null;
      if(row&&String(row.ciclo_id||'')!==cycle)throw new DomainError('A participação D1 pertence a outro ciclo; peça a reconciliação antes de entrar.',409);
      if(matches.length===1&&!row)throw new DomainError('A configuração lista você no ciclo, mas a participação D1 está ausente. Peça a reconciliação antes de entrar.',409);
      if(matches.length===1&&row)return reply(headers,{cycle_id:cycle,participant:row,already_joined:true});
      const member=await first(env.DB,'SELECT id,nome,email FROM usuarios WHERE id=? LIMIT 1',uid);if(!member)throw new DomainError('A conta não foi encontrada no D1.',404);
      const book=await first(env.DB,"SELECT id,titulo,paginas_total,ativo,status FROM clube_livro_atual WHERE id='atual' LIMIT 1");
      if(!book||Number(book.ativo)===0||/encerr|arquiv|inativ/i.test(String(book.status||'')))throw new DomainError('O Livro do Clube ativo não está disponível.',409);
      const at=stamp(),newRow=!row,rowId=row?.id||crypto.randomUUID(),total=Math.max(1,Number(book.paginas_total)||1),name=String(row?.usuario_nome||member.nome||member.email?.split('@')[0]||'Membro');
      const participant={id:rowId,userId:uid,userName:name,page:Number(row?.pagina_atual)||0,totalPages:total,progress:Number(row?.progresso_pct)||0,finished:!!Number(row?.finalizado),rewarded:!!Number(row?.recompensa_recebida),active:true,meeting:{confirmed:false,present:false,confirmedAt:'',presentAt:''}};
      active.participants=[...members,participant];
      const baseStats=clubStats(active.participants,active.stats);
      active.stats={...baseStats,confirmed:active.participants.filter(p=>p?.active!==false&&presentValue(p?.meeting?.confirmed)).length,present:active.participants.filter(p=>p?.active!==false&&presentValue(p?.meeting?.present)).length};
      const nextValue=JSON.stringify(config),oldValue=typeof record?.value==='string'?record.value:JSON.stringify(record?.value??{}),oldUpdated=String(record?.updated_at||'');
      const configUpdate=source==='scoped'
        ?env.DB.prepare("UPDATE scoped_settings SET value=?,updated_at=? WHERE scope='global' AND owner_id='global' AND key=? AND value=? AND COALESCE(updated_at,'')=? AND "+(newRow?"NOT EXISTS(SELECT 1 FROM clube_livro_participantes WHERE livro_id='atual' AND usuario_id=?)":"EXISTS(SELECT 1 FROM clube_livro_participantes WHERE id=? AND livro_id='atual' AND ciclo_id=? AND usuario_id=?)")).bind(...(newRow?[nextValue,at,CONFIG_KEY,oldValue,oldUpdated,uid]:[nextValue,at,CONFIG_KEY,oldValue,oldUpdated,rowId,cycle,uid]))
        :env.DB.prepare("UPDATE app_configuracoes SET valor=?,atualizado_em=? WHERE usuario_id=? AND id=? AND chave=? AND valor=? AND COALESCE(atualizado_em,'')=? AND "+(newRow?"NOT EXISTS(SELECT 1 FROM clube_livro_participantes WHERE livro_id='atual' AND usuario_id=?)":"EXISTS(SELECT 1 FROM clube_livro_participantes WHERE id=? AND livro_id='atual' AND ciclo_id=? AND usuario_id=?)")).bind(...(newRow?[nextValue,at,record?.usuario_id,record?.id,CONFIG_KEY,oldValue,oldUpdated,uid]:[nextValue,at,record?.usuario_id,record?.id,CONFIG_KEY,oldValue,oldUpdated,rowId,cycle,uid]));
      let saved;
      if(newRow){
        const existsAfterWrite=source==='scoped'
          ?"EXISTS(SELECT 1 FROM scoped_settings WHERE scope='global' AND owner_id='global' AND key=? AND value=? AND updated_at=?)"
          :"EXISTS(SELECT 1 FROM app_configuracoes WHERE usuario_id=? AND id=? AND chave=? AND valor=? AND atualizado_em=?)";
        const insert=env.DB.prepare("INSERT INTO clube_livro_participantes(id,livro_id,usuario_id,usuario_nome,pagina_atual,progresso_pct,xp_recebido,criado_em,atualizado_em,finalizado,recompensa_recebida,ciclo_id) SELECT ?,'atual',?,?,0,0,0,?,?,0,0,? WHERE "+existsAfterWrite+" AND NOT EXISTS(SELECT 1 FROM clube_livro_participantes WHERE livro_id='atual' AND usuario_id=?)");
        const insertStatement=source==='scoped'?insert.bind(rowId,uid,name,at,at,cycle,CONFIG_KEY,nextValue,at,uid):insert.bind(rowId,uid,name,at,at,cycle,record?.usuario_id,record?.id,CONFIG_KEY,nextValue,at,uid);
        saved=await env.DB.batch([configUpdate,insertStatement]);
      }else saved=[await configUpdate.run()];
      if(Number(saved[0]?.meta?.changes)!==1||newRow&&Number(saved[1]?.meta?.changes)!==1){
        const latest=await activeClubCycle(env.DB),latestMember=(latest.active?.participants||[]).filter(p=>participantUserId(p)===uid),latestRows=await all(env.DB,"SELECT id,ciclo_id,usuario_nome,pagina_atual,progresso_pct,finalizado,recompensa_recebida,xp_recebido,criado_em,atualizado_em FROM clube_livro_participantes WHERE livro_id='atual' AND usuario_id=? LIMIT 3",uid);
        if(latestMember.length===1&&latestRows.length===1&&String(latestRows[0].ciclo_id||'')===cycle)return reply(headers,{cycle_id:cycle,participant:latestRows[0],already_joined:true});
        throw new DomainError('A configuração ou participação mudou; atualize os dados antes de tentar entrar.',409);
      }
      const savedRow=newRow?await first(env.DB,"SELECT id,livro_id,ciclo_id,usuario_id,usuario_nome,pagina_atual,progresso_pct,finalizado,recompensa_recebida,xp_recebido,criado_em,atualizado_em FROM clube_livro_participantes WHERE id=? AND livro_id='atual' AND ciclo_id=? AND usuario_id=? LIMIT 1",rowId,cycle,uid):row;
      if(!savedRow)throw new DomainError('A participação D1 não foi confirmada.',409);
      return reply(headers,{cycle_id:cycle,participant:savedRow,already_joined:false},newRow?201:200);
    }
    if(url.pathname==='/api/v1/club/participants/meeting-confirmation'&&request.method==='POST'){
      const b=await body(request,8192),cycle=text(b.cycle_id,160,'Identificador do ciclo',true);
      if(typeof b.confirmed!=='boolean')throw new DomainError('Confirmação inválida.');
      const {record,source,config}=await clubCycleConfigRecord(env.DB),active=config.active;
      if(!active||String(active.id||'')!==cycle||active.status&& !['active','ativo','em_andamento'].includes(String(active.status).toLowerCase()))throw new DomainError('O ciclo solicitado não está ativo.',409);
      if(String(active.mode||'single')!=='single')throw new DomainError('A confirmação neste canário está disponível apenas para ciclos de livro único.',409);
      const confirmDeadline=String(active.meeting?.confirmDeadline||'').slice(0,10),deadlineAt=confirmDeadline?Date.parse(confirmDeadline+'T23:59:59-04:00'):NaN;
      if(Number.isFinite(deadlineAt)&&deadlineAt<Date.now())throw new DomainError('O prazo para confirmar este encontro foi encerrado.',409);
      const removed=Array.isArray(active.removedUserIds)?active.removedUserIds:[];
      if(removed.includes(uid))throw new DomainError('Você foi removido deste ciclo; fale com a administração para regularizar a participação.',409);
      const members=Array.isArray(active.participants)?active.participants:[],matches=members.map((p,i)=>participantUserId(p)===uid?i:-1).filter(i=>i>=0);
      if(matches.length>1)throw new DomainError('Há participações duplicadas na configuração; peça a reconciliação antes de confirmar.',409);
      const index=matches[0]??-1,member=index>=0?members[index]:null;
      if(member?.active===false)throw new DomainError('A participação está inativa neste ciclo.',409);
      const rows=await all(env.DB,"SELECT id,livro_id,ciclo_id,usuario_id,usuario_nome,pagina_atual,progresso_pct,finalizado,recompensa_recebida,xp_recebido,criado_em,atualizado_em FROM clube_livro_participantes WHERE livro_id='atual' AND usuario_id=? ORDER BY atualizado_em DESC,id LIMIT 3",uid);
      if(rows.length>1)throw new DomainError('Há participações D1 duplicadas; peça a reconciliação antes de confirmar.',409);
      const row=rows[0]||null;
      if(row&&String(row.ciclo_id||'')!==cycle)throw new DomainError('A participação D1 pertence a outro ciclo; peça a reconciliação antes de confirmar.',409);
      if(member&&!row)throw new DomainError('A configuração lista você no ciclo, mas a participação D1 está ausente. Peça a reconciliação antes de confirmar.',409);
      if(!member&&!row&&!b.confirmed)throw new DomainError('Você ainda não participa deste ciclo.',404);
      const user=await first(env.DB,'SELECT id,nome,email FROM usuarios WHERE id=? LIMIT 1',uid);if(!user)throw new DomainError('A conta não foi encontrada no D1.',404);
      const book=await first(env.DB,"SELECT id,titulo,paginas_total,ativo,status FROM clube_livro_atual WHERE id='atual' LIMIT 1");
      if(!book||Number(book.ativo)===0||/encerr|arquiv|inativ/i.test(String(book.status||'')))throw new DomainError('O Livro do Clube ativo não está disponível.',409);
      const at=stamp(),newRow=!row,rowId=row?.id||crypto.randomUUID(),total=Math.max(1,Number(book.paginas_total)||1),name=String(row?.usuario_nome||user.nome||user.email?.split('@')[0]||'Membro');
      let participant=member||{id:rowId,userId:uid,userName:name,page:Number(row?.pagina_atual)||0,totalPages:total,progress:Number(row?.progresso_pct)||0,finished:!!Number(row?.finalizado),rewarded:!!Number(row?.recompensa_recebida),active:true,meeting:{confirmed:false,present:false,confirmedAt:'',presentAt:''}};
      const meeting=object(participant.meeting),current=presentValue(meeting.confirmed);
      if(member&&current===b.confirmed)return reply(headers,{cycle_id:cycle,participant:{id:rowId,user_id:uid,usuario_nome:name,pagina_atual:Number(row?.pagina_atual)||0,progresso_pct:Number(row?.progresso_pct)||0,finalizado:!!Number(row?.finalizado),recompensa_recebida:!!Number(row?.recompensa_recebida),confirmed:current,confirmed_at:String(meeting.confirmedAt||'')},already_set:true});
      meeting.confirmed=b.confirmed;meeting.confirmedAt=b.confirmed?at:'';
      participant={...participant,id:rowId,userId:uid,userName:name,active:true,meeting};
      if(index<0)members.push(participant);
      active.participants=members;
      const baseStats=clubStats(members,active.stats);
      active.stats={...baseStats,confirmed:members.filter(p=>p?.active!==false&&presentValue(p?.meeting?.confirmed)).length,present:members.filter(p=>p?.active!==false&&presentValue(p?.meeting?.present)).length};
      const nextValue=JSON.stringify(config),oldValue=typeof record?.value==='string'?record.value:JSON.stringify(record?.value??{}),oldUpdated=String(record?.updated_at||'');
      const configUpdate=source==='scoped'
        ?env.DB.prepare("UPDATE scoped_settings SET value=?,updated_at=? WHERE scope='global' AND owner_id='global' AND key=? AND value=? AND COALESCE(updated_at,'')=? AND "+(newRow?"NOT EXISTS(SELECT 1 FROM clube_livro_participantes WHERE livro_id='atual' AND usuario_id=?)":"EXISTS(SELECT 1 FROM clube_livro_participantes WHERE id=? AND livro_id='atual' AND ciclo_id=? AND usuario_id=?)")).bind(...(newRow?[nextValue,at,CONFIG_KEY,oldValue,oldUpdated,uid]:[nextValue,at,CONFIG_KEY,oldValue,oldUpdated,rowId,cycle,uid]))
        :env.DB.prepare("UPDATE app_configuracoes SET valor=?,atualizado_em=? WHERE usuario_id=? AND id=? AND chave=? AND valor=? AND COALESCE(atualizado_em,'')=? AND "+(newRow?"NOT EXISTS(SELECT 1 FROM clube_livro_participantes WHERE livro_id='atual' AND usuario_id=?)":"EXISTS(SELECT 1 FROM clube_livro_participantes WHERE id=? AND livro_id='atual' AND ciclo_id=? AND usuario_id=?)")).bind(...(newRow?[nextValue,at,record?.usuario_id,record?.id,CONFIG_KEY,oldValue,oldUpdated,uid]:[nextValue,at,record?.usuario_id,record?.id,CONFIG_KEY,oldValue,oldUpdated,rowId,cycle,uid]));
      let saved;
      if(newRow){
        const existsAfterWrite=source==='scoped'
          ?"EXISTS(SELECT 1 FROM scoped_settings WHERE scope='global' AND owner_id='global' AND key=? AND value=? AND updated_at=?)"
          :"EXISTS(SELECT 1 FROM app_configuracoes WHERE usuario_id=? AND id=? AND chave=? AND valor=? AND atualizado_em=?)";
        const insert=env.DB.prepare("INSERT INTO clube_livro_participantes(id,livro_id,usuario_id,usuario_nome,pagina_atual,progresso_pct,xp_recebido,criado_em,atualizado_em,finalizado,recompensa_recebida,ciclo_id) SELECT ?,'atual',?,?,0,0,0,?,?,0,0,? WHERE "+existsAfterWrite+" AND NOT EXISTS(SELECT 1 FROM clube_livro_participantes WHERE livro_id='atual' AND usuario_id=?)");
        const insertStatement=source==='scoped'?insert.bind(rowId,uid,name,at,at,cycle,CONFIG_KEY,nextValue,at,uid):insert.bind(rowId,uid,name,at,at,cycle,record?.usuario_id,record?.id,CONFIG_KEY,nextValue,at,uid);
        saved=await env.DB.batch([configUpdate,insertStatement]);
      }else saved=[await configUpdate.run()];
      if(Number(saved[0]?.meta?.changes)!==1||newRow&&Number(saved[1]?.meta?.changes)!==1){
        const latest=await activeClubCycle(env.DB),currentMember=(latest.active?.participants||[]).find(p=>participantUserId(p)===uid),currentMeeting=object(currentMember?.meeting),currentRows=await all(env.DB,"SELECT id,ciclo_id FROM clube_livro_participantes WHERE livro_id='atual' AND usuario_id=? LIMIT 2",uid);
        if(currentMember&&currentRows.length===1&&String(currentRows[0].ciclo_id||'')===cycle&&presentValue(currentMeeting.confirmed)===b.confirmed)return reply(headers,{cycle_id:cycle,participant:{id:currentRows[0].id,user_id:uid,confirmed:b.confirmed,confirmed_at:String(currentMeeting.confirmedAt||'')},already_set:true});
        throw new DomainError('A configuração ou participação mudou; atualize os dados antes de confirmar.',409);
      }
      const savedRow=newRow?await first(env.DB,"SELECT id,usuario_nome,pagina_atual,progresso_pct,finalizado,recompensa_recebida FROM clube_livro_participantes WHERE id=? AND livro_id='atual' AND ciclo_id=? AND usuario_id=? LIMIT 1",rowId,cycle,uid):row;
      if(newRow&&!savedRow)throw new DomainError('A participação D1 não foi confirmada.',409);
      return reply(headers,{cycle_id:cycle,participant:{id:rowId,user_id:uid,usuario_nome:name,pagina_atual:Number(savedRow?.pagina_atual)||0,progresso_pct:Number(savedRow?.progresso_pct)||0,finalizado:!!Number(savedRow?.finalizado),recompensa_recebida:!!Number(savedRow?.recompensa_recebida),confirmed:b.confirmed,confirmed_at:String(meeting.confirmedAt||'')},already_set:false},newRow?201:200);
    }
    if(url.pathname==='/api/v1/admin/club/participants/add'&&request.method==='POST'){
      requireAdmin(context);
      const b=await body(request,8192),cycle=text(b.cycle_id,160,'Identificador do ciclo',true),userId=text(b.ref||b.user_id||b.usuario_id,160,'Participante',true);
      const {record,source,config}=await clubCycleConfigRecord(env.DB),active=config.active;
      if(!active||String(active.id||'')!==cycle||active.status&& !['active','ativo','em_andamento'].includes(String(active.status).toLowerCase()))throw new DomainError('O ciclo solicitado não está ativo.',409);
      if(String(active.mode||'single')!=='single')throw new DomainError('A inclusão neste canário está disponível apenas para o ciclo de livro único.',409);
      if((Array.isArray(active.removedUserIds)?active.removedUserIds:[]).includes(userId))throw new DomainError('A conta foi removida deste ciclo; a administração precisa reconciliá-la antes de adicionar novamente.',409);
      const matches=(active.participants||[]).filter(p=>participantUserId(p)===userId),rows=await all(env.DB,"SELECT id,livro_id,usuario_id,usuario_nome,pagina_atual,progresso_pct,finalizado,recompensa_recebida,xp_recebido,criado_em,atualizado_em,ciclo_id FROM clube_livro_participantes WHERE livro_id='atual' AND ciclo_id=? AND usuario_id=? ORDER BY atualizado_em DESC,id LIMIT 3",cycle,userId);
      if(matches.length>1||rows.length>1)throw new DomainError('Há participações duplicadas; resolva a duplicidade antes de adicionar.',409);
      if(matches.length===1&&matches[0]?.active===false)throw new DomainError('A participação está marcada como inativa na configuração; reconcilie os dados antes de adicionar.',409);
      if(matches.length===1&&rows.length===1)return reply(headers,{cycle_id:cycle,participant:rows[0],already_added:true});
      if(matches.length||rows.length)throw new DomainError('A participação já existe somente em um dos registros do ciclo; reconcilie os dados antes de continuar.',409);
      const member=await first(env.DB,'SELECT id,nome,email FROM usuarios WHERE id=? LIMIT 1',userId);if(!member)throw new DomainError('A conta não foi encontrada no D1.',404);
      const book=await first(env.DB,"SELECT id,titulo,paginas_total,ativo,status FROM clube_livro_atual WHERE id='atual' LIMIT 1");
      if(!book||Number(book.ativo)===0||/encerr|arquiv|inativ/i.test(String(book.status||'')))throw new DomainError('O Livro do Clube ativo não está disponível.',409);
      const rowId=crypto.randomUUID(),at=stamp(),name=String(member.nome||member.email?.split('@')[0]||'Membro'),total=Math.max(1,Number(book.paginas_total)||1),participant={id:rowId,userId,userName:name,page:0,totalPages:total,progress:0,finished:false,rewarded:false,active:true,meeting:{confirmed:false,present:false,confirmedAt:'',presentAt:''}};
      active.participants=[...(Array.isArray(active.participants)?active.participants:[]),participant];active.stats=clubStats(active.participants,active.stats);
      const nextValue=JSON.stringify(config),oldValue=typeof record?.value==='string'?record.value:JSON.stringify(record?.value??{}),oldUpdated=String(record?.updated_at||'');
      const existsAfterWrite=source==='scoped'
        ?"EXISTS(SELECT 1 FROM scoped_settings WHERE scope='global' AND owner_id='global' AND key=? AND value=? AND updated_at=?)"
        :"EXISTS(SELECT 1 FROM app_configuracoes WHERE usuario_id=? AND id=? AND chave=? AND valor=? AND atualizado_em=?)";
      const configUpdate=source==='scoped'
        ?env.DB.prepare("UPDATE scoped_settings SET value=?,updated_at=? WHERE scope='global' AND owner_id='global' AND key=? AND value=? AND COALESCE(updated_at,'')=? AND NOT EXISTS(SELECT 1 FROM clube_livro_participantes WHERE livro_id='atual' AND ciclo_id=? AND usuario_id=?)").bind(nextValue,at,CONFIG_KEY,oldValue,oldUpdated,cycle,userId)
        :env.DB.prepare("UPDATE app_configuracoes SET valor=?,atualizado_em=? WHERE usuario_id=? AND id=? AND chave=? AND valor=? AND COALESCE(atualizado_em,'')=? AND NOT EXISTS(SELECT 1 FROM clube_livro_participantes WHERE livro_id='atual' AND ciclo_id=? AND usuario_id=?)").bind(nextValue,at,record?.usuario_id,record?.id,CONFIG_KEY,oldValue,oldUpdated,cycle,userId);
      const rowInsert=env.DB.prepare("INSERT INTO clube_livro_participantes(id,livro_id,usuario_id,usuario_nome,pagina_atual,progresso_pct,xp_recebido,criado_em,atualizado_em,finalizado,recompensa_recebida,ciclo_id) SELECT ?,'atual',?,?,0,0,0,?,?,0,0,? WHERE "+existsAfterWrite+" AND NOT EXISTS(SELECT 1 FROM clube_livro_participantes WHERE livro_id='atual' AND ciclo_id=? AND usuario_id=?)");
      const rowStatement=source==='scoped'?rowInsert.bind(rowId,userId,name,at,at,cycle,CONFIG_KEY,nextValue,at,cycle,userId):rowInsert.bind(rowId,userId,name,at,at,cycle,record?.usuario_id,record?.id,CONFIG_KEY,nextValue,at,cycle,userId);
      const saved=await env.DB.batch([configUpdate,rowStatement]);
      if(Number(saved[0]?.meta?.changes)!==1||Number(saved[1]?.meta?.changes)!==1){
        const latestConfig=await activeClubCycle(env.DB),latestMatches=(latestConfig.active?.participants||[]).filter(p=>participantUserId(p)===userId),latestRows=await all(env.DB,"SELECT id,livro_id,usuario_id,usuario_nome,pagina_atual,progresso_pct,finalizado,recompensa_recebida,xp_recebido,criado_em,atualizado_em,ciclo_id FROM clube_livro_participantes WHERE livro_id='atual' AND ciclo_id=? AND usuario_id=? LIMIT 3",cycle,userId);
        if(latestMatches.length===1&&latestRows.length===1)return reply(headers,{cycle_id:cycle,participant:latestRows[0],already_added:true});
        throw new DomainError('A configuração ou participação mudou; atualize os dados antes de tentar novamente.',409);
      }
      const savedRow=await first(env.DB,"SELECT id,livro_id,ciclo_id,usuario_id,usuario_nome,pagina_atual,progresso_pct,finalizado,recompensa_recebida,xp_recebido,criado_em,atualizado_em FROM clube_livro_participantes WHERE id=? AND ciclo_id=? AND usuario_id=? LIMIT 1",rowId,cycle,userId);
      if(!savedRow)throw new DomainError('A participação D1 não foi confirmada.',409);
      return reply(headers,{cycle_id:cycle,participant:savedRow,already_added:false},201);
    }
    if(url.pathname==='/api/v1/admin/club/participants/remove'&&request.method==='POST'){
      requireAdmin(context);
      const b=await body(request,8192),cycle=text(b.cycle_id,160,'Identificador do ciclo',true),ref=text(b.ref||b.user_id||b.usuario_id,160,'Participante',true);
      const {record,source,config}=await clubCycleConfigRecord(env.DB),active=config.active;
      if(!active||String(active.id||'')!==cycle||active.status&& !['active','ativo','em_andamento'].includes(String(active.status).toLowerCase()))throw new DomainError('O ciclo solicitado não está ativo.',409);
      if(String(active.mode||'single')!=='single')throw new DomainError('A remoção neste canário está disponível apenas para o ciclo de livro único.',409);
      let row=await first(env.DB,'SELECT id,livro_id,usuario_id,ciclo_id FROM clube_livro_participantes WHERE id=? AND ciclo_id=? LIMIT 1',ref,cycle);
      if(!row)row=await first(env.DB,'SELECT id,livro_id,usuario_id,ciclo_id FROM clube_livro_participantes WHERE usuario_id=? AND ciclo_id=? ORDER BY CASE WHEN livro_id=\'atual\' THEN 0 ELSE 1 END,atualizado_em DESC,id LIMIT 1',ref,cycle);
      const userId=String(row?.usuario_id||ref),participants=Array.isArray(active.participants)?active.participants:[],matches=participants.map((p,i)=>participantUserId(p)===userId?i:-1).filter(i=>i>=0),index=matches[0]??-1,removedUserIds=Array.isArray(active.removedUserIds)?active.removedUserIds:[];
      if(index<0&&removedUserIds.includes(userId)){
        if(row&&row.livro_id==='atual'){
          const moved='fora_atual_'+crypto.randomUUID(),at=stamp(),repair=await env.DB.prepare("UPDATE clube_livro_participantes SET livro_id=?,atualizado_em=? WHERE id=? AND livro_id='atual' AND ciclo_id=? AND usuario_id=?").bind(moved,at,row.id,cycle,userId).run();
          if(Number(repair.meta?.changes)!==1)throw new DomainError('A participação foi removida da configuração, mas a linha D1 precisa ser reconciliada.',409);
          return reply(headers,{cycle_id:cycle,participant:{id:row.id,user_id:userId,removed:true},already_removed:true,reconciled:true});
        }
        return reply(headers,{cycle_id:cycle,participant:{id:row?.id||'',user_id:userId,removed:true},already_removed:true});
      }
      if(matches.length>1)throw new DomainError('Há participações duplicadas na configuração; resolva a duplicidade antes de remover.',409);
      if(index<0||participants[index]?.active===false)throw new DomainError('Participante não está ativo neste ciclo.',404);
      if(!row||row.livro_id!=='atual')throw new DomainError('A participação D1 não está ativa neste ciclo.',409);
      const duplicates=await all(env.DB,"SELECT id FROM clube_livro_participantes WHERE livro_id='atual' AND ciclo_id=? AND usuario_id=? LIMIT 2",cycle,userId);
      if(duplicates.length!==1)throw new DomainError('Há participações duplicadas; resolva a duplicidade antes de remover.',409);
      const nextParticipants=participants.filter((_,i)=>i!==index),nextRemoved=removedUserIds.includes(userId)?removedUserIds:[...removedUserIds,userId],oldValue=typeof record?.value==='string'?record.value:JSON.stringify(record?.value??{}),oldUpdated=String(record?.updated_at||''),at=stamp(),moved='fora_atual_'+crypto.randomUUID();
      active.participants=nextParticipants;active.removedUserIds=nextRemoved;active.stats=clubStats(nextParticipants,active.stats);
      const nextValue=JSON.stringify(config);
      let statements;
      if(source==='scoped'){
        statements=[
          env.DB.prepare("UPDATE scoped_settings SET value=?,updated_at=? WHERE scope='global' AND owner_id='global' AND key=? AND value=? AND COALESCE(updated_at,'')=? AND EXISTS(SELECT 1 FROM clube_livro_participantes WHERE id=? AND livro_id='atual' AND ciclo_id=? AND usuario_id=?)").bind(nextValue,at,CONFIG_KEY,oldValue,oldUpdated,row.id,cycle,userId),
          env.DB.prepare("UPDATE clube_livro_participantes SET livro_id=?,atualizado_em=? WHERE id=? AND livro_id='atual' AND ciclo_id=? AND usuario_id=? AND EXISTS(SELECT 1 FROM scoped_settings WHERE scope='global' AND owner_id='global' AND key=? AND value=? AND updated_at=?)").bind(moved,at,row.id,cycle,userId,CONFIG_KEY,nextValue,at)
        ];
      }else{
        statements=[
          env.DB.prepare("UPDATE app_configuracoes SET valor=?,atualizado_em=? WHERE usuario_id=? AND id=? AND chave=? AND valor=? AND COALESCE(atualizado_em,'')=? AND EXISTS(SELECT 1 FROM clube_livro_participantes WHERE id=? AND livro_id='atual' AND ciclo_id=? AND usuario_id=?)").bind(nextValue,at,record?.usuario_id,record?.id,CONFIG_KEY,oldValue,oldUpdated,row.id,cycle,userId),
          env.DB.prepare("UPDATE clube_livro_participantes SET livro_id=?,atualizado_em=? WHERE id=? AND livro_id='atual' AND ciclo_id=? AND usuario_id=? AND EXISTS(SELECT 1 FROM app_configuracoes WHERE usuario_id=? AND id=? AND chave=? AND valor=? AND atualizado_em=?)").bind(moved,at,row.id,cycle,userId,record?.usuario_id,record?.id,CONFIG_KEY,nextValue,at)
        ];
      }
      const result=await env.DB.batch(statements);
      if(Number(result[0]?.meta?.changes)!==1||Number(result[1]?.meta?.changes)!==1){
        const latestConfig=await activeClubCycle(env.DB),removed=(latestConfig.active?.removedUserIds||[]).includes(userId),latestRow=await first(env.DB,'SELECT id,livro_id FROM clube_livro_participantes WHERE id=? AND ciclo_id=? LIMIT 1',row.id,cycle);
        if(removed&&latestRow&&latestRow.livro_id!=='atual')return reply(headers,{cycle_id:cycle,participant:{id:row.id,user_id:userId,removed:true},already_removed:true});
        if(removed&&latestRow?.livro_id==='atual'){
          const repair=await env.DB.prepare("UPDATE clube_livro_participantes SET livro_id=?,atualizado_em=? WHERE id=? AND livro_id='atual' AND ciclo_id=? AND usuario_id=?").bind('fora_atual_'+crypto.randomUUID(),stamp(),row.id,cycle,userId).run();
          if(Number(repair.meta?.changes)===1)return reply(headers,{cycle_id:cycle,participant:{id:row.id,user_id:userId,removed:true},already_removed:true,reconciled:true});
        }
        throw new DomainError('A configuração ou participação mudou; atualize os dados antes de tentar novamente.',409);
      }
      return reply(headers,{cycle_id:cycle,participant:{id:row.id,user_id:userId,removed:true},already_removed:false});
    }
    if(url.pathname==='/api/v1/admin/club/participants/presence'&&request.method==='POST'){
      requireAdmin(context);
      const b=await body(request,8192),cycle=text(b.cycle_id,160,'Identificador do ciclo',true),ref=text(b.ref||b.user_id||b.usuario_id,160,'Participante',true);
      if(typeof b.present!=='boolean')throw new DomainError('Presença inválida.');
      const {record,source,config}=await clubCycleConfigRecord(env.DB),active=config.active;
      if(!active||String(active.id||'')!==cycle||active.status&& !['active','ativo','em_andamento'].includes(String(active.status).toLowerCase()))throw new DomainError('O ciclo solicitado não está ativo.',409);
      if(String(active.mode||'single')!=='single')throw new DomainError('A presença neste canário está disponível apenas para o ciclo de livro único.',409);
      const row=await first(env.DB,"SELECT id,usuario_id FROM clube_livro_participantes WHERE livro_id='atual' AND ciclo_id=? AND (id=? OR usuario_id=?) ORDER BY CASE WHEN id=? THEN 0 ELSE 1 END LIMIT 1",cycle,ref,ref,ref);
      if(!row)throw new DomainError('Participação deste ciclo não encontrada.',404);
      const userId=String(row.usuario_id||''),participants=Array.isArray(active.participants)?active.participants:[],index=participants.findIndex(p=>String(p?.userId||p?.usuario_id||p?.user_id||'')===userId);
      if(index<0||participants[index]?.active===false)throw new DomainError('Participante não está ativo neste ciclo.',404);
      const participant=participants[index],meeting=object(participant.meeting),current=presentValue(meeting.present);
      if(current===b.present)return reply(headers,{cycle_id:cycle,participant:{id:row.id,user_id:userId,present:current,present_at:String(meeting.presentAt||'')},already_set:true});
      const at=stamp();meeting.present=b.present;meeting.presentAt=b.present?at:'';if(b.present)meeting.confirmed=true;
      participants[index]={...participant,meeting};config.active.participants=participants;
      const nextValue=JSON.stringify(config),oldValue=typeof record?.value==='string'?record.value:JSON.stringify(record?.value??{}),oldUpdated=String(record?.updated_at||'');
      const write=source==='scoped'
        ?await env.DB.prepare("UPDATE scoped_settings SET value=?,updated_at=? WHERE scope='global' AND owner_id='global' AND key=? AND value=? AND COALESCE(updated_at,'')=?").bind(nextValue,at,CONFIG_KEY,oldValue,oldUpdated).run()
        :await env.DB.prepare("UPDATE app_configuracoes SET valor=?,atualizado_em=? WHERE usuario_id=? AND id=? AND chave=? AND valor=? AND COALESCE(atualizado_em,'')=?").bind(nextValue,at,record?.usuario_id,record?.id,CONFIG_KEY,oldValue,oldUpdated).run();
      if(Number(write.meta?.changes)!==1){
        const latestConfig=await activeClubCycle(env.DB),latestParticipant=(latestConfig.active?.participants||[]).find(p=>String(p?.userId||p?.usuario_id||p?.user_id||'')===userId),latestMeeting=object(latestParticipant?.meeting),latestPresent=presentValue(latestMeeting.present);
        if(latestPresent===b.present)return reply(headers,{cycle_id:cycle,participant:{id:row.id,user_id:userId,present:latestPresent,present_at:String(latestMeeting.presentAt||'')},already_set:true});
        throw new DomainError('A configuração do ciclo mudou; atualize os dados antes de tentar novamente.',409);
      }
      const saved=await activeClubCycle(env.DB),savedParticipant=(saved.active?.participants||[]).find(p=>String(p?.userId||p?.usuario_id||p?.user_id||'')===userId),savedMeeting=object(savedParticipant?.meeting),savedPresent=presentValue(savedMeeting.present);
      if(!savedParticipant||savedPresent!==b.present)throw new DomainError('A presença não foi confirmada.',409);
      return reply(headers,{cycle_id:cycle,participant:{id:row.id,user_id:userId,present:b.present,present_at:String(savedMeeting.presentAt||'')},already_set:false});
    }
    if(url.pathname==='/api/v1/admin/club/cycle/meeting'&&request.method==='PATCH'){
      requireAdmin(context);
      const b=await body(request,8192),cycle=text(b.cycle_id,160,'Identificador do ciclo',true),input=b.meeting;
      if(!input||typeof input!=='object'||Array.isArray(input))throw new DomainError('Dados do encontro inválidos.');
      const specs={name:[120,'Nome do encontro'],theme:[160,'Tema'],date:[10,'Data do encontro'],time:[5,'Horário'],endTime:[5,'Horário de término'],place:[240,'Local'],description:[2000,'Descrição'],dressCode:[240,'Orientação de traje'],bring:[500,'Orientação de itens'],confirmDeadline:[10,'Prazo de confirmação']},allowed=new Set([...Object.keys(specs),'cover','albumId']);
      if(Object.keys(input).some(key=>!allowed.has(key)))throw new DomainError('O pedido contém campos fora dos dados do encontro.');
      const fields={};for(const [key,[max,label]]of Object.entries(specs))if(Object.prototype.hasOwnProperty.call(input,key))fields[key]=text(input[key],max,label);
      if(!Object.keys(fields).length)throw new DomainError('Informe ao menos um dado do encontro.');
      const validDate=value=>!value||value.length===10&&value[4]==='-'&&value[7]==='-'&&Number.isFinite(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
      const validTime=value=>!value||value.length===5&&value[2]===':'&&Number.isInteger(Number(value.slice(0,2)))&&Number(value.slice(0,2))>=0&&Number(value.slice(0,2))<24&&Number.isInteger(Number(value.slice(3)))&&Number(value.slice(3))>=0&&Number(value.slice(3))<60;
      if(!validDate(fields.date)||!validDate(fields.confirmDeadline)||fields.date&&fields.confirmDeadline&&fields.confirmDeadline>fields.date)throw new DomainError('A data do encontro ou o prazo de confirmação é inválido.');
      if(!validTime(fields.time)||!validTime(fields.endTime)||fields.time&&fields.endTime&&Number(fields.endTime.replace(':',''))<Number(fields.time.replace(':','')))throw new DomainError('O horário do encontro é inválido.');
      const {record,source,config}=await clubCycleConfigRecord(env.DB),active=config.active;
      if(!active||String(active.id||'')!==cycle||active.status&&!['active','ativo','em_andamento'].includes(String(active.status).toLowerCase()))throw new DomainError('O ciclo solicitado não está ativo.',409);
      if(String(active.mode||'single')!=='single')throw new DomainError('A edição do encontro neste canário cobre apenas ciclos de livro único.',409);
      const current=object(active.meeting),bookMirror=await first(env.DB,"SELECT data_encontro,local_encontro FROM clube_livro_atual WHERE id='atual' LIMIT 1");
      if(!bookMirror)throw new DomainError('O livro ativo do ciclo não está disponível para edição do encontro.',409);
      const currentDate=String(current.date||active.book?.meetingDate||''),currentPlace=String(current.place||active.book?.place||'');
      if(String(bookMirror.data_encontro||'')!==currentDate||String(bookMirror.local_encontro||'')!==currentPlace)throw new DomainError('Os dados do encontro divergem do Livro do Clube; reconcilie o ciclo antes de editar.',409);
      for(const key of ['cover','albumId'])if(Object.prototype.hasOwnProperty.call(input,key)&&String(input[key]||'')!==String(current[key]||''))throw new DomainError('A alteração da capa ou do álbum do encontro ainda não está migrada.',409);
      const meeting={...current,date:Object.prototype.hasOwnProperty.call(fields,'date')?fields.date:currentDate,place:Object.prototype.hasOwnProperty.call(fields,'place')?fields.place:currentPlace,...fields},matches=Object.keys(fields).every(key=>String(current[key]??'')===fields[key]);
      if(matches)return reply(headers,{cycle_id:cycle,meeting:current,already_set:true,updated_at:String(record?.updated_at||'')});
      active.meeting=meeting;
      const oldValue=typeof record?.value==='string'?record.value:JSON.stringify(record?.value??{}),oldUpdated=String(record?.updated_at||''),at=stamp(),nextValue=JSON.stringify(config);
      const settingsUpdate=source==='scoped'
        ?env.DB.prepare("UPDATE scoped_settings SET value=?,updated_at=? WHERE scope='global' AND owner_id='global' AND key=? AND value=? AND COALESCE(updated_at,'')=? AND EXISTS(SELECT 1 FROM clube_livro_atual WHERE id='atual')").bind(nextValue,at,CONFIG_KEY,oldValue,oldUpdated)
        :env.DB.prepare("UPDATE app_configuracoes SET valor=?,atualizado_em=? WHERE usuario_id=? AND id=? AND chave=? AND valor=? AND COALESCE(atualizado_em,'')=? AND EXISTS(SELECT 1 FROM clube_livro_atual WHERE id='atual')").bind(nextValue,at,record?.usuario_id,record?.id,CONFIG_KEY,oldValue,oldUpdated);
      const syncBookMirror=meeting.date!==currentDate||meeting.place!==currentPlace;
      let write;
      if(syncBookMirror){
        const mirrorUpdate=source==='scoped'
          ?env.DB.prepare("UPDATE clube_livro_atual SET data_encontro=?,local_encontro=?,atualizado_em=? WHERE id='atual' AND EXISTS(SELECT 1 FROM scoped_settings WHERE scope='global' AND owner_id='global' AND key=? AND value=? AND updated_at=?)").bind(meeting.date||null,meeting.place,at,CONFIG_KEY,nextValue,at)
          :env.DB.prepare("UPDATE clube_livro_atual SET data_encontro=?,local_encontro=?,atualizado_em=? WHERE id='atual' AND EXISTS(SELECT 1 FROM app_configuracoes WHERE usuario_id=? AND id=? AND chave=? AND valor=? AND atualizado_em=?)").bind(meeting.date||null,meeting.place,at,record?.usuario_id,record?.id,CONFIG_KEY,nextValue,at);
        write=await env.DB.batch([settingsUpdate,mirrorUpdate]);
      }else write=[await settingsUpdate.run()];
      if(Number(write[0]?.meta?.changes)!==1||syncBookMirror&&Number(write[1]?.meta?.changes)!==1){
        const latest=await activeClubCycle(env.DB),latestMeeting=object(latest.active?.meeting),latestDate=String(latestMeeting.date||latest.active?.book?.meetingDate||''),latestPlace=String(latestMeeting.place||latest.active?.book?.place||''),latestMirror=await first(env.DB,"SELECT data_encontro,local_encontro FROM clube_livro_atual WHERE id='atual' LIMIT 1");
        if(String(latest.active?.id||'')===cycle&&Object.keys(fields).every(key=>String(latestMeeting[key]??'')===fields[key])&&latestMirror&&String(latestMirror.data_encontro||'')===latestDate&&String(latestMirror.local_encontro||'')===latestPlace)return reply(headers,{cycle_id:cycle,meeting:latestMeeting,already_set:true,updated_at:''});
        throw new DomainError('A configuração do ciclo mudou; atualize os dados antes de salvar o encontro.',409);
      }
      return reply(headers,{cycle_id:cycle,meeting,already_set:false,updated_at:at});
    }
    if(url.pathname==='/api/v1/admin/club/cycle/book'&&request.method==='PATCH'){
      requireAdmin(context);
      const b=await body(request,8192),cycle=text(b.cycle_id,160,'Identificador do ciclo',true),input=b.settings,bookInput=b.book;
      if(!input||typeof input!=='object'||Array.isArray(input)||!bookInput||typeof bookInput!=='object'||Array.isArray(bookInput))throw new DomainError('Dados do livro e do ciclo inválidos.');
      const settingKeys=new Set(['name','started_at','deadline','xp','points']),bookKeys=new Set(['title','author','genre','pages','description']);
      if(Object.keys(input).some(key=>!settingKeys.has(key))||Object.keys(bookInput).some(key=>!bookKeys.has(key)))throw new DomainError('O pedido contém campos fora do livro e do ciclo.');
      const name=text(input.name,120,'Nome do ciclo',true),startedAt=text(input.started_at,10,'Data de início',true),deadline=text(input.deadline,10,'Prazo'),xp=integer(input.xp,0,100000,'XP'),points=integer(input.points,0,100000,'Pontos');
      const title=text(bookInput.title,240,'Título do livro',true),author=text(bookInput.author,200,'Autor'),genre=text(bookInput.genre,100,'Gênero'),pages=integer(bookInput.pages,1,100000,'Total de páginas'),description=text(bookInput.description,2000,'Descrição');
      const validDate=value=>!value||value.length===10&&value[4]==='-'&&value[7]==='-'&&Number.isFinite(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
      if(!validDate(startedAt)||!validDate(deadline)||deadline&&deadline<startedAt)throw new DomainError('A data de início ou o prazo do ciclo é inválido.');
      const {record,source,config}=await clubCycleConfigRecord(env.DB),active=config.active;
      if(!active||String(active.id||'')!==cycle||active.status&&!['active','ativo','em_andamento'].includes(String(active.status).toLowerCase()))throw new DomainError('O ciclo solicitado não está ativo.',409);
      if(String(active.mode||'single')!=='single')throw new DomainError('A edição neste canário cobre apenas ciclos ativos de livro único.',409);
      const currentBook=object(active.book),mirror=await first(env.DB,"SELECT titulo,autor,genero,paginas_total,prazo,xp_recompensa,pontos_recompensa,descricao,ativo,status,atualizado_em FROM clube_livro_atual WHERE id='atual' LIMIT 1");
      if(!mirror||Number(mirror.ativo)!==1||/encerr|arquiv|inativ|conclu|finaliz|closed|finish/i.test(String(mirror.status||'')))throw new DomainError('O Livro do Clube ativo não está disponível para edição.',409);
      const current={title:String(currentBook.title??mirror.titulo??''),author:String(currentBook.author??mirror.autor??''),genre:String(currentBook.genre??mirror.genero??''),pages:Number(currentBook.pages??mirror.paginas_total)||1,description:String(currentBook.description??mirror.descricao??''),name:String(active.name||''),startedAt:String(active.startedAt||startedAt).slice(0,10),deadline:String(active.deadline??mirror.prazo??'').slice(0,10),xp:Number(active.xp??mirror.xp_recompensa)||0,points:Number(active.points??mirror.pontos_recompensa)||0};
      if(String(mirror.titulo||'')!==current.title||String(mirror.autor||'')!==current.author||String(mirror.genero||'')!==current.genre||Number(mirror.paginas_total)!==current.pages||String(mirror.descricao||'')!==current.description||String(mirror.prazo||'').slice(0,10)!==current.deadline||Number(mirror.xp_recompensa)!==current.xp||Number(mirror.pontos_recompensa||0)!==current.points)throw new DomainError('Os dados do livro/ciclo divergem entre o ciclo e o Livro do Clube; reconcilie antes de editar.',409);
      const requested={title,author,genre,pages,description,name,startedAt,deadline,xp,points},matches=Object.keys(requested).every(key=>current[key]===requested[key]);
      if(matches)return reply(headers,{cycle_id:cycle,active,already_set:true,updated_at:String(record?.updated_at||'')});
      const participants=Array.isArray(active.participants)?active.participants:[],cycleRows=await all(env.DB,"SELECT pagina_atual,progresso_pct,finalizado,recompensa_recebida FROM clube_livro_participantes WHERE livro_id='atual' AND ciclo_id=? LIMIT 400",cycle);
      const hasActivity=participants.some(p=>p?.active!==false&&((Number(p?.page??p?.pagina_atual)||0)>0||(Number(p?.progress??p?.progresso_pct)||0)>0||p?.finished||p?.rewarded||presentValue(p?.recompensa_recebida)))||cycleRows.some(row=>Number(row.pagina_atual)>0||Number(row.progresso_pct)>0||Number(row.finalizado)===1||Number(row.recompensa_recebida)===1);
      if(pages!==current.pages&&hasActivity)throw new DomainError('O total de páginas não pode mudar depois que alguém começou a leitura; preserve o progresso e reconcilie primeiro.',409);
      if(startedAt!==current.startedAt&&hasActivity)throw new DomainError('A data de início não pode mudar depois que alguém começou a leitura; preserve o progresso e reconcilie primeiro.',409);
      if(pages!==current.pages)active.participants=participants.map(p=>p?.active===false?p:{...p,totalPages:pages});
      active.name=name;active.startedAt=startedAt;active.deadline=deadline;active.xp=xp;active.points=points;active.book={...currentBook,title,author,genre,pages,description};
      const oldValue=typeof record?.value==='string'?record.value:JSON.stringify(record?.value??{}),oldUpdated=String(record?.updated_at||''),at=stamp(),nextValue=JSON.stringify(config);
      const cycleGuard="EXISTS(SELECT 1 FROM clube_livro_atual WHERE id='atual' AND ativo=1 AND status=? AND atualizado_em=? AND titulo=? AND COALESCE(autor,'')=? AND COALESCE(genero,'')=? AND paginas_total=? AND COALESCE(prazo,'')=? AND xp_recompensa=? AND COALESCE(pontos_recompensa,0)=? AND COALESCE(descricao,'')=?)";
      const configGuard=source==='scoped'
        ?"EXISTS(SELECT 1 FROM scoped_settings WHERE scope='global' AND owner_id='global' AND key=? AND value=? AND COALESCE(updated_at,'')=?)"
        :"EXISTS(SELECT 1 FROM app_configuracoes WHERE usuario_id=? AND id=? AND chave=? AND valor=? AND COALESCE(atualizado_em,'')=?)";
      const progressGuard=pages!==current.pages||startedAt!==current.startedAt?" AND NOT EXISTS(SELECT 1 FROM clube_livro_participantes WHERE livro_id='atual' AND ciclo_id=? AND (COALESCE(pagina_atual,0)>0 OR COALESCE(progresso_pct,0)>0 OR COALESCE(finalizado,0)=1 OR COALESCE(recompensa_recebida,0)=1))":"";
      const guardParams=[mirror.status,mirror.atualizado_em,mirror.titulo,mirror.autor||'',mirror.genero||'',mirror.paginas_total,mirror.prazo||'',mirror.xp_recompensa,mirror.pontos_recompensa||0,mirror.descricao||''];
      if(source==='scoped')guardParams.push(CONFIG_KEY,oldValue,oldUpdated);else guardParams.push(record?.usuario_id,record?.id,CONFIG_KEY,oldValue,oldUpdated);
      if(progressGuard)guardParams.push(cycle);
      // D1 commits a batch when a conditional UPDATE affects zero rows; this CHECK failure rolls the full batch back.
      const bindAbort=(predicate,params)=>env.DB.prepare("INSERT INTO scoped_settings(scope,owner_id,key,value,updated_at) SELECT '__cycle_edit_guard__','global','club-cycle-edit','{}',? WHERE NOT ("+predicate+")").bind(at,...params);
      const transactionGuard=bindAbort(cycleGuard+" AND "+configGuard+progressGuard,guardParams);
      const settingsUpdate=source==='scoped'
        ?env.DB.prepare("UPDATE scoped_settings SET value=?,updated_at=? WHERE scope='global' AND owner_id='global' AND key=? AND value=? AND COALESCE(updated_at,'')=?").bind(nextValue,at,CONFIG_KEY,oldValue,oldUpdated)
        :env.DB.prepare("UPDATE app_configuracoes SET valor=?,atualizado_em=? WHERE usuario_id=? AND id=? AND chave=? AND valor=? AND COALESCE(atualizado_em,'')=?").bind(nextValue,at,record?.usuario_id,record?.id,CONFIG_KEY,oldValue,oldUpdated);
      const writtenConfigGuard=source==='scoped'
        ?"EXISTS(SELECT 1 FROM scoped_settings WHERE scope='global' AND owner_id='global' AND key=? AND value=? AND updated_at=?)"
        :"EXISTS(SELECT 1 FROM app_configuracoes WHERE usuario_id=? AND id=? AND chave=? AND valor=? AND atualizado_em=?)";
      const writtenConfigParams=source==='scoped'?[CONFIG_KEY,nextValue,at]:[record?.usuario_id,record?.id,CONFIG_KEY,nextValue,at];
      const settingsWriteGuard=bindAbort(writtenConfigGuard,writtenConfigParams);
      const mirrorUpdate=source==='scoped'
        ?env.DB.prepare("UPDATE clube_livro_atual SET titulo=?,autor=?,genero=?,paginas_total=?,prazo=?,xp_recompensa=?,pontos_recompensa=?,descricao=?,atualizado_em=? WHERE id='atual' AND ativo=1 AND status=? AND atualizado_em=? AND titulo=? AND COALESCE(autor,'')=? AND COALESCE(genero,'')=? AND paginas_total=? AND COALESCE(prazo,'')=? AND xp_recompensa=? AND COALESCE(pontos_recompensa,0)=? AND COALESCE(descricao,'')=? AND EXISTS(SELECT 1 FROM scoped_settings WHERE scope='global' AND owner_id='global' AND key=? AND value=? AND updated_at=?)").bind(title,author,genre,pages,deadline||null,xp,points,description,at,mirror.status,mirror.atualizado_em,mirror.titulo,mirror.autor||'',mirror.genero||'',mirror.paginas_total,mirror.prazo||'',mirror.xp_recompensa,mirror.pontos_recompensa||0,mirror.descricao||'',CONFIG_KEY,nextValue,at)
        :env.DB.prepare("UPDATE clube_livro_atual SET titulo=?,autor=?,genero=?,paginas_total=?,prazo=?,xp_recompensa=?,pontos_recompensa=?,descricao=?,atualizado_em=? WHERE id='atual' AND ativo=1 AND status=? AND atualizado_em=? AND titulo=? AND COALESCE(autor,'')=? AND COALESCE(genero,'')=? AND paginas_total=? AND COALESCE(prazo,'')=? AND xp_recompensa=? AND COALESCE(pontos_recompensa,0)=? AND COALESCE(descricao,'')=? AND EXISTS(SELECT 1 FROM app_configuracoes WHERE usuario_id=? AND id=? AND chave=? AND valor=? AND atualizado_em=?)").bind(title,author,genre,pages,deadline||null,xp,points,description,at,mirror.status,mirror.atualizado_em,mirror.titulo,mirror.autor||'',mirror.genero||'',mirror.paginas_total,mirror.prazo||'',mirror.xp_recompensa,mirror.pontos_recompensa||0,mirror.descricao||'',record?.usuario_id,record?.id,CONFIG_KEY,nextValue,at);
      const completeMirrorGuard="EXISTS(SELECT 1 FROM clube_livro_atual WHERE id='atual' AND ativo=1 AND status=? AND atualizado_em=? AND titulo=? AND COALESCE(autor,'')=? AND COALESCE(genero,'')=? AND paginas_total=? AND COALESCE(prazo,'')=? AND xp_recompensa=? AND COALESCE(pontos_recompensa,0)=? AND COALESCE(descricao,'')=?)";
      const completeParams=[...writtenConfigParams,mirror.status,at,title,author,genre,pages,deadline||'',xp,points,description];
      const completionGuard=bindAbort(writtenConfigGuard+" AND "+completeMirrorGuard,completeParams);
      try{await env.DB.batch([transactionGuard,settingsUpdate,settingsWriteGuard,mirrorUpdate,completionGuard])}
      catch(error){if(String(error?.message||error).includes('CHECK constraint failed'))throw new DomainError('O livro ou a configuração do ciclo mudou durante o salvamento; atualize os dados antes de tentar de novo.',409);throw error}
      return reply(headers,{cycle_id:cycle,active,already_set:false,updated_at:at});
    }
    if(url.pathname==='/api/v1/admin/club/participants/progress'&&request.method==='POST'){
      requireAdmin(context);
      const b=await body(request,8192),cycle=text(b.cycle_id,160,'Identificador do ciclo',true),userId=text(b.ref||b.user_id||b.usuario_id,160,'Participante',true);
      const {record,source,config}=await clubCycleConfigRecord(env.DB),active=config.active;
      if(!active||String(active.id||'')!==cycle||active.status&&!['active','ativo','em_andamento'].includes(String(active.status).toLowerCase()))throw new DomainError('O ciclo solicitado não está ativo.',409);
      if(String(active.mode||'single')!=='single')throw new DomainError('A correção de progresso neste canário cobre apenas ciclos de livro único.',409);
      const book=await first(env.DB,"SELECT paginas_total,ativo,status FROM clube_livro_atual WHERE id='atual' LIMIT 1");
      if(!book||Number(book.ativo)===0||/encerr|arquiv|inativ/i.test(String(book.status||'')))throw new DomainError('O Livro do Clube ativo não está disponível.',409);
      const total=Math.max(1,Number(book.paginas_total)||1),page=integer(b.page,0,total,'Página atual'),progress=Math.round(page/total*100);
      const rows=await all(env.DB,"SELECT id,ciclo_id,usuario_nome,pagina_atual,progresso_pct,finalizado,recompensa_recebida,xp_recebido,criado_em,atualizado_em FROM clube_livro_participantes WHERE livro_id='atual' AND usuario_id=? ORDER BY atualizado_em DESC,id LIMIT 3",userId);
      if(rows.length>1)throw new DomainError('Há participações D1 duplicadas; peça a reconciliação antes de corrigir o progresso.',409);
      const row=rows[0];if(!row)throw new DomainError('A participação D1 não foi encontrada.',404);
      if(String(row.ciclo_id||'')!==cycle)throw new DomainError('A participação D1 pertence a outro ciclo.',409);
      if(Number(row.finalizado)===1||Number(row.recompensa_recebida)===1)throw new DomainError('Desfaça a conclusão antes de corrigir uma leitura já concluída.',409);
      const members=Array.isArray(active.participants)?active.participants:[],matches=members.map((p,i)=>participantUserId(p)===userId?i:-1).filter(i=>i>=0);
      if(matches.length!==1)throw new DomainError(matches.length?'Há participações duplicadas na configuração; peça a reconciliação antes de corrigir o progresso.':'A configuração não contém esta participação; peça a reconciliação antes de corrigir o progresso.',409);
      const index=matches[0],member=members[index];
      if(member?.active===false)throw new DomainError('A participação está inativa neste ciclo.',409);
      if(member?.finished||member?.rewarded||Number(member?.finalizado)===1||Number(member?.recompensa_recebida)===1)throw new DomainError('Desfaça a conclusão antes de corrigir uma leitura já concluída.',409);
      const currentPage=Number(member.page??member.pagina_atual),currentProgress=Number(member.progress??member.progresso_pct);
      if(Number(row.pagina_atual)===page&&Number(row.progresso_pct)===progress&&currentPage===page&&currentProgress===progress)return reply(headers,{cycle_id:cycle,participant:row,already_set:true,total_pages:total});
      const at=stamp();members[index]={...member,page,progress,updatedAt:at};active.participants=members;
      const baseStats=clubStats(members,active.stats);
      active.stats={...baseStats,confirmed:members.filter(p=>p?.active!==false&&presentValue(p?.meeting?.confirmed)).length,present:members.filter(p=>p?.active!==false&&presentValue(p?.meeting?.present)).length};
      const nextValue=JSON.stringify(config),oldValue=typeof record?.value==='string'?record.value:JSON.stringify(record?.value??{}),oldUpdated=String(record?.updated_at||'');
      const configUpdate=source==='scoped'
        ?env.DB.prepare("UPDATE scoped_settings SET value=?,updated_at=? WHERE scope='global' AND owner_id='global' AND key=? AND value=? AND COALESCE(updated_at,'')=? AND EXISTS(SELECT 1 FROM clube_livro_participantes WHERE id=? AND livro_id='atual' AND ciclo_id=? AND usuario_id=? AND COALESCE(finalizado,0)=0 AND COALESCE(recompensa_recebida,0)=0)").bind(nextValue,at,CONFIG_KEY,oldValue,oldUpdated,row.id,cycle,userId)
        :env.DB.prepare("UPDATE app_configuracoes SET valor=?,atualizado_em=? WHERE usuario_id=? AND id=? AND chave=? AND valor=? AND COALESCE(atualizado_em,'')=? AND EXISTS(SELECT 1 FROM clube_livro_participantes WHERE id=? AND livro_id='atual' AND ciclo_id=? AND usuario_id=? AND COALESCE(finalizado,0)=0 AND COALESCE(recompensa_recebida,0)=0)").bind(nextValue,at,record?.usuario_id,record?.id,CONFIG_KEY,oldValue,oldUpdated,row.id,cycle,userId);
      const participantUpdate=source==='scoped'
        ?env.DB.prepare("UPDATE clube_livro_participantes SET pagina_atual=?,progresso_pct=?,atualizado_em=? WHERE id=? AND livro_id='atual' AND ciclo_id=? AND usuario_id=? AND COALESCE(finalizado,0)=0 AND COALESCE(recompensa_recebida,0)=0 AND EXISTS(SELECT 1 FROM scoped_settings WHERE scope='global' AND owner_id='global' AND key=? AND value=? AND updated_at=?)").bind(page,progress,at,row.id,cycle,userId,CONFIG_KEY,nextValue,at)
        :env.DB.prepare("UPDATE clube_livro_participantes SET pagina_atual=?,progresso_pct=?,atualizado_em=? WHERE id=? AND livro_id='atual' AND ciclo_id=? AND usuario_id=? AND COALESCE(finalizado,0)=0 AND COALESCE(recompensa_recebida,0)=0 AND EXISTS(SELECT 1 FROM app_configuracoes WHERE usuario_id=? AND id=? AND chave=? AND valor=? AND atualizado_em=?)").bind(page,progress,at,row.id,cycle,userId,record?.usuario_id,record?.id,CONFIG_KEY,nextValue,at);
      const saved=await env.DB.batch([configUpdate,participantUpdate]);
      if(Number(saved[0]?.meta?.changes)!==1||Number(saved[1]?.meta?.changes)!==1){
        const latest=await activeClubCycle(env.DB),latestMember=(latest.active?.participants||[]).filter(p=>participantUserId(p)===userId),latestRows=await all(env.DB,"SELECT id,ciclo_id,pagina_atual,progresso_pct,finalizado,recompensa_recebida FROM clube_livro_participantes WHERE livro_id='atual' AND usuario_id=? LIMIT 3",userId);
        if(latestMember.length===1&&latestRows.length===1&&String(latestRows[0].ciclo_id||'')===cycle&&Number(latestRows[0].pagina_atual)===page&&Number(latestRows[0].progresso_pct)===progress&&Number(latestMember[0].page??latestMember[0].pagina_atual)===page&&Number(latestMember[0].progress??latestMember[0].progresso_pct)===progress)return reply(headers,{cycle_id:cycle,participant:latestRows[0],already_set:true,total_pages:total});
        throw new DomainError('A configuração ou participação mudou; atualize os dados antes de corrigir o progresso.',409);
      }
      const savedRow=await first(env.DB,"SELECT id,livro_id,ciclo_id,usuario_id,usuario_nome,pagina_atual,progresso_pct,finalizado,recompensa_recebida,xp_recebido,criado_em,atualizado_em FROM clube_livro_participantes WHERE id=? AND livro_id='atual' AND ciclo_id=? AND usuario_id=? LIMIT 1",row.id,cycle,userId);
      if(!savedRow||Number(savedRow.pagina_atual)!==page||Number(savedRow.progresso_pct)!==progress)throw new DomainError('O progresso corrigido não foi confirmado no D1.',409);
      return reply(headers,{cycle_id:cycle,participant:savedRow,already_set:false,total_pages:total});
    }
    if(url.pathname==='/api/v1/club/participants'&&request.method==='GET'){
      const cycle=text(url.searchParams.get('cycle_id')||'',160,'Identificador do ciclo',true),config=await activeClubCycle(env.DB),active=config.active;
      if(!active||String(active.id||'')!==cycle)throw new DomainError('O ciclo solicitado não é o ciclo ativo.',409);
      const rows=await all(env.DB,"SELECT id,livro_id,ciclo_id,usuario_id,usuario_nome,pagina_atual,progresso_pct,finalizado,recompensa_recebida,xp_recebido,criado_em,atualizado_em FROM clube_livro_participantes WHERE livro_id='atual' AND ciclo_id=? ORDER BY atualizado_em DESC,id LIMIT 300",cycle);
      return reply(headers,{cycle_id:cycle,items:rows,count:rows.length});
    }
    if(url.pathname==='/api/v1/club/participants/me'&&request.method==='PUT'){
      const b=await body(request,8192),cycle=text(b.cycle_id,160,'Identificador do ciclo',true);
      const target=String(b.user_id||b.usuario_id||uid);if(target!==uid)throw new DomainError('Você só pode gravar seu próprio progresso.',403);
      const config=await activeClubCycle(env.DB),active=config.active;
      if(!active||String(active.id||'')!==cycle)throw new DomainError('O ciclo solicitado não é o ciclo ativo.',409);
      if(String(active.mode||'single')!=='single')throw new DomainError('A sincronização de progresso está disponível neste canário apenas para o ciclo de livro único.',409);
      const book=await first(env.DB,"SELECT id,paginas_total,ativo,status FROM clube_livro_atual WHERE id='atual' LIMIT 1");
      if(!book||Number(book.ativo)===0||/encerr|arquiv|inativ/i.test(String(book.status||'')))throw new DomainError('O Livro do Clube ativo não está disponível.',409);
      const total=Math.max(1,Number(book.paginas_total)||1),page=integer(b.page,0,total,'Página atual'),progress=Math.max(0,Math.min(100,Math.round(page/total*100))),stampNow=stamp();
      const user=await first(env.DB,'SELECT nome,email FROM usuarios WHERE id=? LIMIT 1',uid),name=String(user?.nome||user?.email?.split('@')[0]||'Membro');
      let participant=await first(env.DB,"SELECT id,ciclo_id,pagina_atual,progresso_pct,finalizado,recompensa_recebida FROM clube_livro_participantes WHERE livro_id='atual' AND usuario_id=? LIMIT 1",uid),created=false;
      if(participant&&Number(participant.finalizado)===1||participant&&Number(participant.recompensa_recebida)===1)throw new DomainError('A leitura deste ciclo já foi concluída e não pode ser alterada.',409);
      if(participant&&String(participant.ciclo_id||'')!==cycle){
        if(!isCurrentParticipant(config,uid)||!['','legacy_v511'].includes(String(participant.ciclo_id||'')))throw new DomainError('Já existe um registro de outro ciclo para esta conta. A administração precisa reconciliá-lo antes de continuar.',409);
        const moved=await env.DB.prepare("UPDATE clube_livro_participantes SET ciclo_id=?,pagina_atual=?,progresso_pct=?,usuario_nome=?,atualizado_em=? WHERE id=? AND usuario_id=? AND COALESCE(ciclo_id,'')=? AND COALESCE(finalizado,0)=0 AND COALESCE(recompensa_recebida,0)=0 AND EXISTS(SELECT 1 FROM clube_livro_atual WHERE id='atual' AND ativo=1 AND paginas_total=?)").bind(cycle,page,progress,name,stampNow,participant.id,uid,participant.ciclo_id||'',total).run();
        if(Number(moved.meta?.changes)!==1)throw new DomainError('A reconciliação da participação não foi confirmada.',409);
      }else if(!participant){
        const id=crypto.randomUUID();
        const inserted=await env.DB.prepare("INSERT OR IGNORE INTO clube_livro_participantes(id,livro_id,usuario_id,usuario_nome,pagina_atual,progresso_pct,xp_recebido,criado_em,atualizado_em,finalizado,recompensa_recebida,ciclo_id) SELECT ?,'atual',?,?,?,?,0,?,?,0,0,? WHERE EXISTS(SELECT 1 FROM clube_livro_atual WHERE id='atual' AND ativo=1 AND paginas_total=?)").bind(id,uid,name,page,progress,stampNow,stampNow,cycle,total).run();
        created=Number(inserted.meta?.changes)===1;
      }
      participant=await first(env.DB,"SELECT id,livro_id,ciclo_id,usuario_id,usuario_nome,pagina_atual,progresso_pct,finalizado,recompensa_recebida,xp_recebido,criado_em,atualizado_em FROM clube_livro_participantes WHERE livro_id='atual' AND usuario_id=? LIMIT 1",uid);
      if(!participant||String(participant.ciclo_id||'')!==cycle)throw new DomainError('A participação pertence a outro ciclo e não foi alterada.',409);
      if(!created&&(Number(participant.pagina_atual)!==page||String(participant.atualizado_em||'')!==stampNow)){
        const saved=await env.DB.prepare("UPDATE clube_livro_participantes SET pagina_atual=?,progresso_pct=?,usuario_nome=?,atualizado_em=? WHERE id=? AND usuario_id=? AND ciclo_id=? AND COALESCE(finalizado,0)=0 AND COALESCE(recompensa_recebida,0)=0 AND EXISTS(SELECT 1 FROM clube_livro_atual WHERE id='atual' AND ativo=1 AND paginas_total=?)").bind(page,progress,name,stampNow,participant.id,uid,cycle,total).run();
        if(Number(saved.meta?.changes)!==1)throw new DomainError('O progresso não foi confirmado.',409);
        participant=await first(env.DB,"SELECT id,livro_id,ciclo_id,usuario_id,usuario_nome,pagina_atual,progresso_pct,finalizado,recompensa_recebida,xp_recebido,criado_em,atualizado_em FROM clube_livro_participantes WHERE id=? AND usuario_id=? AND ciclo_id=? LIMIT 1",participant.id,uid,cycle);
      }
      return reply(headers,{participant,created,cycle_id:cycle,total_pages:total},created?201:200);
    }
    throw new DomainError('Método não permitido.',405);
  });
}

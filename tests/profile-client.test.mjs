import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
function context() {
  const c={URL,URLSearchParams,Headers,FormData,Blob,File,AbortController,setTimeout,clearTimeout,location:{search:''},fetch:async()=>{throw new Error('No network expected')}};
  c.window=c;c.globalThis=c;vm.createContext(c);
  for(const f of ['entrelinhas-api-client.js','entrelinhas-profile-data.js'])vm.runInContext(readFileSync(new URL('../cloudflare/'+f,import.meta.url),'utf8'),c);
  return c;
}
function auth(){return{getSession:async()=>({data:{session:{user:{id:'alice'},access_token:'private-test-token'}}})}}
test('client uses the verified hostname, bearer auth and multipart headers',async()=>{
  const c=context(),calls=[],api=c.EntreLinhasCloudflareApi.create({client:{auth:auth()},fetch:async(url,init)=>{calls.push({url,init});return Response.json({ok:true,profile:{id:'alice'}})}});
  await api.updateMe({bio:''});await api.uploadFile(new File(['abc'],'photo.png',{type:'image/png'}),'avatar');
  await api.getGlobalSetting('meta_semanal');await api.saveGlobalSetting('meta_semanal',{target:90});await api.saveReading({book_id:'book',current_page:8});await api.awardDailyEpub('2026-11-11');await api.getMonthlyProgress('2026-11');await api.awardPeriod('monthly','2026-11');await api.listChallenges();await api.createChallenge({title:'Desafio'});await api.updateChallenge('ch-1',{title:'Atualizado'});await api.removeChallenge('ch-1');
  await api.listClubMural('?include_inactive=1');await api.createClubPost({title:'Aviso'});await api.updateClubPost('post-1',{pinned:true});await api.removeClubPost('post-1');await api.reactToClubPost('post-1',true);await api.reactToClubPost('post-1',false);await api.addClubParticipant('alice','cycle-1');await api.setClubParticipantProgress('alice','cycle-1',42);await api.updateClubCycleMeeting('cycle-1',{theme:'Novo tema'});await api.joinClubCycle('cycle-1');await api.setClubMeetingConfirmation('cycle-1',true);
  await api.listAlbums('?limit=200');await api.createAlbum({name:'Encontro'});await api.updateAlbum('a/b',{locked:false});await api.listPhotos('a/b','&limit=300');await api.uploadClubPhoto(new File(['img'],'foto.png',{type:'image/png'}));await api.addClubPhoto('a/b','file-1');await api.removeClubPhoto('photo-1');await api.getClubPhoto('photo-1');
  assert.equal(calls[0].url,'https://entrelinhas-api-staging.lucasviniciusfk.workers.dev/api/v1/me');
  assert.equal(calls[0].init.headers.get('Authorization'),'Bearer private-test-token');
  assert.equal(calls[1].init.headers.has('Content-Type'),false);
  assert.deepEqual(calls.slice(2).map(x=>x.url.replace('https://entrelinhas-api-staging.lucasviniciusfk.workers.dev','')),[
    '/api/v1/settings/global/meta_semanal','/api/v1/settings/global/meta_semanal','/api/v1/reading','/api/v1/rewards/daily-epub','/api/v1/progress/monthly?period=2026-11','/api/v1/rewards/period','/api/v1/challenges?definitions_only=1','/api/v1/challenges','/api/v1/challenges/ch-1','/api/v1/challenges/ch-1',
    '/api/v1/club/mural?include_inactive=1','/api/v1/club/mural','/api/v1/club/mural/post-1','/api/v1/club/mural/post-1','/api/v1/club/mural/post-1/reaction','/api/v1/club/mural/post-1/reaction','/api/v1/admin/club/participants/add','/api/v1/admin/club/participants/progress','/api/v1/admin/club/cycle/meeting','/api/v1/club/participants/join','/api/v1/club/participants/meeting-confirmation',
    '/api/v1/club/albums?limit=200','/api/v1/club/albums','/api/v1/club/albums/a%2Fb','/api/v1/club/albums/photos?album_id=a%2Fb&limit=300','/api/v1/files/upload','/api/v1/club/albums/photos','/api/v1/club/albums/photos/photo-1','/api/v1/club/albums/photos/photo-1/content'
  ]);
  const progressCall=calls.find(x=>new URL(x.url).pathname==='/api/v1/admin/club/participants/progress');assert.equal(progressCall.init.method,'POST');assert.deepEqual(JSON.parse(progressCall.init.body),{ref:'alice',cycle_id:'cycle-1',page:42});
  const meetingCall=calls.find(x=>new URL(x.url).pathname==='/api/v1/admin/club/cycle/meeting');assert.equal(meetingCall.init.method,'PATCH');assert.deepEqual(JSON.parse(meetingCall.init.body),{cycle_id:'cycle-1',meeting:{theme:'Novo tema'}});
});
test('club mural canary reads and writes only through the authenticated Worker client',async()=>{
  const c=context(),calls=[];c.location.search='?cf_mural=1';c.supabaseClient={auth:auth()};
  c.fetch=async(url,init)=>{calls.push({url,init});return Response.json({ok:true,posts:[],reactions:[]})};
  vm.runInContext(readFileSync(new URL('../cloudflare/entrelinhas-data-canaries.js',import.meta.url),'utf8'),c);
  const data=await c.EntreLinhasDataCanaries.readClubMural(true);assert.equal(data.ok,true);
  await c.EntreLinhasDataCanaries.saveClubPost('',{title:'Aviso'});await c.EntreLinhasDataCanaries.pinClubPost('post-1',true);await c.EntreLinhasDataCanaries.removeClubPost('post-1');await c.EntreLinhasDataCanaries.reactToClubPost('post-1',true);
  assert.equal(calls.length,5);assert.ok(calls.every(call=>call.init.headers.get('Authorization')==='Bearer private-test-token'));
  assert.deepEqual(calls.map(call=>new URL(call.url).pathname),['/api/v1/club/mural','/api/v1/club/mural','/api/v1/club/mural/post-1','/api/v1/club/mural/post-1','/api/v1/club/mural/post-1/reaction']);
});
test('club gallery canary fetches private photo bytes with the authenticated Worker client',async()=>{
  const c=context(),calls=[];c.location.search='?cf_albums=1';c.supabaseClient={auth:auth()};
  c.fetch=async(url,init)=>{calls.push({url,init});if(url.includes('/api/v1/club/albums?'))return Response.json({ok:true,items:[{id:'album',nome:'Encontro',ativo:1}]});if(url.includes('/api/v1/club/albums/photos?'))return Response.json({ok:true,items:[{id:'photo',album_id:'album',usuario_id:'alice',origem_arquivo:'r2-private-v1',storage_path:'asset',url:'private://asset'}]});if(url.endsWith('/api/v1/club/albums/photos/photo/content'))return new Response(new Blob(['img'],{type:'image/png'}),{status:200});throw new Error('Unexpected request '+url)};
  vm.runInContext(readFileSync(new URL('../cloudflare/entrelinhas-data-canaries.js',import.meta.url),'utf8'),c);
  const result=await c.EntreLinhasDataCanaries.readClubGallery();
  assert.equal(result.albums.length,1);assert.equal(result.photos.length,1);assert.match(result.photos[0].url,/^blob:/);assert.equal(result.photos[0].foto_url,result.photos[0].url);
  assert.equal(calls.length,3);assert.ok(calls.every(call=>call.init.headers.get('Authorization')==='Bearer private-test-token'));
});
test('club admin finish canary uses the active D1 cycle endpoint and refreshes its manager',async()=>{
  const c=context(),calls=[];c.location.search='?cf_club_cycle=1&cf_admin=1';c.supabaseClient={auth:auth()};let legacyCalls=0,managerRefreshes=0;
  c.prettyInfo=()=>{};c.render=()=>{};c.entrelV434AdminToggleFinish=()=>{legacyCalls++};c.entrelV434ManageParticipants=async()=>{managerRefreshes++};
  c.fetch=async(url,init)=>{calls.push({url,init});if(url.endsWith('/api/v1/settings/global/clube_ciclo_flexivel_v434'))return Response.json({ok:true,row:{valor:{active:{id:'cycle-live',mode:'single'}}}});if(url.includes('/api/v1/club/participants?'))return Response.json({ok:true,items:[{id:'participant-alice',usuario_id:'alice',ciclo_id:'cycle-live',finalizado:0}]});if(url.endsWith('/api/v1/admin/club/finish-participant'))return Response.json({ok:true,applied:true,xp_added:25,points_added:10});throw new Error('Unexpected request '+url)};
  vm.runInContext(readFileSync(new URL('../cloudflare/entrelinhas-data-canaries.js',import.meta.url),'utf8'),c);
  assert.equal(await c.entrelV434AdminToggleFinish('alice'),true);assert.equal(legacyCalls,0);assert.equal(managerRefreshes,1);assert.equal(calls.length,3);
  assert.ok(calls.every(call=>call.init.headers.get('Authorization')==='Bearer private-test-token'));
  assert.equal(calls[2].init.method,'POST');assert.deepEqual(JSON.parse(calls[2].init.body),{ref:'alice',cycle_id:'cycle-live',action:'finish'});
});
test('club attendance canary sets presence through the authenticated Worker client',async()=>{
  const c=context(),calls=[];c.location.search='?cf_club_cycle=1&cf_admin=1';c.supabaseClient={auth:auth()};let legacyCalls=0,managerRefreshes=0;
  c.prettyInfo=()=>{};c.render=()=>{};c.entrelV434TogglePresence=()=>{legacyCalls++};c.entrelV434ManageParticipants=async()=>{managerRefreshes++};
  const value={active:{id:'cycle-live',mode:'single',participants:[{userId:'alice',meeting:{present:false}}]}};
  c.fetch=async(url,init)=>{calls.push({url,init});if(url.endsWith('/api/v1/settings/global/clube_ciclo_flexivel_v434'))return Response.json({ok:true,row:{valor:value}});if(url.includes('/api/v1/club/participants?'))return Response.json({ok:true,items:[{id:'participant-alice',usuario_id:'alice',ciclo_id:'cycle-live'}]});if(url.endsWith('/api/v1/admin/club/participants/presence'))return Response.json({ok:true,participant:{present:true},already_set:false});throw new Error('Unexpected request '+url)};
  vm.runInContext(readFileSync(new URL('../cloudflare/entrelinhas-data-canaries.js',import.meta.url),'utf8'),c);
  assert.equal(await c.entrelV434TogglePresence('alice'),true);assert.equal(legacyCalls,0);assert.equal(managerRefreshes,1);assert.equal(calls.length,3);
  assert.ok(calls.every(call=>call.init.headers.get('Authorization')==='Bearer private-test-token'));
  assert.equal(calls[2].init.method,'POST');assert.deepEqual(JSON.parse(calls[2].init.body),{ref:'alice',cycle_id:'cycle-live',present:true});
});
test('club participant removal canary preserves the confirmed D1 result and refreshes its manager',async()=>{
  const c=context(),calls=[];c.location.search='?cf_club_cycle=1&cf_admin=1';c.supabaseClient={auth:auth()};let legacyCalls=0,managerRefreshes=0;
  c.prettyInfo=()=>{};c.render=()=>{};c.__entrelV434RemoveTarget='alice';c.entrelV434ConfirmRemoveParticipant=()=>{legacyCalls++};c.entrelV434ManageParticipants=async()=>{managerRefreshes++};
  const value={active:{id:'cycle-live',mode:'single',participants:[{userId:'alice'}],removedUserIds:[]}};
  c.fetch=async(url,init)=>{calls.push({url,init});if(url.endsWith('/api/v1/settings/global/clube_ciclo_flexivel_v434'))return Response.json({ok:true,row:{valor:value}});if(url.includes('/api/v1/club/participants?'))return Response.json({ok:true,items:[{id:'participant-alice',usuario_id:'alice',ciclo_id:'cycle-live'}]});if(url.endsWith('/api/v1/admin/club/participants/remove'))return Response.json({ok:true,participant:{id:'participant-alice',user_id:'alice',removed:true},already_removed:false});throw new Error('Unexpected request '+url)};
  vm.runInContext(readFileSync(new URL('../cloudflare/entrelinhas-data-canaries.js',import.meta.url),'utf8'),c);
  assert.equal(await c.entrelV434ConfirmRemoveParticipant(),true);assert.equal(legacyCalls,0);assert.equal(managerRefreshes,1);assert.equal(calls.length,3);
  assert.ok(calls.every(call=>call.init.headers.get('Authorization')==='Bearer private-test-token'));
  assert.equal(calls[2].init.method,'POST');assert.deepEqual(JSON.parse(calls[2].init.body),{ref:'alice',cycle_id:'cycle-live'});
});
test('club participant addition canary writes only through the authenticated Worker and refreshes its manager',async()=>{
  const c=context(),calls=[];c.location.search='?cf_club_cycle=1&cf_admin=1';c.supabaseClient={auth:auth()};let legacyCalls=0,managerRefreshes=0;
  c.prettyInfo=()=>{};c.render=()=>{};c.entrelV434AdminAdd=()=>{legacyCalls++};c.entrelV434ManageParticipants=async()=>{managerRefreshes++};
  c.fetch=async(url,init)=>{calls.push({url,init});if(url.endsWith('/api/v1/settings/global/clube_ciclo_flexivel_v434'))return Response.json({ok:true,row:{valor:{active:{id:'cycle-live',mode:'single'}}}});if(url.endsWith('/api/v1/admin/club/participants/add'))return Response.json({ok:true,participant:{id:'participant-alice',usuario_id:'alice',pagina_atual:0,progresso_pct:0},already_added:false}, {status:201});throw new Error('Unexpected request '+url)};
  vm.runInContext(readFileSync(new URL('../cloudflare/entrelinhas-data-canaries.js',import.meta.url),'utf8'),c);
  assert.equal(await c.entrelV434AdminAdd('alice'),true);assert.equal(legacyCalls,0);assert.equal(managerRefreshes,1);assert.equal(calls.length,2);
  assert.ok(calls.every(call=>call.init.headers.get('Authorization')==='Bearer private-test-token'));
  assert.equal(calls[1].init.method,'POST');assert.deepEqual(JSON.parse(calls[1].init.body),{ref:'alice',cycle_id:'cycle-live'});
});
test('club admin progress canary sends the requested page with the authenticated Worker client',async()=>{
  const c=context(),calls=[];c.location.search='?cf_club_cycle=1&cf_admin=1';c.supabaseClient={auth:auth()};
  c.fetch=async(url,init)=>{calls.push({url,init});return Response.json({ok:true,participant:{id:'participant-alice',pagina_atual:42,progresso_pct:21}})};
  vm.runInContext(readFileSync(new URL('../cloudflare/entrelinhas-data-canaries.js',import.meta.url),'utf8'),c);
  const result=await c.EntreLinhasDataCanaries.saveAdminClubParticipantProgress('alice','cycle-live',42);
  assert.equal(result.participant.pagina_atual,42);assert.equal(calls.length,1);assert.equal(new URL(calls[0].url).pathname,'/api/v1/admin/club/participants/progress');assert.equal(calls[0].init.method,'POST');assert.equal(calls[0].init.headers.get('Authorization'),'Bearer private-test-token');assert.deepEqual(JSON.parse(calls[0].init.body),{ref:'alice',cycle_id:'cycle-live',page:42});
  const memberContext=context();memberContext.location.search='?cf_club_cycle=1';memberContext.supabaseClient={auth:auth()};vm.runInContext(readFileSync(new URL('../cloudflare/entrelinhas-data-canaries.js',import.meta.url),'utf8'),memberContext);
  await assert.rejects(()=>memberContext.EntreLinhasDataCanaries.saveAdminClubParticipantProgress('alice','cycle-live',42),/Ative cf_admin/);
});
test('club admin meeting canary writes only with both admin and cycle flags',async()=>{
  const c=context(),calls=[];c.location.search='?cf_club_cycle=1&cf_admin=1';c.supabaseClient={auth:auth()};c.fetch=async(url,init)=>{calls.push({url,init});return Response.json({ok:true,meeting:{theme:'Tema novo'},already_set:false})};
  vm.runInContext(readFileSync(new URL('../cloudflare/entrelinhas-data-canaries.js',import.meta.url),'utf8'),c);
  const saved=await c.EntreLinhasDataCanaries.saveAdminClubMeeting('cycle-live',{theme:'Tema novo'});assert.equal(saved.meeting.theme,'Tema novo');assert.equal(calls.length,1);assert.equal(new URL(calls[0].url).pathname,'/api/v1/admin/club/cycle/meeting');assert.equal(calls[0].init.method,'PATCH');assert.equal(calls[0].init.headers.get('Authorization'),'Bearer private-test-token');assert.deepEqual(JSON.parse(calls[0].init.body),{cycle_id:'cycle-live',meeting:{theme:'Tema novo'}});
  const member=context();member.location.search='?cf_club_cycle=1';member.supabaseClient={auth:auth()};vm.runInContext(readFileSync(new URL('../cloudflare/entrelinhas-data-canaries.js',import.meta.url),'utf8'),member);await assert.rejects(()=>member.EntreLinhasDataCanaries.saveAdminClubMeeting('cycle-live',{theme:'Tema novo'}),/Ative cf_admin/);
});
test('club admin book-cycle canary writes only with both admin and cycle flags',async()=>{
  const c=context(),calls=[];c.location.search='?cf_club_cycle=1&cf_admin=1';c.supabaseClient={auth:auth()};c.fetch=async(url,init)=>{calls.push({url,init});return Response.json({ok:true,active:{id:'cycle-live'},already_set:false})};
  vm.runInContext(readFileSync(new URL('../cloudflare/entrelinhas-data-canaries.js',import.meta.url),'utf8'),c);
  const payload={settings:{name:'Ciclo novo'},book:{title:'Livro novo'}};const saved=await c.EntreLinhasDataCanaries.saveAdminClubBookCycle('cycle-live',payload);assert.equal(saved.active.id,'cycle-live');assert.equal(new URL(calls[0].url).pathname,'/api/v1/admin/club/cycle/book');assert.equal(calls[0].init.method,'PATCH');assert.equal(calls[0].init.headers.get('Authorization'),'Bearer private-test-token');assert.deepEqual(JSON.parse(calls[0].init.body),{cycle_id:'cycle-live',...payload});
  const member=context();member.location.search='?cf_club_cycle=1';member.supabaseClient={auth:auth()};vm.runInContext(readFileSync(new URL('../cloudflare/entrelinhas-data-canaries.js',import.meta.url),'utf8'),member);await assert.rejects(()=>member.EntreLinhasDataCanaries.saveAdminClubBookCycle('cycle-live',payload),/Ative cf_admin/);
});
test('cycle editor routes meeting and book-cycle changes separately and rejects mixed edits and uploads',async()=>{
  const c=context(),calls=[],bookCalls=[],messages=[],values={currentTitle:'Livro',currentAuthor:'Autora',currentGenre:'Romance',currentPages:'300',currentDescription:'Descrição do livro',entrelV434Name:'Ciclo',entrelV434Mode:'single',entrelV434Start:'2026-12-01',entrelV434Deadline:'2026-12-30',entrelV434Xp:'25',entrelV434Points:'10',entrelV434MeetingName:'Encontro',entrelV434MeetingTheme:'Tema novo',entrelV434MeetingDate:'2026-12-20',entrelV434MeetingTime:'18:00',entrelV434MeetingEnd:'20:00',entrelV434MeetingPlace:'Biblioteca',entrelV434MeetingDescription:'Dinâmica',entrelV434Dress:'Casual',entrelV434Bring:'Livro',entrelV434ConfirmDeadline:'2026-12-18',entrelV434Album:'album'};
  c.writing=false;c.isAdm=()=>true;c.s=value=>String(value||'');c.n=value=>Number(value)||0;c.val=id=>values[id]??'';c.clone=value=>JSON.parse(JSON.stringify(value));c.today=()=> '2026-12-04';c.S={active:{id:'cycle-live',mode:'single',name:'Ciclo',startedAt:'2026-12-01',deadline:'2026-12-30',xp:25,points:10,book:{title:'Livro',author:'Autora',genre:'Romance',pages:300,description:'Descrição do livro',cover:'cover',epub:'book.epub',fileName:'book.epub'},meeting:{name:'Encontro',theme:'Tema antigo',date:'2026-12-20',time:'18:00',endTime:'20:00',place:'Biblioteca',description:'Dinâmica',dressCode:'Casual',bring:'Livro',confirmDeadline:'2026-12-18',cover:'meeting-cover',albumId:'album'}}};
  c.EntreLinhasDataCanaries={enabled:flag=>flag==='cf_club_cycle'||flag==='cf_admin',saveAdminClubMeeting:async(cycle,meeting)=>{calls.push({cycle,meeting});return{ok:true,meeting}},saveAdminClubBookCycle:async(cycle,value)=>{bookCalls.push({cycle,value});return{ok:true,active:{...c.S.active,name:value.settings.name,startedAt:value.settings.started_at,deadline:value.settings.deadline,xp:value.settings.xp,points:value.settings.points,book:{...c.S.active.book,...value.book}}}}};c.recalcActive=()=>{};c.closeSafe=()=>{};c.renderSafe=()=>{};c.info=(...args)=>messages.push(args);
  const line=readFileSync(new URL('../index.html',import.meta.url),'utf8').split(/\r?\n/).find(item=>item.includes('window.entrelV434SaveCycle=async function(){var cf=')&&item.includes('saveClubCycleV434Original.apply'));
  assert.ok(line,'cycle editor Cloudflare wrapper is present');assert.equal(line.includes('window.save'),false);vm.runInContext(line,c);
  assert.equal(await c.entrelV434SaveCycle(),true);assert.equal(calls.length,1);assert.equal(calls[0].cycle,'cycle-live');assert.equal(calls[0].meeting.theme,'Tema novo');assert.equal(c.S.active.meeting.theme,'Tema novo');
  values.currentTitle='Novo livro';assert.equal(await c.entrelV434SaveCycle(),true);assert.equal(bookCalls.length,1);assert.equal(bookCalls[0].cycle,'cycle-live');assert.equal(bookCalls[0].value.book.title,'Novo livro');assert.equal(c.S.active.book.title,'Novo livro');
  values.currentTitle='Outro livro';values.entrelV434MeetingTheme='Tema conflituoso';assert.equal(await c.entrelV434SaveCycle(),false);assert.equal(bookCalls.length,1);assert.equal(calls.length,1);
  values.currentTitle='Novo livro';values.entrelV434MeetingTheme='Tema novo';c.__club163_current_file={name:'new.epub'};assert.equal(await c.entrelV434SaveCycle(),false);assert.equal(bookCalls.length,1);assert.equal(calls.length,1);assert.ok(messages.some(item=>item[0]==='Erro ao salvar ciclo'));
});
test('club self-join canary records membership through D1 and updates the local cycle view',async()=>{
  const c=context(),calls=[],applied=[];c.location.search='?cf_club_cycle=1';c.supabaseClient={auth:auth()};let legacyCalls=0;
  c.prettyInfo=()=>{};c.render=()=>{};c.joinClubMonthV163=()=>{legacyCalls++};
  c.entrelV434ApplyCloudflareClubParticipant=item=>{applied.push(item);return true};
  c.fetch=async(url,init)=>{calls.push({url,init});if(url.endsWith('/api/v1/settings/global/clube_ciclo_flexivel_v434'))return Response.json({ok:true,row:{valor:{active:{id:'cycle-live',mode:'single'}}}});if(url.endsWith('/api/v1/club/participants/join'))return Response.json({ok:true,participant:{id:'participant-alice',usuario_id:'alice',ciclo_id:'cycle-live',pagina_atual:0,progresso_pct:0},already_joined:false},{status:201});throw new Error('Unexpected request '+url)};
  vm.runInContext(readFileSync(new URL('../cloudflare/entrelinhas-data-canaries.js',import.meta.url),'utf8'),c);
  assert.equal(await c.joinClubMonthV163(),true);assert.equal(legacyCalls,0);assert.equal(applied.length,1);assert.equal(calls.length,2);
  assert.ok(calls.every(call=>call.init.headers.get('Authorization')==='Bearer private-test-token'));
  assert.equal(calls[1].init.method,'POST');assert.deepEqual(JSON.parse(calls[1].init.body),{cycle_id:'cycle-live'});
});
test('club meeting confirmation canary toggles the explicit state through the authenticated Worker',async()=>{
  const c=context(),calls=[],applied=[];c.location.search='?cf_club_cycle=1';c.supabaseClient={auth:auth()};let legacyCalls=0;
  c.prettyInfo=()=>{};c.render=()=>{};c.entrelV434ToggleMeetingConfirm=()=>{legacyCalls++};
  const value={active:{id:'cycle-live',mode:'single',participants:[{userId:'alice',meeting:{confirmed:false}}]}};
  c.entrelV434ApplyCloudflareMeetingConfirmation=item=>{applied.push(item);value.active.participants[0].meeting.confirmed=item.confirmed;return true};
  c.fetch=async(url,init)=>{calls.push({url,init});if(url.endsWith('/api/v1/me'))return Response.json({ok:true,profile:{id:'alice'}});if(url.endsWith('/api/v1/settings/global/clube_ciclo_flexivel_v434'))return Response.json({ok:true,row:{valor:value}});if(url.endsWith('/api/v1/club/participants/meeting-confirmation')){const body=JSON.parse(init.body);return Response.json({ok:true,participant:{id:'participant-alice',user_id:'alice',confirmed:body.confirmed,confirmed_at:body.confirmed?'2026-12-04T17:00:00Z':''},already_set:false})}throw new Error('Unexpected request '+url)};
  vm.runInContext(readFileSync(new URL('../cloudflare/entrelinhas-data-canaries.js',import.meta.url),'utf8'),c);
  assert.equal(await c.entrelV434ToggleMeetingConfirm(),true);assert.equal(await c.entrelV434ToggleMeetingConfirm(),true);assert.equal(legacyCalls,0);assert.equal(applied.length,2);assert.equal(applied[0].confirmed,true);assert.equal(applied[1].confirmed,false);
  assert.equal(calls.length,6);assert.ok(calls.every(call=>call.init.headers.get('Authorization')==='Bearer private-test-token'));
  assert.deepEqual(calls.filter(call=>call.url.endsWith('/api/v1/club/participants/meeting-confirmation')).map(call=>JSON.parse(call.init.body)),[{cycle_id:'cycle-live',confirmed:true},{cycle_id:'cycle-live',confirmed:false}]);
});
test('Cloudflare profile has one writer and never falls back after an ambiguous write',async()=>{
  const c=context(),calls=[];
  const facade=c.EntreLinhasProfileData.create({enabled:true,client:{auth:auth(),from(){throw new Error('Unexpected Supabase write')}},api:{
    getMe:async()=>({ok:true,profile:{id:'alice',nome:'Antes'}}),
    updateMe:async body=>{calls.push(body);throw Object.assign(new Error('Network failure'),{code:'NETWORK'})}
  }});
  await facade.load('alice');
  await assert.rejects(()=>facade.save('alice',{nome:'Depois',xp:9999,id:'bob'}),/Network failure/);
  assert.equal(facade.provider('alice'),'cloudflare');assert.deepEqual(JSON.parse(JSON.stringify(calls)),[{nome:'Depois'}]);
});
test('fallback is pinned before a write and authentication errors never downgrade',async()=>{
  const c=context();let writes=0;
  const query={select(){return this},eq(){return this},maybeSingle:async()=>({data:{id:'alice',nome:'Legacy'}}),single:async()=>({data:{id:'alice',nome:'Fallback'}})};
  const client={auth:auth(),from:()=>({select:()=>query,update:()=>{writes++;return query}})};
  const f=c.EntreLinhasProfileData.create({enabled:true,client,api:{getMe:async()=>{throw Object.assign(new Error('down'),{status:503})}}});
  await f.load('alice');await f.save('alice',{nome:'Fallback'});assert.equal(writes,1);assert.equal(f.provider('alice'),'supabase');
  const denied=c.EntreLinhasProfileData.create({enabled:true,client,api:{getMe:async()=>{throw Object.assign(new Error('denied'),{status:401})}}});
  await assert.rejects(()=>denied.load('alice'),/denied/);
  await assert.rejects(()=>f.save('bob',{nome:'Intruso'}),/próprio perfil/);
});
test('real frontend normalizer preserves cleared fields, false flags and zero balances',()=>{
  const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  const line=html.split(/\r?\n/).find(l=>l.startsWith('  function normalizeUser(row,fallback,au){'));
  const c={cleanName:x=>x,frameSlug:x=>x,num:x=>Number(x)||0};vm.createContext(c);vm.runInContext(line,c);
  const p=c.normalizeUser({id:'alice',nome:'Alice',bio:'',livro_favorito:'',foto_url:'',perfil_privado:false,biblioteca_publica:false,xp:0,pontos:0},{bio:'old',favoriteBook:'old',photo:'old',hidden:true,publicShelf:true,xp:90,pontos:20},{});
  assert.equal(p.bio,'');assert.equal(p.favoriteBook,'');assert.equal(p.photo,'');assert.equal(p.hidden,false);assert.equal(p.publicShelf,false);assert.equal(p.xp,0);assert.equal(p.pontos,0);
});

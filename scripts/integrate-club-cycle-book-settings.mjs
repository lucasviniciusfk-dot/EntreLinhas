import {readFileSync,writeFileSync} from 'node:fs';
const path=new URL('../index.html',import.meta.url),raw=readFileSync(path,'utf8'),newline=raw.includes('\r\n')?'\r\n':'\n';
let html=raw.replace(/\r\n/g,'\n');
const marker='/* CF_CLUB_CYCLE_BOOK_SETTINGS_V1 */';
if(!html.includes(marker)){
  const anchor="if(!sameCore)throw new Error('Neste canário, salve apenas os dados do encontro. Mudanças no livro, recompensa, nome ou datas do ciclo ainda não foram migradas.');var meeting={";
  const replacement="var previousMeeting=old.meeting||{},sameMeeting=s(previousMeeting.name||'')===s(val('entrelV434MeetingName'))&&s(previousMeeting.theme||'')===s(val('entrelV434MeetingTheme'))&&s(previousMeeting.date||'')===s(val('entrelV434MeetingDate'))&&s(previousMeeting.time||'')===s(val('entrelV434MeetingTime'))&&s(previousMeeting.endTime||'')===s(val('entrelV434MeetingEnd'))&&s(previousMeeting.place||'')===s(val('entrelV434MeetingPlace'))&&s(previousMeeting.description||'')===s(val('entrelV434MeetingDescription'))&&s(previousMeeting.dressCode||'')===s(val('entrelV434Dress'))&&s(previousMeeting.bring||'')===s(val('entrelV434Bring'))&&s(previousMeeting.confirmDeadline||'')===s(val('entrelV434ConfirmDeadline'))&&s(previousMeeting.albumId||'')===s(val('entrelV434Album'));if(!sameCore){if(!sameMeeting)throw new Error('Salve as alterações do livro/ciclo separadas dos dados do encontro.');var savedCycle=await cf.saveAdminClubBookCycle(old.id,{settings:{name:name,started_at:start,deadline:deadline,xp:xp,points:points},book:{title:book.title,author:book.author,genre:book.genre,pages:book.pages,description:book.description}});if(!savedCycle||!savedCycle.ok||!savedCycle.active)throw new Error(s(savedCycle&&savedCycle.error||'A edição do livro e do ciclo não foi confirmada no Cloudflare.'));Object.assign(old,savedCycle.active);S.active=old;recalcActive();try{if(window.data){data.monthBook={title:book.title,author:book.author,genre:book.genre,pages:book.pages,cover:book.cover,meetingDate:s(old.meeting&&old.meeting.date||''),location:s(old.meeting&&old.meeting.place||''),points:old.xp,syncedFromClub:true,emptyFromClub:false}}}catch(e){}closeSafe();S.at=0;renderSafe();info('Livro e ciclo atualizados','Os dados foram salvos no Cloudflare; o encontro foi preservado.');return true}var meeting={";
  if(html.split(anchor).length!==2)throw new Error('Active club-cycle save anchor missing or ambiguous.');
  html=html.replace(anchor,replacement);
  html=html.replace('</body>','<!-- '+marker+' -->\n</body>');
}
html=html.replace('Ative o acesso administrativo para editar o encontro.','Ative o acesso administrativo para editar o livro, o ciclo ou o encontro.');
html=html.replace('A edição pelo canário cobre apenas o encontro do ciclo ativo de livro único.','A edição pelo canário cobre apenas livro/ciclo e encontro do ciclo ativo de livro único.');
html=html.replace("info('Erro ao salvar encontro',s(e&&e.message||e))","info('Erro ao salvar ciclo',s(e&&e.message||e))");
writeFileSync(path,html.replace(/\n/g,newline));
console.log('Integrated the single-book cycle editor with its Cloudflare canary route.');

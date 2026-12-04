import {readFileSync,writeFileSync} from 'node:fs';
const htmlPath=new URL('../index.html',import.meta.url),apiPath=new URL('../cloudflare/entrelinhas-api-client.js',import.meta.url);
const newline=readFileSync(htmlPath,'utf8').includes('\r\n')?'\r\n':'\n';
let html=readFileSync(htmlPath,'utf8').replace(/\r\n/g,'\n');
let api=readFileSync(apiPath,'utf8').replace(/\r\n/g,'\n');
if(!api.includes('sendAdminNotification:')){
  const anchor="      markNotification: (key, action) => {\n        if (!['read','hide'].includes(action)) throw new TypeError('Ação inválida.');\n        return send('/api/v1/notifications/' + id(key) + '/' + action, 'POST', {});\n      },";
  if(api.split(anchor).length!==2)throw new Error('Cloudflare notification API anchor missing or ambiguous.');
  api=api.replace(anchor,anchor+"\n      sendAdminNotification: payload => send('/api/v1/admin/notifications', 'POST', payload),");
}
const marker='/* CF_ADMIN_NOTIFICATION_COMPOSER_V2 */';
if(!html.includes(marker)){
  const fn=html.indexOf('  async function sendNotification(testOnly){');
  const start=html.indexOf('      var c=sb();\n      if(!c||!navigator.onLine){',fn);
  const end=html.indexOf('\n\n      clearDraft();',start);
  if(fn<0||start<0||end<0)throw new Error('Admin notification composer write block missing.');
  const replacement=`      var cloudflareMode=new URLSearchParams(location.search).get('cf_notifications')==='1';
      if(cloudflareMode){
        if(new URLSearchParams(location.search).get('cf_admin')!=='1')throw new Error('Ative cf_admin=1 para usar o compositor administrativo no canário Cloudflare.');
        if(!window.EntreLinhasCloudflareApi)throw new Error('Cliente Cloudflare indisponível.');
        var sent=await window.EntreLinhasCloudflareApi.create().sendAdminNotification({id:id,target_id:str(target),title:title,message:message,type:category,destination:destination,test_only:!!testOnly});
        if(!sent||!sent.ok)throw new Error('A notificação não foi confirmada no Cloudflare.');
        if(target==='all'||str(target)===uid())localNotification(Object.assign({},payload,{_online:true}));
      }else{
        var c=sb();
        if(!c||!navigator.onLine){
          if(target!=='all'&&str(target)!==uid()){
            throw new Error('Conecte-se à internet para enviar a outro membro.');
          }
          localNotification(payload);
        }else{
          var result=await c.from('app_notificacoes').insert(payload);
          if(result.error)throw result.error;

          if(target==='all'||str(target)===uid()){
            localNotification(Object.assign({},payload,{_online:true}));
          }
        }
      }`;
  html=html.slice(0,start)+replacement+html.slice(end);
  html=html.replace("        testOnly\n          ? 'O aviso de teste foi enviado somente para sua conta.'\n          : 'A notificação foi publicada para '+targetName()+'.'", "        testOnly\n          ? (cloudflareMode?'O aviso de teste foi registrado somente na sua área de notificações.':'O aviso de teste foi enviado somente para sua conta.')\n          : (cloudflareMode?'A notificação foi registrada na área de notificações de '+targetName()+'. O envio por push não está ativo no canário.':'A notificação foi publicada para '+targetName()+'.')");
  const close='</body>';
  if(html.split(close).length!==2)throw new Error('Expected one body closing tag.');
  html=html.replace(close,'<!-- '+marker+' -->\n'+close);
}
writeFileSync(apiPath,api);
writeFileSync(htmlPath,html.replace(/\n/g,newline));
console.log('Integrated admin notification composition with the opt-in Cloudflare route.');

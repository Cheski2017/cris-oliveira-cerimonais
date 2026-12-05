import {validateList} from '../model.mjs';
import {downloadXlsx} from '../xlsx.mjs';
import {API_BASE,CLIENT_ORIGIN,ADMIN_ORIGIN} from '../settings.mjs';
const $=id=>document.getElementById(id), node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
let nextBefore=null,detail=null;
const notice=text=>{$('admin-notice').textContent=text;$('admin-notice').hidden=!text;};
const date=value=>value?new Date(value+'T12:00:00').toLocaleDateString('pt-BR'):'Data a definir';
async function api(path,options={}){
  let response;
  try{response=await fetch(API_BASE+path,{...options,headers:{'Content-Type':'application/json',...options.headers}});}
  catch{throw new Error('Não foi possível conectar ao painel. Confira sua conexão e tente novamente.');}
  if(!response.headers.get('Content-Type')?.includes('application/json'))throw new Error('O painel ainda não foi ativado. A ficha permite usar a lista neste dispositivo e baixar o XLSX.');
  const result=await response.json();
  if(!response.ok){if(response.status===401)showLogin();throw new Error(result.error||'Não foi possível acessar o painel.');}return result;
}
function showLogin(){ $('login-panel').hidden=false;$('admin-workspace').hidden=true;$('client-link').value='';$('new-link').hidden=true;detail=null; }
function showWorkspace(){ $('login-panel').hidden=true;$('admin-workspace').hidden=false; }
function showLink(id,token,title){
  const link=new URL('/convidados/',CLIENT_ORIGIN);link.searchParams.set('evento',id);link.hash=new URLSearchParams({chave:token}).toString();
  $('client-link').value=link.href;$('link-title').textContent=`Link da cliente · ${title}`;$('new-link').hidden=false;$('new-link').scrollIntoView({behavior:'smooth'});
}
async function loadEvents(append=false){
  try{
    const result=await api('/events'+(append&&nextBefore?`?before=${nextBefore}`:''));nextBefore=result.nextBefore;
    const root=$('event-list');if(!append)root.replaceChildren();
    if(!append&&!result.events.length){root.append(node('h3','A primeira lista começa aqui.'),node('p','Crie um evento para gerar o link de preenchimento.','muted'));}
    for(const event of result.events){
      const card=node('article',undefined,'event-card');card.append(node('h3',event.title),node('span',event.status==='submitted'?'Enviada pela cliente':'Em preenchimento','pill'),node('p',`${date(event.date)} · ${event.invitationCount} convites · ${event.guestCount} pessoas`,'muted'),node('p',`Último salvamento: ${new Date(event.updatedAt).toLocaleString('pt-BR')}`,'muted'));
      const button=node('button','Ver lista e baixar planilha','button secondary small');button.type='button';button.onclick=()=>openEvent(event.id);card.append(button);root.append(card);
    }
    $('load-more').hidden=!nextBefore;
  }catch(e){notice(e.message);}
}
async function openEvent(id){
  try{
    detail=await api(`/events/${id}`);$('detail-title').textContent=detail.title;$('detail-meta').textContent=`${date(detail.date)} · ${detail.invitationCount} convites · ${detail.guestCount} pessoas`;
    const checked=validateList(detail.data),issues=$('detail-issues');issues.replaceChildren();
    if(checked.errors.length){issues.append(node('p',`${checked.errors.length} pendência(s) impedem a exportação. A cliente pode corrigir pelo link do evento.`,'error'));const list=node('ul',undefined,'review-list');for(const e of checked.errors.slice(0,20))list.append(node('li',e.message));issues.append(list);}
    if(checked.warnings.length)issues.append(node('p',`${checked.warnings.length} aviso(s), como telefones não informados ou possíveis duplicidades. A exportação continua disponível quando não há pendências.`,'muted'));
    $('detail-download').disabled=checked.errors.length>0;const root=$('detail-guests');root.replaceChildren();
    for(const invite of detail.data.invitations){const card=node('article',undefined,'invite-card'),info=node('div');info.append(node('h3',invite.name||'Convite sem nome'),node('p',invite.guests.map(g=>g.name||'Nome pendente').join(' · ')),node('p',[invite.group,invite.phone?`+${invite.ddi} ${invite.phone}`:'Sem telefone'].filter(Boolean).join(' · ')));if(invite.notes)info.append(node('p',invite.notes));card.append(info);root.append(card);}
    $('event-detail').hidden=false;$('event-detail').scrollIntoView({behavior:'smooth'});
  }catch(e){notice(e.message);}
}
$('login-form').onsubmit=async e=>{
  e.preventDefault();$('login-button').disabled=true;
  try{await api('/login',{method:'POST',body:JSON.stringify({password:$('password').value})});$('password').value='';notice('');showWorkspace();await loadEvents();}catch(e){notice(e.message);}finally{$('login-button').disabled=false;}
};
$('create-form').onsubmit=async e=>{
  e.preventDefault();$('create-button').disabled=true;
  const title=$('create-title').value,date=$('create-date').value;
  try{const result=await api('/events',{method:'POST',body:JSON.stringify({title,date})});$('create-form').reset();await loadEvents();showLink(result.id,result.token,title);notice('Evento criado. Envie o link para a cliente começar a lista.');}catch(e){notice(e.message);}finally{$('create-button').disabled=false;}
};
$('copy-link').onclick=async()=>{try{await navigator.clipboard.writeText($('client-link').value);notice('Link copiado.');}catch{$('client-link').focus();$('client-link').select();notice('Selecione e copie o link completo.');}};
$('detail-link').onclick=async()=>{
  if(!detail||!confirm('Gerar um novo link? O link anterior deixará de funcionar. Os dados já salvos serão mantidos.'))return;
  $('detail-link').disabled=true;
  try{const result=await api(`/events/${detail.id}/link`,{method:'POST',body:'{}'});showLink(result.id,result.token,detail.title);notice('Novo link criado. O anterior foi desativado.');}catch(e){notice(e.message);}finally{$('detail-link').disabled=false;}
};
$('detail-download').onclick=()=>{if(!detail)return;try{downloadXlsx(detail.data);}catch(e){notice(e.message);}};
$('close-detail').onclick=()=>{$('event-detail').hidden=true;detail=null;};$('refresh').onclick=()=>loadEvents();$('load-more').onclick=()=>loadEvents(true);
$('logout').onclick=async()=>{try{await api('/logout',{method:'POST',body:'{}'});showLogin();notice('Você saiu do painel.');}catch(e){notice(e.message);}};
async function init(){
  if(location.origin!==ADMIN_ORIGIN){
    $('login-form').hidden=true;const link=node('a','Entrar no painel da Cris','button');link.href=ADMIN_ORIGIN+'/convidados/painel/';$('login-panel').append(node('p','O painel abre na área de acesso da Cris. As clientes continuam preenchendo pelo domínio do site.'),link);return;
  }
  try{const state=await api('/session');if(state.authenticated){showWorkspace();await loadEvents();}}catch(e){notice(e.message);}
}
init();

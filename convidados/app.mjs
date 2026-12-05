import {OPTIONS, newList, newInvitation, newGuest, validateList, normalizeList} from './model.mjs';
import {downloadXlsx} from './xlsx.mjs';
import {API_BASE} from './settings.mjs';
const $=id=>document.getElementById(id), node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
const eventId=new URLSearchParams(location.search).get('evento'), token=new URLSearchParams(location.hash.slice(1)).get('chave');
const storageKey=`cris-guest-list-v1:${eventId||'local'}`;
let data=newList(), editor=null, editingId=null, revision=0, unsynced=false, editorDirty=false, storageOk=true, ready=!eventId, busy=false, saveTimer;
const notice=text=>{$('notice').textContent=text;$('notice').hidden=!text;};
function localSave(){
  try{localStorage.setItem(storageKey,JSON.stringify({data,editor,editingId,revision,unsynced,editorDirty}));storageOk=true;}
  catch{storageOk=false;notice('Este navegador não conseguiu guardar o rascunho. Use “Guardar cópia” antes de fechar a página.');}
  $('save-status').textContent=storageOk?(eventId?(unsynced||editorDirty?'Rascunho neste dispositivo. Envie para a Cris quando desejar.':'Lista sincronizada com a Cris.'):'Rascunho salvo neste navegador.'): 'Rascunho ainda não foi salvo neste navegador.';
}
function changed(){unsynced=true;clearTimeout(saveTimer);saveTimer=setTimeout(localSave,250);}
function readEditor(){
  if(!editor)return;
  for(const k of ['name','ddi','phone','group','notes'])editor[k]=$('invite-'+k).value;
  for(const [index,g]of editor.guests.entries()) for(const k of ['name','gender','age','payment','status','table'])g[k]=$(`guest-${index}-${k}`).value;
}
function setField(parent,label,id,value,{options,required,maxLength,full}={}){
  const l=node('label',label);if(full)l.className='full';
  const input=node(options?'select':'input');input.id=id;
  if(options){const empty=node('option','Não informado');empty.value='';input.append(empty);for(const v of options){const o=node('option',v);o.value=v;input.append(o);}}
  else{input.type='text';input.maxLength=maxLength||160;}
  input.value=value||'';input.required=!!required;l.append(input);parent.append(l);
}
function renderGuests(){
  const root=$('guests');root.replaceChildren();
  editor.guests.forEach((g,index)=>{
    const card=node('div',undefined,'person'),header=node('div',undefined,'person-head');header.append(node('strong',`Pessoa ${index+1}`));
    if(editor.guests.length>1){const remove=node('button','Remover','text-button danger');remove.type='button';remove.onclick=()=>{readEditor();if(g.name&&!confirm(`Remover ${g.name} deste convite?`))return;editor.guests.splice(index,1);editorDirty=true;renderGuests();localSave();};header.append(remove);}
    card.append(header);const grid=node('div',undefined,'form-grid');
    setField(grid,'Nome individual *',`guest-${index}-name`,g.name,{required:true,full:true});
    for(const [key,label]of [['gender','Gênero'],['age','Faixa etária'],['payment','Custo / pagamento'],['status','Situação']])setField(grid,label,`guest-${index}-${key}`,g[key],{options:OPTIONS[key]});
    setField(grid,'Mesa',`guest-${index}-table`,g.table,{maxLength:30});card.append(grid);root.append(card);
  });
}
function renderEditor(){
  $('editor-panel').hidden=!editor;if(!editor)return;
  $('editor-heading').textContent=editingId?'Editar convite':'Novo convite';
  for(const k of ['name','ddi','phone','group','notes'])$('invite-'+k).value=editor[k]||'';
  $('editor-error').hidden=true;renderGuests();
}
function renderList(){
  $('invitation-count').textContent=data.invitations.length;$('guest-count').textContent=data.invitations.reduce((sum,i)=>sum+i.guests.length,0);
  const root=$('invitations');root.replaceChildren();
  if(!data.invitations.length){const empty=node('div',undefined,'empty');empty.append(node('h3','Quem vai celebrar com você?'),node('p','Comece por uma família, um casal ou uma pessoa. Depois, acrescente os demais convites.'));root.append(empty);}
  data.invitations.forEach(i=>{
    const card=node('article',undefined,'invite-card'),info=node('div');info.append(node('h3',i.name),node('p',i.guests.map(g=>g.name||'Nome pendente').join(' · ')),node('p',[i.group,i.phone?`+${i.ddi} ${i.phone}`:'Sem telefone'].filter(Boolean).join(' · ')));
    const actions=node('div',undefined,'invite-actions');const edit=node('button','Editar','text-button'),remove=node('button','Remover','text-button danger');edit.type=remove.type='button';
    edit.onclick=()=>openEditor(i);remove.onclick=()=>{if(!confirm(`Remover o convite “${i.name}” e as ${i.guests.length} pessoa(s) dele?`))return;data.invitations=data.invitations.filter(v=>v.id!==i.id);if(editingId===i.id){editor=null;editingId=null;editorDirty=false;renderEditor();}changed();renderList();};
    actions.append(edit,remove);card.append(info,actions);root.append(card);
  });
}
function openEditor(invitation){
  if(editorDirty&&!confirm('Descartar as alterações do convite em edição?'))return;
  editingId=invitation?.id||null;editor=invitation?structuredClone(invitation):newInvitation();editorDirty=false;renderEditor();localSave();$('editor-panel').scrollIntoView({behavior:'smooth',block:'start'});$('invite-name').focus({preventScroll:true});
}
function editorPending(){
  if(editor&&(editorDirty||!editingId)){notice('Salve o convite em edição na lista ou cancele a edição antes de continuar.');$('editor-panel').scrollIntoView({behavior:'smooth'});return true;}
  return false;
}
function review(){
  if(editorPending())return null;
  const checked=validateList(data),root=$('review-content');root.replaceChildren();$('review').hidden=false;
  root.append(node('p',checked.errors.length?`${checked.errors.length} pendência(s) para corrigir antes de finalizar.`:'Os campos necessários estão preenchidos.',checked.errors.length?'bad':'success'));
  if(checked.errors.length){const list=node('ul',undefined,'review-list bad');for(const issue of checked.errors.slice(0,50))list.append(node('li',issue.message));root.append(list);}
  if(checked.warnings.length){root.append(node('h3','Confira também'));const list=node('ul',undefined,'review-list');for(const warning of checked.warnings.slice(0,50))list.append(node('li',warning));root.append(list);if(checked.warnings.length>50)root.append(node('p',`E mais ${checked.warnings.length-50} aviso(s).`));root.append(node('p','Os avisos não impedem a exportação.'));}
  $('review').scrollIntoView({behavior:'smooth',block:'start'});return checked;
}
async function api(path,options={}){
  let response;
  try{response=await fetch(API_BASE+path,{...options,credentials:'omit',headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`} :{}),...options.headers}});}
  catch{throw new Error('Não foi possível conectar ao salvamento compartilhado. Seu rascunho neste dispositivo foi preservado; tente novamente mais tarde.');}
  if(!response.headers.get('Content-Type')?.includes('application/json'))throw new Error('O salvamento compartilhado ainda não foi ativado. A ficha sem link de evento permite guardar a lista neste dispositivo e baixar o XLSX.');
  const result=await response.json();if(!response.ok)throw new Error(result.error||'Não foi possível acessar a lista.');return result;
}
async function saveShared(status){
  if(!ready||busy||!eventId||editorPending())return;
  if(status==='submitted'){const checked=review();if(!checked||checked.errors.length)return;}
  busy=true;for(const id of ['save-shared','submit-shared'])$(id).disabled=true;
  // Snapshot before the request: edits made during a save must remain unsynced.
  const sent=JSON.stringify(data);
  try{
    const result=await api(`/events/${eventId}`,{method:'PUT',body:JSON.stringify({data:JSON.parse(sent),revision,status})});revision=result.revision;unsynced=JSON.stringify(data)!==sent;localSave();
    notice(unsynced||editorDirty?'A versão enviada foi salva. Há alterações novas neste dispositivo para enviar.':status==='submitted'?'Lista finalizada e enviada para a Cris. Você também pode baixar a planilha.':'Rascunho salvo para a Cris. Você pode continuar depois pelo mesmo link.');
  }catch(e){notice(e.message);}finally{busy=false;for(const id of ['save-shared','submit-shared'])$(id).disabled=false;}
}
function backup(){readEditor();const href=URL.createObjectURL(new Blob([JSON.stringify({version:1,data,editor,editingId},null,2)],{type:'application/json'}));const a=node('a');a.href=href;a.download='copia-lista-convidados.json';a.click();setTimeout(()=>URL.revokeObjectURL(href),1000);}
function restoreCached(cache){data=cache.data;editor=cache.editor||null;editingId=cache.editingId||null;revision=cache.revision||0;unsynced=!!cache.unsynced;editorDirty=!!cache.editorDirty;}
function refresh(){ $('event-title').value=data.title;$('event-date').value=data.date;renderList();renderEditor();localSave(); }

$('event-title').oninput=()=>{data.title=$('event-title').value;changed();};$('event-date').oninput=()=>{data.date=$('event-date').value;changed();};
$('add-invitation').onclick=()=>openEditor();$('cancel-edit').onclick=()=>{if(editorDirty&&!confirm('Descartar as alterações deste convite?'))return;editor=null;editingId=null;editorDirty=false;renderEditor();localSave();};
$('invitation-form').oninput=()=>{readEditor();editorDirty=true;localSave();$('editor-error').hidden=true;};
$('add-guest').onclick=()=>{readEditor();if(editor.guests.length>=3000){notice('O limite é de 3.000 pessoas por evento.');return;}editor.guests.push(newGuest());editorDirty=true;renderGuests();localSave();$(`guest-${editor.guests.length-1}-name`).focus();};
$('invitation-form').onsubmit=e=>{
  e.preventDefault();readEditor();const checked=validateList({title:data.title||'Evento',date:data.date,invitations:[editor]});
  if(checked.errors.length){$('editor-error').textContent=checked.errors[0].message.replace('Convite 1: ','');$('editor-error').hidden=false;return;}
  const saved=checked.data.invitations[0],index=data.invitations.findIndex(i=>i.id===editingId);
  const nextInvites=data.invitations.map(i=>i.id===editingId?saved:i);if(index<0)nextInvites.push(saved);
  const whole=validateList({...data,title:data.title||'Evento',invitations:nextInvites},{complete:false});
  if(whole.errors.length){$('editor-error').textContent=whole.errors[0].message;$('editor-error').hidden=false;return;}
  data.invitations=nextInvites;
  editor=null;editingId=null;editorDirty=false;unsynced=true;renderList();renderEditor();localSave();notice('Convite adicionado à lista neste dispositivo.');$('list-heading').scrollIntoView({behavior:'smooth'});
};
$('check-list').onclick=review;$('download').onclick=()=>{const checked=review();if(checked&&!checked.errors.length){downloadXlsx(checked.data);notice('Planilha gerada. A exportação não envia a lista para a Cris.');}};
$('save-shared').onclick=()=>saveShared('draft');$('submit-shared').onclick=()=>saveShared('submitted');$('backup').onclick=backup;
$('restore').onchange=async()=>{
  const file=$('restore').files[0];if(!file)return;
  try{
    if(file.size>2*1024*1024)throw new Error('A cópia é maior que o limite permitido.');
    const imported=JSON.parse(await file.text()),checked=validateList(imported.data,{complete:false});
    if(checked.errors.length)throw new Error('A cópia contém dados inválidos: '+checked.errors[0].message);
    const draftEditor=imported.editor?normalizeList({title:'',date:'',invitations:[imported.editor]}).invitations[0]:null;
    if(draftEditor&&draftEditor.guests.length>3000)throw new Error('A cópia ultrapassou o limite de pessoas.');
    if(!confirm('Substituir a lista neste dispositivo pela cópia escolhida? Isso só será enviado à Cris quando você salvar.'))return;
    data=checked.data;editor=draftEditor;editingId=data.invitations.some(i=>i.id===imported.editingId)?imported.editingId:null;editorDirty=!!editor;unsynced=true;refresh();notice('Cópia restaurada neste dispositivo.');
  }catch(e){notice(e.message);}finally{$('restore').value='';}
};
window.addEventListener('beforeunload',e=>{if(saveTimer) {clearTimeout(saveTimer);localSave();}if(!storageOk&&(unsynced||editorDirty)){e.preventDefault();e.returnValue='';}});

async function init(){
  let cache=null;try{const saved=localStorage.getItem(storageKey);if(saved){const value=JSON.parse(saved);const checked=validateList(value.data,{complete:false});if(!checked.errors.length)cache={...value,data:checked.data};}}catch{storageOk=false;}
  if(eventId){
    $('workspace').classList.add('busy');notice('Abrindo a lista do evento…');
    try{
      if(!token)throw new Error('Este link está incompleto. Abra o link completo enviado pela Cris, incluindo a chave de acesso.');
      const remote=await api(`/events/${eventId}`);data=remote.data;revision=remote.revision;
      if(cache&&(cache.unsynced||cache.editorDirty)){restoreCached(cache);notice(cache.revision===remote.revision?'Seu rascunho neste dispositivo foi recuperado. Envie as alterações para a Cris quando desejar.':'Existe uma versão mais recente com a Cris. Guarde uma cópia do seu rascunho antes de recarregar e restaurar as alterações desejadas.');}
      else notice(remote.status==='submitted'?'Esta lista já foi enviada para a Cris. Se fizer alterações, salve e envie novamente.':'Lista aberta. As alterações só chegam à Cris quando você salva ou finaliza.');
      ready=true;$('mode').textContent='Evento com a Cris';$('shared-actions').hidden=false;$('share-help').textContent='Guarde este link para continuar depois. Somente quem tem o link completo pode acessar esta lista.';
    }catch(e){notice(e.message);$('workspace').hidden=true;return;}finally{$('workspace').classList.remove('busy');}
  }else if(cache)restoreCached(cache);
  refresh();
}
init();

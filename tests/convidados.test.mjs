import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {newInvitation,newGuest,validateList,exportRows,HEADERS} from '../convidados/model.mjs';
import {makeXlsx} from '../convidados/xlsx.mjs';
import {handleGuestRequest} from '../convidados/api.mjs';
import worker from '../_worker.js';

export function d1(sqlite) {
  return {prepare(sql){let params=[];return {bind(...values){params=values;return this;},async first(){return sqlite.prepare(sql).get(...params)||null;},async all(){return {results:sqlite.prepare(sql).all(...params)};},async run(){return sqlite.prepare(sql).run(...params);}};}};
}
const example=()=>{const i=newInvitation();i.name='Ana e família';i.phone='(42) 99999-1234';i.group='Família';i.guests[0].name='Ana';i.guests.push({...newGuest(),name:'João',age:'Criança',payment:'Meia'});return {title:'Evento de teste',date:'2026-12-19',invitations:[i]};};

test('exporta uma pessoa por linha e contato somente na primeira linha do convite',()=>{
  const rows=exportRows(example());assert.equal(rows.length,2);assert.equal(rows[0].length,11);assert.deepEqual(rows[0].slice(0,4),['Ana e família','55','42999991234','Família']);assert.deepEqual(rows[1].slice(0,5),['','','','','']);assert.equal(rows[1][5],'João');assert.equal(rows[1][7],'Criança');assert.equal(rows[1][8],'Meia');assert.equal(HEADERS.length,11);
});
test('exige nomes individuais e bloqueia familia, telefone brasileiro incompleto e opções fora do modelo',()=>{
  const data=example(),i=data.invitations[0];i.phone='4299179150';i.guests[0].name='Junior e família';i.guests[1].payment='Free';const result=validateList(data);assert.ok(result.errors.some(e=>e.path.endsWith('phone')));assert.ok(result.errors.some(e=>e.message.includes('separadamente')));assert.ok(result.errors.some(e=>e.path.endsWith('payment')));
  i.phone='';i.guests[0].name='';assert.ok(validateList(data).errors.some(e=>e.message.includes('nome individual')));
});
test('aceita telefone fixo, internacional e campos opcionais vazios; não inventa categorias',()=>{
  const data=example(),i=data.invitations[0];i.phone='4236221234';assert.equal(validateList(data).errors.length,0);i.ddi='351';i.phone='912345678';assert.equal(validateList(data).errors.length,0);i.phone='';const checked=validateList(data);assert.equal(checked.errors.length,0);assert.equal(checked.warnings.length,1);assert.equal(exportRows(data)[0][9],'');
});
test('valida datas, limites e ids duplicados; permite rascunho incompleto',()=>{
  const data=example();data.date='2026-02-30';assert.ok(validateList(data).errors.some(e=>e.path==='date'));data.date='';data.invitations[0].guests[1].id=data.invitations[0].guests[0].id;assert.ok(validateList(data).errors.some(e=>e.message.includes('repetida')));assert.equal(validateList({title:'',date:'',invitations:[]},{complete:false}).errors.length,0);assert.ok(validateList({title:'',date:'',invitations:[]}).errors.length>=2);
});
test('não apaga letras para transformar silenciosamente telefone inválido em válido',()=>{
  const data=example();data.invitations[0].phone='abc';data.invitations[0].ddi='br55';const checked=validateList(data);assert.ok(checked.errors.some(e=>e.path.endsWith('.phone')));assert.ok(checked.errors.some(e=>e.path.endsWith('.ddi')));
});
test('xlsx é ZIP válido, com cabeçalhos e conteúdo literal, sem fórmulas da entrada',()=>{
  const data=example();data.invitations[0].notes='=HYPERLINK("https://example.com") & <texto>';const bytes=makeXlsx(data);const view=new DataView(bytes.buffer);assert.equal(view.getUint32(0,true),0x04034b50);assert.equal(view.getUint32(bytes.length-22,true),0x06054b50);const text=new TextDecoder().decode(bytes);for(const h of HEADERS)assert.ok(text.includes(h.replaceAll('&','&amp;')));assert.ok(text.includes('state="hidden"'));assert.ok(text.includes('PLANILHA DE CONVIDADOS (2.0)'));assert.ok(text.includes('=HYPERLINK(&quot;https://example.com&quot;) &amp; &lt;texto&gt;'));assert.ok(!text.includes('<f>'));
});
test('mesa numérica é exportada como número e mesa com nome continua sendo texto',()=>{
  const data=example();data.invitations[0].guests[0].table='4';data.invitations[0].guests[1].table='VIP';const rows=exportRows(data);assert.equal(rows[0][10],4);assert.equal(rows[1][10],'VIP');assert.ok(new TextDecoder().decode(makeXlsx(data)).includes('<c r="K3" s="0"><v>4</v></c>'));
});

test('API isola eventos, autentica o painel e protege revisões e finalização',async()=>{
  const sqlite=new DatabaseSync(':memory:');sqlite.exec(await fs.readFile(new URL('../convidados/schema.sql',import.meta.url),'utf8'));
  const env={CONVIDADOS_DB:d1(sqlite),CONVIDADOS_ADMIN_PASSWORD:'test-only-password-with-32-characters'};
  const call=async(path,{method='GET',payload,token,cookie,origin='https://cris.test'}={})=>{
    const headers={'Content-Type':'application/json'};if(method!=='GET')headers.Origin=origin;if(token)headers.Authorization=`Bearer ${token}`;if(cookie)headers.Cookie=cookie;
    const response=await handleGuestRequest(new Request('https://cris.test/api/convidados'+path,{method,headers,...(payload===undefined?{}:{body:JSON.stringify(payload)})}),env);return {response,data:await response.json()};
  };
  assert.equal((await call('/events')).response.status,401);
  assert.equal((await call('/login',{method:'POST',payload:{password:'wrong'}})).response.status,401);
  const logged=await call('/login',{method:'POST',payload:{password:env.CONVIDADOS_ADMIN_PASSWORD}});assert.equal(logged.response.status,200);const cookie=logged.response.headers.get('set-cookie').split(';')[0];assert.ok(logged.response.headers.get('set-cookie').includes('HttpOnly'));assert.ok(logged.response.headers.get('set-cookie').includes('Secure'));
  const created=await call('/events',{method:'POST',cookie,payload:{title:'Evento de teste',date:''}});assert.equal(created.response.status,201);const {id,token}=created.data;
  assert.equal((await call(`/events/${id}`)).response.status,404);assert.equal((await call(`/events/${id}`,{token:'0'.repeat(64)})).response.status,404);
  const opened=await call(`/events/${id}`,{token});assert.equal(opened.data.revision,0);assert.ok(!JSON.stringify(opened.data).includes('edit_token_hash'));
  const other=await call('/events',{method:'POST',cookie,payload:{title:'Outro evento',date:''}});assert.equal((await call(`/events/${other.data.id}`,{token})).response.status,404);
  const invalid=example();invalid.invitations[0].guests[0].name='';assert.equal((await call(`/events/${id}`,{method:'PUT',token,payload:{revision:0,status:'submitted',data:invalid}})).response.status,422);
  assert.equal((await call(`/events/${id}`,{method:'PUT',token,origin:'https://evil.test',payload:{revision:0,status:'draft',data:example()}})).response.status,403);
  const saved=await call(`/events/${id}`,{method:'PUT',token,payload:{revision:0,status:'submitted',data:example()}});assert.equal(saved.response.status,200);assert.equal(saved.data.revision,1);
  const stale=await call(`/events/${id}`,{method:'PUT',token,payload:{revision:0,status:'draft',data:example()}});assert.equal(stale.response.status,409);
  const list=await call('/events',{cookie});assert.equal(list.data.events.find(e=>e.id===id).guestCount,2);assert.equal(list.data.events.find(e=>e.id===id).status,'submitted');
  const rotated=await call(`/events/${id}/link`,{method:'POST',cookie,payload:{}});assert.equal(rotated.response.status,200);assert.equal((await call(`/events/${id}`,{token})).response.status,404);assert.equal((await call(`/events/${id}`,{token:rotated.data.token})).data.data.invitations.length,1);
  env.CONVIDADOS_ADMIN_PASSWORD='another-test-only-long-password';assert.equal((await call('/session',{cookie})).data.authenticated,false);assert.equal((await call(`/events/${id}`,{token:rotated.data.token})).response.status,200);
  sqlite.close();
});
test('API limita tentativas de login e informa configuração ausente',async()=>{
  const sqlite=new DatabaseSync(':memory:');sqlite.exec(await fs.readFile(new URL('../convidados/schema.sql',import.meta.url),'utf8'));const env={CONVIDADOS_DB:d1(sqlite),CONVIDADOS_ADMIN_PASSWORD:'test-only-long-password'};
  for(let n=0;n<6;n++){const response=await handleGuestRequest(new Request('https://cris.test/api/convidados/login',{method:'POST',headers:{Origin:'https://cris.test','Content-Type':'application/json'},body:JSON.stringify({password:'wrong'})}),env);assert.equal(response.status,n<5?401:429);}
  const unavailable=await handleGuestRequest(new Request('https://cris.test/api/convidados/events'),{});assert.equal(unavailable.status,503);sqlite.close();
});
test('integração preserva os caminhos de autenticação e os arquivos do site',async()=>{
  const env={ASSETS:{fetch:async()=>new Response('arquivo original')}};
  assert.equal(await (await worker.fetch(new Request('https://cris.test/'),env)).text(),'arquivo original');
  const auth=await worker.fetch(new Request('https://cris.test/auth'),env);assert.equal(auth.status,302);assert.ok(auth.headers.get('Location').startsWith('https://github.com/login/oauth/authorize?'));
  assert.equal((await worker.fetch(new Request('https://cris.test/api/convidados/events'),env)).status,503);
});
test('CORS permite a ficha no domínio principal e recusa origens não autorizadas',async()=>{
  const origin='https://cerimonialistacrisoliveira.com.br',url='https://cris-oliveira-cerimonais.pages.dev/api/convidados/health';
  const preflight=await handleGuestRequest(new Request(url,{method:'OPTIONS',headers:{Origin:origin,'Access-Control-Request-Method':'PUT','Access-Control-Request-Headers':'Authorization, Content-Type'}}),{});
  assert.equal(preflight.status,204);assert.equal(preflight.headers.get('Access-Control-Allow-Origin'),origin);assert.ok(preflight.headers.get('Access-Control-Allow-Headers').includes('Authorization'));assert.equal(preflight.headers.get('Access-Control-Allow-Credentials'),null);
  const checked=await handleGuestRequest(new Request(url,{headers:{Origin:origin}}),{});assert.equal(checked.status,200);assert.equal(checked.headers.get('Access-Control-Allow-Origin'),origin);
  const blocked=await handleGuestRequest(new Request(url,{headers:{Origin:'https://evil.test'}}),{});assert.equal(blocked.status,403);assert.equal(blocked.headers.get('Access-Control-Allow-Origin'),null);
});

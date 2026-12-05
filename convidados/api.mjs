import {validateList} from './model.mjs';

const encoder = new TextEncoder(), COOKIE = 'cris_guest_session', PREFIX = '/api/convidados';
class ApiError extends Error { constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra; } }
const fail = (status,message,extra) => { throw new ApiError(status,message,extra); };
const json = (data,status=200,headers={}) => new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers}});
const hex = buffer => [...new Uint8Array(buffer)].map(b=>b.toString(16).padStart(2,'0')).join('');
const hash = async value => hex(await crypto.subtle.digest('SHA-256',encoder.encode(value)));
const randomToken = () => hex(crypto.getRandomValues(new Uint8Array(32)));
async function sign(text, secret) {
  const key=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return hex(await crypto.subtle.sign('HMAC',key,encoder.encode(text)));
}
async function equal(a,b) {
  const [x,y]=await Promise.all([hash(a),hash(b)]); let difference=0;
  for(let n=0;n<x.length;n++) difference|=x.charCodeAt(n)^y.charCodeAt(n);
  return difference===0;
}
async function body(request) {
  if (!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) fail(415,'Envie os dados em formato JSON.');
  const reader=request.body?.getReader(); if(!reader) fail(400,'Dados não informados.');
  const chunks=[]; let length=0;
  while(true){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>2*1024*1024){await reader.cancel();fail(413,'A lista ultrapassou o limite de tamanho.');}chunks.push(value);}
  const bytes=new Uint8Array(length);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}
  try{const parsed=JSON.parse(new TextDecoder().decode(bytes));if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))fail(400,'Formato dos dados inválido.');return parsed;}catch{fail(400,'Não foi possível ler os dados enviados.');}
}
async function admin(request,env) {
  const cookie=request.headers.get('Cookie')||'';
  const token=cookie.split(';').map(v=>v.trim()).find(v=>v.startsWith(COOKIE+'='))?.slice(COOKIE.length+1)||'';
  const [expiry,nonce,signature]=token.split('.');
  if(!/^\d+$/.test(expiry||'')||!nonce||!signature||Number(expiry)<=Date.now()) return false;
  return equal(signature,await sign(`${expiry}.${nonce}`,env.CONVIDADOS_ADMIN_PASSWORD));
}
function eventData(row) {
  return {id:row.id,title:row.title,date:row.event_date,status:row.status,revision:row.revision,invitationCount:row.invitation_count,guestCount:row.guest_count,updatedAt:row.updated_at};
}
async function eventAccess(request,env,id,isAdmin) {
  const row=await env.CONVIDADOS_DB.prepare('SELECT * FROM guest_events WHERE id = ?').bind(id).first();
  if(!row) fail(404,'Lista não encontrada ou link inválido.');
  if(!isAdmin){
    const token=request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
    if(!token||!await equal(await hash(token),row.edit_token_hash)) fail(404,'Lista não encontrada ou link inválido.');
  }
  return row;
}
function validate(input, complete) {
  const result=validateList(input,{complete});
  if(result.errors.length) fail(422,result.errors[0].message,{errors:result.errors});
  return result;
}

async function handle(request,env) {
  const url=new URL(request.url), route=url.pathname.slice(PREFIX.length).replace(/\/$/,'')||'/';
  try {
    if(route==='/health'&&request.method==='GET') return json({available:Boolean(env.CONVIDADOS_DB&&env.CONVIDADOS_ADMIN_PASSWORD?.length>=16)});
    if(!env.CONVIDADOS_DB||!env.CONVIDADOS_ADMIN_PASSWORD||env.CONVIDADOS_ADMIN_PASSWORD.length<16) fail(503,'O salvamento compartilhado ainda não foi ativado. Você pode continuar usando a lista neste dispositivo e baixar o XLSX.');
    if(!['GET','POST','PUT'].includes(request.method)) fail(405,'Método não permitido.');
    if(request.method!=='GET'&&!allowedOrigin(request,env)) fail(403,'Origem da solicitação não permitida.');
    const db=env.CONVIDADOS_DB;
    if(route==='/login'&&request.method==='POST') {
      const input=await body(request), now=Date.now(), key=await hash(request.headers.get('CF-Connecting-IP')||'local');
      await db.prepare('DELETE FROM guest_login_limits WHERE window_start < ?').bind(now-15*60*1000).run();
      const attempts=await db.prepare('INSERT INTO guest_login_limits (key, attempts, window_start) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET attempts = attempts + 1 RETURNING attempts').bind(key,now).first();
      if(attempts.attempts>5) fail(429,'Muitas tentativas. Aguarde 15 minutos para tentar novamente.');
      if(typeof input.password!=='string'||input.password.length>512||!await equal(input.password,env.CONVIDADOS_ADMIN_PASSWORD)) fail(401,'Senha incorreta.');
      await db.prepare('DELETE FROM guest_login_limits WHERE key = ?').bind(key).run();
      const payload=`${now+8*60*60*1000}.${randomToken()}`, token=`${payload}.${await sign(payload,env.CONVIDADOS_ADMIN_PASSWORD)}`;
      return json({ok:true},200,{'Set-Cookie':`${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=${PREFIX}; Max-Age=28800${url.protocol==='https:'?'; Secure':''}`});
    }
    if(route==='/logout'&&request.method==='POST') return json({ok:true},200,{'Set-Cookie':`${COOKIE}=; HttpOnly; SameSite=Strict; Path=${PREFIX}; Max-Age=0${url.protocol==='https:'?'; Secure':''}`});
    const isAdmin=await admin(request,env);
    if(route==='/session'&&request.method==='GET') return json({authenticated:isAdmin});
    if(route==='/events') {
      if(!isAdmin) fail(401,'Entre no painel para continuar.');
      if(request.method==='GET') {
        const before=Number(url.searchParams.get('before'))||Number.MAX_SAFE_INTEGER;
        const {results}=await db.prepare('SELECT id, title, event_date, status, revision, invitation_count, guest_count, updated_at FROM guest_events WHERE updated_at < ? ORDER BY updated_at DESC LIMIT 101').bind(before).all();
        return json({events:results.slice(0,100).map(eventData),nextBefore:results.length>100?results[99].updated_at:null});
      }
      if(request.method==='POST') {
        const input=await body(request), checked=validate({title:input.title,date:input.date,invitations:[]},false);
        if(!checked.data.title) fail(422,'Informe o nome do evento.');
        const id=crypto.randomUUID(),token=randomToken(),now=Date.now();
        await db.prepare('INSERT INTO guest_events (id, title, event_date, edit_token_hash, payload, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(id,checked.data.title,checked.data.date,await hash(token),JSON.stringify(checked.data),now,now).run();
        return json({id,token},201);
      }
    }
    const match=route.match(/^\/events\/([a-f0-9-]{36})(\/link)?$/);
    if(!match) fail(404,'Página não encontrada.');
    const [,id,link]=match, existing=await eventAccess(request,env,id,isAdmin);
    if(link) {
      if(!isAdmin) fail(401,'Entre no painel para continuar.');
      if(request.method!=='POST') fail(405,'Método não permitido.');
      const token=randomToken();
      await db.prepare('UPDATE guest_events SET edit_token_hash = ? WHERE id = ?').bind(await hash(token),id).run();
      return json({id,token});
    }
    if(request.method==='GET') return json({...eventData(existing),data:JSON.parse(existing.payload)});
    if(request.method==='PUT') {
      const input=await body(request);
      if(!Number.isInteger(input.revision)||input.revision<0) fail(422,'Versão da lista inválida.');
      if(!['draft','submitted'].includes(input.status)) fail(422,'Situação da lista inválida.');
      const checked=validate(input.data,input.status==='submitted'), now=Date.now();
      const saved=await db.prepare('UPDATE guest_events SET title = ?, event_date = ?, payload = ?, status = ?, invitation_count = ?, guest_count = ?, revision = revision + 1, updated_at = ? WHERE id = ? AND revision = ? RETURNING revision').bind(checked.data.title||existing.title,checked.data.date,JSON.stringify({...checked.data,title:checked.data.title||existing.title}),input.status,checked.counts.invitations,checked.counts.guests,now,id,input.revision).first();
      if(!saved) fail(409,'Esta lista foi alterada em outra janela. Guarde uma cópia de segurança antes de recarregar a página.');
      return json({revision:saved.revision,updatedAt:now,status:input.status,warnings:checked.warnings});
    }
    fail(405,'Método não permitido.');
  } catch(error) {
    if(error instanceof ApiError) return json({error:error.message,...error.extra},error.status);
    return json({error:'Não foi possível acessar a lista agora. Seus dados na tela foram preservados. Tente novamente.'},500);
  }
}

function allowedOrigin(request,env) {
  const origin=request.headers.get('Origin');
  const allowed=[new URL(request.url).origin,'https://cerimonialistacrisoliveira.com.br','https://www.cerimonialistacrisoliveira.com.br',...(env.CONVIDADOS_ALLOWED_ORIGINS||'').split(',').map(s=>s.trim()).filter(Boolean)];
  return Boolean(origin&&allowed.includes(origin));
}

export async function handleGuestRequest(request,env) {
  const origin=request.headers.get('Origin');
  if(origin&&!allowedOrigin(request,env))return json({error:'Origem da solicitação não permitida.'},403);
  if(request.method==='OPTIONS'){
    if(!allowedOrigin(request,env))return json({error:'Origem da solicitação não permitida.'},403);
    return new Response(null,{status:204,headers:{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'GET, POST, PUT, OPTIONS','Access-Control-Allow-Headers':'Content-Type, Authorization','Access-Control-Max-Age':'600','Vary':'Origin'}});
  }
  const response=await handle(request,env);
  if(origin){response.headers.set('Access-Control-Allow-Origin',origin);response.headers.set('Vary','Origin');}
  return response;
}

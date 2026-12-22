'use strict';
const http=require('node:http');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {randomBytes,createHash,timingSafeEqual}=require('node:crypto');
const {orders,validDate,validSlot}=require('./orders.cjs');
const {ADMIN_PASSWORD,SHOP_ORIGIN,ADMIN_ORIGIN,DB_PATH,PORT=3000,NODE_ENV}=process.env;
const prod=NODE_ENV==='production';
if(!ADMIN_PASSWORD||ADMIN_PASSWORD.length<16||!SHOP_ORIGIN||!ADMIN_ORIGIN||!DB_PATH)
  throw Error('Set ADMIN_PASSWORD (16+), SHOP_ORIGIN, ADMIN_ORIGIN, DB_PATH');
if(prod && (!ADMIN_ORIGIN.startsWith('https://')||!SHOP_ORIGIN.startsWith('https://')||
  DB_PATH===':memory:'))throw Error('Require HTTPS and durable database');
const db=new DatabaseSync(DB_PATH);
const api=orders(db);
const staticFiles=new Map();
function file(url,path,type){
  staticFiles.set(url,{type,content:readFileSync(join(__dirname,path))});
}
file('/','index.tmpl','text/html; charset=utf-8');
file('/admin.css','admin.css','text/css; charset=utf-8');
file('/admin.js','admin.js','text/javascript; charset=utf-8');
file('/booking.js','../booking.js','text/javascript; charset=utf-8');
file('/seating.js','../seating.js','text/javascript; charset=utf-8');
file('/seating.css','../seating.css','text/css; charset=utf-8');
file('/logo.svg','../logo.svg','image/svg+xml');
file('/favicon.svg','../favicon.svg','image/svg+xml');
file('/hero.webp','../assets/hero.webp','image/webp');
file('/fonts/PlayfairDisplay.woff2','../fonts/PlayfairDisplay.woff2','font/woff2');
file('/fonts/PlayfairDisplay-Italic.woff2','../fonts/PlayfairDisplay-Italic.woff2','font/woff2');
for(const font of ['Onest400','Onest500','Onest600','Onest700']){
  file('/fonts/'+font+'.ttf','../fonts/'+font+'.ttf','font/ttf');
}
const digest=s=>createHash('sha256').update(s).digest();
const secret=digest(ADMIN_PASSWORD);
const cookie=prod?'__Host-pizzatoria':'pizzatoria';
const lifetime=12*3600, sessions=new Map(), limits=new Map();
// One process owns the SQLite volume. Signal changes only after commit.
// The stream never transports customer details. Clients re-read via authenticated search.
const listeners=new Map();
function broadcast(event){
  for(const [res,key] of listeners){
    if(!(sessions.get(key)>Date.now()) || res.destroyed){
      listeners.delete(res);
      res.end();
    }else if(!res.write(event ? 'data: '+event+'\n\n' : ': keep-alive\n\n')){
      res.end();
      listeners.delete(res);
    }
  }
}
function revoke(key){
  sessions.delete(key);
  for(const [res,session] of listeners){
    if(session===key){listeners.delete(res);res.end()}
  }
}
setInterval(()=>broadcast(),25000).unref();

function limited(key,max,seconds){
  const now=Date.now();
  let entry=limits.get(key);
  if(!entry||entry.until<=now){
    if(limits.size>=10000)return true;
    entry={n:0,until:now+seconds*1000};
    limits.set(key,entry);
  }
  return ++entry.n>max;
}
setInterval(()=>{
  for(const [k,v] of sessions)if(v<=Date.now())sessions.delete(k);
  for(const [k,v] of limits)if(v.until<=Date.now())limits.delete(k);
},60000).unref();
async function json(req,max){
  const chunks=[];
  let n=0;
  for await(const chunk of req){
    n+=chunk.length;
    if(n>max)throw Error('size');
    chunks.push(chunk);
  }
  const body=JSON.parse(Buffer.concat(chunks).toString());
  if(!body||typeof body!=='object'||Array.isArray(body))throw Error('object');
  return body;
}
async function serve(req,res){
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'");
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Cache-Control','no-store');
  const send=(code,data={})=>{
    res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});
    res.end(JSON.stringify(data));
  };
  const method=req.method, origin=req.headers.origin;
  const path=req.url.split('?')[0];
  if(method==='GET' && path==='/health')return send(200,{ok:true});
  if(method==='GET' && staticFiles.has(path)){
    const {type,content}=staticFiles.get(path);
    res.writeHead(200,{'Content-Type':type});
    return res.end(content);
  }
  const ip=prod?(req.headers['x-real-ip']||req.headers['x-forwarded-for']?.split(',').at(-1).trim()||req.socket.remoteAddress):req.socket.remoteAddress;
  const asJson=req.headers['content-type']?.split(';')[0].trim()==='application/json';
  if(path==='/api/requests'||path==='/api/availability'){
    const availability=path==='/api/availability';
    res.setHeader('Vary','Origin');
    if(origin!==SHOP_ORIGIN)return send(403);
    res.setHeader('Access-Control-Allow-Origin',SHOP_ORIGIN);
    res.setHeader('Access-Control-Allow-Methods',availability?'GET, OPTIONS':'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers','Content-Type');
    res.setHeader('Access-Control-Max-Age','600');
    if(method==='OPTIONS')return send(204);
    if(availability){
      if(method!=='GET')return send(405);
      if(limited('availability:'+ip,120,60)||limited('availability',2400,60))return send(429);
      const params=new URLSearchParams(req.url.slice(path.length));
      const date=params.get('date'), time=params.get('time');
      if(params.size!==2||!validSlot(date,time))return send(422);
      return send(200,api.availability(date,time));
    }
    if(method!=='POST'||!asJson)return send(400);
    if(limited('post:'+ip,30,600)||limited('all',300,60))return send(429);
    const body=await json(req,196608).catch(()=>null);
    if(!body)return send(400);
    const result=api.submit(body);
    if(result==='seat_busy')return send(409,{code:result});
    if(result===201)broadcast('new');
    return send(result,result<300?{id:body.id}:{});
  }
  if((origin && origin!==ADMIN_ORIGIN)||
    (method!=='GET' && (origin!==ADMIN_ORIGIN||!asJson)))return send(403);
  const token=req.headers.cookie?.split(/;\s*/).find(s=>s.startsWith(cookie+'='))?.slice(cookie.length+1);
  const setCookie=(value,seconds)=>res.setHeader('Set-Cookie',
    cookie+'='+value+'; HttpOnly; Path=/; SameSite=Strict; Max-Age='+seconds+(prod?'; Secure':''));
  if(method==='POST' && path==='/api/login'){
    if(limited('login:'+ip,10,600)||limited('login',100,60))return send(429);
    const body=await json(req,1024).catch(()=>null);
    if(typeof body?.password!=='string'||!timingSafeEqual(digest(body.password),secret))return send(401);
    limits.delete('login:'+ip);
    const key=randomBytes(32).toString('hex');
    revoke(token);
    sessions.set(key,Date.now()+lifetime*1000);
    setCookie(key,lifetime);
    return send(200);
  }
  if(method==='POST' && path==='/api/logout'){
    revoke(token);
    setCookie('',0);
    return send(200);
  }
  if(!(sessions.get(token)>Date.now()))return send(401);
  if(method==='GET' && path==='/api/events'){
    res.writeHead(200,{'Content-Type':'text/event-stream','X-Accel-Buffering':'no'});
    res.write('retry: 5000\ndata: ready\n\n');
    listeners.set(res,token);
    res.on('close',()=>listeners.delete(res));
    return;
  }
  // Keep names and phone numbers out of URLs and access logs.
  if(method==='POST' && path==='/api/orders/search'){
    const filters=await json(req,4096).catch(()=>null);
    if(!filters)return send(400);
    return send(200,api.list(new URLSearchParams(filters)));
  }
  if(method==='POST' && path==='/api/seating'){
    const body=await json(req,512).catch(()=>null);
    if(!body)return send(400);
    if(!validDate(body.date))return send(422);
    return send(200,api.seating(body.date));
  }
  const match=path.match(/^\/api\/orders\/([A-F0-9]{14})$/);
  if(method==='PATCH' && match){
    const body=await json(req,512).catch(()=>null);
    const result=body?api.change(match[1],body):400;
    if(result==='seat_busy')return send(409,{code:result});
    if(result===200)broadcast('changed');
    return send(result);
  }
  return send(404);
}
const server=http.createServer({requestTimeout:20000,headersTimeout:15000},(req,res)=>{
  serve(req,res).catch(()=>{
    console.error('Request processing failed');
    if(!res.headersSent)res.writeHead(500);
    res.end();
  });
});
server.listen(Number(PORT),'0.0.0.0',()=>console.log('Pizzatoria ready'));
process.on('SIGTERM',()=>{
  server.close(()=>db.close());
  for(const res of listeners.keys())res.end();
});

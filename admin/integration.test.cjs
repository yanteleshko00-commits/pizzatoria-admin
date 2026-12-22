'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {randomBytes}=require('node:crypto');
const {once}=require('node:events');
const http=require('node:http');
const {join}=require('node:path');
const {simferopol}=require('../booking.js');

async function startServer(t,signal){
  const probe=http.createServer().listen(0,'127.0.0.1');
  await once(probe,'listening',{signal});
  const port=probe.address().port;
  await new Promise(resolve=>probe.close(resolve));
  const admin='http://127.0.0.1:'+port, shop='http://localhost:'+port;
  const password=randomBytes(24).toString('hex');
  const child=spawn(process.execPath,[join(__dirname,'server.cjs')],{
    env:{NODE_ENV:'test',PORT:String(port),DB_PATH:':memory:',
      ADMIN_PASSWORD:password,ADMIN_ORIGIN:admin,SHOP_ORIGIN:shop},
    stdio:['ignore','pipe','inherit']
  });
  const closed=once(child,'close');
  t.after(async()=>{
    if(child.exitCode!==null||child.signalCode!==null)return;
    child.kill('SIGTERM');
    const force=setTimeout(()=>child.kill('SIGKILL'),1500);
    try{await closed}finally{clearTimeout(force)}
  });
  const [message]=await Promise.race([once(child.stdout,'data',{signal}),closed]);
  assert.match(String(message),/Pizzatoria ready/);
  return {admin,shop,password};
}

// A frame may span chunks, or several events may arrive in the same chunk.
async function* events(body){
  let buffer='';
  for await(const chunk of body.pipeThrough(new TextDecoderStream())){
    const frames=(buffer+chunk).split('\n\n');
    buffer=frames.pop();
    for(const frame of frames){
      if(!frame.startsWith(':'))yield frame.replace(/^retry: \d+\n/,'');
    }
  }
  assert.equal(buffer,'');
}

test('admin session, live order events, retries and filtered inbox',{timeout:15000},async t=>{
  const signal=AbortSignal.any([t.signal,AbortSignal.timeout(10000)]);
  const {admin,shop,password}=await startServer(t,signal);
  let cookie='';
  async function request(path,status,{body,origin=admin,method=body?'POST':'GET'}={}){
    const headers={origin};
    if(cookie && path!=='/api/requests')headers.cookie=cookie;
    if(body)headers['content-type']='application/json';
    const res=await fetch(admin+path,{method,headers,body:JSON.stringify(body),signal,redirect:'error'});
    assert.equal(res.status,status,method+' '+path+' returned '+res.status);
    return res;
  }
  const search=async body=>(await request('/api/orders/search',200,{body})).json();
  await request('/api/events',401);
  await request('/api/orders/search',401,{body:{}});
  const login=await request('/api/login',200,{body:{password}});
  const header=login.headers.get('set-cookie');
  assert.match(header,/HttpOnly/i);
  assert.match(header,/SameSite=Strict/i);
  cookie=header.split(';')[0];
  await request('/api/events',403,{origin:shop});
  const stream=await request('/api/events',200);
  assert.match(stream.headers.get('content-type'),/^text\/event-stream/);
  const feed=events(stream.body);
  assert.equal((await feed.next()).value,'data: ready');

  const booking={id:'A0B1C2D3E4F506',kind:'visit',name:'Тестовый гость',phone:'+70000000000',
    date:simferopol(Date.now()+86400000).date,time:'14:15',seat:'garden',guests:2,
    chair:false,note:'',food:[],total:0,consent:true};
  const submit=(body,status)=>request('/api/requests',status,{body,origin:shop});
  assert.deepEqual(await (await submit(booking,201)).json(),{id:booking.id});
  assert.equal((await feed.next()).value,'data: new');
  await submit(booking,200);
  assert.deepEqual(await (await submit({...booking,guests:3},409)).json(),{});
  assert.deepEqual(await (await submit({...booking,id:'B0B1C2D3E4F506'},409)).json(),{code:'seat_busy'});
  const inbox=await search({q:'ТЕСТОВЫЙ'});
  assert.equal(inbox.pending,1);
  assert.deepEqual(inbox.orders.map(o=>o.id),[booking.id]);
  assert.equal(inbox.orders[0].guests,2);

  await request('/api/orders/'+booking.id,200,{method:'PATCH',
    body:{status:'confirmed',revision:inbox.orders[0].revision}});
  // No extra new event from either retry should precede this update.
  assert.equal((await feed.next()).value,'data: changed');
  assert.equal((await search({})).pending,0);
  await submit({...booking,id:'B0B1C2D3E4F506',name:'Другой гость',seat:'window'},201);
  assert.equal((await feed.next()).value,'data: new');
  const filtered=await search({q:'тестовый',status:'confirmed'});
  assert.equal(filtered.counts.new,0);
  assert.equal(filtered.pending,1);
  assert.deepEqual(filtered.orders.map(o=>[o.id,o.status,o.revision]),[[booking.id,'confirmed',2]]);
  assert.equal((await search({status:'new'})).orders.length,1);

  const logout=await request('/api/logout',200,{body:{}});
  assert.match(logout.headers.get('set-cookie'),/Max-Age=0/);
  assert.equal((await feed.next()).done,true);
  await request('/api/events',401);
  await request('/api/orders/search',401,{body:{}});
});

test('public availability, competing requests and authenticated seating changes',{timeout:15000},async t=>{
  const signal=AbortSignal.any([t.signal,AbortSignal.timeout(10000)]);
  const {admin,shop,password}=await startServer(t,signal);
  const date=simferopol(Date.now()+86400000).date;
  const visit={kind:'visit',date,time:'11:15',seat:'window',guests:3,chair:true,
    food:[{key:'Пицца|Пепперони',price:580,count:2}],total:1160,
    name:'Тестовый гость',phone:'+70000000000',note:'Без лука',consent:true};
  const path='/api/availability?date='+date+'&time=11%3A15';
  const check=(url=path,origin=shop,method='GET')=>fetch(admin+url,{method,headers:{origin},signal});
  let cookie='';
  function post(url,body,origin=admin,method='POST'){
    const headers={origin,'content-type':'application/json'};
    if(cookie && origin===admin)headers.cookie=cookie;
    return fetch(admin+url,{method,headers,body:JSON.stringify(body),signal});
  }
  const seat=()=>post('/api/seating',{date});
  const submit=id=>post('/api/requests',{...visit,id},shop);
  const change=(id,status,revision)=>post('/api/orders/'+id,{status,revision},admin,'PATCH');

  for(const file of ['/booking.js','/seating.js','/seating.css']){
    const res=await check(file,admin);
    assert.equal(res.status,200);
    assert.match(res.headers.get('content-type'),file.endsWith('.js')?/javascript/:/css/);
    assert.doesNotMatch(res.headers.get('content-security-policy'),/unsafe-inline/);
  }
  const preflight=await check(path,shop,'OPTIONS');
  assert.equal(preflight.status,204);
  assert.equal(preflight.headers.get('access-control-allow-methods'),'GET, OPTIONS');
  assert.equal((await check(path,admin)).status,403);
  assert.equal((await fetch(admin+path,{signal})).status,403);
  for(const query of ['date=2099-02-29&time=11:15','date=2000-01-01&time=11:15',
    'date='+date,'date='+date+'&time=11:14','date='+date+'&time=23:00',
    'date='+date+'&time=11:15&time=11:30']){
    assert.equal((await check('/api/availability?'+query)).status,422);
  }
  assert.deepEqual(await (await check()).json(),{busy:[]});
  const ids=['A0000000000001','A0000000000002'];
  const attempts=await Promise.all(ids.map(submit));
  assert.deepEqual(attempts.map(r=>r.status).sort(),[201,409]);
  const accepted=attempts.findIndex(r=>r.status===201);
  const winner=ids[accepted], loser=ids[1-accepted];
  assert.deepEqual(await attempts[1-accepted].json(),{code:'seat_busy'});
  const occupied=await check();
  assert.equal(occupied.status,200);
  assert.equal(occupied.headers.get('access-control-allow-origin'),shop);
  assert.equal(occupied.headers.get('cache-control'),'no-store');
  assert.deepEqual(await occupied.json(),{busy:[visit.seat]});
  assert.equal((await seat()).status,401);
  assert.equal((await post('/api/seating',{date},shop)).status,403);
  const login=await post('/api/login',{password});
  cookie=login.headers.get('set-cookie').split(';')[0];
  assert.equal((await post('/api/seating',{date:'2025-02-29'})).status,422);
  const report=await (await seat()).json();
  assert.equal(report.orders.length,1);
  const saved=report.orders[0];
  for(const field of ['date','time','seat','guests','phone','name','note','chair','total']){
    assert.equal(saved[field],visit[field]);
  }
  assert.equal(saved.id,winner);
  assert.equal(saved.status,'new');
  assert.equal(saved.food[0].count,2);
  assert.equal((await change(winner,'cancelled',1)).status,200);
  assert.deepEqual(await (await check()).json(),{busy:[]});
  assert.equal((await submit(loser)).status,201);
  const conflict=await change(winner,'confirmed',2);
  assert.equal(conflict.status,409);
  assert.deepEqual(await conflict.json(),{code:'seat_busy'});
  const stale=await change(winner,'confirmed',1);
  assert.equal(stale.status,409);
  assert.deepEqual(await stale.json(),{});
  assert.equal((await post('/api/logout',{})).status,200);
  assert.equal((await seat()).status,401);
});

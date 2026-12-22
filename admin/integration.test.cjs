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
  await submit({...booking,guests:3},409);
  const inbox=await search({q:'ТЕСТОВЫЙ'});
  assert.equal(inbox.pending,1);
  assert.deepEqual(inbox.orders.map(o=>o.id),[booking.id]);
  assert.equal(inbox.orders[0].guests,2);

  await request('/api/orders/'+booking.id,200,{method:'PATCH',
    body:{status:'confirmed',revision:inbox.orders[0].revision}});
  // No extra new event from either retry should precede this update.
  assert.equal((await feed.next()).value,'data: changed');
  assert.equal((await search({})).pending,0);
  await submit({...booking,id:'B0B1C2D3E4F506',name:'Другой гость'},201);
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

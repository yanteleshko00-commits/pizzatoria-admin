'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {orders}=require('./orders.cjs');
const {simferopol}=require('../booking.js');
const {menuData}=require('../menu.js');
const order={id:'A0B1C2D3E4A5B6',kind:'visit',name:'Гость',phone:'+70000000000',
  seat:'garden',chair:true,guests:3,note:'Без лука',food:[],total:0,consent:true,
  date:simferopol(Date.now()+86400000).date,time:'14:15'};
const pizza={key:'Пицца|Пепперони|basil,olives',price:720,count:2};
const pickup={...order,kind:'takeaway',seat:'',chair:false,guests:0,food:[pizza],total:1440};
function memory(){return orders(new DatabaseSync(':memory:'))}
test('reservation, idempotence, filters and competing status edits',()=>{
  const db=memory();
  assert.equal(db.submit(order),201);
  assert.equal(db.submit(order),200);
  assert.equal(db.submit(pickup),409);
  const list=q=>db.list(new URLSearchParams(q));
  assert.equal(list('q=ГОСТ').counts.new,1);
  assert.equal(list('q=000-00').orders[0].place,'На веранде у зелени');
  assert.equal(list('kind=takeaway').counts.all,0);
  assert.equal(db.change(order.id,{status:'confirmed',revision:1}),200);
  assert.equal(db.change(order.id,{status:'done',revision:1}),409);
  assert.equal(list('status=new').orders.length,0);
  assert.equal(list('status=confirmed&date='+order.date).orders[0].revision,2);
});
test('takeaway and extras, server-side pricing',()=>{
  const db=memory();
  assert.equal(db.submit(pickup),201);
  assert.equal(db.list(new URLSearchParams()).orders[0].food[0].additions,'Базилик 10 г, Маслины 30 г');
  for(const override of [{total:1},{food:[],total:0},{food:[{...pizza,count:-1}]},
    {food:[{...pizza,price:1}],total:2},{food:[{...pizza,key:'Пицца|Пепперони|invalid'}]}]){
    assert.equal(db.submit({...pickup,...override}),422);
  }
});
test('invalid reservation data',()=>{
  const db=memory();
  for(const override of [{name:''},{consent:false},{phone:'x'},{time:'23:00'},{date:'2000-01-01'},
    {date:'2099-02-30'},{guests:0},{seat:'constructor'},{id:'invalid'},{kind:'unknown'}]){
    assert.equal(db.submit({...order,...override}),422);
  }
});
test('catalog lookup and paging',()=>{
  const db=memory();
  let group,n=0;
  for(const row of menuData.trim().split('\n')){
    if(row.startsWith('##'))continue;
    if(row.startsWith('#')){group=row.slice(1);continue}
    const [name,cost]=row.split('|');
    const key=group+'|'+name,price=Number(cost);
    assert.equal(db.submit({...pickup,id:String(++n).padStart(14,'0'),food:[{key,price,count:1}],total:price}),201,key);
  }
  const page=db.list(new URLSearchParams('page=2'));
  assert.equal(page.counts.all,n);
  assert.equal(page.page,2);
});

test('a late retry acknowledges a saved order without reopening a past slot',()=>{
  const db=new DatabaseSync(':memory:');
  const api=orders(db);
  const old={...order,date:'2025-11-02'};
  const {validate}=require('./orders.cjs');
  const at=Date.parse('2025-11-02T08:00:00Z');
  const details=JSON.stringify(validate(old,at));
  db.prepare('INSERT INTO orders(id,created,details) VALUES(?,?,?)').run(old.id,at,details);
  assert.equal(api.submit(old),200);
  assert.equal(api.submit({...old,guests:5}),409);
  assert.equal(api.submit({...old,id:'00000000AAAAAA'}),422);
  assert.equal(api.list(new URLSearchParams()).counts.all,1);
  db.close();
});

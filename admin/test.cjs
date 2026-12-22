'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {orders}=require('./orders.cjs');
const {simferopol,seats}=require('../booking.js');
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
  assert.equal(list('q=000-00').orders[0].place,seats.garden.title);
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
  const details=JSON.stringify({...validate(old,at),place:'Старое название'});
  db.prepare('INSERT INTO orders(id,created,details) VALUES(?,?,?)').run(old.id,at,details);
  assert.equal(api.submit(old),200);
  assert.equal(api.submit({...old,guests:5}),409);
  assert.equal(api.submit({...old,id:'00000000AAAAAA'}),422);
  assert.equal(api.list(new URLSearchParams()).counts.all,1);
  db.close();
});

test('only overlapping visits on the same day and table block a 90-minute slot',()=>{
  const api=memory();
  const busy=time=>api.availability(order.date,time).busy;
  const other={...order,id:'00000000AAAAAA'};
  assert.equal(api.submit(order),201);
  for(const time of ['13:00','14:15','15:30']){
    assert.deepEqual(busy(time),[order.seat]);
    assert.equal(api.submit({...other,time}),'seat_busy');
  }
  for(const time of ['12:45','15:45'])assert.deepEqual(busy(time),[]);
  assert.equal(api.submit({...other,time:'15:45'}),201);
  // A new 15:00 visit would overlap both bookings, but the public result is unique.
  assert.deepEqual(busy('15:00'),[order.seat]);
  assert.equal(api.submit({...order,id:'00000000BBBBBB',seat:'window'}),201);
  assert.equal(api.submit({...pickup,id:'00000000CCCCCC'}),201);
  assert.deepEqual(busy(order.time),['garden','window']);
  const later=simferopol(Date.now()+3*86400000).date;
  assert.deepEqual(api.availability(later,order.time),{busy:[]});
  assert.equal(api.submit({...order,id:'00000000DDDDDD',date:later}),201);
  assert.equal(api.submit({...order,id:'00000000EEEEEE',time:'22:45'}),201);
  assert.deepEqual(busy('21:30'),[order.seat]);
  assert.deepEqual(busy('21:15'),[]);
  assert.equal(api.seating(order.date).orders.length,4);
});

test('cancellation and completion release tables, reopening must reacquire them',()=>{
  const api=memory(), other={...order,id:'00000000AAAAAA',time:'15:00'};
  assert.equal(api.submit(order),201);
  assert.equal(api.change(order.id,{status:'confirmed',revision:1}),200);
  assert.equal(api.submit(other),'seat_busy');
  assert.equal(api.change(order.id,{status:'cancelled',revision:2}),200);
  assert.deepEqual(api.availability(order.date,order.time).busy,[]);
  assert.equal(api.submit(other),201);
  assert.equal(api.submit(order),200);
  for(const status of ['new','confirmed']){
    assert.equal(api.change(order.id,{status,revision:3}),'seat_busy');
  }
  assert.deepEqual(api.seating(order.date).orders.map(o=>o.id),[other.id]);
  assert.equal(api.change(other.id,{status:'done',revision:1}),200);
  assert.deepEqual(api.seating(order.date).orders,[]);
  assert.equal(api.change(order.id,{status:'confirmed',revision:3}),200);
  assert.equal(api.change(other.id,{status:'new',revision:2}),'seat_busy');
  assert.equal(api.seating(order.date).orders[0].revision,4);
});

test('the daily schedule includes all tables in time order beyond the first inbox page',()=>{
  const api=memory();
  let count=0;
  for(const time of ['22:00','20:00','18:00','16:00','14:00','12:00','10:00']){
    for(const seat of Object.keys(seats)){
      const id=String(++count).padStart(14,'0');
      assert.equal(api.submit({...order,time,seat,id}),201);
    }
  }
  const schedule=api.seating(order.date).orders;
  assert.ok(count>30);
  assert.equal(schedule.length,count);
  assert.equal(schedule[0].time,'10:00');
  assert.equal(schedule.at(-1).time,'22:00');
  assert.deepEqual(api.availability(order.date,'10:00').busy,Object.keys(seats).sort());
});

test('table numbers are unique, the last booking stops at closing',()=>{
  const {visitEnd,overlaps}=require('../booking.js');
  const numbers=Object.values(seats).map(s=>s.number);
  assert.equal(new Set(numbers).size,numbers.length);
  assert.equal(visitEnd('10:15'),'11:45');
  assert.equal(visitEnd('22:45'),'23:00');
  assert.equal(overlaps('10:15','11:45'),false);
  assert.equal(overlaps('22:45','21:30'),true);
});

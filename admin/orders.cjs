'use strict';
const {menuData,extras}=require('../menu.js');
const {seats,hours,simferopol,overlaps}=require('../booking.js');

const menu=new Map();
let group;
for(const row of menuData.trim().split('\n')){
  if(row.startsWith('##'))continue;
  if(row.startsWith('#')){group=row.slice(1);continue}
  const [name,cost]=row.split('|');
  menu.set(group+'|'+name,{group,name,price:Number(cost)});
}

function check(ok){
  if(!ok)throw new RangeError('invalid order');
}
function clean(value,max){
  check(typeof value==='string' && value.length<=max && !/[\x00-\x1f\x7f]/.test(value));
  return value.trim();
}
function line(item){
  const key=clean(item?.key,600);
  const [category,name,selection,...rest]=key.split('|');
  const base=menu.get(category+'|'+name);
  check(base && rest.length===0);
  const toppings=[];
  if(selection!==undefined){
    check(category==='Пицца' && selection);
    const codes=selection.split(',');
    const valid=Object.keys(extras).filter(code=>codes.includes(code));
    check(valid.join(',')===selection);
    for(const code of valid)toppings.push(extras[code]);
  }
  const price=base.price+toppings.reduce((sum,t)=>sum+t[1],0);
  const count=item.count;
  check(price===item.price && Number.isInteger(count) && count>0 && count<=99);
  return {key,name,additions:toppings.map(t=>t[0]).join(', '),price,count};
}
function validDate(date){
  return typeof date==='string' && /^\d{4}-\d\d-\d\d$/.test(date) &&
    !isNaN(Date.parse(date)) && new Date(date).toISOString().slice(0,10)===date;
}
function validSlot(date,time,now=Date.now()){
  return validDate(date) && hours(date,now).includes(time);
}
function validate(data,now=Date.now()){
  check(data && data.consent===true && typeof data.id==='string' && /^[0-9A-F]{14}$/.test(data.id));
  const {id,kind,date,time,seat,chair,guests}=data;
  check(kind==='visit'||kind==='takeaway');
  const name=clean(data.name,60), phone=clean(data.phone,16), note=clean(data.note,350);
  check(name && /^\+?\d{10,15}$/.test(phone));
  check(validSlot(date,time,now));
  check(Array.isArray(data.food) && data.food.length<=250);
  if(kind==='visit'){
    check(typeof seat==='string' && Object.hasOwn(seats,seat) && typeof chair==='boolean' &&
      Number.isInteger(guests) && guests>=1 && guests<=99);
  }else check(guests===0 && chair===false && seat==='' && data.food.length>0);
  const food=data.food.map(line);
  check(new Set(food.map(i=>i.key)).size===food.length);
  const total=food.reduce((sum,i)=>sum+i.price*i.count,0);
  check(total===data.total);
  return {id,kind,date,time,name,phone,note,guests,chair,seat,
    place:seat?seats[seat].title:'',food,total,consent:true};
}

const states=['new','confirmed','done','cancelled'];
const activeVisits="status IN ('new','confirmed') AND json_extract(details,'$.kind')='visit'";
function unpack({details,status,created,revision}){
  return {...JSON.parse(details),status,created,revision};
}
function orders(db){
  db.function('matches',(id,name,phone,q)=>{
    const digits=q.replace(/\D/g,'');
    return Number(name.toLowerCase().includes(q)||id.toLowerCase().includes(q)||
      (digits && /^[+0-9 ()-]+$/.test(q) && phone.includes(digits)));
  });
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA busy_timeout=3000;
    CREATE TABLE IF NOT EXISTS orders(
      id TEXT PRIMARY KEY, created INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'new',
      details TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1
    );
    CREATE INDEX IF NOT EXISTS by_time ON orders(created DESC);
    CREATE INDEX IF NOT EXISTS by_status ON orders(status,created DESC);
    CREATE INDEX IF NOT EXISTS active_visits ON orders(
      json_extract(details,'$.date'),json_extract(details,'$.time')
    ) WHERE ${activeVisits};
  `);
  const inbox=db.prepare("SELECT count(*) AS pending, max(rowid) AS latest FROM orders WHERE status='new'");
  const existing=db.prepare('SELECT created, details, revision FROM orders WHERE id=?');
  const insert=db.prepare('INSERT INTO orders(id,created,details) VALUES(?,?,?)');
  const update=db.prepare('UPDATE orders SET status=?,revision=revision+1 WHERE id=? AND revision=?');
  const onDate=`FROM orders WHERE ${activeVisits} AND json_extract(details,'$.date')=?`;
  const schedule=db.prepare(`SELECT * ${onDate} ORDER BY json_extract(details,'$.time'), created, rowid`);
  const occupied=db.prepare(`SELECT json_extract(details,'$.seat') AS seat,
    json_extract(details,'$.time') AS time ${onDate} AND id<>?`);
  function busySeats(date,time,exclude=''){
    const busy=new Set();
    for(const visit of occupied.all(date,exclude)){
      if(overlaps(time,visit.time))busy.add(visit.seat);
    }
    return busy;
  }
  function conflicts(order){
    return order.kind==='visit' && busySeats(order.date,order.time,order.id).has(order.seat);
  }
  // Acquire the SQLite writer lock before checking availability, including
  // when staff reopen a cancelled order. Never hold it across network I/O.
  function write(operation){
    db.exec('BEGIN IMMEDIATE');
    try{
      const result=operation();
      db.exec('COMMIT');
      return result;
    }catch(error){
      db.exec('ROLLBACK');
      throw error;
    }
  }
  return {
    availability(date,time){
      return {busy:[...busySeats(date,time)].sort()};
    },
    seating(date){
      return {orders:schedule.all(date).map(unpack)};
    },
    submit(body){
      return write(()=>{
        const old=typeof body?.id==='string' && existing.get(body.id);
        // A retry can arrive after the slot started or a table was renamed.
        // Compare at the original acceptance time with the stored display label.
        let order;
        const created=old?.created??Date.now();
        try{order=validate(body,created)}catch{return 422}
        if(old){
          order.place=JSON.parse(old.details).place;
          return old.details===JSON.stringify(order) ? 200 : 409;
        }
        if(conflicts(order))return 'seat_busy';
        insert.run(order.id,created,JSON.stringify(order));
        return 201;
      });
    },
    change(id,{status,revision}){
      if(!states.includes(status)||!Number.isSafeInteger(revision))return 422;
      return write(()=>{
        const old=existing.get(id);
        if(old?.revision!==revision)return 409;
        if((status==='new'||status==='confirmed') && conflicts(JSON.parse(old.details)))return 'seat_busy';
        return update.run(status,id,revision).changes ? 200 : 409;
      });
    },
    list(params){
      const filters=[], args=[];
      const status=params.get('status'), date=params.get('date'), kind=params.get('kind');
      const q=(params.get('q')||'').trim().toLowerCase().slice(0,80);
      if(date){filters.push("json_extract(details,'$.date')=?");args.push(date)}
      if(kind){filters.push("json_extract(details,'$.kind')=?");args.push(kind)}
      if(q){
        filters.push("matches(id,json_extract(details,'$.name'),json_extract(details,'$.phone'),?)");
        args.push(q);
      }
      const where=()=>filters.length?' WHERE '+filters.join(' AND '):'';
      const counts={all:0,new:0,confirmed:0,done:0,cancelled:0};
      for(const row of db.prepare('SELECT status,count(*) AS n FROM orders'+where()+' GROUP BY status').all(...args)){
        counts[row.status]=row.n;
        counts.all+=row.n;
      }
      if(states.includes(status)){filters.push('status=?');args.push(status)}
      const size=30, pages=Math.max(1,Math.ceil(counts[status||'all']/size)||1);
      const page=Math.max(1,Math.min(parseInt(params.get('page'),10)||1,pages));
      const rows=db.prepare('SELECT * FROM orders'+where()+' ORDER BY created DESC,rowid DESC LIMIT ? OFFSET ?')
        .all(...args,size,(page-1)*size);
      const {pending,latest}=inbox.get();
      return {counts,page,pages,pending,latest,today:simferopol().date,orders:rows.map(unpack)};
    }
  };
}
module.exports={orders,validate,validDate,validSlot};

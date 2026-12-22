'use strict';
const $=s=>document.querySelector(s);
const esc=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const amount=n=>n.toLocaleString('ru-RU')+' ₽';
const day=s=>s.split('-').reverse().join('.');
const localTime=(n,withDate=false)=>new Date(n).toLocaleString('ru-RU',{
  timeZone:'Europe/Moscow',hour:'2-digit',minute:'2-digit',...(withDate?{day:'2-digit',month:'2-digit',year:'numeric'}:{second:'2-digit'})
});
const names={new:'Новый',confirmed:'Подтверждён',done:'Завершён',cancelled:'Отменён'};
const icon=id=>'<svg aria-hidden="true"><use href="#'+id+'"/></svg>';
const tomorrow=()=>new Date(Date.parse(data.today)+86400000).toISOString().slice(0,10);
const visitDate=date=>date===data.today?'Сегодня':date===tomorrow()?'Завтра':day(date);
const tabs={all:'Все',new:'Новые',confirmed:'Подтверждённые',done:'Завершённые',cancelled:'Отменённые'};
const dialog=$('dialog');
const badge=o=>'<span class="badge '+o.status+'">'+names[o.status]+'</span>';
let status='all', page=1, selection, data, sequence=0, debounce;
let stream, retryStreamAt=0, audio, noticeTimer, notified=0, inFlight=false;
const originalTitle=document.title;
function notify(message){
  clearTimeout(noticeTimer);
  $('#notice').textContent=message;
  noticeTimer=setTimeout(()=>$('#notice').textContent='',6000);
}
function setSound(enabled){
  const button=$('#sound');
  button.setAttribute('aria-pressed',String(enabled));
  button.title=(enabled?'Выключить':'Включить')+' звук новых заказов';
  button.innerHTML=icon(enabled?'bell':'quiet')+'<span>Звук '+(enabled?'включён':'выключен')+'</span>';
}
function chime(){
  if(!audio || $('#sound').getAttribute('aria-pressed')!=='true')return;
  for(const [offset,hz] of [[0,660],[.14,880]]){
    const oscillator=audio.createOscillator(), gain=audio.createGain();
    const start=audio.currentTime+offset;
    oscillator.frequency.value=hz;
    gain.gain.setValueAtTime(.001,start);
    gain.gain.exponentialRampToValueAtTime(.16,start+.015);
    gain.gain.exponentialRampToValueAtTime(.001,start+.38);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(start);oscillator.stop(start+.4);
  }
}
$('#sound').onclick=async()=>{
  if($('#sound').getAttribute('aria-pressed')==='true')return setSound(false);
  try{
    audio??=new AudioContext();
    await audio.resume();
    setSound(true);chime();
  }catch{notify('Браузер не разрешил воспроизвести звук.')}
};
function subscribe(){
  if(stream || !window.EventSource || Date.now()<retryStreamAt)return;
  stream=new EventSource('/api/events');
  stream.onmessage=()=>{
    // Re-read on initial connection and reconnect to cover missed events.
    refresh();
  };
  stream.onerror=()=>{
    $('#sync').textContent='Проверяем связь…';
    $('#sync').classList.remove('live');
    if(stream?.readyState===EventSource.CLOSED){
      stream=null;
      retryStreamAt=Date.now()+15000;
    }
    if(!inFlight)refresh();
  };
}
for(const [key,label] of Object.entries(names))$('#status').add(new Option(label,key));
for(const [key,label] of Object.entries(tabs)){
  const button=document.createElement('button');
  button.innerHTML=label+' <b></b>';
  button.dataset.key=key;
  button.onclick=()=>{status=key;start()};
  $('#tabs').append(button);
}
async function api(path,method='GET',payload){
  const options={method,cache:'no-store',signal:AbortSignal.timeout(12000)};
  if(payload){
    options.headers={'Content-Type':'application/json'};
    options.body=JSON.stringify(payload);
  }
  const response=await fetch('/api/'+path,options);
  if(!response.ok)throw Object.assign(new Error(),{code:response.status});
  return response.json();
}
function lock(){
  sequence++;
  stream?.close();
  stream=null;
  retryStreamAt=0;
  inFlight=false;
  setSound(false);
  document.title=originalTitle;
  notified=0;
  clearTimeout(noticeTimer);
  $('#notice').textContent='';
  $('#inbox').hidden=true;
  clearTimeout(debounce);
  dialog.close();
  data=selection=null;
  status='all';page=1;
  $('#rows').replaceChildren();
  $('#details').replaceChildren();
  $('#dashboard').hidden=true;
  $('#login').hidden=false;
  for(const id of ['q','date','kind','password'])$('#'+id).value='';
  $('#password').type='password';
  $('#show').setAttribute('aria-pressed','false');
  $('#show').setAttribute('aria-label','Показать пароль');
}
$('#show').onclick=()=>{
  const visible=$('#password').type==='password';
  $('#password').type=visible?'text':'password';
  $('#show').setAttribute('aria-pressed',String(visible));
  $('#show').setAttribute('aria-label',visible?'Скрыть пароль':'Показать пароль');
};
$('#enter').onsubmit=async e=>{
  e.preventDefault();
  $('#signin').disabled=true;
  $('#loginError').textContent='';
  try {
    await api('login','POST',{password:$('#password').value});
    $('#password').value='';
    await refresh();
  }catch(e){
    $('#loginError').textContent=e.code===401?'Неверный пароль.':e.code===429?
      'Слишком много попыток. Попробуйте через 10 минут.':'Нет связи с сервером. Попробуйте снова.';
  }finally{$('#signin').disabled=false}
};
$('#logout').onclick=async()=>{
  try{await api('logout','POST',{});lock()}
  catch{$('#error').textContent='Не удалось выйти. Проверьте сеть и повторите попытку.'}
};
function render(){
  page=data.page;
  const pending=data.pending;
  document.title=(pending?'('+pending+') ':'')+originalTitle;
  const visibleNew=data.orders.filter(order=>order.status==='new').length;
  $('#inbox').hidden=!pending || (page===1&&visibleNew===Math.min(pending,30));
  $('#inbox span').textContent='Новые заказы ('+pending+') · Показать все';
  $('#date').classList.toggle('unset',!$('#date').value);
  $('#today').setAttribute('aria-pressed',$('#date').value===data.today);
  $('#tomorrow').setAttribute('aria-pressed',$('#date').value===tomorrow());
  for(const b of $('#tabs').children){
    b.setAttribute('aria-pressed',String(b.dataset.key===status));
    b.querySelector('b').textContent=data.counts[b.dataset.key];
  }
  $('#pager').hidden=data.pages===1;
  $('#prev').disabled=page===1;
  $('#next').disabled=page===data.pages;
  $('#counter').textContent=page+' из '+data.pages;
  const rows=$('#rows');
  const focus=document.activeElement?.dataset.order;
  if(!data.orders.length){
    const filtered=status!=='all'||$('#q').value||$('#date').value||$('#kind').value;
    rows.innerHTML='<div class="empty"><svg><use href="#receipt"/></svg><h3>'+
      (filtered?'Заказов не найдено</h3><p>Измените фильтры или сбросьте поиск.':
      'Заказов пока нет</h3><p>Бронирования и заказы на самовывоз появятся здесь автоматически.')+'</p></div>';
    return;
  }
  rows.replaceChildren(...data.orders.map(o=>{
    const button=document.createElement('button');
    button.className='grid';
    button.dataset.order=o.id;
    const visit=o.kind==='visit';
    const dishes=o.food.map(i=>i.name+(i.count>1?' × '+i.count:'')).join(', ');
    button.innerHTML=`
      <span class="time">${o.time}<small>${visitDate(o.date)}</small></span>
      <span class="guest">${esc(o.name)}<small>${esc(o.phone)}</small></span>
      <span class="type">${icon(o.kind)}<span>${visit?'Столик · '+o.guests+' чел.':'Самовывоз'}
        <small>${esc(visit?o.place:dishes)}</small></span></span>
      <span class="sum">${o.total?amount(o.total):'Без блюд'}</span>
      ${badge(o)}${icon('nextIcon')}`;
    button.onclick=()=>openOrder(o);
    return button;
  }));
  if(focus)[...rows.children].find(el=>el.dataset.order===focus)?.focus({preventScroll:true});
}
async function refresh(){
  const seq=++sequence;
  inFlight=true;
  const params=new URLSearchParams({page,status,q:$('#q').value,date:$('#date').value,kind:$('#kind').value});
  try{
    const result=await api('orders/search','POST',Object.fromEntries(params));
    if(seq!==sequence)return;
    const incoming=data && result.latest>notified;
    if(result.latest)notified=Math.max(notified,result.latest);
    data=result;
    $('#login').hidden=true;
    $('#dashboard').hidden=false;
    subscribe();
    const live=stream?.readyState===1;
    $('#sync').textContent=(live?'На связи · ':'Обновлено в ')+localTime(Date.now());
    $('#sync').classList.toggle('live',live);
    $('#error').textContent='';
    render();
    if(incoming){
      notify('Получен новый заказ с сайта');
      chime();
    }
  }catch(e){
    if(seq!==sequence)return;
    if(e.code===401){lock();return}
    $('#sync').classList.remove('live');
    $('#sync').textContent='Нет связи';
    $($('#login').hidden?'#error':'#loginError').textContent='Не удалось обновить заказы. Проверьте соединение.';
  }finally{if(seq===sequence)inFlight=false}
}
function start(){page=1;refresh()}
$('#prev').onclick=()=>{page--;refresh()};
$('#next').onclick=()=>{page++;refresh()};
$('#refresh').onclick=refresh;
$('#q').oninput=()=>{clearTimeout(debounce);debounce=setTimeout(start,300)};
$('#kind').onchange=$('#date').onchange=start;
function toggleDate(value){
  $('#date').value=$('#date').value===value?'':value;
  start();
}
$('#today').onclick=()=>toggleDate(data.today);
$('#tomorrow').onclick=()=>toggleDate(tomorrow());
$('#inbox').onclick=()=>clearFilters('new');
$('#reset').onclick=()=>clearFilters('all');
function clearFilters(key){
  $('#q').value=$('#date').value=$('#kind').value='';
  status=key;start();
  $('#tabs').scrollLeft=0;
}
function openOrder(o){
  selection=o;
  $('#saveError').textContent='';
  $('#status').value=o.status;
  $('#save').disabled=true;
  $('#details').innerHTML=`
    <small>№ ${o.id} · Получен ${localTime(o.created,true)}</small>
    <section>
      <div class="row"><h3>${esc(o.name)}</h3>${badge(o)}</div>
      <a href="tel:${o.phone}">${o.phone}</a>
    </section>
    <section><strong>${icon(o.kind)} ${o.kind==='visit'?'Столик':'Самовывоз'} · ${day(o.date)} в ${o.time}</strong>
      ${o.kind==='visit'?'<div>'+esc(o.place)+' · Гостей '+o.guests+(o.chair?' · Детский стул':'')+'</div>':''}
      ${o.note?'<div><small>Пожелания</small>'+esc(o.note)+'</div>':''}
    </section>
    <section>${o.food.length?o.food.map(i=>`
      <div class="row"><span>${esc(i.name)} × ${i.count}
      ${i.additions?'<small>+ '+esc(i.additions)+'</small>':''}</span><b>${amount(i.count*i.price)}</b></div>`).join('')+
      '<div class="row"><strong>Итого</strong><b>'+amount(o.total)+'</b></div>':'Без предзаказа'}</section>`;
  dialog.showModal();
  dialog.scrollTop=0;
}
$('#hide').onclick=()=>dialog.close();
$('#status').onchange=()=>{$('#save').disabled=$('#status').value===selection.status};
$('#change').onsubmit=async e=>{
  e.preventDefault();
  const selected=selection;
  $('#save').disabled=$('#hide').disabled=$('#status').disabled=true;
  try{
    await api('orders/'+selected.id,'PATCH',{status:$('#status').value,revision:selected.revision});
    dialog.close();
    notify('Статус заказа сохранён');
    await refresh();
  }catch(e){
    if(e.code===401)return lock();
    $('#saveError').textContent=e.code===409?'Заявка уже изменена. Откройте её снова.':'Не удалось сохранить статус. Повторите попытку.';
    $('#save').disabled=false;
    if(e.code===409)refresh();
  }finally{$('#hide').disabled=$('#status').disabled=false}
};
dialog.oncancel=e=>{if($('#hide').disabled)e.preventDefault()};
function poll(){
  if(!document.hidden&&!$('#dashboard').hidden&&!inFlight)refresh();
}
document.addEventListener('visibilitychange',poll);
window.addEventListener('online',poll);
window.addEventListener('pageshow',e=>{if(e.persisted)poll()});
// Poll even when the stream is open, in case an intermediary buffers events.
setInterval(poll,15000);
refresh();

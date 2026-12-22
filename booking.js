// Общее описание мест и заявки для формы и сервера.
const seats = {
  window: {zone:'Зал', title:'У окна на диване', short:'У окна', x:30, y:60.5},
  center: {zone:'Зал', title:'В центре зала', short:'В центре', x:64, y:63},
  kitchen:{zone:'Зал', title:'У открытой кухни', short:'У кухни', x:79, y:58},
  terrace:{zone:'Веранда',title:'На веранде у окна',short:'У окна', x:23, y:60.5},
  garden:{zone:'Веранда',title:'На веранде у зелени',short:'У зелени', x:61, y:59}
};
function simferopol(now=Date.now()) {
  const local=new Date(now+3*3600000).toISOString();
  return {date:local.slice(0,10),time:local.slice(11,16)};
}
function hours(date,now=Date.now()){
  const today=simferopol(now), slots=[];
  for(let m=600;m<1380;m+=15){
    const t=String(Math.floor(m/60))+':'+String(m%60).padStart(2,'0');
    if(date>today.date||date===today.date&&t>today.time)slots.push(t);
  }
  return slots;
}
const prettyDate = s => s.split('-').reverse().join('.');
function bookingText(d) {
  const out=[
    'Пиццатория · Заявка '+d.id,
    'Заказ — '+(d.kind==='visit'?'В ресторане':'Самовывоз'),
    'Когда — '+prettyDate(d.date)+' '+d.time,
    'Имя — '+d.name,
    'Телефон — '+d.phone
  ];
  if(d.kind==='visit')out.push('Гостей — '+d.guests, 'Место — '+seats[d.seat].title, 'Детский стул — '+(d.chair?'Да':'Нет'));
  for(const item of d.food){
    out.push('• '+item.label+' × '+item.count+' — '+(item.count*item.price)+' ₽');
  }
  if(d.food.length)out.push('Предварительно — '+d.total+' ₽');
  else out.push('Блюда выберем на месте');
  if(d.note)out.push('Пожелания — '+d.note);
  out.push('Подтвердите, пожалуйста, заявку.');
  return out.join('\n');
}

if(typeof module!=='undefined') module.exports={seats,hours,simferopol};

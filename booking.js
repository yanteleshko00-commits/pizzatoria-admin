// Условные номера на схеме. Старые ключи и названия сохранены для повторных заявок.
const seats = {
  window:  {number:'01', zone:'Зал', title:'У окна на диване', short:'У окна', x:104, y:105, sofa:true},
  glass:   {number:'02', zone:'Зал', title:'На диване у витража', short:'У витража', x:300, y:105, sofa:true},
  kitchen: {number:'03', zone:'Зал', title:'У открытой кухни', short:'У кухни', x:497, y:125},
  lounge:  {number:'04', zone:'Зал', title:'В уголке у зелени', short:'В уголке', x:104, y:311},
  center:  {number:'05', zone:'Зал', title:'В центре зала', short:'В центре', x:300, y:311},
  bar:     {number:'06', zone:'Зал', title:'В зале со стороны бара', short:'У бара', x:497, y:311},
  terrace: {number:'07', zone:'Веранда', title:'На веранде у окна', short:'У окна', x:154, y:105, sofa:true},
  corner:  {number:'08', zone:'Веранда', title:'В углу веранды', short:'В уголке', x:446, y:105, sofa:true},
  garden:  {number:'09', zone:'Веранда', title:'На веранде у зелени', short:'У зелени', x:154, y:307, sofa:true},
  lights:  {number:'10', zone:'Веранда', title:'На веранде под гирляндой', short:'Под гирляндой', x:446, y:307, sofa:true}
};
const visitMinutes=90;
function minutes(time){
  const [h,m]=time.split(':').map(Number);
  return h*60+m;
}
function visitEnd(time){
  const end=Math.min(23*60,minutes(time)+visitMinutes);
  return Math.floor(end/60)+':'+String(end%60).padStart(2,'0');
}
function overlaps(timeA,timeB){
  return Math.abs(minutes(timeA)-minutes(timeB))<visitMinutes;
}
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
    'Когда — '+prettyDate(d.date)+' '+d.time+(d.kind==='visit'?'–'+visitEnd(d.time):''),
    'Имя — '+d.name,
    'Телефон — '+d.phone
  ];
  if(d.kind==='visit')out.push('Гостей — '+d.guests, 'Столик '+seats[d.seat].number+' · '+seats[d.seat].title, 'Детский стул — '+(d.chair?'Да':'Нет'));
  for(const item of d.food){
    out.push('• '+item.label+' × '+item.count+' — '+(item.count*item.price)+' ₽');
  }
  if(d.food.length)out.push('Предварительно — '+d.total+' ₽');
  else out.push('Блюда выберем на месте');
  if(d.note)out.push('Пожелания — '+d.note);
  out.push('Подтвердите, пожалуйста, заявку.');
  return out.join('\n');
}

if(typeof module!=='undefined') module.exports={seats,hours,simferopol,visitMinutes,visitEnd,overlaps};

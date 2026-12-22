'use strict';
// Each room uses one set of coordinates for the furniture, the hit areas and
// the numbers. Project local floor coordinates onto the inclined drawing.
function seatingPlan(container,{admin=false,onSelect}){
  const prefix='room-'+(++seatingPlan.nextId)+'-';
  const paint=name=>'url(#'+prefix+name+')';
  const repeat=(n,draw)=>Array.from({length:n},(_,i)=>draw(i)).join('');
  const point=(x,y,z=0)=>[162+x-.31*y,122+.146*x+.642*y-.91*z];
  const floor=(x,y,z=0)=>'matrix(1 .146 -.31 .642 '+point(x,y,z).join(' ')+')';
  const wall=(x,y,z=0)=>'matrix(1 .146 0 1 '+point(x,y,z).join(' ')+')';
  const side=(x,y,z=0)=>'matrix(.31 -.642 0 1 '+point(x,y,z).join(' ')+')';
  const group=(matrix,content)=>'<g transform="'+matrix+'">'+content+'</g>';
  const rect=(x,y,w,h,fill,rx=0,stroke='none',sw=1,attributes='')=>
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" ${attributes}/>`;
  function box(x,y,z,w,d,h,top,face,edge,line='none'){
    return group(wall(x,y+d,z+h),rect(0,0,w,h*.91,face,0,line))+
      group(side(x+w,y+d,z+h),rect(0,0,d,h*.91,edge,0,line))+
      group(floor(x,y,z+h),rect(0,0,w,d,top,0,line));
  }
  function gradient(id,colors,radial=false){
    const tag=radial?'radialGradient':'linearGradient';
    return `<${tag} id="${prefix+id}" ${radial?'':'x2="0.35" y2="1"'}>`+
      colors.map((color,i)=>`<stop offset="${i/(colors.length-1)}" stop-color="${color}"/>`).join('')+`</${tag}>`;
  }
  const defs=`<defs>
    ${gradient('deck',['#295260','#163c47','#204957'])}
    ${gradient('glass',['#4497ab','#265975','#1b3c58'])}
    ${gradient('cushion',['#417a8d','#1b4959'])}
    ${gradient('leaf',['#94f4a8','#3cad82','#10635f'])}
    ${gradient('oven',['#ff9572','#cc4848','#743447'])}
    ${gradient('lamp',['#ffffc8','#fcae4855','#fdb45b00'],true)}
    ${gradient('shadow',['#001117c4','#00111700'],true)}
    <linearGradient id="${prefix}beam" x2="0" y2="1">
      <stop stop-color="#69caff" stop-opacity="0"/>
      <stop offset="1" stop-color="#73ccff" stop-opacity=".5"/>
    </linearGradient>
    <linearGradient id="${prefix}sheen" x2=".28" y2="1">
      <stop stop-color="#fff" stop-opacity=".43"/>
      <stop offset=".46" stop-color="#fff" stop-opacity=".06"/>
      <stop offset="1" stop-color="#165f6b" stop-opacity=".12"/>
    </linearGradient>
    <pattern id="${prefix}tile" width="36" height="21" patternUnits="userSpaceOnUse">
      <path d="M6 0H18L24 10.5 18 21H6L0 10.5Z" fill="#9abbb7"/>
      <path d="M24 10.5H36M6 0H18L24 10.5 18 21H6L0 10.5Z" stroke="#396673" fill="none"/>
    </pattern>
    <filter id="${prefix}glow" x="-60%" y="-80%" width="220%" height="260%">
      <feGaussianBlur stdDeviation="7"/>
    </filter>
  </defs>`;
  const light=(x,y,r)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${paint('lamp')}"/>
    <circle cx="${x}" cy="${y}" r="3.3" fill="#fffadc"/>`;
  function plant(x,y,z=0,size=1){
    return `<g transform="translate(${point(x,y,z)}) scale(${size})">
      <ellipse rx="25" ry="12" fill="${paint('shadow')}"/>
      <path d="M-14-24L-10-2Q0 5 10-2L14-24Z" fill="#326176" stroke="#81bbbf"/>
      <ellipse cy="-24" rx="14" ry="6" fill="#133e46" stroke="#81bbbf"/>
      ${repeat(10,i=>`<path d="M0-23Q${i%2?17:-17}-48 0-${57+(i%3)*7}Q${i%2?-11:11}-43 0-23" fill="${paint('leaf')}" transform="rotate(${(i%2?1:-1)*i*9} 0 -23)"/>`)}
    </g>`;
  }
  function kitchen(){
    const wood=paint('oven');
    return group(wall(397,5,109),
      rect(0,0,202,97,'#102937',2,'#486672')+
      repeat(7,i=>rect(0,i*14,201,1,'#33515d'))+
      repeat(20,i=>rect(i*10,0,5,15,'#bf9665'))+
      `<path d="M112 39V-3" stroke="#789ba4" stroke-width="16"/><path d="M109 39V-3" stroke="#c5e1dd" stroke-width="4"/>
       <path d="M59 72A53 46 0 0 1 165 72Z" fill="${wood}" stroke="#ff9468" stroke-width="2"/>
       <path d="M83 72A29 26 0 0 1 141 72Z" fill="#391f2a" stroke="#fdbe7d" stroke-width="3"/>
       <path d="M100 72q-6-4 0-12l5 4 7-14 3 12 6-4 4 14" fill="#ffb143"/>
       ${light(112,67,24)}`)+
      box(400,18,0,198,28,44,'#e1ba86','#6f5145','#ae835e','#f2ca89')+
      group(wall(400,46,42),repeat(25,i=>rect(i*8,0,4,36,'#d7a563'))+rect(0,0,198,3,'#ffecac'))+
      plant(416,31,44,.53);
  }
  function room(terrace){
    const width=terrace?600:396;
    const base=box(0,0,-17,600,412,17,paint('deck'),'#183649','#2a5663','#60b6bd')+
      group(floor(0,0),repeat(16,i=>rect(0,i*26,600,1,'#75abb234')+
        repeat(4,j=>rect(j*150+(i%3)*50,i*26,1,22,'#76b6b330')))+
        (terrace?'':rect(390,0,210,86,paint('tile')))+
        rect(3,3,594,406,'none',1,'#73dbdf',2))+
      group(wall(0,412,-9),rect(0,0,600,2,'#71e8ec'))+
      group(side(600,412,-9),rect(0,0,412,2,'#71e8ec'));
    const glazing=group(wall(0,0,110),
      rect(0,0,width,100,paint('glass'),0,'#83deea',2)+
      repeat(terrace?6:4,i=>`<path d="M${i*99+4} 93l50-87h24l-50 87zm33-4 49-83h7l-49 83z" fill="#e1fff616"/>`+
        rect(i*99,0,6,100,'#143141',0,'#61a9b5'))+
      rect(0,21,width,4,'#193d4a',0,'#528997')+rect(0,96,width,5,'#72b7b7'));
    const divider=group(side(0,412,110),
      rect(0,0,412,100,'#1d4b52',0,'#65b4bb',2)+
      repeat(12,i=>rect(i*35,2,27,96,i%4===0?'#37775f':'#305765',0,'#7fa79d'))+
      repeat(6,i=>rect(42+i*6,1,2,98,'#cea97d'))+
      rect(0,94,412,5,'#7ab7b2'));
    const lighting=terrace ? group(wall(0,12,116),
      `<path d="M0 0Q150 68 300 0Q450 68 600 0" fill="none" stroke="#97ab94" stroke-width="2"/>`+
      repeat(18,i=>{
        const t=(i%9+.5)/9;
        return light((i+.5)*600/18,136*t*(1-t)+4,22);
      })):
      group(wall(0,6,112),repeat(3,i=>rect(65+i*133,0,2,22,'#cbac83')+light(66+i*133,27,24)));
    return base+divider+glazing+lighting+(terrace?
      box(290,0,0,12,14,119,'#d9b786','#906c50','#725543')+plant(293,40,0,1.35)+plant(565,62,0,1.45):
      kitchen())+plant(31,30,0,1.25)+plant(27,208,0,1.16);
  }
  function chair(x,y,back,sofa=false){
    const w=sofa?135:43;
    const left=x-w/2;
    const cushion=sofa?'#416675':paint('cushion');
    const legs=[left+5,left+w-9].map(p=>box(p,y+12,0,4,4,20,'#6399ab','#142d3e','#588a97')).join('');
    const seat=group(floor(left,y-19,18),rect(0,0,w,38,cushion,7,'#8bc1c7',1.5));
    const rest=group(wall(left,y+(back?-15:20),52),
      rect(0,0,w,34,cushion,8,'#85bdc9',1.6)+
      repeat(sofa?3:4,i=>rect((i+1)*w/(sofa?4:5),4,1,25,'#173c4c8f'))+
      (sofa?rect(10,9,23,21,'#c55953',5,'#f69678'):''));
    return legs+(back?rest+seat:seat+rest);
  }
  function table(id,seat,terrace){
    const {x,y,sofa,number}=seat;
    const half=sofa?62:51;
    const pair=(offset,back)=>chair(x-30,y+offset,back)+chair(x+30,y+offset,back);
    const [cx,cy]=point(x,y,40);
    const top=floor(x,y,39);
    return `<g data-table="${id}" role="button" tabindex="0" class="fp-table">
      <title></title>
      ${group(floor(x,y),`<ellipse rx="100" ry="106" fill="${paint('shadow')}"/>`+
        rect(-85,-90,170,180,'currentColor',20,'currentColor',3,'class="fp-halo"'))}
      ${sofa?chair(x,y-59,true,true):pair(-54,true)}
      ${box(x-12,y-11,0,24,22,32,'#264553','#122936','#32616d')}
      ${group(floor(x,y,32),rect(-half-2,-41,half*2+4,82,'currentColor',9,'none',1,'filter="'+paint('glow')+'" opacity=".65"'))}
      ${group(floor(x,y,29),rect(-half,-39,half*2,78,'#103344',9,'currentColor',2))}
      ${group(floor(x,y,34),rect(-half,-39,half*2,78,'none',9,'currentColor',1))}
      ${group(top,rect(-half,-39,half*2,78,'currentColor',9,'#ecffff',2)+
        rect(-half,-39,half*2,78,paint('sheen'),9))}
      ${terrace?chair(x,y+62,false,true):pair(57,false)}
      <g class="fp-beam" transform="${wall(x-half,y+2,106)}">
        ${rect(-1,0,half*2,56,paint('beam'))}
        ${repeat(5,i=>rect(5+i*(half*2-12)/4,-8,1.5,64,paint('beam')))}
      </g>
      <g transform="translate(${cx} ${cy})">
        <text class="fp-number" y="12" text-anchor="middle">${number}</text>
        <g class="fp-lock" transform="translate(${half-3} -24)">
          <circle r="16" stroke="#fff" stroke-width="2" fill="#ad3534"/>
          <path d="M-5-2v-3a5 5 0 0 1 10 0v3" fill="none" stroke="#fff" stroke-width="3"/>
          <rect x="-8" y="-3" width="16" height="12" rx="3" fill="#fff"/>
        </g>
        <g class="fp-check" transform="translate(${half-3} -24)">
          <circle r="16" stroke="#fff" stroke-width="2" fill="#317cff"/>
          <path d="M-7 0l5 5 9-10" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/>
        </g>
      </g>
      ${group(floor(x,y),rect(-91,-92,182,188,'transparent',16))}
    </g>`;
  }
  function scene(zone){
    const terrace=zone==='Веранда';
    return `<svg class="fp-scene" viewBox="0 0 810 510" role="group" aria-label="Схема посадки · ${zone}">
      ${defs}
      <g aria-hidden="true">${room(terrace)}</g>
      ${Object.entries(seats).filter(([,seat])=>seat.zone===zone).map(([id,seat])=>table(id,seat,terrace)).join('')}
      <g aria-hidden="true">${plant(26,389,0,1.2)+plant(58,390,0,.7)+plant(583,377,0,.96)+plant(580,402,0,.62)}
      ${terrace?plant(295,380,0,1.1):''}</g>
    </svg>`;
  }
  const captions={free:'Свободно',busy:'Занято',selected:'Выбрано',new:'Новая заявка',confirmed:'Бронь',unknown:'Нет данных'};
  let shown='',key='';
  container.classList.add('fp-plan');
  container.innerHTML='<div class="fp-display"></div><div class="fp-labels"></div>';
  const drawing=container.querySelector('.fp-display');
  const legend=container.querySelector('.fp-labels');
  function choose(e){
    const node=e.target.closest('[data-table]');
    if(!node||node.getAttribute('aria-disabled')==='true')return;
    if(e.type==='keydown'){
      if(!['Enter',' '].includes(e.key))return;
      e.preventDefault();
    }
    onSelect(node.dataset.table);
  }
  drawing.addEventListener('keydown',choose);
  drawing.addEventListener('click',choose);
  return {update({zone,selected,states}){
    if(zone!==shown){
      drawing.innerHTML=scene(zone);
      shown=zone;
    }
    const keys=admin?['free','new','confirmed']:['free','selected','busy'];
    if(!states)keys[0]='unknown';
    if(key!==keys.join()){
      legend.innerHTML=keys.map(k=>`<span><i data-tone="${k}"></i>${captions[k]}</span>`).join('');
      key=keys.join();
    }
    for(const node of drawing.querySelectorAll('[data-table]')){
      const id=node.dataset.table;
      const status=states?.[id]||'unknown';
      const active=selected===id;
      const disabled=!admin&&status==='busy';
      node.dataset.tone=active&&!admin&&!disabled?'selected':status;
      const description=`Столик ${seats[id].number} · ${seats[id].title} · ${captions[status]}`;
      node.setAttribute('aria-label',description);
      node.querySelector('title').textContent=description;
      node.setAttribute('aria-pressed',String(active));
      node.setAttribute('aria-disabled',String(disabled));
    }
  }};
}
seatingPlan.nextId=0;

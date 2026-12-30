export const FLEET=[
 {name:'Montevideo Express',mmsi:770576510,imo:9113264,color:'#38bdf8'},
 {name:'SuperFerry Express',mmsi:770576400,imo:9579690,color:'#4ade80'},
 {name:'Atlantic Express',mmsi:770576342,imo:8919506,color:'#fbbf24'},
 {name:'Colonia Express II',mmsi:770576517,imo:9224609,color:'#c084fc'},
];
export const PORTS={ba:{name:'Buenos Aires',lat:-34.6262,lon:-58.3579},col:{name:'Colonia',lat:-34.4735,lon:-57.8390}};
export const PROVIDERS={open:'Open Waters AIS',hub:'AISHub',stream:'AISStream'};
const ids=new Set(FLEET.map(x=>x.mmsi));
const num=x=>x===null||x===undefined||x===''?null:Number.isFinite(Number(x))?Number(x):null;
const speed=x=>num(x)!==null&&num(x)>=0&&num(x)<102.3?num(x):null;
const angle=x=>num(x)!==null&&num(x)>=0&&num(x)<360?num(x):null;
const str=x=>typeof x==='string'&&x.trim()?x.trim():null;
const valid=f=>ids.has(f.mmsi)&&f.lat!==null&&f.lon!==null&&Math.abs(f.lat)<=90&&Math.abs(f.lon)<=180&&Number.isFinite(f.time)&&f.time<=Date.now()+120000;
export function parseOpen(data){
 if(!Array.isArray(data?.features))throw new Error('Respuesta AIS sin posiciones');
 return data.features.flatMap(x=>{
  const p=x?.properties||{},c=x?.geometry?.coordinates;
  if(!Array.isArray(c)||c.length<2)return [];
  const source=str(p.source)||'Open Waters AIS';
  const f={mmsi:num(p.mmsi),lat:num(c[1]),lon:num(c[0]),time:Date.parse(p.position_at),speed:speed(p.sog),course:angle(p.cog),heading:angle(p.heading),nav:num(p.nav_status),destination:str(p.destination),provider:'open',source,credit:str(data.attribution?.[source])|| (source==='aishub'?'Data: AISHub contributors (https://www.aishub.net)':'Open Waters AIS (https://openwaters.io/ais/)')};
  return valid(f)?[f]:[];
 });
}
export function parseHub(data){
 if(!Array.isArray(data)||!data[0])throw new Error('Respuesta inesperada de AISHub');
 if(data[0].ERROR===true||String(data[0].ERROR).toLowerCase()==='true')throw new Error('AISHub rechazó la consulta o la clave');
 if(!Array.isArray(data[1]))return [];
 return data[1].flatMap(p=>{
  const t=String(p.TIME||'').replace(' GMT','Z').replace(' ','T');
  const f={mmsi:num(p.MMSI),lat:num(p.LATITUDE),lon:num(p.LONGITUDE),time:Date.parse(t),speed:speed(p.SOG),course:angle(p.COG),heading:angle(p.HEADING),nav:num(p.NAVSTAT),destination:str(p.DEST),provider:'hub',source:'aishub',credit:'Data: AISHub contributors (https://www.aishub.net)'};
  return valid(f)?[f]:[];
 });
}
export async function fetchPositions(provider,key='',signal){
 const mmsi=FLEET.map(x=>x.mmsi).join(',');
 let url;
 if(provider==='open'){url=new URL('https://ais.openwaters.io/v1/vessels');url.searchParams.set('mmsi',mmsi);url.searchParams.set('max_age','all');}
 else if(provider==='hub'){if(!key)throw new Error('Ingresá tu clave AISHub');url=new URL('https://data.aishub.net/ws.php');url.search=new URLSearchParams({username:key,format:'1',output:'json',mmsi});}
 else throw new Error('AISStream está discontinuado');
 const response=await fetch(url,{signal,credentials:'omit',referrerPolicy:'strict-origin-when-cross-origin',cache:'no-store'});
 if(!response.ok)throw new Error('HTTP '+response.status);
 const data=await response.json();
 return provider==='open'?parseOpen(data):parseHub(data);
}
export const age=(f,now=Date.now())=>Math.max(0,Math.floor((now-f.time)/1000));
export const isStale=(f,now=Date.now())=>age(f,now)>((f.speed??2)<1?600:120);
export function distanceKm(a,b,c,d){const r=Math.PI/180,p=(c-a)*r,q=(d-b)*r;const h=Math.sin(p/2)**2+Math.cos(a*r)*Math.cos(c*r)*Math.sin(q/2)**2;return 6371.0088*2*Math.asin(Math.sqrt(Math.min(1,Math.max(0,h))));}
export function portOf(f){return Object.entries(PORTS).sort((a,b)=>distanceKm(f.lat,f.lon,a[1].lat,a[1].lon)-distanceKm(f.lat,f.lon,b[1].lat,b[1].lon)).find(([,p])=>distanceKm(f.lat,f.lon,p.lat,p.lon)<=1)?.[0]||null;}
export function state(f,now=Date.now()){if(!f)return'Sin señal';if(isStale(f,now))return'Desactualizado';if(f.speed===null)return'Estado desconocido';if(f.speed>=1)return'Navegando';return portOf(f)?'En puerto · estimado':'Detenido';}
function bearing(f,p){const r=Math.PI/180,d=(p.lon-f.lon)*r,a=f.lat*r,b=p.lat*r;return(Math.atan2(Math.sin(d)*Math.cos(b),Math.cos(a)*Math.sin(b)-Math.sin(a)*Math.cos(b)*Math.cos(d))/r+360)%360;}
const delta=(a,b)=>Math.abs((a-b+540)%360-180);
export function destination(f){
 if(!f||f.speed===null||f.speed<2||f.course===null)return null;
 const named=(f.destination||'').toUpperCase();
 if(/COLONIA|UYCLY/.test(named))return 'col';
 if(/BUENOS|ARBUE/.test(named))return 'ba';
 if(portOf(f)||Math.min(...Object.values(PORTS).map(p=>distanceKm(f.lat,f.lon,p.lat,p.lon)))>52)return null;
 return Object.entries(PORTS).map(([id,p])=>[id,delta(f.course,bearing(f,p))]).sort((a,b)=>a[1]-b[1]).find(([,d])=>d<60)?.[0]||null;
}
export function eta(f,now=Date.now()){if(!f||isStale(f,now)||f.speed===null||f.speed<5)return null;const p=PORTS[destination(f)];if(!p)return null;return now+distanceKm(f.lat,f.lon,p.lat,p.lon)/(f.speed*1.852)*3600000;}
export function portEvent(previous,f,now=Date.now()){
 if(!previous||previous.provider!==f.provider||f.time<=previous.time||f.time-previous.time>180000||isStale(f,now))return null;
 const a=portOf(previous),b=portOf(f);
 if(a&&!b)return {name:'Salida detectada · '+PORTS[a].name,time:f.time,provider:f.provider,mmsi:f.mmsi};
 if(!a&&b)return {name:'Arribo a zona portuaria · '+PORTS[b].name,time:f.time,provider:f.provider,mmsi:f.mmsi};
 return null;
}
export function trackSegments(rows){
 const segments=[];let current=[],last=null;
 for(const f of [...rows].sort((a,b)=>a.time-b.time)){
  if(last&&(last.provider!==f.provider||f.time-last.time>180000)){if(current.length>1)segments.push(current);current=[];}
  current.push([f.lon,f.lat]);last=f;
 }
 if(current.length>1)segments.push(current);return segments;
}
export function formatTime(t){return Number.isFinite(t)?new Intl.DateTimeFormat('es-AR',{timeZone:'America/Montevideo',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(t):'—';}
export function ageText(s){return s<60?'hace '+s+' s':s<3600?'hace '+Math.floor(s/60)+' min':s<86400?'hace '+Math.floor(s/3600)+' h':'hace '+Math.floor(s/86400)+' d';}

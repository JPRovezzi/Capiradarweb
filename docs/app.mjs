import {FLEET,PORTS,PROVIDERS,fetchPositions,age,isStale,state,destination,eta,portOf,portEvent,trackSegments,formatTime,ageText} from './ais.mjs';
const $=id=>document.getElementById(id);
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
const parseStored=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}};
const putStored=(key,value)=>{try{localStorage.setItem(key,JSON.stringify(value))}catch{}};
let config=parseStored('capiradar-config',{provider:'open',dark:true,setup:false});
if(!Object.hasOwn(PROVIDERS,config.provider))config.provider='open';
let hubKey='',lastHub=0,lastOpen=0,controller=null,timer=null,generation=0,selected=null,installPrompt=null;
let fixes=new Map(),lastFixByProvider=new Map(),rows=[],events=[],sailings=parseStored('capiradar-schedules',[]);
let map=null,mapReady=false,markers=new Map(),db=null;
const DAY=86400000;
function setStatus(msg,kind=''){ $('status').textContent=msg;$('signal').className='signal '+kind; }
function saveConfig(){putStored('capiradar-config',config)}
function openDb(){return new Promise((resolve,reject)=>{const req=indexedDB.open('capiradar-local',1);req.onupgradeneeded=()=>{const d=req.result;d.createObjectStore('fixes',{keyPath:['mmsi','time','provider']});d.createObjectStore('events',{keyPath:['mmsi','time','name','provider']});};req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
function all(store){return new Promise((resolve,reject)=>{const req=db.transaction(store).objectStore(store).getAll();req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
function dbWrite(store,value){if(!db)return;try{const t=db.transaction(store,'readwrite');t.objectStore(store).put(value);}catch{}}
async function initHistory(){try{db=await openDb();const cutoff=Date.now()-30*DAY;for(const item of ['fixes','events']){const allRows=await all(item);const expired=allRows.filter(f=>f.time<cutoff);if(expired.length){const t=db.transaction(item,'readwrite'),s=t.objectStore(item);expired.forEach(f=>s.delete(item==='fixes'?[f.mmsi,f.time,f.provider]:[f.mmsi,f.time,f.name,f.provider]));}if(item==='fixes')rows=allRows.filter(f=>f.time>=cutoff);else events=allRows.filter(f=>f.time>=cutoff);}
 for(const f of rows){const k=f.mmsi+':'+f.provider;if((lastFixByProvider.get(k)?.time??0)<f.time)lastFixByProvider.set(k,f);if((fixes.get(f.mmsi)?.time??0)<f.time)fixes.set(f.mmsi,f);}
 }catch{db=null;} }
function record(f){
 const k=f.mmsi+':'+f.provider,previous=lastFixByProvider.get(k);
 if(!previous||f.time>previous.time){const event=portEvent(previous,f);if(event){events.push(event);dbWrite('events',event);}lastFixByProvider.set(k,f);}
 if(!rows.some(x=>x.mmsi===f.mmsi&&x.time===f.time&&x.provider===f.provider)){rows.push(f);dbWrite('fixes',f);}
 const prior=fixes.get(f.mmsi);if(!prior||f.time>=prior.time)fixes.set(f.mmsi,f);
}
function setTheme(){document.body.classList.toggle('light',!config.dark);$('darkToggle').checked=config.dark;document.querySelector('meta[name="theme-color"]').content=config.dark?'#101923':'#edf3f9';}
function setup(showFirst=false){$('cancelSetup').hidden=showFirst;const input=document.querySelector('input[name="provider"][value="'+config.provider+'"]');if(input)input.checked=true;$('hubKey').value=hubKey;setupFields();$('setupDialog').showModal();}
function setupFields(){const p=document.querySelector('input[name="provider"]:checked').value;$('hubSettings').hidden=p!=='hub';$('hubKey').required=p==='hub';$('providerHelp').textContent=p==='open'?'No necesita cuenta ni clave. La cobertura depende de la red receptora.':p==='hub'?'AISHub requiere una estación aprobada. La solicitud web puede estar bloqueada por CORS.':'AISStream anunció el cierre del servicio el 31/12/2026. No hay conexión operativa.';$('saveSetup').textContent=p==='stream'?'Seleccionar':'Conectar';}
$('setupForm').addEventListener('change',setupFields);
$('setupForm').addEventListener('submit',e=>{e.preventDefault();config.provider=document.querySelector('input[name="provider"]:checked').value;hubKey=$('hubKey').value.trim();config.setup=true;saveConfig();$('setupDialog').close();start();});
$('setupDialog').addEventListener('cancel',e=>{if(!config.setup)e.preventDefault()});
$('cancelSetup').onclick=()=>$('setupDialog').close();
$('providerButton').onclick=()=>setup();
$('settingsButton').onclick=()=>$('settingsDialog').showModal();
$('changeProvider').onclick=()=>{$('settingsDialog').close();setup()};
$('darkToggle').onchange=()=>{config.dark=$('darkToggle').checked;saveConfig();setTheme();paintMap()};
document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>$(b.dataset.close).close());
function start(){generation++;clearTimeout(timer);controller?.abort();render();if(config.provider==='stream'){setStatus('AISStream · servicio discontinuado','error');return;}if(config.provider==='hub'&&!hubKey){setStatus('AISHub · se requiere clave personal','error');return;}poll(generation);}
async function poll(g){
 if(g!==generation||!config.setup)return;
 const p=config.provider,interval=p==='hub'?65000:15000,elapsed=Date.now()-(p==='hub'?lastHub:lastOpen);
 if(elapsed<interval){timer=setTimeout(()=>poll(g),interval-elapsed);return}
 if(document.hidden){timer=setTimeout(()=>poll(g),interval);return;}
 if(p==='hub')lastHub=Date.now();else lastOpen=Date.now();
 controller=new AbortController();const local=controller,timeout=setTimeout(()=>local.abort(),18000);
 setStatus(PROVIDERS[p]+' · consultando…');
 try{const data=await fetchPositions(p,hubKey,local.signal);if(g!==generation)return;data.forEach(record);const fresh=data.filter(f=>!isStale(f)).length;setStatus(PROVIDERS[p]+' · '+(fresh?fresh+'/4 con señal reciente':'sin posiciones recientes'),fresh?'good':'');render();}
 catch(err){if(g!==generation)return;setStatus(PROVIDERS[p]+' · '+(p==='hub'?'Sin datos: clave, red o CORS':'No se pudo conectar'),'error')}
 finally{clearTimeout(timeout);if(g===generation)timer=setTimeout(()=>poll(g),interval);}
}
$('refreshButton').onclick=()=>start();
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&config.setup)start()});
function metric(label,value){const d=el('div','metric');d.append(el('small','',label),el('strong','',value??'—'));return d;}
function selectShip(id,focus=true){selected=selected===id?null:id;render();const f=fixes.get(id);if(focus&&selected&&f&&mapReady)map.easeTo({center:[f.lon,f.lat],zoom:Math.max(map.getZoom(),9),duration:450});}
function render(){
 const now=Date.now(),container=$('fleet');container.replaceChildren();let fresh=0;
 for(const s of FLEET){
  const f=fixes.get(s.mmsi),active=selected===s.mmsi,old=!f||isStale(f,now)||f.provider!==config.provider;if(!old)fresh++;
  const card=el('article','ship'+(active?' selected':''));card.style.setProperty('--ship',s.color);
  const head=el('button','ship-head');head.type='button';head.setAttribute('aria-expanded',String(active));
  const name=el('div','');name.append(el('div','ship-name',s.name),el('span','ship-status '+(!old?'good':f?'stale':''),(f&&f.provider!==config.provider?'Última posición de otra fuente':state(f,now))+(f?' · '+ageText(age(f,now)):'')));
  head.append(el('span','ship-dot'),name,el('span','ship-speed',!old&&f.speed!==null?f.speed.toFixed(1)+' kn':'—'),el('span','chevron',active?'⌃':'⌄'));
  head.onclick=()=>selectShip(s.mmsi);card.append(head);
  if(active){
   const detail=el('div','ship-detail');detail.append(metric('IMO / MMSI',s.imo+' / '+s.mmsi),metric('Velocidad registrada',f?.speed!=null?f.speed.toFixed(1)+' kn · '+(f.speed*1.852).toFixed(1)+' km/h':'—'),metric('Rumbo COG',f?.course!=null?Math.round(f.course)+'°':'—'),metric('Proa',f?.heading!=null?Math.round(f.heading)+'°':'—'));
   const track=rows.filter(x=>x.mmsi===s.mmsi).sort((a,b)=>b.time-a.time),lastPort=track.map(portOf).find(Boolean);
   const dest=!old?destination(f):null,estimated=!old?eta(f,now):null;
   detail.append(metric('Origen detectado',PORTS[lastPort]?.name),metric('Destino AIS',f?.destination),metric('Destino estimado',PORTS[dest]?.name),metric('Llegada estimada',formatTime(estimated)),metric('Última posición',formatTime(f?.time)),metric('Proveedor',f?PROVIDERS[f.provider]:'—'));
   const sailing=dest&&lastPort&&dest!==lastPort?sailings.filter(x=>x.origin===lastPort&&x.departure<=now&&now-x.departure<3*3600000).sort((a,b)=>b.departure-a.departure)[0]:null;
   if(sailing&&estimated){const diff=Math.round((estimated-sailing.departure-75*60000)/60000);const d=el('p','notice full '+(diff>5?'warning':''),'Horario manual: '+formatTime(sailing.departure+75*60000)+' · '+(diff>5?'Posible demora: '+diff+' min':'Sin demora estimada')+'. Asociación no confirmada.');detail.append(d);}
   if(f){const credit=el('div','muted full',f.credit);detail.append(credit);if(old)detail.append(el('div','notice warning full','Última posición conocida, no actual.'));}else detail.append(el('div','notice full','No se han recibido posiciones de esta embarcación.'));
   const h=el('button','secondary full','Ver historial');h.onclick=()=>openHistory(s.mmsi);detail.append(h);card.append(detail);
  }container.append(card);
 }$('fleetCount').textContent=fresh+' de 4 con señal';updateMap();
}
const baseStyle={version:8,sources:{osm:{type:'raster',tiles:['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],tileSize:256,maxzoom:19,attribution:'© OpenStreetMap contributors'}},layers:[{id:'ocean',type:'background',paint:{'background-color':'#19344c'}},{id:'osm',type:'raster',source:'osm',paint:{'raster-brightness-max':.8,'raster-saturation':-.35}}]};
const empty=()=>({type:'FeatureCollection',features:[]});
function initMap(){
 if(!globalThis.maplibregl){$('mapError').hidden=false;return}
 try{
  map=new maplibregl.Map({container:'map',style:baseStyle,center:[-58.1,-34.55],zoom:8.5,attributionControl:false,dragRotate:false,pitchWithRotate:false});
  map.addControl(new maplibregl.NavigationControl({showCompass:false}),'top-right');map.touchZoomRotate.disableRotation();
  map.on('load',()=>{map.addSource('track',{type:'geojson',data:empty()});map.addLayer({id:'track',type:'line',source:'track',paint:{'line-color':'#38bdf8','line-width':3,'line-opacity':.72}});mapReady=true;paintMap();updateMap()});
  map.on('error',e=>{if(!mapReady)$('mapError').hidden=false});
 }catch{$('mapError').hidden=false}
}
function paintMap(){if(!mapReady)return;map.setPaintProperty('osm','raster-brightness-max',config.dark ? 0.8 : 1);map.setPaintProperty('osm','raster-saturation',config.dark?-.35:0);}
function updateMap(){
 if(!mapReady)return;
 for(const s of FLEET){const f=fixes.get(s.mmsi);let entry=markers.get(s.mmsi);if(!f){entry?.marker.remove();markers.delete(s.mmsi);continue}
 if(!entry){const node=el('button','ship-marker');node.setAttribute('aria-label',s.name);node.title=s.name;const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 28 32');const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d','M14 2L23 13V26L14 30L5 26V13Z');path.setAttribute('fill',s.color);path.setAttribute('stroke','#101923');path.setAttribute('stroke-width','2');svg.append(path);node.append(svg);node.onclick=e=>{e.stopPropagation();selectShip(s.mmsi,false)};entry={node,svg,marker:new maplibregl.Marker({element:node,anchor:'center'}).setLngLat([f.lon,f.lat]).addTo(map)};markers.set(s.mmsi,entry);}
 entry.marker.setLngLat([f.lon,f.lat]);entry.svg.style.transform='rotate('+(f.heading??f.course??0)+'deg)';entry.node.classList.toggle('stale',isStale(f)||f.provider!==config.provider);entry.node.classList.toggle('selected',selected===s.mmsi);entry.node.title=s.name+' · '+ageText(age(f));
 }
 const segments=selected?trackSegments(rows.filter(x=>x.mmsi===selected)):[];map.getSource('track')?.setData({type:'FeatureCollection',features:segments.map(coordinates=>({type:'Feature',properties:{},geometry:{type:'LineString',coordinates}}))});
}
$('resetMap').onclick=()=>mapReady&&map.easeTo({center:[-58.1,-34.55],zoom:8.5,duration:400});
function openHistory(id=selected??FLEET[0].mmsi){$('historyShip').value=String(id);renderHistory();$('historyDialog').showModal();}
for(const s of FLEET){const option=el('option','',s.name);option.value=s.mmsi;$('historyShip').append(option)}
$('historyButton').onclick=()=>openHistory();$('historyShip').onchange=renderHistory;
$('showTrack').onclick=()=>{selected=Number($('historyShip').value);$('historyDialog').close();render();};
function renderHistory(){
 const id=Number($('historyShip').value),c=$('historyContent');c.replaceChildren(el('h3','','Arribos y partidas detectados'));
 const es=events.filter(x=>x.mmsi===id).sort((a,b)=>b.time-a.time);if(!es.length)c.append(el('p','muted','Sin eventos registrados.'));
 for(const x of es.slice(0,60)){const d=el('div','event'),a=el('div','',x.name);a.append(el('small','',formatTime(x.time)+' · '+PROVIDERS[x.provider]));d.append(a);c.append(d)}
 c.append(el('h3','','Posiciones registradas'));
 const rs=rows.filter(x=>x.mmsi===id).sort((a,b)=>b.time-a.time);if(!rs.length)c.append(el('p','muted','Sin posiciones registradas.'));
 for(const f of rs.slice(0,60)){const d=el('div','event',formatTime(f.time)+' · '+PROVIDERS[f.provider]);d.append(el('span','',f.speed===null?'—':f.speed.toFixed(1)+' kn'));c.append(d)}
 c.append(el('p','muted','Los saltos de señal no se interpolan. Retención local de 30 días.'))
}
$('clearHistory').onclick=()=>{if(!confirm('¿Borrar las posiciones y eventos guardados en este dispositivo?'))return;rows=[];events=[];fixes.clear();lastFixByProvider.clear();if(db){const t=db.transaction(['fixes','events'],'readwrite');t.objectStore('fixes').clear();t.objectStore('events').clear()}render();};
$('scheduleButton').onclick=()=>{if(!$('scheduleDate').value){$('scheduleDate').value=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Montevideo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())}renderSchedule();$('scheduleDialog').showModal()};
$('scheduleForm').onsubmit=e=>{e.preventDefault();const date=$('scheduleDate').value,time=$('scheduleTime').value,origin=$('scheduleOrigin').value,departure=Date.parse(date+'T'+time+':00-03:00');if(!Number.isFinite(departure)||!PORTS[origin])return;const id=origin+':'+departure;if(!sailings.some(x=>x.id===id))sailings.push({id,origin,departure});putStored('capiradar-schedules',sailings);renderSchedule();render();};
function renderSchedule(){const c=$('schedules');c.replaceChildren();if(!sailings.length)c.append(el('p','muted','No hay horarios cargados.'));for(const x of [...sailings].sort((a,b)=>a.departure-b.departure)){const row=el('div','event'),label=el('div','',PORTS[x.origin]?.name+' → '+PORTS[x.origin==='ba'?'col':'ba'].name);label.append(el('small','',formatTime(x.departure)+' · llegada '+formatTime(x.departure+75*60000)));const b=el('button','','×');b.setAttribute('aria-label','Eliminar horario');b.onclick=()=>{sailings=sailings.filter(y=>y.id!==x.id);putStored('capiradar-schedules',sailings);renderSchedule();render()};row.append(label,b);c.append(row)}}
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;$('installButton').hidden=false});$('installButton').onclick=async()=>{if(!installPrompt)return;await installPrompt.prompt();installPrompt=null;$('installButton').hidden=true};window.addEventListener('appinstalled',()=>{$('installButton').hidden=true});
if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});
setTheme();initMap();await initHistory();render();if(config.setup)start();else{setStatus('Elegí un proveedor AIS');setup(true)}setInterval(render,15000);

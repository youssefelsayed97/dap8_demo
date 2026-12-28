const $=id=>document.getElementById(id)
const empty=()=>({active:null,scanned:new Set(),bags:new Set()})
let d=empty(),finger=false,reader,session=0,pending='',audio
const endpoint='https://umsfagilzqldwlzczswz.supabase.co',publicKey='sb_publishable_mYh67QTWUkeQyI2wmpKqRA_mYhBtqFW'
let ids=[],counts={batch:0,revision:-1,total:0,found:0},online=false,checking=false,saving=false,adminKey='',editRevision=-1
async function api(op,args={}){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000)
 try{
 const res=await fetch(endpoint+'/rest/v1/rpc/mif_api',{method:'POST',headers:{apikey:publicKey,'Content-Type':'application/json'},body:JSON.stringify({op,...args}),signal:controller.signal,cache:'no-store'})
 const data=await res.json()
 if(!res.ok)throw Error(data.message||'Sync error')
 return data
 }finally{clearTimeout(timer)}
}
function saveActivity(){
 try{sessionStorage.setItem('mif.activity',JSON.stringify([shift,[...d.scanned],[...d.bags]]))}catch{}
}
function restoreActivity(key){
 try{const [id,packages,bags]=JSON.parse(sessionStorage.getItem('mif.activity')||'[]')
 if(id===key){d.scanned=new Set(packages);d.bags=new Set(bags)}}catch{}
}
function complete(){return counts.total>0&&counts.found===counts.total}
function focusMode(on){
 $('finder').classList.toggle('focus',on)
 $('focusTop').hidden=!on;$('enterFocus').hidden=on||!stream
 if(on)window.scrollTo(0,0)
}
$('leaveFocus').onclick=()=>focusMode(false)
$('enterFocus').onclick=()=>focusMode(true)
let lastUse=0
function scannerActive(){
 return !$('finder').hidden&&!document.hidden&&shift&&counts.total>counts.found&&(stream||Date.now()-lastUse<45000)
}
function signalActivity(){
 const start=Date.now()-lastUse>=45000
 lastUse=Date.now()
 if(start&&scannerActive())sync()
}
setInterval(()=>{if(scannerActive())sync()},15000)
function updateCounts(row){
 if(row.revision<counts.revision||row.shift_id<shift){if(row.racks)refreshPending=true;return}
 const wasComplete=complete()
 const changed=counts.revision!==row.revision||!online
 const replaced=row.batch!==counts.batch
 counts={total:row.total,found:row.found,batch:row.batch,revision:row.revision};online=true
 if(replaced){
  hideBag();clearMulti()
  clearRed();held='';pending='';$('hit').close();$('stage').classList.remove('matched')
  $('code').value=''
  if(!row.total)stop()
  message(row.total?'New list ready. Rack history kept.':'Waiting for supervisor to publish a list.')
 }
 if(!wasComplete&&complete()&&!$('finder').hidden)window.scrollTo(0,0)
 if(wasComplete&&!complete()&&row.total)message("More missing items · Continue searching.")
 if(row.racks)adoptBoard(row)
 else if(row.rack_version>rackVersion||changed)queueMicrotask(sync)
 if(row.racks&&!changed){render();if(unlocked)preview()}
 if(changed){render();if(unlocked)preview();trackingViews.forEach(refresh=>refresh())}
}
let syncing=null
function sync(){
 if(syncing){refreshPending=true;return syncing}
 syncing=(async()=>{
  do{
   refreshPending=false
   try{
    const row=await api('rack_board',{expected:shift,codes:[operator,'local-v1',outbox.usable?String(outbox.revision):'-1'],token:scannerActive()?'active':undefined})
    const first=!shift
    updateCounts(row)
    if(first&&current()&&!row.local_index)refreshPending=true
    await outbox.board(row)
   }
   catch{online=false;outbox.paint();render();break}
  }while(refreshPending)
 })().finally(()=>{syncing=null})
 return syncing
}
let socket,heartbeat,subscribed=false,lastSync=0
function subscribe(){
 if(socket||document.hidden)return
 try{
 const ws=socket=new WebSocket(endpoint.replace('https:','wss:')+'/realtime/v1/websocket?apikey='+encodeURIComponent(publicKey)+'&vsn=1.0.0')
 let ref=0
 const send=(topic,event,payload)=>ws.send(JSON.stringify({topic,event,payload,ref:String(++ref)}))
 ws.onopen=()=>{
  send('realtime:mif_counts','phx_join',{config:{broadcast:{self:false},presence:{key:''},postgres_changes:[{event:'UPDATE',schema:'public',table:'mif_counts'}]}})
  heartbeat=setInterval(()=>{if(ws.readyState===1)send('phoenix','heartbeat',{})},25000)
 }
 ws.onmessage=e=>{
  const m=JSON.parse(e.data)
  if(m.event==='phx_reply'&&m.ref==='1'){subscribed=m.payload.status==='ok';sync()}
  if(m.event==='postgres_changes')sync()
  if(m.event==='system'&&m.payload.status==='error')subscribed=false
 }
 ws.onclose=()=>{clearInterval(heartbeat);subscribed=false;socket=null}
 }catch{socket=null}
}
function connect(){if(!document.hidden){subscribe();sync()}}
async function lookupToken(id){
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(id))
 return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')
}

// A per-tab key lets a refresh resume a rack without identifying an employee.
const operator=(()=>{
 const key='mif.tabKey'
 let value
 try{value=sessionStorage.getItem(key)}catch{}
 if(!/^[a-f0-9]{32}$/.test(value)){
  value=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('')
  try{sessionStorage.setItem(key,value)}catch{}
 }
 return value
})()
let blocked=false,shift=0,rackVersion=-1,racks=[],previous=[],refreshPending=false
const outbox=new ScanOutbox()
$('queueRetry').onclick=()=>{sync();outbox.flush().catch(()=>{})}
$('queueText').onclick=()=>{outbox.notice='';outbox.paint()}
window.addEventListener('offline',()=>{online=false;outbox.paint()})
window.addEventListener('online',()=>{outbox.kick(0);sync()})
function sendPackages(labels,digests,rack,sid){
 return api('rack_multi',{expected:sid,token:String(counts.batch),codes:[operator,rack,...digests.map((v,i)=>v+':'+labels[i].slice(2).slice(-4)+':'+labels[i])]})
}
async function matchPackages(labels,digests,rack,sid){
 await outbox.restored
 if(sid!==shift||rack!==d.active)throw Error('Scan rack again')
 if(outbox.usable)return outbox.capture(labels,digests,rack)
 const response=await sendPackages(labels,digests,rack,sid)
 return {...response,confirmed:response.results[0]==='known',matches:response.results[0]==='found'}
}
const rackCodes=new Map()
function rackName(value){
 const raw=String(value).trim().toUpperCase()
 const name=raw.replace(/^([A-Z]\d{1,3})[.\s-]([1-4])\s*([A-Z])$/,'$1-$2$3')
 return rackCodes.get(raw)||(/^[A-Z]\d{1,3}-[1-4]?[A-Z]$/.test(name)?name:'')
}
const shelvesReady=(async()=>{
 try{
  const res=await fetch('https://workshopbox.github.io/stem2.0/locations_data.js',{signal:AbortSignal.timeout(9000)})
  if(!res.ok)throw Error()
  const src=await res.text()
  const map=JSON.parse(src.slice(src.indexOf('{'),src.lastIndexOf('}')+1))
  for(const [name,uuid] of Object.entries(map)){
   if(/^[A-Z]\d{1,3}-[1-4]?[A-Z]$/.test(name))rackCodes.set(String(uuid).toUpperCase(),name)
  }
  if(!rackCodes.size)throw Error()
 }catch{$('mapNote').hidden=false}
})()
const current=()=>racks.find(r=>r.id===d.active&&r.mine)
const rackRequest=(op,target,token,trackingId)=>api(op,{codes:trackingId?[operator,target,trackingId.slice(2).slice(-4),trackingId]:target?[operator,target]:[operator],expected:shift,token})
function message(t,good=false){$('msg').textContent=t;$('msg').className=good?'good':''}
function rackLine(name,state,detail){
 const row=document.createElement('div'),label=document.createElement('div'),title=document.createElement('b'),info=document.createElement('small'),badge=document.createElement('span')
 row.className='rackLine';title.textContent=name;info.textContent=detail
 label.append(title,info);badge.textContent=state
 badge.className='rackBadge '+(state==='Searched'?'done':state==='In Progress'?'working':'')
 row.append(label,badge);return row
}
function drawPrevious(){
 const zone=$('previous')
 const entries=unlocked?supervisorAlerts.filter(a=>previous.some(m=>a.rack===m.rack&&a.time===m.time&&a.id.slice(2).slice(-4)===m.suffix)):previous
 zone.hidden=!entries.length
 $('previousRows').replaceChildren(...entries.map(m=>{
  const time=new Date(m.time).toLocaleString('en-GB',{timeZone:'Europe/Vienna',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'})
  const line=rackLine((unlocked?m.id:'AT••••'+m.suffix)+' · '+m.rack,racks.find(r=>r.id===m.rack)?.state||'Not Searched','Last scan · '+time)
  const state=racks.find(r=>r.id===m.rack)?.state
  if(state==='Recheck Required'){line.classList.add('urgentRow');line.lastChild.classList.add('urgent')}
  if(unlocked&&state==='Searched'){
   const btn=document.createElement('button');btn.className='askAgain';btn.textContent='Request Recheck';btn.onclick=()=>requestRecheck(m,btn);line.append(btn)
  }
  return line
 }))
}
function adoptBoard(row){
 if(row.shift_id<shift||row.rack_version<rackVersion||row.revision<counts.revision){refreshPending=true;return}
 if(!shift)restoreActivity(row.shift_id)
 const changedShift=shift&&shift!==row.shift_id
 const old=d.active
 shift=row.shift_id;rackVersion=row.rack_version;racks=row.racks;previous=row.previous
 d.active=racks.find(r=>r.mine)?.id||null
 if(changedShift){
  clearMulti()
  clearShiftDraft();d=empty();lastUse=0;saveActivity();stop();pending='';$('hit').close();$('stage').classList.remove('matched')
  message('New shift started. Waiting for the new list.')
 }else if(old&&!d.active&&!checking)message('Rack released. Scan it again to continue.')
 if(old!==d.active){hideBag();clearMulti();held='';misses=0;blocked=false}
 drawPrevious();if(unlocked){drawBagStats();if(previous.length&&previous.some(m=>!supervisorAlerts.some(a=>a.rack===m.rack&&a.time===m.time)))refreshScans(true)}
}
function searchedBagCount(){return racks.filter(r=>r.state==='Searched').length}
function render(){
 $('note').textContent='My Activity is for this tab and shift. Close your bag before leaving.'
 $('connection').textContent=!online?(counts.revision<0?'Connecting to the shared list…':'Disconnected · Showing last known counts'):(counts.total?(counts.total-counts.found)+' missing · '+counts.found+' found':'0 missing · Waiting for supervisor')
 for(const k of ['start','code','hid'])$(k).disabled=!counts.total||!shift
 $('entry').querySelector('button').disabled=!counts.total||!shift
 const b=current(),f=counts.found
 $('stats').innerHTML=['Total IDs','Found','Remaining'].map((l,i)=>'<div><small>'+l+'</small><b>'+[counts.total,f,counts.total-f][i]+'</b></div>').join('')
 $('minePackages').textContent=d.scanned.size
 $('mineBags').textContent=d.bags.size
 const todo=racks.filter(r=>r.state==='Recheck Required')
 $('focusAlert').hidden=!todo.length
 $('focusAlert').textContent='Recheck required · '+todo.map(r=>r.id).join(', ')
 $('focusRack').textContent=b?b.id:'Scan a rack'
 $('focusTotal').textContent=b?b.total+' recorded':'Open a bag first'
 $('focusLeft').textContent=(counts.total-f)+' remaining'
 $('doneBanner').hidden=!complete()
 $('doneCount').textContent=f+' / '+counts.total+' packages found'
 if(complete()){
  if(reader||stream)stop()
  $('hit').close();pending='';clearMulti();$('stage').classList.remove('matched')
  for(const k of ['start','code','hid'])$(k).disabled=true
  $('entry').querySelector('button').disabled=true
  $('state').textContent='Complete'
  $('title').textContent='Search complete'
  $('bag').textContent=b?'Close your open bag · '+b.id:'Waiting for new items.'
  $('actions').hidden=!b;$('closeRack').textContent=b?.id||''
  message('All missing items found. You can stop searching.',true)
  return
 }
 $('title').textContent=b?'Scan Packages':'Scan Rack'
 $('state').textContent=!counts.total?'Waiting':b?'In Progress':'Ready';$('state').className=b?'tag':'tag ok'
 $('bag').textContent=b?b.id+' · '+b.total+' scanned · Scan the next rack to finish this one.':'Scan the shelf QR or type a location such as A17-1C.'
 $('actions').hidden=!b
 $('closeRack').textContent=b?.id||''
 $('bagPrompt').hidden=!!b||!stream||finger
 $('code').placeholder=b?'AT number or next rack':'Rack location or QR'
}
let bagTimer,bagUntil=0
function hideBag(){
 clearTimeout(bagTimer)
 $('bagNotice').hidden=true
}
function bagVisible(id){
 const box=$('bagNotice')
 if(box.hidden)return
 if($('bagCode').textContent!==id)return hideBag()
 clearTimeout(bagTimer)
 bagTimer=setTimeout(hideBag,Math.max(d.active||!['closed','empty'].includes(box.dataset.state)?650:0,bagUntil-performance.now()))
}
function showBag(id,state,title,hint){
 if(!id||!stream||finger)return
 const box=$('bagNotice')
 bagUntil=performance.now()+(['switch','closed','empty'].includes(state)?2100:650)
 box.dataset.state=state
 $('bagCode').textContent=id
 $('bagState').textContent=title
 $('bagHint').textContent=hint
 box.hidden=false
 bagVisible(id)
}
async function changeRack(target){
 if(multiBusy||checking||saving||!shift||$('hit').open)return
 if(target&&complete()&&!outbox.outstanding.length)return
 if(target&&target===d.active&&current()){blocked=false;showBag(target,'open','Bag open','Continue scanning packages');return message(target+' · Continue scanning packages.')}
 if(multiPending.size){
  showBag(target||d.active,'review','Review matches','Check the packages below first')
  return message('Review the matches below before closing the bag.')
 }
 const old=d.active
 if(!target&&!old)return
 checking=true;$('finish').disabled=true
 const id=target||old
 const cameraSession=session
 showBag(id,'checking',target?'Checking bag…':'Closing bag…','Please wait')
 try{
  const rackShift=shift
  if(!await outbox.beforeChange(target)){hideBag();held='';return}
  if(old!==d.active||rackShift!==shift)return
  const r=await rackRequest(target?'rack_open':'rack_end',id)
  rackVersion=Math.max(rackVersion,r.rack_version)
  const prior=r.prior?r.prior+' · '+(r.completed?'Searched':'Not Searched'):''
  if(r.shift_id!==shift)return
  if(r.completed&&r.prior){d.bags.add(r.prior);saveActivity()}
  clearMulti();blocked=false;d.active=target||null
  if(target&&target!==old)rackAcceptedTone()
  clearRed()
  if(cameraSession===session){
   if(!target){
    held=id;misses=0
    showBag(id,r.completed?'closed':'empty','Bag closed',r.completed?'Marked as searched':'No packages scanned · Not searched')
   }else if(r.prior&&r.prior!==target){
    showBag(target,r.completed?'switch':'empty','New bag open',r.prior+' closed · '+(r.completed?'Searched':'Not searched'))
   }else showBag(target,'open','Bag open','Start scanning packages')
  }
  const note=[prior,target?target+' · In Progress':''].filter(Boolean).join(' → ')
  message(note,true)
  if(stream)$('live').textContent=target?target+' · Scan packages':'Scan the next bag'
  await sync()
 }catch(e){
  held=target||''
  blocked=true
  const reason=['Already searched','In progress on another device','Shift changed','Scan rack again'].includes(e.message)?e.message:'Could not verify rack. Check connection.'
  if(cameraSession===session){
   const stillOpen=old?' · '+old+' still open':''
   if(reason==='Already searched')showBag(id,'done','Already searched',old?old+' still open · Rescan it to continue':'Move to the next bag')
   else if(reason==='In progress on another device')showBag(id,'busy','In progress','Another associate is searching this bag'+stillOpen)
   else showBag(id,'error',target?'Bag not opened':'Check bag status',reason)
  }
  message(id+' · '+reason+(old&&target?' · Check the active rack before scanning.':''))
  if(stream)$('live').textContent=reason
  await sync()
 }finally{checking=false;$('finish').disabled=false;if(finger)$('code').focus()}
}
$('finish').onclick=()=>inputChain.then(()=>changeRack(null))
function audioProblem(){
 console.warn('Scan audio unavailable')
}
function sound(){
 try{if(navigator.audioSession)navigator.audioSession.type='playback'}catch{}
 try{
  if(!audio||audio.state==='closed')audio=new (window.AudioContext||window.webkitAudioContext)()
  if(audio.state!=='running')audio.resume().catch(audioProblem)
  return audio
 }catch{audioProblem()}
}
function unlockSound(){
 const ctx=sound()
 if(!ctx)return
 try{
  const src=ctx.createBufferSource()
  src.buffer=ctx.createBuffer(1,1,ctx.sampleRate)
  src.connect(ctx.destination);src.start()
 }catch{audioProblem()}
}
function rackAcceptedTone(){
 const ctx=sound()
 if(!ctx)return
 try{
  const t=ctx.currentTime,osc=ctx.createOscillator(),volume=ctx.createGain(),gain=volume.gain
  osc.type='triangle'
  osc.frequency.setValueAtTime(640,t)
  osc.frequency.linearRampToValueAtTime(960,t+.16)
  gain.setValueAtTime(0,t)
  gain.linearRampToValueAtTime(.42,t+.012)
  gain.setValueAtTime(.42,t+.28)
  gain.exponentialRampToValueAtTime(.001,t+.46)
  osc.connect(volume);volume.connect(ctx.destination)
  osc.onended=()=>{osc.disconnect();volume.disconnect()}
  osc.start(t);osc.stop(t+.47)
 }catch{audioProblem()}
}
const rejectPulseMs=65, rejectGapMs=40
const rejectBeat=(rejectPulseMs+rejectGapMs)/1000
function alertTone(found){
 const ctx=sound()
 try{
  navigator.vibrate?.(found ? 180 : [rejectPulseMs,rejectGapMs,rejectPulseMs])
 }catch{}
 if(!ctx)return
 try{
  const t=ctx.currentTime,osc=ctx.createOscillator(),volume=ctx.createGain(),gain=volume.gain
  osc.type=found?'sine':'triangle'
  osc.frequency.setValueAtTime(found?880:420,t)
  osc.frequency.setValueAtTime(found?1250:260,t+(found ? 0.14:rejectBeat))
  gain.setValueAtTime(0,t)
  for(const start of found?[t]:[t,t+rejectBeat]){
   gain.linearRampToValueAtTime(found ? 0.22:.30,start+.006)
   gain.setValueAtTime(found ? 0.22:.30,start+(found ? 0.31:rejectPulseMs/1000))
   gain.linearRampToValueAtTime(0,start+(found ? 0.34:.09))
  }
  osc.connect(volume);volume.connect(ctx.destination)
  osc.onended=()=>{osc.disconnect();volume.disconnect()}
  osc.start(t);osc.stop(t+(found ? 0.34:.2))
 }catch{audioProblem()}
}
let redTimer,cameraRed=false
function clearRed(){
 clearTimeout(redTimer)
 redTimer=null
 cameraRed=false
 $('stage').classList.remove('miss')
 $('msg').classList.remove('miss')
}
function noMatch(id,fromCamera){
 alertTone(false)
 message('Not on missing list · '+id)
 $('msg').className='miss'
 $('stage').classList.add('miss')
 if(fromCamera){cameraRed=true;return}
 redTimer=setTimeout(()=>{
  clearRed()
  if(stream)$('live').textContent='Scanning · Ready for next package'
 },1400)
}
function announceMatch(full=true){
 if(full)$('stage').classList.add('matched')
 alertTone(true)
 try{
  const voice=window.speechSynthesis
  if(!voice || !window.SpeechSynthesisUtterance)return
  voice.cancel()
  const alert=new window.SpeechSynthesisUtterance('Missing item found.')
  alert.lang='en-US'
  alert.rate=.95
  voice.speak(alert)
 }catch{}
}
function trackingIDs(value){
 return value.toUpperCase().match(/AT[0-9]+/g)||[]
}
function fitTracking(){
 const number=$('live').querySelector('.tracking')
 if(!number||!number.clientWidth)return
 number.style.fontSize='27px'
 if(number.scrollWidth>number.clientWidth){
  number.style.fontSize=Math.max(14,Math.floor(27*(number.clientWidth-2)/number.scrollWidth))+'px'
  if(number.scrollWidth>number.clientWidth){
   number.style.whiteSpace='normal';number.style.overflowWrap='anywhere';number.style.maxHeight='33px';number.style.overflowY='auto'
  }
 }
}
if(window.ResizeObserver)new ResizeObserver(fitTracking).observe($('live'))
function showTracking(id,state){
 const bar=$('live')
 if(bar.hidden)return
 const number=document.createElement('span'),status=document.createElement('span')
 number.className='tracking';number.textContent=id
 status.className='outcome '+state
 status.textContent={known:'Already Found',found:'Missing Item Found',absent:'Not on Missing List',waiting:'Still Missing'}[state]
 bar.replaceChildren(number,status)
 fitTracking()
}
async function scan(raw,fromCamera=false){
if(multiBusy||checking||saving)return message('Checking another package. Scan again in a moment.')
if($('hit').open)return
if(complete())return
signalActivity()
if(!counts.total)return message('Waiting for supervisor to publish a list.')
clearRed()
let id=raw.trim().toUpperCase(),b=current()
if(finger)$('code').focus()
const matches=trackingIDs(id)
if(!matches.length){
 if(/^[A-F0-9-]{36}$/.test(id))await shelvesReady
 const rack=rackName(id)
 if(!rack)return message('Unknown code. Scan the shelf QR or enter the rack location.')
 return changeRack(rack)
}
hideBag()
if(matches.length!==1)return message('Show one tracking code at a time.')
if(!b||blocked){
 if(stream)$('live').textContent='Scan the rack first'
 return message('Scan the rack first so this package has a location.')
}
id=matches[0]
checking=true
$('finish').disabled=true
const originalShift=shift
let digest
const before=counts.batch
let status
try{
 message('Checking '+id+'…')
 digest=await lookupToken(id)
 status=await matchPackages([id],[digest],b.id,originalShift)
 if(originalShift!==shift)return
 d.scanned.add(digest);saveActivity()
 if(current()?.id===b.id)current().total=status.rack_total
 if(!status.local)updateCounts(status)
 if(complete())return
 if(before!==counts.batch||d.active!==(b?.id||null)||status.batch!==counts.batch||status.revision<counts.revision){held='';return message('List changed. Please rescan.')}
 }catch(e){held='';sync();return message(e.message==='Scan rack again'||e.message==='Shift changed'?'Scan rack again before continuing.':'No result. Check connection and rescan.')}
finally{checking=false;$('finish').disabled=false;render()}
multiCache.set(id,{state:status.confirmed?'known':status.matches?'found':'absent',revision:status.revision})
showTracking(id,status.confirmed?'known':status.matches?'found':'absent')
if(status.confirmed)return message('Already Found · '+id)
if(status.matches){
message('Missing Item Found · '+id,true);pending=id;$('info').textContent=id+' · Rack '+b.id;$('hit').showModal();announceMatch()
}else noMatch(id,fromCamera)
}
async function resolve(ok){
 if(saving||!pending)return
 const id=pending
 if(ok){
  saving=true;$('yes').disabled=$('no').disabled=true
  try{
   const batch=counts.batch,bag=d.active
   await outbox.flush()
   if(id!==pending||batch!==counts.batch||bag!==d.active)throw Error('List changed')
   const status=await api('confirm',{token:id,expected:batch})
   updateCounts(status)
   if(pending!==id)return
  }catch{if(pending===id)$('info').textContent=id+' · Confirmation failed. Retry or close and rescan.';sync();return}
  finally{saving=false;$('yes').disabled=$('no').disabled=false}
 }
 await outbox.reviewed(id)
 $('hit').close();$('stage').classList.remove('matched');message((ok?'Found · ':'Still Missing · ')+id,ok)
 if(ok){multiPending.delete(id);multiCache.set(id,{state:'known',revision:counts.revision});pendingRows()}
 else multiCache.delete(id)
 showTracking(id,ok?'known':'waiting');pending='';render();resumeCamera();if(finger)$('code').focus()
}
$('yes').onclick=()=>resolve(true);$('no').onclick=()=>resolve(false);$('hit').oncancel=e=>{e.preventDefault();resolve(false)}
let inputChain=Promise.resolve(),inputDepth=0
function keyboardScan(raw){
 $('code').value=''
 const sid=shift
 inputDepth++
 inputChain=inputChain.then(async()=>{
  while((pending||saving||checking||multiBusy)&&sid===shift&&!$('finder').hidden)await new Promise(r=>setTimeout(r,35))
  if(shift!==sid||$('finder').hidden){message('Scan again after reviewing the match.');return}
  await scan(raw)
 }).catch(()=>message('Read failed · scan again.')).finally(()=>inputDepth--)
}
$('entry').onsubmit=e=>{e.preventDefault();if(audio?.state!=='running')unlockSound();keyboardScan($('code').value)}
$('code').onkeydown=e=>{if(e.key==='Tab'&&finger&&e.target.value){e.preventDefault();keyboardScan(e.target.value)}}
let loop,stream,held='',misses=0,missingSince=0
let retryAt=0,stalledSince=0,lastVideoTime=-1,restarts=0
function stop(keepPreview=false){$('bagPrompt').hidden=true;hideBag();multiFrame=[];pen.clearRect(0,0,boxes.width,boxes.height);cameraTools.stop();wideDisabled=false;releaseWide();clearRed();$('retry').hidden=true;retryAt=stalledSince=0;lastVideoTime=-1;$('live').hidden=true;session++;clearTimeout(loop);stream?.getTracks().forEach(t=>t.stop());stream=null;focusMode(false);$('vid').srcObject=null;reader=null;held='';misses=0;missingSince=0;if(keepPreview===true){$('vid').hidden=false;$('live').hidden=false;$('live').textContent='Restarting camera…';$('retry').hidden=false;return}$('vid').hidden=true;$('cameraText').textContent='Open camera';$('start').querySelector('svg').hidden=false}
function mode(v){stop();finger=v;multiControls();$('stage').hidden=v;$('cam').className=v?'':'on';$('hid').className=v?'on':'';$('code').value='';message(v?'Pair as a keyboard. Focus the field and scan with Enter or Tab.':'Use the camera or enter a code below.');if(v)$('code').focus()}
$('cam').onclick=()=>mode(false);$('hid').onclick=()=>{unlockSound();mode(true)}
const video=$('vid'),frames=[document.createElement('canvas'),document.createElement('canvas')]

// Match the camera feed to the visible object-fit:cover area.
function visibleFrame(){
 const vw=video.videoWidth,vh=video.videoHeight
 const scale=Math.max(video.clientWidth/vw,video.clientHeight/vh)
 if(!scale||!Number.isFinite(scale))return [0,0,vw,vh]
 const w=Math.min(vw,Math.round(video.clientWidth/scale)),h=Math.min(vh,Math.round(video.clientHeight/scale))
 return [Math.floor((vw-w)/2),Math.floor((vh-h)/2),w,h]
}
let tileIndex=0
function legacyFrame(){
 const [ox,oy,w,h]=visibleFrame()
 if(!w||!h)return ''
 const size=Math.round(Math.min(w,h)*.72)
 let other=''
 const [cx,cy]=[[.5,.5],[.15,.15],[.85,.85],[.85,.15],[.15,.85],[.5,.15],[.5,.85],[.15,.5],[.85,.5]][tileIndex++%9]
 for(let [width,height,x,y] of [[size,size,.5,.5],[w,h,.5,.5],[size,size,cx,cy]]){
  const scale=Math.min(1,1080/Math.max(width,height))
  const frame=frames[width===size?0:1],ctx=frame.getContext('2d',{willReadFrequently:true})
  const fw=Math.round(width*scale),fh=Math.round(height*scale)
  if(frame.width!==fw)frame.width=fw
  if(frame.height!==fh)frame.height=fh
  ctx.drawImage(video,ox+Math.round(Math.max(0,Math.min(w-width,w*x-width/2))),oy+Math.round(Math.max(0,Math.min(h-height,h*y-height/2))),width,height,0,0,frame.width,frame.height)
  const source=new ZXing.HTMLCanvasElementLuminanceSource(frame)
  const bitmap=new ZXing.BinaryBitmap(new ZXing.HybridBinarizer(source))
  for(const decoder of (current()?[reader.dm,reader.qr]:[reader.dm,reader.qr,reader.any])){
   try{
    const value=decoder.decode(bitmap).getText().trim().toUpperCase()
    if(trackingIDs(value).length||rackName(value))return value
    if(!other)other=value
   }catch(error){if(error instanceof TypeError)console.warn('Decoder skipped a frame',error)}finally{decoder.reset()}
  }
 }
 return other
}
let wideWorker=null,wideDisabled=false,wideBusy=false,wideCancel=null
const wideCanvas=document.createElement('canvas')
function releaseWide(){
 wideCancel?.()
 wideWorker?.terminate()
 wideWorker=null
}
function warmReader(){
 if(wideWorker||wideDisabled||!window.Worker||!window.DecompressionStream)return
 try{
  const worker=wideWorker=new Worker(multi?'./multi-reader.js?v=1':'./missing-reader-v6.js?v=11')
  worker.onerror=()=>{if(worker===wideWorker){wideDisabled=true;releaseWide()}}
 }catch{wideDisabled=true}
}
function wideFrame(){
 if(!window.Worker||!window.DecompressionStream||wideDisabled)return Promise.resolve(null)
 if(wideBusy)return Promise.resolve([])
 return new Promise(resolve=>{
  let timer,finished=false
  const finish=value=>{
   if(finished)return
   finished=true;clearTimeout(timer);wideBusy=false;wideCancel=null
   resolve(value)
  }
  const fail=()=>{
   if(finished)return
   wideDisabled=true;finish(null);releaseWide()
  }
  try{
   wideBusy=true;wideCancel=()=>finish([])
   warmReader()
   wideWorker.onerror=fail
   wideWorker.onmessage=({data})=>{const hits=multi?data:data?.codes;Array.isArray(hits)?finish(hits):fail()}
   const [ox,oy,sw,sh]=visibleFrame()
   const scale=Math.min(1,1600/Math.max(sw,sh))
   const w=Math.round(sw*scale),h=Math.round(sh*scale)
   if(wideCanvas.width!==w)wideCanvas.width=w
   if(wideCanvas.height!==h)wideCanvas.height=h
   const c=wideCanvas.getContext('2d',{willReadFrequently:true})
   c.drawImage(video,ox,oy,sw,sh,0,0,w,h)
   const image=c.getImageData(0,0,w,h)
   timer=setTimeout(fail,4500)
   wideWorker.postMessage(multi?image:{image,bag:!current()},[image.data.buffer])
  }catch{fail()}
 })
}
let multi=false,multiFrame=[],multiBusy=false,multiEpoch=0,retryMulti=0
const boxes=$('multiOverlay'),pen=boxes.getContext('2d')
const colors={found:'#00ed89',absent:'#ff304c',known:'#ffd329',blue:'#4dbaff',waiting:'#d9e8ff'}
const multiCache=new Map(),multiPending=new Set()
function multiStatus(id){
 const row=multiCache.get(id)
 return row?.revision===counts.revision?row.state:'waiting'
}
function drawMulti(){
 const bounds=boxes.getBoundingClientRect()
 const w=Math.round(bounds.width*devicePixelRatio),h=Math.round(bounds.height*devicePixelRatio)
 if(boxes.width!==w||boxes.height!==h){boxes.width=w;boxes.height=h}
 pen.clearRect(0,0,w,h)
 for(const {points,id,rack} of multiFrame){
  const color=colors[rack?'blue':multiStatus(id)]
  pen.beginPath()
  points.forEach(([x,y],i)=>i?pen.lineTo(x*w,y*h):pen.moveTo(x*w,y*h))
  pen.closePath();pen.lineJoin='round'
  pen.fillStyle=color+'22';pen.fill()
  pen.lineWidth=6*devicePixelRatio;pen.strokeStyle='#061d3388';pen.stroke()
  pen.lineWidth=3.5*devicePixelRatio;pen.strokeStyle=color;pen.stroke()
  if(id&&['found','known'].includes(multiStatus(id))){
   const label=id.slice(-4),scale=devicePixelRatio
   const x=Math.max(0,Math.min(w-46*scale,points[0][0]*w)),y=Math.max(0,Math.min(...points.map(p=>p[1]))*h-20*scale)
   pen.fillStyle=color;pen.fillRect(x,y,46*scale,19*scale)
   pen.fillStyle='#061d33';pen.font='bold '+13*scale+'px monospace';pen.fillText(label,x+6*scale,y+14*scale)
  }
 }
}

function clearMulti(){
 multiFrame=[];multiCache.clear();multiPending.clear();retryMulti=0
 $('matches').replaceChildren();pen.clearRect(0,0,boxes.width,boxes.height)
}
function multiControls(){
 $('multiToggle').setAttribute('aria-checked',String(multi))
 $('multiToggle').textContent=multi?'On':'Off'
 $('multiHelp').hidden=!multi||finger
 boxes.hidden=!multi||finger
 $('multiBar').hidden=finger
}
function switchMulti(value){
 hideBag()
 multi=value;multiEpoch++;held='';misses=0;multiFrame=[]
 pen.clearRect(0,0,boxes.width,boxes.height)
 clearRed();releaseWide();wideDisabled=false;multiControls()
 if(stream){$('live').textContent=multi?'Multi-Scan · Show one bag':'Single scan · Ready';warmReader()}
}
$('multiToggle').onclick=()=>{unlockSound();switchMulti(!multi)}
function pendingRows(){
 const list=$('matches')
 list.replaceChildren()
 for(const id of multiPending){
  const line=document.createElement('div'),button=document.createElement('button')
  line.className='row';button.textContent='Confirm found'
  const skip=document.createElement('button')
  skip.textContent='Still Missing';skip.className='skipMatch'
  skip.onclick=()=>{
   if(saving||multiBusy||checking)return
   outbox.reviewed(id).catch(()=>message('Retry review.'))
   multiPending.delete(id);pendingRows();message('Still missing · '+id)
  }
  line.append(id+' · '+d.active,button,skip);list.append(line)
  button.onclick=async()=>{
   if(saving||checking||multiBusy)return
   const rack=d.active,batch=counts.batch
   saving=true;button.disabled=true
   try{
    await outbox.flush()
    if(rack!==d.active||batch!==counts.batch||!multiPending.has(id))throw Error('List changed')
    const r=await api('confirm',{token:id,expected:batch})
    await outbox.reviewed(id)
    if(r.revision===counts.revision+1&&r.found===counts.found+1){
     for(const row of multiCache.values())if(row.revision===counts.revision)row.revision=r.revision
    }
    updateCounts(r)
    if(d.active!==rack||counts.batch!==batch)return
    multiPending.delete(id);multiCache.set(id,{state:'known',revision:r.revision})
    message('Found · '+id,true);pendingRows();drawMulti()
   }catch{message('Confirmation failed. Check the list and retry.');sync()}
   finally{saving=false;button.disabled=false}
  }
 }
}
async function recordGroup(ids,rack){
 const originalShift=shift,batch=counts.batch
 multiBusy=true;$('finish').disabled=true;$('multiToggle').disabled=true
 try{
  const digests=await Promise.all(ids.map(lookupToken))
  if(shift!==originalShift||d.active!==rack||counts.batch!==batch)return
  const r=await matchPackages(ids,digests,rack,originalShift)
  if(shift!==originalShift||d.active!==rack||r.shift_id!==shift)return
  digests.forEach(v=>d.scanned.add(v));saveActivity()
  if(current())current().total=r.rack_total
  if(!r.local)updateCounts(r)
  render()
  if(complete()||r.revision!==counts.revision||r.batch!==batch)return
  let hit=false,miss=false
  ids.forEach((id,i)=>{
   const state=r.results[i],old=multiCache.get(id)?.state
   multiCache.set(id,{state,revision:r.revision,last:Date.now()})
   if(state==='found'){multiPending.add(id);if(old!==state)hit=true}
   else multiPending.delete(id)
   if(state==='absent'&&!old)miss=true
  })
  pendingRows();drawMulti()
  if(hit){announceMatch(false);message('Missing items · '+[...multiPending].join(', '),true)}
  else if(miss)alertTone(false)
 }catch(e){
  retryMulti=Date.now()+1800
  if(e.message==='Scan rack again'||e.message==='Shift changed')blocked=true
  message('Could not verify scans. Check the rack and retry.');sync()
 }finally{multiBusy=false;$('finish').disabled=false;$('multiToggle').disabled=false}
}
async function groupFrame(hits){
 const locations=new Set(),ids=new Set()
 multiFrame=[]
 for(const hit of hits){
  const rack=rackName(hit.text),codes=[...new Set(trackingIDs(hit.text))]
  if(rack){locations.add(rack);multiFrame.push({...hit,rack})}
  else if(codes.length===1){ids.add(codes[0]);multiFrame.push({...hit,id:codes[0]})}
 }
 const rack=[...locations][0],live=$('live')
 if(ids.size||locations.size>1)hideBag()
 else if(rack)bagVisible(rack)
 if(!rack){
  if(!misses)missingSince=performance.now()
  if(++misses>=3&&performance.now()-missingSince>210)held=''
 }else misses=0
 if(locations.size>1||(rack&&rack!==d.active&&ids.size)){
  multiFrame=[];drawMulti();live.textContent='Show one rack by itself first';return
 }
 if(rack&&held!==rack&&!multiBusy&&!saving){
  held=rack
  if(rack!==d.active&&multiPending.size){showBag(rack,'review','Review matches','Check the packages below first');live.textContent='Review the matches below before switching bags';held='';return}
  if(rack!==d.active||blocked){await changeRack(rack);return}
  if(!ids.size)showBag(rack,'open','Bag open','Continue scanning packages')
 }
 if(!current()||blocked){
  multiFrame=[];drawMulti();if(!rack)live.textContent='Scan one rack first';return
 }
 drawMulti()
 const matches=[...ids].filter(id=>multiStatus(id)==='found')
 live.textContent=matches.length?'Missing · '+matches.map(id=>id.slice(-4)).join(' · '):ids.size?ids.size+' visible · '+d.active:'Multi-Scan · '+d.active
 if(multiBusy||saving||Date.now()<retryMulti)return
 for(const [id,row] of multiCache){
  if(ids.has(id))row.last=Date.now()
  else if(!multiPending.has(id)&&row.state==='found'&&Date.now()-(row.last||0)>800)multiCache.delete(id)
 }
 const check=[...new Set([...ids,...multiPending])].filter(id=>multiStatus(id)==='waiting').slice(0,24)
 if(check.length)void recordGroup(check,d.active)
}

function pickLabel(codes){
 const tracking=[...new Set(codes.flatMap(trackingIDs))]
 const locations=[...new Set(codes.map(rackName).filter(Boolean))]
 if(tracking.length>1||locations.length>1||tracking.length&&locations.length&&locations[0]!==d.active)return null
 return tracking[0]||locations[0]||''
}
function scheduleScan(s,ms){
 clearTimeout(loop)
 loop=setTimeout(()=>poll(s),ms)
}
async function poll(s){
 if(s!==session||!reader||!stream)return
 const started=performance.now()
 let idle=0
 try{
  if(document.hidden||cameraTools.paused||checking||inputDepth||$('hit').open){idle=150;stalledSince=0;return}
  const now=Date.now()
  if(video.paused||video.readyState<2||video.currentTime===lastVideoTime){
   idle=video.paused?100:10
   if(!stalledSince)stalledSince=now
   if(video.paused&&now>=retryAt){retryAt=now+1200;playAgain(s)}
   if(now-stalledSince>3400){
    $('live').textContent='Camera interrupted · Tap Restart camera'
    if(restarts<1){restarts++;restartCamera(true)}
   }
   return
  }
  stalledSince=0;lastVideoTime=video.currentTime;restarts=0
  const activeBag=d.active,version=multiEpoch
  const result=await wideFrame()
  if(s!==session||cameraTools.paused||checking||inputDepth||document.hidden||$('hit').open||d.active!==activeBag)return
  if(version!==multiEpoch)return
  if(result?.some(x=>/^[A-F0-9-]{36}$/.test(multi?x.text:x))&&!rackCodes.size)await shelvesReady
  if(s!==session||version!==multiEpoch||activeBag!==d.active)return
  if(multi){
   if(result===null){switchMulti(false);message('Multi-Scan unavailable. Switched to Single.');return}
   await groupFrame(result);return
  }
  let v=result===null?pickLabel([legacyFrame()]):pickLabel(result)
  if(v===null){hideBag();if(cameraRed)clearRed();$('live').textContent='Show one rack or package at a time';held='';return}
  // Keep the current label through brief gaps to prevent duplicate scans.
  if(!v){
   if(!misses)missingSince=performance.now()
   misses++
   // Keep the red alert through short gaps even with faster frame sampling.
   if(misses>=3&&performance.now()-missingSince>=210){
    held=''
    if(cameraRed)clearRed()
    if(missingSince){$('live').textContent='Scanning · Ready for next package';missingSince=0}
   }
   if(misses===30)$('live').textContent='No code yet · Show one complete label'
   return
  }
  misses=0;missingSince=0
  bagVisible(v)
  if(v===held)return
  held=v
  await scan(v,true)
 }catch(e){message('Scan interrupted. Move the code into view and try again.')}
 finally{
  if(s===session){
   // Time spent decoding and checking the list counts toward this interval.
   const interval=wideWorker?33:90
   scheduleScan(s,idle||Math.max(wideWorker?5:25,interval-(performance.now()-started)))
  }
 }
}
function playAgain(s){
 video.play().catch(()=>{if(s===session)$('live').textContent='Tap camera preview to resume'})
}
function resumeCamera(){
 if(!reader||!stream||wideBusy)return
 let s=session
 stalledSince=0;if(video.paused)playAgain(s)
 scheduleScan(s,0)
}
function restartCamera(auto=false){
 if(!auto)restarts=0
 stop(true)
 $('start').onclick()
}
$('retry').onclick=()=>restartCamera()
$('start').onclick=async()=>{
 if(reader){stop();message('Camera stopped.');return}
 unlockSound();let s=++session
 try{
  reader={qr:new ZXing.QRCodeReader(),dm:new ZXing.DataMatrixReader(),any:new ZXing.MultiFormatReader()}
  $('cameraText').textContent='Stop camera';$('start').querySelector('svg').hidden=true
  warmReader()
  let media=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1600},height:{ideal:900}},audio:false})
  if(s!==session){media.getTracks().forEach(t=>t.stop());return}
  stream=media;focusMode(true);signalActivity();$('retry').hidden=false;video.hidden=false;video.srcObject=media;video.muted=true
  media.getVideoTracks()[0].onended=()=>{if(s!==session)return
   if(!document.hidden&&!restarts){restarts++;restartCamera(true)}
   else{stop();message('Camera disconnected. Tap Open camera to reconnect.')}
  }
  await video.play()
  if(s!==session)return
  const track=media.getVideoTracks()[0]
  cameraTools.start(track)
  $('bagPrompt').hidden=!!current()
  if(current())showBag(d.active,'open','Bag open','Continue scanning packages')
  $('live').hidden=false;$('live').textContent='Scanning · QR and Data Matrix'
  message('Show the whole code anywhere in view. Checking the active list.')
  resumeCamera()
 }catch(e){if(s===session){stop();message('Camera unavailable. Allow camera access or use the scanner field.')}}
}
video.onclick=resumeCamera;video.onplaying=()=>{stalledSince=0}

window.onpagehide=()=>{stop();supervisorRoute()};document.addEventListener('visibilitychange',()=>{if(!document.hidden)resumeCamera()});mode(false);render()


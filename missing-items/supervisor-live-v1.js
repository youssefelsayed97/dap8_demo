async function requestRecheck(m,btn){
 if(!unlocked||busy||btn.disabled)return
 const nonce=job
 btn.disabled=true
 try{
  const result=await api('scan_history',{passcode:adminKey,expected:shift,codes:['recheck',m.rack,m.id]})
  if(nonce!==job||!unlocked)return
  $('requestState').textContent='Recheck requested · '+m.rack
  updateCounts(result);await sync();refreshScans()
 }catch{if(nonce===job){$('requestState').textContent='Unable to request recheck. Refreshing bag status.';sync();btn.disabled=false}}
}
function clearShiftDraft(){
 $('requestState').textContent=''
 $('importSheet').close()
 $('published').textContent=''
 supervisorAlerts=[];resetScans();if(unlocked)refreshScans()
 job++;busy=false;$('files').disabled=false
 $('shiftMsg').textContent='New shift started. The tracking list, results and scans were cleared.'
 ids=[];editRevision=counts.revision
 $('files').value='';$('numbers').value='';$('method').value='append';$('progress').textContent=''
 if(unlocked)preview()
}
let supervisorAlerts=[]
let unlocked=false,busy=false,job=0
function supervisorRoute(){
 $('requestState').textContent=''
 for(const k of ['activeScanners','workingBags','rate'])$(k).textContent='—'
 $('importSheet').close();$('syncState').hidden=true
 $('helpText').hidden=true;$('helpToggle').setAttribute('aria-expanded','false')
 $('published').textContent=''
 resetScans()
 const open=location.hash==='#supervisor'
 $('super').hidden=!open;$('finder').hidden=open
 if(open)stop()
 $('noticeSlot').append($('previous'));$('shiftMsg').textContent=''
 job++;busy=false;unlocked=false;supervisorAlerts=[];drawPrevious();adminKey='';ids=[];editRevision=-1
 $('panel').hidden=true;$('gate').hidden=false;$('pin').value='';$('bad').textContent=''
 $('numbers').value='';$('files').value='';$('progress').textContent='';$('files').disabled=false
 $('method').value='append'
 window.scrollTo(0,0)
}
$('manage').onclick=()=>location.hash='supervisor'
$('back').onclick=()=>location.hash=''
$('gate').onsubmit=async e=>{
 e.preventDefault()
 const token=job,passcode=$('pin').value.trim()
 $('bad').textContent='Checking…'
 try{
 const row=await api('admin',{passcode})
 if(token!==job)return
 updateCounts(row);adminKey=passcode;ids=row.ids;editRevision=row.revision
 $('adminBoard').append($('previous'));sync()
 unlocked=true;drawPrevious();$('pin').value='';$('gate').hidden=true;$('panel').hidden=false;preview();drawBagStats();refreshScans()
 }catch(err){$('bad').textContent=err.message==='Access denied'?'Incorrect access code.':'Unable to connect. Please retry.';$('pin').select()}
}
function draft(){
 const tokens=$('numbers').value.toUpperCase().trim().split(/[\s,;|]+/).filter(Boolean).map(x=>/^\d+$/.test(x)?'AT'+x:x)
 const valid=tokens.filter(x=>/^AT\d+$/.test(x)),unique=[...new Set(valid)],previous=new Set(ids)
 const newIds=new Set(unique),append=$('method').value==='append'
 return {unique,invalid:tokens.filter(x=>!/^AT\d+$/.test(x)),duplicates:valid.length-unique.length,append,
 removed:ids.filter(x=>!newIds.has(x)).length,
 next:append?[...previous,...unique.filter(x=>!previous.has(x))]:unique}
}
function preview(){
 if(busy)$('published').textContent=''
 const {unique,invalid,duplicates,append,next,removed}=draft()
 const pct=counts.total?Math.floor(100*counts.found/counts.total):0
 $('progressBar').max=counts.total||1;$('progressBar').value=counts.found
 $('percent').textContent=pct+'%'
 $('progressLine').textContent=complete()?'All Missing Items Found! · '+counts.found+' / '+counts.total:counts.total?counts.found+' / '+counts.total+' found · '+(counts.total-counts.found)+' remaining':'Waiting for a list'
 $('allCount').textContent=counts.total.toLocaleString('en-US')
 $('missingCount').textContent=(counts.total-counts.found).toLocaleString('en-US')
 $('foundCount').textContent=counts.found.toLocaleString('en-US')
 connectionBadge()
 $('afterImport').textContent=next.length+' tracking IDs'
 $('preview').classList.toggle('invalid',!!invalid.length)
 $('preview').textContent=(append?(next.length-ids.length)+' new IDs':unique.length+' unique')+' · '+duplicates+' duplicates · '+invalid.length+' invalid'+(invalid.length?' — Check '+invalid.slice(0,3).join(', '):'')
 $('warning').textContent=append?'':unique.length?`${next.length} IDs after update · ${removed} removed. Kept IDs retain Found status. Rack history stays.`:'Enter the complete list. IDs left out will be removed.'
 $('apply').disabled=busy||!unique.length||!!invalid.length||(append&&next.length===ids.length)
 $('newShift').disabled=busy||!shift
 $('editList').disabled=$('addIds').disabled=$('updateIds').disabled=$('closeSheet').disabled=busy
 $('numbers').readOnly=busy
}
function connectionBadge(){
 $('syncState').hidden=!unlocked
 $('syncState').textContent=online?'Live':'Offline'
 $('syncState').classList.toggle('offline',!online)
}
window.addEventListener('offline',()=>{online=false;connectionBadge()})
$('helpToggle').onclick=()=>{
 $('helpText').hidden=!$('helpText').hidden
 $('helpToggle').setAttribute('aria-expanded',String(!$('helpText').hidden))
}
const sheet=$('importSheet')
function closeImport(){
 if(busy)return
 if($('numbers').value.trim()&&!confirm('Discard this unpublished draft?'))return
 sheet.close()
}
sheet.oncancel=e=>{e.preventDefault();closeImport()}
$('closeSheet').onclick=closeImport
async function openImport(append){
 if(!unlocked||busy||sheet.open)return
 const token=job
 $('method').value=append?'append':'replace'
 $('sheetTitle').textContent=append?'Add Missing Items':'Update List'
 $('sheetHint').textContent=append?'Existing IDs, found items and scans will stay.':'Enter the complete list. IDs you leave out will be removed.'
 $('editList').hidden=append
 $('progress').textContent=''
 $('numbers').value='';$('files').value=''
 $('published').textContent='';$('shiftMsg').textContent=''
 sheet.showModal();sheet.scrollTop=0;preview()
 if(editRevision!==counts.revision){
  busy=true;$('files').disabled=true;preview()
  try{
   const row=await api('admin',{passcode:adminKey})
   if(token!==job||!unlocked)return
   ids=row.ids;editRevision=row.revision;updateCounts(row)
  }catch{if(token===job)$('progress').textContent='Could not refresh the list. Reopen this window to retry.'}
  finally{if(token===job){busy=false;$('files').disabled=false;preview()}}
 }
}
$('addIds').onclick=()=>openImport(true)
$('updateIds').onclick=()=>openImport(false)
$('numbers').oninput=()=>{$('published').textContent='';preview()}
$('editList').onclick=()=>{if(!$('numbers').value||confirm('Replace the draft with the current list?')){$('numbers').value=ids.join('\n');$('method').value='replace';preview()}}
async function commitList(list,append=false){
 if(!unlocked||busy)return
 if(!append&&!confirm(`Update the list for everyone? ${draft().removed} IDs will be removed. ${list.length} IDs will remain. Found status for retained IDs and rack history will be kept.`))return
 const token=job,submitted=$('numbers').value
 busy=true;$('files').disabled=true;preview();$('progress').textContent='Publishing…'
 try{
 const row=await api(append?'append':'replace',{passcode:adminKey,expected:editRevision,codes:list})
 updateCounts(row)
 if(token===job&&unlocked){
  ids=list.slice();editRevision=row.revision
  if($('numbers').value===submitted){
   $('numbers').value='';$('files').value='';$('method').value='append'
  }
  $('progress').textContent=''
  sheet.close()
  $('published').textContent='Published · '+row.total+' tracking IDs in the current list.'
 }
 }catch(e){
 if(token===job){
  $('progress').textContent='Publish failed. Check your connection and retry.'
  if(e.message==='List changed'){
   $('progress').textContent='List changed. Reopen Supervisor to refresh.'
   try{const row=await api('admin',{passcode:adminKey});if(token===job){ids=row.ids;editRevision=row.revision;updateCounts(row);$('progress').textContent='List updated by another user. Review your draft and confirm again.'}}catch{}
  }
 }
 }finally{if(token===job){busy=false;$('files').disabled=false;preview()}}
}
$('apply').onclick=()=>{if(!$('apply').disabled){const x=draft();commitList(x.next,x.append)}}

async function library(name,src){
 if(window[name])return window[name]
 await new Promise((ok,fail)=>{const script=document.createElement('script');script.src=src;script.onload=ok;script.onerror=()=>fail(Error('Reader unavailable. Check your connection or paste IDs.'));document.head.append(script)})
 return window[name]
}
const extract=text=>Array.from(String(text).toUpperCase().matchAll(/\bAT[ \t]*([0-9]+)\b/g),m=>'AT'+m[1])
async function importFile(file,token){
 const ext=file.name.split('.').pop().toLowerCase()
 let worker
 async function ocr(input){
  if(token!==job)throw Error('Cancelled')
  const lib=await library('Tesseract','https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/tesseract.min.js')
  worker??=await lib.createWorker('eng')
  return extract((await worker.recognize(input)).data.text)
 }
 try{
  if(['xlsx','xls','xlsm','ods'].includes(ext)){
   const lib=await library('XLSX','https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js')
   const wb=lib.read(await file.arrayBuffer(),{type:'array',cellHTML:false})
   const result=[]
   for(const name of wb.SheetNames)for(const [address,cell] of Object.entries(wb.Sheets[name])){
    if(address[0]!=='!'&&typeof cell.v==='string')result.push(...extract(cell.v))
   }
   return result
  }
  if(ext==='pdf'){
   const base='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/legacy/build/'
   const pdf=await import(base+'pdf.min.mjs')
   pdf.GlobalWorkerOptions.workerSrc=base+'pdf.worker.min.mjs'
   const doc=await pdf.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false}).promise
   const result=[]
   try{for(let i=1;i<=doc.numPages;i++){
    if(token!==job||!busy)throw Error('Cancelled')
    $('progress').textContent=file.name+' · Page '+i+' / '+doc.numPages
    const page=await doc.getPage(i),text=await page.getTextContent()
    let found=extract(text.items.map(x=>x.str||'').join(' '))
    if(!found.length){
     const canvas=document.createElement('canvas'),v=page.getViewport({scale:1}),viewport=page.getViewport({scale:Math.min(2.5,2400/Math.max(v.width,v.height))})
     canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height)
     await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise
     found=await ocr(canvas);canvas.width=canvas.height=0
    }
    result.push(...found);page.cleanup()
   }}finally{await doc.destroy()}
   return result
  }
  if(file.type.startsWith('image/')||/^(png|jpe?g|bmp|webp)$/.test(ext))return await ocr(file)
  if(/^(csv|tsv|txt|json)$/.test(ext)){
   const buf=await file.arrayBuffer(),start=new Uint8Array(buf,0,Math.min(2,buf.byteLength))
   const text=new TextDecoder(start[0]===255&&start[1]===254?'utf-16le':'utf-8').decode(buf)
   return extract(text)
  }
  throw Error('Unsupported file. Paste the tracking IDs instead.')
 }finally{if(worker)await worker.terminate()}
}
$('files').onchange=async()=>{
 if(!unlocked||busy)return
 const token=++job,files=Array.from($('files').files),lines=[]
 busy=true;$('files').disabled=true;preview()
 try{for(const file of files){
  if(token!==job)return
  $('progress').textContent='Reading '+file.name+'…'
  try{
   let limit
   const timeout=new Promise((_,reject)=>{limit=setTimeout(()=>reject(Error('Reading timed out. Check your connection or paste IDs.')),120000)})
   const found=await Promise.race([importFile(file,token),timeout]).finally(()=>clearTimeout(limit))
   if(token!==job)return
   if(found.length)$('numbers').value=[$('numbers').value.trim(),found.join('\n')].filter(Boolean).join('\n')
   lines.push(file.name+' · '+(found.length?found.length+' IDs detected':'No full AT numbers detected.'))
  }catch(e){lines.push(file.name+' · '+(e.message||'Unable to read file. Please paste IDs.'))}
 }}finally{if(token===job){busy=false;$('files').disabled=false;$('files').value='';$('progress').textContent=lines.join('\n');preview()}}
}

// Read-only list. Fetch only while open, discard on close or navigation.
function initList(root,supervisor){
 const input=root.querySelector('input'),note=root.querySelector('.listNote'),box=root.querySelector('.items')
 const buttons=[...root.querySelectorAll('.filters button')]
 let rows=[],filter=0,request=0,revision=-1
 function paint(){
  const q=input.value.trim().toUpperCase()
  const matches=rows.filter(([id,found])=>(filter===0||found===(filter===2))&&id.includes(q))
  note.textContent=rows.length?matches.length+' of '+rows.length+' · '+(supervisor?'Full tracking IDs':'Last 4 digits'):'No tracking IDs published yet.'
  const fragment=document.createDocumentFragment()
  for(const [id,found] of matches){
   const line=document.createElement('div'),code=document.createElement('b'),badge=document.createElement('span')
   line.className='itemRow';code.textContent=id
   badge.textContent=found?'Found':'Missing';badge.className=found?'done':''
   line.append(code,badge);fragment.append(line)
  }
  box.replaceChildren(fragment)
  if(rows.length&&!matches.length)box.textContent='No matching items.'
 }
 function choose(i){
  if(supervisor)['all','missing','found'].forEach((key,n)=>$(key+'Card').setAttribute('aria-expanded',String(root.open&&i===n)))
  filter=i;buttons.forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)))
  if(revision>=0)paint()
 }
 function clear(){
  request++;rows=[];revision=-1;box.replaceChildren();input.value='';note.textContent='';choose(0)
 }
 async function refresh(){
  root.querySelector('summary span').textContent=counts.total+' IDs'
  if(!root.open||root.closest('[hidden]')||(supervisor&&!unlocked))return
  const ticket=++request
  rows=[];revision=-1;box.replaceChildren();note.textContent='Loading…'
  try{
   const data=await api(supervisor?'admin':'list',supervisor?{passcode:adminKey}:{})
   if(ticket!==request||!root.open)return
   if(data.revision<counts.revision||!Array.isArray(data.items))throw Error()
   rows=data.items;revision=data.revision;paint()
   if(data.revision>counts.revision)updateCounts(data)
  }catch{
   if(ticket===request)note.textContent='List unavailable. Close and reopen to retry.'
  }
 }
 buttons.forEach((b,i)=>b.onclick=()=>choose(i))
 input.oninput=()=>{if(revision>=0)paint()}
 root.ontoggle=()=>{
  if(root.open){if(supervisor)showScans('');choose(filter);refresh()}
  else clear()
 }
 if(supervisor)['all','missing','found'].forEach((key,i)=>{
  $(key+'Card').onclick=()=>{
   if(!unlocked)return
   if(root.open&&filter===i){root.open=false;return}
   showScans('');input.value='';root.open=true;choose(i)
  }
 })
 const close=()=>{root.open=false;clear()}
 window.addEventListener('hashchange',close)
 window.addEventListener('pagehide',close)
 return ()=>{root.querySelector('summary span').textContent=counts.total+' IDs';if(root.open&&revision!==counts.revision)refresh()}
}
const trackingViews=[initList(document.querySelector('#finder .shared'),false),initList(document.querySelector('#panel .shared'),true)]

$('newShift').onclick=async()=>{
 if(!unlocked||busy||!shift||!confirm('Start a new shift for everyone? Permanently clear all tracking IDs, Found results, rack history and scans? This cannot be undone.'))return
 const request=job
 busy=true;preview()
 try{
  await api('new_shift',{passcode:adminKey,expected:shift,token:'reset-all-v2'})
  await sync()
  if(request===job)$('shiftMsg').textContent='Shift started. Refresh to see the new shift.'
 }catch{if(request===job)$('shiftMsg').textContent='Could not verify the new shift. Refresh and check the tracking list and scan history.'}
 finally{if(request===job){busy=false;preview()}}
}
let scanKind='',bagScope='',offset=0,scanSeq=0,scanWait,reading=false
const scanQuery=$('scanQuery'),resultBox=$('scanResults')
function resetScans(){
 showScans('')
 $('packageCount').textContent=$('bagCount').textContent='—'
 $('scanError').textContent=''
}
function showScans(kind,rack=''){
 if(kind)$('adminList').open=false
 clearTimeout(scanWait);scanSeq++;reading=false
 scanKind=kind;bagScope=rack;offset=0;scanQuery.value=''
 $('scanView').hidden=!kind
 for(const key of ['packages','bags'])$(key+'Card').setAttribute('aria-expanded',String(kind===key))
 $('scanPages').hidden=true;resultBox.replaceChildren();$('scanNote').textContent=''
 $('scanTitle').textContent=rack?'Packages · '+rack:kind==='bags'?'Bag history · All statuses':'Package history'
 scanQuery.placeholder=kind==='bags'?'Search rack · A17-1C':'Full tracking ID or last 4 digits'
 $('closeScans').textContent=rack?'Back to bags':'Close'
 if(kind==='bags')drawBagStats()
 if(kind==='packages')refreshScans()
}
function drawBagStats(){
 if(!unlocked)return
 $('bagCount').textContent=searchedBagCount()
 if(scanKind!=='bags')return
 const q=scanQuery.value.toUpperCase().replace(/[^A-Z0-9]/g,'')
 const rows=racks.filter(r=>r.id.replace('-','').includes(q))
 $('scanNote').textContent=rows.length+' bags · Select a rack to see its packages.'
 resultBox.replaceChildren(...rows.map(r=>{
  const line=rackLine(r.id,r.state,r.total+' packages · View scans ›')
  const btn=document.createElement('button')
  btn.className=line.className;btn.append(...line.childNodes)
  btn.onclick=()=>showScans('packages',r.id)
  return btn
 }))
}
const scanClock=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Vienna',hour:'2-digit',minute:'2-digit',second:'2-digit',day:'numeric',month:'short'})
async function refreshScans(background=false){
 if(!unlocked||document.hidden||(background&&reading))return
 const seq=++scanSeq,items=scanKind==='packages',q=scanQuery.value.trim().toUpperCase()
 reading=true
 if(items&&!background){
  resultBox.replaceChildren();resultBox.scrollTop=0;$('scanPages').hidden=true;$('scanNote').textContent='Loading…'
 }
 try{
  const args={passcode:adminKey}
  if(items){
   if(q&&!/^(AT)?[0-9]+$/.test(q)){$('scanNote').textContent='Enter a tracking ID or digits.';return}
   args.codes=['packages',bagScope,q.length===4&&!q.startsWith('AT')?q:q?'full':'']
   args.expected=offset
   if(q)args.token=await lookupToken(q.startsWith('AT')?q:'AT'+q)
  }
  if(seq!==scanSeq)return
  if(previous.length)args.codes=[...(args.codes||['','','']),'alerts']
  const data=await api('scan_history',args)
  if(seq!==scanSeq||!unlocked)return
  if(data.shift_id!==shift){sync();return}
  $('scanError').textContent=''
  supervisorAlerts=data.admin_previous||[]
  drawPrevious()
  $('activeScanners').textContent=data.active_scanners??'—'
  $('workingBags').textContent=data.working??'—'
  $('rate').textContent=data.scan_rate??'—'
  $('packageCount').textContent=data.packages.toLocaleString('en-US')
  if(!items)return
  const {scans,total}=data
  $('scanNote').textContent=(total?total+' package / rack records · Last scan in Vienna time.':'No matching scans.')
  resultBox.replaceChildren(...scans.map(([id,end,rack,time,found])=>{
   const label=id||(q&&!/^\d{4}$/.test(q)?(q.startsWith('AT')?q:'AT'+q):'Full ID unavailable')
   return rackLine(label,found===true?'Found':found===false?'Missing':'Not listed',rack+' · '+scanClock.format(new Date(time)))
  }))
  $('scanPages').hidden=total<=40
  $('prevScans').disabled=offset===0;$('nextScans').disabled=offset+40>=total
  $('scanPage').textContent=(offset/40+1)+' / '+Math.ceil(total/40)
 }catch{
  if(seq===scanSeq){$('scanError').textContent='Scan history unavailable. Retrying…';if(items)$('scanNote').textContent=''}
 }finally{if(seq===scanSeq)reading=false}
}
for(const key of ['packages','bags'])$(key+'Card').onclick=()=>showScans(scanKind===key?'':key)
$('closeScans').onclick=()=>showScans(bagScope?'bags':'')
$('prevScans').onclick=()=>{offset=Math.max(0,offset-40);refreshScans()}
$('nextScans').onclick=()=>{offset+=40;refreshScans()}
scanQuery.oninput=()=>{
 clearTimeout(scanWait);offset=0;scanSeq++;reading=false
 if(scanKind==='bags')return drawBagStats()
 scanWait=setTimeout(()=>refreshScans(),220)
}
setInterval(()=>{if(unlocked&&!document.hidden){connectionBadge();refreshScans(true)}},6000)
window.addEventListener('hashchange',supervisorRoute)
supervisorRoute()
window.addEventListener('online',connect)
document.addEventListener('visibilitychange',connect)
window.addEventListener('pageshow',connect)
setInterval(()=>{if(!document.hidden){subscribe();if(!subscribed||Date.now()-lastSync>15000){lastSync=Date.now();sync()}}},3500)
connect()

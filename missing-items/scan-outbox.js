// One encrypted outbox per scanner tab. The decryption key never enters IndexedDB.
class ScanOutbox {
 constructor(){
  this.rows=new Map()
  this.restored=this.open().catch(()=>{this.disabled=true})
  this.revision=-1
  this.retry=1200
 }
 async open(){
  let secret=sessionStorage.getItem('mif.queue.key')
  if(!secret){
   secret=JSON.stringify([...crypto.getRandomValues(new Uint8Array(32))])
   sessionStorage.setItem('mif.queue.key',secret)
  }
  const bytes=new Uint8Array(JSON.parse(secret))
  this.key=await crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['encrypt','decrypt'])
  this.scope=await lookupToken('queue:'+secret)
  this.db=await new Promise((ok,fail)=>{
   const req=indexedDB.open('mif.scan.queue.v1',1)
   req.onupgradeneeded=()=>req.result.createObjectStore('events',{keyPath:'key'})
   req.onerror=req.onblocked=()=>fail(Error('Storage unavailable'))
   req.onsuccess=()=>ok(req.result)
  })
  const all=await this.tx(s=>s.getAll())
  const expired=all.filter(x=>x.scope!==this.scope&&x.time<Date.now()-86400000)
  if(expired.length)await this.tx(s=>expired.forEach(x=>s.delete(x.key)))
  for(const entry of all.filter(x=>x.scope===this.scope).sort((a,b)=>a.time-b.time)){
   const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:entry.iv},this.key,entry.data)
   this.rows.set(entry.key,JSON.parse(new TextDecoder().decode(raw)))
  }
 }
 tx(fn){
  return new Promise((ok,fail)=>{
   const t=this.db.transaction('events','readwrite')
   t.onabort=()=>fail(t.error);const req=fn(t.objectStore('events'))
   t.oncomplete=()=>ok(req?.result)
  })
 }
 async store(rows){
  const encrypted=await Promise.all(rows.map(async row=>{
   const iv=crypto.getRandomValues(new Uint8Array(12))
   const data=await crypto.subtle.encrypt({name:'AES-GCM',iv},this.key,new TextEncoder().encode(JSON.stringify(row)))
   return {key:row.key,time:row.time,scope:this.scope,iv,data}
  }))
  await this.tx(s=>encrypted.forEach(x=>s.put(x)))
  for(const row of rows)this.rows.set(row.key,row)
 }
 async remove(rows){
  if(!rows.length)return
  await this.tx(s=>rows.forEach(x=>s.delete(x.key)))
  rows.forEach(x=>this.rows.delete(x.key))
 }
 get outstanding(){return [...this.rows.values()].filter(x=>x.shift===shift)}
 get pending(){return this.outstanding.filter(x=>!x.review)}
 get usable(){return !this.disabled&&this.index&&this.revision===counts.revision&&this.shift===shift&&this.rack===d.active&&!!current()}
 paint(){
  const n=this.pending.length,box=$('syncQueue')
  const rack=this.outstanding[0]?.rack
  const lost=rack&&rack!==d.active
  const offline=!online||!navigator.onLine||this.failed
  box.hidden=!rack&&!d.active&&!this.notice
  box.classList.toggle('warn',!!(offline||lost||n||this.notice))
  $('queueText').textContent=this.notice||(lost?'Rescan '+rack+' to sync saved scans':offline?'Offline · provisional · '+n+' pending':n?'Syncing · '+n+' pending':this.usable?'Live · Local matching':'Server check')
  $('queueRetry').hidden=!n||!!lost
 }
 async board(row){
  await this.restored
  if(row.shift_id!==shift||row.revision!==counts.revision)return
  if(this.disabled){this.paint();return}
  const stale=[...this.rows.values()].filter(x=>x.shift<shift)
  if(stale.length){
   await this.remove(stale)
   this.notice='New shift · '+stale.length+' previous entries excluded. Dismiss'
  }
  if(!d.active||this.shift!==shift||this.rack!==d.active){this.index=null;this.revision=-1}
  if(row.local_index&&current()&&row.racks.some(r=>r.mine&&r.id===d.active)){
   this.index=new Map(row.local_index)
   this.revision=row.revision;this.rack=d.active;this.shift=shift
  }
  for(const x of this.outstanding){
   d.scanned.add(x.digest)
   if(x.review&&x.rack===d.active&&!complete()&&x.id!==pending)multiPending.add(x.id)
  }
  if(this.outstanding.length){saveActivity();pendingRows()}
  if(this.usable&&this.outstanding.some(x=>x.rack===d.active&&x.review)){
   for(const x of this.outstanding.filter(x=>x.rack===d.active&&x.review)){
    const k=await lookupToken(operator+':'+x.shift+':'+x.id)
    if(this.usable&&this.index.get(k)!==false&&x.id!==pending){multiPending.delete(x.id);await this.remove([x]);pendingRows()}
   }
  }
  this.paint();this.kick()
 }
 async capture(labels,digests,rack){
  const version=this.revision,sid=shift
  const keys=await Promise.all(labels.map(id=>lookupToken(operator+':'+sid+':'+id)))
  if(!this.usable||sid!==shift||version!==this.revision||rack!==d.active)throw Error('List changed')
  const rows=labels.map((id,i)=>({id,rack,digest:digests[i],shift:sid,key:crypto.randomUUID(),time:Date.now(),version,
   state:this.index.has(keys[i])?(this.index.get(keys[i])?'known':'found'):'absent'}))
  await this.store(rows)
  if(shift!==sid){await this.remove(rows);throw Error('Shift changed')}
  const extra=new Set(digests.filter(k=>!d.scanned.has(k)))
  this.paint();this.kick()
  return {...counts,shift_id:sid,rack_version:rackVersion,local:true,revision:version,
   results:rows.map(x=>x.state),confirmed:rows[0].state==='known',matches:rows[0].state==='found',
   rack_total:(current()?.total||0)+extra.size}
 }
 kick(ms=65){
  if(this.timer||this.flight||!this.pending.length||!navigator.onLine||this.pending[0].rack!==d.active)return
  this.timer=setTimeout(()=>{this.timer=null;this.flush().catch(()=>{})},ms)
 }
 async flush(){
  await this.restored
  if(this.flight)return this.flight
  clearTimeout(this.timer);this.timer=null
  this.flight=this.sendAll().then(()=>{this.failed=false;this.retry=1200}).catch(e=>{
   this.failed=true;this.retry=Math.min(15000,this.retry*2)
   if(['List changed','Scan rack again','Shift changed'].includes(e.message))sync()
   throw e
  }).finally(()=>{this.flight=null;this.paint();this.kick(this.failed?this.retry:65)})
  return this.flight
 }
 async sendAll(){
  while(this.pending.length){
   const rows=this.pending.slice(0,24),rack=rows[0].rack,sid=rows[0].shift
   if(!navigator.onLine||!current()||rack!==d.active||rows.some(x=>x.rack!==rack))throw Error('Scan rack again')
   const response=await sendPackages(rows.map(x=>x.id),rows.map(x=>x.digest),rack,sid)
   if(response.shift_id!==sid||sid!==shift||response.results?.length!==rows.length)throw Error('Shift changed')
   const reviews=[]
   rows.forEach((x,i)=>{
    const state=response.results[i]
    if(state==='found'&&!x.dismissed){
     reviews.push({...x,review:true})
     if(x.id!==pending)multiPending.add(x.id)
     if(x.state!=='found'){announceMatch(false);message('List updated · Recheck '+x.id+' in '+rack,true)}
    }
   })
   if(reviews.length){
    await this.store(reviews)
    if(shift!==sid){await this.remove(reviews);return}
   }
   await this.remove(rows.filter(x=>!this.rows.get(x.key)?.review))
   if(shift!==sid)return
   if(current()?.id===rack)current().total=response.rack_total
   updateCounts(response);pendingRows();render();this.paint()
  }
 }
 async reviewed(id){
  const entries=this.outstanding.filter(x=>x.id===id)
  for(const x of entries)x.dismissed=true
  if(this.flight&&entries.some(x=>x.review))await this.flight.catch(()=>{})
  await this.remove(entries.filter(x=>x.review))
  multiPending.delete(id);pendingRows()
  this.paint()
 }
 async beforeChange(target){
  await this.restored
  const item=this.outstanding[0]
  if(item&&!d.active&&target===item.rack)return true
  if(item&&item.rack!==d.active){message('Scan '+item.rack+' to finish syncing first.');return false}
  if(this.pending.length)message('Syncing packages before closing…')
  try{await this.flush()}catch{message('Bag still open · reconnect and retry.');return false}
  if(complete())await this.remove(this.outstanding.filter(x=>x.review))
  if(this.outstanding.length||multiPending.size){message('Review matches before closing the bag.');return false}
  return true
 }
}

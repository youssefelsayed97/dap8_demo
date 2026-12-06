
const url = "https://yaicibhruugjjcimzipr.supabase.co/functions/v1/super-responder";
const notice = document.getElementById("notice"), list = document.getElementById("list"), count = document.getElementById("count"), refresh = document.getElementById("refresh");
function el(tag, cls, value) { const e=document.createElement(tag); e.className=cls; e.textContent=value; return e; }
function date(value) { return value ? new Date(value).toLocaleString() : "Unknown"; }
function duration(row) {
 const minutes = Math.floor((Date.parse(row.fixed_at) - Date.parse(row.reported_at)) / 60000);
 if (!Number.isFinite(minutes) || minutes < 0) return "Unknown";
 const days = Math.floor(minutes / 1440);
 const hours = Math.floor((minutes % 1440) / 60);
 const mins = minutes % 60;
 return `${days}d ${hours}h ${mins}m`;
}
function card(row) {
 const item=el("article","item history-item", "");
 item.append(el("div","shelf",row.shelf_id),el("span","status history-status","Replaced"));
 const details=el("div","history-details","");
 for(const [label,name,time] of [["Reported by",row.reported_by,row.reported_at],["Fixed by",row.fixed_by,row.fixed_at]]) {
  const section=el("div","",""); section.append(el("strong","",label+": "+(name||"Unknown")),el("div","meta",date(time))); details.append(section);
 }
 item.append(details,el("div","meta","Repair duration: "+duration(row))); return item;
}
async function load() {
 refresh.disabled=true; list.replaceChildren(); notice.style.display="block"; notice.className="notice"; notice.textContent="Loading…";
 try {
 const r=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"history"})});
 const data=await r.json(); if(!r.ok) throw new Error(data.error||"Could not load history");
 const rows=Array.isArray(data.history)?data.history:[]; count.textContent=rows.length+" repairs";
 if(rows.length){notice.style.display="none"; rows.forEach(row=>list.append(card(row)));}else{notice.textContent="No completed repairs yet.";}
 }catch(e){count.textContent="Unavailable";notice.className="notice error";notice.textContent=e.message;}finally{refresh.disabled=false;}
}
refresh.addEventListener("click",load);
window.addEventListener("pageshow",event=>{if(event.persisted)load();});
load();

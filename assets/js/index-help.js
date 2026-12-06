
(() => {
    const overlay = document.getElementById("helpOverlay");
    const openButton = document.getElementById("openHelpBtn");
    const closeButton = document.getElementById("closeHelpBtn");
    const englishTab = document.getElementById("helpEnglishTab");
    const germanTab = document.getElementById("helpGermanTab");
    const englishPanel = document.getElementById("helpEnglishPanel");
    const germanPanel = document.getElementById("helpGermanPanel");

    const selectHelpLanguage = language => {
        const english = language === "en";
        englishTab.classList.toggle("active", english);
        germanTab.classList.toggle("active", !english);
        englishTab.setAttribute("aria-selected", String(english));
        germanTab.setAttribute("aria-selected", String(!english));
        englishPanel.classList.toggle("active", english);
        germanPanel.classList.toggle("active", !english);
        englishPanel.hidden = !english;
        germanPanel.hidden = english;
    };

    englishTab.addEventListener("click", () => selectHelpLanguage("en"));
    germanTab.addEventListener("click", () => selectHelpLanguage("de"));

    const closeHelp = () => {
        overlay.classList.remove("open");
        openButton.focus();
    };
    openButton.addEventListener("click", () => {
        selectHelpLanguage("en");
        overlay.classList.add("open");
        closeButton.focus();
    });
    closeButton.addEventListener("click", closeHelp);
    overlay.addEventListener("click", event => {
        if (event.target === overlay) closeHelp();
    });
    document.addEventListener("keydown", event => {
        if (event.key === "Escape" && overlay.classList.contains("open")) closeHelp();
    });
})();

const wmFeedback=document.getElementById('wmFeedback'), wmMic=document.getElementById('wmMic'), wmScan=document.getElementById('wmScan');
const wmNodes=['status','suggestion','error','scannerSection'].map(id=>document.getElementById(id));
const wmAnchors=wmNodes.map(node=>{const anchor=document.createComment('home position');node.before(anchor);return anchor;});
function wmMove(open){wmNodes.forEach((node,n)=>{if(open)wmFeedback.append(node);else wmAnchors[n].after(node);});document.getElementById('scannerSection').classList.toggle('wm-camera',open);}
new MutationObserver(()=>wmMove(aisleMapSection.style.display==='block')).observe(aisleMapSection,{attributes:true,attributeFilter:['style']});
wmMic.onclick=()=>{if(micButton.disabled){showError('Speech recognition is not supported on this browser.');return;}micButton.click();};
wmScan.onclick=()=>{if(!scanButton.disabled)scanButton.click();};
new MutationObserver(()=>{wmMic.classList.toggle('listening',micButton.classList.contains('listening'));wmMic.querySelector('.mic-label').textContent=micButton.classList.contains('listening')?'Listening…':'Speak';}).observe(micButton,{attributes:true,attributeFilter:['class']});
closeAisleMapBtn.addEventListener('click',()=>{if(scannerRunning||html5QrCode)stopScanner();if(listening&&recognition)recognition.stop();});

let damageRows=null, damageBusy=null, damageError=false;
const zoneNames=['A','B','C','D'];
function zoneCounts(rows){return Object.fromEntries(zoneNames.map(z=>[z,rows.filter(r=>String(r.shelf_id||'').toUpperCase().startsWith(z)).length]));}
function damageIcon(){const span=document.createElement('span');span.className='damage-icon';span.setAttribute('aria-hidden','true');span.innerHTML='<svg viewBox="0 0 24 24" width="100%" height="100%"><path d="M12 2 L23 22 H1 Z" fill="#ffdf00"/><path d="M12 8 V14" stroke="#111" stroke-width="2.5" stroke-linecap="round"/><circle cx="12" cy="18" r="1.3" fill="#111"/></svg>';return span;}
function paintDamage(){const rows=damageRows||[], counts=zoneCounts(rows), shelves=new Set(rows.map(r=>String(r.shelf_id||'').toUpperCase())), racks=new Set([...shelves].map(x=>x.split('-')[0]));
 document.querySelectorAll('#wmMap [data-rack],#wmDetail [data-shelf]').forEach(b=>{const damaged=b.dataset.rack?racks.has(b.dataset.rack):shelves.has(b.dataset.shelf);b.classList.toggle('damaged',damaged);b.querySelector('.damage-icon')?.remove();if(damaged)b.append(damageIcon());b.setAttribute('aria-label',(b.dataset.rack||b.dataset.shelf)+(damaged?' – Damaged QR code':''));});
 const counter=document.getElementById('wmCounter');counter.replaceChildren();const head=wmEl('wm-counter-head',counter);wmEl('',head).textContent='⚠ Damaged QR Codes · Pending';wmEl('',head,'strong').textContent=damageRows===null?'—':rows.length;const grid=wmEl('wm-zone-grid',counter);for(const z of zoneNames){const b=wmEl('',grid,'button');b.type='button';b.textContent='Zone '+z;const countEl=wmEl('',b,'strong');countEl.textContent=damageRows===null?'—':counts[z];countEl.style.color=damageRows===null?'#64748b':counts[z]===0?'#16a34a':'#dc2626';b.onclick=()=>{const map=document.getElementById('wmMap');const pair=[...map.querySelectorAll('.wmPair')].find(p=>p.dataset.zones.includes(z));if(pair)map.scrollLeft=pair.offsetLeft-map.offsetLeft;};}if(damageError||damageRows===null)wmEl('wm-counter-note',counter).textContent=damageError?'Could not refresh damage data. Displayed counts may be outdated.':'Loading damage data…';
}
async function refreshDamage(){if(damageBusy)return damageBusy;damageBusy=(async()=>{try{const data=await employeeApi({action:'list'});if(!Array.isArray(data.requests))throw Error('Invalid response');damageRows=data.requests;damageError=false;}catch(e){damageError=true;}finally{paintDamage();}})();try{await damageBusy;}finally{damageBusy=null;}return !damageError;}
const dashPanel=document.getElementById('dashboardPanel');let dashSequence=0;
async function refreshDashboard(){const seq=++dashSequence,status=document.getElementById('dashStatus');status.textContent='Loading…';try{const [ok,h]=await Promise.all([refreshDamage(),employeeApi({action:'history'})]);if(!ok||!Array.isArray(h.history))throw Error('Data unavailable');if(seq!==dashSequence)return;const rows=damageRows, fixed=h.history, durations=fixed.filter(r=>r.reported_at&&r.fixed_at).map(r=>Date.parse(r.fixed_at)-Date.parse(r.reported_at)).filter(v=>Number.isFinite(v)&&v>=0);const avg=durations.length?Math.round(durations.reduce((a,b)=>a+b,0)/durations.length/60000)+' min':'—';const stats=document.getElementById('dashStats');stats.replaceChildren();for(const [label,value,color] of [['Total Reports',rows.length+fixed.length,'#12304b'],['Pending',rows.length,'#dc2626'],['Fixed',fixed.length,'#16a34a'],['Average Repair Time',avg,'#12304b']]){const card=wmEl('dash-stat',stats);wmEl('',card).textContent=label;const n=wmEl('',card,'strong');n.textContent=value;n.style.color=color;}const bars=document.getElementById('dashBars');bars.replaceChildren();const counts=zoneCounts(rows),max=Math.max(1,...Object.values(counts));for(const z of zoneNames){const row=wmEl('dash-bar',bars);wmEl('',row).textContent='Zone '+z;const track=wmEl('dash-track',row);wmEl('dash-fill',track).style.width=(counts[z]/max*100)+'%';wmEl('',row,'strong').textContent=counts[z];}status.textContent='Updated '+new Date().toLocaleTimeString()+' · Available records';}catch(e){if(seq===dashSequence)status.textContent='Could not load statistics. Please refresh. Existing figures may be outdated.';}}
document.getElementById('openDashboard').onclick=()=>{dashPanel.hidden=false;refreshDashboard();};document.getElementById('dashClose').onclick=()=>{dashPanel.hidden=true;};document.getElementById('dashRefresh').onclick=refreshDashboard;
setInterval(()=>{if(document.hidden)return;if(!dashPanel.hidden)refreshDashboard();else if(aisleMapSection.style.display==='block')refreshDamage();},30000);
window.addEventListener('focus',()=>{if(!dashPanel.hidden)refreshDashboard();else if(aisleMapSection.style.display==='block')refreshDamage();});

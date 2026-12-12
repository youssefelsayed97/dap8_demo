
const DAMAGED_QR_FUNCTION_URL =
  "https://yaicibhruugjjcimzipr.supabase.co/functions/v1/super-responder";

const listEl = document.getElementById("requestList");
const noticeEl = document.getElementById("notice");
const countEl = document.getElementById("pendingCount");
const refreshBtn = document.getElementById("refreshBtn");

const qrModal = document.getElementById("qrModal");
const qrHolder = document.getElementById("qrHolder");
const qrTitle = document.getElementById("qrTitle");
const qrCaption = document.getElementById("qrCaption");

async function callFunction(payload) {
  const r = await fetch(DAMAGED_QR_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });

  const data = await r.json().catch(() => ({}));

  if (!r.ok) {
    if (r.status === 401) sessionStorage.removeItem("dap8_employee_session");
    throw new Error(data.error || "Request failed");
  }

  return data;
}

const repairLogin=document.getElementById("repairLogin");
const repairVideo=document.getElementById("repairLoginVideo");
const repairStatus=document.getElementById("repairLoginStatus");
let repairScan=null, repairBusy=false;
function stopRepairScan(){const state=repairScan;repairScan=null;state?.controls?.stop();repairVideo.srcObject?.getTracks().forEach(t=>t.stop());repairVideo.srcObject=null;}
async function openRepairLogin(){
 if(repairBusy || repairScan)return;
 if(!repairLogin.open)repairLogin.showModal();
 repairStatus.textContent="Starting camera...";
 const state={controls:null,captured:false};repairScan=state;
 try{
 const {BrowserMultiFormatReader}=await import("https://cdn.jsdelivr.net/npm/@zxing/browser@0.1.5/+esm");
 if(repairScan!==state)return;
 const reader=new BrowserMultiFormatReader();
 const controls=await reader.decodeFromVideoDevice(undefined,repairVideo,async(result,error,control)=>{
 if(!result || repairScan!==state || state.captured)return;
 state.captured=true;state.controls=control;repairBusy=true;stopRepairScan();
 try{const data=await callFunction({action:"login",employee_id:result.getText().trim()});sessionStorage.setItem("dap8_employee_session",data.session_token);repairLogin.close();showNotice("✓ Successfully signed in! Press the repair button again to confirm.","success");}
 catch(e){repairStatus.textContent=e.message;}finally{repairBusy=false;}
 });
 if(repairScan!==state){controls.stop();return;}state.controls=controls;repairStatus.textContent="Point the camera at your Employee ID barcode.";
 }catch(e){if(repairScan===state){stopRepairScan();repairStatus.textContent=e.message;}}
}
document.getElementById("repairLoginRetry").onclick=openRepairLogin;
document.getElementById("repairLoginCancel").onclick=()=>{if(!repairBusy){stopRepairScan();repairLogin.close();}};
repairLogin.addEventListener("cancel",e=>{e.preventDefault();if(!repairBusy){stopRepairScan();repairLogin.close();}});
function showNotice(message, type = "") {
  noticeEl.textContent = message;
  noticeEl.className = "notice" + (type ? " " + type : "");
  noticeEl.style.display = "block";
}

let repairUpdateBusy=false;
let activePrintRow=null;
function showQRCode(row) {
  if (!row.qr_id) {
    showNotice(
      "No QR ID is saved for shelf " + row.shelf_id,
      "error"
    );
    return;
  }

  if (typeof QRCode === "undefined") {
    showNotice("QR generator library could not load. Check your internet connection.", "error");
    return;
  }

  qrHolder.replaceChildren();

  qrTitle.textContent = "Shelf " + row.shelf_id;
  qrCaption.textContent = "QR ID: " + row.qr_id;

  new QRCode(qrHolder, {
    text: String(row.qr_id),
    width: 220,
    height: 220,
    colorDark: "#000000",
    colorLight: "#ffffff",
    correctLevel: QRCode.CorrectLevel.H
  });

  activePrintRow=row;
  qrModal.classList.add("open");
}

function closeQRCode() {
  qrModal.classList.remove("open");
  qrHolder.replaceChildren();
}

document.getElementById("downloadQr").addEventListener("click",()=>{const canvas=qrHolder.querySelector("canvas");const img=qrHolder.querySelector("img");if(!canvas&&!img)return;const source=canvas||img;const output=document.createElement("canvas");output.width=source.width+32;output.height=source.height+32;const ctx=output.getContext("2d");ctx.fillStyle="#fff";ctx.fillRect(0,0,output.width,output.height);ctx.drawImage(source,16,16);const a=document.createElement("a");a.download=qrTitle.textContent.replace(/[^a-zA-Z0-9-]+/g,"_")+".png";a.href=output.toDataURL("image/png");a.click();});
document.getElementById("printQr").addEventListener("click",()=>{if(activePrintRow)window.dap8PrintSingle(activePrintRow);});
document.getElementById("closeQr").addEventListener("click", closeQRCode);

qrModal.addEventListener("click", (event) => {
  if (event.target === qrModal) closeQRCode();
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeQRCode();
});

function makeRequestCard(row) {
  const card = document.createElement("article");
  card.className = "item";

  const info = document.createElement("div");

  const shelf = document.createElement("div");
  shelf.className = "shelf";
  shelf.textContent = row.shelf_id;

  const meta = document.createElement("div");
  meta.className = "meta";

  const date = row.reported_at
    ? new Date(row.reported_at).toLocaleString()
    : "";

  meta.textContent = "Reported: " + date;

  const status = document.createElement("span");
  status.className = "status";
  status.textContent = row.status || "Pending";

  const reporter = document.createElement("div");
  reporter.className = "meta";
  reporter.textContent = "Reported by: " + (row.reported_by || "Unknown");

  info.append(shelf, meta, reporter, status);

  const actions = document.createElement("div");
  actions.className = "actions";

  // Show QR Code button
  const showBtn = document.createElement("button");
  showBtn.className = "btn show-qr";
  showBtn.type = "button";
  showBtn.textContent = "▦ Show QR Code";

  showBtn.addEventListener("click", () => {
    showQRCode(row);
  });

  // Remove from Damaged List button
  const removeBtn = document.createElement("button");
  removeBtn.className = "btn remove";
  removeBtn.type = "button";
  removeBtn.textContent = "✓ Mark as Fixed";

  removeBtn.addEventListener("click", async () => {
    if(repairUpdateBusy)return;
    const token = sessionStorage.getItem("dap8_employee_session");
    if (!token) {
      openRepairLogin();
      return;
    }
    if (!confirm(
      "Mark " + row.shelf_id +
      " as repaired and remove it from the damaged list?"
    )) return;

    repairUpdateBusy=true;
    window.dap8BulkRepairLock?.(true);
    refreshBtn.disabled=true;
    removeBtn.disabled = true;
    removeBtn.textContent = "Updating…";

    try {
      await callFunction({
        action: "resolve",
        id: row.id,
        session_token: token
      });

      await loadRequests();
    } catch (e) {
      removeBtn.disabled = false;
      removeBtn.textContent = "✓ Mark as Fixed";
      showNotice(e.message, "error");
      if(!sessionStorage.getItem("dap8_employee_session")) openRepairLogin();
    } finally {
      repairUpdateBusy=false;
      window.dap8BulkRepairLock?.(false);
      refreshBtn.disabled=false;
    }
  });

  actions.append(showBtn, removeBtn);
  card.append(info, actions);

  window.dap8BulkAttach?.(card,row);
  return card;
}

async function loadRequests() {
  refreshBtn.disabled = true;
  refreshBtn.textContent = "Loading…";

  window.dap8BulkReset?.();
  listEl.replaceChildren();
  showNotice("Loading requests…");

  try {
    const data = await callFunction({ action: "list" });
    const rows = Array.isArray(data.requests) ? data.requests : [];

    countEl.textContent =
      rows.length + " active request" + (rows.length === 1 ? "" : "s");

    if (!rows.length) {
      showNotice(
        "No damaged QR stickers.",
        "success"
      );
    } else {
      noticeEl.style.display = "none";
      rows.forEach(row => {
        listEl.appendChild(makeRequestCard(row));
      });
    }

    document.getElementById("lastUpdated").textContent =
      "Updated " + new Date().toLocaleTimeString();

  } catch (e) {
    countEl.textContent = "Unavailable";
    showNotice("Could not load the list: " + e.message, "error");

  } finally {
    refreshBtn.disabled = false;
    refreshBtn.textContent = "↻ Refresh list";
  }
}

async function resolveSelectedRepairs(){
  if(repairUpdateBusy)return;
  const rows=(window.dap8SelectedRows?.()||[]).filter(row=>row.id!=null);
  if(!rows.length)return;
  const token=sessionStorage.getItem("dap8_employee_session");
  if(!token){openRepairLogin();return;}
  if(!confirm("Confirm that all "+rows.length+" selected stickers have been physically replaced and verified. Mark them as fixed?"))return;
  repairUpdateBusy=true;
  window.dap8BulkRepairLock?.(true);
  refreshBtn.disabled=true;
  listEl.querySelectorAll(".remove").forEach(button=>button.disabled=true);
  let fixed=0;
  const failed=[];
  try{
    for(const row of rows){
      try{
        await callFunction({action:"resolve",id:row.id,session_token:token});
        fixed++;
      }catch(e){
        failed.push(row.shelf_id+": "+e.message);
        if(!sessionStorage.getItem("dap8_employee_session"))break;
      }
    }
    await loadRequests();
    const remaining=rows.length-fixed;
    const refreshFailed=countEl.textContent==="Unavailable";
    const summary=fixed+" of "+rows.length+" selected stickers marked as fixed."+
      (remaining?" "+remaining+" not confirmed fixed. Refresh and check before retrying.":"")+
      (failed.length?" First error: "+failed[0]:"")+
      (refreshFailed?" List refresh failed; refresh manually.":"");
    showNotice(summary,remaining||refreshFailed?"error":"success");
  }finally{
    repairUpdateBusy=false;
    window.dap8BulkRepairLock?.(false);
    refreshBtn.disabled=false;
    listEl.querySelectorAll(".remove").forEach(button=>button.disabled=false);
  }
  if(!sessionStorage.getItem("dap8_employee_session"))openRepairLogin();
}
document.getElementById("bulkFix")?.addEventListener("click",resolveSelectedRepairs);
refreshBtn.addEventListener("click",()=>{if(!repairUpdateBusy)loadRequests();});

loadRequests();

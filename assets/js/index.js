

// ========================================
// 1. ELEMENTS
// ========================================

const micButton = document.getElementById("micButton");
const languageSelect = document.getElementById("language");
document.querySelectorAll('[data-voice]').forEach(button => button.addEventListener('click', () => {
    languageSelect.value = button.dataset.voice;
    document.querySelectorAll('[data-voice]').forEach(item => item.setAttribute('aria-pressed', String(item.dataset.voice === languageSelect.value)));
}));
const locationInput = document.getElementById("locationInput");
const generateBtn = document.getElementById("generateBtn");

const statusBox = document.getElementById("status");
const errorBox = document.getElementById("error");
const suggestionBox = document.getElementById("suggestion");

const resultBox = document.getElementById("result");
const qrContainer = document.getElementById("qrcode");
const resourceId = document.getElementById("resourceId");

// Public website calls this Edge Function. Keep the Supabase service-role key
// ONLY in the Edge Function environment; never put it in this HTML file.
const DAMAGED_QR_FUNCTION_URL = "https://yaicibhruugjjcimzipr.supabase.co/functions/v1/super-responder";
let currentQrShelfId = null;
let currentQrUuid = null;
const requestDamagedQrBtn = document.getElementById("requestDamagedQrBtn");
const damagedRequestMessage = document.getElementById("damagedRequestMessage");


const employeeUI = Object.fromEntries(["Status","Time","Scan","Logout","Camera","Cancel","Message"].map(k => [k, document.getElementById("employee"+k)]));
let employeeSession = null;
let employeeScanner = null;
let employeeBusy = false;
const employeeStorageKey = "dap8_employee_session";
async function employeeApi(payload) {
    const response = await fetch(DAMAGED_QR_FUNCTION_URL, {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(payload)});
    const data = await response.json().catch(()=>({}));
    if (!response.ok) { const error = new Error(data.error || "Request failed"); error.status = response.status; throw error; }
    return data;
}
function setEmployeeSession(session) {
    employeeSession = session;
    try { if(session) sessionStorage.setItem(employeeStorageKey, session.session_token); else sessionStorage.removeItem(employeeStorageKey); } catch {}
    updateEmployeeUI();
}
function updateEmployeeUI() {
    let remaining = employeeSession ? Math.ceil((Date.parse(employeeSession.expires_at)-Date.now())/1000) : 0;
    if(employeeSession && !(remaining > 0)) { setEmployeeSession(null); employeeUI.Message.textContent="Session expired. Scan your Employee ID again."; return; }
    employeeUI.Status.textContent = employeeSession ? "Employee: " + employeeSession.employee_name : "Employee: Not signed in";
    employeeUI.Time.textContent = employeeSession ? "Session remaining: " + [Math.floor(remaining/3600), Math.floor(remaining/60)%60, remaining%60].map(n=>String(n).padStart(2,"0")).join(":") : "";
    employeeUI.Scan.hidden = !!employeeSession;
    employeeUI.Logout.hidden = !employeeSession;
}
async function stopEmployeeScanner() {
    const scanner = employeeScanner;
    employeeScanner = null;
    if (scanner?.controls) scanner.controls.stop();
    const video = document.getElementById("employeeVideo");
    if (video.srcObject) {
        video.srcObject.getTracks().forEach(track => track.stop());
        video.srcObject = null;
    }
    employeeUI.Camera.hidden = true;
    employeeUI.Scan.disabled = false;
    scanButton.disabled = false;
}

async function startEmployeeScanner() {
    if (employeeBusy || employeeScanner || employeeSession) return;
    if (voiceRun) {
        cancelVoiceSearch();
        employeeUI.Message.textContent = "Microphone is closing. Tap Try again when it has stopped.";
        return;
    }
    employeeBusy = true;
    employeeUI.Scan.disabled = true;
    employeeUI.Cancel.disabled = true;
    employeeUI.Message.textContent = "Starting camera...";
    let state;
    try {
        await stopScanner();
        scanButton.disabled = true;
        employeeUI.Camera.hidden = false;
        const { BrowserMultiFormatReader } = await import("https://cdn.jsdelivr.net/npm/@zxing/browser@0.1.5/+esm");
        const reader = new BrowserMultiFormatReader();
        state = { reader, controls: null, captured: false };
        employeeScanner = state;
        const video = document.getElementById("employeeVideo");
        state.controls = await reader.decodeFromVideoDevice(undefined, video, async (result, error, controls) => {
            if (!result || state.captured || employeeScanner !== state) return;
            state.captured = true;
            state.controls = controls;
            employeeBusy = true;
            try {
                await stopEmployeeScanner();
                employeeUI.Scan.disabled = true;
                const data = await employeeApi({action:"login", employee_id:result.getText().trim()});
                setEmployeeSession(data);
                employeeUI.Message.textContent = "Signed in successfully.";
                closeInlineLogin();
                if(damagedRequestMessage.textContent.includes("Please scan")) {
                    damagedRequestMessage.className = "success";
                    damagedRequestMessage.style.display = "block";
                    damagedRequestMessage.textContent = "✓ Successfully signed in! You can now continue with your action.";
                }
            } catch (error) {
                employeeUI.Message.textContent = error.message;
            } finally {
                employeeBusy = false;
                employeeUI.Scan.disabled = false;
            }
        });
        if (employeeScanner === state) {
            employeeUI.Message.textContent = "Point the camera at your Employee ID barcode.";
        } else {
            state.controls.stop();
        }
    } catch (error) {
        employeeUI.Message.textContent = String(error.message || error);
        try { await stopEmployeeScanner(); } catch {}
    } finally {
        if (!state?.captured) employeeBusy = false;
        employeeUI.Cancel.disabled = false;
    }
}
const loginDialog=document.getElementById("employeeLoginDialog");
const loginContent=document.getElementById("employeeLoginContent");
function openInlineLogin(){
    if(employeeSession || employeeBusy) return;
    loginContent.append(employeeUI.Camera,employeeUI.Message);
    if(!loginDialog.open) loginDialog.showModal();
    startEmployeeScanner();
}
function closeInlineLogin(){
    if(loginDialog.open) loginDialog.close();
    document.getElementById("employeePanel").append(employeeUI.Camera,employeeUI.Message);
}
document.getElementById("employeeLoginRetry").onclick=startEmployeeScanner;
document.getElementById("employeeLoginClose").onclick=async()=>{if(employeeBusy)return;await stopEmployeeScanner();closeInlineLogin();};
loginDialog.addEventListener("cancel",async e=>{e.preventDefault();if(!employeeBusy){await stopEmployeeScanner();closeInlineLogin();}});
employeeUI.Scan.addEventListener("click", openInlineLogin);
employeeUI.Cancel.addEventListener("click", async()=>{try {await stopEmployeeScanner(); employeeUI.Message.textContent="Camera stopped.";} catch(error){employeeUI.Message.textContent=String(error);}});
employeeUI.Logout.addEventListener("click", async()=>{
    if(!employeeSession || employeeBusy) return;
    employeeBusy = true; employeeUI.Logout.disabled = true;
    try { await employeeApi({action:"logout",session_token:employeeSession.session_token}); setEmployeeSession(null); employeeUI.Message.textContent="Logged out."; }
    catch(error){employeeUI.Message.textContent="Logout failed. Try again. "+error.message;}
    finally {employeeBusy=false;employeeUI.Logout.disabled=false;}
});
async function restoreEmployeeSession(){
    let token; try {token=sessionStorage.getItem(employeeStorageKey);} catch {}
    if(!token) return;
    employeeBusy=true; employeeUI.Scan.disabled=true;
    try {const data=await employeeApi({action:"validate_session",session_token:token});setEmployeeSession({...data,session_token:token});}
    catch(error){if(error.status===401) setEmployeeSession(null); employeeUI.Message.textContent=error.message;}
    finally{employeeBusy=false;employeeUI.Scan.disabled=false;}
}
setInterval(updateEmployeeUI,1000);
restoreEmployeeSession();

let qrActionBusy = false;
let qrStatusSequence = 0;
function pendingQr(shelf) {
    return (damageRows || []).find(r => String(r.shelf_id).toUpperCase() === shelf && r.status !== 'Replaced');
}
async function updateQrAction() {
    const seq = ++qrStatusSequence, shelf = currentQrShelfId;
    requestDamagedQrBtn.disabled = true;
    requestDamagedQrBtn.classList.remove('is-fixed-action');
    requestDamagedQrBtn.textContent = 'Checking status…';
    await refreshDamage();
    if (seq !== qrStatusSequence || shelf !== currentQrShelfId) return;
    requestDamagedQrBtn.textContent = damageError ? 'Retry status check' : pendingQr(shelf) ? '✓ Mark as Fixed' : '⚠️ Report as Damaged';
    requestDamagedQrBtn.classList.toggle('is-fixed-action', !damageError && !!pendingQr(shelf));
    requestDamagedQrBtn.disabled = qrActionBusy;
}
requestDamagedQrBtn.addEventListener('click', async () => {
    if (qrActionBusy || !currentQrShelfId || !currentQrUuid) return;
    if (damageError) { await updateQrAction(); return; }
    updateEmployeeUI();
    if (!employeeSession || employeeBusy) {
        damagedRequestMessage.className = 'failure';
        damagedRequestMessage.style.display = 'block';
        damagedRequestMessage.textContent = 'Please scan your Employee ID first.';
        openInlineLogin(); return;
    }
    const shelf = currentQrShelfId, uuid = currentQrUuid, token = employeeSession.session_token;
    const existing = pendingQr(shelf);
    if (existing && !confirm('Confirm that the physical QR label for '+shelf+' has been replaced and verified.')) return;
    qrActionBusy = true; requestDamagedQrBtn.disabled = true;
    requestDamagedQrBtn.textContent = 'Saving…';
    try {
        await refreshDamage();
        if (damageError) throw Error('Could not verify current status. Please retry.');
        const latest = pendingQr(shelf);
        if (Boolean(latest) !== Boolean(existing) || (latest && latest.id !== existing.id)) throw Error('Status changed. Please review and try again.');
        await employeeApi(existing ? {action:'resolve',id:existing.id,session_token:token} : {action:'report',shelf_id:shelf,qr_id:String(uuid),session_token:token});
        if (currentQrShelfId === shelf) {
            damagedRequestMessage.className = 'success';
            damagedRequestMessage.textContent = existing ? '✓ Marked as fixed.' : '✓ Damage report saved.';
            damagedRequestMessage.style.display = 'block';
        }
    } catch(error) {
        if(error.status===401 && employeeSession?.session_token===token) setEmployeeSession(null);
        if(currentQrShelfId===shelf){damagedRequestMessage.className='failure';damagedRequestMessage.textContent=error.message;damagedRequestMessage.style.display='block';if(!employeeSession)openInlineLogin();}
    } finally { qrActionBusy=false; await updateQrAction(); }
});

const locationsGrid = document.getElementById("locationsGrid");
const gridTitle = document.getElementById("gridTitle");
const gridContent = document.getElementById("gridContent");

const scanButton = document.getElementById("scanButton");
const stopScanButton = document.getElementById("stopScanButton");
const scannerSection = document.getElementById("scannerSection");
const scanMessage = document.getElementById("scanMessage");
const backToLocationsBtn = document.getElementById("backToLocationsBtn");

// NEW: Return-to-aisle button
const backToAisleBtn = document.getElementById("backToAisleBtn");
const openAisleMapBtn = document.getElementById("openAisleMapBtn");
const closeAisleMapBtn = document.getElementById("closeAisleMapBtn");
const aisleMapSection = document.getElementById("aisleMapSection");
const aisleMapGrid = document.getElementById("aisleMapGrid");

let searchOrigin="manual", voiceSuggestionClick=false;
function setSearchOrigin(origin){
 searchOrigin=origin;
 const voice=origin==="voice";
 const label=voice?"Speak Again":origin==="scan"?"Scan Again":"Scan QR";
 document.querySelectorAll(".repeat-location-search").forEach(b=>{
  b.querySelector("span").textContent=label;
  b.querySelector(".repeat-mic").toggleAttribute("hidden", !voice);
  b.querySelector(".repeat-scan").toggleAttribute("hidden", voice);
 });
}
function repeatLocationSearch(){
 const voice=searchOrigin==="voice";
 if(employeeBusy||employeeScanner||qrActionBusy)return;
 if(voice){startVoiceSearch(true);return;}
 if(scanButton.disabled||scannerRunning)return;
 resultBox.style.display="none";
 locationsGrid.style.display="none";
 suggestionBox.style.display="none";
 scanButton.click();
}
document.querySelectorAll(".repeat-location-search").forEach(b=>b.addEventListener("click",repeatLocationSearch));
let recognition = null;
let listening = false;
let voiceRun = null;
let voiceAttempt = 0;
let html5QrCode = null;
let scannerRunning = false;

// Remember which selection screen should be restored by the Back button.
let previousGridType = null;
let previousAisle = null;
let previousScannedLocation = null;

// NEW: Remember the aisle of the scanned location
let scannedAisle = null;


// ========================================
// 2. CHECK DATABASE
// ========================================

if (typeof LOCATIONS_DATA === "undefined") {
    showError("Location database could not be loaded. Please refresh the page.");
}


// ========================================
// 3. SPEECH RECOGNITION
// ========================================

const SpeechRecognition =
    window.SpeechRecognition ||
    window.webkitSpeechRecognition;

if (!SpeechRecognition) {
    micButton.disabled = true;
    showError("Speech recognition is not supported in this browser. Try another browser.");
}


// ========================================
// 4. NUMBER DICTIONARIES
// ========================================

const englishNumbers = {
    zero: 0, oh: 0,
    one: 1, two: 2, three: 3, four: 4, five: 5,
    six: 6, seven: 7, eight: 8, nine: 9,
    ten: 10, eleven: 11, twelve: 12, thirteen: 13,
    fourteen: 14, fifteen: 15, sixteen: 16,
    seventeen: 17, eighteen: 18, nineteen: 19,
    twenty: 20, thirty: 30, forty: 40, fifty: 50,
    sixty: 60, seventy: 70, eighty: 80, ninety: 90,
    hundred: 100
};

const germanNumbers = {
    null: 0,
    eins: 1, ein: 1, eine: 1, einen: 1,
    zwei: 2, zwo: 2, drei: 3, vier: 4,
    fünf: 5, funf: 5, sechs: 6, sieben: 7,
    acht: 8, neun: 9,
    zehn: 10, elf: 11, zwölf: 12, zwolf: 12,
    dreizehn: 13, vierzehn: 14,
    fünfzehn: 15, funfzehn: 15,
    sechzehn: 16, siebzehn: 17,
    achtzehn: 18, neunzehn: 19,
    zwanzig: 20, dreißig: 30, dreissig: 30,
    vierzig: 40, fünfzig: 50, funfzig: 50,
    sechzig: 60, siebzig: 70, achtzig: 80,
    neunzig: 90, hundert: 100
};


// ========================================
// 5. LETTER DICTIONARY
// ========================================

const letterDictionary = {
    "ay": "A",
    "bee": "B", "be": "B",
    "cee": "C", "see": "C",
    "dee": "D",
    "ee": "E",
    "ef": "F", "eff": "F",
    "gee": "G",
    "aitch": "H", "ait": "H",
    "eye": "I",
    "jay": "J",
    "kay": "K",
    "el": "L", "ell": "L",
    "em": "M", "en": "N",
    "oh": "O",
    "pee": "P",
    "cue": "Q", "queue": "Q",
    "ar": "R", "ess": "S",
    "tee": "T", "you": "U",
    "vee": "V", "doubleyou": "W",
    "ex": "X", "why": "Y",
    "zee": "Z", "zed": "Z",

    "ah": "A", "beh": "B",
    "tse": "C", "deh": "D",
    "eh": "E", "effe": "F",
    "geh": "G", "ha": "H",
    "ih": "I", "jott": "J",
    "kah": "K", "emm": "M",
    "enn": "N", "peh": "P",
    "kuh": "Q", "err": "R",
    "teh": "T", "uh": "U",
    "fau": "V", "weh": "W",
    "iks": "X", "ypsilon": "Y",
    "zett": "Z"
};


// ========================================
// 6. GERMAN COMPOUND NUMBERS
// ========================================

function parseGermanCompound(word) {
    word = word.toLowerCase();

    if (germanNumbers[word] !== undefined) {
        return germanNumbers[word];
    }

    const match = word.match(
        /^(ein|eins|zwei|drei|vier|fünf|funf|sechs|sieben|acht|neun)und(zwanzig|dreißig|dreissig|vierzig|fünfzig|funfzig|sechzig|siebzig|achtzig|neunzig)$/
    );

    if (!match) return null;

    let unit = match[1];
    let tens = match[2];

    if (unit === "ein" || unit === "eins") {
        unit = 1;
    } else {
        unit = germanNumbers[unit];
    }

    return unit + germanNumbers[tens];
}


// ========================================
// 7. ENGLISH NUMBER PARSER
// ========================================

function parseEnglishNumber(tokens, index) {
    let first = tokens[index];

    if (englishNumbers[first] === undefined) return null;

    let value = englishNumbers[first];
    let consumed = 1;

    if (value >= 20 && value < 100) {
        if (
            tokens[index + 1] &&
            englishNumbers[tokens[index + 1]] >= 1 &&
            englishNumbers[tokens[index + 1]] <= 9
        ) {
            value += englishNumbers[tokens[index + 1]];
            consumed++;
        }
    }

    if (value === 1 && tokens[index + 1] === "hundred") {
        value = 100;
        consumed++;

        if (
            tokens[index + 2] === "and" &&
            englishNumbers[tokens[index + 3]] !== undefined
        ) {
            value += englishNumbers[tokens[index + 3]];
            consumed += 2;
        }
    }

    return { value, consumed };
}


// ========================================
// 8. GERMAN NUMBER PARSER
// ========================================

function parseGermanNumber(tokens, index) {
    const first = tokens[index];

    let value = parseGermanCompound(first);

    if (value !== null) {
        return { value, consumed: 1 };
    }

    value = germanNumbers[first];

    if (value === undefined) return null;

    let consumed = 1;

    if (value === 1 && tokens[index + 1] === "hundert") {
        value = 100;
        consumed++;
    }

    if (
        value >= 1 &&
        value <= 9 &&
        tokens[index + 1] === "und" &&
        germanNumbers[tokens[index + 2]] >= 20
    ) {
        value += germanNumbers[tokens[index + 2]];
        consumed += 2;
    }

    return { value, consumed };
}


// ========================================
// 9. NORMALIZE SPEECH
// ========================================

function normalizeSpokenCode(text, language) {
    text = text.toLowerCase();

    text = text.replace(/[-\u2010-\u2015\u2212]/g, " dash ");

    const dashWords = [
        "dash", "hyphen", "minus", "strich", "bindestrich"
    ];

    for (const word of dashWords) {
        const regex = new RegExp("\\b" + word + "\\b", "g");
        text = text.replace(regex, " dash ");
    }

    text = text.replace(/[.,!?;:]/g, " ");
    text = text.replace(/\s+/g, " ").trim();

    let tokens = text.split(" ");
    let output = [];

    for (let i = 0; i < tokens.length; i++) {
        let token = tokens[i];

        if (!token) continue;

        if (token === "dash") {
            output.push("-");
            continue;
        }

        if (/^\d+$/.test(token)) {
            output.push(token);
            continue;
        }

        if (language === "de-DE") {
            let germanResult = parseGermanNumber(tokens, i);

            if (germanResult) {
                output.push(String(germanResult.value));
                i += germanResult.consumed - 1;
                continue;
            }
        }

        if (language === "en-US") {
            let englishResult = parseEnglishNumber(tokens, i);

            if (englishResult) {
                output.push(String(englishResult.value));
                i += englishResult.consumed - 1;
                continue;
            }
        }

        let singleDigit = null;

        if (language === "en-US") {
            if (
                englishNumbers[token] !== undefined &&
                englishNumbers[token] <= 9
            ) {
                singleDigit = englishNumbers[token];
            }
        } else {
            if (
                germanNumbers[token] !== undefined &&
                germanNumbers[token] <= 9
            ) {
                singleDigit = germanNumbers[token];
            }
        }

        if (singleDigit !== null) {
            let digits = String(singleDigit);

            while (i + 1 < tokens.length) {
                let nextToken = tokens[i + 1];
                let nextDigit = null;

                if (language === "en-US") {
                    if (
                        englishNumbers[nextToken] !== undefined &&
                        englishNumbers[nextToken] <= 9
                    ) {
                        nextDigit = englishNumbers[nextToken];
                    }
                } else {
                    if (
                        germanNumbers[nextToken] !== undefined &&
                        germanNumbers[nextToken] <= 9
                    ) {
                        nextDigit = germanNumbers[nextToken];
                    }
                }

                if (nextDigit === null) break;

                digits += String(nextDigit);
                i++;
            }

            output.push(digits);
            continue;
        }

        if (letterDictionary[token]) {
            output.push(letterDictionary[token]);
            continue;
        }

        if (/^[a-z]$/i.test(token)) {
            output.push(token.toUpperCase());
            continue;
        }

        output.push(token.toUpperCase());
    }

    return output.join("").toUpperCase();
}


// ========================================
// 10. LEVENSHTEIN DISTANCE
// ========================================

function levenshtein(a, b) {
    const matrix = [];

    for (let i = 0; i <= b.length; i++) {
        matrix[i] = [i];
    }

    for (let j = 0; j <= a.length; j++) {
        matrix[0][j] = j;
    }

    for (let i = 1; i <= b.length; i++) {
        for (let j = 1; j <= a.length; j++) {
            if (b.charAt(i - 1) === a.charAt(j - 1)) {
                matrix[i][j] = matrix[i - 1][j - 1];
            } else {
                matrix[i][j] = Math.min(
                    matrix[i - 1][j - 1] + 1,
                    matrix[i][j - 1] + 1,
                    matrix[i - 1][j] + 1
                );
            }
        }
    }

    return matrix[b.length][a.length];
}


// ========================================
// 11. FIND DATABASE MATCHES
// ========================================

function findBestMatches(spokenCode) {
    if (typeof LOCATIONS_DATA === "undefined") return [];

    const codes = Object.keys(LOCATIONS_DATA);

    const clean = value =>
        value.toUpperCase().replace(/[^A-Z0-9]/g, "");

    const target = clean(spokenCode);

    if (!target) return [];

    let matches = codes.map(code => ({
        code,
        distance: levenshtein(target, clean(code))
    }));

    matches.sort((a, b) => a.distance - b.distance);

    return matches.slice(0, 5);
}


// ========================================
// 12. DISPLAY MESSAGES
// ========================================

function showError(message) {
    errorBox.textContent = message;
    errorBox.style.display = "block";
}

function hideError() {
    errorBox.style.display = "none";
}

function showStatus(message) {
    statusBox.textContent = message;
    statusBox.style.display = "block";
}

function hideStatus() {
    statusBox.style.display = "none";
}


// ========================================
// 13. LOCATION GRID
// ========================================

const LEVELS = ["4", "3", "2", "1"];

const LETTERS = [
    "A", "B", "C", "D",
    "E", "G", "H", "J"
];

function getAisleChildren(aisle) {
    if (typeof LOCATIONS_DATA === "undefined") {
        return { standard: [], special: [] };
    }

    const escaped = aisle.replace(
        /[.*+?^${}()|[\\]\\\\]/g,
        "\\\\$&"
    );

    const standardPattern = new RegExp(
        "^" + escaped + "-([1-4])([A-Z])$"
    );

    const specialPattern = new RegExp(
        "^" + escaped + "-([A-Z])$"
    );

    const codes = Object.keys(LOCATIONS_DATA);

    const standard = codes.filter(code => {
        const match = code.match(standardPattern);

        return (
            match &&
            LETTERS.includes(match[2]) &&
            LEVELS.includes(match[1])
        );
    });

    const special = codes.filter(code => {
        return (
            specialPattern.test(code) &&
            !standardPattern.test(code)
        );
    });

    return { standard, special };
}


// ========================================
// 13.5. DYNAMIC AISLE MAP
// ========================================

function getAvailableAisles() {
    if (typeof LOCATIONS_DATA === "undefined") return [];

    const aisles = new Set();
    Object.keys(LOCATIONS_DATA).forEach(code => {
        // Standard shelf codes, e.g. A10-3B
        let match = code.match(/^(.+)-[1-4][A-Z]$/);
        // Special location codes, e.g. A10-B
        if (!match) match = code.match(/^(.+)-[A-Z]$/);
        if (match) aisles.add(match[1]);
    });

    return [...aisles].sort((a, b) =>
        a.localeCompare(b, undefined, { numeric: true })
    );
}

let wmSelected = '';
function wmEl(cls,parent,tag='div'){const e=document.createElement(tag);e.className=cls;parent.append(e);return e;}
function showAisleMap(query='') {
 if(typeof LOCATIONS_DATA==='undefined'){showError('Location data unavailable.');return false;}
 if(typeof query!=='string')query='';
 const racks=new Set(Object.keys(LOCATIONS_DATA).map(k=>k.match(/^([ABCD]\d+)-[1-4][ABCDEGHJ]$/)).filter(Boolean).map(m=>m[1]));
 const match=query.match(/^([ABCD]\d+)(?:-([1-4][ABCDEGHJ]))?$/);
 if(query&&(!match||!racks.has(match[1])||(match[2]&&!LOCATIONS_DATA[query])))return false;
 document.getElementById('mapRepeatSearch').hidden=true;aisleMapGrid.replaceChildren();const map=wmEl('',aisleMapGrid);map.id='wmMap';const detail=wmEl('',aisleMapGrid);detail.id='wmDetail';detail.textContent='Select a rack to view its shelves.';
 function select(rack,target=''){
 document.getElementById('mapRepeatSearch').hidden=false;
 wmSelected=target||rack;locationInput.value=wmSelected;
 map.querySelectorAll('.wmRack').forEach(b=>b.classList.toggle('active',b.dataset.rack===rack));
 detail.replaceChildren();wmEl('',detail,'h3').textContent='You are at '+rack;
 const wrap=wmEl('shelf-scroll',detail),grid=wmEl('shelf-grid',wrap);let letters=[...'ABCDEGHJ'];if(Number(rack.slice(1))%2)letters.reverse();
 for(const l of letters){const h=wmEl('column-label',grid);if([4,3,2,1].some(n=>LOCATIONS_DATA[rack+'-'+n+l]))h.textContent=l;else h.classList.add('empty-label');}
 for(const n of [4,3,2,1])for(const l of letters){const code=rack+'-'+n+l;const exists=!!LOCATIONS_DATA[code];const cell=wmEl('shelf-cell',grid,exists?'button':'div');if(exists){cell.type='button';cell.textContent=code;cell.dataset.shelf=code;cell.classList.add('occupied');if(code===target)cell.classList.add('target');cell.onclick=()=>{wmSelected=code;locationInput.value=code;previousGridType='warehouse';previousAisle=rack;map.querySelectorAll('.target').forEach(e=>e.classList.remove('target'));grid.querySelectorAll('.target').forEach(e=>e.classList.remove('target'));cell.classList.add('target');generateLocationQR(code,true);};}}
 wmEl('front-walk',wrap).textContent='Walking aisle';const hit=grid.querySelector('.target');if(hit)wrap.scrollLeft=Math.max(0,hit.offsetLeft-grid.offsetLeft-wrap.clientWidth/2+hit.offsetWidth/2);
 const button=map.querySelector('[data-rack="'+rack+'"]');if(button){map.scrollLeft=Math.max(0,button.offsetLeft-map.offsetLeft-map.clientWidth/2);map.scrollTop=Math.max(0,button.offsetTop-map.offsetTop-map.clientHeight/2);}
 paintDamage();
 detail.scrollIntoView({behavior:'smooth',block:'nearest'});
 }
 function row(prefix,lo,hi,parent){const col=wmEl('wmRacks',parent);for(let n=lo;n<=hi;n++){const k=prefix+n;if(racks.has(k)){const b=wmEl('wmRack',col,'button');b.type='button';b.textContent=k;b.dataset.rack=k;b.onclick=()=>select(k);}else{wmEl('wmRackEmpty',col);}if(n%2===1){const walk=wmEl('wmCrossWalk',col);walk.textContent='Walkway';}}}
 for(const [a,b] of [['A','A'],['B','C'],['D','D']]){const p=wmEl('wmPair',map);p.dataset.zones=a+b;wmEl('wmHeading',p).textContent=a===b?'Zone '+a:'Zones B / C';const lanes=wmEl('wmLanes',p);wmEl('wmWalk',lanes).textContent='Walking aisle';row(a,1,26,lanes);const belt=wmEl('wmBelt',lanes);for(let i=0;i<4;i++){const parcel=wmEl('wmParcel',belt);const types=['box-small','envelope','box-large','mailer','box-long','mailer mailer-gray'];parcel.classList.add(...types[(i+(['A','B','D'].indexOf(a)*2))%types.length].split(' '));parcel.setAttribute('aria-hidden','true');parcel.style.animationDelay=(-i*3)+'s';}row(b,27,52,lanes);wmEl('wmWalk',lanes).textContent='Walking aisle';}
 locationsGrid.style.display='none';resultBox.style.display='none';aisleMapSection.style.display='block';document.getElementById('wmSearch').value=query;if(match)select(match[1],match[2]?query:'');else aisleMapSection.scrollIntoView({behavior:'smooth',block:'start'});paintDamage();refreshDamage();return true;
}
openAisleMapBtn.addEventListener("click",()=>{setSearchOrigin("manual");showAisleMap();});
document.getElementById('wmFind').onclick=()=>{setSearchOrigin('manual');const q=document.getElementById('wmSearch').value.trim().toUpperCase();if(!showAisleMap(q)) alert('Location not found on the warehouse map.');};
document.getElementById('wmSearch').addEventListener('keydown',e=>{if(e.key==='Enter')document.getElementById('wmFind').click();});
document.getElementById('qrClose').onclick=()=>{if(previousGridType)backToLocationsBtn.click();else resultBox.style.display='none';};

closeAisleMapBtn.addEventListener("click", () => {
    aisleMapSection.style.display = "none";
});


// ========================================
// 14. SHOW FULL AISLE GRID
// ========================================

function showAisleGrid(aisle) {
    if(showAisleMap(aisle)) return true;
    aisleMapSection.style.display = "none";

    const children = getAisleChildren(aisle);
    const standard = children.standard;
    const special = children.special;

    if (!standard.length && !special.length) return false;

    previousGridType = "aisle";
    previousAisle = aisle;
    previousScannedLocation = null;

    backToAisleBtn.style.display = "none";
    locationsGrid.style.display = "block";
    gridTitle.textContent = "Select a location in " + aisle;
    gridContent.innerHTML = "";

    // One horizontal row: standard shelf columns followed immediately by
    // the Other locations group.
    const roadMap = document.createElement("div");
    roadMap.className = "aisle-road-map";

    if (standard.length) {
        const availableLetters = LETTERS.filter(letter =>
            standard.some(code => code.endsWith(letter))
        );

        const availableLevels = [...new Set(
            standard.map(code => Number(code.match(/-([1-4])[A-Z]$/)[1]))
        )].sort((a, b) => b - a);

        availableLetters.forEach(letter => {
            const road = document.createElement("div");
            road.className = "aisle-road";

            const roadLabel = document.createElement("h4");
            roadLabel.className = "aisle-road-label";
            roadLabel.textContent = letter;
            road.appendChild(roadLabel);

            availableLevels.forEach(level => {
                const code = `${aisle}-${level}${letter}`;
                if (!LOCATIONS_DATA[code]) return;

                const button = document.createElement("button");
                button.className = "location-cell";
                button.type = "button";
                button.textContent = code;
                button.addEventListener("click", () => {
                    locationInput.value = code;
                    generateLocationQR(code, true);
                });
                road.appendChild(button);
            });

            roadMap.appendChild(road);
        });
    }

    if (special.length) {
        const otherSection = document.createElement("div");
        otherSection.className = "other-locations";


        // Match the compact two-row layout with P first from left to right.
        const pairOrder = [["P", "R"], ["T", "U"], ["W", "X"], ["Y", "Z"]];
        const remaining = new Map(
            special.map(code => [code.slice(aisle.length + 1).toUpperCase(), code])
        );
        const pairs = [];

        pairOrder.forEach(pairLetters => {
            const pair = pairLetters.map(letter => remaining.get(letter)).filter(Boolean);
            pairLetters.forEach(letter => remaining.delete(letter));
            if (pair.length) pairs.push(pair);
        });

        [...remaining.values()].sort().forEach(code => pairs.push([code]));

        const columns = document.createElement("div");
        columns.className = "other-location-columns";

        pairs.forEach(pair => {
            const pairColumn = document.createElement("div");
            pairColumn.className = "other-location-pair";

            pair.forEach(code => {
                const button = document.createElement("button");
                button.type = "button";
                button.textContent = code;
                button.className = "other-location-button";
                button.addEventListener("click", () => {
                    locationInput.value = code;
                    generateLocationQR(code, true);
                });
                pairColumn.appendChild(button);
            });

            columns.appendChild(pairColumn);
        });

        otherSection.appendChild(columns);
        gridContent.appendChild(roadMap);
        gridContent.appendChild(otherSection);
    } else {
        gridContent.appendChild(roadMap);
    }

    resultBox.style.display = "none";
    locationInput.value = aisle;

    locationsGrid.scrollIntoView({
        behavior: "smooth",
        block: "start"
    });

    return true;
}

// ========================================
// 15. SHOW FOUR LEVELS OF SCANNED COLUMN
// ========================================

function showScannedColumn(location) {
    if(showAisleMap(location)) return;
    aisleMapSection.style.display = "none";

    // Example: A1-1C
    // Aisle = A1
    // Level = 1
    // Letter = C

    const match = location.match(/^(.+)-([1-4])([A-Z])$/);

    if (!match) {
        showError(
            "The scanned location is not a standard shelf code: " + location
        );
        return;
    }

    const aisle = match[1];
    const letter = match[3];

    const columnLocations = LEVELS
        .map(level => `${aisle}-${level}${letter}`)
        .filter(code => LOCATIONS_DATA[code]);

    if (!columnLocations.length) {
        showError("No matching shelf levels found.");
        return;
    }

    previousGridType = "scanned";
    previousScannedLocation = location;
    previousAisle = null;

    // NEW: Remember the aisle so the button can return to it
    scannedAisle = aisle;

    gridTitle.textContent =
        "All levels in " + aisle + " - Column " + letter;

    // NEW: Show return button and set its aisle name
    backToAisleBtn.style.display = "block";
    backToAisleBtn.textContent = "← Return to " + aisle;

    gridContent.innerHTML = "";

    // Match the compact vertical aisle-column design:
    // blue letter header followed by yellow location buttons (4, 3, 2, 1).
    const roadMap = document.createElement("div");
    roadMap.className = "aisle-road-map scanned-column-map";

    const road = document.createElement("div");
    road.className = "aisle-road";

    const roadLabel = document.createElement("h4");
    roadLabel.className = "aisle-road-label";
    roadLabel.textContent = letter;
    road.appendChild(roadLabel);

    LEVELS.forEach(level => {
        const code = `${aisle}-${level}${letter}`;
        if (!LOCATIONS_DATA[code]) return;

        const button = document.createElement("button");
        button.type = "button";
        button.className = "location-cell";
        button.textContent = code;

        button.addEventListener("click", () => {
            locationInput.value = code;
            generateLocationQR(code, true);
        });

        road.appendChild(button);
    });

    roadMap.appendChild(road);
    gridContent.appendChild(roadMap);

    locationsGrid.style.display = "block";
    resultBox.style.display = "none";

    locationInput.value = location;

    locationsGrid.scrollIntoView({
        behavior: "smooth",
        block: "start"
    });
}


// ========================================
// 16. FIND LOCATION FROM SCANNED UUID
// ========================================

function findLocationFromQR(scannedValue) {

    if (typeof LOCATIONS_DATA === "undefined") {
        return null;
    }

    const value = scannedValue.trim();

    // Allow QR containing the location code directly
    if (LOCATIONS_DATA[value]) {
        return value;
    }

    // Most of your existing QR codes contain UUIDs.
    // Find the location whose database value matches this UUID.

    const entry = Object.entries(LOCATIONS_DATA).find(
        ([code, uuid]) =>
            String(uuid).trim().toLowerCase() === value.toLowerCase()
    );

    return entry ? entry[0] : null;
}


// ========================================
// 17. QR SCANNER
// ========================================

async function startScanner() {
    if(employeeScanner || employeeBusy || scanButton.disabled || scannerRunning) return;
    if (voiceRun) {
        cancelVoiceSearch();
        showError("Microphone is closing. Tap Scan QR again when it has stopped.");
        return;
    }

    hideError();
    hideStatus();

    if (typeof Html5Qrcode === "undefined") {
        showError("QR Scanner library could not be loaded. Please refresh.");
        return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        showError("Camera access requires HTTPS and a supported browser.");
        return;
    }

    scannerSection.style.display = "block";
    scanMessage.textContent = "Starting camera...";

    scanButton.disabled = true;

    try {

        html5QrCode = new Html5Qrcode("reader");

        const cameras = await Html5Qrcode.getCameras();

        if (!cameras || cameras.length === 0) {
            throw new Error("No camera found.");
        }

        // Prefer the back camera on mobile devices
        let cameraId = cameras[cameras.length - 1].id;

        const backCamera = cameras.find(camera =>
            /back|rear|environment/i.test(camera.label)
        );

        if (backCamera) {
            cameraId = backCamera.id;
        }

        await html5QrCode.start(
            cameraId,
            {
                fps: 10,
                qrbox: {
                    width: 250,
                    height: 250
                },
                aspectRatio: 1
            },

            async decodedText => {

                // Stop after the first successful scan
                await stopScanner();

                const location = findLocationFromQR(decodedText);

                if (!location) {
                    showError(
                        "QR scanned, but its UUID was not found in LOCATIONS_DATA."
                    );
                    return;
                }

                setSearchOrigin("scan");
                showStatus("Scanned location: " + location);

                // Display all four levels of the same column
                showScannedColumn(location);
            },

            () => {
                // Ignore unsuccessful frame scans
            }
        );

        scannerRunning = true;
        scanMessage.textContent = "Point your camera at a shelf QR code.";

    } catch (error) {

        await stopScanner();

        showError(
            "Could not start camera: " + error.message +
            "\nPlease allow camera permission and try again."
        );

    } finally {
        scanButton.disabled = false;
    }
}


async function stopScanner() {

    if (html5QrCode && scannerRunning) {

        try {
            await html5QrCode.stop();
            await html5QrCode.clear();
        } catch (error) {
            console.log("Scanner stop:", error);
        }

    } else if (html5QrCode) {

        try {
            await html5QrCode.clear();
        } catch (error) {
            console.log("Scanner clear:", error);
        }
    }

    html5QrCode = null;
    scannerRunning = false;

    scannerSection.style.display = "none";
    scanButton.disabled = false;
}


// Scanner buttons

scanButton.addEventListener("click", startScanner);

stopScanButton.addEventListener("click", async () => {
    await stopScanner();
});


// ========================================
// 18. GENERATE QR CODE
// ========================================

function generateLocationQR(location, fromGrid = false) {
    hideError();

    // A manually entered or spoken full code should not restore an old grid.
    if (!fromGrid) {
        previousGridType = null;
        previousAisle = null;
        previousScannedLocation = null;
    }

    if (
        typeof LOCATIONS_DATA === "undefined" ||
        !LOCATIONS_DATA[location]
    ) {
        showError("Location code not found.");
        return;
    }

    if (typeof QRCode === "undefined") {
        showError("QR library could not be loaded. Please refresh.");
        return;
    }

    const uuid = LOCATIONS_DATA[location];
    currentQrShelfId = location;
    currentQrUuid = uuid;
    updateQrAction();
    damagedRequestMessage.className = "";
    damagedRequestMessage.textContent = "";
    damagedRequestMessage.style.display = "none";

    qrContainer.innerHTML = "";

    new QRCode(qrContainer, {
        text: uuid,
        width: 220,
        height: 220,
        colorDark: "#000000",
        colorLight: "#ffffff",
        correctLevel: QRCode.CorrectLevel.H
    });

    resourceId.textContent = "Location: " + location;
    resultBox.querySelector("h2").textContent = "Shelf " + location;

    resultBox.style.display = "block";
    locationsGrid.style.display = "none";
    backToLocationsBtn.style.display =
        fromGrid && previousGridType ? "block" : "none";

    document.getElementById("qrClose").focus();
}


// ========================================
// 19. PROCESS SPEECH RESULT
// ========================================


// Context-aware speech matching: compare spoken aliases with actual code segments.
const voiceLetters = {A:'ay hey ah',B:'bee be beh 8',C:'see sea cee tse',D:'dee deh day',E:'ee eh',F:'ef eff effe',G:'gee jee geh',H:'aitch haitch ha',I:'eye ih 1',J:'jay jott',K:'kay kah',L:'el ell',M:'em emm',N:'en enn',O:'oh 0',P:'pee pea peh',Q:'cue queue kuh',R:'are ar err',S:'ess es',T:'tea tee teh',U:'you uh',V:'vee fau',W:'doubleu doubleyou weh',X:'ex iks',Y:'why ypsilon',Z:'zee zed zett'};
const voiceClean = x => String(x).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ß/g,'ss').replace(/[^a-z0-9]/g,'');
function voiceNumberAliases(n, lang) {
 const dict=lang==='de-DE'?germanNumbers:englishNumbers;
 const out=[String(n),...Object.keys(dict).filter(k=>dict[k]===n)];
 const word=v=>Object.keys(dict).find(k=>dict[k]===v);
 if(n>20&&n<100&&n%10){const u=n%10,t=n-u;out.push(lang==='de-DE'?(u===1?'ein':word(u))+'und'+word(t):word(t)+word(u));}
 if(n===100)out.push(lang==='de-DE'?'einhundert':'onehundred');
 if(lang==='en-US')out.push(...({0:['oh'],1:['won'],2:['to','too'],3:['tree'],4:['for','fore'],8:['ate']}[n]||[]));
 if(n>=10&&n<100)out.push(String(n).split('').map(v=>word(+v)).join(''));
 if(lang==='de-DE')out.push(...germanVoiceVariants(n));
 return [...new Set(out.map(voiceClean))];
}
// German speech variants, including Austrian usage and umlaut transcription.
const deUnits = [['null'],['ein','eins','eine'],['zwei','zwo'],['drei'],['vier'],['fünf','fuenf','funf'],['sechs'],['sieben','siebn'],['acht'],['neun']];
const deTens = {20:['zwanzig','zwanzich','zwanzger','zwanzg','zwanzig','zwanzik','zwanzich','zwanzigk','zwanz','zwanzga','tswanzig','tswanzich'],30:['dreißig','dreissig','dreissich'],40:['vierzig','vierzich'],50:['fünfzig','fuenfzig','funfzig','fünfzich'],60:['sechzig','sechzich'],70:['siebzig','siebzich'],80:['achtzig','achtzich'],90:['neunzig','neunzich']};
const deTeens = {10:['zehn','zen','zeen','tsehn','tzen','tseen'],11:['elf','ölf','elfe','öif','e lf'],12:['zwölf','zwoelf','zwolf','tswölf','zwölfe','zwöif'],13:['dreizehn','dreizen','dreizeen','dreitsehn','dreizn','dreizehne'],14:['vierzehn','vierzen','vierzeen','firzehn','firzen','vierzn','vierzehne'],15:['fünfzehn','fuenfzehn','funfzehn','fünfzen','fünfzeen','fufzehn','fuffzehn','fünfzn','fufzn'],16:['sechzehn','sechszehn','sechzen','sechzeen','sechzn','sechszen','sechzehne'],17:['siebzehn','siebenzehn','siebzen','siebzeen','siebzn','sibzehn','siebzehne'],18:['achtzehn','achtzen','achtzeen','achtzn','achtzehne'],19:['neunzehn','neunzen','neunzeen','neunzn','neunzehne']};
function germanVoiceVariants(n){
 if(n<10)return deUnits[n];
 if(n<20)return deTeens[n];
 if(n===100)return ['hundert','einhundert'];
 const t=n-n%10,u=n%10;
 if(!u)return deTens[t];
 return deUnits[u].flatMap(a=>deTens[t].flatMap(b=>[a+'und'+b,a+'un'+b,a+'n'+b]));
}
const deVoiceLetters={A:'ah',B:'be beh',C:'ce ze tse tze',D:'de deh',E:'eh',F:'ef eff',G:'ge geh',H:'ha hah',I:'ih',J:'jot jott',K:'ka kah',L:'el ell',M:'em emm',N:'en enn',O:'oh',P:'pe peh',Q:'ku kuh',R:'er err',S:'es ess',T:'te teh',U:'uh',V:'vau fau',W:'we weh',X:'iks ix',Y:'ypsilon üpsilon',Z:'zet zett tsett'};
function voiceLetterAliases(c,lang){return [...new Set([c.toLowerCase(),...(voiceLetters[c]||'').split(' '),...(lang==='de-DE'?(deVoiceLetters[c]||'').split(' '):[])].filter(Boolean).map(voiceClean))];}
function voiceRank(alternatives,lang){
 if(typeof LOCATIONS_DATA==='undefined')return [];
 const codes=Object.keys(LOCATIONS_DATA), racks=new Set();
 for(const c of codes){const m=c.match(/^[A-Z]\d+/);if(m)racks.add(m[0]);}
 const results=new Map();
 const numbers=Array.from({length:101},(_,n)=>voiceNumberAliases(n,lang));
 function offer(code,score,transcript,normalized){const old=results.get(code);if(!old||score<old.score)results.set(code,{code,score,transcript,normalized});}
 alternatives.forEach((transcript,i)=>{
 const normalized=normalizeSpokenCode(transcript,lang), raw=voiceClean(transcript.replace(/\b(dash|hyphen|minus|strich|bindestrich|trennstrich)\b/gi,''));
 const prior=i*.18;
 if(LOCATIONS_DATA[normalized]||racks.has(normalized))offer(normalized,prior,transcript,normalized);
 for(const code of [...racks,...codes]){
 const m=code.match(/^([A-Z])(\d+)(?:-([1-4])([A-Z]))?$/);if(!m||+m[2]>100)continue;
 const [,a,n,l,b]=m;
 const prefixes=voiceLetterAliases(a,lang).flatMap(x=>numbers[+n].map(y=>x+y));
 if(a==='B'&&n==='10')prefixes.push('bien');
 const suffixes=l?numbers[+l].flatMap(x=>voiceLetterAliases(b,lang).map(y=>x+y)):[''];
 if(prefixes.some(x=>suffixes.some(y=>x+y===raw)))offer(code,prior+.35,transcript,normalized);
 }
 });
 if(!results.size) alternatives.forEach((transcript,i)=>{const normalized=normalizeSpokenCode(transcript,lang);if(voiceClean(normalized).length<2)return;for(const m of findBestMatches(normalized))if(m.distance<=2)offer(m.code,2+m.distance+i*.18,transcript,normalized);});
 return [...results.values()].sort((a,b)=>a.score-b.score||a.code.localeCompare(b.code)).slice(0,3);
}
// Phonetic keys for German and English, used only for suggestions.
function voicePhonetic(value, lang) {
 let x=voiceClean(value);
 if(lang==='de-DE') {
  x=x.replace(/sch/g,'8').replace(/ch/g,'4').replace(/ph/g,'3').replace(/ts|tz/g,'8');
  x=x.replace(/[aeiouy]/g,'0').replace(/[bp]/g,'1').replace(/[dt]/g,'2').replace(/[fv w]/g,'3').replace(/[gkqc]/g,'4').replace(/x/g,'48').replace(/l/g,'5').replace(/[mn]/g,'6').replace(/r/g,'7').replace(/[sz]/g,'8').replace(/h/g,'');
  return x.replace(/(.)\1+/g,'$1').replace(/(?!^)0/g,'');
 }
 x=x.replace(/^kn|^gn|^pn/g,'n').replace(/ph/g,'f').replace(/ght/g,'t').replace(/ck/g,'k').replace(/qu/g,'k').replace(/c(?=[eiy])/g,'s').replace(/c/g,'k').replace(/dg/g,'j').replace(/ee|ea/g,'i').replace(/oo/g,'u').replace(/(.)\1+/g,'$1');
 return x.charAt(0)+x.slice(1).replace(/[aeiouyh]/g,'');
}
function voicePhoneticRank(alternatives,lang){
 if(typeof LOCATIONS_DATA==='undefined')return [];
 const codes=Object.keys(LOCATIONS_DATA), racks=new Set();
 for(const c of codes){const m=c.match(/^[A-Z]\d+/);if(m)racks.add(m[0]);}
 const results=new Map(), numbers=Array.from({length:101},(_,n)=>voiceNumberAliases(n,lang));
 const letters=Object.fromEntries([..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].map(c=>[c,voiceLetterAliases(c,lang)]));
 const prefixCache=new Map(), suffixCache=new Map();
 function offer(code,score,transcript,normalized){const old=results.get(code);if(!old||score<old.score)results.set(code,{code,score,transcript,normalized});}
 function cost(raw,aliases){let best=Infinity;const key=voicePhonetic(raw,lang);for(const alias of aliases){if(raw===alias)return 0;const d=levenshtein(raw,alias);if(d<=2)best=Math.min(best,d*.85);if(key.length>=2&&key===voicePhonetic(alias,lang)&&d<=Math.max(2,Math.floor(alias.length*.4)))best=Math.min(best,.65+d*.12);}return best;}
 alternatives.forEach((transcript,i)=>{
 const normalized=normalizeSpokenCode(transcript,lang), raw=voiceClean(transcript.replace(/\b(dash|hyphen|minus|strich|bindestrich|trennstrich)\b/gi,''));
 if(raw.length<2||raw.length>45)return;
 const prior=i*.18;
 if(LOCATIONS_DATA[normalized]||racks.has(normalized))offer(normalized,prior,transcript,normalized);
 const pc=new Map(),sc=new Map();
 for(const code of [...racks,...codes]){
 const m=code.match(/^([A-Z])(\d+)(?:-([1-4])([A-Z]))?$/);if(!m||+m[2]>100)continue;
 const [,a,n,l,b]=m,p=a+n,q=l?l+b:'';
 if(!prefixCache.has(p)){const v=letters[a].flatMap(x=>numbers[+n].map(y=>x+y));if(p==='B10')v.push('bien');prefixCache.set(p,v);}
 if(!suffixCache.has(q))suffixCache.set(q,l?numbers[+l].flatMap(x=>letters[b].map(y=>x+y)):['']);
 const start=l?2:raw.length,end=l?raw.length-2:raw.length;
 let best=Infinity;
 for(let k=start;k<=end;k++){
 const pk=p+':'+k,sk=q+':'+k;
 if(!pc.has(pk))pc.set(pk,cost(raw.slice(0,k),prefixCache.get(p)));
 if(!sc.has(sk))sc.set(sk,l?cost(raw.slice(k),suffixCache.get(q)):0);
 best=Math.min(best,pc.get(pk)+sc.get(sk));
 }
 if(best<=1.8)offer(code,prior+.35+best,transcript,normalized);
 }
 });
 return [...results.values()].sort((a,b)=>a.score-b.score||a.code.localeCompare(b.code)).slice(0,3);
}
function handleVoiceAlternatives(alternatives,lang){
 setSearchOrigin("voice");
 hideError();suggestionBox.replaceChildren();locationInput.value='';
 let matches=voiceRank(alternatives,lang);
 if(!matches.length || matches[0].score>=4){
   const fallback=voicePhoneticRank(alternatives.slice(0,5),lang);
   if(fallback.length) matches=fallback;
 }
 if(!matches.length){showStatus('Heard: '+(alternatives[0]||''));showError('No reliable match. Please repeat the location code.');return;}
 const best=matches[0];showStatus('Heard: '+best.transcript+'\nConverted: '+best.normalized);
 if(best.score===0&&matches.length===1){processSpeech(best.transcript,lang);return;}
 suggestionBox.style.display='block';suggestionBox.textContent='Confirm your location:';
 for(const match of matches){const button=document.createElement('button');button.type='button';button.className='secondary';button.textContent=match.code;button.onclick=()=>{locationInput.value=match.code;document.getElementById('wmSearch').value=match.code;suggestionBox.style.display='none';voiceSuggestionClick=true;try{generateBtn.click();}finally{voiceSuggestionClick=false;}};suggestionBox.append(button);}
}

function processSpeech(transcript, language) {
    hideError();

    const normalized = normalizeSpokenCode(transcript, language);

    showStatus(
        "Heard: " + transcript +
        "\nConverted: " + normalized
    );

    if (showAisleGrid(normalized)) {
        locationInput.value = normalized;

        suggestionBox.innerHTML = "";
        suggestionBox.textContent =
            "Aisle recognized: " + normalized +
            ". Select the exact location below.";

        suggestionBox.style.display = "block";
        return;
    }

    if (
        typeof LOCATIONS_DATA !== "undefined" &&
        LOCATIONS_DATA[normalized]
    ) {
        locationInput.value = normalized;

        suggestionBox.style.display = "none";
        locationsGrid.style.display = "none";

        // Automatically generate the QR after an exact spoken location match.
        generateLocationQR(normalized);
        return;
    }

    const matches = findBestMatches(normalized);

    if (!matches.length) {
        showError("No matching location found.");
        return;
    }

    const exactMatch = matches.find(item =>
        item.code.toUpperCase() === normalized
    );

    if (exactMatch) {
        locationInput.value = exactMatch.code;
        suggestionBox.style.display = "block";
        suggestionBox.textContent =
            "Exact match found: " + exactMatch.code;
        return;
    }

    const best = matches[0];

    if (best.distance <= 1) {
        locationInput.value = best.code;
        suggestionBox.style.display = "block";
        suggestionBox.textContent =
            "Possible match: " + best.code +
            ". Please verify before generating the QR.";
        return;
    }

    suggestionBox.innerHTML = "";
    suggestionBox.style.display = "block";

    const heading = document.createElement("div");
    heading.textContent = "Possible locations:";
    suggestionBox.appendChild(heading);

    matches.forEach(item => {
        const button = document.createElement("button");

        button.textContent =
            item.code + " (difference: " + item.distance + ")";

        button.className = "secondary";

        button.addEventListener("click", () => {
            locationInput.value = item.code;

            suggestionBox.textContent =
                "Selected: " + item.code +
                ". Press Generate QR Code to continue.";
        });

        suggestionBox.appendChild(button);
    });
}


// ========================================
// 20. START MICROPHONE
// ========================================

// One recognition session at a time. Never release the session lock just
// because onresult fired; wait for the browser's end event.
function setVoiceListening(active, closing = false) {
    listening = active;
    micButton.querySelector(".mic-label").textContent = closing ? "Finishing..." : active ? "Listening..." : "Start Speaking";
    micButton.classList.toggle("listening", active);
}
function revealVoiceFeedback(element) {
    requestAnimationFrame(() => {
        if (element.style.display !== "none" && resultBox.style.display !== "block")
            element.scrollIntoView({block:"nearest",behavior:"auto"});
    });
}
function voiceTrace(run, event) {
    if (voiceRun !== run) return;
    if (run.events[run.events.length - 1] !== event) run.events.push(event);
    if (run.events.length > 18) run.events.splice(1,1);
}
function voiceFailure(message, run) {
    hideStatus();
    const detail = run ? " [Voice #" + run.id + ": " + run.events.join(" > ") + "]" : "";
    showError(message + detail);
    revealVoiceFeedback(errorBox);
}
function armVoiceTimer(run, ms, callback) {
    clearTimeout(run.timer);
    run.timer = setTimeout(() => { if (voiceRun === run) callback(); }, ms);
}
// Explicit audio routing on iOS, where the browser's automatic audio
// session may become inactive between speech-recognition runs.
// Feature-detected workaround, not a guarantee of WebKit recovery.
function prepareVoiceAudioSession(run) {
    try {
        const audio = navigator.audioSession;
        if (!audio || !/iPhone|iPad|iPod/.test(navigator.userAgent) &&
            !(navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) return;
        run.audioSession = audio;
        run.previousAudioType = audio.type;
        audio.type = "play-and-record";
        voiceTrace(run, "audio-route:" + audio.type);
    } catch (error) {
        voiceTrace(run, "audio-route-unavailable");
    }
}
function restoreVoiceAudioSession(run) {
    if (!run.audioSession) return;
    try {
        run.audioSession.type = run.previousAudioType || "auto";
        run.events.push("audio-route-restored");
    } catch {
        run.events.push("audio-route-restore-failed");
    }
    run.audioSession = null;
}
function releaseVoice(run, ended) {
    if (voiceRun !== run) return;
    clearTimeout(run.timer);
    restoreVoiceAudioSession(run);
    voiceRun = null;
    recognition = null;
    setVoiceListening(false);
    const s = run.session;
    s.onstart = s.onaudiostart = s.onsoundstart = s.onspeechstart = s.onspeechend = s.onaudioend = s.onresult = s.onnomatch = s.onerror = s.onend = null;
    if (run.cancelled) { hideStatus(); return; }
    if (run.alternatives.length) {
        // A final result is still useful if a faulty browser omitted onend.
        if (!ended) voiceTraceAfterRelease(run, "end-missing");
        try {
            handleVoiceAlternatives(run.alternatives, run.language);
            if (suggestionBox.style.display !== "none") revealVoiceFeedback(suggestionBox);
        } catch (error) {
            voiceFailure("Could not match voice result. Enter the location manually or retry.", run);
        }
        return;
    }
    const reason = run.error || (ended ? "No speech recognized." : "Browser did not finish microphone session.");
    voiceFailure(reason + " Tap Speak to retry, or use the keyboard microphone in the search field if available.", run);
}
function voiceTraceAfterRelease(run, event) {
    run.events.push(event);
    // Browser event names only, never audio, transcripts or employee data.
    console.warn("DAP8 voice session", run.id, run.events.join(" > "));
}
function closeVoice(run, method, reason) {
    if (voiceRun !== run) return;
    if (reason) run.error = reason;
    if (run.closing && method !== "abort") return;
    run.closing = true;
    setVoiceListening(true, true);
    voiceTrace(run, method);
    armVoiceTimer(run, method === "abort" ? 1800 : 2200, () => {
        if (method === "stop") closeVoice(run, "abort");
        else {
            voiceTrace(run, "end-timeout");
            releaseVoice(run, false);
        }
    });
    try { run.session[method](); } catch (error) {
        voiceTrace(run, method + "-exception");
        // Keep the timeout: a late end may still arrive.
    }
}
function cancelVoiceSearch() {
    const run = voiceRun;
    if (!run) return;
    run.cancelled = true;
    if (!run.aborting) {
        run.aborting = true;
        closeVoice(run, "abort");
    }
}
function startVoiceSearch(repeat = false) {
    if (!SpeechRecognition || micButton.disabled) {
        resultBox.style.display = "none";
        voiceFailure("Speech recognition is not supported in this browser.");
        return;
    }
    if (voiceRun) {
        if (repeat || voiceRun.closing) {
            showStatus("Finishing previous voice search. Tap Speak when it is ready.");
            revealVoiceFeedback(statusBox);
        } else cancelVoiceSearch();
        return;
    }
    if (employeeBusy || employeeScanner || qrActionBusy || scannerRunning || html5QrCode || scanButton.disabled) {
        resultBox.style.display = "none";
        voiceFailure("Finish the current camera or employee action before using voice search.");
        return;
    }
    hideError();
    suggestionBox.style.display = "none";
    locationsGrid.style.display = "none";
    resultBox.style.display = "none";
    let run;
    try {
        const session = new SpeechRecognition();
        session.continuous = false;
        session.interimResults = false;
        session.maxAlternatives = 20;
        session.lang = languageSelect.value;
        run = {id:++voiceAttempt,session,language:session.lang,events:["start-call"],alternatives:[],timer:null,closing:false,cancelled:false,aborting:false,error:""};
        recognition = session;
        voiceRun = run;
        prepareVoiceAudioSession(run);
        setVoiceListening(true);
        showStatus("Starting microphone...");
        revealVoiceFeedback(statusBox);
        session.onstart = () => {
            if (voiceRun !== run || run.closing) return;
            voiceTrace(run,"start");
            showStatus("Listening... Speak your location code.");
            armVoiceTimer(run, 18000, () => closeVoice(run,"abort","No voice result received."));
        };
        session.onaudiostart = () => voiceTrace(run,"audio-start");
        session.onsoundstart = () => voiceTrace(run,"sound-start");
        session.onspeechstart = () => voiceTrace(run,"speech-start");
        session.onspeechend = () => voiceTrace(run,"speech-end");
        session.onaudioend = () => voiceTrace(run,"audio-end");
        session.onresult = event => {
            if (voiceRun !== run || run.cancelled || run.aborting) return;
            const result = event.results[event.resultIndex || 0];
            if (!result || result.isFinal === false || run.alternatives.length) return;
            run.alternatives = Array.from(result, x => x.transcript).filter(Boolean);
            if (!run.alternatives.length) return;
            voiceTrace(run,"result");
            run.closing = true;
            setVoiceListening(true,true);
            showStatus("Finishing voice search...");
            // Single-shot recognition normally ends itself. Only ask it to
            // stop if WebKit fails to send end within a reasonable interval.
            armVoiceTimer(run, 2500, () => {
                run.closing = false;
                closeVoice(run,"stop");
            });
        };
        session.onnomatch = () => {
            if (voiceRun !== run || run.cancelled) return;
            voiceTrace(run,"no-match");
            run.error = "No matching speech recognized.";
        };
        session.onerror = event => {
            if (voiceRun !== run) return;
            const code = String(event.error || "unknown");
            voiceTrace(run,"error:"+code);
            if (!run.cancelled && !run.alternatives.length && !run.error) run.error = "Speech recognition error: " + code + ".";
            // Some browsers send error before end. Do not allow a new
            // session to overlap while the old microphone is still closing.
            if (!run.closing) {
                run.closing = true;
                setVoiceListening(true,true);
                armVoiceTimer(run,1800,()=>closeVoice(run,"abort"));
            }
        };
        session.onend = () => {
            if (voiceRun !== run) return;
            voiceTrace(run,"end");
            releaseVoice(run,true);
        };
        armVoiceTimer(run,10000,()=>closeVoice(run,"abort","Microphone did not start. Check Safari microphone permission."));
        // Keep start synchronous in the real click handler.
        session.start();
    } catch (error) {
        if (run && voiceRun === run) {
            voiceTrace(run,"start-exception");
            run.error = "Could not start microphone: " + (error.message || "Unknown error") + ".";
            releaseVoice(run,false);
        } else voiceFailure("Could not initialize microphone: " + (error.message || "Unknown error") + ".");
    }
}
window.addEventListener("pagehide",cancelVoiceSearch);
document.addEventListener("visibilitychange",()=>{if(document.hidden)cancelVoiceSearch();});
micButton.addEventListener("click", () => startVoiceSearch(false));


// ========================================
// 21. GENERATE QR OR SHOW GRID
// ========================================

generateBtn.addEventListener("click", () => {
    setSearchOrigin(voiceSuggestionClick?"voice":"manual");
    hideError();

    suggestionBox.style.display = "none";

    const location = locationInput.value.trim().toUpperCase();
    locationInput.value = location;

    if (!location) {
        showError("Please enter a location or aisle code.");
        return;
    }

    if (showAisleGrid(location)) {
        return;
    }

    if (
        typeof LOCATIONS_DATA !== "undefined" &&
        LOCATIONS_DATA[location]
    ) {
        generateLocationQR(location);
        return;
    }

    showError("No locations found for: " + location);
});


// ========================================
// 22. DOWNLOAD QR
// ========================================

document.getElementById("downloadBtn").addEventListener("click", () => {
    const canvas = qrContainer.querySelector("canvas");
    const img = qrContainer.querySelector("img");

    let imageURL = null;

    if (canvas) {
        imageURL = canvas.toDataURL("image/png");
    } else if (img) {
        imageURL = img.src;
    }

    if (!imageURL) {
        showError("QR code is not ready.");
        return;
    }

    const link = document.createElement("a");
    link.href = imageURL;

    const safeLocation = locationInput.value
        .trim()
        .replace(/[^A-Z0-9-]/gi, "\_");

    link.download = "location-" + safeLocation + ".png";
    link.click();
});


// ========================================
// 23. BACK TO PREVIOUS LOCATION LIST
// ========================================

backToLocationsBtn.addEventListener("click", () => {
    const gridType = previousGridType;
    const aisle = previousAisle;
    const scannedLocation = previousScannedLocation;

    if (!gridType) return;

    resultBox.style.display = "none";
    qrContainer.innerHTML = "";
    backToLocationsBtn.style.display = "none";

    if (gridType === "warehouse") {
        showAisleMap(wmSelected);
    } else if (gridType === "aisle" && aisle) {
        showAisleGrid(aisle);
    } else if (gridType === "scanned" && scannedLocation) {
        showScannedColumn(scannedLocation);
    }
});


// ========================================
// NEW: 23.5. RETURN TO AISLE
// ========================================

backToAisleBtn.addEventListener("click", () => {

    if (!scannedAisle) return;

    // Return to the full aisle grid without retyping the aisle
    locationInput.value = scannedAisle;

    showAisleGrid(scannedAisle);

    // Keep the aisle code in the input
    locationInput.value = scannedAisle;
});


// ========================================
// 24. RESET
// ========================================

document.getElementById("resetBtn").addEventListener("click", async () => {

    await stopScanner();

    locationInput.value = "";
    qrContainer.innerHTML = "";
    aisleMapSection.style.display = "none";

    resultBox.style.display = "none";
    locationsGrid.style.display = "none";
    suggestionBox.style.display = "none";
    backToLocationsBtn.style.display = "none";

    // NEW: Hide return button and clear remembered aisle
    backToAisleBtn.style.display = "none";
    scannedAisle = null;

    previousGridType = null;
    previousAisle = null;
    previousScannedLocation = null;

    hideError();
    hideStatus();
});


// ========================================
// 25. ENTER KEY
// ========================================

locationInput.addEventListener("keydown", event => {
    if (event.key === "Enter") {
        generateBtn.click();
    }
});


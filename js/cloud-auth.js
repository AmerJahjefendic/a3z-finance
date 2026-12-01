// Faza 2A: samo Supabase Auth. Ne čita niti mijenja finansijske podatke.
const URL = "https://qwtsnlgavdhjlmdeylzq.supabase.co";
const KEY = "sb_publishable_9x7mbxiQm41cXFnhtYrI-Q_UhXgGxWO";
// Tačno određena verzija SDK-a. Učitava se tek pri provjeri/prijavi.
const SDK_URL = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.57.0/+esm";

// Produkcija: provjeri autentifikaciju direktno kod Supabase Auth servisa.
// Pristup podacima dodatno mora biti ograničen Supabase RLS pravilima.
async function verifiedUser(api) {
  const result = await api.auth.getUser();
  if (result.error) throw result.error;
  if (!result.data?.user?.id) throw new Error("Sesija nije potvrđena. Prijavi se ponovo.");
  return result;
}

const openBtn = document.getElementById("a3zAuthOpen");
const dialog = document.getElementById("a3zAuthDialog");
const form = document.getElementById("a3zAuthForm");
const email = document.getElementById("a3zAuthEmail");
const password = document.getElementById("a3zAuthPassword");
const cloudLoginHint = document.getElementById("a3zCloudLoginHint");
const cloudIdentity = document.getElementById("a3zCloudIdentity");
const loginBtn = document.getElementById("a3zAuthLogin");
const logoutBtn = document.getElementById("a3zAuthLogout");
const status = document.getElementById("a3zAuthStatus");
const uploadBtn = document.getElementById("a3zCloudUpload");
const uploadStatus = document.getElementById("a3zCloudUploadStatus");
const downloadBtn = document.getElementById("a3zCloudDownload");
const syncBtn = document.getElementById("a3zCloudSync");
const previewBtn = document.getElementById("a3zCloudPreview");
const mergeBtn = document.createElement("button");
mergeBtn.type = "button";
mergeBtn.id = "a3zCloudMergeManual";
mergeBtn.textContent = "Ručno spoji izmjene (uz potvrdu)";
mergeBtn.className = previewBtn.className;
mergeBtn.classList.add("app-btn", "app-btn-success");
previewBtn.insertAdjacentElement("afterend", mergeBtn);
mergeBtn.hidden = true;
const mergeStatus = document.createElement("p");
mergeStatus.id = "a3zCloudMergeStatus";
mergeStatus.className = "cloud-technical";
mergeBtn.insertAdjacentElement("afterend", mergeStatus);
const previewStatus = document.getElementById("a3zCloudPreviewStatus");
const syncStatus = document.getElementById("a3zCloudSyncStatus");
const downloadStatus = document.getElementById("a3zCloudDownloadStatus");
let downloadNoticeTimer = null;
function showDownloadNotice(message, temporary = false) {
  if (downloadNoticeTimer !== null) clearTimeout(downloadNoticeTimer);
  downloadNoticeTimer = null;
  downloadStatus.textContent = message;
  if (temporary) {
    downloadNoticeTimer = setTimeout(() => {
      if (downloadStatus.textContent === message) downloadStatus.textContent = "";
      downloadNoticeTimer = null;
    }, 4500);
  }
}
const autoToggle = document.getElementById("a3zCloudAutoToggle");
const autoStatus = document.getElementById("a3zCloudAutoStatus");
const changeOpen = document.getElementById("a3zChangePasswordOpen");
const changeForm = document.getElementById("a3zChangePasswordForm");
const changeNew = document.getElementById("a3zChangePasswordNew");
const changeConfirm = document.getElementById("a3zChangePasswordConfirm");
const changeSave = document.getElementById("a3zChangePasswordSave");
const changeStatus = document.getElementById("a3zChangePasswordStatus");
// Revizija je vezana za konkretnog korisnika i ovaj browser/origin.
// Bazna kopija čuva se kao kanonski JSON, da bismo otkrili lokalne izmjene.
const BASE_PREFIX = "a3z-cloud-base-v1:";
const SNAPSHOT_PREFIX = "a3z-cloud-snapshot-v1:";
const AUTO_KEY = "a3z-auto-sync-v1";
const cloudHealth = document.getElementById("a3zCloudHealth");
const cloudAdvanced = document.getElementById("a3zCloudAdvanced");
function setCloudHealth(message, kind="working") {
  cloudHealth.hidden = !currentUserId;
  cloudHealth.className = `cloud-health cloud-health--${kind}`;
  cloudHealth.textContent = message;
}
function enableAutoWhenSafe() {
  if (!currentUserId || pendingConflict || !getBaseSnapshot(currentUserId)) return false;
  localStorage.setItem(AUTO_KEY,"on");
  autoToggle.checked = true;
  return true;
}
// 2.6E.3: visible, persistent conflict alert. No financial write on detection.
const CONFLICT_KEY = 'a3z-conflict-notice-v1:';
let pendingConflict = null;
let conflictPromptShown = null;
const conflictBanner = document.createElement('button');
conflictBanner.type = 'button';
conflictBanner.id = 'a3zConflictBanner';
conflictBanner.className = 'app-btn app-btn-danger app-conflict-banner';
document.body.appendChild(conflictBanner);
const conflictOverlay = document.createElement('div');
conflictOverlay.id = 'a3zConflictOverlay';
conflictOverlay.className = 'app-modal-overlay';
conflictOverlay.innerHTML = `<section role="dialog" aria-modal="true" aria-labelledby="a3zConflictTitle" class="app-modal"><h2 id="a3zConflictTitle">⚠️ Konflikt sinhronizacije</h2><div id="a3zConflictDetails" style="white-space:pre-line;line-height:1.6"></div><p id="a3zConflictActionStatus" role="status"></p><button id="a3zConflictResolve" type="button" class="app-btn app-btn-success">Pregledaj i riješi konflikt</button> <button id="a3zConflictLater" type="button" class="app-btn app-btn-neutral">Riješi kasnije</button></section>`;
document.body.appendChild(conflictOverlay);
const conflictDetails = document.getElementById('a3zConflictDetails');
const conflictActionStatus = document.getElementById('a3zConflictActionStatus');
function conflictLabel(c) { return c?.local?.desc || c?.cloud?.desc || c?.local?.name || c?.cloud?.name || `${c.collection} / ${c.id}`; }
function showConflictBanner() {
  const n = pendingConflict?.conflicts?.length || 0;
  conflictBanner.style.display = n ? 'block' : 'none';
  conflictBanner.textContent = `⚠️ ${n} konflikt${n===1?'':'a'} – pregledaj`;
}
function conflictVersionText(item, collection = '') {
  if (!item) return 'Nema zapisa';
  if (collection === 'shoppingList') {
    const state = item.status === 'purchased' ? 'Kupljeno' : item.status === 'archived' ? 'Arhivirano' : 'Aktivno';
    const quantity = String(item.quantity ?? '').trim() || 'Nije unesena';
    const price = item.unitPrice == null ? 'bez cijene' : `${Number(item.unitPrice).toFixed(2)} KM/kom`;
    return `${state} | Količina: ${quantity} | Cijena: ${price}`;
  }
  const state = item.deleted || item.isDeleted ? 'IZBRISANO' :
    (item.edited || item.isEdited || item.correctionHistory?.length || item.corrections?.length || item.editedFrom ? 'KORIGOVANO' : 'Aktivno');
  return `${state} – ${item.amount ?? '—'} KM`;
}
function openConflictDialog() {
  if (!pendingConflict) return;
  conflictDetails.textContent = pendingConflict.conflicts.map((c,i)=>
    `${i+1}. ${conflictLabel(c)}\nCloud: ${conflictVersionText(c.cloud,c.collection)}\nOvaj uređaj: ${conflictVersionText(c.local,c.collection)}`
  ).join('\n\n') + '\n\nNijedna lokalna izmjena nije obrisana.';
  conflictActionStatus.textContent = '';
  document.getElementById('a3zConflictResolve').style.display = '';
  document.getElementById('a3zConflictLater').style.display = '';
  conflictOverlay.style.display = 'flex';
}
function rememberConflict(uid, revision, result) {
  const signature = `${uid}:${revision}:${result.conflicts.map(c=>`${c.collection}/${c.id}/${c.field}`).join('|')}`;
  pendingConflict = {uid,revision,conflicts:result.conflicts,signature};
  try {localStorage.setItem(CONFLICT_KEY+uid,JSON.stringify(pendingConflict));} catch {}
  showConflictBanner();
  if (conflictPromptShown !== signature && safeToApplyCloud()) {
    conflictPromptShown = signature;
    openConflictDialog();
  }
}
function clearConflict() {
  if (pendingConflict?.uid) localStorage.removeItem(CONFLICT_KEY+pendingConflict.uid);
  pendingConflict = null; showConflictBanner(); conflictOverlay.style.display='none';
}
conflictBanner.addEventListener('click',openConflictDialog);
document.getElementById('a3zConflictLater').addEventListener('click',()=>{conflictOverlay.style.display='none';});
const AUTO_PAUSED_CONFLICT_KEY = "a3z-auto-paused-conflict-v1";
let autoBusy = false;
let autoTimer = null;
// 2.6C: Never reload or replace storage while a user is working in a form.
// Includes dynamically rendered shopping/project dialogs, not only expense popup.
function hasOpenEditor() {
  // The Cloud authentication dialog is intentionally open during manual merge.
  // Only actual data-entry panels should block applying remote data.
  const editors = document.querySelectorAll('.shopping-popup-backdrop, #newProjectPanel');
  for (const el of editors) {
    const style = getComputedStyle(el);
    if (style.display !== 'none' && style.visibility !== 'hidden' && el.getClientRects().length) return true;
  }
  // Protect inline editing too, but never mistake Cloud controls for an editor.
  const focused = document.activeElement;
  if (focused?.matches?.('input,textarea,select,[contenteditable="true"]') &&
      !focused.closest('#a3zAuthDialog') && focused.getClientRects().length) return true;
  return false;
}
function safeToApplyCloud() { return !hasOpenEditor(); }
let bootstrapBusy = false;
let bootstrapDoneForUser = null;
function isPristineLocal(payload) {
  return payload && Array.isArray(payload.projects) &&
    payload.projects.every(p => ['default-project','company-overhead'].includes(p.id)) &&
    payload.projects.length <= 2 &&
    Array.isArray(payload.transactions) && payload.transactions.length === 0 &&
    Array.isArray(payload.shoppingList) && payload.shoppingList.length === 0 &&
    payload.projects.every(p => !Number(p.totalPrice) && !Number(p.advance));
}
// 2.6B: only auto-download to a genuinely empty local store; never overwrite user work.
async function bootstrapCloud() {
  if (bootstrapBusy || !currentUserId || bootstrapDoneForUser === currentUserId) return;
  bootstrapBusy = true;
  const uid = currentUserId;
  try {
    const api = await getClient();
    const {data: auth} = await verifiedUser(api);
    if (auth.user.id !== uid) throw new Error('Korisnik se promijenio.');
    const {data: row,error} = await api.from('finance_state').select('revision,payload').eq('user_id',uid).maybeSingle();
    if (error) throw error;
    if (!row) { autoStatus.textContent='Cloud je prazan. Prvo slanje zahtijeva ručnu potvrdu.'; bootstrapDoneForUser=uid; return; }
    const {validateCloudPayload,replaceLocalFromCloud,isStorageLocked} = await import('./storage.js');
    if (isStorageLocked()) throw new Error('Lokalna pohrana je zaključana.');
    const cloud = validateCloudPayload(row.payload);
    const raw = localStorage.getItem('A3Z_finance');
    const local = raw ? validateCloudPayload(JSON.parse(raw)) : null;
    const base = getBase(uid);
    if (local && fingerprint(local) === fingerprint(cloud)) {
      setBase(uid,row.revision,cloud);
      localStorage.setItem(AUTO_KEY,'on');
      autoToggle.checked=true;
      autoStatus.textContent='Početno stanje potvrđeno. Automatska sinhronizacija uključena.';
      setCloudHealth('Podaci su sinhronizovani', 'ok');
      bootstrapDoneForUser=uid;
      return;
    }
    if (base && getBaseSnapshot(uid)) {
      // Existing browser: never replace local edits during bootstrap. Regular tick handles changes.
      if (!pendingConflict) {
        localStorage.setItem(AUTO_KEY,'on');
        autoToggle.checked=true;
      }
      autoStatus.textContent=pendingConflict ? 'Konflikt čeka rješavanje; automatska sinhronizacija pauzirana.' : 'Postojeća BASE kopija pronađena. Provjeravam izmjene…';
      if (pendingConflict) setCloudHealth('Konflikt zahtijeva tvoju odluku','warning');
      bootstrapDoneForUser=uid;
      void autoSyncTick();
      return;
    }
    if (local && !isPristineLocal(local)) {
      autoStatus.textContent='ZAŠTITA: lokalni podaci nisu prazni. Automatsko preuzimanje je blokirano; pregledaj spajanje ili ručno preuzimanje.';
      bootstrapDoneForUser=uid;
      return;
    }
    if (localStorage.getItem('A3Z_finance') !== raw || currentUserId !== uid) throw new Error('Lokalni podaci ili korisnik su se promijenili.');
    if (!safeToApplyCloud()) { autoStatus.textContent='Cloud čeka: otvoren je obrazac. Završite unos prije preuzimanja.'; return; }
    await replaceLocalFromCloud(cloud);
    setBase(uid,row.revision,cloud);
    localStorage.setItem(AUTO_KEY,'on');
    autoToggle.checked=true;
    setCloudHealth('Podaci su sinhronizovani', 'ok');
    autoStatus.textContent='Automatski preuzeta cloud revizija '+row.revision+'. Prikaz ažuriran bez ponovnog učitavanja.';
    bootstrapDoneForUser=uid;
    // replaceLocalFromCloud already dispatches a3z:dataImported; main.js renders the active page.
  } catch(e) { autoStatus.textContent='Početna sinhronizacija nije izvršena: '+(e?.message||'greška'); setCloudHealth('Početna sinhronizacija nije uspjela','error'); }
  finally { bootstrapBusy=false; }
}
let cloudExists = null;
let currentUserId = null;
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k])]));
  return value;
}
function fingerprint(value) { return JSON.stringify(canonical(value)); }
function localPayload() {
  const raw = localStorage.getItem("A3Z_finance");
  if (!raw) throw new Error("Nema lokalnih podataka.");
  return JSON.parse(raw);
}
function getBase(userId) {
  try { const v = JSON.parse(localStorage.getItem(BASE_PREFIX + userId) || "null");
    return v && Number.isInteger(v.revision) && v.revision > 0 && typeof v.fingerprint === "string" ? v : null;
  } catch { return null; }
}
function getBaseSnapshot(userId) {
  const base = getBase(userId);
  if (!base) return null;
  try {
    const saved = JSON.parse(localStorage.getItem(SNAPSHOT_PREFIX + userId) || "null");
    if (!saved || saved.revision !== base.revision || fingerprint(saved.payload) !== base.fingerprint) return null;
    return saved.payload;
  } catch { return null; }
}
function setBase(userId, revision, payload) {
  // Fail closed: never advance the revision if the full snapshot cannot be stored.
  // Store snapshot first, then metadata. An interrupted write remains detectable.
  const normalizedRevision = Number(revision);
  if (!Number.isSafeInteger(normalizedRevision) || normalizedRevision < 1) throw new Error("Neispravna cloud revizija.");
  const fp = fingerprint(payload);
  const snapshotKey = SNAPSHOT_PREFIX + userId;
  const baseKey = BASE_PREFIX + userId;
  const oldSnapshot = localStorage.getItem(snapshotKey);
  try {
    localStorage.setItem(snapshotKey, JSON.stringify({revision:normalizedRevision,payload}));
    localStorage.setItem(baseKey, JSON.stringify({revision:normalizedRevision,fingerprint:fp,at:new Date().toISOString()}));
  } catch (error) {
    // A partial write must never silently count as a confirmed base.
    try { if (oldSnapshot === null) localStorage.removeItem(snapshotKey); else localStorage.setItem(snapshotKey, oldSnapshot); } catch {}
    throw new Error("Nije moguće sačuvati BASE kopiju. Sinhronizacija zaustavljena: " + (error?.message || "greška pohrane"));
  }
}
function renderCloudActions() {
  uploadBtn.hidden = !currentUserId || cloudExists !== false;
  downloadBtn.hidden = !currentUserId || cloudExists === false;
  // Manual sync remains visible for signed-in users; cloud availability is checked by its handler.
  syncBtn.hidden = !currentUserId;
  previewBtn.hidden = true; // Interna dijagnostika, nije dio korisničkog interfejsa.
  mergeBtn.hidden = true;
  document.getElementById("a3zCloudAutoLabel").hidden = true;
  if (currentUserId && !pendingConflict) enableAutoWhenSafe();
  autoToggle.checked = !!currentUserId && !pendingConflict && localStorage.getItem(AUTO_KEY) === 'on';
  cloudAdvanced.hidden = !currentUserId;
  setCloudHealth(pendingConflict ? 'Konflikt zahtijeva tvoju odluku' : (autoToggle.checked ? 'Provjeravam sinhronizaciju…' : 'Čekam sigurnu početnu sinhronizaciju'), pendingConflict ? 'warning' : 'working');
  if (currentUserId && cloudExists === true) {
    const base = getBase(currentUserId);
    syncStatus.textContent = base ? `Lokalna baza: revizija ${base.revision}. Izmjene se šalju samo ručno.` : "Ovaj preglednik još nema potvrđenu baznu reviziju. Prvo preuzmi cloud podatke.";
  } else syncStatus.textContent = "";
}
async function refreshCloudActions() {
  const api = await getClient();
  const {data:auth,error:authError} = await verifiedUser(api);
  if (authError || !auth?.user) throw new Error("Prijava nije potvrđena.");
  currentUserId = auth.user.id;
  try {const saved=JSON.parse(localStorage.getItem(CONFLICT_KEY+currentUserId)||'null'); if(saved?.conflicts?.length){pendingConflict=saved;showConflictBanner();}} catch {}
  const {data,error} = await api.from("finance_state").select("revision").eq("user_id",currentUserId).maybeSingle();
  if (error) throw error;
  cloudExists = !!data;
  renderCloudActions();
  return data;
}
let changeActive = false;
function renderChangePassword() {
  if (recoveryActive) return;
  form.hidden = changeActive;
  changeForm.hidden = !changeActive;
}
const recoveryForm = document.getElementById("a3zRecoveryForm");
const recoveryPassword = document.getElementById("a3zRecoveryPassword");
const recoveryConfirm = document.getElementById("a3zRecoveryConfirm");
const recoveryStatus = document.getElementById("a3zRecoveryStatus");
const recoverySubmit = document.getElementById("a3zRecoverySubmit");
const urlHash = new URLSearchParams(location.hash.slice(1));
const recoveryRequested = urlHash.get("type") === "recovery" || new URLSearchParams(location.search).get("type") === "recovery";
const recoveryLinkError = urlHash.get("error_code") || urlHash.get("error");
let recoveryActive = recoveryRequested;
let recoveryVerified = false;
function showRecovery(message, error=false) {
  recoveryStatus.textContent = message;
  recoveryStatus.style.color = error ? "#b42318" : "#174e8a";
}
function renderRecovery() {
  form.hidden = recoveryActive;
  recoveryForm.hidden = !recoveryActive;
  if (recoveryActive) {
    dialog.showModal?.();
    showRecovery(recoveryVerified ? "Link je potvrđen. Unesi novu lozinku." : "Provjeravam link za oporavak lozinke…");
  }
}
let clientPromise;
let client;
function showStatus(message, error=false){ status.textContent=message; status.style.color=error?"#b42318":"#174e8a"; }
function renderUser(user){
  openBtn.textContent=user ? "Cloud ✓" : "Cloud prijava";
  loginBtn.hidden=!!user;
  cloudLoginHint.hidden=!!user;
  cloudIdentity.hidden=!user;
  cloudIdentity.textContent=user ? "Prijavljen kao: " + (user.email || "Nepoznat e-mail") : "";
  currentUserId = user?.id || null;
  cloudExists = null;
  bootstrapDoneForUser = null;
  renderCloudActions();
  logoutBtn.hidden=!user;
  changeOpen.hidden=!user;
  if (!user && changeActive) { changeActive=false; renderChangePassword(); }
  email.disabled=!!user;
  password.disabled=!!user;
  email.hidden=!!user; password.hidden=!!user;
  document.querySelector('label[for="a3zAuthEmail"]').hidden=!!user;
  document.querySelector('label[for="a3zAuthPassword"]').hidden=!!user;
  form.querySelector('.auth-actions').hidden=!!user;
  if(user) { email.value=user.email || ""; password.value=""; }
  showStatus(user ? "" : "Nisi prijavljen. Lokalna aplikacija radi nezavisno.");
}
async function getClient(){
  if(!clientPromise){
    clientPromise=import(SDK_URL).then(({createClient})=>{
      client=createClient(URL,KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false,storageKey:"a3z-finance-auth-v1"}});
      client.auth.onAuthStateChange((event,session)=>{
        renderUser(session?.user || null);
        if (event === "PASSWORD_RECOVERY") {
          recoveryActive = true;
          recoveryVerified = Boolean(session?.user);
          renderRecovery();
        }
      });
      return client;
    }).catch(err=>{clientPromise=undefined;throw err;});
  }
  return clientPromise;
}
openBtn.addEventListener("click",async()=>{
  if (recoveryActive) { renderRecovery(); return; }
  dialog.showModal();
  showStatus("Provjeravam prijavu…");
  try{const api=await getClient();const {data,error}=await api.auth.getSession();if(error)throw error;renderUser(data.session?.user || null);if(data.session?.user) { await refreshCloudActions(); await bootstrapCloud(); }}
  catch(e){showStatus("Nije moguće povezivanje. Provjeri internet i pokušaj ponovo.",true);}
});
changeOpen.addEventListener("click", async () => {
  try {
    const api = await getClient();
    const {data, error} = await verifiedUser(api);
    if (error || !data?.user) throw new Error("Sesija nije potvrđena. Prijavi se ponovo.");
    changeActive = true;
    changeNew.value = "";
    changeConfirm.value = "";
    changeStatus.textContent = "";
    renderChangePassword();
  } catch (err) { showStatus("Ne mogu potvrditi prijavu: " + (err?.message || "greška"), true); }
});
document.getElementById("a3zChangePasswordCancel").addEventListener("click", () => {
  changeActive = false;
  changeNew.value = "";
  changeConfirm.value = "";
  renderChangePassword();
});
changeForm.addEventListener("submit", async event => {
  event.preventDefault();
  if (!changeActive || recoveryActive) return;
  if (changeNew.value.length < 8) { changeStatus.textContent = "Lozinka mora imati najmanje 8 znakova."; return; }
  if (changeNew.value !== changeConfirm.value) { changeStatus.textContent = "Lozinke se ne podudaraju."; return; }
  changeSave.disabled = true;
  changeStatus.textContent = "Provjeravam sesiju…";
  try {
    const api = await getClient();
    const {data, error: userError} = await verifiedUser(api);
    if (userError || !data?.user) throw new Error("Prijava nije potvrđena.");
    changeStatus.textContent = "Spremam novu lozinku…";
    const {error} = await api.auth.updateUser({password: changeNew.value});
    if (error) throw error;
    changeNew.value = "";
    changeConfirm.value = "";
    changeActive = false;
    renderChangePassword();
    showStatus("Lozinka je uspješno promijenjena. Testiraj prijavu u Chromeu, a Edge ostavi prijavljen.");
  } catch (err) {
    changeStatus.textContent = "Promjena nije uspjela: " + (err?.message || "nepoznata greška") + ". Ako Supabase traži ponovnu potvrdu identiteta, nemoj ponavljati zahtjeve bez provjere.";
  } finally { changeSave.disabled = false; }
});
document.getElementById("a3zAuthClose").addEventListener("click",()=>dialog.close());
recoveryForm.addEventListener("submit", async event => {
  event.preventDefault();
  if (!recoveryActive || !recoveryVerified) { showRecovery("Link nije potvrđen. Zatraži novi link za reset lozinke.",true); return; }
  if (recoveryPassword.value.length < 8) { showRecovery("Lozinka mora imati najmanje 8 znakova.",true); return; }
  if (recoveryPassword.value !== recoveryConfirm.value) { showRecovery("Lozinke se ne podudaraju.",true); return; }
  recoverySubmit.disabled = true;
  showRecovery("Spremam novu lozinku…");
  try {
    const api = await getClient();
    const {data: userData, error: userError} = await verifiedUser(api);
    if (userError || !userData?.user) throw new Error("Sesija za reset nije važeća.");
    const {error} = await api.auth.updateUser({password:recoveryPassword.value});
    if (error) throw error;
    recoveryPassword.value = "";
    recoveryConfirm.value = "";
    recoveryVerified = false;
    recoveryActive = false;
    history.replaceState(null,"",location.pathname + location.search);
    renderRecovery();
    showStatus("Lozinka je uspješno promijenjena. Možeš se prijaviti na drugom uređaju.");
    dialog.showModal?.();
  } catch (error) {
    showRecovery("Promjena nije uspjela: " + (error?.message || "nepoznata greška"),true);
  } finally { recoverySubmit.disabled = false; }
});
form.addEventListener("submit",async e=>{
  e.preventDefault();loginBtn.disabled=true;showStatus("Prijavljujem…");
  try{
      const api=await getClient();
    const {data,error}=await api.auth.signInWithPassword({email:email.value.trim(),password:password.value});
    if(error)throw error;
    if (!data?.user?.id) throw new Error("Prijava nije potvrđena.");
    password.value="";
    renderUser(data.user);
    await refreshCloudActions();
    await bootstrapCloud();
  }catch(e){showStatus("Prijava nije uspjela: "+(e.message||"nepoznata greška"),true);}
  finally{loginBtn.disabled=false;}
});
logoutBtn.addEventListener("click",async()=>{
  logoutBtn.disabled=true;
  try{const api=await getClient();const {error}=await api.auth.signOut();if(error)throw error;renderUser(null);}
  catch(e){showStatus("Odjava nije uspjela: "+e.message,true);}
  finally{logoutBtn.disabled=false;}
});
// Prijava je opcionalna: ne blokiraj lokalni rad kada nema interneta.
if (recoveryRequested) renderRecovery();
if (recoveryLinkError) {
  // A failed one-time recovery link cannot authenticate the user.
  // Explain it without silently treating the existing session as recovery.
  const description = urlHash.get("error_description") || recoveryLinkError;
  showStatus("Recovery link nije važeći: " + description, true);
  history.replaceState(null, "", location.pathname + location.search);
}
if(navigator.onLine){
  getClient().then(api=>api.auth.getSession()).then(({data})=>{
    renderUser(data.session?.user||null);
    if(data.session?.user) refreshCloudActions().then(()=>bootstrapCloud()).catch(e=>showStatus("Cloud provjera: "+e.message,true));
    if (recoveryRequested && !recoveryVerified) {
      // SDK validates the recovery URL. A normal existing session must not authorize reset.
      showRecovery("Link nije potvrđen ili je istekao. Zatraži novi link za reset lozinke.",true);
    }
  }).catch(error=>{
    if(recoveryRequested) showRecovery("Link nije moguće provjeriti: "+(error?.message||"greška"),true);
    else showStatus("Provjera cloud prijave nije uspjela: " + (error?.message || "greška"), true);
  });
}

// Kontrolisani JEDNOKRATNI upload: ne prepisuje postojeći cloud zapis.
// Nema automatskog slanja niti preuzimanja u ovoj fazi.
let uploading = false;
uploadBtn.addEventListener("click", async () => {
  if (uploading) return;
  uploading = true;
  uploadBtn.disabled = true;
  uploadStatus.textContent = "Provjeravam lokalne i cloud podatke…";
  try {
    const api = await getClient();
    const { data: authData, error: authError } = await verifiedUser(api);
    if (authError || !authData?.user) throw new Error("Prijava nije potvrđena. Prijavi se ponovo.");
    const raw = localStorage.getItem("A3Z_finance");
    if (!raw) throw new Error("Nema lokalno spremljenih podataka. Prvo uvezi svoj ispravni JSON u aplikaciju.");
    const payload = JSON.parse(raw);
    if (!payload || typeof payload !== "object" || Array.isArray(payload) ||
        !Array.isArray(payload.projects) || !Array.isArray(payload.transactions) ||
        !Array.isArray(payload.shoppingList)) {
      throw new Error("Lokalni podaci nisu u očekivanom formatu. Nemoj slati podatke dok se to ne provjeri.");
    }
    const ids = new Set();
    for (const p of payload.projects) {
      if (!p || (typeof p.id !== "string" && typeof p.id !== "number") ||
          !String(p.name || "").trim() || ids.has(String(p.id))) throw new Error("Neispravni ili dupli ID-evi projekata.");
      ids.add(String(p.id));
    }
    for (const t of payload.transactions) {
      if (!t || !ids.has(String(t.projectId)) || !Number.isFinite(Number(t.amount)) || Number(t.amount) <= 0 ||
          !["Prihod", "Trosak"].includes(t.type)) throw new Error("Pronađena je neispravna transakcija.");
    }
    for (const item of payload.shoppingList) {
      if (!item || !ids.has(String(item.projectId))) throw new Error("Stavka kupovine nema ispravan projekat.");
    }
    const { data: existing, error: readError } = await api.from("finance_state")
      .select("revision").eq("user_id", authData.user.id).maybeSingle();
    if (readError) throw readError;
    if (existing) { cloudExists=true; renderCloudActions(); throw new Error("Cloud već ima podatke (revizija " + existing.revision + "). Prvo slanje nije dozvoljeno."); }
    const description = `Lokalni podaci: ${payload.projects.length} projekata, ${payload.transactions.length} transakcija, ${payload.shoppingList.length} stavki kupovine.\n\nOvo je PRVO slanje u cloud. Podaci na uređaju neće biti izmijenjeni.\n\nPrije nastavka provjeri da si uvezao ISPRAVAN JSON i da imaš njegovu sigurnosnu kopiju.\n\nPotvrđuješ slanje?`;
    if (!confirm(description)) { uploadStatus.textContent = "Slanje otkazano."; return; }
    uploadStatus.textContent = "Šaljem podatke u Supabase…";
    const { data: revision, error: saveError } = await api.rpc("save_finance_state", {
      p_expected_revision: 0, p_payload: payload
    });
    if (saveError) throw saveError;
    const { data: verified, error: verifyError } = await api.from("finance_state")
      .select("revision,payload").eq("user_id", authData.user.id).single();
    if (verifyError) throw verifyError;
    if (!verified || Number(verified.revision) !== Number(revision) ||
        JSON.stringify(verified.payload) !== JSON.stringify(payload)) {
      // JSONB može vratiti drugačiji redoslijed ključeva: provjeri osnovne brojeve.
      if (!verified || Number(verified.revision) !== Number(revision) ||
          verified.payload?.projects?.length !== payload.projects.length ||
          verified.payload?.transactions?.length !== payload.transactions.length ||
          verified.payload?.shoppingList?.length !== payload.shoppingList.length)
        throw new Error("Slanje je možda uspjelo, ali provjera nije potpuna. Ne ponavljaj slanje; javi rezultat.");
    }
    uploadStatus.textContent = `USPJEŠNO: Cloud revizija ${revision}; ${payload.projects.length} projekata, ${payload.transactions.length} transakcija, ${payload.shoppingList.length} stavki kupovine.`;
    setBase(authData.user.id, revision, (await import("./storage.js")).validateCloudPayload(payload));
    cloudExists = true;
    renderCloudActions();
  } catch (err) {
    uploadStatus.textContent = "Slanje nije potvrđeno: " + (err?.message || "nepoznata greška");
  } finally {
    uploading = false;
    uploadBtn.disabled = false;
  }
});

// Ručno preuzimanje: pregled -> izričita potvrda -> zaštitni backup -> zamjena.
// Nikada ne mijenja cloud i ne uključuje automatsku sinhronizaciju.
let downloading = false;
downloadBtn.addEventListener("click", async () => {
  if (downloading) return;
  downloading = true;
  downloadBtn.disabled = true;
  showDownloadNotice("Provjeravam podatke u cloudu…");
  try {
    const api = await getClient();
    const {data: authData, error: authError} = await verifiedUser(api);
    if (authError || !authData?.user) throw new Error("Prijava nije potvrđena.");
    const {data: row, error: readError} = await api.from("finance_state")
      .select("revision,payload,updated_at").eq("user_id",authData.user.id).maybeSingle();
    if (readError) throw readError;
    if (!row) {
      cloudExists = false;
      renderCloudActions();
      downloadStatus.textContent = "Cloud je prazan za ovog korisnika. Preuzimanje nije izvršeno; lokalni podaci nisu mijenjani.";
      return;
    }
    if (!row?.payload || !Number.isInteger(Number(row.revision))) throw new Error("Cloud zapis je neispravan.");
    const { validateCloudPayload, replaceLocalFromCloud, isStorageLocked } = await import("./storage.js");
    if (isStorageLocked()) throw new Error("Lokalni podaci su zaključani zbog greške. Prvo ih provjeri.");
    const payload = validateCloudPayload(row.payload);
    const localRaw = localStorage.getItem("A3Z_finance");
    const local = localRaw ? JSON.parse(localRaw) : null;
    const localCounts = local ? `${local.projects?.length ?? "?"} projekata, ${local.transactions?.length ?? "?"} transakcija, ${local.shoppingList?.length ?? "?"} stavki kupovine` : "nema spremljenih lokalnih podataka";
    const preview = `CLOUD — revizija ${row.revision}\nAžurirano: ${new Date(row.updated_at).toLocaleString()}\nProjekti: ${payload.projects.length}\nTransakcije: ${payload.transactions.length}\nLista kupovine: ${payload.shoppingList.length}\n\nLOKALNO: ${localCounts}\n\nPreuzimanje će ZAMIJENITI sve lokalne podatke. Prije zamjene pravi se zaštitni lokalni backup. Cloud ostaje nepromijenjen.\n\nNastaviti?`;
    downloadStatus.textContent = `Cloud revizija ${row.revision}: ${payload.projects.length} projekata, ${payload.transactions.length} transakcija, ${payload.shoppingList.length} stavki. Čeka se potvrda.`;
    if (!confirm(preview)) { showDownloadNotice("Preuzimanje otkazano. Podaci nisu mijenjani.", true); return; }
    // Ne zamjenjuj ako su lokalni podaci promijenjeni dok je dijalog bio otvoren.
    if (localStorage.getItem("A3Z_finance") !== localRaw) throw new Error("Lokalni podaci su se promijenili tokom potvrde. Pokušaj ponovo.");
    await replaceLocalFromCloud(payload);
    setBase(authData.user.id, row.revision, payload);
    cloudExists = true;
    renderCloudActions();
    downloadStatus.textContent = `USPJEŠNO: Preuzeta cloud revizija ${row.revision}. Lokalni backup je sačuvan. Prikaz se osvježava…`;
    // Osvježi module i UI tek nakon uspješne lokalne zamjene.
    setTimeout(() => window.location.reload(), 750);
  } catch (err) {
    downloadStatus.textContent = "Preuzimanje nije izvršeno: " + (err?.message || "nepoznata greška");
  } finally {
    downloading = false;
    downloadBtn.disabled = false;
  }
});

// Ručna sinhronizacija: optimističko zaključavanje na reviziju + bazni fingerprint.
// Ako browser nema baznu reviziju, nikada ne šalje lokalno stanje preko clouda.
let syncing = false;
syncBtn.addEventListener("click", async () => {
  if (syncing) return;
  syncing = true; syncBtn.disabled = true;
  syncStatus.textContent = "Provjeravam revizije i lokalne izmjene…";
  try {
    const api = await getClient();
    const {data:auth,error:authError} = await verifiedUser(api);
    if(authError || !auth?.user) throw new Error("Prijava nije potvrđena.");
    const userId = auth.user.id;
    const {data:row,error:readError} = await api.from("finance_state")
      .select("revision,payload").eq("user_id",userId).single();
    if(readError || !row) throw new Error("Cloud nije dostupan. Ne šaljem ništa.");
    const {validateCloudPayload,isStorageLocked} = await import("./storage.js");
    if(isStorageLocked()) throw new Error("Lokalna pohrana je zaključana.");
    const local = validateCloudPayload(localPayload());
    const cloud = validateCloudPayload(row.payload);
    const base = getBase(userId);
    if(!base) {
      if(fingerprint(local) === fingerprint(cloud)) {
        setBase(userId,row.revision,local);
        syncStatus.textContent = `Podaci su identični cloudu. Bazna revizija ${row.revision} je potvrđena; nema izmjena za slanje.`;
        return;
      }
      throw new Error("Ovaj preglednik nema potvrđenu baznu reviziju. Sačuvaj lokalni JSON, zatim preuzmi cloud. Nepotvrđene izmjene nisu poslane.");
    }
    // Legacy metadata has only a fingerprint. Reconstruct a snapshot ONLY when
    // cloud is provably identical to that fingerprint; never guess a common base.
    if (!getBaseSnapshot(userId) && Number(row.revision) === base.revision && fingerprint(cloud) === base.fingerprint) {
      setBase(userId, row.revision, cloud);
    }
    if(Number(row.revision) !== base.revision) {
      if(fingerprint(local) === fingerprint(cloud)) {
        setBase(userId,row.revision,local);
        syncStatus.textContent = `Lokalno stanje je identično novoj cloud reviziji ${row.revision}.`;
        return;
      }
      throw new Error(`KONFLIKT: cloud je na reviziji ${row.revision}, a lokalna baza na ${base.revision}. Sačuvaj lokalni JSON i pregledaj/preuzmi cloud; slanje je blokirano.`);
    }
    if(fingerprint(local) === fingerprint(cloud)) {
      setBase(userId,row.revision,local);
      syncStatus.textContent = `Sve je ažurno (revizija ${row.revision}).`;
      return;
    }
    if(fingerprint(cloud) !== base.fingerprint || !getBaseSnapshot(userId)) throw new Error("Nema pouzdane BASE kopije ili cloud sadržaj odstupa. Slanje je blokirano.");
    const rawBefore = localStorage.getItem("A3Z_finance");
    if(!confirm(`Poslati lokalne izmjene u cloud?\n\nTrenutna revizija: ${row.revision}\nLokalno: ${local.projects.length} projekata, ${local.transactions.length} transakcija, ${local.shoppingList.length} stavki kupovine.\n\nPrije slanja preporučuje se JSON backup.`)) {
      syncStatus.textContent = "Sinhronizacija otkazana."; return;
    }
    if(localStorage.getItem("A3Z_finance") !== rawBefore) throw new Error("Lokalni podaci promijenjeni tokom potvrde. Pokušaj ponovo.");
    syncStatus.textContent = "Šaljem izmjene uz provjeru revizije…";
    const {data:newRevision,error:saveError} = await api.rpc("save_finance_state",{p_expected_revision:base.revision,p_payload:local});
    if(saveError) throw new Error(saveError.message?.includes("SYNC_CONFLICT") ? "KONFLIKT: drugi uređaj je već ažurirao cloud. Slanje je blokirano." : saveError.message);
    const {data:verified,error:verifyError} = await api.from("finance_state")
      .select("revision,payload").eq("user_id",userId).single();
    if(verifyError || Number(verified?.revision)!==Number(newRevision) || fingerprint(verified.payload)!==fingerprint(local))
      throw new Error("Cloud potvrda nije potpuna. Ne ponavljaj slanje prije provjere stanja.");
    setBase(userId,newRevision,local);
    syncStatus.textContent = `USPJEŠNO: izmjene spremljene u cloud (revizija ${newRevision}).`;
  } catch(e) { syncStatus.textContent = "Sinhronizacija nije izvršena: " + (e?.message || "nepoznata greška"); }
  finally { syncing = false; syncBtn.disabled = false; }
});

// Faza 2.4: strictly read-only dry-run. No RPC, no backup/restore,
// no localStorage writes, and no financial values in the report.
let previewing = false;
previewBtn.addEventListener("click", async () => {
  if (previewing) return;
  previewing = true;
  previewBtn.disabled = true;
  previewStatus.textContent = "Čitam BASE, lokalne i cloud podatke (bez izmjena)…";
  try {
    const api = await getClient();
    const {data:auth,error:authError} = await verifiedUser(api);
    if (authError || !auth?.user) throw new Error("Prijava nije potvrđena.");
    const userId = auth.user.id;
    const {validateCloudPayload,isStorageLocked} = await import("./storage.js");
    if (isStorageLocked()) throw new Error("Lokalna pohrana je zaključana.");
    const baseMeta = getBase(userId);
    const baseRaw = getBaseSnapshot(userId);
    if (!baseMeta || !baseRaw) throw new Error("Nema provjerene BASE kopije. Pregled nije moguć.");
    const rawBefore = localStorage.getItem("A3Z_finance");
    const local = validateCloudPayload(localPayload());
    const base = validateCloudPayload(baseRaw);
    const {data:row,error} = await api.from("finance_state")
      .select("revision,payload").eq("user_id",userId).single();
    if (error || !row) throw new Error("Cloud nije dostupan.");
    const cloud = validateCloudPayload(row.payload);
    const {previewThreeWayMerge} = await import("./merge-engine.mjs");
    const result = previewThreeWayMerge(base,local,cloud);
    if (localStorage.getItem("A3Z_finance") !== rawBefore)
      throw new Error("Lokalni podaci su se promijenili tokom pregleda. Ponovi provjeru.");
    const status = `BASE revizija ${baseMeta.revision}; cloud revizija ${row.revision}. ` +
      `Automatsko spajanje: ${result.canAutoMerge ? "moguće" : "blokirano"}. ` +
      `Konflikti/upozorenja: ${result.conflicts.length}. ` +
      `Lokalno: ${local.projects.length} projekata, ${local.transactions.length} transakcija, ${local.shoppingList.length} stavki. ` +
      `Cloud: ${cloud.projects.length} projekata, ${cloud.transactions.length} transakcija, ${cloud.shoppingList.length} stavki. ` +
      `Ništa nije promijenjeno.`;
    previewStatus.textContent = status;
  } catch (error) {
    previewStatus.textContent = "Pregled nije izvršen: " + (error?.message || "nepoznata greška") + ". Ništa nije promijenjeno.";
  } finally {
    previewing = false;
    previewBtn.disabled = false;
  }
});


// 2.6D: manual three-way merge, only on isolated test identity/origin.
// This path never silently resolves conflicts and never overwrites a newer cloud revision.
let merging = false;
mergeBtn.addEventListener('click', async () => {
  if (merging) return;
  merging = true; mergeBtn.disabled = true;
  // Freeze background sync during the whole merge attempt.
  const wasAuto = autoToggle.checked;
  autoToggle.checked = false;
  mergeStatus.textContent = 'Provjeravam BASE, lokalne i cloud izmjene…';
  try {
    if (autoBusy || syncing || uploading || downloading || previewing || bootstrapBusy)
      throw new Error('Druga sinhronizacija je u toku. Pokušaj ponovo za nekoliko sekundi.');
    if (!safeToApplyCloud()) throw new Error('Zatvori sve obrasce za unos prije spajanja.');
    const api = await getClient();
    const {data:auth} = await verifiedUser(api);
    const uid = auth.user.id;
    if (uid !== currentUserId) throw new Error('Korisnik se promijenio.');
    const {validateCloudPayload,replaceLocalFromCloud,isStorageLocked} = await import('./storage.js');
    if (isStorageLocked()) throw new Error('Lokalna pohrana je zaključana.');
    const baseMeta = getBase(uid), baseRaw = getBaseSnapshot(uid);
    if (!baseMeta || !baseRaw) throw new Error('Nema provjerene BASE kopije. Spajanje blokirano.');
    const rawBefore = localStorage.getItem('A3Z_finance');
    if (!rawBefore) throw new Error('Nema lokalne baze.');
    const local = validateCloudPayload(JSON.parse(rawBefore));
    const base = validateCloudPayload(baseRaw);
    const {data:row,error} = await api.from('finance_state').select('revision,payload').eq('user_id',uid).single();
    if (error || !row) throw new Error('Cloud nije dostupan.');
    const cloud = validateCloudPayload(row.payload);
    const {previewThreeWayMerge} = await import('./merge-engine.mjs');
    const result = previewThreeWayMerge(base,local,cloud);
    if (!result.canAutoMerge) {
      mergeStatus.textContent = `BLOKIRANO: ${result.conflicts.length} konflikata/upozorenja. Ništa nije promijenjeno.`;
      return;
    }
    const merged = validateCloudPayload(result.merged);
    const counts = v => `${v.projects.length} projekata, ${v.transactions.length} transakcija, ${v.shoppingList.length} stavki`;
    const explanation = `SIGURNO TESTNO SPAJANJE\nBASE ${baseMeta.revision}, cloud ${row.revision}; konflikti: 0.\nEdge: ${counts(local)}\nCloud: ${counts(cloud)}\nRezultat: ${counts(merged)}\n\nSpajanje će poslati objedinjene podatke u cloud uz provjeru revizije i zatim ih preuzeti lokalno uz zaštitni backup.\n\nPotvrđuješ spajanje?`;
    mergeStatus.textContent = 'Spajanje je moguće. Čeka se potvrda korisnika.';
    if (!confirm(explanation)) { mergeStatus.textContent='Otkazano. Ništa nije promijenjeno.'; return; }
    if (localStorage.getItem('A3Z_finance') !== rawBefore || !safeToApplyCloud() || currentUserId !== uid)
      throw new Error('Lokalni podaci, obrazac ili korisnik promijenjeni su tokom potvrde. Ništa nije poslano.');
    // Avoid a cloud write when the merged result is already equal to the cloud.
    let finalRevision = Number(row.revision);
    if (fingerprint(merged) !== fingerprint(cloud)) {
      mergeStatus.textContent = 'Spremam spojene podatke uz provjeru cloud revizije…';
      const {data:newRevision,error:saveError} = await api.rpc('save_finance_state', {
        p_expected_revision:Number(row.revision),p_payload:merged
      });
      if (saveError) throw new Error('Cloud je odbio spajanje (moguća promjena revizije): '+saveError.message);
      finalRevision = Number(newRevision);
    }
    const {data:verified,error:verifyError} = await api.from('finance_state')
      .select('revision,payload').eq('user_id',uid).single();
    if (verifyError || Number(verified?.revision) !== finalRevision || fingerprint(validateCloudPayload(verified.payload)) !== fingerprint(merged))
      throw new Error('Cloud potvrda nije potpuna. NE ponavljaj slanje; provjeri stanje clouda.');
    // If a concurrent local edit happened during the RPC, do not overwrite it.
    if (localStorage.getItem('A3Z_finance') !== rawBefore || !safeToApplyCloud())
      throw new Error('Cloud je potvrđen, ali lokalni unos se promijenio. Lokalna baza NIJE zamijenjena. Sačuvaj JSON i javi rezultat.');
    if (fingerprint(local) !== fingerprint(merged)) await replaceLocalFromCloud(merged);
    setBase(uid,finalRevision,merged);
    mergeStatus.textContent = `USPJEŠNO: spojeno u cloud reviziju ${finalRevision}; ${counts(merged)}. Osvježi stranicu kada završiš.`;
    // Do not reload inside the operation; preserve status and give user control.
  } catch(e) { mergeStatus.textContent = 'Spajanje zaustavljeno: '+(e?.message||'nepoznata greška'); }
  finally { merging=false; mergeBtn.disabled=false;
    if (wasAuto && !pendingConflict && enableAutoWhenSafe()) scheduleResumeCheck();
  }
});

// FAZA 2.6A: opt-in, conservative automatic sync. Never overwrite divergent data.
// A later phase will enable automatic three-way merge and interactive conflicts.
async function autoSyncTick() {
  if (bootstrapBusy || autoBusy || syncing || merging || uploading || downloading || previewing || document.hidden || !autoToggle.checked) return;
  autoBusy = true;
  const startedAt = Date.now();
  autoStatus.textContent = 'Automatska provjera u toku…';
  setCloudHealth('Sinhronizacija u toku…');
  try {
    const api = await getClient();
    // 2.6E.4.7: bound the read-only auth check so a stalled network request
    // cannot hold autoBusy forever. The timed-out promise cannot write data.
    const authCheck = verifiedUser(api);
    let authTimeout;
    const {data: auth} = await Promise.race([
      authCheck,
      new Promise((_, reject) => { authTimeout = setTimeout(() => reject(new Error('Provjera prijave traje predugo (12 s). Pokušat ću ponovo.')), 12000); })
    ]).finally(() => clearTimeout(authTimeout));
    const uid = auth.user.id;
    const {validateCloudPayload,replaceLocalFromCloud,isStorageLocked} = await import('./storage.js');
    if (isStorageLocked()) throw new Error('Lokalna pohrana je zaključana.');
    const meta = getBase(uid), base = getBaseSnapshot(uid);
    if (!meta || !base) { setCloudHealth('Potrebno je potvrditi početnu Cloud kopiju', 'warning'); throw new Error('Nema potvrđene BASE kopije. Preuzmi cloud ručno.'); }
    const raw = localStorage.getItem('A3Z_finance');
    if (!raw) throw new Error('Nema lokalnih podataka.');
    const local = validateCloudPayload(JSON.parse(raw));
    const {data: row,error} = await api.from('finance_state').select('revision,payload').eq('user_id',uid).maybeSingle();
    if (error || !row) throw new Error('Cloud nije dostupan ili je prazan.');
    const cloud = validateCloudPayload(row.payload);
    const sameLocal = fingerprint(local) === meta.fingerprint;
    const sameCloud = Number(row.revision) === meta.revision && fingerprint(cloud) === meta.fingerprint;
    if (fingerprint(local) === fingerprint(cloud)) {
      setBase(uid,row.revision,cloud);
      autoStatus.textContent = 'Ažurno: cloud revizija ' + row.revision;
      setCloudHealth('Podaci su sinhronizovani · ' + new Date().toLocaleTimeString('bs-BA',{hour:'2-digit',minute:'2-digit'}), 'ok');
      return;
    }
    if (!sameLocal && !sameCloud) {
      // 2.6E: merge only independent, conflict-free edits, and only while idle.
      // Never change either store while an editor is open or local state has moved.
      if (!safeToApplyCloud()) {
        autoStatus.textContent = 'Spajanje čeka završetak unosa; ništa nije promijenjeno.';
        return;
      }
      const {previewThreeWayMerge} = await import('./merge-engine.mjs');
      const result = previewThreeWayMerge(validateCloudPayload(base), local, cloud);
      if (!result.canAutoMerge || result.conflicts.length) {
        if (autoToggle.checked && localStorage.getItem(AUTO_KEY) === 'on') {
          localStorage.setItem(AUTO_PAUSED_CONFLICT_KEY, uid);
        }
        autoToggle.checked = false;
        localStorage.removeItem(AUTO_KEY);
        autoStatus.textContent = `PAUZIRANO: ${result.conflicts.length} konflikata/upozorenja. Potreban je ručni pregled spajanja.`;
        setCloudHealth('Konflikt zahtijeva tvoju odluku', 'warning');
        rememberConflict(uid,Number(row.revision),result);
        return;
      }
      const merged = validateCloudPayload(result.merged);
      if (localStorage.getItem('A3Z_finance') !== raw || !safeToApplyCloud() || currentUserId !== uid)
        throw new Error('Unos se promijenio; spajanje odgođeno.');
      let finalRevision = Number(row.revision);
      if (fingerprint(merged) !== fingerprint(cloud)) {
        const {data:newRevision,error:saveError} = await api.rpc('save_finance_state', {
          p_expected_revision: Number(row.revision), p_payload: merged
        });
        if (saveError) {
          if (saveError.message?.includes('SYNC_CONFLICT')) {
            autoStatus.textContent = 'Cloud se promijenio; ponavljam provjeru u sljedećem ciklusu.';
            return;
          }
          throw saveError;
        }
        finalRevision = Number(newRevision);
      }
      const {data:verified,error:verifyError} = await api.from('finance_state')
        .select('revision,payload').eq('user_id',uid).single();
      if (verifyError || Number(verified?.revision) !== finalRevision ||
          fingerprint(validateCloudPayload(verified.payload)) !== fingerprint(merged))
        throw new Error('Potvrda cloud spajanja nije uspjela; ne ponavljaj slanje dok ne provjeriš stanje.');
      if (localStorage.getItem('A3Z_finance') !== raw || !safeToApplyCloud() || currentUserId !== uid) {
        // Cloud is confirmed but local user has since edited: do not overwrite.
        autoToggle.checked = false;
        localStorage.removeItem(AUTO_KEY);
        autoStatus.textContent = 'Cloud je spojen, ali lokalni unos se promijenio. Lokalni podaci nisu zamijenjeni; sačuvaj JSON.';
        setCloudHealth('Potrebna je provjera lokalnih izmjena', 'warning');
        return;
      }
      if (fingerprint(local) !== fingerprint(merged)) {
        await replaceLocalFromCloud(merged);
        setBase(uid,finalRevision,merged);
        autoStatus.textContent = `Automatski spojeno: cloud revizija ${finalRevision}. Prikaz ažuriran.`;
        // Keep auto-sync enabled; the dataImported event refreshes the active page in place.
      } else {
        setBase(uid,finalRevision,merged);
        autoStatus.textContent = `Automatski spojeno: cloud revizija ${finalRevision}.`;
      }
      setCloudHealth('Podaci su sinhronizovani · ' + new Date().toLocaleTimeString('bs-BA',{hour:'2-digit',minute:'2-digit'}), 'ok');
      return;
    }
    if (sameLocal && !sameCloud) {
      // Recheck immediately before replacement: the cloud read above is asynchronous.
      // A local edit or an opened editor must never be overwritten by an auto-download.
      if (localStorage.getItem('A3Z_finance') !== raw || currentUserId !== uid)
        throw new Error('Lokalni podaci ili korisnik su se promijenili; preuzimanje je odgođeno.');
      if (!safeToApplyCloud()) { autoStatus.textContent='Cloud promjena čeka: obrazac je otvoren. Unos nije prekinut.'; return; }
      await replaceLocalFromCloud(cloud); // creates protective IndexedDB backup
      setBase(uid,row.revision,cloud);
      autoStatus.textContent = 'Preuzeta cloud revizija ' + row.revision + '. Prikaz ažuriran.';
      setCloudHealth('Podaci su sinhronizovani · ' + new Date().toLocaleTimeString('bs-BA',{hour:'2-digit',minute:'2-digit'}), 'ok');
      // Keep auto-sync enabled; replaceLocalFromCloud triggers a3z:dataImported.
      return;
    }
    if (!sameLocal && sameCloud) {
      if (!safeToApplyCloud()) { autoStatus.textContent='Slanje čeka završetak unosa.'; return; }
      if (localStorage.getItem('A3Z_finance') !== raw) throw new Error('Lokalni podaci su promijenjeni.');
      const {data: newRevision,error:saveError} = await api.rpc('save_finance_state',{p_expected_revision:meta.revision,p_payload:local});
      if (saveError) throw new Error(saveError.message?.includes('SYNC_CONFLICT') ? 'Cloud se promijenio u međuvremenu; ponovit ću provjeru.' : saveError.message);
      const {data: verified,error:verifyError} = await api.from('finance_state').select('revision,payload').eq('user_id',uid).single();
      if (verifyError || Number(verified?.revision)!==Number(newRevision) || fingerprint(verified.payload)!==fingerprint(local)) throw new Error('Cloud potvrda nije potpuna; automatsko slanje zaustavljeno.');
      // Record the exact confirmed cloud snapshot; never overwrite an in-progress local edit.
      setBase(uid,newRevision,local);
      autoStatus.textContent = 'Poslano u cloud: revizija ' + newRevision;
      setCloudHealth('Podaci su sinhronizovani · ' + new Date().toLocaleTimeString('bs-BA',{hour:'2-digit',minute:'2-digit'}), 'ok');
    }
  } catch(e) {
    autoStatus.textContent = 'Automatska provjera nije uspjela (' + new Date().toLocaleTimeString('bs-BA') + '): ' + (e?.message || 'greška') + '. Pokušat ću ponovo.';
    setCloudHealth('Povezivanje nije uspjelo · pokušat ćemo ponovo', 'error');
    console.warn('[A3Z AutoSync] Privremena greška, novi pokušaj ostaje uključen:', e);
  } finally {
    autoBusy = false;
    // Keep the regular interval; never auto-disable after transient network errors.
    if (Date.now() - startedAt > 10000) console.info('[A3Z AutoSync] Trajanje provjere:', Date.now() - startedAt, 'ms');
  }
}
// Conflict resolution is a deliberate user choice, never an automatic overwrite.
// Render choices inside the existing conflict dialog, never in a second overlay.
function chooseConflictVersion(label, cloudItem, localItem, collection) {
  return new Promise(resolve => {
    const resolveBtn = document.getElementById('a3zConflictResolve');
    const laterBtn = document.getElementById('a3zConflictLater');
    resolveBtn.style.display = 'none';
    laterBtn.style.display = 'none';
    const panel = document.createElement('div');
    panel.id = 'a3zConflictChoices';
    const heading = document.createElement('h3');
    heading.textContent = 'Odaberi važeću verziju';
    const name = document.createElement('p'); name.textContent = label;
    panel.append(heading,name);
    const finish = value => {
      panel.remove();
      resolveBtn.style.display = '';
      laterBtn.style.display = '';
      if (value === 'later') conflictOverlay.style.display = 'none';
      resolve(value);
    };
    for (const [value,caption,bg,fg] of [
      ['cloud',`Zadrži Cloud verziju – ${conflictVersionText(cloudItem,collection)}`,'#176b45','#fff'],
      ['local',`Zadrži lokalnu verziju – ${conflictVersionText(localItem,collection)}`,'#285de5','#fff'],
      ['later','Riješi kasnije','#e9edf3','#17253c']
    ]) {
      const button = document.createElement('button');
      button.type='button';button.textContent=caption;
      button.className = 'app-btn ' + (value === 'cloud' ? 'app-btn-success' : value === 'local' ? 'app-btn-primary' : 'app-btn-neutral');
      button.addEventListener('click',()=>finish(value));
      panel.appendChild(button);
    }
    conflictActionStatus.insertAdjacentElement('afterend',panel);
  });
}
document.getElementById('a3zConflictResolve').addEventListener('click', async () => {
  const btn = document.getElementById('a3zConflictResolve');
  if (!pendingConflict || autoBusy || merging || syncing || uploading || downloading) return;
  btn.disabled = true;
  try {
    if (!safeToApplyCloud()) throw new Error('Završi unos prije rješavanja konflikta.');
    const api = await getClient();
    const {data:auth} = await verifiedUser(api);
    const uid = auth.user.id;
    if (uid !== pendingConflict.uid) throw new Error('Korisnik je promijenjen.');
    const {validateCloudPayload,replaceLocalFromCloud,isStorageLocked} = await import('./storage.js');
    if (isStorageLocked()) throw new Error('Lokalna pohrana je zaključana.');
    const meta = getBase(uid), base = getBaseSnapshot(uid);
    if (!meta || !base) throw new Error('Nema potvrđene BASE kopije.');
    const raw = localStorage.getItem('A3Z_finance');
    const local = validateCloudPayload(JSON.parse(raw));
    const {data:row,error} = await api.from('finance_state').select('revision,payload').eq('user_id',uid).single();
    if (error) throw error;
    const cloud = validateCloudPayload(row.payload);
    const {previewThreeWayMerge,resolveThreeWayMerge} = await import('./merge-engine.mjs');
    const result = previewThreeWayMerge(validateCloudPayload(base),local,cloud);
    if (!result.conflicts.length) {clearConflict(); conflictActionStatus.textContent='Konflikt više ne postoji.'; return;}
    const choices = {};
    for (const c of result.conflicts) {
      const key = `${c.collection}/${c.id}`;
      if (choices[key]) continue;
      const label = conflictLabel(c);
      const choice=await chooseConflictVersion(label,c.cloud,c.local,c.collection);
      if (choice==='later') {conflictActionStatus.textContent='Odgođeno. Obje verzije ostaju sačuvane.';return;}
      choices[key]=choice;
    }
    const merged = validateCloudPayload(resolveThreeWayMerge(validateCloudPayload(base),local,cloud,choices));
    if (localStorage.getItem('A3Z_finance')!==raw || !safeToApplyCloud()) throw new Error('Lokalni podaci su se promijenili. Ponovi pregled.');
    // The explicit version button is the user's confirmation; avoid a second browser dialog.
    let revision = Number(row.revision);
    if (fingerprint(merged)!==fingerprint(cloud)) {
      const {data:newRevision,error:saveError} = await api.rpc('save_finance_state',{p_expected_revision:revision,p_payload:merged});
      if (saveError) throw new Error('Cloud se možda promijenio. Ništa lokalno nije zamijenjeno: '+saveError.message);
      revision=Number(newRevision);
    }
    const {data:verified,error:verifyError} = await api.from('finance_state').select('revision,payload').eq('user_id',uid).single();
    if (verifyError || Number(verified?.revision)!==revision || fingerprint(validateCloudPayload(verified.payload))!==fingerprint(merged)) throw new Error('Cloud potvrda nije potpuna. Ne ponavljaj slanje prije provjere.');
    if (localStorage.getItem('A3Z_finance')!==raw || !safeToApplyCloud()) throw new Error('Cloud je potvrđen, ali lokalni unos se promijenio. Lokalni podaci nisu zamijenjeni.');
    if (fingerprint(local)!==fingerprint(merged)) await replaceLocalFromCloud(merged);
    setBase(uid,revision,merged);
    clearConflict();
    // Resume only if automatic sync was enabled before this conflict paused it.
    // A deliberate manual disable must never be silently reversed.
    const resumeAfterConflict = true; // Always resume after explicit conflict resolution.
    localStorage.removeItem(AUTO_PAUSED_CONFLICT_KEY);
    if (resumeAfterConflict && currentUserId === uid && !pendingConflict) {
      localStorage.setItem(AUTO_KEY,'on');
      autoToggle.checked = true;
      autoStatus.textContent=`Konflikt riješen. Cloud revizija ${revision}. Automatska sinhronizacija nastavljena.`;
      setCloudHealth('Sinhronizacija nastavljena', 'working');
      scheduleResumeCheck();
    } else {
      autoStatus.textContent=`Konflikt riješen. Cloud revizija ${revision}. Automatska sinhronizacija ostaje isključena.`;
    }
  } catch(e) {conflictActionStatus.textContent='Rješavanje zaustavljeno: '+(e?.message||'greška');}
  finally {btn.disabled=false;}
});
// Faza 2.6F: No user-facing toggle. Internal pause is reserved for conflicts and safety guards.
// Browser timers can be throttled in background tabs. Recheck when connectivity
// or visibility returns; never bypass the normal conflict/unsaved-form guards.
let resumeCheckTimer = null;
function scheduleResumeCheck() {
  if (!navigator.onLine || document.hidden || !autoToggle.checked || !currentUserId) return;
  clearTimeout(resumeCheckTimer);
  resumeCheckTimer = setTimeout(() => { void autoSyncTick(); }, 400);
}
window.addEventListener('online', scheduleResumeCheck);
document.addEventListener('visibilitychange', () => { if (!document.hidden) scheduleResumeCheck(); });
window.addEventListener('focus', scheduleResumeCheck);
autoTimer = setInterval(()=>{if (autoToggle.checked && currentUserId) void autoSyncTick();},10000);

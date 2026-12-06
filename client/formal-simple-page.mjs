import {createLocalDeviceReset,installLocalDeviceResetUI,assertLocalResetRegistrationsReleased} from './local-device-reset.mjs';
import {createOwnerCloseFlow,installOwnerCloseDialog,readOwnerCloseIntent} from './owner-group-close.mjs';
import {digestText} from '../shared/registration-ticket.mjs';
import {createOwnerAuthorityFlow,installOwnerAuthorityUI,ownerAuthorityWriteBlocked} from './owner-authority.mjs';
import {installConflictRecovery} from './conflict-resolution-integration.mjs';
import {createFormalProductionANIPrimary} from './v408-https-staging-encrypted-primary.mjs';
import {createFormalStorage,decodeBackupFile,createPrivateQuiescentOperationGate} from './formal-storage.mjs';
import {createAutomaticDeviceKey} from './automatic-device-key.mjs';
import {createFormalSetup,LOCAL_MODE} from './formal-setup.mjs';
import {createRegistrationIntentStore} from './registration-intent.mjs';
import {prepareFormalRegistration,preparePairedFormalRegistration,completeFormalRegistration} from './formal-registration.mjs';
import {requestRegistrationChallenge} from './registration-challenge.mjs';
import {prepareV411StagingPanel} from './v411-https-staging-page-entry.mjs';
import {createV408StagingSealedDeviceCredentials,V408_CREDENTIAL_DB} from './v408-https-staging-sealed-credentials.mjs';
import {createAutomaticSync} from './automatic-sync.mjs';
import {createV405BrowserWorkerFetch} from './v405-browser-worker-fetch.mjs';
import {checkLineage} from '../shared/sync-lineage.mjs';
import {appToSnapshot} from './app-bridge.mjs';
import {parsePairingUrl} from './pairing-client.mjs';
import {createSelfRevokeJournal,getOwnRole,listOwnerDevices,revokeSelectedMember,revokeThisMember,shortDeviceId} from './device-registration-management.mjs';
import {canonical} from './formal-storage.mjs';
import {createPrivateCrossTabMaintenanceFence,createProductWalTabCoordinator} from './private-wal-tab-fence.mjs';
/* Per-device local connection profiles. The old encrypted original/credential
 * stores are NEVER deleted. A new box is joined in a separate encrypted WAL;
 * the active pointer changes only after an independently verified pairing.
 * This module stores no records, QR secrets, box IDs, tokens, or keys. */
// Read-only diagnostics: never read or serialize conflict values. Unknown
// property names are masked because custom JSON keys may contain private text.
export function summarizeSyncConflictPaths(conflicts){
 const fields=new Set(['id','title','status','watchedEpisodes','episodes','year','season','type','score','members','scoredBy','english','synonyms','image','updatedAt','myRankOrder','rankUpdatedAt','review','overall','aspects','story','visual','character','music','note','text','noteDeletedAt','reviewDeletedAt','completedOn','droppedOn','rewatchHistory','rewatchSession','nextWatchPinnedAt','streamPreference','service','url','weeklySchedule','mode','day','time','weeklyOptions','statuses','syncLineage','analysisMeta','studios','genres','themes','fetchedAt','deletedAt']);
 const reasons=new Set(['concurrent-edit','missing-without-tombstone',...['live','deleted','absent'].flatMap(a=>['live','deleted','absent'].map(b=>a+'-versus-'+b))]);
 if(!Array.isArray(conflicts))return [];
 return conflicts.map(c=>{
  const parts=typeof c?.path==='string'?c.path.split('/'):[];
  const root=parts[0];let path='[unknown-path]';
  if(['records','tombstones','works','settings'].includes(root)){
   path=parts.map((p,i)=>i===0?p:i===1&&root!=='settings'?(/^(?:jikan:[1-9][0-9]*|custom:[0-9]+:[A-Za-z0-9_-]+)$/.test(p)?p:'[record-id]'):fields.has(p)||/^[0-9]{1,4}$/.test(p)?p:'[unknown-field]').join('/');
  }
  return Object.freeze({path,reason:reasons.has(c?.reason)?c.reason:'unknown-conflict'});
 });
}
// Visual-only classification from the scheduler's actual state. No message parsing.
export function classifySyncVisualPhase(phase,status){
 if(phase==='synced')return 'healthy';
 if(phase==='syncing')return 'working';
 if(phase==='conflict'||phase==='offline'||phase==='pending')return 'warning';
 if(phase==='unavailable')return 'error';
 return null;
}

// Sync success is a momentary confirmation, not a permanent screen state.
// The caller supplies a live verified-session gate; only the durable sync
// callback can invoke show(). A later failure or pause cancels the notice.
export function createSyncSuccessNotice({getText,setText,isCurrent,setTimer=setTimeout,clearTimer=clearTimeout,durationMs=3000}={}){
 if(typeof getText!=='function'||typeof setText!=='function'||typeof isCurrent!=='function')throw Error('SYNC_NOTICE_ARGUMENTS_REQUIRED');
 let pending=null,version=0;
 const cancel=()=>{version++;if(pending!==null){clearTimer(pending);pending=null}};
 const settled=()=>{cancel();setText(isCurrent()?'同期は有効です。':'同期状態を確認してください。')};
 return Object.freeze({cancel,settled,
  show(){cancel();if(!isCurrent())return;setText('同期が完了しました。');const mark=version;
   pending=setTimer(()=>{pending=null;if(mark===version&&getText()==='同期が完了しました。')setText(isCurrent()?'同期は有効です。':'同期状態を確認してください。')},durationMs);
  },
  close(){if(pending===null)return;const wasVisible=getText()==='同期が完了しました。';cancel();if(wasVisible)setText(isCurrent()?'同期は有効です。':'同期状態を確認してください。')}
 });
}

// Optional names are labels on THIS browser only, never device identities.
// The server's authenticated registration ID remains the sole revoke target.
export function createLocalDeviceNames(local,profileId){
 if(!/^(?:legacy|p[1-9][0-9]?)$/.test(profileId)||!local?.getItem||!local?.setItem)throw Error('DEVICE_NAME_SCOPE_INVALID');
 const key='anilog-local-device-names-v1:'+profileId;
 const validId=id=>/^[A-Za-z0-9_-]{22,43}$/.test(id);
 const read=()=>{let raw;try{raw=local.getItem(key)}catch{return {}};
  if(raw===null)return {};let obj;try{obj=JSON.parse(raw)}catch{return {}};
  if(!obj||Array.isArray(obj)||typeof obj!=='object')return {};
  return Object.fromEntries(Object.entries(obj).filter(([id,name])=>validId(id)&&typeof name==='string'&&name.length<=24));
 };
 return Object.freeze({get:id=>validId(id)?read()[id]??'':'',save:(id,value)=>{
  if(!validId(id)||typeof value!=='string')throw Error('DEVICE_NAME_INVALID');
  const name=value.trim();if(name.length>24||/[\x00-\x1F\x7F]/.test(name))throw Error('DEVICE_NAME_INVALID');
  const current=read();if(name)current[id]=name;else delete current[id];
  // Preserve only the current handful of names; labels never authorize removal.
  const raw=JSON.stringify(current);local.setItem(key,raw);
  if(local.getItem(key)!==raw)throw Error('DEVICE_NAME_SAVE_NOT_CONFIRMED');return name;
 }});
}
// One-time acknowledgement for a pre-existing encrypted WAL in THIS browser
// profile. This is an operational migration acknowledgement, NEVER a proof
// that every old tab has closed or that automatic compaction is safe by itself.
export const WAL_FIRST_UPGRADE_PREFIX='anilog-wal-first-upgrade-v1:';
export function createFirstWalUpgradeGate({local,profileId}={}){
 if(!local?.getItem||!local?.setItem||! /^(?:legacy|p[1-9][0-9]?)$/.test(profileId))throw Error('WAL_UPGRADE_SCOPE_INVALID');
 const key=WAL_FIRST_UPGRADE_PREFIX+profileId;
 const read=()=>{
  let value;try{value=local.getItem(key)}catch{return 'UNVERIFIED'}
  if(value===null)return 'PENDING';
  if(value==='created-on-this-release-v1')return 'NEW_INSTALL';
  if(value==='user-confirmed-old-tabs-v1')return 'ACKNOWLEDGED';
  return 'UNVERIFIED';
 };
 const write=(from,to)=>{
  if(read()!==from)throw Error('WAL_UPGRADE_STATE_CHANGED');
  try{local.setItem(key,to)}catch{throw Error('WAL_UPGRADE_CONFIRMATION_NOT_DURABLE')}
  if(read()!==(to==='created-on-this-release-v1'?'NEW_INSTALL':'ACKNOWLEDGED'))throw Error('WAL_UPGRADE_CONFIRMATION_NOT_DURABLE');
 };
 return Object.freeze({read,
  // Only after the existing formal setup has successfully created a new WAL.
  markNewSetup(){const phase=read();if(phase==='PENDING')write('PENDING','created-on-this-release-v1');else if(!['NEW_INSTALL','ACKNOWLEDGED'].includes(phase))throw Error('WAL_UPGRADE_STATE_CHANGED')},
  acknowledge({oldTabsClosed=false,unsavedWorkHandled=false}={}){
   if(oldTabsClosed!==true||unsavedWorkHandled!==true)throw Error('WAL_UPGRADE_EXPLICIT_CONFIRMATION_REQUIRED');
   write('PENDING','user-confirmed-old-tabs-v1');
   return 'ACKNOWLEDGED';
  },
  // Acknowledgement is only ONE prerequisite. Other live writers, CAS,
  // Undo, backup and restore gates remain independent and mandatory.
  hasFirstUpgradeAcknowledgement(){return ['NEW_INSTALL','ACKNOWLEDGED'].includes(read())}
 });
}

// A confirmation is never created by the presence of a checkbox or an older
// localStorage marker alone. Only the real button handler can persist consent.
export function showFirstWalUpgradeNotice({document,gate,onAcknowledged=()=>{}}={}){
 if(gate?.read()!=='PENDING')return null;
 if(!document?.createElement||!document?.body?.append)throw Error('WAL_UPGRADE_UI_UNAVAILABLE');
 const dialog=document.createElement('dialog');
 dialog.className='anilog-first-wal-upgrade';
 dialog.setAttribute('aria-labelledby','anilog-first-wal-upgrade-title');
 dialog.dataset.walUpgrade='first-confirmation';
 const heading=document.createElement('h2');heading.id='anilog-first-wal-upgrade-title';heading.textContent='ANI:LOG 更新時の確認';
 const description=document.createElement('p');description.textContent='既存の暗号化記録を保護するため、このブラウザでの初回更新時だけ確認します。';
 const instruction=document.createElement('p');instruction.textContent='古いANI:LOGのタブがあれば、未保存のメモや評価を保存してください。保存できない場合は内容をコピーし、古いタブを閉じてください。PCとスマホはそれぞれ別の保存領域です。';
 const checkLabel=document.createElement('label');const checkbox=document.createElement('input');checkbox.type='checkbox';checkbox.dataset.walUpgrade='verified';
 const checkText=document.createElement('span');checkText.textContent='このブラウザの古いタブを閉じ、未保存の内容を保存・控えました';
 checkLabel.append(checkbox,checkText);
 const caveat=document.createElement('p');caveat.className='anilog-first-wal-upgrade-note';caveat.textContent='この確認だけで他のタブの不存在を技術的に証明できるわけではありません。確認を延期しても既存の視聴記録は変更されません。';
 const actions=document.createElement('div');actions.className='anilog-first-wal-upgrade-actions';
 const accept=document.createElement('button');accept.type='button';accept.textContent='確認して続ける';accept.disabled=true;
 const later=document.createElement('button');later.type='button';later.textContent='後で確認する';
 const error=document.createElement('p');error.setAttribute('role','alert');error.hidden=true;
 actions.append(accept,later);dialog.append(heading,description,instruction,checkLabel,caveat,actions,error);
 checkbox.addEventListener('change',()=>{accept.disabled=!checkbox.checked});
 accept.addEventListener('click',()=>{
  if(!checkbox.checked)return;
  try{gate.acknowledge({oldTabsClosed:true,unsavedWorkHandled:true});dialog.close();dialog.remove();
   // The marker was durably read back before any private idle probe is scheduled.
   try{onAcknowledged()}catch{} }
  catch{error.hidden=false;error.textContent='確認内容を端末に保存できませんでした。自動整理は無効のままです。保存データを消さないでください。';accept.disabled=true}
 });
 later.addEventListener('click',()=>{dialog.close();dialog.remove()});
 dialog.addEventListener('cancel',()=>{dialog.remove()});
 document.body.append(dialog);
 try{dialog.showModal()}catch{dialog.remove();throw Error('WAL_UPGRADE_UI_UNAVAILABLE')}
 return dialog;
}
export const CONNECTION_PROFILE_KEY='anilog-sync-connection-profile-v1';
const VALID=/^(?:legacy|p[1-9][0-9]?)$/;
const profileFail=x=>{throw Error('CONNECTION_PROFILE_STOP:'+x)};
// Only an ACTIVE connection may retry its existing session. A scanned QR on an
// already-linked device is NOT permission to silently switch destinations.
// Disconnected / staged switches follow their separate, guarded QR workflow.
export function classifyExistingSyncRetry({mode,profilePhase,scannedQrIgnored=false}={}){
 if(mode!=='sync-enabled')return 'NOT_APPLICABLE';
 if(profilePhase!=='connected')return 'PROFILE_SWITCH_IN_PROGRESS';
 if(scannedQrIgnored)return 'QR_REQUIRES_EXPLICIT_SWITCH';
 return 'EXISTING_CONNECTION_ONLY';
}
// A staged phone without a registration intent is still in the QR claim
// phase, not the formal registration phase. Re-mounting recovers the encrypted
// claim journal and never blindly repeats an uncertain network POST.
export function classifyStagedSyncRetry({staging=false,targetEnabled=false,pendingIntent=false,hasSavedInvitation=false}={}){
 if(!staging)return 'NOT_STAGED';
 if(targetEnabled||pendingIntent)return 'RESUME_REGISTRATION';
 return hasSavedInvitation?'RELOAD_SAVED_QR':'MISSING_SAVED_QR';
}
function readRaw(local){let raw;try{raw=local.getItem(CONNECTION_PROFILE_KEY)}catch{profileFail('POINTER_UNREADABLE')}
 if(raw===null)return {v:1,active:'legacy',phase:'connected',nextId:1};
 let x;try{x=JSON.parse(raw)}catch{profileFail('POINTER_CORRUPT')}
 if(!x||x.v!==1||!Number.isSafeInteger(x.nextId)||x.nextId<1||x.nextId>100||!VALID.test(x.active)||!['connected','disconnected','preparing','ready'].includes(x.phase)||
  (['preparing','ready'].includes(x.phase)&&(!VALID.test(x.staging)||x.staging===x.active||!Number.isSafeInteger(x.sourceRevision)||x.sourceRevision<0))||
  (x.phase==='disconnected'&&x.staging!==undefined)||
  (x.phase==='connected'&&x.staging!==undefined))profileFail('POINTER_CORRUPT');
 return x;
}
export function createConnectionProfiles({local}={}){
 if(!local?.getItem||!local?.setItem)profileFail('DURABLE_STORAGE_REQUIRED');
 const read=()=>structuredClone(readRaw(local));
 const write=(expected,next)=>{
  if(JSON.stringify(readRaw(local))!==JSON.stringify(expected))profileFail('CONCURRENT_POINTER_CHANGE');
  const s=JSON.stringify(next);
  try{local.setItem(CONNECTION_PROFILE_KEY,s)}catch{profileFail('POINTER_WRITE_FAILED')}
  if(local.getItem(CONNECTION_PROFILE_KEY)!==s)profileFail('POINTER_READBACK_FAILED');return read();
 };
 return Object.freeze({read,
  disconnect(){const x=read();if(x.phase!=='connected')profileFail('NOT_CONNECTED');return write(x,{v:1,active:x.active,phase:'disconnected',nextId:x.nextId})},
  reconnectSame(){const x=read();if(x.phase!=='disconnected')profileFail('NOT_DISCONNECTED');return write(x,{v:1,active:x.active,phase:'connected',nextId:x.nextId})},
  begin({sourceRevision,oldTabsClosed=false,confirmed=false}={}){
   const x=read();if(x.phase!=='disconnected'||oldTabsClosed!==true||confirmed!==true)profileFail('CONFIRMATION_AND_DISCONNECT_REQUIRED');
   if(!Number.isSafeInteger(sourceRevision)||sourceRevision<0)profileFail('SOURCE_REVISION_REQUIRED');
   const n=x.nextId;if(n>99)profileFail('PROFILE_LIMIT_REACHED');
   return write(x,{v:1,active:x.active,phase:'preparing',staging:'p'+n,sourceRevision,nextId:n+1});
  },
  prepared(){const x=read();if(x.phase!=='preparing')profileFail('NOT_PREPARING');return write(x,{...x,phase:'ready'})},
  cancel(){const x=read();if(!['preparing','ready'].includes(x.phase))profileFail('NOT_PENDING');return write(x,{v:1,active:x.active,phase:'disconnected',nextId:x.nextId})},
  complete({sourceRevision,targetReady=false}={}){
   const x=read();if(x.phase!=='ready'||sourceRevision!==x.sourceRevision||targetReady!==true)profileFail('VERIFIED_CUTOVER_REQUIRED');
   return write(x,{v:1,active:x.staging,phase:'connected',nextId:x.nextId});
  }
 });
}
// An uncommitted target gets a dedicated durable mode marker, not the origin's
// legacy receipt/LOCAL_MODE. A verified marker survives a crash between the
// remote ACK and the atomic active-profile pointer update.
export function createStagedSetupLocal({local,profileId}={}){
 if(!local?.getItem||!local?.setItem||!local?.removeItem||!/^p[1-9][0-9]?$/.test(profileId))profileFail('STAGING_MODE_STORAGE_REQUIRED');
 const key=LOCAL_MODE+'-'+profileId;
 const read=()=>{const value=local.getItem(key);if(value!==null&&value!=='sync-enabled')profileFail('STAGING_MODE_CORRUPT');return value??'encrypted-local'};
 return Object.freeze({
  getItem(k){return k===LOCAL_MODE?read():local.getItem(k)},
  setItem(k,v){if(k!==LOCAL_MODE){local.setItem(k,v);return}
   if(v!=='sync-enabled')profileFail('STAGING_MODE_DENIED');
   if(read()==='sync-enabled')return;
   try{local.setItem(key,v)}catch{profileFail('STAGING_MODE_WRITE_FAILED')}
   if(local.getItem(key)!==v)profileFail('STAGING_MODE_READBACK_FAILED');
  },
  removeItem(k){if(k===LOCAL_MODE)profileFail('STAGING_MODE_DENIED');local.removeItem(k)}
 });
}
// Final pointer commit (or restart after an already verified remote ACK).
// This helper performs NO registration and NO PUT: only local authenticated
// readbacks followed by a single guarded pointer CAS.
export async function completeVerifiedStagedProfile({setup,setupLocal,profiles,selectedProfile,sourceProfile,
 sourceRevision,storage,vault,sealedCredentials,oldVault,passphrase,apiOrigin,siteOrigin,fetcher,exclusive}={}){
 if(!selectedProfile||selectedProfile===sourceProfile||setupLocal?.getItem(LOCAL_MODE)!=='sync-enabled')throw Error('STAGED_SETUP_NOT_DURABLE');
 const trusted=vault.readSyncCheckpoint();
 if(!trusted||trusted.serverRevision<1)throw Error('NEW_PROFILE_CHECKPOINT_REQUIRED');
 const lineage=trusted.snapshot?.settings?.syncLineage;
 await setup.confirmEnabled({apiOrigin,boxId:lineage?.boxId,credentialsVerified:true});
 if((await sealedCredentials.inspect()).phase!=='PRESENT_LOCKED')throw Error('NEW_PROFILE_CREDENTIALS_REQUIRED');
 // Decrypt scope-bound credentials against the unlocked target WAL; no network.
 await sealedCredentials.resume({vault,passphrase,fetcher,expectedApiRoot:apiOrigin,expectedOrigin:siteOrigin,expectedBoxId:lineage.boxId});
 return exclusive(async()=>{
  const before=profiles.read();
  if(before.phase!=='ready'||before.staging!==selectedProfile||before.active!==sourceProfile||before.sourceRevision!==sourceRevision)
   throw Error('PROFILE_CHANGED_BEFORE_COMMIT');
  await oldVault.unlock(passphrase);
  if(oldVault.readRevision()!==before.sourceRevision||!oldVault.readSyncCheckpoint())throw Error('OLD_PROFILE_CHANGED_KEEP_BOTH');
  if(canonical(vault.readSyncCheckpoint()?.snapshot?.settings?.syncLineage)!==canonical(storage.read().weeklyOptions.__syncLineage))throw Error('NEW_PROFILE_CHECKPOINT_REQUIRED');
  return profiles.complete({sourceRevision:before.sourceRevision,targetReady:true});
 });
}
export function profileSuffix(id){if(!VALID.test(id))profileFail('INVALID_ID');return id==='legacy'?'':'-'+id}
export function getSelectedProfile(x){return x.phase==='ready'?x.staging:x.active}
export function assertConnectionActive(x){if(x.phase!=='connected')profileFail('CONNECTION_NOT_ACTIVE')}
export function prepareIndependentLocalCopy(source){
 if(!source||typeof source!=='object'||!source.records||!source.tombstones||!source.weeklyOptions?.__syncLineage)profileFail('CONNECTED_SOURCE_REQUIRED');
 const next=structuredClone(source);
 for(const k of ['__syncLineage','__registrationPending','__pairingMergeApplied'])delete next.weeklyOptions[k];
 return next;
}
// Reconnect to an established owner without importing records, deletions, or
// settings from an incorrectly linked device. The ORIGINAL encrypted vault,
// WAL, tombstones and credentials remain untouched as a recovery source.
// The marker lives only in the new device-local encrypted weekly options.
export function prepareExistingGroupOnlyCopy(source){
 const next=prepareIndependentLocalCopy(source);
 next.records={};next.tombstones={};
 next.weeklyOptions.__syncJoinDestinationOnly=true;
 return next;
}


// ANI:LOG connection safety controls. No remote requests and no mutation of
// encrypted records, WAL, sync lineage, sealed credentials or checkpoints.

export const SYNC_PAUSE_KEY='anilog-sync-manual-pause-v1';
const PAUSED='paused-v1';
const fail=code=>{throw Error('SYNC_CONNECTION_GUARD:'+code)};

export function createSyncPauseGuard({local,key=SYNC_PAUSE_KEY}={}){
 if(!local?.getItem||!local?.setItem||!local?.removeItem)fail('DURABLE_STORAGE_REQUIRED');
 const read=()=>{
  let value;try{value=local.getItem(key)}catch{fail('PAUSE_STATE_UNREADABLE')}
  // Treat unexpected/corrupt values as paused, never silently resume network.
  return value===null?'active':value===PAUSED?'paused':'invalid';
 };
 return Object.freeze({
  read,
  get paused(){return read()!=='active'},
  assertAllowed(){if(read()!=='active')fail('MANUALLY_PAUSED')},
  pause(){
   // If storage write/readback fails, fail closed to the caller. Never claim
   // that an in-flight request already completed or was cancelled.
   try{local.setItem(key,PAUSED)}catch{fail('PAUSE_NOT_DURABLE')}
   if(read()!=='paused')fail('PAUSE_READBACK_FAILED');return 'paused';
  },
  resume({verified=false}={}){
   // Only explicit user interaction following local checkpoint/lineage review.
   if(verified!==true||read()==='invalid')fail('EXPLICIT_VERIFIED_RESUME_REQUIRED');
   if(read()==='active')return 'active';
   try{local.removeItem(key)}catch{fail('RESUME_NOT_DURABLE')}
   if(read()!=='active')fail('RESUME_READBACK_FAILED');return 'active';
  }
 });
}

export function inspectConnectionSwitch({storage,vault,apiOrigin}={}){
 // Inspect ONLY the unlocked durable local app and last authenticated local
 // checkpoint. This is not a live remote check, merge, disconnect, or rebind.
 if(!storage?.ready||!vault?.readSyncCheckpoint||!vault?.readRevision)fail('ENCRYPTED_VAULT_REQUIRED');
 const state=storage.read(),lineage=checkLineage(state.weeklyOptions?.__syncLineage);
 if(lineage.api!==apiOrigin)fail('ORIGIN_MISMATCH_KEEP_ORIGINAL');
 const cp=vault.readSyncCheckpoint();
 if(!cp||!Number.isSafeInteger(cp.serverRevision)||cp.serverRevision<1)fail('CONFIRMED_CHECKPOINT_REQUIRED');
 if(canonical(cp.snapshot?.settings?.syncLineage)!==canonical(lineage))fail('CHECKPOINT_SCOPE_MISMATCH');
 const localSnapshot=appToSnapshot(state);
 const localDiffers=canonical(localSnapshot)!==canonical(cp.snapshot);
 return Object.freeze({
  state:'READ_ONLY_DIAGNOSIS',
  serverRevision:cp.serverRevision,
  localRevision:vault.readRevision(),
  localDiffersFromCheckpoint:localDiffers,
  switchPermitted:false,
  // Even equal snapshots cannot prove the remote has not advanced.
  remoteState:'NOT_CHECKED',
  recordCount:Object.keys(state.records).length,
  // No boxId, raw records, remote URL with secrets, or credential in result.
 });
}


// Read-only destination fingerprint. This is a comparison label, NOT a credential,
// proof of a healthy peer, or an authorization token. Never display raw box IDs.
export async function syncDestinationCode(lineage,{cryptoProvider=globalThis.crypto}={}){
 const scope=checkLineage(lineage);
 if(!cryptoProvider?.subtle)throw Error('CONNECTION_CODE_CRYPTO_UNAVAILABLE');
 const raw=new TextEncoder().encode('ANI_LOG_CONNECTION_CODE_V1\0'+scope.api+'\0'+scope.boxId);
 const digest=new Uint8Array(await cryptoProvider.subtle.digest('SHA-256',raw));
 const label=Array.from(digest.subarray(0,6),b=>b.toString(16).padStart(2,'0')).join('').toUpperCase();
 return label.slice(0,6)+'-'+label.slice(6);
}

// For an already connected device, compare a scanned QR's destination with
// the current durable lineage WITHOUT claiming, replacing or saving a secret.
// This does not authenticate the QR, approve a member, or rebind the device.
export async function compareScannedQrDestination({qrUrl,siteOrigin,apiOrigin,lineage,cryptoProvider=globalThis.crypto}={}){
 const current=checkLineage(lineage);
 if(current.api!==apiOrigin)throw Error('QR_COMPARISON_API_MISMATCH');
 const target=parsePairingUrl(qrUrl,{allowedOrigin:siteOrigin});
 try{
  const qrLineage={...current,boxId:target.boxId};
  const currentID=await syncDestinationCode(current,{cryptoProvider});
  const scannedID=await syncDestinationCode(qrLineage,{cryptoProvider});
  return Object.freeze({sameDestination:current.boxId===target.boxId,currentID,scannedID});
 }finally{target.invitationSecret.fill(0);target.masterKey.fill(0)}
}

// The formal storage implementation is Object.freeze()d. Proxying that
// frozen object and substituting save methods violates the JS Proxy invariant
// for its non-configurable, non-writable properties. Keep it untouched and
// expose only the methods the legacy ANI UI actually uses through an
// independent, frozen forwarding facade. Its ready getter remains live.
export function createGuardedFormalUIStorage({storage,profiles,selectedProfile,staging=false,canWrite=()=>true,assertAvailable=()=>{},privateOperationGate=null,privateOnUndoExpired=null,exposePrivateMaintenance=false}={}){
 const beforeWrite=()=>{
  assertAvailable();
  if(!canWrite())throw Error('CONFLICT_REVIEW_WRITE_FENCE');
  const now=profiles.read();
  if(staging||now.active!==selectedProfile||!['connected','disconnected'].includes(now.phase))
   throw Error('PROFILE_CHANGE_UI_EDIT_BLOCKED');
 };
 return Object.freeze({
  get ready(){try{assertAvailable();return storage.ready}catch{return false}},
  read:(...args)=>{assertAvailable();return storage.read(...args)},
  refresh:(...args)=>privateOperationGate?privateOperationGate.withForeground(()=>storage.refresh(...args)):storage.refresh(...args),
  exportBackup:(...args)=>{assertAvailable();return storage.exportBackup(...args)},
  saveRecords:(...args)=>privateOperationGate?privateOperationGate.withForeground(()=>{beforeWrite();return storage.saveRecords(...args)}):(beforeWrite(),storage.saveRecords(...args)),
  saveWeekly:(...args)=>privateOperationGate?privateOperationGate.withForeground(()=>{beforeWrite();return storage.saveWeekly(...args)}):(beforeWrite(),storage.saveWeekly(...args)),
  restoreBackup:(...args)=>privateOperationGate?privateOperationGate.withForeground(()=>{beforeWrite();return storage.restoreBackup(...args)}):(beforeWrite(),storage.restoreBackup(...args)),
  ...(exposePrivateMaintenance&&privateOperationGate?{
   testOnlyUndoReceiptRevision:()=>storage.testOnlyUndoReceiptRevision(),
   testOnlyExpireUndo:revision=>{
    const expired=storage.testOnlyExpireUndo(revision);
    if(expired&&privateOnUndoExpired)privateOnUndoExpired();
    return expired;
   },
   testOnlyMaintainIfQuiescent:options=>storage.testOnlyMaintainIfQuiescent(options)
  }:{})
 });
}

// The existing encrypted invitation envelope also owns the candidate identity.
// Bind every read/CAS to the exact selected invitation, including across tabs.
// Explicit fresh QR replaces only the selected invitation. Keep the prior
// sealed candidate as recovery evidence; never reuse it for the new invitation.
export function preserveReceiverInvitation(previous,next){
 const history=previous.previousClaims??[];
 if(!Array.isArray(history))throw Error('INVITATION_HISTORY_INVALID_KEEP_RECORDS');
 return {...next,previousClaims:previous.claimAttempt?[...history,{href:previous.href,hash:previous.hash,claimAttempt:previous.claimAttempt}]:[...history]};
}
export function createEncryptedReceiverClaimStore({invitations,invitation,getPassphrase}){
 return {
  async read(){
   const saved=await invitations.read(await getPassphrase());
   if(saved?.href!==invitation.href||saved?.hash!==invitation.hash)throw Error('INVITATION_CHANGED_KEEP_RECORDS');
   return saved.claimAttempt??null;
  },
  async write(expected,next){
   const password=await getPassphrase(),saved=await invitations.read(password);
   if(saved?.href!==invitation.href||saved?.hash!==invitation.hash||
      JSON.stringify(saved.claimAttempt??null)!==JSON.stringify(expected))throw Error('INVITATION_CHANGED_KEEP_RECORDS');
   await invitations.replace(saved,{...saved,claimAttempt:next},password);
  }
 };
}

// Exact QA origin + reviewed build marker + explicit entry opt-in are all required.
export function isGateCHttpsContext({origin,apiOrigin,approval}={}){
 return origin==='https://anilog-qa-gateb-20261031-site.pages.dev'&&
  apiOrigin==='https://anilog-qa-gateb-20261031-api.neosuigo.workers.dev'&&
  approval==='approved-isolated-gate-c';
}
export async function mountFormalSimpleSync({document=globalThis.document,window=globalThis.window,local=globalThis.localStorage,
 locks=globalThis.navigator?.locks,location=globalThis.location,idb=globalThis.indexedDB,browserFetch=globalThis.fetch,
 privateOperationGate=null,privateProductMaintenanceExperiment=false,privateMaintenanceThreshold=64,gateCExperiment=false,productWalMaintenance=false}={}){
 // Ordinary auto-mount cannot opt into QA maintenance. The dedicated entry
 // performs the sole explicit mount after the real UI bootstrap.
 if(!gateCExperiment&&isGateCHttpsContext({origin:location?.origin,
  apiOrigin:document?.querySelector?.('meta[name="ani-log-production-api-origin"]')?.content,
  approval:document?.querySelector?.('meta[name="ani-log-gate-c-approval"]')?.content}))return {phase:'GATE_C_EXPLICIT_ENTRY_REQUIRED'};
 const root=document.getElementById('formal-simple-sync');if(!root)return;
 const el=name=>root.querySelector('[data-simple="'+name+'"]'),status=el('status');
 // Purely visual: only a currently enabled sync session may show a status icon.
 // A non-engine message automatically clears any previously authorized icon.
 let iconForText=null;
 const showSyncVisual=kind=>{
  let active=false;
  try{active=local.getItem(LOCAL_MODE)==='sync-enabled'}catch{/* Unavailable local storage is not an enabled session. */}
  if(active&&['healthy','working','warning','error'].includes(kind)){
   status.dataset.syncVisual=kind;
   iconForText=status.textContent;
  }else{
   status.removeAttribute('data-sync-visual');
   iconForText=null;
  }
 };
 const SyncIconObserver=window?.MutationObserver??globalThis.MutationObserver;
 if(typeof SyncIconObserver==='function'){
  const observer=new SyncIconObserver(()=>{
   if(status.hasAttribute('data-sync-visual')&&iconForText!==status.textContent)showSyncVisual(null);
  });
  observer.observe(status,{childList:true,subtree:true,characterData:true});
 }
 const summary=root.querySelector('summary');
 const attention=required=>{if(summary)summary.textContent=required?'端末間同期（要確認）':'端末間同期'};
 const meta=name=>document.querySelector('meta[name="'+name+'"]')?.content;
 const approved=meta('ani-log-formal-production-approval')==='approved-private-production';
 let api;try{api=new URL(meta('ani-log-production-api-origin'));if(api.protocol!=='https:'||api.origin!==meta('ani-log-production-api-origin')||api.origin===location.origin)throw Error()}catch{api=null}
 if(!approved||!api){
  // A previously encrypted device must NEVER be presented as an empty,
  // ordinary legacy OFF account when the approved sync configuration is absent.
  // Do not silently read or reset its old localStorage copy.
  if(local.getItem(LOCAL_MODE)!==null){
   attention(true);
   status.textContent='以前の同期記録は保護されたままです。現在の画面では読み込めません。保存データを消さずに接続設定を確認してください。';
  }else status.textContent='同期OFF：この端末に自動保存します。同期接続は現在無効です。';
  return;
 }
 // Enroll every product profile in an origin-wide deletion fence before any
 // setup, unlock or sync. This does not authorize or change WAL compaction.
 let localQrTransition=false,ownerCloseTransition=false,authorityTransition=false,ownerClosing=false,readOwnerClosure=()=>null,authorityBlocked=()=>false,pendingLocalRequests=0,localResetting=false,localResetUI,stopLocalActivity=()=>{},beforeLocalReset=async()=>{throw Error('LOCAL_RESET_STOP:STARTUP_NOT_READY')};
 const reset=createLocalDeviceReset({idb,local,session:window.sessionStorage,locks,events:window,
  beforeErase:()=>beforeLocalReset(),onFenced:()=>{localResetting=true;stopLocalActivity();localResetUI?.show()}});
 await reset.join();
 const assertLocalAvailable=()=>{reset.assertUsable();if(localResetting)throw Error('LOCAL_RESET_STOP:LOCAL_DATA_RESET_RELOAD_REQUIRED')};
 // Also fence delayed auxiliary-cache opens; they run outside save completion.
 const originalIDB=idb;
 idb={open:(...args)=>{assertLocalAvailable();return originalIDB.open(...args)},databases:()=>originalIDB.databases()};
 const originalBrowserFetch=browserFetch;
 browserFetch=async(...args)=>{assertLocalAvailable();const closing=readOwnerClosure();if(closing){const u=new URL(args[0]);if(closing.phase!=='pending'||args[1]?.method!=='POST'||u.origin!==api.origin||!/^\/v1\/boxes\/[A-Za-z0-9_-]{22,43}\/close$/.test(u.pathname)||u.search||u.hash)throw Error('OWNER_CLOSE_NETWORK_FENCED')};pendingLocalRequests++;try{return await originalBrowserFetch(...args)}finally{pendingLocalRequests--}};
 localResetUI=installLocalDeviceResetUI({document,reset,openButton:el('delete-local-data'),
  onBackup:()=>{assertLocalAvailable();if(window.__formalStorage?.ready!==true)throw Error('BACKUP_NOT_READY');document.getElementById('exportBtn').click()},
  onFresh:()=>location.replace('/'),siteOrigin:location.origin});
 if(reset.phase()!==null){localResetUI.show();return {phase:'LOCAL_DATA_RESET_FENCED'}}
 const profiles=createConnectionProfiles({local});
 const initialProfile=profiles.read();
 const revokeJournal=createSelfRevokeJournal(local,initialProfile.active);
 // A verified remote revoke must never reopen the old credentials after a crash.
 if(revokeJournal.read()==='confirmed'&&initialProfile.phase==='connected')profiles.disconnect();
 const profileState=profiles.read();
 const profileExclusive=fn=>locks.request('anilog-formal-connection-profile-cutover',{mode:'exclusive'},fn);
 const staging=profileState.phase==='ready',selectedProfile=getSelectedProfile(profileState);
 readOwnerClosure=()=>readOwnerCloseIntent(local,selectedProfile);
 authorityBlocked=()=>ownerAuthorityWriteBlocked(local,selectedProfile,profiles.read().phase);
 const beforeAuthorityFetch=browserFetch;
 browserFetch=(url,options={})=>{
  if(authorityBlocked()){
   const u=new URL(url),valid=/^\/v1\/boxes\/[A-Za-z0-9_-]{22,43}\/owner-authority\/(offer|pending|status|accept|cancel|recover|proof|release)$/.exec(u.pathname);
   if(u.origin!==api.origin||u.search||u.hash||!valid||options.method!==(['pending','release'].includes(valid[1])?'GET':'POST'))throw Error('OWNER_AUTHORITY_NETWORK_FENCED');
  }
  return beforeAuthorityFetch(url,options);
 };
 const isProfileReleased=()=>revokeJournal.read()==='confirmed'||readOwnerClosure()?.phase==='confirmed';
 const ownerCloseLocallyComplete=()=>readOwnerClosure()?.phase==='confirmed'&&['disconnected','preparing'].includes(profiles.read().phase);
 const walUpgradeGate=createFirstWalUpgradeGate({local,profileId:selectedProfile});
 // This injection point is deliberately unreachable in the ordinary auto-mount.
 // A test runner must explicitly inject BOTH a gate and the experiment consent.
 const localTest=location.origin===globalThis.location?.origin&&
  /^http:\/\/127\.0\.0\.1(?::\d+)?$/.test(location.origin)&&
  privateProductMaintenanceExperiment===true&&!!privateOperationGate;
 const gateCHttps=gateCExperiment===true&&location.origin===globalThis.location?.origin&&!!privateOperationGate&&
  isGateCHttpsContext({origin:location.origin,apiOrigin:api.origin,approval:meta('ani-log-gate-c-approval')});
 if(gateCExperiment&&!gateCHttps)throw Error('GATE_C_EXACT_QA_CONTEXT_REQUIRED');
 if(privateProductMaintenanceExperiment&&!localTest&&!gateCHttps)throw Error('PRODUCT_MAINTENANCE_TEST_LOCALHOST_ONLY');
 const maintenanceTest=localTest||gateCHttps;
 // Source-level opt-in only. Ordinary auto-mount below passes no option: OFF.
 // No URL, storage marker or QA experiment grants product authority.
 if(productWalMaintenance===true&&(gateCExperiment||privateProductMaintenanceExperiment||privateOperationGate))throw Error('PRODUCT_MAINTENANCE_QA_OPTIONS_FORBIDDEN');
 const productMaintenance=productWalMaintenance===true;
 const rawProductGate=!maintenanceTest?createPrivateQuiescentOperationGate():null;
 const productTabs=!maintenanceTest?createProductWalTabCoordinator({locks,events:window,
  lockName:'anilog-private-wal-maintenance:'+selectedProfile,
  localIdle:()=>!busy&&!recoveryActive&&activeSyncs===0&&((localQrTransition||ownerCloseTransition||authorityTransition)?window.__formalUI?.localResetIdle?.()===true:window.__formalUI?.maintenanceIdle?.()===true)
 }):null;
 if(productTabs)privateOperationGate=Object.freeze({
  tryReserveMaintenance:()=>rawProductGate.tryReserveMaintenance(),
  withForeground:fn=>rawProductGate.withForeground(()=>productTabs.withForeground(fn)),
  inspect:()=>rawProductGate.inspect()
 });
 const foregroundGate=privateOperationGate;
 privateOperationGate=Object.freeze({
  ...(foregroundGate??{}),
  withForeground:fn=>{assertLocalAvailable();const guarded=()=>{assertLocalAvailable();return fn()};return foregroundGate?foregroundGate.withForeground(guarded):guarded()},
  tryReserveMaintenance:()=>{try{assertLocalAvailable();return foregroundGate?.tryReserveMaintenance?.()??null}catch{return null}}
 });
 const productAuthorized=(requireReservation=true)=>!localResetting&&!readOwnerClosure()&&!authorityBlocked()&&productMaintenance&&!staging&&
  profiles.read().active===selectedProfile&&profiles.read().phase==='connected'&&walUpgradeGate.hasFirstUpgradeAcknowledgement()&&
  productTabs?.isExclusive()===true&&(!requireReservation||rawProductGate?.inspect().maintenance===true)&&
  !busy&&!recoveryActive&&activeSyncs===0&&window.__formalUI?.maintenanceIdle?.()===true;

 if(maintenanceTest&&(!Number.isSafeInteger(privateMaintenanceThreshold)||privateMaintenanceThreshold<2||privateMaintenanceThreshold>10000))throw Error('PRIVATE_MAINTENANCE_THRESHOLD_INVALID');
 // QA-only cooperating-tab presence protocol. Enroll as early as possible,
 // before setup.resume() or any idle maintenance may be scheduled. Every
 // additional participating tab prevents a rebase, even when it is idle.
 // Non-cooperative OLD tabs remain invisible; this does not authorize prune.
 const qaTabFence=maintenanceTest?createPrivateCrossTabMaintenanceFence({
  locks,lockName:'anilog-private-wal-maintenance:'+selectedProfile,
  localIdle:()=>!busy&&!recoveryActive&&window.__formalUI?.testOnlyMaintenanceIdle?.()===true
 }):null;
 const qaTabReady=qaTabFence?qaTabFence.begin():Promise.resolve(false);
 if(qaTabFence)window.addEventListener('pagehide',()=>{void qaTabFence.close()},{once:true});
 const factory=()=>createFormalProductionANIPrimary({idb,locks,profileId:selectedProfile,
  ...(productMaintenance?{enableProductWalMaintenance:true,productMaintenanceAuthorization:productAuthorized}:{}),
  ...(maintenanceTest?{enableGateCPrivateMaintenance:gateCHttps,enableTestOnlyProductMaintenance:true,enableTestOnlySameSaltRebase:true,
   enableTestOnlyAnchorRing:true,enableTestOnlyAnchorRefresh:true}:{})}),vault=factory();
 let automatic=null,running=null,busy=false,recoveryActive=false,activeSyncs=0,syncRunning=false,confirmedConflict=false;
 // An explicit repair/retry may show one short success notice after the
 // NEXT independently confirmed durable sync. Ordinary background checks
 // just show the quiet current state; no repeating success banners.
 let successNoticeArmed=false;
 const successNotice=createSyncSuccessNotice({
  getText:()=>status.textContent,setText:value=>{status.textContent=value;status.classList.toggle('anilog-sync-status-quiet',value==='同期は有効です。');showSyncVisual(value==='同期が完了しました。'||value==='同期は有効です。'?'healthy':null)},
  isCurrent:()=>local.getItem(LOCAL_MODE)==='sync-enabled'&&!pauseGuard.paused&&
   profiles.read().phase==='connected'&&profiles.read().active===selectedProfile&&
   !recoveryActive&&!confirmedConflict&&!!automatic,
  setTimer:(fn,ms)=>window.setTimeout(fn,ms),clearTimer:id=>window.clearTimeout(id)
 });
 stopLocalActivity=()=>{automatic?.stop();automatic=null;successNotice.cancel()};
 document.getElementById('anilog-sync-dialog')?.addEventListener('close',()=>successNotice.close());
 let requestPrivateMaintenance=()=>{};
 const storage=createFormalStorage({vault,independentVault:factory,onCommitted:()=>{
  automatic?.changed();requestPrivateMaintenance();
 },
  // Strictly PRIVATE opt-in. Production and normal UI passes null and remains unchanged.
  testOnlyMaintenanceGate:maintenanceTest,operationGate:privateOperationGate,
  productMaintenanceEnabled:productMaintenance,productMaintenanceAuthorization:()=>productAuthorized(false),
  undoIsIdle:()=>window.__formalUI?.maintenanceUndoIdle?.()===true,
  uiIsIdle:()=>!busy&&!recoveryActive&&(!(maintenanceTest||productMaintenance)||(productMaintenance?window.__formalUI?.maintenanceIdle?.()===true:window.__formalUI?.testOnlyMaintenanceIdle?.()===true)),
  syncIsIdle:()=>activeSyncs===0,
  // This per-profile migration check is repeated inside the facade and
  // again immediately before the private WAL cutover CAS.
  privateMaintenanceAuthorization:maintenanceTest?()=>!staging&&walUpgradeGate.hasFirstUpgradeAcknowledgement():null});
 // Explicitly injected localhost test only; no product scheduler is created.
 // Undo expiry fires after the UI completes and schedules the same idle probe.
 if(maintenanceTest||productMaintenance){
  let timer=null;
  requestPrivateMaintenance=()=>{
   if(localResetting)return;
   if(timer!==null)window.clearTimeout(timer);
   timer=window.setTimeout(()=>{
    timer=null;
    // The facade, not this timer, owns the synchronous idle+reservation CAS.
    if(!walUpgradeGate.hasFirstUpgradeAcknowledgement())return;
    // Only a fully enrolled QA tab may request an exclusive generation cutover.
    // `ifAvailable` skips rather than waiting for an idle or editing peer.
    // The facade separately checks this tab's UI, Undo, sync and WAL CAS.
    void (async()=>{
     if(productMaintenance)return productTabs.withExclusiveIfNoPeers(()=>storage.maintainProductWal());
     if(await qaTabReady!==true)return;
     return qaTabFence.withExclusiveIfNoPeers(()=>
      storage.testOnlyMaintainIfQuiescent({threshold:privateMaintenanceThreshold}));
    })().catch(error=>{
     // Fatal STOP must remain visible while preserving all open form DOM.
     if(vault.getState()!=='ACTIVE'){
      attention(true);
      status.textContent='暗号化保存を安全のため停止しました。入力中の内容は閉じず、必要ならコピーしてください。'+String(error?.message??'').slice(0,120);showSyncVisual('error');
     }
    });
   },5000);
  };
  window.addEventListener('pagehide',()=>{if(timer!==null){window.clearTimeout(timer);timer=null}});
  if(productMaintenance){
   window.addEventListener('pageshow',requestPrivateMaintenance);
   window.addEventListener('focus',requestPrivateMaintenance);
   document.addEventListener('close',requestPrivateMaintenance,true);
   document.addEventListener('focusout',requestPrivateMaintenance);
   document.addEventListener('anilog-undo-expired',requestPrivateMaintenance);
  }
 }
 const suffix=profileSuffix(selectedProfile);
 const keyDB='anilog-FORMAL-AUTOMATIC-DEVICE-KEY';
 const scopedIDB={open:(name,...args)=>idb.open(name===V408_CREDENTIAL_DB?'anilog-FORMAL-PRODUCTION-SEALED-CREDENTIALS'+suffix:
  name===keyDB?'formal-production:'+name:'formal-production:'+name+suffix,...args)};
 const scopedLocks={request:(name,...args)=>locks.request('formal-production:'+name+(name===keyDB?'':suffix),...args)};
 const keys=createAutomaticDeviceKey({idb:scopedIDB,locks:scopedLocks,origin:location.origin});
 // Stage uses the existing encrypted-mode receipt, without modifying the
 // origin-wide legacy cutover marker until a verified profile-pointer commit.
 const setupLocal=staging?createStagedSetupLocal({local,profileId:selectedProfile}):local;
 const setupCore=createFormalSetup({local:setupLocal,locks,storage,vault,independentVault:factory,deviceKeys:keys,origin:location.origin,receiverTransitionAllowed:()=>localQrTransition&&productTabs?.isExclusive()===true&&!staging&&selectedProfile==='legacy'&&profiles.read().phase==='connected'&&profiles.read().active===selectedProfile&&!revokeJournal.read()});
 // Also enroll startup/setup writes before touching a WAL: a newly opened tab
 // may be waiting behind another tab's exclusive generation cutover.
 const setup=productTabs?Object.freeze({...setupCore,
  begin:args=>privateOperationGate.withForeground(()=>setupCore.begin(args)),
  initializeLocal:args=>privateOperationGate.withForeground(()=>setupCore.initializeLocal(args)),
  resume:()=>privateOperationGate.withForeground(()=>setupCore.resume()),
  confirmEnabled:args=>privateOperationGate.withForeground(()=>setupCore.confirmEnabled(args))
 }):setupCore;
 const intents=createRegistrationIntentStore({idb:scopedIDB,locks:scopedLocks,origin:location.origin});
 const invitations=createRegistrationIntentStore({idb:{open:(name,...args)=>scopedIDB.open('receiver:'+name,...args)},locks:scopedLocks,origin:location.origin});
 const captured=window.__v407TakePairingURL?.();
 const receiving=captured?.hash?.startsWith('#anilog-pair=');
 const qrNext=el('qr-next'),qrTitle=el('qr-step-title'),qrMessage=el('qr-step-message'),qrStepCount=el('qr-step-count'),qrStepDevice=el('qr-step-device'),qrBars=[...(root.querySelectorAll?.('[data-simple="qr-step-bar"]')??[])];
 const qrFlow=Boolean(receiving||window.__anilogSyncQrResume);
 let ownerJourneyActive=false;
 let receiverJourneyActive=Boolean(qrFlow||staging||profileState.phase==='preparing'||(local.getItem(LOCAL_MODE)==='encrypted-local'&&setup.readReceipt()?.role==='receiver'));
 // A resume bit is UI intent, never a replacement for a consumed QR.
 const qrNeedsFreshScan=()=>qrFlow&&!captured&&window.__anilogSyncQrResume===true&&local.getItem(LOCAL_MODE)===null;
 // Presentation only: never derive approval, registration or sync success
 // from a button click. Those remain exclusively in the existing engine.
 function nextQrStep(title,detail,{step=1,device='この端末で操作',force=false,state='active'}={}){
  if((!qrFlow&&!force)||!qrNext)return;
  qrNext.hidden=false;
  qrNext.dataset.journeyState=state;
  if(qrTitle)qrTitle.textContent=title;
  if(qrMessage)qrMessage.textContent=detail;
  if(qrStepCount)qrStepCount.textContent=state==='done'?'完了':'手順 '+step+' / 3';
  if(qrStepDevice)qrStepDevice.textContent=device;
  qrBars.forEach((bar,i)=>bar.classList.toggle('is-complete',i<step));
 }
 if(qrFlow)nextQrStep('QRを読み取りました','接続先を確認し、画面の案内に沿って進めてください。',{device:'この端末：接続準備'});
 // The pairing panel emits only nonsecret UI phase labels. It NEVER supplies
 // an approval result or changes durable state through this presentation.
 root.addEventListener?.('anilog-pairing-visual-state',event=>{
  const {phase,role,stopped,issue,hasQr}=event.detail??{};
  if(!role)return;
  const owner=role==='owner',failed=stopped||!!issue;
  // A stale expired QR must not cover an already connected owner's dashboard.
  if(owner){
   if((phase==='OWNER_INVITED'&&hasQr)||phase==='OWNER_CLAIMED')ownerJourneyActive=true;
   const messageNode=root.querySelector('[data-v407="status"]');
   if(messageNode)messageNode.hidden=!ownerJourneyActive;
   if(!ownerJourneyActive)return;
  }else if(!receiverJourneyActive){
   const messageNode=root.querySelector('[data-v407="status"]');
   if(messageNode)messageNode.hidden=true;
   return;
  }
  const receiverQrRecovery=role==='receiver'&&stopped===false&&(
   phase==='RECEIVER_EXPIRED'&&issue==='INVITATION_EXPIRED'||
   phase==='RECEIVER_DENIED'&&issue==='INVITATION_DENIED'||
   phase==='RECEIVER_USED'&&issue==='INVITATION_USED'||
   phase==='RECEIVER_UNAVAILABLE'&&issue==='UNAVAILABLE');
  if(failed&&!receiverQrRecovery){nextQrStep('接続状態を確認してください','記録はそのままです。下の案内に沿って進めてください。',{force:true,step:owner?2:2,device:owner?'PC側：確認・復旧':'新しい端末：確認・復旧',state:'needs-attention'});return;}
  if(owner){
   if(phase==='OWNER_OPEN'&&!hasQr)nextQrStep('新しいQRを発行してください','以前のQR画像は再読み込み後に復元できません。接続申請がまだ届いていないことを確認し、「登録済み端末を管理」を開き、「新しい端末を追加する」から発行してください。',{force:true,step:1,device:'この端末で操作'});
   else if(phase==='OWNER_INVITED'||phase==='OWNER_OPEN'||phase==='OWNER_CLAIMED')nextQrStep(phase==='OWNER_CLAIMED'?'新しい端末の6桁コードを入力':'新しい端末でQRを読み取ってください',phase==='OWNER_CLAIMED'?'新しい端末の6桁コードを入力して承認します。':'新しい端末で表示された6桁コードを入力してください。',{force:true,step:phase==='OWNER_CLAIMED'?2:1,device:phase==='OWNER_CLAIMED'?'この端末で操作':'新しい端末で操作'});
   else if(phase==='OWNER_APPROVED')nextQrStep('この端末での承認が完了しました','新しい端末で承認を確認し、「接続を完了」を押してください。',{force:true,step:3,device:'新しい端末で操作'});
   else if(['OWNER_EXPIRED','OWNER_DENIED','OWNER_USED','OWNER_UNAVAILABLE'].includes(phase))nextQrStep('このQRは使えません','この端末で新しいQRを発行してください。記録はそのままです。',{force:true,step:1,device:'この端末で操作',state:'needs-attention'});
  }else{
   if(phase==='RECEIVER_PENDING'||phase==='RECEIVER_CLAIMED')nextQrStep('QRを表示した端末で承認してください','表示された6桁コードをQR発行側に入力してください。その後、この端末で承認を確認します。',{force:true,step:2,device:'QRを表示した端末で操作'});
   else if(phase==='RECEIVER_APPROVED')nextQrStep('QR発行側の承認を確認できました','この端末で「接続を完了」を押してください。',{force:true,step:3,device:'この端末で操作'});
   else if(phase==='RECEIVER_ACTIVE')nextQrStep('接続情報の保存が完了しました','最初の同期を確認中です。',{force:true,step:3,device:'この端末で確認'});
   else if(['RECEIVER_EXPIRED','RECEIVER_DENIED','RECEIVER_USED','RECEIVER_UNAVAILABLE'].includes(phase))nextQrStep('新しいQRが必要です','QR発行側で新しいQRを作成し、読み直してください。記録はそのままです。',{force:true,step:1,device:'QRを表示した端末で操作',state:'needs-attention'});
  }
 });
 function message(error){successNotice.cancel();successNoticeArmed=false;status.classList.remove('anilog-sync-status-quiet');attention(true);status.textContent='接続を確認できません。記録はそのままです。';el('retry').hidden=false;
  if(qrFlow)nextQrStep('接続を停止しました','以前の記録は残しています。下の状態表示と案内を確認し、必要ならPC側で新しいQRを作成してください。初期化や削除はしないでください。');
  // No exception object, credentials, QR URL or source records enter logs/DOM.
  if(String(error?.message).includes('SELF_REVOKE')||revokeJournal.read()==='pending')status.textContent='端末の登録解除を確認できません。同期は保護のため停止中です。バックアップを保持し、「この端末の同期登録を解除」から再確認してください。';
  if(String(error?.message).includes('CONFLICT')||String(error?.message).includes('DIFFERS'))status.textContent='異なる記録があるため設定を停止しました。原本とバックアップを保持し、上書きはしていません。';
  showSyncVisual('error');}
 async function action(fn){if(busy||localResetting)return;assertLocalAvailable();busy=true;el('retry').disabled=true;
  try{await fn()}catch(error){message(error)}finally{busy=false;el('retry').disabled=recoveryActive||syncRunning;if(productMaintenance)requestPrivateMaintenance()}}
 // A new browser starts locally encrypted without a migration/download flow.
 let mode=staging?'encrypted-local':local.getItem(LOCAL_MODE);
 if(mode===null){
  await setup.initializeLocal({role:receiving?'receiver':'owner'});
  mode=local.getItem(LOCAL_MODE);
  if(maintenanceTest||productMaintenance)walUpgradeGate.markNewSetup();
 }
 const ignoredExistingQR=Boolean(receiving&&mode==='sync-enabled'&&profileState.phase==='connected');
 const pauseGuard=createSyncPauseGuard({local,key:SYNC_PAUSE_KEY+profileSuffix(selectedProfile)});
 // A lost revoke response must fence automatic sync until a user-triggered readback.
 if(revokeJournal.read()==='pending'||readOwnerClosure()||authorityBlocked())pauseGuard.pause();
 // An already linked device cannot accept a second QR in this release.
 // Show the limitation; do not overwrite credentials, vault or sync lineage.
 if(ignoredExistingQR){
  const notice=el('pairing-notice');
  if(notice){notice.hidden=false;notice.textContent='この端末はすでに同期中です。別の同期先に変えるには、バックアップを保存し「この端末の同期登録を解除」を選んでください。記録は消えません。';}
  attention(true);
 }
 if(qrFlow){
  if(profileState.phase==='disconnected'&&!receiving)nextQrStep('QRをもう一度読み取ってください','更新前のQR情報はURLから取り除いているため、接続先IDは表示できません。接続したいPC・スマホのQRをもう一度読み取り、ID照合から進めてください。以前の記録は保持しています。');
  else if(profileState.phase==='disconnected')nextQrStep('手順1：同期先IDを確認','下にQRで読み取った同期先IDが表示されます。PC・スマホ側のIDと一致するか確認し、バックアップを保存して接続を進めてください。');
  else if(staging)nextQrStep('PCで6桁コードを承認してください','新しい端末の6桁をPCで入力して承認し、次にこの端末で状態を確認してください。',{step:2,device:'QRを表示した端末で操作'});
  else if(ignoredExistingQR)nextQrStep('接続先を確認してください','この端末は既に別の同期設定を使用しています。QRだけでは切り替えません。「この端末の同期登録を解除」で解除してから新しいQRを読み取ってください。');
  else if(mode==='encrypted-local')nextQrStep('PCで6桁コードを承認してください','この端末に表示された6桁をPCで入力して承認し、次にこの端末で状態を確認してください。',{step:2,device:'QRを表示した端末で操作'});
  else nextQrStep('同期の状態を確認','下の「同期済み」表示と同期先IDを確認してください。まだ承認中の場合は画面の案内に従ってください。');
 }
 // Old browser tabs must not keep editing an obsolete profile. A pending
 // switch freezes UI writes; its internal authenticated registration may still
 // commit exclusively to the staging vault, never to the original WAL.
 const uiStorage=createGuardedFormalUIStorage({storage,profiles,selectedProfile,staging,canWrite:()=>!recoveryActive&&!ownerClosing&&!authorityBlocked()&&(!readOwnerClosure()||(readOwnerClosure().phase==='confirmed'&&profiles.read().phase==='disconnected')),assertAvailable:assertLocalAvailable,privateOperationGate,privateOnUndoExpired:maintenanceTest?requestPrivateMaintenance:null,exposePrivateMaintenance:maintenanceTest});
 Object.defineProperty(window,'__formalStorage',{value:uiStorage});
 Object.defineProperty(window,'__formalDecodeBackup',{value:decodeBackupFile});
 const ui=window.__formalUI;if(!ui)throw Error('FORMAL_ENCRYPTED_UI_REQUIRED');
 let restored;
 try{restored=await setup.resume()}
 catch(error){
  // A power loss or temporary lock error can leave the cutover in the durable
  // 'preparing' state. The legacy app is already write-fenced. Do not leave a
  // dead settings panel: give a safe retry of the same protected transition.
  message(error);
  if(mode==='preparing'){
   el('retry').textContent='設定を再開';
   el('retry').addEventListener('click',()=>action(async()=>{
    await setup.resume();location.reload();
   }));
  }else{
   // Do not manufacture an empty vault or fall back to outdated localStorage.
   el('retry').hidden=true;
   status.textContent='端末内の暗号化記録を保護したまま停止しました。データを消さずに接続設定を確認してください。';
  }
  return {phase:'SAFE_SETUP_RECOVERY_REQUIRED',storage,vault,setup};
 }
 ui.hydrate(restored.app);
 beforeLocalReset=async()=>{
  assertLocalAvailable();
  const assertIdle=(reserved=false)=>{const gate=rawProductGate?.inspect();if((busy&&!reserved)||recoveryActive||activeSyncs!==0||pendingLocalRequests!==0||syncRunning||gate?.foreground||gate?.waiting||(gate?.maintenance&&!reserved)||window.__formalUI?.localResetIdle?.()!==true)throw Error('LOCAL_RESET_STOP:LOCAL_OPERATIONS_BUSY')};
  assertIdle();
  // Hold the existing single-realm gate while asynchronous read-only checks
  // run. New save/sync work must wait; if it arrives, refuse this deletion.
  const reservation=rawProductGate?.tryReserveMaintenance();if(!reservation)throw Error('LOCAL_RESET_STOP:LOCAL_OPERATIONS_BUSY');
  busy=true;
  try{
  const state=profiles.read();if(!['connected','disconnected'].includes(state.phase)||state.active!==selectedProfile)throw Error('LOCAL_RESET_STOP:REGISTRATION_STATE_REQUIRED');
  await assertLocalResetRegistrationsReleased({local,idb:originalIDB,inspectUnregistered:async(id,names)=>{
   // Historical profiles with no release proof are conservatively blocked.
   // Never open/create an absent database merely to inspect its state.
   const sfx=profileSuffix(id),primary='anilog-FORMAL-PRODUCTION-ENCRYPTED-PRIMARY'+sfx;
   if(id!==selectedProfile&&names.includes(primary))return {unregistered:false};
   if(id===selectedProfile&&(vault.readSyncCheckpoint()!==null||Object.hasOwn(storage.read().weeklyOptions,'__syncLineage')||Object.hasOwn(storage.read().weeklyOptions,'__registrationPending')))return {unregistered:false};
   const creds='anilog-FORMAL-PRODUCTION-SEALED-CREDENTIALS'+sfx;
   if(names.includes(creds)){
    const state=await createV408StagingSealedDeviceCredentials({idb:{open:(_name,...args)=>originalIDB.open(creds,...args)},locks:scopedLocks}).inspect();
    if(state.phase!=='EMPTY_LOCKED')return {unregistered:false};
   }
   for(const prefix of ['formal-production:','formal-production:receiver:']){
    const db=prefix+'anilog-FORMAL-REGISTRATION-INTENT'+sfx;
    if(names.includes(db)){
     const pass=await keys.read();if(!pass)return {unregistered:false};
     if(await createRegistrationIntentStore({idb:{open:(_name,...args)=>originalIDB.open(db,...args)},locks:scopedLocks,origin:location.origin}).read(pass)!==null)return {unregistered:false};
    }
   }
   return {unregistered:true};
  }});
  assertIdle(true);if(reservation.hasForegroundWaiters())throw Error('LOCAL_RESET_STOP:LOCAL_OPERATIONS_BUSY');
  if(canonical(profiles.read())!==canonical(state))throw Error('LOCAL_RESET_STOP:REGISTRATION_STATE_CHANGED');
  // Stop scheduling before installing the durable fence. In-flight operations
  // are rejected above; this never aborts a write or sends a remote deletion.
  localResetting=true;automatic?.stop();automatic=null;successNotice.cancel();
  }finally{busy=false;reservation.release()}
 };
 if((maintenanceTest||productMaintenance)&&setup.readReceipt().v===2&&walUpgradeGate.read()==='PENDING')walUpgradeGate.markNewSetup();
 status.textContent='端末内の記録を復元しました。';
 // Existing encrypted users see this only on their first upgraded launch.
 // Never infer old-tab absence from a checkbox: the production maintenance
 // engine remains disabled until its separate safety and recovery gates PASS.
 if((maintenanceTest||productMaintenance)&&!staging&&walUpgradeGate.read()==='PENDING')showFirstWalUpgradeNotice({document,gate:walUpgradeGate,onAcknowledged:requestPrivateMaintenance});
 else if((maintenanceTest||productMaintenance)&&walUpgradeGate.read()==='UNVERIFIED'){attention(true);status.textContent='更新確認の状態を検証できません。保存記録は保持されています。自動整理は無効です。'}
 async function showDestination(){
  const output=el('connection-info');
  if(!output||staging||local.getItem(LOCAL_MODE)!=='sync-enabled')return;
  try{
   const lineage=storage.read().weeklyOptions?.__syncLineage;
   if(!lineage)throw Error('SYNC_DESTINATION_NOT_FOUND');
   const code=await syncDestinationCode(lineage);
   const disconnected=profiles.read().phase!=='connected';
   output.textContent=(disconnected?'以前の同期先ID：':'同期先ID：')+code;
   output.hidden=false;
  }catch{output.textContent='同期先IDを確認できません。記録はそのままです。';output.hidden=false;}
 }
 await showDestination();
 if(ignoredExistingQR){
  const notice=el('pairing-notice');
  try{
   const x=await compareScannedQrDestination({qrUrl:captured.href,siteOrigin:location.origin,apiOrigin:api.origin,
    lineage:storage.read().weeklyOptions.__syncLineage});
   notice.textContent=x.sameDestination?
    '読み取ったQRとこの端末は同じ同期先ID（'+x.currentID+'）です。新しい端末の承認は行っていません。この端末の元の同期を続けるには再読み込みしてください。':
    '読み取ったQRの同期先ID（'+x.scannedID+'）と、この端末の同期先ID（'+x.currentID+'）が異なります。新しいQRはまだ適用していません。切り替えるには「詳細設定・復旧」から「この端末の同期登録を解除」を選び、バックアップを保存して安全に再接続してください。視聴記録は消えません。';
  }catch{notice.textContent='QRの接続先を安全に照合できません。接続先は変更していません。記録を初期化・削除しないでください。';}
 }
 // The old profile's WAL/credentials remain independent from every new profile.
 // Device unlink never deletes or revokes cloud data or secrets.
 const connectionActions=el('connection-actions');
 const pauseButton=el('pause-sync'),resumeButton=el('resume-sync'),switchCheck=el('switch-check'),switchResult=el('switch-result');
 const unlink=el('unlink-sync'),relink=el('relink-sync'),relinkActions=el('relink-qr-actions');
 const restart=el('restart-sync'),restartConfirm=el('restart-confirm'),restartAccept=el('restart-accept'),restartDismiss=el('restart-dismiss'),restartGuide=el('restart-guide'),targetLabel=el('relink-target');
 const revokeBackup=el('revoke-backup'),revokeBackupConfirmed=el('revoke-backup-confirmed'),revokeWarning=el('revoke-warning');
 const ownerCloseOpen=document.createElement('button');ownerCloseOpen.type='button';ownerCloseOpen.textContent='管理端末の同期グループを終了';ownerCloseOpen.hidden=!readOwnerClosure();restart.after(ownerCloseOpen);
 const ownerCloseFlow=createOwnerCloseFlow({local,profileId:selectedProfile,
  inspect:async({remotePreflight})=>{
   if(staging||profiles.read().active!==selectedProfile||recoveryActive)throw Error('OWNER_CLOSE_PROFILE_REQUIRED');
   const proof=inspectConnectionSwitch({storage,vault,apiOrigin:api.origin}),t=await getRegisteredTransport();
   const p={ready:storage.ready,profileId:selectedProfile,phase:profiles.read().phase,revision:vault.readRevision(),checkpointRevision:proof.serverRevision,clean:!proof.localDiffersFromCheckpoint,
    scopeDigest:await digestText(JSON.stringify([t.apiRoot,t.origin,t.boxId,t.device.deviceId])),snapshotDigest:await digestText(canonical(appToSnapshot(storage.read())))};
   if(remotePreflight){const r=await t.fetcher(t.apiRoot+'/v1/boxes/'+t.boxId+'/close',{method:'GET',headers:{Origin:t.origin,Authorization:'Bearer '+t.device.deviceToken,'X-Device-Id':t.device.deviceId}});if(r.status!==200)throw Error('OWNER_CLOSE_PREFLIGHT_REQUIRED');const b=await r.json();Object.assign(p,{role:b.role,activeDevices:b.activeDevices,noPendingInvitations:b.noPendingInvitations,serverRevision:b.revision});}
   return p;
  },transport:getRegisteredTransport,
  exclusive:async fn=>{
   if(!productTabs||busy||recoveryActive||activeSyncs||pendingLocalRequests||syncRunning||window.__formalUI?.localResetIdle?.()!==true)throw Error('OWNER_CLOSE_IDLE_REQUIRED');
   ownerCloseTransition=true;try{return await privateOperationGate.withForeground(()=>productTabs.withExclusiveIfNoPeers(()=>profileExclusive(()=>fn({exclusive:productTabs.isExclusive()===true}))))}finally{ownerCloseTransition=false}
  },fenceWrites:value=>{ownerClosing=value;if(value){pauseGuard.pause();automatic?.stop();automatic=null;successNotice.cancel()}},
  detachLocal:async()=>{const p=profiles.read();if(p.active!==selectedProfile||!['connected','disconnected'].includes(p.phase))throw Error('OWNER_CLOSE_PROFILE_CHANGED');if(p.phase==='connected')profiles.disconnect();showConnectionActions();}
 });
 const ownerCloseUI=installOwnerCloseDialog({document,flow:ownerCloseFlow,openButton:ownerCloseOpen,onEraseRequested:()=>localResetUI.show()});
 const authorityStoreRaw=createRegistrationIntentStore({idb:{open:(_name,...args)=>scopedIDB.open('anilog-FORMAL-OWNER-AUTHORITY-INTENT',...args)},locks:scopedLocks,origin:location.origin});
 const authorityStore={read:async()=>authorityStoreRaw.read(await keys.read()),create:async x=>authorityStoreRaw.create(x,await keys.read()),replace:async(a,b)=>authorityStoreRaw.replace(a,b,await keys.read())};
 const authorityOpen=document.createElement('button');authorityOpen.type='button';authorityOpen.textContent='管理端末の変更・復旧';authorityOpen.hidden=staging||local.getItem(LOCAL_MODE)!=='sync-enabled'||profiles.read().phase!=='connected';ownerCloseOpen.after(authorityOpen);
 const authorityDescription=document.createElement('p');authorityDescription.textContent='管理端末を別の端末へ引き継ぐか、故障・紛失時に復旧キーで管理権限を復旧します。';authorityDescription.hidden=authorityOpen.hidden;
 const authorityFlow=createOwnerAuthorityFlow({local,profileId:selectedProfile,store:authorityStore,
  inspect:async()=>{
   assertLocalAvailable();if(staging||profiles.read().active!==selectedProfile||!['connected','disconnected'].includes(profiles.read().phase))throw Error('AUTHORITY_PROFILE_CHANGED');
   const proof=inspectConnectionSwitch({storage,vault,apiOrigin:api.origin}),pass=await keys.read(),check=factory();await check.unlock(pass);
   if(canonical(check.readCurrent())!==canonical(storage.read())||check.readRevision()!==vault.readRevision())throw Error('AUTHORITY_WAL_READBACK_REQUIRED');
   const t=await getRegisteredTransport();try{return {ready:true,profileId:selectedProfile,phase:profiles.read().phase,clean:!proof.localDiffersFromCheckpoint,checkpointRevision:vault.readSyncCheckpoint()?.serverRevision,scopeDigest:await digestText(JSON.stringify([t.apiRoot,t.origin,t.boxId,t.device.deviceId])),snapshotDigest:await digestText(canonical(appToSnapshot(storage.read())))}}finally{t.masterKey.fill(0)}
  },transport:getRegisteredTransport,recoveryFetch:browserFetch,
  exclusive:async fn=>{
   if(!productTabs||busy||recoveryActive||activeSyncs||pendingLocalRequests||syncRunning||window.__formalUI?.localResetIdle?.()!==true)throw Error('AUTHORITY_IDLE_REQUIRED');
   authorityTransition=true;try{return await privateOperationGate.withForeground(()=>productTabs.withExclusiveIfNoPeers(()=>profileExclusive(()=>fn({exclusive:productTabs.isExclusive()===true}))))}finally{authorityTransition=false}
  },fenceWrites:value=>{ownerClosing=value;if(value){pauseGuard.pause();automatic?.stop();automatic=null;successNotice.cancel()}},
  onReleased:async()=>{const p=profiles.read();if(p.active!==selectedProfile||!['connected','disconnected'].includes(p.phase))throw Error('AUTHORITY_PROFILE_CHANGED');if(revokeJournal.read()===null)revokeJournal.pending();if(revokeJournal.read()==='pending')revokeJournal.confirmed();if(p.phase==='connected')profiles.disconnect();showConnectionActions();},
  getInitialRecoveryToken:async()=>{const j=await intents.read(await keys.read());return j?.api===api.origin&&j?.origin===location.origin&&j?.boxId===vault.readCurrent().weeklyOptions.__syncLineage?.boxId?j.recoveryToken??null:null;}
 });
 const authorityUI=installOwnerAuthorityUI({document,flow:authorityFlow,openButton:authorityOpen,
  prepareUI:async()=>{
   if(!productTabs||busy||recoveryActive||activeSyncs||pendingLocalRequests||syncRunning)return false;
   return await window.__formalUI?.prepareAuthorityDialog?.()===true;
  },
  getRole:async()=>{const t=await getRegisteredTransport();try{return await getOwnRole(t)}finally{t.masterKey.fill(0)}},
  listMembers:async()=>{const t=await getRegisteredTransport();try{return (await listOwnerDevices(t)).devices.filter(x=>x.role==='member'&&!x.isThisDevice).map(x=>({deviceId:x.deviceId,label:shortDeviceId(x.deviceId)}))}finally{t.masterKey.fill(0)}},
  onComplete:()=>{showConnectionActions();status.textContent='管理権限の変更結果を確認しました。記録は保持しています。画面を更新してください。';},reload:()=>location.reload()
 });
 await authorityFlow.recoverPendingFence();
 const manageDevices=el('manage-devices'),deviceManagement=el('device-management'),deviceList=el('device-list'),deviceCount=el('device-count'),deviceManagementStatus=el('device-management-status');
 let revokeSnapshot=null;
 const backupButton=el('relink-backup'),confirmReconnection=el('relink-confirm'),startReconnection=el('relink-start'),cancelReconnection=el('relink-cancel');
 let restartGuideOpen=revokeJournal.read()==='confirmed';
 let reconnectionRevision=null,qrTargetAllowed=!receiving;
 const oldConnectionKey=SYNC_PAUSE_KEY+profileSuffix(profileState.active);
 const oldPause=createSyncPauseGuard({local,key:oldConnectionKey});
 function showConnectionActions(){
  const state=profiles.read();connectionActions.hidden=false;connectionActions.dataset.syncPhase=state.phase;
  if(readOwnerClosure()){
   unlink.hidden=relink.hidden=restart.hidden=restartConfirm.hidden=pauseButton.hidden=resumeButton.hidden=true;ownerCloseOpen.hidden=ownerCloseLocallyComplete();manageDevices.hidden=deviceManagement.hidden=true;
   const panel=document.getElementById('formal-sync-controls');if(panel)panel.hidden=true;
   relinkActions.hidden=!receiving||readOwnerClosure().phase!=='confirmed';targetLabel.hidden=relinkActions.hidden;
   restartGuide.hidden=true;cancelReconnection.hidden=!['preparing','ready'].includes(state.phase);
   status.textContent=ownerCloseLocallyComplete()?'同期OFF：同期グループを終了しました。この端末に暗号化保存しています。':readOwnerClosure().phase==='pending'?'同期グループの終了結果が未確認です。記録と鍵を保持し、保存・同期を停止しています。':'同期グループの終了は確認済みです。この端末の記録は保持しています。';return;
  }
  el('own-device-info').hidden=staging||state.phase!=='connected';
  if(state.phase==='disconnected'||state.phase==='preparing'){
   const existingPanel=document.getElementById('formal-sync-controls');if(existingPanel)existingPanel.hidden=true;
  }
  unlink.hidden=true; // local-only unlink leaked a cloud slot; replaced by verified self-revoke
  // The recovery escape hatch stays available, but is no longer the main CTA.
  relink.hidden=state.phase!=='disconnected'||revokeJournal.read()==='confirmed';
  restart.hidden=staging||revokeJournal.read()==='confirmed'||!['connected','disconnected'].includes(state.phase)||!restartConfirm.hidden;
  if(state.phase!=='connected')restartConfirm.hidden=true;
  restartGuide.hidden=state.phase!=='disconnected'||!restartGuideOpen||(qrFlow&&receiving);
  relinkActions.hidden=state.phase!=='disconnected'||!receiving;
  targetLabel.hidden=state.phase!=='disconnected'||!receiving;
  cancelReconnection.hidden=!['preparing','ready'].includes(state.phase);
  if(revokeJournal.read()==='pending'){
   attention(true);status.textContent='サーバー側の登録解除が完了したか確認できません。同期は安全のため停止中です。「この端末の同期登録を解除」から解除結果を再確認してください。記録は保存されています。';
  }
  if(state.phase==='disconnected'){
   pauseButton.hidden=true;resumeButton.hidden=true;
   attention(true);status.textContent=restartGuideOpen?'この端末の同期を解除しました。下の手順で再接続できます。':'この端末の同期を解除しました。記録はそのままです。下から再接続できます。';
   restart.hidden=restartGuideOpen||revokeJournal.read()==='confirmed';
   if(revokeJournal.read()==='confirmed')status.textContent='この端末のサーバー登録を解除しました。記録は保持しています。再接続するには、管理端末で新しいQRを発行して読み取ってください。以前の同期先に直接戻すことはできません。';
  }else if(['preparing','ready'].includes(state.phase)){
   pauseButton.hidden=true;resumeButton.hidden=true;unlink.hidden=true;relink.hidden=true;
   attention(true);status.textContent=state.phase==='ready'?'新しい接続先へ接続準備中です。6桁コードを元の端末で承認し、この端末で「接続を完了」を押してください。':'再接続の準備が完了していません。元の暗号化記録は保持されています。中止して復元できます。';
  }
 }
 // Restart is an explicit local-profile transition, not deletion of sync data.
 // For an already-disconnected device it only reveals the new-QR workflow.
 revokeBackup.addEventListener('click',()=>{
  try{
   const raw=storage.exportBackup(),url=URL.createObjectURL(new Blob([raw],{type:'application/json'}));
   const a=document.createElement('a');a.href=url;a.download='anime-log-before-device-revoke.json';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
  }catch(e){message(e)}
 });
 revokeBackupConfirmed.addEventListener('change',()=>{restartAccept.disabled=!revokeBackupConfirmed.checked||revokeSnapshot===null});
 restart.addEventListener('click',()=>{
  const state=profiles.read();
  if(staging||!['connected','disconnected'].includes(state.phase))return;
  if(state.phase==='disconnected'){
   restartGuideOpen=true;showConnectionActions();return;
  }
  revokeSnapshot=null;revokeBackupConfirmed.checked=false;restartAccept.disabled=true;el('revoke-delete-records').checked=false;
  try{
   const x=inspectConnectionSwitch({storage,vault,apiOrigin:api.origin});
   revokeSnapshot=canonical(appToSnapshot(storage.read()));
   revokeWarning.textContent=x.localDiffersFromCheckpoint?'未送信の変更はこの端末に残ります。解除後は他端末に自動反映されません。記録も削除する場合は失われます。バックアップは任意です。':'解除後も記録はこの端末に残ります。バックアップは任意です。';
  }catch{revokeWarning.textContent='同期の確認状態が不明です。解除・削除は実行しません。記録は保持されています。';}
  restartConfirm.hidden=false;restart.hidden=true;
 });
 restartDismiss.addEventListener('click',()=>{
  restartConfirm.hidden=true;showConnectionActions();
 });
 async function getRegisteredTransport(){
  const passphrase=await keys.read();if(!passphrase)throw Error('DEVICE_KEY_REQUIRED');
  const scope=checkLineage(storage.read().weeklyOptions?.__syncLineage);
  if(scope.api!==api.origin)throw Error('DEVICE_SCOPE_MISMATCH');
  const fetcher=createV405BrowserWorkerFetch({apiOrigin:api.origin,siteOrigin:location.origin,pageOrigin:location.origin,browserFetch});
  return running.sealedCredentials.resume({vault,passphrase,fetcher,expectedApiRoot:api.origin,expectedOrigin:location.origin,expectedBoxId:scope.boxId});
 }
 restartAccept.addEventListener('click',()=>action(()=>profileExclusive(async()=>{
  if(staging||profiles.read().phase!=='connected'||revokeSnapshot===null||!revokeBackupConfirmed.checked)throw Error('REVOKE_CONFIRMATION_OR_CONNECTION_REQUIRED');
  const deleteAfterRevoke=el('revoke-delete-records').checked;
  // Do not interrupt an owner connection or silently revoke its authority.
  // Role is checked first; after a lost response the journal permits self-retry
  // even though the old member no longer authenticates for GET /me.
  const transport=await getRegisteredTransport();
  if(revokeJournal.read()!=='pending'){
   let role;
   try{role=await getOwnRole(transport)}
   catch(e){
    // A remote owner may already have revoked this member. In that one case,
    // self-revoke with the old token can authenticate a prior revocation and
    // prove that the slot is free. Any other failure remains blocked.
    if(String(e?.message)!=='DEVICE_REGISTRATION:UNAUTHORIZED')throw e;
    role='previously-revoked-member-or-invalid';
   }
   if(role==='owner'){
    restartConfirm.hidden=true;showConnectionActions();ownerCloseOpen.hidden=false;await ownerCloseUI.show();return;
   }
  }
  oldPause.pause();automatic?.stop();automatic=null;
  await ui.whenWritesIdle();if(activeSyncs!==0)throw Error('SYNC_IN_FLIGHT_RETRY_AFTER_COMPLETION');
  if(revokeSnapshot!==canonical(appToSnapshot(storage.read())))throw Error('REVOKE_STATE_CHANGED_RECONFIRM');
  if(revokeJournal.read()!=='pending')revokeJournal.pending();
  const result=await revokeThisMember(transport);
  revokeJournal.confirmed(); // durable before local pointer move
  profiles.disconnect();restartConfirm.hidden=true;restartGuideOpen=true;
  showPauseState();showConnectionActions();void showDestination();
  switchResult.hidden=false;switchResult.textContent='この端末の登録解除をサーバーで確認しました。登録数：'+result.activeDevices+' / 4台。記録は保持しています。再接続する場合は管理端末で新しいQRを表示してください。';
  // The whole-browser eraser has its OWN final confirmation and checks every
  // profile again. A lost remote ACK or failed pointer move never reaches it.
  if(deleteAfterRevoke)localResetUI.show();
 }))); 
 unlink.addEventListener('click',()=>{switchResult.hidden=false;switchResult.textContent='登録枠を残す旧解除方法は廃止しました。「この端末の同期登録を解除」を使ってください。';});
 relink.addEventListener('click',()=>action(()=>profileExclusive(async()=>{
  if(revokeJournal.read()==='confirmed')throw Error('REVOKED_CONNECTION_CANNOT_RESUME');
  if(staging||profiles.read().phase!=='disconnected')throw Error('RECONNECT_NOT_AVAILABLE');
  inspectConnectionSwitch({storage,vault,apiOrigin:api.origin});
  oldPause.resume({verified:true});
  try{profiles.reconnectSame()}
  catch(e){oldPause.pause();throw e}
  // Restore session and owner/member role from their own encrypted vault on a
  // fresh page. If offline, startup keeps local data and retries normally.
  location.reload();
 })));
 backupButton.addEventListener('click',()=>{
  try{
   const raw=storage.exportBackup();const url=URL.createObjectURL(new Blob([raw],{type:'application/json'}));
   const a=document.createElement('a');a.href=url;a.download='anime-log-before-reconnect.json';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
  }catch(e){message(e)}
 });
 confirmReconnection.addEventListener('change',()=>{
  reconnectionRevision=null;
  if(confirmReconnection.checked){try{if(!storage.ready)throw Error();reconnectionRevision=vault.readRevision()}catch{confirmReconnection.checked=false}}
  startReconnection.disabled=!(confirmReconnection.checked&&qrTargetAllowed&&reconnectionRevision!==null);
  if(receiving&&qrTargetAllowed&&confirmReconnection.checked)nextQrStep('この端末で接続を開始してください','下の「この端末を接続する」を押してください。続いてPCで6桁コードを承認します。',{step:1,device:'この端末で操作'});
 });
 startReconnection.addEventListener('click',()=>action(()=>profileExclusive(async()=>{
  if(!receiving||!captured?.href||!qrTargetAllowed||reconnectionRevision===null||!confirmReconnection.checked||profiles.read().phase!=='disconnected'||!oldPause.paused)throw Error('CONFIRMED_CONNECTION_AND_QR_REQUIRED');
  if(!isProfileReleased())throw Error('SERVER_RELEASE_REQUIRED_BEFORE_NEW_GROUP');
  const source=storage.read(),lineage=source.weeklyOptions.__syncLineage;
  const comparison=await compareScannedQrDestination({qrUrl:captured.href,siteOrigin:location.origin,apiOrigin:api.origin,lineage});
  if(comparison.sameDestination&&revokeJournal.read()!=='confirmed')throw Error('SAME_DESTINATION_USE_RECONNECT');
  inspectConnectionSwitch({storage,vault,apiOrigin:api.origin});
  await storage.refresh();const original=storage.read(),sourceRevision=vault.readRevision();
  if(sourceRevision!==reconnectionRevision)throw Error('SOURCE_CHANGED_RECONFIRM_CONNECTION');
  // Keep the full current WAL/checkpoint in the original database. A separate
  // encrypted genesis is an independent, durable copy, not an in-place rebind.
  const password=await keys.read();if(!password)throw Error('SOURCE_KEY_REQUIRED');
  const progress=profiles.begin({sourceRevision,oldTabsClosed:true,confirmed:true});
  const stageFactory=()=>createFormalProductionANIPrimary({idb,locks,profileId:progress.staging});
  const stageVault=stageFactory();const stageStorage=createFormalStorage({vault:stageVault,independentVault:stageFactory});
  // In this restart workflow, adopt the established group's records without
  // uploading this device's possibly wrong-box records/tombstones to it.
  const copy=prepareExistingGroupOnlyCopy(original);
  await stageStorage.initializeFrozen(JSON.stringify(copy),password);
  // Independent decrypt/readback before staging a QR secret into encrypted IDB.
  const readback=stageFactory();await readback.unlock(password);
  if(canonical(readback.readCurrent())!==canonical(copy)||readback.readRevision()!==0)throw Error('STAGE_INDEPENDENT_READBACK_FAILED');
  const sfx=profileSuffix(progress.staging);
  const stageIDB={open:(name,...args)=>idb.open('formal-production:receiver:'+name+sfx,...args)};
  const stageLocks={request:(name,...args)=>locks.request('formal-production:'+name+sfx,...args)};
  const stageInvitations=createRegistrationIntentStore({idb:stageIDB,locks:stageLocks,origin:location.origin});
  // The invitation is encrypted, never put in localStorage, logs or a URL after scan.
  await stageInvitations.create(captured,password);
  if(vault.readRevision()!==sourceRevision)throw Error('ORIGINAL_CHANGED_DURING_PREPARATION');
  profiles.prepared();location.reload();
 })));
 cancelReconnection.addEventListener('click',()=>action(()=>profileExclusive(async()=>{
  if(!['preparing','ready'].includes(profiles.read().phase))throw Error('NO_PENDING_SWITCH');
  // An accepted server PUT may be in flight after a durable paired intent.
  // Do not silently discard that recovery journal or strand accepted changes.
  if(staging&&(vault.readSyncCheckpoint()||await intents.read(await keys.read())))throw Error('PENDING_REMOTE_ACK_KEEP_STAGE_CONTACT_SUPPORT');
  profiles.cancel();location.reload();
 })));
 function showPauseState(){
  if(local.getItem(LOCAL_MODE)!=='sync-enabled')return;
  connectionActions.hidden=false;
  const paused=pauseGuard.paused;
  if(paused)syncRunning=false; // A fenced or stopped scheduler must not strand the retry button.
  if(paused){successNotice.cancel();successNoticeArmed=false;status.classList.remove('anilog-sync-status-quiet');}
  // The pause guard and connection inspection remain available internally.
  // They are not independent user decisions in the ordinary sync dialog.
  pauseButton.hidden=true;resumeButton.hidden=true;switchCheck.hidden=true;
  // One primary recovery action for a connected device. The former Resume
  // and conditional Retry buttons must not compete in the ordinary UI.
  const canRepair=!staging&&!ignoredExistingQR&&!revokeJournal.read()&&profiles.read().phase==='connected'&&profiles.read().active===selectedProfile;
  el('retry').hidden=!canRepair;
  if(canRepair){el('retry').textContent='再同期';el('retry').disabled=busy||recoveryActive||syncRunning;}
  const recoveryEntry=el('resolve-conflict');
  if(recoveryEntry)recoveryEntry.hidden=!canRepair||!confirmedConflict||recoveryActive;
  showConnectionActions();
  if(paused&&profiles.read().phase==='connected'){attention(true);status.textContent=revokeJournal.read()==='pending'?'サーバー登録解除の結果が未確認です。自動同期を安全停止しています。「この端末の同期登録を解除」から解除結果を確認してください。記録は保持されています。':(confirmedConflict?'記録に不一致があるため、同期を一時停止しています。記録は保護されています。「不一致を解消」から残す内容を選べます。':'同期は一時停止中です。記録と接続情報はそのままです。');showSyncVisual('warning');}
 }
 showPauseState();
 if(profiles.read().phase==='disconnected'&&receiving){
  restartGuideOpen=true;showConnectionActions();
  // The QR has already been scanned. Do not tell the user to scan it again.
  restartGuide.hidden=true;
  nextQrStep('手順1：同期先IDを照合','下の「読み取ったQRの同期先ID」とPC側のIDを比較します。一致したら「バックアップを保存する」→確認チェック→「この端末を接続する」の順に進みます。続いてPCで6桁のコードを承認してください。');
  try{
   const comparison=await compareScannedQrDestination({qrUrl:captured.href,siteOrigin:location.origin,apiOrigin:api.origin,
    lineage:storage.read().weeklyOptions.__syncLineage});
   targetLabel.textContent='読み取ったQRの同期先ID：'+comparison.scannedID+'。接続したいPCまたはスマホ側の「同期先ID」と必ず比較してください。'+(comparison.sameDestination?(revokeJournal.read()==='confirmed'?' この端末の旧登録は失効済みです。新しいQRで改めて登録できます。':' このQRは以前の同期先です。別の同期先に変更する場合は、新しいQRを読み取ってください。'):'');
   targetLabel.hidden=false;
   qrTargetAllowed=isProfileReleased();startReconnection.disabled=!(qrTargetAllowed&&reconnectionRevision!==null&&confirmReconnection.checked);
   if(!comparison.sameDestination&&!qrTargetAllowed)nextQrStep('以前の同期登録の解除が必要です','以前の同期先に戻して登録解除を完了してから、新しいQRを読み取ってください。記録は保持されています。');
   if(comparison.sameDestination&&revokeJournal.read()!=='confirmed')nextQrStep('以前の同期先と同じQRです','元の同期先に戻したい場合は「詳細設定・復旧」の「以前の同期先に戻す」を使います。別の同期先に変更したい場合はPCから新しいQRを作成し、もう一度読み取ってください。');
  }catch{
   nextQrStep('QRの同期先を確認できません','この接続は進めず、元のPCで新しいQRを作成して読み取ってください。視聴記録は保護されています。');
   targetLabel.textContent='読み取ったQRの同期先IDを照合できません。接続を中止し、元の端末の新しいQRを読み取ってください。';
   targetLabel.hidden=false;
  }
 }
 pauseButton.addEventListener('click',()=>action(async()=>{
  if(local.getItem(LOCAL_MODE)!=='sync-enabled'||profiles.read().phase!=='connected')throw Error('CONNECTED_DEVICE_REQUIRED');
  pauseGuard.pause();automatic?.stop();automatic=null;
  showPauseState();
  switchResult.hidden=false;
  switchResult.textContent='新しい同期通信を停止しました。開始済みの通信は完了する場合があります。他の古いタブも閉じてください。記録と未送信変更は保持しています。';
 }));
 resumeButton.addEventListener('click',()=>action(async()=>{
  if(revokeJournal.read())throw Error('SELF_REVOKE_NOT_RESUMABLE');
  if(local.getItem(LOCAL_MODE)!=='sync-enabled'||profiles.read().phase!=='connected')throw Error('CONNECTED_DEVICE_REQUIRED');
  // Never resume another lineage, an empty checkpoint or a corrupt pause flag.
  inspectConnectionSwitch({storage,vault,apiOrigin:api.origin});
  pauseGuard.resume({verified:true});
  try{await running.resumeAutomatic({passphrase:await keys.read()})}
  catch(e){pauseGuard.pause();automatic?.stop();automatic=null;showPauseState();throw e}
  showPauseState();
  switchResult.hidden=false;
  switchResult.textContent='同期を再開しました。結果は同期状態で確認してください。';
 }));
 switchCheck.addEventListener('click',()=>action(async()=>{
  // Never initiate a QR claim or change the server box in this operation.
  const x=inspectConnectionSwitch({storage,vault,apiOrigin:api.origin});
  switchResult.hidden=false;
  switchResult.textContent='端末内の最終確認済み同期との差分：'+(x.localDiffersFromCheckpoint?'あり（未送信変更の可能性）':'なし（遠隔の最新状態は未確認）')+
   '。別の同期先へ切り替える処理は実行していません。端末内の記録・接続情報はすべて保持しています。';
 }));
 // When another tab pauses this origin, stop scheduling new requests here too.
 // Already in-flight operations and older, unguarded application tabs cannot
 // be cancelled this way: explicitly close all older tabs before transfer.
 window.addEventListener?.('storage',event=>{
  if(event.key===CONNECTION_PROFILE_KEY){successNotice.cancel();successNoticeArmed=false;status.classList.remove('anilog-sync-status-quiet');
   // Other tabs must not continue scheduling against an obsolete profile.
   automatic?.stop();automatic=null;attention(true);status.textContent='別のタブで接続設定が変更されました。記録は保持しています。このタブは閉じ、最新の画面を開いてください。';return;
  }
  if(event.key!==SYNC_PAUSE_KEY+profileSuffix(selectedProfile))return;
  successNotice.cancel();successNoticeArmed=false;status.classList.remove('anilog-sync-status-quiet');
  if(pauseGuard.paused){automatic?.stop();automatic=null;showPauseState()}
  else {attention(true);status.textContent='別のタブで同期が再開されました。このタブも再読み込みして接続状態を確認してください。';
   resumeButton.hidden=true;pauseButton.hidden=true;switchCheck.hidden=true;}
 });
 const panelRoot=document.getElementById('formal-sync-controls');
 // Reuse the existing QR panel, hide developer-only bootstrap/unlock controls.
 for(const n of panelRoot.children)if(n.id!=='v407-pairing')n.hidden=true;
 const panelUI=panelRoot.querySelector('#v407-pairing');root.append(panelRoot);
 // A restored member has no pending pairing role event. Hide old guidance
 // up front; an explicit QR journey reveals it through the existing handler.
 panelUI.querySelector('[data-v407="status"]').hidden=!receiverJourneyActive;
 panelRoot.hidden=profileState.phase==='disconnected'||profileState.phase==='preparing';
 for(const selector of ['[data-v408="box-id"]','[data-v408="unlock-owner"]','[data-v409="first-owner"]','[data-v407="repair"]','[data-v407="sync"]'])panelUI.querySelector(selector).hidden=true;
 panelUI.querySelector('[data-v407="invite"]').textContent='新しい端末を追加する';
 const inviteButton=panelUI.querySelector('[data-v407="invite"]');
 // Receiver QR/claim and disconnected setup remain in their original place.
 // Only a connected management device nests its EXISTING QR form under the
 // owner device list. Moving the node (not cloning it) preserves V407's
 // registered handlers, owner/6-digit authorization and live pairing state.
 // A browser that already used v2 local-only saving must durably adopt the
 // receiver purpose before entering the existing QR claim panel. Never infer
 // server approval from this local purpose; the six-digit flow is unchanged.
 if(!staging&&selectedProfile==='legacy'&&setup.readReceipt().v===2&&setup.readReceipt().role==='owner'&&mode==='encrypted-local'){
  const savedInvitation=await invitations.read(restored.passphrase);
  if(receiving||savedInvitation){
   if(!productTabs||busy||recoveryActive||activeSyncs||pendingLocalRequests||rawProductGate?.inspect().foreground||rawProductGate?.inspect().waiting||rawProductGate?.inspect().maintenance||window.__formalUI?.localResetIdle?.()!==true)throw Error('LOCAL_RECEIVER_IDLE_AND_TAB_LOCK_REQUIRED');
   localQrTransition=true;
   try{
    const adopted=await privateOperationGate.withForeground(()=>productTabs.withExclusiveIfNoPeers(()=>setupCore.adoptLocalReceiver({invitation:receiving?captured:savedInvitation,invitationStore:invitations,intentStore:intents,
     sealedCredentials:createV408StagingSealedDeviceCredentials({idb:scopedIDB,locks:scopedLocks})})));
    if(adopted?.phase!=='LOCAL_RECEIVER_READY')throw Error('LOCAL_RECEIVER_CLOSE_OTHER_TABS');
    receiverJourneyActive=true;
   }finally{localQrTransition=false}
  }else if(qrFlow){
   // A UI resume bit has no QR credentials. Do not offer owner registration.
   el('retry').hidden=true;attention(true);
   status.textContent='QR情報を確認できません。記録は保持しています。元の端末で新しいQRを発行し、もう一度読み取ってください。';
   nextQrStep('QRをもう一度読み取ってください','6桁コードは、正しい招待QRを受け取ったあとに表示されます。',{force:true,device:'新しい端末で操作'});
   return {phase:'LOCAL_QR_RESCAN_REQUIRED',storage,vault,setup};
  }
 }
 let authorityRole=null;
 if(!staging&&mode==='sync-enabled'&&profiles.read().phase==='connected'&&!authorityBlocked()&&!readOwnerClosure()&&!revokeJournal.read()){
  const credentials=createV408StagingSealedDeviceCredentials({idb:scopedIDB,locks:scopedLocks});let t;
  try{const line=checkLineage(storage.read().weeklyOptions.__syncLineage);t=await credentials.resume({vault,passphrase:await keys.read(),fetcher:createV405BrowserWorkerFetch({apiOrigin:api.origin,siteOrigin:location.origin,pageOrigin:location.origin,browserFetch}),expectedApiRoot:api.origin,expectedOrigin:location.origin,expectedBoxId:line.boxId});authorityRole=await getOwnRole(t)}catch{pauseGuard.pause();attention(true);}finally{t?.masterKey?.fill(0)}
 }
 const receiver=staging||(authorityRole!==null?authorityRole==='member':selectedProfile!=='legacy'||setup.readReceipt().role==='receiver');
 // An ineligible QR must never fall through into new-owner registration.
 if(receiving&&!receiver&&mode!=='sync-enabled')throw Error('LOCAL_RECEIVER_SETUP_NOT_ELIGIBLE');
 // Connected screen: main recovery first, routine device administration second.
 // Existing DOM controls are moved, not duplicated; all registered handlers,
 // authorization, confirmation and encrypted sync data paths remain intact.
 if(!staging&&profiles.read().phase==='connected'){
  const primaryActions=document.createElement('div');
  primaryActions.className='anilog-sync-primary-actions';
  el('restart-sync').before(primaryActions);
  primaryActions.append(el('retry'));
  // Potentially destructive connection reset belongs behind the existing
  // explicit disclosure, without removing its backup/revoke confirmation.
  const advancedActions=connectionActions.querySelector('.anilog-sync-advanced-actions');
  advancedActions.append(el('restart-sync'),el('restart-description'),restartConfirm,ownerCloseOpen,authorityOpen,authorityDescription);
  if(!receiver&&selectedProfile){
   primaryActions.append(manageDevices);
   primaryActions.after(deviceManagement);
   // The QR flow is the original form: reopening retains its in-flight state.
   // Keep the reassurance note above the add-device action.
   // The note uses the same right edge as the registered-device count.
   const revokeNote=deviceManagement.querySelector('.anilog-device-revoke-note');
   deviceList.after(revokeNote,panelRoot);
   // Device-list inspection must not expose QR troubleshooting before an
   // add-device journey. V407 can render/restore invitation state at any time,
   // so gate the disclosure independently of its own `hidden` assignment.
   const ownerQrTools=panelUI.querySelector('[data-v407="tools"]');
   const beforeAddClass='anilog-sync-tools-before-add';
   ownerQrTools.classList.add(beforeAddClass);
   // A previously started claim may be restored after a reload. Keep its
   // read-only status inspection accessible even if fresh invitation is blocked.
   root.addEventListener('anilog-pairing-visual-state',event=>{
    const {role,phase,hasQr}=event.detail??{};
    if(role==='owner'&&((phase==='OWNER_INVITED'&&hasQr)||phase==='OWNER_CLAIMED'))ownerQrTools.classList.remove(beforeAddClass);
   });
   inviteButton.addEventListener('click',()=>{
    ownerQrTools.classList.remove(beforeAddClass);
    ownerJourneyActive=true;const v=panelUI.querySelector('[data-v407="status"]');if(v)v.hidden=false;
    nextQrStep('QRを準備しています','QRが表示されたら、新しい端末で読み取ってください。',{force:true,step:1,device:'新しい端末で操作'});
   });
   root.closest('dialog')?.addEventListener('close',()=>{
    // If the QR session is still live, do not hide its recovery-only controls.
    if(!['OWNER_INVITED','OWNER_CLAIMED','OWNER_APPROVAL_BLOCKED'].includes(running?.panel?.state?.phase))ownerQrTools.classList.add(beforeAddClass);
   });
  }
 }
 // A QR scan plus a confirmed local cutover is sufficient to submit the
 // receiver claim. The owner still approves the exact six digits explicitly.
 // Keep only the actions relevant to this device; staging diagnostics remain
 // untouched and this does not alter any security checks.
  root.closest('dialog')?.addEventListener('close',()=>{
   if(!receiver){ownerJourneyActive=false;if(qrNext)qrNext.hidden=true;const v=panelUI.querySelector('[data-v407="status"]');if(v)v.hidden=true;}
   deviceManagement.hidden=true;el('device-confirm').hidden=true;selectedRemoval=null;
   manageDevices.setAttribute('aria-expanded','false');
   manageDevices.textContent='登録済み端末を管理';
  });
  // Registration ID belongs under the destination ID. Resolve local sealed
  // credentials only when the sync dialog is opened, not during page startup.
  const ownDeviceInfo=el('own-device-info');
  const ownDeviceIdValue=el('own-device-id-value');
  const syncDialog=root.closest('dialog');
  ownDeviceInfo.hidden=staging||profiles.read().phase!=='connected'||local.getItem(LOCAL_MODE)!=='sync-enabled';
  let ownDeviceIdRequest=0,ownDeviceIdResolved=false;
  async function refreshOwnDeviceId(){
   ownDeviceInfo.hidden=staging||profiles.read().phase!=='connected'||local.getItem(LOCAL_MODE)!=='sync-enabled';
   if(ownDeviceInfo.hidden||!syncDialog?.open||ownDeviceIdResolved)return;
   const request=++ownDeviceIdRequest;
   ownDeviceIdValue.textContent='確認中…';
   let transport;
   try{
    transport=await getRegisteredTransport();
    if(request!==ownDeviceIdRequest||!syncDialog.open)return;
    if(profiles.read().phase!=='connected'||profiles.read().active!==selectedProfile)throw Error('DEVICE_PROFILE_CHANGED');
    ownDeviceIdValue.textContent=shortDeviceId(transport.device.deviceId);
    ownDeviceIdResolved=true;
   }catch{
    if(request===ownDeviceIdRequest&&syncDialog.open)ownDeviceIdValue.textContent='登録IDを確認できません';
   }finally{
    if(transport?.masterKey instanceof Uint8Array)transport.masterKey.fill(0);
   }
  }
  syncDialog.addEventListener('anilog-sync-dialog-open',()=>{void refreshOwnDeviceId()});
  syncDialog.addEventListener('close',()=>{ownDeviceIdRequest++});
  if(syncDialog.open)void refreshOwnDeviceId();
  manageDevices.hidden=receiver||staging||profiles.read().phase!=='connected';
  const localNames=createLocalDeviceNames(local,selectedProfile);
  let selectedRemoval=null;
  async function updateDeviceList(){
   // A newly opened panel may have a cached Owner session; keep fresh QR
   // issuance disabled until the current server-side device list is verified.
   running.panel.setInviteSlotAvailable(false);
   deviceManagementStatus.textContent='登録端末を確認中…';
   const inviteHint=el('device-invite-status');
   inviteHint.hidden=true;inviteHint.textContent='';
   let t,list;
   try{
    t=await getRegisteredTransport();
    // The authenticated GET /devices proves that this exact device is the
    // registered Owner. It also works while automatic record sync is paused.
    // Reuse that proof to unlock the EXISTING QR panel without resuming sync.
    list=await listOwnerDevices(t);
    const state=profiles.read();
    const safe=state.phase==='connected'&&state.active===selectedProfile&&
     !staging&&!ignoredExistingQR&&!recoveryActive&&!revokeJournal.read()&&
     local.getItem(LOCAL_MODE)==='sync-enabled'&&pauseGuard.read()!=='invalid'&&
     !deviceManagement.hidden;
    const pairingState=running.panel.state;
    if(safe&&!pairingState.ownerAttached&&!pairingState.stopped&&!pairingState.busy){
     running.panel.attachOwner({flow:running.flow,owner:{...t.device},vault,
      boxId:t.boxId,masterKey:new Uint8Array(t.masterKey)});
    }
    // Disabling at the verified server limit is presentation only; the
    // Worker remains the authority on enrollment and its race conditions.
    running.panel.setInviteSlotAvailable(safe&&list.activeDevices<list.maxDevices);
    // An inaccessible action must explain itself, but never bypass a
    // revocation fence, corrupt pause flag, or the pairing panel's STOP.
    if(!safe){
     inviteHint.textContent='端末追加は現在の接続状態では実行できません。接続設定と同期状態を確認してください。';
    }else if(running.panel.state.stopped){
     inviteHint.textContent='接続操作が安全停止中です。QRの状態を確認し、記録を消さずに再読み込みしてください。';
    }else if(running.panel.state.busy){
     inviteHint.textContent='端末の接続処理を実行中です。完了後に状態を確認してください。';
    }else if(list.activeDevices>=list.maxDevices){
     inviteHint.textContent='登録上限の4台に達しています。不要な端末の登録を解除してから追加してください。';
    }else if(!running.panel.state.ownerAttached){
     inviteHint.textContent='端末追加の管理者権限を確認できませんでした。通信状態をご確認ください。';
    }
    inviteHint.hidden=!inviteHint.textContent;
   }catch(error){
    inviteHint.textContent='端末追加の管理者権限または通信を確認できません。記録は保持されています。';
    inviteHint.hidden=false;
    deviceManagementStatus.textContent='登録端末を取得できませんでした。通信状態を確認し、管理画面を開き直してください。';
    throw error;
   }finally{
    // This throwaway read-only transport is not used by the invitation.
    // The panel owns its separately copied key after successful validation.
    if(t?.masterKey instanceof Uint8Array)t.masterKey.fill(0);
   }
   deviceCount.textContent='登録数：'+list.activeDevices+' / '+list.maxDevices+'台';
   deviceList.replaceChildren();selectedRemoval=null;
   for(const item of list.devices){
    const row=document.createElement('div');row.className='anilog-device-row';
    const identity=document.createElement('div');identity.className='anilog-device-identity';
    const heading=document.createElement('strong');
    const registered=document.createElement('small');
    const date=new Date(item.createdAt).toLocaleDateString('ja-JP');
    const name=localNames.get(item.deviceId);
    const standard=item.isThisDevice?'この端末（管理者）':item.role==='owner'?'管理端末':'追加端末';
    heading.textContent=name?name+' ・ '+standard:standard;
    registered.textContent='ID: '+shortDeviceId(item.deviceId)+' ・ 登録 '+date;
    identity.append(heading,registered);row.append(identity);
    if(item.role==='member'&&!item.isThisDevice){
     const choose=document.createElement('button');choose.type='button';choose.textContent='解除する';
     choose.addEventListener('click',()=>{
      selectedRemoval=item;
      deviceManagementStatus.textContent=(localNames.get(item.deviceId)||'追加端末')+'（'+shortDeviceId(item.deviceId)+'）を解除します。IDを確認してください。';
      el('device-confirm').hidden=false;el('device-confirm-check').checked=false;el('device-revoke').disabled=true;
     });row.append(choose);
    }
    // Aliases are optional, local-only and never used to identify a revoke target.
    if(!item.isThisDevice){
     const edit=document.createElement('button');edit.type='button';
     edit.textContent=name?'名前を変更':'名前を付ける';
     edit.addEventListener('click',()=>{
      if(row.querySelector('.anilog-device-name-edit'))return;
      const form=document.createElement('div');form.className='anilog-device-name-edit';
      const input=document.createElement('input');input.type='text';input.maxLength=24;
      input.placeholder='例：iPad';input.setAttribute('aria-label','この端末の名前');input.value=localNames.get(item.deviceId);
      const save=document.createElement('button');save.type='button';save.textContent='保存';
      const cancel=document.createElement('button');cancel.type='button';cancel.textContent='やめる';
      const close=()=>{form.remove();edit.hidden=false};
      cancel.addEventListener('click',close);
      save.addEventListener('click',()=>{
       try{
        const saved=localNames.save(item.deviceId,input.value);
        heading.textContent=saved?saved+' ・ '+standard:standard;
        edit.textContent=saved?'名前を変更':'名前を付ける';
        deviceManagementStatus.textContent='端末名を保存しました（このブラウザのみ）。';
        close();
       }catch{deviceManagementStatus.textContent='端末名を保存できませんでした。ブラウザの保存設定を確認してください。';}
      });
      form.append(input,save,cancel);row.append(form);edit.hidden=true;input.focus();
     });
     row.append(edit);
    }
    deviceList.append(row);
   }
   el('device-confirm').hidden=true;
   deviceManagementStatus.textContent='';
  }
  function closeDeviceManagement(){
   deviceManagement.hidden=true;
   el('device-confirm').hidden=true;
   selectedRemoval=null;
   manageDevices.setAttribute('aria-expanded','false');
   manageDevices.textContent='登録済み端末を管理';
  }
  manageDevices.setAttribute('aria-controls','anilog-device-management');
  manageDevices.setAttribute('aria-expanded','false');
  manageDevices.addEventListener('click',()=>{
   if(!deviceManagement.hidden){closeDeviceManagement();return;}
   action(async()=>{
    if(staging||profiles.read().phase!=='connected')throw Error('MANAGEMENT_NOT_CONNECTED');
    deviceManagement.hidden=false;
    manageDevices.setAttribute('aria-expanded','true');
    manageDevices.textContent='登録済み端末を管理';
    await updateDeviceList();
   });
  });
  el('device-management-close').addEventListener('click',closeDeviceManagement);
  el('device-confirm-check').addEventListener('change',()=>{el('device-revoke').disabled=!el('device-confirm-check').checked});
  el('device-cancel').addEventListener('click',()=>{selectedRemoval=null;el('device-confirm').hidden=true});
  el('device-revoke').addEventListener('click',()=>action(async()=>{
   if(!selectedRemoval||!el('device-confirm-check').checked||selectedRemoval.role!=='member'||selectedRemoval.isThisDevice)throw Error('REVOKE_TARGET_NOT_CONFIRMED');
   // Bind this explicit confirmation before any asynchronous operation.
   const selection=selectedRemoval,target=selection.deviceId;
   const unchanged=()=>selectedRemoval===selection&&el('device-confirm-check').checked&&
    !staging&&profiles.read().phase==='connected'&&profiles.read().active===selectedProfile&&!revokeJournal.read();
   if(!unchanged())throw Error('REVOKE_CONTEXT_CHANGED');
   const t=await getRegisteredTransport();
   const before=await listOwnerDevices(t);
   if(!unchanged()||!before.devices.some(d=>d.deviceId===target&&d.role==='member'&&!d.isThisDevice))throw Error('REVOKE_TARGET_CHANGED');
   deviceManagementStatus.textContent='解除結果を確認中です。結果が分からない場合は、一覧を更新してください。';
   let postError=null;
   try{await revokeSelectedMember(t,target)}catch(error){postError=error}
   // The POST may have committed even if its response was lost. Reconcile
   // the same captured target using an authenticated read, never another POST.
   const after=await listOwnerDevices(t);
   if(after.devices.some(d=>d.deviceId===target))throw postError??Error('REVOKE_READBACK_MISMATCH');
   await updateDeviceList();
   deviceManagementStatus.textContent='端末 '+shortDeviceId(target)+' の解除を確認しました。現在の登録数：'+after.activeDevices+' / 4台。ほかの端末と記録はそのままです。';
  }));

 const hide=selector=>{const node=panelUI.querySelector('[data-v407="'+selector+'"]');if(node)node.hidden=true};
 hide('claim');hide('sync');
 panelUI.querySelector('[data-v407="refresh"]').textContent='QRの申請状況を確認';
 panelUI.querySelector('[data-v407="approve"]').textContent='承認する';
 if(receiver){
  for(const id of ['invite','copy','qr','code','approve','receive','repair','refresh'])hide(id);
  panelUI.querySelector('[data-v407="check"]').textContent='承認状態を確認';
  panelUI.querySelector('[data-v407="receive"]').textContent='接続を完了';
 }else{for(const id of ['receiver-code','check','receive','repair'])hide(id)}
 function schedule(_session,fresh){
  automatic?.stop();automatic=null;
  if(localResetting||pauseGuard.paused||profiles.read().phase!=='connected'||profiles.read().active!==selectedProfile){showPauseState();return;}
  automatic=createAutomaticSync({syncOnce:async()=>{assertLocalAvailable();activeSyncs++;try{pauseGuard.assertAllowed();const s=await fresh();pauseGuard.assertAllowed();return await s.syncOnce()}finally{activeSyncs--;if(productMaintenance)requestPrivateMaintenance()}},onState:s=>{
   if(pauseGuard.paused)return;
   syncRunning=s.phase==='syncing';
   confirmedConflict=s.phase==='conflict';
   // The engine reports a verified durable result. Never infer completion
   // from pressing the retry button or finishing the conflict review UI.
   if(s.phase!=='synced'){successNotice.cancel();status.classList.remove('anilog-sync-status-quiet');}
   const labels={
    syncing:'同期先に接続し、記録を照合しています。同期はまだ完了していません。',
    synced:'同期は有効です。',
    pending:'記録はこの端末に保存されています。同期結果はまだ確認できていません。',
    offline:'オフラインのため同期できません。記録はこの端末に保存されています。通信が戻ったら「再同期」で確認してください。',
    unavailable:'同期先との通信または保存を確認できませんでした。記録は保持されています。通信状態を確認し「再同期」を押してください。',
    conflict:'端末間で不一致のある記録があります。自動では上書きしません。「不一致を解消」から残す内容を選んでください。'
   };
   status.textContent=labels[s.phase]??'端末に記録を保存しました。同期の確認が必要です。';
   if(s.phase==='pending'&&s.status!==undefined){
    status.textContent='同期は完了していません。記録はこの端末に保持されています。接続状態と同期できなかった項目を確認してください。';
   }
   // Use the scheduler's real state, never inferred keywords or timer expiry.
   showSyncVisual(classifySyncVisualPhase(s.phase,s.status));
   if(s.phase==='synced'){
    if(successNoticeArmed){successNoticeArmed=false;successNotice.show()}
    else successNotice.settled();
   }else if(['offline','unavailable','conflict'].includes(s.phase)||
    (s.phase==='pending'&&s.status!==undefined))successNoticeArmed=false;
   // Only the sync result, never the button click, can assert completion.
   if(s.phase==='synced'&&!(receiving&&mode==='sync-enabled'))attention(false);
   else if(s.phase==='conflict'||s.phase==='unavailable'||s.phase==='offline'||['blocked','too-large','unconfirmed'].includes(s.status))attention(true);
   const recoveryEntry=el('resolve-conflict');
   if(recoveryEntry)recoveryEntry.hidden=!confirmedConflict||recoveryActive;
   const conflictDetails=el('conflict-details');
   if(conflictDetails){
    conflictDetails.hidden=!confirmedConflict;
    if(!confirmedConflict)conflictDetails.open=false;
   }
   el('conflicts').hidden=!confirmedConflict;
   el('conflicts').textContent=confirmedConflict?summarizeSyncConflictPaths(s.conflicts).map(c=>c.path+' / '+c.reason).join('\n'):'';
   el('retry').hidden=false;el('retry').textContent='再同期';
   el('retry').disabled=busy||recoveryActive||syncRunning;
   // A retry must not silently enter a data-selection workflow. The user
   // explicitly opens it only after a confirmed conflict is displayed.
   // A completed presentation must not outlive the actual sync state.
   // This only changes guidance; retry, authorization and durability stay unchanged.
   if(receiver&&qrNext&&!qrNext.hidden&&s.phase!=='synced'){
    const waiting=s.phase==='syncing'||(s.phase==='pending'&&s.status===undefined);
    nextQrStep(waiting?'この端末の同期結果を確認しています':'この端末の同期はまだ確認できません',waiting?'同期結果が確認できるまでお待ちください。保存した記録は保持しています。':'下の同期状態を確認してください。記録は端末に保持しています。通信が戻ってから「再同期」で結果を確認できます。',{force:true,step:3,device:'この端末で確認',state:waiting?'active':'needs-attention'});
   }
   if(s.phase==='synced'&&receiver&&(qrFlow||!qrNext.hidden))nextQrStep('この端末の同期が完了しました','接続できました。この画面を閉じて使えます。',{force:qrFlow||!qrNext.hidden,step:3,device:'この端末：同期済み',state:'done'});
   if(s.phase==='synced')void running?.confirmAutomaticRole();
  }});automatic.start();
  // A registered receiver has no further pairing actions. Avoid leaving a
  // disabled "complete connection" button beside normal watchlist usage.
  if(receiver){hide('check');hide('receive');hide('receiver-code')}
 }
 // A failed/expired QR must not permanently pin the new device to an
 // unusable invitation. An explicitly rescanned fresh QR replaces only this
 // encrypted invitation, never its local records or any already-authorized
 // registration intent. The latter must be resumed rather than overwritten.
 const pendingIntent=receiver?await intents.read(restored.passphrase):null;
 let invitation=receiver?await invitations.read(restored.passphrase):null;
 if(staging){
  if(!invitation&&!pendingIntent)throw Error('STAGED_QR_MISSING_KEEP_ORIGINAL');
  if(receiving&&invitation&&(invitation.href!==captured.href||invitation.hash!==captured.hash))throw Error('STAGED_QR_REPLACEMENT_DENIED');
 }
 if(receiver&&mode==='encrypted-local'&&!pendingIntent&&receiving&&!staging){
  if(!invitation)await invitations.create(captured,restored.passphrase);
  else if(invitation.href!==captured.href||invitation.hash!==captured.hash)
   await invitations.replace(invitation,preserveReceiverInvitation(invitation,captured),restored.passphrase);
  invitation=captured;
 }
 if(mode!=='encrypted-local'||pendingIntent)invitation=null;
 const claimStore=invitation?createEncryptedReceiverClaimStore({invitations,invitation,getPassphrase:()=>keys.read()}):undefined;
 running=prepareV411StagingPanel({root:panelRoot,ui:{...ui,commitSaved:(r,w)=>{storage.attachVerified();ui.commitSaved(r,w)}},
  siteOrigin:location.origin,apiOrigin:api.origin,formalProduction:true,autoClaimReceiver:receiver&&!!invitation?.hash?.startsWith('#anilog-pair='),idb,locks,browserFetch,location:invitation??location,history:window.history,
  createVault:()=>vault,createCredentials:()=>createV408StagingSealedDeviceCredentials({idb:scopedIDB,locks:scopedLocks}),claimStore,
  getPassphrase:()=>keys.read(),onSession:schedule,
  receiveIntoLocal:async({transport,device,masterKey,passphrase})=>{
   try{
    await preparePairedFormalRegistration({apiOrigin:api.origin,siteOrigin:location.origin,storage,vault,intentStore:intents,passphrase,transport,device,masterKey,independentVault:factory});
    await register({fromPairing:true});
    return {phase:'FIRST_RECEIVER_AND_SEALED_DEVICE_VERIFIED',serverRevision:vault.readSyncCheckpoint().serverRevision,records:Object.keys(storage.read().records).length};
   }finally{masterKey.fill(0)}
  },withSyncOperation:privateOperationGate?fn=>privateOperationGate.withForeground(fn).finally(()=>{if(productMaintenance)requestPrivateMaintenance()}):undefined,beforeSync:()=>{if(authorityBlocked())throw Error('OWNER_AUTHORITY_NOT_RESUMABLE');if(readOwnerClosure())throw Error('OWNER_CLOSE_NOT_RESUMABLE');if(!staging&&revokeJournal.read())throw Error('SELF_REVOKE_NOT_RESUMABLE');pauseGuard.assertAllowed();if(profiles.read().phase!=='connected'||profiles.read().active!==selectedProfile)throw Error('PROFILE_NOT_ACTIVE');const line=storage.read().weeklyOptions.__syncLineage;storage.assertSyncHistory({api:api.origin,boxId:line?.boxId})}});
 if(!staging&&profiles.read().phase==='connected')installConflictRecovery({root,locks,scope:suffix,vault,isEligible:()=>local.getItem(LOCAL_MODE)==='sync-enabled'&&confirmedConflict,
  isPaused:()=>pauseGuard.paused,isQuiescent:()=>activeSyncs===0,
  assertContext:()=>{if(!recoveryActive||!pauseGuard.paused||activeSyncs||profiles.read().phase!=='connected'||profiles.read().active!==selectedProfile||local.getItem(LOCAL_MODE)!=='sync-enabled')throw Error('REVIEW_CONTEXT_CHANGED');const line=vault.readCurrent().weeklyOptions.__syncLineage;storage.assertSyncHistory({api:api.origin,boxId:line?.boxId})},
  begin:async()=>{recoveryActive=true;pauseGuard.pause();automatic?.stop();automatic=null;status.textContent='不一致のある記録を安全に確認しています。保存内容はまだ変更していません。';showSyncVisual('warning');await ui.whenWritesIdle();if(activeSyncs)throw Error('WAIT_FOR_SYNC_COMPLETION');await vault.refresh();ui.hydrate(vault.readCurrent());},
  end:()=>{recoveryActive=false;showPauseState();},
  getTransport:async()=>running.sealedCredentials.resume({vault,passphrase:await keys.read(),fetcher:createV405BrowserWorkerFetch({apiOrigin:api.origin,siteOrigin:location.origin,pageOrigin:location.origin,browserFetch}),expectedApiRoot:api.origin,expectedOrigin:location.origin,expectedBoxId:vault.readCurrent().weeklyOptions.__syncLineage.boxId}),
  complete:async()=>{await storage.refresh();ui.hydrate(storage.read());recoveryActive=false;confirmedConflict=false;pauseGuard.resume({verified:true});showPauseState();successNoticeArmed=true;try{await running.resumeAutomatic({passphrase:await keys.read()});return {automaticRestored:true}}catch{successNoticeArmed=false;pauseGuard.pause();automatic?.stop();automatic=null;showPauseState();return {automaticRestored:false}} }
 });
 async function finishStagedCutover(password){
  const oldVault=createFormalProductionANIPrimary({idb,locks,profileId:profileState.active});
  const fetcher=createV405BrowserWorkerFetch({apiOrigin:api.origin,siteOrigin:location.origin,pageOrigin:location.origin,browserFetch});
  await completeVerifiedStagedProfile({setup,setupLocal,profiles,selectedProfile,sourceProfile:profileState.active,
   sourceRevision:profileState.sourceRevision,storage,vault,sealedCredentials:running.sealedCredentials,oldVault,
   passphrase:password,apiOrigin:api.origin,siteOrigin:location.origin,fetcher,exclusive:profileExclusive});
  location.reload();
 }
 async function register({fromPairing=false}={}){
  const password=await keys.read();if(!password)throw Error('SETUP_KEY_REQUIRED');
  if(staging&&setupLocal.getItem(LOCAL_MODE)==='sync-enabled')return finishStagedCutover(password);
  const existing=await intents.read(password);
  if(!existing){if(receiver)throw Error('RECEIVER_APPROVAL_REQUIRED');
   await prepareFormalRegistration({registrationMode:'self-service',apiOrigin:api.origin,siteOrigin:location.origin,storage,vault,intentStore:intents,passphrase:password,independentVault:factory});}
  if(staging){
   const oldBefore=createFormalProductionANIPrimary({idb,locks,profileId:profileState.active});
   await oldBefore.unlock(password);
   if(oldBefore.readRevision()!==profileState.sourceRevision||profiles.read().phase!=='ready')throw Error('SOURCE_CHANGED_STOP_BEFORE_REMOTE_WRITE');
  }
  const result=await completeFormalRegistration({networkApproved:true,apiOrigin:api.origin,siteOrigin:location.origin,pageOrigin:location.origin,
   storage,vault,intentStore:intents,passphrase:password,independentVault:factory,sealedCredentials:running.sealedCredentials,ui,uiBridge:running.bridge,locks,browserFetch,
   getChallenge:({binding})=>requestRegistrationChallenge({apiOrigin:api.origin,binding,container:el('challenge'),document,events:window})});
  await setup.confirmEnabled({apiOrigin:api.origin,boxId:result.boxId,credentialsVerified:true});
  if(staging){await finishStagedCutover(password);return result;}
  await showDestination();
  showPauseState();
  // Reload follows a durable ON marker; startup uses the same password-free
  // restore path as every later visit. No credentials are inserted into inputs.
  if(!receiver)location.reload();
  else if(!fromPairing)await running.resumeAutomatic({passphrase:password});
  return result;
 }
 el('retry').addEventListener('click',()=>action(async()=>{
  if(authorityBlocked()){authorityOpen.hidden=false;await authorityUI.show();return;}
  if(readOwnerClosure()){ownerCloseOpen.hidden=false;await ownerCloseUI.show();return;}
  successNotice.cancel();status.classList.remove('anilog-sync-status-quiet');
  const currentMode=local.getItem(LOCAL_MODE);
  // A staged switch has its own durable registration/confirmation. Do not
  // mistake the old origin-wide sync-enabled marker for the stage's state.
  if(staging){
   const password=await keys.read();if(!password)throw Error('SETUP_KEY_REQUIRED');
   const pending=await intents.read(password);
   const targetEnabled=setupLocal.getItem(LOCAL_MODE)==='sync-enabled';
   const savedQr=!targetEnabled&&!pending?await invitations.read(password):null;
   const next=classifyStagedSyncRetry({staging:true,targetEnabled,pendingIntent:!!pending,hasSavedInvitation:!!savedQr});
   if(next==='RELOAD_SAVED_QR'){location.reload();return;}
   if(next==='MISSING_SAVED_QR')throw Error('STAGED_QR_MISSING_KEEP_ORIGINAL');
   await register();return;
  }
  if(revokeJournal.read()==='pending')throw Error('SELF_REVOKE_PENDING_USE_RESTART');
  const retryKind=classifyExistingSyncRetry({mode:currentMode,profilePhase:profiles.read().phase,scannedQrIgnored:ignoredExistingQR});
  if(retryKind!=='NOT_APPLICABLE'&&retryKind!=='EXISTING_CONNECTION_ONLY'){
   automatic?.stop();automatic=null;el('retry').hidden=true;attention(true);showConnectionActions();
   status.textContent=retryKind==='QR_REQUIRES_EXPLICIT_SWITCH'
    ?'新しいQRはまだ適用していません。元の同期先を続けるにはページを再読み込みしてください。別の同期先へ変更するには「詳細設定・復旧」の「この端末の同期登録を解除」から進み、バックアップを保存してください。視聴記録は消えません。'
    :'この端末は接続解除または再接続準備中です。通常の「再同期」では古い同期先へ通信しません。画面に表示されたバックアップ・QR接続手順を進めてください。記録は保持されています。';
   return;
  }
  if(currentMode==='sync-enabled'&&profiles.read().phase==='connected'&&pauseGuard.paused){
   // The user requests a check of the SAME verified lineage. No QR pairing,
   // WAL deletion, or claims of success before a durable sync result.
   if(revokeJournal.read())throw Error('SELF_REVOKE_NOT_RESUMABLE');
   inspectConnectionSwitch({storage,vault,apiOrigin:api.origin});
   if(window.navigator?.onLine===false){
    status.textContent='オフラインのため再同期を開始できません。記録と接続情報は保持されています。通信が戻ったらもう一度「再同期」を押してください。';showSyncVisual('warning');return;
   }
   status.textContent='再同期を準備しています。同期先との照合が終わるまで完了ではありません。';showSyncVisual('working');
   successNoticeArmed=true;
   pauseGuard.resume({verified:true});
   try{await running.resumeAutomatic({passphrase:await keys.read()})}
   catch(e){successNoticeArmed=false;pauseGuard.pause();automatic?.stop();automatic=null;showPauseState();throw e}
   showPauseState();return;
  }
  if(automatic){
   if(window.navigator?.onLine===false){status.textContent='オフラインのため同期できません。記録は保持されています。通信が戻ってから再同期してください。';showSyncVisual('warning');return;}
   status.textContent='同期先との照合を再試行します。結果を確認しています。';showSyncVisual('working');
   successNoticeArmed=true;
   automatic.resumeAfterConflict();return;
  }
  if(currentMode==='sync-enabled'){
   // Restart only the established, unchanged connection.
   if(window.navigator?.onLine===false){status.textContent='オフラインのため同期できません。記録は保持されています。通信が戻ってから再同期してください。';showSyncVisual('warning');return;}
   status.textContent='同期先との接続を準備しています。同期が完了したか確認しています。';showSyncVisual('working');
   successNoticeArmed=true;
   try{await running.resumeAutomatic({passphrase:await keys.read()})}catch(error){successNoticeArmed=false;throw error}return;
  }
  if(currentMode==='preparing'){await setup.resume();location.reload();return}
  if(currentMode===null)throw Error('LOCAL_SETUP_REQUIRED');
  if(currentMode==='encrypted-local'){
   const password=await keys.read();
   if(receiver&&!await intents.read(password)){
    if(await invitations.read(password)){location.reload();return;}
    status.textContent='記録を保持しています。元の端末で新しい招待QRを発行して読み取ってください。';return;
   }
   await register();return;
  }
  throw Error('UNKNOWN_SETUP_STATE_KEEP_ORIGINAL');
 }));
 if(authorityBlocked()){showConnectionActions();authorityOpen.hidden=false;status.after(authorityOpen);el('retry').hidden=true;status.textContent='管理権限の変更結果が未確認です。記録・接続情報を保持し、自動同期を停止しています。「管理端末の変更・復旧」から結果を確認してください。';}
 else if(readOwnerClosure()){showConnectionActions();el('retry').hidden=true;if(!ownerCloseLocallyComplete())status.textContent=readOwnerClosure().phase==='confirmed'?'同期グループの終了は確認済みです。記録を残した利用への切替を「管理端末の同期グループを終了」から確認してください。':'同期グループの終了結果が未確認です。保存・同期を停止し、記録と鍵は保持しています。「管理端末の同期グループを終了」から結果を確認してください。';}
 else if(staging&&setupLocal.getItem(LOCAL_MODE)==='sync-enabled')await action(()=>finishStagedCutover(restored.passphrase));
 else if(mode==='sync-enabled'){
  if(['disconnected','preparing'].includes(profiles.read().phase)){showConnectionActions();}
  else if(ignoredExistingQR){attention(true);status.textContent='新しいQRは適用していません。このタブでの自動同期は開始していません。通常の同期を再開するにはページを再読み込みしてください。';}
  else if(!pauseGuard.paused){pauseGuard.assertAllowed();await running.resumeAutomatic({passphrase:await keys.read()});}
  else showPauseState();
 }else if((!receiver&&setup.readReceipt().v!==2)||await intents.read(restored.passphrase))await action(register);
 else if(!receiver){status.textContent='同期OFF：この端末に暗号化保存しています。';status.after(el('retry'));el('retry').hidden=false;el('retry').textContent='端末間同期を始める';}
 else status.textContent=invitation?'この端末の記録を保持しています。招待を受け取り、6桁照合後に統合します。':'記録を保持しています。設定元の端末で新しい招待QRを作成し、もう一度読み取ってください。';
 // Also examine a pre-existing WAL on first eligible mount. The private
 // scheduler still waits for UI+Undo+sync idleness; production has no scheduler.
 if((maintenanceTest||productMaintenance)&&walUpgradeGate.hasFirstUpgradeAcknowledgement())requestPrivateMaintenance();
 // Local-only installs hide connection actions, but local deletion must remain available.
 if(el('connection-actions').hidden){const advanced=el('delete-local-data')?.closest('.anilog-sync-advanced');if(advanced)status.after(advanced)}
 return {phase:'FORMAL_OPT_IN_MOUNTED',storage,vault,setup};
}
if(typeof document!=='undefined')void mountFormalSimpleSync({productWalMaintenance:true}).catch(()=>{
 const notice=document.getElementById?.('offlineNotice');
 if(notice){notice.textContent='暗号化保存を開始できませんでした。保存領域を消去せず、バックアップを保持してください。';notice.classList.remove('hidden');}
 const panel=document.getElementById?.('formal-sync-controls');
 // Prevent uninitialized developer placeholder controls from looking like a
 // meaningful network error or a working QR retry. No data is modified.
 if(panel)panel.hidden=true;
 const status=document.querySelector('[data-simple="status"]');if(status)status.textContent='端末間同期の画面を初期化できませんでした。記録と以前の接続情報は保持しています。初期化・消去はしないでください。新しいQRを使う場合は安全な再接続手順から開始してください。';
 const summary=document.querySelector('#formal-simple-sync summary');if(summary)summary.textContent='端末間同期（要確認）';
});

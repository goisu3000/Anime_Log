/* ANI:LOG v4.07 | Minimal browser event/UI connector, staging-only.
 * The caller supplies already-authorized, isolated staging contexts.
 * There is no bootstrap key, unattended polling, silent sync, or fallback.
 * QR generation is in-browser, bundled locally, and never calls a QR API.
 */
import {makeV407QrSvg} from './v407-offline-qr.mjs';
const fail=reason=>{throw Error('V407_PAIRING_PANEL_STOP:'+reason)};
const by=(root,id)=>{const n=root.querySelector('[data-v407="'+id+'"]');if(!n)fail('MISSING_UI_'+id);return n};
export function mountV407PairingPanel({root,syncFactory,getPassphrase,automaticMode=false,autoClaimReceiver=false,location=globalThis.location,history=globalThis.history}={}){
 if(!root?.querySelector||typeof syncFactory!=='function')fail('CONTEXT_REQUIRED');
 const status=by(root,'status'),pass=by(root,'passphrase'),qr=by(root,'qr'),invite=by(root,'invite'),refresh=by(root,'refresh'),approve=by(root,'approve'),code=by(root,'code'),claim=by(root,'claim'),check=by(root,'check'),receive=by(root,'receive'),repair=by(root,'repair'),sync=by(root,'sync'),copy=by(root,'copy'),newCode=by(root,'receiver-code');
 const controls=[invite,refresh,approve,claim,check,receive,repair,sync,copy],tools=root.querySelector('[data-v407="tools"]');
 let owner=null,receiver=null,invitation=null,inviteUrl=null,serverCode=null,receiverStatus=null,session=null,ready=false,busy=false,stopped=false,phase='IDLE',lastIssue=null,inviteSlotAvailable=true;
 // This tab-only reference is untrusted UI intent, NOT a credential. No QR,
 // invitation secret, six digits, token, key or records are persisted here.
 const referenceKey=()=> 'anilog-pairing-owner-reference-v1:'+owner.boxId;
 const remember=()=>{if(automaticMode&&owner&&invitation)try{globalThis.sessionStorage?.setItem(referenceKey(),invitation)}catch{}};
 const recall=()=>{try{const id=automaticMode&&globalThis.sessionStorage?.getItem(referenceKey());return /^[A-Za-z0-9_-]{22,43}$/.test(id??'')?id:null}catch{return null}};
 const messages={
  INVITATION_PENDING:'新しい端末から申請が届いています。6桁コードを入力して承認してください。',
  INVITATION_ALREADY_APPROVED:'承認済みです。新しい端末で接続を完了してください。',
  APPROVAL_IN_PROGRESS:'承認結果を確認中です。',
  CODE_NOT_MATCHED:'番号が一致しません。新しい端末の6桁コードを入力し直してください。',
  NOT_CLAIMED:'申請待ちです。新しい端末でQRを読み取ってください。',
  NETWORK:'通信結果が不明です。「QRの申請状況を確認」を押してください。承認は再送しません。',
  RATE_LIMITED:'通信が混み合っています。少し待ってから再確認してください。',
  APPROVAL_UNAVAILABLE:'承認できたか確認できません。端末数の上限などが原因かもしれません。「QRの申請状況を確認」を押してください。',
  DEVICE_LIMIT:'登録上限の4台に達しています。不要な端末を確認してから解除してください。',
  OWNER_NOT_APPROVED:'まだ承認されていません。QRを表示した端末で6桁コードを承認してください。',
  INVITATION_EXPIRED:'QRの期限が切れました。接続準備中なら安全に中止し、QR発行側で新しいQRを作成してください。記録は消えません。',
  INVITATION_DENIED:'このQRは使えません。新しいQRを発行して読み直してください。記録はそのままです。',
  INVITATION_USED:'このQRは使用済みです。新しいQRを読み直してください。記録はそのままです。',
  UNAVAILABLE:'QRを確認できません。新しいQRを読み直してください。記録はそのままです。'
 };
 const clearQr=()=>{qr.replaceChildren();inviteUrl=null;copy.disabled=true};
 const show=(s)=>{status.textContent=s};
 const setPhase=s=>{phase=s;render()};
 function render(){
  // In the ordinary production setup, the QR-confirmation controls belong to
  // an active invitation. Do not show inactive approval/copy buttons before
  // the user has asked to add a device. Staging behavior is unchanged.
  if(automaticMode){
   const active=invitation!==null&&(phase!=='OWNER_OPEN'||inviteUrl!==null)&&!['OWNER_APPROVED','OWNER_EXPIRED','OWNER_DENIED','OWNER_USED','OWNER_UNAVAILABLE'].includes(phase);
   code.hidden=!active;approve.hidden=!active;copy.hidden=inviteUrl===null;
   refresh.hidden=owner===null||invitation===null;
   // A live invitation has only one primary decision: approve the code.
   // Keep reissue, read-only inspection and copy accessible as recoveries.
   invite.hidden=owner!==null&&invitation!==null&&
    !(['OWNER_APPROVED','OWNER_EXPIRED','OWNER_DENIED','OWNER_USED','OWNER_UNAVAILABLE','OWNER_OPEN','RESTORED_ACTIVE'].includes(phase)&&inviteUrl===null);
   if(receiver){check.hidden=ready||receiverStatus==='approved';receive.hidden=ready||receiverStatus!=='approved';}
   if(tools){tools.hidden=owner===null||(!invitation&&!inviteUrl);if(lastIssue&&owner)tools.open=true;}
  }
  controls.forEach(c=>c.disabled=true);
  if(automaticMode&&root.dispatchEvent&&typeof globalThis.CustomEvent==='function'){
   root.dispatchEvent(new CustomEvent('anilog-pairing-visual-state',{bubbles:true,detail:{phase,role:owner?'owner':receiver?'receiver':null,stopped,busy,issue:lastIssue,hasQr:inviteUrl!==null}}));
  }
  if(busy||stopped)return;
  invite.disabled=owner===null||!inviteSlotAvailable||(automaticMode&&invitation!==null&&!(phase==='OWNER_OPEN'&&inviteUrl===null)&&!['OWNER_APPROVED','OWNER_EXPIRED','OWNER_DENIED','OWNER_USED','OWNER_UNAVAILABLE'].includes(phase));
  refresh.disabled=owner===null||invitation===null;
  copy.disabled=inviteUrl===null;
  approve.disabled=owner===null||invitation===null||['OWNER_APPROVED','OWNER_APPROVAL_BLOCKED'].includes(phase)||(automaticMode?!/^[0-9]{6}$/.test(code.value):serverCode===null);
  claim.disabled=receiver===null||phase!=='IDLE';
  check.disabled=receiver===null||!receiver.flow.pendingClaim||ready;
  receive.disabled=receiver===null||receiverStatus!=='approved'||ready;
  repair.disabled=receiver===null||receiverStatus!=='approved'||ready;
  sync.disabled=!ready||session===null;
 }
 async function action(fn){
  if(busy||stopped)return;
  busy=true;lastIssue=null;render();
  try{await fn()}catch(err){
   const reason=String(err?.message??'UNKNOWN_ERROR');
   // A mistyped owner code is rejected locally BEFORE approveOwner/network.
   // In opt-in automatic mode it must not destroy the otherwise valid QR.
   // Staging/legacy fail-closed behavior stays unchanged.
   const localRetry=automaticMode===true&&[
    'V407_PAIRING_PANEL_STOP:VISIBLE_CODE_MISMATCH',
    'V407_PAIRING_PANEL_STOP:CLIPBOARD_UNAVAILABLE',
    'V407_PAIRING_PANEL_STOP:CLIPBOARD_WRITE_FAILED'
   ].includes(reason);
   const kind=reason.startsWith('V406_PAIRING_STOP:')?reason.slice('V406_PAIRING_STOP:'.length):null;
   const recoveryKind=kind==='EXPIRED'?'INVITATION_EXPIRED':kind;
   // Presentation events contain fixed categories only, never exception text.
   lastIssue=Object.hasOwn(messages,recoveryKind)?recoveryKind:localRetry?'LOCAL_RETRY':'SAFE_STOP';
   if(automaticMode&&Object.hasOwn(messages,recoveryKind)){
    serverCode=null;
    if(recoveryKind==='APPROVAL_UNAVAILABLE')phase='OWNER_APPROVAL_BLOCKED';
    if(['CODE_NOT_MATCHED','NOT_CLAIMED'].includes(recoveryKind))code.value='';
    if(['INVITATION_EXPIRED','INVITATION_DENIED','INVITATION_USED','UNAVAILABLE'].includes(recoveryKind)){
     clearQr();phase=(receiver&&!owner?'RECEIVER_':'OWNER_')+(recoveryKind==='UNAVAILABLE'?'UNAVAILABLE':recoveryKind.slice(11));
     if(receiver){newCode.textContent='';receiverStatus='expired';}
    }
    if(recoveryKind==='DEVICE_LIMIT'){stopped=true;clearQr();}
    show(recoveryKind==='NETWORK'&&receiver&&!owner
     ?receiverStatus==='approved'
      ?'通信結果を確認できませんでした。接続完了は確認できていません。保存領域を消去せず、時間を置いて状態を確認してください。'
      :'通信結果を確認できませんでした。少し待ってから「'+check.textContent.trim()+'」で承認状態を確認してください。'
     :messages[recoveryKind]);
   }else if(localRetry){
    if(reason.endsWith('VISIBLE_CODE_MISMATCH'))code.value='';
    show(reason.endsWith('VISIBLE_CODE_MISMATCH')
     ?'番号が一致しません。新しい端末の6桁コードを確認してください。'
     :'リンクをコピーできません。QRを読み取るか再試行してください。');
   }else{
    stopped=true;clearQr();
    const claimReasons={EXPIRED:'招待の有効期限が切れています。',DENIED:'この招待は承認されていません。',UNAVAILABLE:'招待は期限切れ・使用済み、または利用できない状態です。',
     UNAUTHORIZED:'招待を認証できませんでした。',INVALID_QR:'招待QRを確認できませんでした。',SCOPE:'保存された招待と接続情報が一致しません。',
     STORAGE:'招待の接続情報を安全に保存・復元できませんでした。ブラウザの保存領域は消さないでください。',
     ACK_UNCONFIRMED:'接続申請は届いた可能性がありますが、6桁番号の受信を確認できません。別の資格で再申請していません。',
     NETWORK:'通信結果を確認できませんでした。保存済みの同じ接続情報を保持しています。',
     ACCESS_DENIED:'接続が拒否されました。',RATE_LIMITED:'接続が混み合っています。時間を置いてください。',SERVER:'接続先の応答を確認できませんでした。',STATE:'招待の状態を確認できませんでした。',INVALID_RESPONSE:'招待の応答を確認できませんでした。'};
    const kind=reason.startsWith('V406_PAIRING_STOP:CLAIM_FAILED:')?reason.slice('V406_PAIRING_STOP:CLAIM_FAILED:'.length):null;
    if(automaticMode&&Object.hasOwn(claimReasons,kind)){
     newCode.textContent='';
     show(claimReasons[kind]+' 記録はそのままです。通信エラーなら再読み込みして確認してください。QRが期限切れ・使用済みなら、再接続準備を中止し、新しいQRを読み取ってください。\n'+reason);
    }else show(reason==='V406_PAIRING_STOP:ACCESS_DENIED'
     ?'端末追加の権限がありません。この接続操作を安全に停止しました。所有者の端末から操作してください。既存の同期・記録は保持しています。'
     :reason==='V406_PAIRING_STOP:UNAUTHORIZED'
     ?'端末認証を確認できません。この接続操作を安全に停止しました。既存の保存領域・接続情報は消さずに保持してください。'
     :'安全のため、この接続操作を停止しました。保存データは消さず、画面の状態を記録してください。');
   }
  }finally{busy=false;pass.value='';render()}
 }
 async function password(){const s=getPassphrase?await getPassphrase():pass.value;if(typeof s!=='string'||s.length<16||s.length>256)fail('TEST_PASSPHRASE_REQUIRED');return s}
 async function showInvitation(info){
  const u=new URL(info?.url);
  if(!/^https:$/.test(u.protocol)||!u.hash.startsWith('#anilog-pair=')||u.username||u.password||u.search||u.pathname!=='/'||u.origin!==location.origin)fail('UNTRUSTED_QR_URL');
  if(typeof info.invitationId!=='string')fail('INVITATION_ID_MISSING');
  clearQr();
  const img=root.ownerDocument.createElement('img');
  img.alt='別端末で読み取る招待QRコード';img.width=208;img.height=208;
  img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(makeV407QrSvg(info.url));
  qr.appendChild(img);
  invitation=info.invitationId;inviteUrl=info.url;serverCode=null;code.value='';remember();
  show('新しい端末でQRを読み取り、表示された6桁コードをここに入力してください。');
 }
 invite.addEventListener('click',()=>action(async()=>{
  if(!owner)fail('OWNER_NOT_READY');
  const x=await owner.flow.inviteOwner({vault:owner.vault,owner:owner.owner,boxId:owner.boxId,masterKey:owner.masterKey,...(automaticMode&&phase==='OWNER_OPEN'&&inviteUrl===null?{replaceInvitationId:invitation}:{})});
  await showInvitation(x);setPhase('OWNER_INVITED');
 }));
 async function inspectOwner(){
  if(!owner||!invitation)fail('NO_INVITATION');
  show('QRの申請状況を確認しています…');
  const s=await owner.flow.inspectOwner({owner:owner.owner,boxId:owner.boxId,invitationId:invitation});
  serverCode=s.state==='claimed'?s.confirmationCode:null;
  if(s.state==='approved'){
   code.value='';clearQr();show('承認済みです。新しい端末で承認を確認し、接続を完了してください。');
  }else if(['expired','denied','used'].includes(s.state)){
   clearQr();show(messages['INVITATION_'+s.state.toUpperCase()]);
  }else if(s.state==='open'&&inviteUrl===null)show('QR画像は再表示できません。6桁コードが出ている場合は「QRの申請状況を確認」、そうでなければ新しいQRを発行してください。');
  else show(s.state==='claimed'
   ?'新しい端末の6桁コードを入力して承認してください。'
   :messages.NOT_CLAIMED);
  // Make each read-only inspection visibly acknowledge its result, even
  // when the server state has not changed since the previous check.
  show('確認結果（'+new Date().toLocaleTimeString('ja-JP',{hour:'2-digit',minute:'2-digit',second:'2-digit'})+'）：'+status.textContent);
  setPhase('OWNER_'+s.state.toUpperCase());return s;
 }
 refresh.addEventListener('click',()=>action(inspectOwner));
 code.addEventListener('input',render);
 approve.addEventListener('click',()=>action(async()=>{
  if(!owner||!invitation||!/^[0-9]{6}$/.test(code.value))fail('VISIBLE_CODE_MISMATCH');
  if(!automaticMode&&(!serverCode||code.value!==serverCode))fail('VISIBLE_CODE_MISMATCH');
  const ack=await owner.flow.approveOwner({owner:owner.owner,boxId:owner.boxId,invitationId:invitation,codeSeenOnOtherDevice:code.value,confirmedByUser:true});
  if(ack.state!=='approved')fail('NO_APPROVAL_ACK');
  code.value='';serverCode=null;clearQr();
  show('承認しました。新しい端末で承認を確認し、接続を完了してください。');setPhase('OWNER_APPROVED');
 }));
 const claimFromQr=async()=>{
  if(!receiver)fail('RECEIVER_NOT_READY');
  const r=await receiver.flow.claimFromLocation({location,history});
  if(automaticMode&&r.state==='approved'){
   newCode.textContent='';receiverStatus='approved';
   show('承認済みの接続を復元しました。「接続を完了」を押してください。');setPhase('RECEIVER_APPROVED');return;
  }
  if(r.state!=='pending'||!/^[0-9]{6}$/.test(r.confirmationCode))fail('CLAIM_INVALID');
  newCode.textContent=r.confirmationCode;receiverStatus='pending';
  show('この6桁コードをQR発行側に入力してください。');setPhase('RECEIVER_PENDING');
 };
 claim.addEventListener('click',()=>action(claimFromQr));
 // The ordinary receiver has one explicit completion action after showing
 // the six-digit code on this device. It only receives records AFTER an
 // authenticated approved status; the unchanged staging flow stays two-step.
 async function finishReceiver(){
  if(!receiver||receiverStatus!=='approved'){if(automaticMode){show(messages.OWNER_NOT_APPROVED);return}fail('NOT_APPROVED')}
  const p=await password();const result=await receiver.flow.receiveApproved({vault:receiver.vault,uiBridge:receiver.uiBridge,sealedCredentials:receiver.sealedCredentials,passphrase:p});
  if(result.phase!=='FIRST_RECEIVER_AND_SEALED_DEVICE_VERIFIED')fail('FIRST_RECEIVE_NOT_PERSISTED');
  ready=true;session=await syncFactory({receiver,passphrase:p});
  if(!session?.syncOnce)fail('NO_SYNC_SESSION');
  newCode.textContent='';show(automaticMode?'記録の受信が完了しました。自動同期を開始します。':'架空データの初回受信と暗号化保管が完了しました。今後は「同期」を押したときだけ通信します。');setPhase('RECEIVER_ACTIVE');
 }
 check.addEventListener('click',()=>action(async()=>{
  if(!receiver?.flow.pendingClaim)fail('NOT_CLAIMED');
  const s=await receiver.flow.inspectReceiver();receiverStatus=s.state;
  if(automaticMode){
   if(s.state==='approved'){show('承認を確認しました。「接続を完了」を押してください。');setPhase('RECEIVER_APPROVED');return;}
   if(['expired','denied','used'].includes(s.state)){newCode.textContent='';show(messages['INVITATION_'+s.state.toUpperCase()]);}
   else show(messages.OWNER_NOT_APPROVED);
   setPhase('RECEIVER_'+s.state.toUpperCase());return;
  }
  show(s.state==='approved'?'所有者の承認を確認できました。初回受信を明示的に実行できます。':automaticMode?'元の端末で6桁コードを承認したあと、「接続を完了」を押してください。':'承認状態: '+s.state);
  setPhase('RECEIVER_'+s.state.toUpperCase());
 }));
 receive.addEventListener('click',()=>action(finishReceiver));
 repair.addEventListener('click',()=>action(async()=>{
  if(!receiver||receiverStatus!=='approved')fail('NOT_APPROVED');
  const p=await password();const ack=await receiver.flow.rePairExistingVault({vault:receiver.vault,sealedCredentials:receiver.sealedCredentials,passphrase:p});
  if(ack.phase!=='APPROVED_DEVICE_REPAIRED_WITHOUT_WAL_REPLACEMENT')fail('REPAIR_NOT_PERSISTED');
  ready=true;session=await syncFactory({receiver,passphrase:p});
  if(!session?.syncOnce)fail('NO_SYNC_SESSION');
  newCode.textContent='';show('既存の暗号化WALを変更せず端末認証情報を復旧しました。');setPhase('RECEIVER_ACTIVE');
 }));
 sync.addEventListener('click',()=>action(async()=>{
  if(!ready||!session?.syncOnce)fail('SYNC_SESSION_NOT_READY');
  const r=await session.syncOnce();
  if(!r.durable){show('同期は確定していません。記録は端末に保持しています。状態: '+r.status);setPhase('SYNC_NOT_CONFIRMED');return}
  show(r.status==='up-to-date'?'新しい変更はありません。':'確認済みの同期結果を端末に保存しました。');setPhase('SYNC_CONFIRMED');
 }));
 copy.addEventListener('click',()=>action(async()=>{
  if(!inviteUrl||!globalThis.navigator?.clipboard?.writeText)fail('CLIPBOARD_UNAVAILABLE');
  try{await globalThis.navigator.clipboard.writeText(inviteUrl)}catch{fail('CLIPBOARD_WRITE_FAILED')}
  show('招待リンクをコピーしました。招待URLは第三者に共有しないでください。');
 }));
 render();show('接続待ち。招待は所有者の端末認証が確認された後にだけ作成できます。');
 return Object.freeze({
  get state(){return Object.freeze({phase,ready,stopped,busy,ownerAttached:owner!==null})},
  // A read-only Owner device-list response can cap invitations at the real
  // server limit. This never grants authority; attachOwner is still required.
  setInviteSlotAvailable(available){if(typeof available!=='boolean')fail('INVALID_CAPACITY');inviteSlotAvailable=available;render()},
  // These functions are called only from an authenticated staging bootstrap.
  attachOwner(context){if(owner||busy||stopped||!context?.flow?.inviteOwner||!context?.flow?.inspectOwner||!context?.flow?.approveOwner)fail('OWNER_CONTEXT_INVALID');owner=context;invitation=recall();render();
   if(invitation)setTimeout(()=>{void action(inspectOwner)},0);
  },
  attachReceiver(context){if(receiver||busy||stopped||!context?.flow?.claimFromLocation||!context?.flow?.inspectReceiver||!context?.flow?.receiveApproved||!context?.flow?.rePairExistingVault)fail('RECEIVER_CONTEXT_INVALID');receiver=context;render();
   // Scanning the QR and explicitly enabling sync on this new device already
   // authorize claiming the short-lived invitation, NOT receiving any data.
   // No background polling; the owner's 6-digit approval remains mandatory.
   if(automaticMode&&autoClaimReceiver&&location?.hash?.startsWith('#anilog-pair='))void action(claimFromQr);},
  async setRestoredSession(s){if(!s?.syncOnce||busy||stopped)fail('INVALID_RESUME');session=s;ready=true;setPhase('RESTORED_ACTIVE');show(automaticMode?'端末の同期設定を読み込みました。実際の同期結果は上の状態表示をご確認ください。':'認証情報と同期基準点を復元しました。同期操作は手動です。')},
  destroy(){clearQr();owner=null;receiver=null;session=null;serverCode=null;newCode.textContent='';stopped=true;render()}
 });
}

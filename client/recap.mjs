// RECAP v1: read-only rendering; no storage, sync, or external requests.
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const format=v=>Number(v).toLocaleString('ja-JP');
function buildSnapshot(s){const x=JSON.parse(JSON.stringify(s));x.rated=x.ratings.reduce((a,b)=>a+b,0);x.average=x.rated?x.ratings.reduce((sum,n,i)=>sum+n*i,0)/x.rated:null;x.peak=Math.max(...x.months);x.peaks=x.peak?x.months.flatMap((n,i)=>n===x.peak?[i+1]:[]):[];x.peakLabel=x.peaks.map(m=>m+'月').join('・');return x}
function page(inner,cls=''){return `<section class="page ${cls}">${inner}</section>`}function eyebrow(t){return `<div class="eyebrow reveal">${t}</div>`}function sub(n,label){return `<div><strong class="subnum">${format(n)}</strong><span class="sub-label">${label}</span></div>`}
function opening(s){const colors=['#c4e995','#88dcee','#edb6dc','#f2c86c'],inks=['#182414','#18343b','#39263d','#302414'];let tiles=String(s.year).split('').map((n,i)=>{const x=[28,173,30,171][i],y=[20,30,155,151][i],r=[-10,10,7,-9][i];return `<g transform="rotate(${r} ${x+61} ${y+58})"><g class="tile" style="--i:${i};--dx:${i%2?28:-28}px;--dy:${i<2?-30:30}px"><rect x="${x}" y="${y}" width="122" height="116" rx="${i===1?58:17}" fill="${colors[i]}"/><text x="${x+61}" y="${y+94}" text-anchor="middle" font-size="105" font-weight="900" fill="${inks[i]}">${n}</text></g></g>`}).join('');return page(`${eyebrow('YOUR ANIME YEAR')}<svg class="tile-art" viewBox="0 0 320 294" aria-label="${s.year}"><circle cx="160" cy="145" r="132" fill="none" stroke="#c4e995" opacity=".16"/><circle cx="160" cy="145" r="108" fill="none" stroke="#c4e995" opacity=".11"/>${tiles}<path d="M15 130h25M27.5 117.5v25 M280 276h23M291.5 264.5v23" stroke="#f0f4f2" stroke-width="2" stroke-linecap="round"/></svg><div class="recap-word reveal" style="--i:5">RECAP</div><p class="intro-copy reveal" style="--i:6">アニメと過ごした、あなたの一年。</p>${s.asOf?`<p class="date reveal" style="--i:7">${s.asOf}</p>`:''}`,'opening')}
function yearPage(s){return page(`${eyebrow('YOUR ANIME YEAR')}<h2 class="headline reveal" style="--i:1">${s.year}年に見終わった物語。</h2><div class="year-main reveal" style="--i:2"><div class="year-ornament" aria-hidden="true"></div><strong class="number" data-count="${s.works}">${format(s.works)}</strong><span class="unit">作品</span></div><div class="year-sub reveal" style="--i:3">${sub(s.movies,'映画作品')}${sub(s.notes,'メモを残した作品')}</div>`)}
function peakPage(s){const max=s.peak;return page(`${eyebrow('PEAK MONTH')}<h2 class="headline reveal" style="--i:1">${s.year}年、最も多く見終わった月。</h2><div class="month-main reveal" style="--i:2"><strong class="${s.peaks.length>2?'ties':''}">${esc(s.peakLabel)}</strong><span>${format(max)}作品${s.peaks.length>1?'ずつ':''}</span></div><div class="month-plot" role="img" aria-label="月別視聴完了数：${s.months.map((n,i)=>`${i+1}月 ${n}作品`).join('、')}">${s.months.map((n,i)=>`<div class="month-col ${n===max?'peak':''} ${s.asOfMonth&&i+1>s.asOfMonth?'future':''}" style="--height:${n/max*88}%;--i:${i}"><div class="month-bar"></div>${n===max?`<b>${n}</b>`:''}<label>${i+1}</label></div>`).join('')}</div><p class="muted reveal" style="--i:4">${s.unknown?`月が不明な${format(s.unknown)}作品は月別集計に含まれません。`:'12ヶ月の記録を、ひとつの時間軸に。'}</p>`)}
function bubbleGenreLabel(name,r){
 if(r<=35)return ''; // Small circles retain the full name in the existing legend.
 const chars=Array.from(String(name)),limit=Math.max(2,Math.floor(2*Math.sqrt(r*r-900)*.88/10));
 const tail=chars.slice(limit),lines=chars.length<=limit?[chars.join('')]:[chars.slice(0,limit).join(''),tail.length>limit?tail.slice(0,limit-1).join('')+'…':tail.join('')];
 return `<text font-size="10" font-weight="700" text-anchor="middle" fill="#172a24">${lines.map((line,i)=>`<tspan x="0" y="${17+i*11}">${esc(line)}</tspan>`).join('')}</text>`;
}
function tastePage(s){
 const genres=(s.genres||[]).filter(g=>g[1]>0).slice(0,3), themes=(s.themes||[]).filter(g=>g[1]>0).slice(0,4);
 const colors=['#c4e995','#88dcee','#edb6dc'], positions=[[80,125],[239,65],[239,199]];
 const max=genres[0]?.[1]||1;
 const bubbles=genres.map(([name,n],i)=>{const [x,y]=positions[i],r=62*Math.sqrt(n/max);return `<g transform="translate(${x} ${y})"><g class="taste-bubble" style="--i:${i}"><circle r="${r}" fill="${colors[i]}"/><text y="${r>35?-5:5}" text-anchor="middle" font-size="${r>35?30:15}" font-weight="900" fill="#172a24">${r>=18?format(n):''}</text>${bubbleGenreLabel(name,r)}</g></g>`}).join('');
 return page(`${eyebrow('YOUR ANIME TASTE')}<h2 class="headline reveal" style="--i:1">${s.year}年、あなたが旅した世界。</h2>${genres.length?`<div class="taste-genre reveal" style="--i:2"><div class="taste-kicker">よく観たジャンル（作品数） <span>TOP ${genres.length}</span></div><svg class="taste-art" viewBox="0 0 320 268" role="img" aria-label="${esc(genres.map(([n,v])=>`${n} ${v}作品`).join('、'))}"><circle cx="80" cy="125" r="71" fill="none" stroke="#c4e995" opacity=".13" stroke-dasharray="2 5"/>${bubbles}</svg><div class="taste-legend">${genres.map(([n,v],i)=>`<span><i style="background:${colors[i]}"></i>${esc(n)} <b>${format(v)}</b></span>`).join('')}</div><p class="taste-note">ジャンル情報あり ${format(s.genreKnown)} / ${format(s.works)}作品</p></div>`:''}${themes.length?`<div class="taste-themes reveal" style="--i:4"><div class="taste-kicker">よく観たテーマ <span>TOP ${themes.length}</span></div><div class="theme-tags">${themes.map(([n,v])=>`<span>${esc(n)} <b>${format(v)}<small>作品</small></b></span>`).join('')}</div><p class="taste-note">テーマ情報あり ${format(s.themeKnown)} / ${format(s.works)}作品</p></div>`:''}<p class="taste-note taste-foot">複数のジャンル・テーマに該当する作品はそれぞれ集計。</p>`,'taste-page')}
function ratingPage(s){return page(`${eyebrow('YOUR RATINGS')}<h2 class="headline reveal" style="--i:1">${s.year}年のあなたの平均評価。</h2><div class="rating-main reveal" style="--i:2"><strong class="number" data-count="${s.average}" data-decimals="2">${s.average.toFixed(2)}</strong><span class="unit">/ 5</span></div><p class="muted">${format(s.rated)}作品を評価</p><div class="dist reveal" style="--i:3" aria-label="評価の分布">${[5,4,3,2,1].map((n,i)=>`<div class="dist-row"><span>★${n}</span><div class="track"><div class="fill" style="width:${s.ratings[n]/s.rated*100}%;--i:${i}"></div></div><strong>${format(s.ratings[n])}</strong></div>`).join('')}</div><div class="gold-feature reveal" style="--i:5"><div><div class="stars">★★★★★</div><p class="muted">最高評価の作品</p></div><strong>${format(s.ratings[5])}<small> 作品</small></strong></div>`)}
function bestPage(s){const top=s.top.slice(0,5),first=top[0];let chars=Array.from((first.note||'').replace(/\s+/g,' ').trim()),note=chars.slice(0,80).join('')+(chars.length>80?'…':'');return page(`${eyebrow('BEST ANIME OF '+s.year)}<h2 class="headline reveal">${s.year}年、心に残った作品たち。</h2><div class="winner reveal" style="--i:4"><div class="rank-one"><strong>01</strong><span>✦ GRAND FAVORITE</span></div><h3 class="best-title" style="margin:0">${esc(first.title)}</h3><div class="stars" aria-label="評価${first.score}/5">${'★'.repeat(first.score)}${'☆'.repeat(5-first.score)}</div>${note?`<blockquote class="quote reveal" style="--i:6"><small>保存されているメモ</small>${esc(note)}</blockquote>`:''}</div><div class="runners">${top.slice(1).map((v,i)=>`<div class="runner reveal" style="--i:${top.length-i-2}"><span class="rank">0${i+2}</span><span>${esc(v.title)}</span><span class="score">★ ${v.score}</span></div>`).join('')}</div>`)}
// Phase 2: personal awards and historical annual winners (no writes or new requests).
const awardLabels={story:['BEST STORY','ストーリー賞'],visual:['BEST VISUAL','映像美賞'],character:['BEST CHARACTER','キャラクター賞'],music:['BEST MUSIC','音楽賞']};
const awardMarks={story:'✦',visual:'◇',character:'♡',music:'♪'};
function awardsPage(s){
 const awards=(s.awards||[]).filter(a=>Object.hasOwn(awardLabels,a.key));
 return page(`${eyebrow('MY ANIME AWARDS')}<h2 class="headline reveal">${s.year}年、私だけのアニメ大賞。</h2><div class="award-grand reveal" style="--i:1"><span class="award-grand-label">✦ GRAND PRIX / 年間最優秀作品</span><strong>${esc(s.top[0].title)}</strong><span class="award-grand-score">${'★'.repeat(s.top[0].score)}${'☆'.repeat(5-s.top[0].score)} <small>${s.top[0].score}/5</small></span></div><div class="award-grid">${awards.map((a,i)=>`<div class="award-item reveal" style="--i:${i+2}"><span class="award-mark" aria-hidden="true">${awardMarks[a.key]}</span><small>${awardLabels[a.key][0]}</small><span class="award-label">${awardLabels[a.key][1]}</span><strong>${esc(a.title)}</strong><span class="award-grade">${['良くない','普通','良い','とても良い'][a.grade-1]} <b>${a.grade}/4</b></span></div>`).join('')}</div><p class="award-note">詳細評価の最高点から選出。同点は年間ランキング順。未評価の部門は省略しています。</p>`,'awards-page')
}
function hallPage(s){
 const hall=(s.hall||[]).filter(a=>a.year<=s.year);
 return page(`${eyebrow('HALL OF FAME')}<h2 class="headline reveal">歴代の、心に残った作品。</h2><p class="hall-period reveal" style="--i:1">${s.year}年までの年間ランキング1位</p><div class="hall-list">${hall.map((a,i)=>`<div class="hall-entry ${a.year===s.year?'hall-selected':''} reveal" style="--i:${Math.min(i+2,7)}"><div class="hall-year">${a.year}<small>YEAR</small></div><div class="hall-work"><span>${a.year===s.year?'選択中の年':'年間ベスト'}</span><strong>${esc(a.title)}</strong><small class="hall-stars" aria-label="評価 ${a.score}/5">${'★'.repeat(a.score)}${'☆'.repeat(5-a.score)}</small></div></div>`).join('')}</div><p class="award-note">視聴完了年ごとに、現在の評価から集計。評価済み作品のない年は省略しています。</p>`,'hall-page')
}
// Phase 3: milestones and same-month memories; historical context is explicitly labeled.
function milestonePage(s){
 const m=s.milestone,latest=m.reached.at(-1),ticks=Array.from({length:48},(_,i)=>{const a=i*Math.PI/24;return `<line x1="${150+92*Math.cos(a)}" y1="${110+92*Math.sin(a)}" x2="${150+99*Math.cos(a)}" y2="${110+99*Math.sin(a)}" opacity="${i%4===0?.8:.22}" stroke-width="${i%4===0?2:1}"/>`}).join('');
 return page(`${eyebrow('MILESTONE')}<h2 class="headline reveal">積み重ねてきた、物語の数。</h2><p class="milestone-period reveal" style="--i:1">${s.year}年までの視聴完了記録</p><div class="milestone-medal reveal" style="--i:2"><svg viewBox="0 0 300 220" aria-hidden="true"><g stroke="#f2c86c" stroke-linecap="round">${ticks}</g><circle cx="150" cy="110" r="82" fill="#f2c86c08" stroke="#f2c86c55"/><circle cx="150" cy="110" r="72" fill="none" stroke="#f2c86c22" stroke-dasharray="2 5"/></svg><div class="milestone-center"><small>TOTAL</small><strong data-count="${m.total}">${format(m.total)}</strong><span>作品</span></div></div>${m.newly.length?`<div class="milestone-feature reveal" style="--i:3"><small>${s.year}年の記録で到達した節目</small><strong>✦ ${format(m.newly.at(-1))}作品</strong>${m.newly.length>1?`<p>ほか ${m.newly.slice(0,-1).map(format).join('・')}作品の節目にも到達</p>`:''}</div>`:latest?`<div class="milestone-feature reveal" style="--i:3"><small>これまでの節目</small><strong>✦ ${format(latest)}作品</strong></div>`:''}<div class="milestone-steps reveal" style="--i:4">${m.reached.map(n=>`<span class="${m.newly.includes(n)?'new':''}">✓ ${format(n)}</span>`).join('')}</div><p class="milestone-note">現在の記録を視聴完了年で集計。${m.undated?`完了日が未登録・無効の${format(m.undated)}作品（全期間）は含みません。`:''}削除や日付変更で結果は変わります。</p>`,'milestone-page')
}
function memoriesPage(s){
 const m=s.memories;
 return page(`${eyebrow('MEMORIES')}<h2 class="headline reveal">あの頃、出会った物語。</h2><p class="memory-period reveal" style="--i:1">${s.year}年${m.month}月を基準に、同じ月の記録へ。</p><div class="memory-timeline">${m.entries.map((a,i)=>`<div class="memory-entry reveal" style="--i:${i+2}"><div class="memory-year"><strong>${a.year}</strong><small>${a.ago}年前</small></div><div class="memory-work"><strong>${esc(a.title)}</strong><p>${esc(a.date)} 視聴完了</p>${a.score===null?'<small class="memory-unrated">未評価</small>':`<span class="memory-stars" aria-label="現在の評価 ${a.score}/5">${'★'.repeat(a.score)}${'☆'.repeat(5-a.score)}</span>`}</div></div>`).join('')}</div><p class="memory-copy reveal" style="--i:5">忘れていた思い出と、もう一度。</p><p class="milestone-note">1・3・5年前の同月から各1作品。評価は現在の記録です。月が不明な作品は対象外。</p>`,'memories-page')
}
// Phase 4: two distinct layouts for viewing changes and four-axis ratings.
const evolutionKind=k=>k==='genres'?'ジャンル':'テーマ';
function evolutionPage(s){
 const e=s.evolution,rows=e.rows;
 return page(`${eyebrow('YOUR EVOLUTION')}<h2 class="headline reveal">${s.year}年、観る世界はどう変わった？</h2><div class="evo-years reveal" style="--i:1"><span><i></i>${e.previousYear}年</span><span><i></i>${s.year}年${s.asOf?'（現時点）':''}</span></div><div class="evo-rows">${rows.map((r,i)=>`<div class="evo-row reveal" style="--i:${i+2}"><div class="evo-row-head"><div><small>${evolutionKind(r.kind)}</small><strong>${esc(r.name)}</strong></div><b class="evo-delta ${r.delta<0?'down':''}">${r.delta>0?'+':r.delta<0?'−':''}${Math.abs(r.delta)}<small>pt</small></b></div><div class="evo-pair"><div class="evo-track"><div style="--w:${r.from}%"></div></div><span>${r.from}%</span></div><div class="evo-pair current"><div class="evo-track"><div style="--w:${r.to}%"></div></div><span>${r.to}%</span></div></div>`).join('')}</div><div class="evo-foot reveal" style="--i:5"><p>情報がある作品に占める割合（整数％に丸めて表示）。複数タグはそれぞれ集計。</p>${e.coverage.map(c=>`<p>${evolutionKind(c.kind)}情報あり：${c.beforeKnown}/${e.previousTotal} → ${c.afterKnown}/${e.currentTotal}作品</p>`).join('')}${s.asOf?'<p>前年は通年、当年は現時点の記録です。</p>':''}<p>pt = 割合の差（パーセントポイント）</p></div>`,'evolution-page');
}
const profileNames={story:'ストーリー高評価型',visual:'映像高評価型',character:'キャラクター高評価型',music:'音楽高評価型',balance:'バランス型',mixed:'複数軸型'};
function profilePage(s){
 const p=s.profile,axes=p.axes,coords=[[140,24],[250,134],[140,244],[30,134]],center=[140,134];
 const point=(i,v)=>[center[0]+(coords[i][0]-center[0])*v/4,center[1]+(coords[i][1]-center[1])*v/4];
 const rings=[1,2,3,4].map(v=>`<polygon points="${coords.map((_,i)=>point(i,v).join(',')).join(' ')}" fill="none" stroke="#b8a7ed" stroke-opacity="${v===4?.42:.18}"/>`).join('');
 const all=axes.every(a=>a.average!==null),poly=p.comparable&&all?`<polygon class="profile-shape" points="${axes.map((a,i)=>point(i,a.average).join(',')).join(' ')}" fill="#c7b5fa" fill-opacity=".19" stroke="#c7b5fa" stroke-width="2.5"/>`:'';
 const dots=axes.map((a,i)=>{if(a.average===null)return '';const [x,y]=point(i,a.average);return `<circle class="profile-dot" cx="${x}" cy="${y}" r="5" fill="#c7b5fa" style="--i:${i}"/>`}).join('');
 const radar=`<svg class="profile-art" viewBox="0 0 280 268" role="img" aria-label="${esc(axes.map(a=>a.label+' '+(a.average===null?'未評価':a.average.toFixed(2)+'/4')).join('、'))}">${rings}${coords.map(([x,y])=>`<path d="M140 134 L${x} ${y}" stroke="#c7b5fa" stroke-opacity=".2"/>`).join('')}${poly}${dots}<g fill="#e8dfff" font-size="11" font-weight="700" text-anchor="middle"><text x="140" y="15">ストーリー</text><text x="250" y="122">映像</text><text x="140" y="261">キャラ</text><text x="30" y="122">音楽</text></g></svg>`;
 return page(`${eyebrow('YOUR ANIME PROFILE')}<h2 class="headline reveal">${s.year}年、評価に表れた個性。</h2><div class="profile-type reveal" style="--i:1"><span>${p.comparable?'選択年の評価プロファイル':'詳細評価の記録'}</span><strong>${p.type?profileNames[p.type]:'評価の傾向（参考）'}</strong></div><div class="profile-radar reveal" style="--i:2">${radar}</div><div class="profile-metrics reveal" style="--i:3">${axes.map(a=>`<div><span>${esc(a.label)}</span><strong>${a.average===null?'—':a.average.toFixed(2)}${a.average===null?'':'<small>/4</small>'}</strong><small>${a.count?`${a.count}作品`:'未評価'}</small></div>`).join('')}</div><p class="profile-note reveal" style="--i:4">${p.comparable?`4項目すべてを評価した${p.completeCount} / ${p.total}作品で比較。`:'項目ごとに評価済み作品のみ集計。比較できる共通サンプルが少ないためタイプ判定なし。'}<br>現在の4段階評価の傾向です。好みや重視する項目を断定するものではありません。</p>`,'profile-page');
}
// Phase 5: a local, static 4:5 keepsake. Draw only the selected year's summary.
export function renderRecapPoster(s){
 const canvas=document.createElement('canvas');canvas.width=1080;canvas.height=1350;
 const c=canvas.getContext('2d');if(!c)throw Error('RECAP_CANVAS_UNAVAILABLE');
 const ink='#111817',white='#f0f4f2',muted='#a8b8c4',lime='#c4e995',cyan='#88dcee',pink='#edb6dc',gold='#f2c86c';
 const family='system-ui,"Hiragino Sans","Yu Gothic","Meiryo","Noto Sans CJK JP",sans-serif';
 function rect(x,y,w,h,r,color){c.fillStyle=color;c.beginPath();c.moveTo(x+r,y);c.arcTo(x+w,y,x+w,y+h,r);c.arcTo(x+w,y+h,x,y+h,r);c.arcTo(x,y+h,x,y,r);c.arcTo(x,y,x+w,y,r);c.closePath();c.fill()}
 function text(v,x,y,size,color=white,weight=700){c.font=`${weight} ${size}px ${family}`;c.fillStyle=color;c.textBaseline='alphabetic';c.fillText(String(v),x,y)}
 function line(x,y,w){c.fillStyle='#34443b';c.fillRect(x,y,w,2)}
 function fit(v,x,y,max,size,min,color=white,weight=800){v=String(v);for(;size>min;size-=2){c.font=`${weight} ${size}px ${family}`;if(c.measureText(v).width<=max)break}c.font=`${weight} ${size}px ${family}`;if(c.measureText(v).width>max){let a=Array.from(v);while(a.length&&c.measureText(a.join('')+'…').width>max)a.pop();v=a.join('')+'…'}text(v,x,y,size,color,weight)}
 function wrapped(v,x,y,max,size,lines,leading,color=white){const a=Array.from(String(v).replace(/\s+/g,' ').trim());c.font=`800 ${size}px ${family}`;let result=[],row='';for(const ch of a){if(row&&c.measureText(row+ch).width>max){result.push(row);row=ch}else row+=ch}if(row)result.push(row);if(result.length>lines){result=result.slice(0,lines);let last=Array.from(result[lines-1]);while(last.length&&c.measureText(last.join('')+'…').width>max)last.pop();result[lines-1]=last.join('')+'…'}result.forEach((l,i)=>text(l,x,y+i*leading,size,color,800))}
 c.fillStyle=ink;c.fillRect(0,0,1080,1350);
 // Crop-safe rings and the four recurring graphic motifs.
 c.save();c.strokeStyle='#c4e99516';c.lineWidth=2;for(const r of [140,198,256]){c.beginPath();c.arc(940,95,r,0,Math.PI*2);c.stroke()}c.restore();
 text('ANI:LOG  /  ANNUAL RECAP',64,78,28,lime,800);
 text(s.year,60,275,184,lime,900);
 const tiles=[[805,110,lime,-.18],[928,120,cyan,.15],[813,217,pink,.14],[932,223,gold,-.12]];
 for(const [x,y,col,angle] of tiles){c.save();c.translate(x,y);c.rotate(angle);rect(-45,-45,90,90,col===cyan?45:16,col);c.restore()}
 text('アニメと過ごした、あなたの一年。',66,336,33,white,700);
 line(64,372,952);
 rect(64,400,952,224,26,'#1b2b2e');text('視聴完了作品',94,450,27,cyan,700);fit(format(s.works),89,583,635,135,80,cyan,900);text('作品',89+c.measureText(format(s.works)).width+28,578,37,white,700);
 const stats=[['平均評価',s.rated?s.average.toFixed(2)+' / 5':'未評価',white],['★5作品',s.rated?format(s.ratings[5])+' 作品':'未評価',gold],['最多月',s.peak?(s.peaks.length>6?`${s.peaks.length}ヶ月同率`:s.peakLabel):'月不明',pink]];
 for(let i=0;i<3;i++){const x=64+i*322;rect(x,648,308,150,20,'#202b28');text(stats[i][0],x+20,687,23,muted,700);if(i===2&&s.peaks.length>3&&s.peaks.length<=6){wrapped(stats[i][1],x+20,728,268,25,3,29,pink)}else fit(stats[i][1],x+20,752,268,48,25,stats[i][2],850)}
 rect(64,824,952,250,24,'#26281e');text('MY BEST ANIME',94,872,23,gold,800);text(s.top.length?'年間ランキング 1位':'年間ランキング',94,918,29,gold,700);
 wrapped(s.top[0]?.title||'評価済み作品なし',94,974,890,40,2,43,white);if(s.top.length)text(`自分の評価  ${s.top[0].score} / 5`,94,1050,24,gold,700);
 const tags=[['最多ジャンル',s.genres||[]],['最多テーマ',s.themes||[]]].map(([label,rows])=>{const v=rows.find(g=>g[1]>0);return [v&&rows.filter(g=>g[1]===v[1]).length>1?label+'の一つ':label,v]});
 tags.forEach(([label,v],i)=>{const x=64+i*486;text(label,x,1124,23,muted,700);fit(v?`${v[0]}  ${format(v[1])}作品`:'情報なし',x,1171,466,31,21,i===0?lime:cyan,800)});
 line(64,1205,952);text('また、新しい物語へ。',64,1253,33,white,700);
 fit(s.asOf||`${s.year}年の視聴完了記録`,64,1300,690,22,18,muted,500);text('ANI:LOG',875,1300,23,lime,800);
 return canvas;
}

function endPage(s){return page(`${eyebrow('YOUR YEAR / IN REVIEW')}<div class="summary-card reveal" style="--i:1"><div class="summary-label">ANI:LOG RECAP</div><div class="summary-year">${s.year}</div><div class="summary-grid"><div><strong style="color:var(--cyan)">${format(s.works)}</strong><span>視聴完了作品</span></div><div><strong>${s.average===null?'未評価':s.average.toFixed(2)}</strong><span>平均評価</span></div><div><strong style="color:var(--gold)">${s.rated?format(s.ratings[5]):'—'}</strong><span>★5作品</span></div><div><strong style="color:var(--pink);font-size:${s.peaks.length>2?'17':'28'}px">${s.peak?esc(s.peakLabel):'—'}</strong><span>最多月</span></div></div>${s.top.length?`<div class="summary-best"><small>MY BEST ANIME</small><p>${esc(s.top[0].title)}</p></div>`:''}${s.asOf?`<p class="date">${s.asOf}</p>`:''}</div><p class="ending-copy reveal" style="--i:2">また、新しい物語へ。</p><div class="poster-save reveal" style="--i:3"><button type="button" data-recap="save-png"><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/></svg> 記念画像を保存 <small>PNG</small></button><p data-recap="save-status" role="status" aria-live="polite"></p></div><div class="end-actions reveal" style="--i:3"><button data-recap="replay">もう一度見る</button><button class="return" data-recap="return">年間まとめへ戻る</button></div>`)}
const definitions=[{id:'opening',theme:'#17241d',ac:'#c4e995',enabled:()=>true,render:opening},{id:'year',theme:'#18313e',ac:'#88dcee',enabled:()=>true,render:yearPage},{id:'peak',theme:'#302438',ac:'#edb6dc',enabled:s=>s.peak>0,render:peakPage},{id:'taste',theme:'#182f2c',ac:'#9de0c8',enabled:s=>(s.genres||[]).some(g=>g[1]>0)||(s.themes||[]).some(g=>g[1]>0),render:tastePage},{id:'evolution',theme:'#222e43',ac:'#88dcee',enabled:s=>s.evolution?.rows?.length>0,render:evolutionPage},{id:'ratings',theme:'#32291f',ac:'#f2c86c',enabled:s=>s.rated>0,render:ratingPage},{id:'profile',theme:'#2d2643',ac:'#c7b5fa',enabled:s=>s.profile?.axes?.some(a=>a.count>0),render:profilePage},{id:'best',theme:'#202e28',ac:'#c4e995',enabled:s=>s.top.length>0,render:bestPage},{id:'awards',theme:'#30271d',ac:'#f2c86c',enabled:s=>s.top.length>0&&(s.awards||[]).length>0,render:awardsPage},{id:'hall',theme:'#222a37',ac:'#88dcee',enabled:s=>(s.hall||[]).filter(a=>a.year<=s.year).length>=2,render:hallPage},{id:'milestone',theme:'#29271e',ac:'#f2c86c',enabled:s=>s.milestone?.total>0,render:milestonePage},{id:'memories',theme:'#2c2332',ac:'#edb6dc',enabled:s=>s.memories?.entries?.length>0,render:memoriesPage},{id:'ending',theme:'#111817',ac:'#c4e995',enabled:()=>true,render:endPage}];

const MARKUP="<dialog id=\"annualRecapDialog\" aria-label=\"ANI:LOG RECAP\"><div class=\"recap-shell\"><div class=\"stage\" data-recap=\"stage\"><header class=\"hud\"><div class=\"progress\" data-recap=\"progress\" role=\"progressbar\" aria-label=\"RECAP進行状況\"></div><div class=\"hudline\"><span class=\"hud-brand\">ANI:LOG</span><button type=\"button\" class=\"close\" data-recap=\"close\" aria-label=\"RECAPを閉じる\">×</button></div></header><div class=\"content\" data-recap=\"content\"></div><footer class=\"footer\"><span data-recap=\"hint\">タップ / スワイプ</span><span class=\"count\" data-recap=\"count\"></span></footer></div><button type=\"button\" class=\"nav prev\" data-recap=\"prev\" aria-label=\"前のページ\">‹</button><button type=\"button\" class=\"nav next\" data-recap=\"next\" aria-label=\"次のページ\">›</button></div></dialog>";

let stylePromise=null;
export function prepareRecap(){
 if(stylePromise)return stylePromise;
 const link=document.createElement('link');link.rel='stylesheet';link.href=new URL('./recap.css',import.meta.url).href;
 stylePromise=new Promise((resolve,reject)=>{link.onload=()=>resolve();link.onerror=()=>{link.remove();stylePromise=null;reject(Error('RECAP_STYLE_LOAD_FAILED'))};document.head.append(link)});
 return stylePromise;
}
let active=null;
export function closeAnnualRecap(){active?.close(false)}
export function openAnnualRecap({snapshot:input,triggerEl,isAvailable}){
 if(active||!isAvailable()||!input?.works||document.querySelector('dialog[open]'))return false;
 let snapshot=buildSnapshot(input),pages=definitions.filter(p=>p.enabled(snapshot)),index=0,raf=0,pointer=null,closed=false,watch=0,observer=null;
 const container=document.createElement('template');container.innerHTML=MARKUP;
 const dialog=container.content.firstElementChild;
 const $=name=>dialog.querySelector('[data-recap="'+name+'"]'),content=$('content'),stage=$('stage');
 const reduced=matchMedia('(prefers-reduced-motion: reduce)'),events=new AbortController(),signal=events.signal;
 const originalOverflow=document.documentElement.style.overflow,scrollX=window.scrollX,scrollY=window.scrollY;
 const posterURLs=new Map();
 function releasePosterURL(url){clearTimeout(posterURLs.get(url));posterURLs.delete(url);URL.revokeObjectURL(url)}
 function savePoster(){
  if(closed||!available()||pages[index]?.id!=='ending')return;
  const status=$('save-status');let url=null,anchor=null,canvas=null;
  try{
   canvas=renderRecapPoster(snapshot);
   // Synchronous PNG encoding keeps the download inside the original click gesture (including Safari).
   const png=canvas.toDataURL('image/png');if(!png.startsWith('data:image/png;base64,'))throw Error('RECAP_PNG_ENCODE_FAILED');
   const bytes=Uint8Array.from(atob(png.split(',')[1]),ch=>ch.charCodeAt(0));
   url=URL.createObjectURL(new Blob([bytes],{type:'image/png'}));posterURLs.set(url,setTimeout(()=>releasePosterURL(url),60000));
   anchor=document.createElement('a');anchor.href=url;anchor.download=`ANI-LOG_RECAP_${snapshot.year}.png`;anchor.hidden=true;dialog.append(anchor);anchor.click();
   status.textContent='PNGの保存を開始しました。ブラウザの保存先を確認してください。';
  }catch(error){if(url)releasePosterURL(url);status.textContent='画像を保存できませんでした。もう一度お試しください。'}
  finally{anchor?.remove();if(canvas){canvas.width=0;canvas.height=0}}
 }
 const available=()=>{try{return isAvailable()&&!Array.from(document.querySelectorAll('dialog[open]')).some(d=>d!==dialog)}catch{return false}};
 function stopMotion(finish=false){cancelAnimationFrame(raf);raf=0;if(finish)content.querySelectorAll('[data-count]').forEach(el=>{const n=Number(el.dataset.count),d=Number(el.dataset.decimals||0);el.textContent=d?n.toFixed(d):format(Math.round(n))})}
 function animateCount(){const el=content.querySelector('[data-count]');if(!el||reduced.matches||document.hidden)return;const target=Number(el.dataset.count),d=Number(el.dataset.decimals||0),start=performance.now(),duration=700;const frame=t=>{const p=Math.min(1,Math.max(0,(t-start)/duration)),v=p===1?target:target*(1-Math.pow(2,-10*p));el.textContent=d?v.toFixed(d):format(Math.round(v));if(p<1&&dialog.open&&el.isConnected)raf=requestAnimationFrame(frame);else raf=0};raf=requestAnimationFrame(frame)}
 function render(){
  stopMotion();const def=pages[index],hadContentFocus=content.contains(document.activeElement);stage.dataset.page=def.id;stage.querySelector('.hud-brand').textContent='ANI:LOG / '+snapshot.year;stage.style.setProperty('--theme',def.theme);stage.style.setProperty('--ac',def.ac);
  $('progress').innerHTML=pages.map((p,i)=>`<span class="${i===index?'now':i<index?'done':''}"></span>`).join('');$('progress').setAttribute('aria-valuemin','1');$('progress').setAttribute('aria-valuemax',pages.length);$('progress').setAttribute('aria-valuenow',index+1);$('count').textContent=`${String(index+1).padStart(2,'0')} / ${String(pages.length).padStart(2,'0')}`;$('prev').disabled=index===0;$('next').disabled=index===pages.length-1;content.innerHTML=def.render(snapshot);content.scrollTop=0;
  $('hint').textContent=index===pages.length-1?'RECAP COMPLETE':matchMedia('(pointer:coarse)').matches?'タップ / スワイプ':'クリック / 矢印キー';
  if(hadContentFocus||document.activeElement===$('prev')&&$('prev').disabled||document.activeElement===$('next')&&$('next').disabled)$('close').focus({preventScroll:true});
  animateCount();
 }
 function move(delta){if(closed||!dialog.open)return;if(!available()){close(false);return}const n=Math.max(0,Math.min(pages.length-1,index+delta));if(n!==index){index=n;render()}}
 function close(restore=true){
  if(closed)return;closed=true;stopMotion();clearInterval(watch);observer?.disconnect();events.abort();for(const url of posterURLs.keys())releasePosterURL(url);pointer=null;snapshot=null;pages=[];input=null;
  // Keep the connected dialog until its native close event reaches the existing refresh listener.
  if(document.documentElement.style.overflow==='hidden')document.documentElement.style.overflow=originalOverflow;
  const finish=()=>{dialog.remove();if(active?.dialog===dialog)active=null;if(restore&&availableAfterClose()){triggerEl?.focus({preventScroll:true});window.scrollTo({left:scrollX,top:scrollY,behavior:'instant'})}triggerEl=null};
  const availableAfterClose=()=>{try{return isAvailable()&&!document.querySelector('dialog[open]')}catch{return false}};
  content.replaceChildren();$('progress').replaceChildren();
  if(dialog.open){dialog.addEventListener('close',finish,{once:true});dialog.close()}else finish();
 }
 function guard(){if(!available())close(false)}
 function interactive(el){return el instanceof Element&&el.closest('button,a,input,textarea,select,[contenteditable]')}
 dialog.addEventListener('close',()=>close(),{signal});dialog.addEventListener('cancel',e=>{e.preventDefault();close()},{signal});
 dialog.addEventListener('click',e=>{const b=e.target.closest('button[data-recap]');if(!b)return;const action=b.dataset.recap;if(action==='close'||action==='return')close();else if(action==='prev')move(-1);else if(action==='next')move(1);else if(action==='save-png')savePoster();else if(action==='replay'&&available()){index=0;render()}},{signal});
 dialog.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close();return}if(e.altKey||e.ctrlKey||e.metaKey||e.defaultPrevented)return;if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();move(e.key==='ArrowLeft'?-1:1)}else if(e.code==='Space'&&!interactive(e.target)){e.preventDefault();move(1)}},{signal});
 content.addEventListener('pointerdown',e=>{if(!e.isPrimary||e.button!==0||interactive(e.target))return;pointer={id:e.pointerId,x:e.clientX,y:e.clientY,scroll:content.scrollTop}},{signal});
 content.addEventListener('pointercancel',()=>{pointer=null},{signal});
 content.addEventListener('pointerup',e=>{const p=pointer;pointer=null;if(!p||p.id!==e.pointerId||interactive(e.target))return;const dx=e.clientX-p.x,dy=e.clientY-p.y;if(Math.abs(dx)>45&&Math.abs(dx)>Math.abs(dy)*1.4){move(dx<0?1:-1);return}if(Math.abs(dx)>12||Math.abs(dy)>12||Math.abs(content.scrollTop-p.scroll)>2||getSelection()?.toString())return;const r=content.getBoundingClientRect();move(e.clientX-r.left<r.width*.3?-1:1)},{signal});
 document.addEventListener('visibilitychange',()=>{if(document.hidden)stopMotion(true);guard()},{signal});
 for(const type of ['storage','pageshow','focus'])window.addEventListener(type,guard,{signal});
 window.addEventListener('pagehide',()=>close(false),{signal});
 window.addEventListener('popstate',()=>close(false),{signal});
 try{document.body.append(dialog);active={dialog,close};dialog.showModal();document.documentElement.style.overflow='hidden';render();$('close').focus({preventScroll:true});observer=new MutationObserver(guard);observer.observe(document.body,{subtree:true,attributes:true,attributeFilter:['open']});watch=setInterval(guard,250);return true}catch(error){close(false);throw error}
}

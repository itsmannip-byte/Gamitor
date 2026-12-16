/* Gamitor Blackjack module v1.0.0 — lobby + casino table UI */
const TABLE_TYPES = [
  {id:'beginner',title:'مبتدی',icon:'🌱',bet:10,desc:'برای شروع و تمرین'},
  {id:'normal',title:'معمولی',icon:'🎴',bet:50,desc:'میز استاندارد'},
  {id:'pro',title:'حرفه‌ای',icon:'🔥',bet:100,desc:'برای بازیکنان باتجربه'},
  {id:'special',title:'ویژه',icon:'💎',bet:250,desc:'میز ویژه'},
  {id:'vip',title:'VIP',icon:'👑',bet:500,desc:'میز اختصاصی VIP'}
];
const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export async function mount(context, container) {
  if (!container || typeof container.replaceChildren !== 'function') throw new TypeError('[Blackjack] A valid container is required.');
  const host = context && context.host;
  if (!host || !host.services || typeof host.services.request !== 'function') throw new Error('[Blackjack] GameHost services are required.');
  const request = (path, payload) => host.services.request(path, payload || {});
  const notify = message => { try { host.services.notify(message); } catch (_) {} };
  const goHome = () => { try { host.services.navigate('home'); } catch (_) {} };
  const doc = container.ownerDocument || document;
  let destroyed = false;
  let mode = context.room ? 'room' : 'lobby';
  let view = context.room || null;
  let version = view && view.v;
  let pollTimer = null;
  let polling = false;
  let countdownTimer = null;
  let chipWallet = null;
  let previousCardKeys = new Set();
  let previousDealerHoleHidden = false;
  let previousRoundKey = null;

  const setHTML = html => { if (!destroyed) container.innerHTML = html; };
  const cardHtml = (card,key,order,animation) => {
    const anim=animation ? ' '+animation : '';
    const style=' style="--deal-index:'+Number(order||0)+'"';
    const data=' data-card-key="'+esc(key)+'"';
    return card
      ? '<div class="bj-card'+(['♥','♦'].includes(card.s)?' red':'')+anim+'"'+style+data+'><b>'+esc(card.r)+'</b><span>'+esc(card.s)+'</span></div>'
      : '<div class="bj-card hidden-card'+anim+'"'+style+data+'>🂠</div>';
  };
  function walletPanelHtml(full) {
    return '<section class="bj-wallet-bar"><span class="bj-wallet-caption">🪙 موجودی چیپ بلک‌جک</span><strong data-bj-chip-balance>…</strong>'+(full?'<button type="button" class="bj-daily-claim" data-bj-daily-claim>دریافت ۵۰۰ چیپ روزانه</button><details class="bj-chip-shop"><summary>خرید چیپ</summary><div class="bj-chip-pack-list" data-bj-chip-packs><span>در حال دریافت بسته‌ها…</span></div><button type="button" class="bj-main-topup" data-bj-open-wallet>شارژ حساب اصلی</button></details>':'')+'</section>';
  }
  function updateWalletPanel() {
    if(!chipWallet) return;
    container.querySelectorAll('[data-bj-chip-balance]').forEach(n=>n.textContent=Number(chipWallet.wallet.balance||0).toLocaleString('en-US'));
    container.querySelectorAll('[data-bj-daily-claim]').forEach(btn=>{
      btn.disabled=!chipWallet.wallet.dailyReady;
      btn.textContent=chipWallet.wallet.dailyReady?'🎁 دریافت ۵۰۰ چیپ روزانه':'هدیه امروز دریافت شده';
    });
  }
  async function refreshWallet() {
    try { const data=await request('/game-chips/state',{game:'bj'}); if(destroyed || !data || data.error) return; chipWallet=data; updateWalletPanel(); } catch(_) {}
  }
  async function claimDaily(btn) {
    if(btn) btn.disabled=true;
    try { const data=await request('/game-chips/claim-daily',{game:'bj'}); if(!data || data.error || data.ok!==true) throw Object.assign(new Error(data&&data.error||'پاسخ نامعتبر سرور'),{response:data}); chipWallet={...chipWallet,wallet:data.wallet}; updateWalletPanel(); notify(data.alreadyClaimed?'هدیه امروزت قبلاً دریافت شده.':'۵۰۰ چیپ روزانه به کیف پول بلک‌جک اضافه شد!'); await refreshWallet(); }
    catch(error) { showError(error,'دریافت چیپ روزانه ناموفق بود.'); await refreshWallet(); }
    if(btn && btn.isConnected) btn.disabled=chipWallet ? !chipWallet.wallet.dailyReady : false;
  }
  async function buyChipPack(id,btn) {
    if(btn) btn.disabled=true;
    const ref='bjbuy:'+Date.now()+':'+Math.random().toString(36).slice(2,12);
    try { const data=await request('/game-chips/buy',{game:'bj',package:id,ref}); if(data && data.error) throw Object.assign(new Error(data.error),{response:data}); notify('خرید چیپ بلک‌جک با موفقیت انجام شد.'); await refreshWallet(); }
    catch(error) { showError(error,'خرید چیپ انجام نشد.'); await refreshWallet(); }
    if(btn && btn.isConnected) btn.disabled=false;
  }
  function wireWalletPanel() {
    container.querySelectorAll('[data-bj-daily-claim]').forEach(btn=>btn.addEventListener('click',()=>claimDaily(btn)));
    container.querySelectorAll('[data-bj-open-wallet]').forEach(btn=>btn.addEventListener('click',()=>{try{host.services.navigate('wallet');}catch(_){notify('برای شارژ حساب اصلی از بخش پروفایل وارد قسمت شارژ حساب شو.');}}));
    updateWalletPanel();
    refreshWallet();
  }
  function showError(error, fallback) {
    const data = error && error.response;
    const code = data && data.error || error && error.message;
    notify(code && code !== 'server error' ? code : (fallback || 'ارتباط با سرور برقرار نشد. دوباره تلاش کن.'));
  }
  function navigateLobby() {
    mode = 'lobby'; view = null; version = null;
    stopPolling(); stopCountdown(); renderLobby();
  }
  function stopPolling() { if (pollTimer) clearTimeout(pollTimer); pollTimer = null; polling = false; }
  function stopCountdown() { if (countdownTimer) clearInterval(countdownTimer); countdownTimer = null; }
  function startCountdown() {
    stopCountdown();
    const target = Number(view && view.nextAt || 0);
    const node = container.querySelector('#bjCountdown');
    if (!target || !node) return;
    const tick = () => {
      if (destroyed || !node.isConnected) { stopCountdown(); return; }
      const left = Math.max(0, target - Math.floor(Date.now()/1000));
      node.textContent = left ? ('شروع دست بعدی تا '+left+' ثانیه دیگر') : 'در حال آماده‌سازی دست بعدی…';
    };
    tick(); countdownTimer = setInterval(tick, 500);
  }
  function schedulePoll() {
    if (destroyed || mode !== 'room' || pollTimer) return;
    pollTimer = setTimeout(poll, 1500);
  }
  async function poll() {
    pollTimer = null;
    if (destroyed || mode !== 'room' || !view || polling) return;
    polling = true;
    try {
      const result = await request('/room/state', {code:view.code, v:version});
      if (destroyed || mode !== 'room') return;
      if (result && result.online) view.online = result.online;
      if (result && !result.same && !result.error) applyRoom(result);
    } catch (_) {
      // Transient polling failures do not interrupt the active hand.
    } finally {
      polling = false;
      schedulePoll();
    }
  }
  function applyRoom(next) {
    if (destroyed || !next) return;
    if (next.error) { showError({response:next}); return; }
    mode = 'room'; view = next; version = next.v;
    renderRoom(); schedulePoll();
  }
  async function perform(path, payload, onSuccess) {
    try { const result = await request(path, payload); if (result && result.error) throw Object.assign(new Error(result.error), {response:result}); if (onSuccess) onSuccess(result); }
    catch (error) { showError(error); }
  }
  function renderLobby() {
    stopPolling(); stopCountdown(); mode = 'lobby';
    setHTML('<div class="bj-lobby"><div class="bj-lobby-head"><div class="bj-kicker">GAMITOR • BLACKJACK</div><h2>🎰 میزهای بلک‌جک</h2><p>دسته‌بندی موردنظرت رو انتخاب کن و وارد یکی از میزهای ثابت شو.</p></div>'+walletPanelHtml(true)+'<div id="bjCategoryList" class="bj-type-grid bj-category-grid"></div><div id="bjTableList" class="bj-table-list" hidden></div><button class="btn wide" id="bjRefresh">↻ بروزرسانی فهرست میزها</button><button class="btn wide" id="bjBack">↩ بازگشت به صفحه اصلی</button></div>');
    wireWalletPanel();
    const list = container.querySelector('#bjTableList');
    container.querySelector('#bjBack').onclick = goHome;
    container.querySelector('#bjRefresh').onclick = renderLobby;
    const categoryHost = container.querySelector('#bjCategoryList');
    categoryHost.innerHTML = TABLE_TYPES.map(type => '<button class="bj-type bj-category" data-category="'+type.id+'"><span>'+type.icon+'</span><b>'+esc(type.title)+'</b><small>'+type.desc+' · حداقل شرط '+type.bet+' چیپ</small></button>').join('');
    let allTables = [];
    let selectedCategory = null;
    function showCategory(typeId) {
      selectedCategory = typeId;
      const type = TABLE_TYPES.find(item => item.id === typeId);
      const categoryTables = allTables.filter(table => table.type === typeId);
      categoryHost.hidden = true;
      list.hidden = false;
      list.innerHTML = '<div class="bj-category-head"><button class="btn" id="bjCategoryBack">← همه دسته‌ها</button><h3>'+esc(type ? type.title : '')+'</h3><p>یکی از میزهای این دسته را انتخاب کن.</p></div>'+categoryTables.map(table => {
        const busy = table.status === 'playing' || table.status === 'done' || table.count >= 5;
        const names = (table.seats || []).map(seat => esc(seat.name)).join('، ') || 'آماده پذیرش بازیکن';
        return '<article class="bj-table-card"><div class="bj-table-top"><div><span class="bj-table-icon">'+(type?type.icon:'🎴')+'</span><b>میز '+Number(table.tableNo||1)+'</b></div><span class="bj-status '+(busy?'busy':'open')+'">'+(busy?'در حال بازی':'آماده')+'</span></div><div class="bj-table-meta"><span>🪑 '+Number(table.count||0)+'/5 صندلی</span></div><div class="bj-table-names">'+names+'</div><div class="bj-table-minbet">حداقل شرط: '+Number(table.minBet|| (type&&type.bet)||50)+' چیپ</div><button class="btn wide" data-join="'+esc(table.code)+'" '+(busy?'disabled':'')+'>'+(busy?'میز در حال بازی':'ورود به میز')+'</button></article>';
      }).join('');
      container.querySelector('#bjCategoryBack').onclick = () => { selectedCategory = null; list.hidden = true; categoryHost.hidden = false; };
      list.querySelectorAll('[data-join]').forEach(button => button.addEventListener('click', () => perform('/room/join', {code:button.dataset.join}, applyRoom)));
    }
    categoryHost.querySelectorAll('[data-category]').forEach(button => button.addEventListener('click', () => showCategory(button.dataset.category)));
    async function loadTables() {
      list.innerHTML = '<div class="msg">در حال دریافت میزها...</div>';
      try {
        const data = await request('/room/bj-tables', {});
        if (destroyed || mode !== 'lobby') return;
        allTables = Array.isArray(data && data.tables) ? data.tables : [];
        if (selectedCategory) showCategory(selectedCategory);
      } catch (_) {
        if (!destroyed && mode === 'lobby') list.innerHTML = '<div class="bj-empty">دریافت میزها ناموفق بود. دوباره تلاش کن.</div>';
      }
    }
    container.querySelector('#bjRefresh').onclick = loadTables;
    loadTables();
  }
  function renderRoom() {
    if (destroyed || !view) return;
    stopCountdown();
    const meta = view.table || {title:'بلک‌جک',minBet:50};
    const tableLabel = meta.tableNo ? ('میز '+Number(meta.tableNo)+' · '+esc(meta.title||'بلک‌جک')) : ('میز '+esc(meta.title||'بلک‌جک'));
    if (view.status === 'waiting') {
      const seats = Array.from({length:5}, (_, index) => {
        const occupied = view.players && view.players[index];
        return '<div class="bj-player '+(occupied?'':'empty')+(index===view.you?' mine':'')+'">'+(occupied?'<div class="bj-player-head"><b>'+(index===view.you?'تو':esc(occupied))+'</b><span>بازیکن '+(index+1)+'</span></div><div class="bj-hand"><div class="bj-card hidden-card">🂠</div><div class="bj-card hidden-card">🂠</div></div>':'<span class="bj-empty-icon">＋</span><b>صندلی خالی</b>')+'</div>';
      }).join('');
      setHTML('<div class="bj-room"><div class="bj-room-head"><div class="bj-kicker">GAMITOR • BLACKJACK</div><h2>🃏 '+tableLabel+'</h2><p>بازی چندنفرهٔ بلک‌جک</p></div>'+walletPanelHtml(false)+'<div class="bj-casino-table bj-waiting-table"><div class="bj-dealer-zone"><div class="bj-dealer-avatar">🤵</div><div class="bj-dealer-name">دیلر</div><div class="bj-dealer"><div class="bj-label">آماده پخش کارت</div><div class="bj-cards"><div class="bj-card hidden-card">🂠</div><div class="bj-card hidden-card">🂠</div></div></div></div><div class="bj-table-rule">BLACKJACK • 21</div><div class="bj-player-row">'+seats+'</div></div><div class="bj-room-actions">'+'<button class="btn" id="bjStart">▶ شروع دست</button>'+'<button class="btn" id="bjLeave">خروج از میز</button></div></div>');
      wireWalletPanel();
      const start = container.querySelector('#bjStart');
      if (start) start.onclick = () => perform('/room/bj-start', {code:view.code,v:view.v}, applyRoom);
      container.querySelector('#bjLeave').onclick = leaveRoom;
      return;
    }
    const state = view.state || {}, dealer = state.dealer || {}, players = state.players || [];
    const nextCardKeys=new Set(); let dealOrder=0; const currentRoundKey=String(view.roundKey||view.round||1); const newRound=currentRoundKey!==previousRoundKey; const cardRound='r'+currentRoundKey+'-';
    const renderCard=(card,key)=>{const reveal=key===cardRound+'dealer-1'&&card&&previousDealerHoleHidden;const stableKey=key+'-'+(card?(card.r+'-'+card.s):'back');const existed=previousCardKeys.has(stableKey);let order=newRound?dealOrder++:0;if(newRound&&key===cardRound+'dealer-0')order=players.length;if(newRound&&key===cardRound+'dealer-1')order=players.length*2+1;const match=newRound?/^r[A-Za-z0-9_-]+-p(\d+)-h0-c(\d+)$/.exec(key):null;if(match){const seat=Number(match[1]),cardIndex=Number(match[2]);order=cardIndex===0?seat:cardIndex===1?players.length+1+seat:players.length*2+2+(cardIndex-2)*players.length+seat;}nextCardKeys.add(stableKey);return cardHtml(card,stableKey,order,reveal?'bj-card-reveal':(!existed?'bj-card-deal':''));};
    const dealerCards = (dealer.cards || []).map((card,index)=>renderCard(card,cardRound+'dealer-'+index)).join('');
    const active = state.turn === view.you && state.phase === 'players';
    const actions = state.actions || [];
    const playerRows = Array.from({length:5}, (_, index) => {
      const player = players[index], mine = index === view.you;
      if (!player) return '<div class="bj-player empty"><span class="bj-empty-icon">＋</span><b>صندلی خالی</b></div>';
      const hands = (player.hands || []).map((hand,handIndex) => '<div class="bj-hand">'+(hand.cards||[]).map((card,cardIndex)=>renderCard(card,cardRound+'p'+index+'-h'+handIndex+'-c'+cardIndex)).join('')+'<small>شرط '+Number(hand.bet||0)+' · '+(hand.result==='win'?'برد':hand.result==='lose'?'باخت':hand.result==='push'?'مساوی':hand.status==='playing'?'در حال بازی':hand.status==='blackjack'?'بلک‌جک':'ایستاده')+'</small></div>').join('');
      const total = (player.hands || []).map(hand => Number(hand.total||0)+' امتیاز').join(' / ');
      return '<div class="bj-player '+(mine?'mine':'')+'">'+(active&&mine?'<span class="bj-player-turn">نوبت تو</span>':'')+'<div class="bj-player-head"><b>'+(mine?'تو':esc((view.players||[])[index]||('بازیکن '+(index+1))))+'</b><span>'+total+'</span></div>'+hands+(state.phase==='result'?'<small class="bj-player-net">'+(Number(player.net||0)>0?'+':'')+Number(player.net||0).toLocaleString('en-US')+' چیپ</small>':'')+'</div>';
    }).join('');
    const outcome = state.phase==='result'?'این دست به پایان رسید. نتیجهٔ دست‌ها رو بررسی کن.':state.phase==='dealer'?'دیلر در حال بازی است...':active?'نوبت توئه؛ حرکتت رو انتخاب کن.':'منتظر نوبت بازیکنان دیگر...';
    setHTML('<div class="bj-game"><div class="bj-game-top"><b>🎰 '+tableLabel+'</b><button class="bj-exit" id="bjExit">خروج</button></div>'+walletPanelHtml(false)+'<div class="bj-casino-table"><div class="bj-dealer-zone"><div class="bj-dealer-avatar">🤵</div><div class="bj-dealer-name">دیلر</div><div class="bj-dealer"><div class="bj-label">'+(dealer.total==null?'دست دیلر':'امتیاز دیلر · '+dealer.total)+'</div><div class="bj-cards">'+dealerCards+'</div></div></div><div class="bj-table-rule">BLACKJACK • 21</div><div class="bj-player-row">'+playerRows+'</div></div><div class="bj-message">'+outcome+'</div><div class="bj-actions">'+(actions.includes('hit')?'<button class="btn" data-act="hit">🃏 کارت بگیر</button>':'')+(actions.includes('stand')?'<button class="btn" data-act="stand">✋ بایست</button>':'')+(actions.includes('double')?'<button class="btn" data-act="double">×۲ دو برابر</button>':'')+(actions.includes('split')?'<button class="btn" data-act="split">✂️ تقسیم</button>':'')+(state.phase==='result'?'<div class="bj-next-countdown" id="bjCountdown" role="status">دست بعدی به‌صورت خودکار آغاز می‌شود…</div>':'')+'</div></div>');
    previousCardKeys=nextCardKeys; previousDealerHoleHidden=!!(dealer.cards && dealer.cards[1]===null); previousRoundKey=currentRoundKey;
    wireWalletPanel();
    container.querySelector('#bjExit').onclick = leaveRoom;
    container.querySelectorAll('[data-act]').forEach(button => button.addEventListener('click', () => perform('/room/move', {code:view.code,v:view.v,actionId:'bjact:'+Date.now()+':'+Math.random().toString(36).slice(2,10),move:{a:button.dataset.act}}, applyRoom)));
    if (state.phase === 'result') startCountdown();
  }
  async function leaveRoom() {
    const code = view && view.code;
    stopPolling(); stopCountdown();
    if (code) { try { await request('/room/leave', {code}); } catch (_) {} }
    goHome();
  }

  if (view) { mode = 'room'; renderRoom(); schedulePoll(); }
  else renderLobby();

  return function unmount() {
    destroyed = true;
    stopPolling(); stopCountdown();
    container.replaceChildren();
  };
}

export function unmount(context, container) {
  if (container) container.replaceChildren();
}

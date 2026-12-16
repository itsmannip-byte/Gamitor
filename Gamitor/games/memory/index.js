/* Gamitor Memory — isolated module. UI, grid selection and transport stay local to Memory. */
const EMOJI = Object.freeze(['🍕','🚀','🎸','🐱','🌵','⚽','🍉','🦊','🌈','🎯','🧩','🍩','🐼','⭐','🎲','🎧','🦋','🍀']);
const GRIDS = Object.freeze([
  {rows:2, cols:4, label:'۲ × ۴', detail:'۸ کارت · ۴ جفت'},
  {rows:3, cols:4, label:'۳ × ۴', detail:'۱۲ کارت · ۶ جفت'},
  {rows:4, cols:4, label:'۴ × ۴', detail:'۱۶ کارت · ۸ جفت'},
  {rows:4, cols:5, label:'۴ × ۵', detail:'۲۰ کارت · ۱۰ جفت'},
  {rows:5, cols:6, label:'۵ × ۶', detail:'۳۰ کارت · ۱۵ جفت'},
  {rows:6, cols:6, label:'۶ × ۶', detail:'۳۶ کارت · ۱۸ جفت'}
]);
function element(doc, tag, className, text) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function shuffle(values) {
  const out = values.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
function gridFor(value) {
  return GRIDS.find(x => x.rows === Number(value && value.rows) && x.cols === Number(value && value.cols)) || GRIDS[1];
}
function makeDeck(grid) {
  const count = grid.rows * grid.cols;
  if (count % 2 !== 0) throw new RangeError('Memory grids must contain an even number of cards');
  const pairs = count / 2;
  return shuffle(Array.from({length:pairs}, (_, i) => i).flatMap(x => [x,x]));
}

export async function mount(context, container) {
  if (!container || typeof container.replaceChildren !== 'function') throw new TypeError('[Memory] Invalid mount container');
  const host = context.host, services = host.services, effects = host.effects, storage = host.storage;
  const doc = container.ownerDocument || document;
  let destroyed = false, room = context.room || null, pollTimer = null, pollBusy = false, mismatchTimer = null, offline = null, shell = null;
  let selectedGrid = gridFor(room && (room.grid || (room.state && room.state.grid)));
  const notify = message => services.notify(message);
  const request = (path, payload) => services.request(path, payload);
  const haptic = type => effects.haptic(type || 'light');
  const clearPoll = () => { if (pollTimer !== null) clearTimeout(pollTimer); pollTimer = null; };
  const clearMismatchTimer = () => { if (mismatchTimer !== null) clearTimeout(mismatchTimer); mismatchTimer = null; };
  const clear = () => { container.replaceChildren(); shell=element(doc,'div','gm-memory-shell'); container.appendChild(shell); };
  const button = (label, onClick, cls = 'btn wide') => {
    const b = element(doc, 'button', cls, label); b.type = 'button'; b.addEventListener('click', onClick); return b;
  };
  function installStyles() {
    if (doc.getElementById && doc.getElementById('gm-memory-styles')) return;
    const style = element(doc, 'style'); style.id = 'gm-memory-styles';
    style.textContent = `
      .gm-memory-shell{width:100%;max-width:460px;margin:0 auto;padding:12px 10px 18px;color:#f3f6ff;box-sizing:border-box}
      .gm-memory-head{text-align:center;margin:5px 0 14px}.gm-memory-title{font-size:clamp(19px,5vw,25px);font-weight:900;letter-spacing:-.3px}
      .gm-memory-sub{font-size:12px;color:#c4d7cb;margin-top:5px;line-height:1.6}
      .gm-memory-panel{background:linear-gradient(145deg,#173b32,#0d2924);border:1px solid #ffffff1c;border-radius:20px;padding:14px;box-shadow:0 14px 36px rgba(0,0,0,.22),inset 0 1px rgba(255,255,255,.05);margin:10px 0}
      .gm-memory-options{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}
      .gm-memory-option{border:1px solid rgba(151,181,222,.2);border-radius:15px;background:linear-gradient(145deg,#213f37,#142c28);color:#fff;padding:13px 8px;min-height:76px;text-align:center;cursor:pointer;transition:transform .16s,border-color .16s,box-shadow .16s}
      .gm-memory-option strong{display:block;font-size:19px}.gm-memory-option small{display:block;color:#bdcec4;font-size:10px;margin-top:5px}.gm-memory-option.selected{border-color:#e6c47b;box-shadow:0 0 0 2px #e6c47b33,0 8px 20px rgba(0,0,0,.2);background:linear-gradient(145deg,#315b4b,#1b3b31)}
      .gm-memory-actions{display:grid;gap:8px;margin-top:12px}.gm-memory-actions button{min-height:42px}
      .gm-memory-hud{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;background:rgba(22,38,62,.82);border:1px solid rgba(147,179,222,.14);border-radius:14px;padding:10px 12px;margin:10px 0 14px;font-size:12px;color:#dce8fb}
      .gm-memory-grid{display:grid;gap:clamp(6px,1.8vw,10px);width:min(100%,420px);margin:0 auto 16px;perspective:900px;box-sizing:border-box}
      .gm-memory-card{position:relative;min-width:0;min-height:0;aspect-ratio:auto;border:1px solid rgba(154,190,236,.18);border-radius:clamp(10px,3vw,17px);background:linear-gradient(145deg,#29466e,#1a2d4b);box-shadow:0 6px 12px rgba(0,0,0,.24),inset 0 1px rgba(255,255,255,.08);color:white;cursor:pointer;display:grid;place-items:center;transition:transform .2s,background .2s,box-shadow .2s,border-color .2s;transform-style:preserve-3d;overflow:hidden}
      .gm-memory-card:before{content:'✦';font-size:clamp(18px,5vw,27px);color:rgba(203,224,255,.38);position:absolute;transition:opacity .15s}
      .gm-memory-card span{font-size:clamp(22px,6vw,42px);opacity:0;transform:rotateY(90deg) scale(.7);transition:opacity .16s,transform .24s cubic-bezier(.2,.8,.2,1);line-height:1}
      .gm-memory-card.open{background:linear-gradient(145deg,#e8f2ff,#c8dcf5);border-color:#b7d8ff;box-shadow:0 7px 18px rgba(40,100,170,.24);transform:translateY(-2px)}
      .gm-memory-card.open:before{opacity:0}.gm-memory-card.open span{opacity:1;transform:rotateY(0) scale(1)}
      .gm-memory-card.matched{background:linear-gradient(145deg,#1e765e,#14533f);border-color:rgba(116,255,195,.65);box-shadow:0 0 0 2px rgba(78,220,158,.13),0 7px 18px rgba(0,0,0,.22);animation:gmMemMatch .38s cubic-bezier(.2,.8,.2,1)}
      .gm-memory-card.matched span{opacity:1;transform:rotateY(0) scale(1)}.gm-memory-card.matched:before{opacity:0}
      .gm-memory-card:disabled{cursor:default}.gm-memory-card:not(:disabled):active{transform:scale(.96)}
      .gm-memory-result{text-align:center;padding:13px;border-radius:16px;background:linear-gradient(135deg,rgba(24,115,83,.34),rgba(17,66,59,.5));border:1px solid rgba(101,238,180,.25);font-weight:800;margin:10px 0}
      .gm-memory-message{text-align:center;color:#dce8fa;font-weight:700;margin:14px 0;line-height:1.7}.gm-memory-code{font-size:27px;letter-spacing:4px;text-align:center;padding:14px;border-radius:15px;background:#14243b;border:1px dashed #7195c4;margin:10px}
      @keyframes gmMemMatch{0%{transform:scale(.88)}65%{transform:scale(1.06)}100%{transform:scale(1)}}
      @media(max-width:360px){.gm-memory-shell{padding-left:4px;padding-right:4px}.gm-memory-panel{padding:10px}.gm-memory-option{min-height:68px}}
    `;
    const styleHost = doc.head || doc.documentElement; if (styleHost && styleHost.appendChild) styleHost.appendChild(style);
  }
  installStyles();
  function head(message, subtitle) {
    const wrap = element(doc,'div','gm-memory-head');
    wrap.append(element(doc,'div','gm-memory-title',message));
    if (subtitle) wrap.append(element(doc,'div','gm-memory-sub',subtitle));
    (shell || container).appendChild(wrap); return wrap;
  }
  function panel() { const p = element(doc,'div','gm-memory-panel'); (shell || container).appendChild(p); return p; }
  function gridChooser() {
    clearMismatchTimer(); offline = null; clear();
    head('🧠 اندازه صفحه رو انتخاب کن','قبل از شروع، تعداد ردیف و ستون کارت‌ها رو مشخص کن.');
    const p = panel();
    const choices = GRIDS.map(option => ({
      icon: option.rows * option.cols > 16 ? '🧠' : '🃏',
      title: option.label,
      description: option.detail,
      selected: selectedGrid.rows === option.rows && selectedGrid.cols === option.cols,
      onClick: () => { selectedGrid = option; gridChooser(); }
    }));
    const shared = globalThis.GamitorCore && globalThis.GamitorCore.GameStartMenu;
    if (shared && typeof shared.create === 'function') {
      p.appendChild(shared.create(doc, {choices,actions:[
        {label:'ادامه و انتخاب نوع بازی',primary:true,onClick:chooser},
        {label:'بازگشت به صفحه اصلی',onClick:()=>services.navigate('home')}
      ]}).element);
    } else {
      const options = element(doc,'div','gm-memory-options');
      GRIDS.forEach(option => {
        const b = element(doc,'button','gm-memory-option' + (selectedGrid.rows===option.rows && selectedGrid.cols===option.cols ? ' selected' : ''));
        b.type='button'; b.append(element(doc,'strong','',option.label),element(doc,'small','',option.detail));
        b.addEventListener('click',()=>{selectedGrid=option;gridChooser();}); options.appendChild(b);
      });
      p.appendChild(options);
      const actions=element(doc,'div','gm-memory-actions');
      actions.append(button('ادامه و انتخاب نوع بازی',chooser,'btn wide'));
      actions.append(button('بازگشت به صفحه اصلی',()=>services.navigate('home'),'btn'));
      p.appendChild(actions);
    }
    shell.appendChild(p);
  }
  function chooser() {
    clearMismatchTimer(); offline=null; clear();
    head('چطوری بازی کنیم؟','یکی از روش‌های زیر رو برای شروع انتخاب کن.');
    const p=panel();
    const choices = [
      {label:'🎲 حریف تصادفی',description:'بازی آنلاین با یک بازیکن دیگر',onClick:quickMatch},
      {label:'👥 بازی با دوست',description:'ساخت اتاق و دعوت با کد',onClick:createFriendRoom},
      {label:'🧠 بازی تک‌نفره',description:'تمرین و ثبت رکورد شخصی',onClick:startOffline}
    ];
    const shared = globalThis.GamitorCore && globalThis.GamitorCore.GameStartMenu;
    if (shared) p.appendChild(shared.create(doc,{choices}).element);
    else { const actions=element(doc,'div','gm-memory-actions'); choices.forEach(x=>actions.append(button(x.label+' — '+x.description,x.onClick))); p.appendChild(actions); }
    p.append(button('تغییر اندازه صفحه',gridChooser,'btn'));
    p.append(button('بازگشت به صفحه اصلی',()=>services.navigate('home'),'btn')); 
  }
  function showError(error) { notify(error && error.message ? error.message : 'اتصال برقرار نشد. دوباره امتحان کن.'); }
  async function quickMatch() {
    if(destroyed)return;
    try { await acceptRoom(await request('/room/quick',{game:'mem',grid:{rows:selectedGrid.rows,cols:selectedGrid.cols}})); }
    catch(error){showError(error);}
  }
  async function createFriendRoom() {
    if(destroyed)return;
    try { await acceptRoom(await request('/room/create',{game:'mem',grid:{rows:selectedGrid.rows,cols:selectedGrid.cols}})); }
    catch(error){showError(error);}
  }
  async function acceptRoom(next) {
    if(!next||!next.code)throw new Error('پاسخ اتاق معتبر نیست');
    room=next; selectedGrid=gridFor(next.grid || (next.state && next.state.grid) || selectedGrid); offline=null; renderRoom(); schedulePoll();
  }
  async function leaveRoom() {
    clearPoll(); const old=room; room=null;
    if(old&&old.code){try{await request('/room/leave',{code:old.code});}catch(_){try{await request('/room/leave',{code:old.code});}catch(__){}}}
  }
  async function cancelRoom(){await leaveRoom();if(!destroyed)gridChooser();}
  function renderRoom() {
    if(!room||destroyed)return;
    selectedGrid=gridFor(room.grid || (room.state&&room.state.grid) || selectedGrid);
    clear();
    if(room.status==='waiting'){
      head(room.code&&room.code[0]==='Q'?'🔎 در حال پیدا کردن حریف...':'منتظر ورود دوستت هستیم','اندازه صفحه: '+selectedGrid.rows+' × '+selectedGrid.cols);
      const p=panel(); p.append(element(doc,'div','gm-memory-code',room.code));
      p.append(element(doc,'div','gm-memory-message','وقتی بازیکن دوم وارد شود، بازی با همین اندازه صفحه شروع می‌شود.'));
      if(room.code[0]!=='Q'){
        p.append(button('📨 دعوت دوست',()=>{const appUrl='https://t.me/Gamitor_bot?startapp='+encodeURIComponent(room.code);const shareUrl='https://t.me/share/url?url='+encodeURIComponent(appUrl)+'&text='+encodeURIComponent('بیا با هم حافظه بازی کنیم! 🧠');const telegram=doc.defaultView&&doc.defaultView.Telegram&&doc.defaultView.Telegram.WebApp;if(telegram&&typeof telegram.openTelegramLink==='function')telegram.openTelegramLink(shareUrl);else if(doc.defaultView&&typeof doc.defaultView.open==='function')doc.defaultView.open(shareUrl,'_blank');else notify('کد اتاق: '+room.code);},'btn wide'));
        p.append(button('📋 کپی کد اتاق',async()=>{try{await navigator.clipboard.writeText(room.code);notify('کد اتاق کپی شد.');}catch(_){notify('کد اتاق: '+room.code);}},'btn wide'));
      }
      p.append(button('لغو جست‌وجو و خروج',cancelRoom,'btn wide')); return;
    }
    if(room.state)renderOnlineGame();else head('در حال آماده‌سازی بازی...');
  }
  function renderOnlineGame(){
    const state=room.state, me=room.you, opponent=room.players&&room.players[1-me]?room.players[1-me]:'حریف';
    const pairs=Number(state.pairs)||Math.floor(state.cards.length/2);
    head(state.w!==null?(state.w==='draw'?'بازی مساوی شد 🤝':state.w===me?'بردی! 🎉':'حریف برنده شد'):(state.turn===me?'نوبت توئه؛ دو کارت انتخاب کن':'نوبت '+opponent+'...'),'صفحه '+(state.grid?state.grid.rows+' × '+state.grid.cols:selectedGrid.rows+' × '+selectedGrid.cols));
    const p=panel(),hud=element(doc,'div','gm-memory-hud');
    hud.append(element(doc,'span','', 'تو'),element(doc,'strong','',state.score[me]+' - '+state.score[1-me]),element(doc,'span','',opponent+' · '+pairs+' جفت'));
    p.appendChild(hud);
    const g=element(doc,'div','gm-memory-grid');
    const rows=(state.grid&&state.grid.rows)||selectedGrid.rows, cols=(state.grid&&state.grid.cols)||selectedGrid.cols;
    g.style.gridTemplateColumns='repeat('+cols+',minmax(0,1fr))';
    g.style.gridTemplateRows='repeat('+rows+',minmax(0,1fr))';
    g.style.aspectRatio=cols+' / '+rows;
    state.cards.forEach((value,index)=>{
      const owner=state.owner[index],matched=owner>=0;
      const faceUp=value!==null&&value!==undefined;
      const card=element(doc,'button','gm-memory-card'+(faceUp?' open':'')+(matched?' matched':''));
      card.type='button';card.disabled=matched||state.w!==null||state.turn!==me||faceUp;
      card.appendChild(element(doc,'span','',faceUp?EMOJI[value]||'🎁':''));
      if(!card.disabled)card.addEventListener('click',()=>sendMove({i:index}));
      g.appendChild(card);
    });p.appendChild(g);
    if(state.w!==null||room.status==='done')p.append(element(doc,'div','gm-memory-result',state.w==='draw'?'مساوی شد!':state.w===me?'آفرین! برنده شدی 🎉':'این دور رو حریف برد.'));
    p.append(button('خروج از بازی',cancelRoom,'btn wide'));
    if(state.w!==null||room.status==='done')p.append(button('بازی مجدد',resetRoom,'btn wide'));
  }
  async function sendMove(move){if(!room||destroyed)return;haptic('light');try{const next=await request('/room/move',{code:room.code,move});if(next&&next.code){room=next;renderRoom();}}catch(error){showError(error);}}
  async function resetRoom(){if(!room||destroyed)return;try{const next=await request('/room/reset',{code:room.code});if(next&&next.code){room=next;renderRoom();}}catch(error){showError(error);}}
  function schedulePoll(){clearPoll();if(!room||destroyed)return;pollTimer=setTimeout(pollRoom,1800);}
  async function pollRoom(){if(!room||destroyed||pollBusy)return schedulePoll();pollBusy=true;const current=room;try{const result=await request('/room/state',{code:current.code,v:current.v});if(!destroyed&&room&&room.code===current.code&&result&&!result.same&&!result.error){room=result;renderRoom();}}catch(_){}finally{pollBusy=false;schedulePoll();}}
  function startOffline(){
    clearPoll();clearMismatchTimer();room=null;
    const cards=makeDeck(selectedGrid);
    offline={cards,grid:selectedGrid,open:[],matched:new Set(),moves:0,locked:false,finished:false,pairs:cards.length/2};
    renderOffline();
  }
  function renderOffline(){
    if(!offline||destroyed)return;clear();const state=offline;
    head(state.finished?'آفرین! همه جفت‌ها رو پیدا کردی 🎉':'دو کارت هم‌شکل پیدا کن','صفحه '+state.grid.rows+' × '+state.grid.cols);
    const p=panel(),found=state.matched.size/2,hud=element(doc,'div','gm-memory-hud');
    hud.append(element(doc,'span','','حرکت‌ها: '+state.moves),element(doc,'strong','','جفت‌ها: '+found+' از '+state.pairs));p.appendChild(hud);
    const g=element(doc,'div','gm-memory-grid');
    g.style.gridTemplateColumns='repeat('+state.grid.cols+',minmax(0,1fr))';
    g.style.gridTemplateRows='repeat('+state.grid.rows+',minmax(0,1fr))';
    g.style.aspectRatio=state.grid.cols+' / '+state.grid.rows;
    state.cards.forEach((value,index)=>{
      const isMatched=state.matched.has(index),isOpen=state.open.includes(index)||isMatched;
      const card=element(doc,'button','gm-memory-card'+(isOpen?' open':'')+(isMatched?' matched':''));
      card.type='button';card.disabled=state.locked||state.finished||isOpen;
      card.appendChild(element(doc,'span','',isOpen?EMOJI[value]||'🎁':''));
      if(!card.disabled)card.addEventListener('click',()=>flipOffline(index));g.appendChild(card);
    });p.appendChild(g);
    if(state.finished)p.append(element(doc,'div','gm-memory-result','همه جفت‌ها رو پیدا کردی! رکوردت ثبت شد.'));
    if(state.finished)p.append(button('دوباره بازی کن',startOffline,'btn wide'));
    p.append(button('بازگشت به انتخاب اندازه',gridChooser,'btn wide'));
  }
  function flipOffline(index){
    const state=offline;if(!state||state.locked||state.finished||state.open.includes(index)||state.matched.has(index))return;
    haptic('light');state.open.push(index);
    if(state.open.length===2){
      state.moves++;const [a,b]=state.open;
      if(state.cards[a]===state.cards[b]){
        state.matched.add(a);state.matched.add(b);state.open=[];
        if(state.matched.size===state.cards.length){state.finished=true;const previous=Number(storage.get('best_mem',0))||0;if(!previous||state.moves<previous)storage.set('best_mem',state.moves);services.reportScore(state.moves,true);effects.celebrate();haptic('win');}
        renderOffline();
      }else{
        state.locked=true;renderOffline();clearMismatchTimer();mismatchTimer=setTimeout(()=>{mismatchTimer=null;if(destroyed||offline!==state)return;state.open=[];state.locked=false;renderOffline();},700);
      }
    }else renderOffline();
  }
  if(room){selectedGrid=gridFor(room.grid||(room.state&&room.state.grid));renderRoom();schedulePoll();}
  else gridChooser();
  const unmount=()=>{destroyed=true;clearPoll();clearMismatchTimer();if(room&&room.code){const old=room;room=null;request('/room/leave',{code:old.code}).catch(()=>{});}};
  return {destroy:unmount,unmount};
}

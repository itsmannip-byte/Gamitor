/* Gamitor Hokm module v1.0.0 */
const SUITS = [
  {symbol:'♠',name:'پیک',red:false},
  {symbol:'♥',name:'دل',red:true},
  {symbol:'♦',name:'خشت',red:true},
  {symbol:'♣',name:'گشنیز',red:false}
];
const RANKS = {11:'J',12:'Q',13:'K',14:'A'};
const suitOf = card => Math.floor(card/13);
const rankOf = card => card%13+2;
const cardText = card => (RANKS[rankOf(card)] || String(rankOf(card))) + SUITS[suitOf(card)].symbol;
// Keep suits in fixed contiguous groups: diamonds, spades, hearts, clubs.
// Within each suit, sort from Ace down to 2.
const sortHand = cards => {
  const suitOrder = [2, 0, 1, 3]; // ♦ خشت، ♠ پیک، ♥ دل، ♣ گشنیز
  return cards.slice().sort((a,b) => {
    const ga = suitOrder.indexOf(suitOf(a));
    const gb = suitOrder.indexOf(suitOf(b));
    return ga !== gb ? ga - gb : rankOf(b) - rankOf(a);
  });
};
const PIP_LAYOUTS = {
  2:[[50,25],[50,75]],
  3:[[50,18],[50,50],[50,82]],
  4:[[28,25],[72,25],[28,75],[72,75]],
  5:[[28,22],[72,22],[50,50],[28,78],[72,78]],
  6:[[28,20],[72,20],[28,50],[72,50],[28,80],[72,80]],
  7:[[28,18],[72,18],[28,43],[72,43],[50,57],[28,82],[72,82]],
  8:[[28,18],[72,18],[28,43],[72,43],[28,57],[72,57],[28,82],[72,82]],
  9:[[28,16],[72,16],[28,36],[72,36],[50,50],[28,64],[72,64],[28,84],[72,84]],
  10:[[28,14],[72,14],[28,32],[72,32],[28,50],[72,50],[28,68],[72,68],[28,86],[72,86]]
};
const esc = value => String(value ?? '').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));

export async function mount(context, container) {
  if (!container || typeof container.replaceChildren!=='function') throw new TypeError('[Hokm] Invalid mount container');
  const {services,effects,timers}=context;
  const doc=container.ownerDocument || document;
  let room=context.room || null, dead=false, busy=false, polling=false, pollId=null, displayState=null, collectWinner=null, selectedCard=null;
  let gameLayout=null, gameTop=null, gameTable=null, gameHandWrap=null, gameFooter=null;
  // Remember cards already shown on the table so polling/frame renders do not replay their landing animation.
  const shownTableCards=new Set();
  const request=(path,payload={})=>services.request(path,payload);
  const notify=message=>services.notify(message);
  const haptic=kind=>effects.haptic(kind||'light');
  const node=(tag,cls,text)=>{const el=doc.createElement(tag);if(cls)el.className=cls;if(text!==undefined)el.textContent=text;return el;};
  const button=(label,fn,cls='hk-btn')=>{const el=node('button',cls,label);el.type='button';el.addEventListener('click',fn);return el;};
  const shell=node('section','gm-hokm');
  container.replaceChildren(shell);

  function stopPoll(){if(pollId!==null){timers.clearTimeout(pollId);pollId=null;}}
  function schedulePoll(){stopPoll();if(!room||dead)return;pollId=timers.setTimeout(poll,1700);}
  async function poll(){
    if(dead||!room||busy||polling)return schedulePoll();
    polling=true;const current=room;
    try{
      const next=await request('/room/state',{code:current.code,v:current.v});
      // Never let a background poll overwrite a newer move response.
      if(!dead&&!busy&&room&&room.code===current.code&&next&&!next.same&&!next.error){await applyRoom(next);}
    }catch(_){}
    finally{polling=false;schedulePoll();}
  }
  async function applyRoom(next){
    if(!next||!next.code)return;
    room=next;displayState=null;collectWinner=null;
    // Play the complete trick first, then visibly sweep all four cards to its winner.
    const frames=Array.isArray(next.frames)&&next.frames.length>0?next.frames:null;
    if(frames){
      busy=true;
      for(let i=0;i<frames.length;i++){
        if(dead)return;
        const frame=frames[i];
        displayState=frame.s;collectWinner=null;render();
        const trick=Array.isArray(frame.s?.trick)?frame.s.trick:[];
        if(trick.length===4){
          // Let the completed trick be readable before moving it.
          await new Promise(resolve=>timers.setTimeout(resolve,520));
          const laterLast=frames.slice(i+1).map(f=>f.s?.last).find(last=>Array.isArray(last?.cards)&&last.cards.length===4);
          const finalLast=next.state?.last;
          const last=laterLast||finalLast;
          const winner=Number.isInteger(last?.w)?last.w:winnerOfTrick(trick,Number(frame.s.trump));
          collectWinner=winner;render();
          await new Promise(resolve=>timers.setTimeout(resolve,760));
          collectWinner=null;
        }else{
          await new Promise(resolve=>timers.setTimeout(resolve,Math.max(420,Number(frame.h)||0)));
        }
      }
      displayState=null;collectWinner=null;busy=false;
    }
    room=next;render();
  }
  async function accept(next){
    if(!next||!next.code)throw new Error('پاسخ اتاق معتبر نیست');
    room=next;await applyRoom(next);schedulePoll();
  }
  async function quick(){if(dead)return;try{await accept(await request('/room/quick',{game:'hokm'}));}catch(e){notify(e.message||'اتصال برقرار نشد');}}
  async function create(){if(dead)return;try{await accept(await request('/room/create',{game:'hokm'}));}catch(e){notify(e.message||'ساخت اتاق انجام نشد');}}
  async function bots(){if(dead)return;try{await accept(await request('/room/create',{game:'hokm',bots:true}));}catch(e){notify(e.message||'شروع بازی با ربات ممکن نشد');}}
  async function join(code){const clean=String(code||'').trim().toUpperCase();if(!clean)return notify('کد اتاق رو وارد کن');try{await accept(await request('/room/join',{code:clean}));}catch(e){notify(e.message||'ورود به اتاق ممکن نشد');}}
  async function leave(toMenu=true){
    selectedCard=null;stopPoll();const old=room;room=null;
    if(old&&old.code){try{await request('/room/leave',{code:old.code});}catch(_){}}
    if(!dead&&toMenu)renderMenu();
  }
  async function move(payload){
    if(!room||dead||busy)return;
    busy=true;haptic('light');
    try{const next=await request('/room/move',{code:room.code,v:room.v,move:payload});if(next&&next.code){await applyRoom(next);}}
    catch(e){notify(e.message||'این حرکت انجام نشد');}
    finally{busy=false;if(!dead&&room)render();schedulePoll();}
  }
  async function fillBots(){
    if(!room||dead)return;
    try{const next=await request('/room/fill',{code:room.code,v:room.v});if(next&&next.code){await applyRoom(next);}}
    catch(e){notify(e.message||'تکمیل صندلی‌ها با ربات انجام نشد');}
  }
  function invite(){
    if(!room)return;
    const appUrl='https://t.me/Gamitor_bot?startapp='+encodeURIComponent(room.code);
    const share='https://t.me/share/url?url='+encodeURIComponent(appUrl)+'&text='+encodeURIComponent('بیا چهار نفره حکم بازی کنیم! ♠️');
    const tg=doc.defaultView&&doc.defaultView.Telegram&&doc.defaultView.Telegram.WebApp;
    if(tg&&typeof tg.openTelegramLink==='function')tg.openTelegramLink(share);
    else if(doc.defaultView&&typeof doc.defaultView.open==='function')doc.defaultView.open(share,'_blank');
    else notify('کد اتاق: '+room.code);
  }
  function renderMenu(){
    stopPoll();room=null;gameLayout=gameTop=gameTable=gameHandWrap=gameFooter=null;shell.replaceChildren();
    const head=node('header','hk-head');
    head.append(node('div','hk-kicker','GAMITOR • CARD TABLE'));
    head.append(node('h2','hk-title','حکم چهار نفره'));
    head.append(node('p','hk-sub','چهار بازیکن، دو تیم؛ تو و نفر سوم در برابر نفر دوم و چهارم.'));
    shell.append(head);
    const choices=[
      {icon:'🎲',title:'حریف تصادفی',description:'ورود به صف چهار نفره آنلاین',onClick:()=>{haptic();quick();}},
      {icon:'👥',title:'بازی با دوستان',description:'ساخت اتاق و ارسال کد دعوت',onClick:()=>{haptic();create();}},
      {icon:'🤖',title:'تمرین با ربات',description:'تو در برابر سه ربات',onClick:()=>{haptic();bots();}}
    ];
    const shared=globalThis.GamitorCore&&globalThis.GamitorCore.GameStartMenu;
    if(shared)shell.append(shared.create(doc,{title:'روش بازی رو انتخاب کن',choices}).element);
    else{
      const fallback=node('div','hk-choices');
      choices.forEach(choice=>fallback.append(button(choice.icon+' '+choice.title+' — '+choice.description,choice.onClick,'hk-btn')));
      shell.append(fallback);
    }
    const joinBox=node('form','hk-join');
    const input=node('input','hk-code');input.placeholder='کد اتاق دوستت';input.maxLength=7;input.autocomplete='off';input.dir='ltr';
    const joinBtn=button('ورود به اتاق',()=>join(input.value),'hk-btn hk-primary');
    joinBox.addEventListener('submit',e=>{e.preventDefault();join(input.value);});
    joinBox.append(input,joinBtn);shell.append(joinBox);
    shell.append(node('p','hk-footnote','قانون بازی: باید از خال شروع‌شده پیروی کنی؛ اگر آن خال را نداشته باشی، می‌توانی هر کارتی بیندازی.'));
  }
  function renderWaiting(){
    gameLayout=gameTop=gameTable=gameHandWrap=gameFooter=null;shell.replaceChildren();
    const panel=node('div','hk-wait');
    panel.append(node('div','hk-wait-icon','♠️'),node('h2','hk-title',room.code[0]==='Q'?'در حال پیدا کردن بازیکن‌ها':'اتاق حکم آماده است'));
    panel.append(node('div','hk-room-code',room.code));
    panel.append(node('p','hk-sub',`بازیکنان حاضر: ${(room.players||[]).length} از 4`));
    const seats=node('div','hk-wait-seats');
    for(let i=0;i<4;i++){const p=node('div','hk-wait-seat');p.append(node('b','',room.players?.[i]||'در انتظار بازیکن'));p.append(node('small','',room.players?.[i]?(i%2===0?'تیم شما / A':'تیم B'):'صندلی خالی'));seats.append(p);}
    panel.append(seats);
    panel.append(button('دعوت دوستان',invite,'hk-btn hk-primary'));
    if(room.code[0]!=='Q'&&room.you===0)panel.append(button('تکمیل صندلی‌های خالی با ربات',fillBots,'hk-btn'));
    panel.append(button('لغو و خروج',()=>leave(true),'hk-btn hk-quiet'));
    shell.append(panel);
  }
  function renderGame(){
    const s=displayState||room.state, me=Number(room.you)||0, names=room.players||['بازیکن ۱','بازیکن ۲','بازیکن ۳','بازیکن ۴'];
    const turn=Number(s.turn), team=me%2, mine=turn===me, finished=s.phase==='over'||s.w!==null;
    // Build the game layout once. In particular, never detach/reinsert the hand
    // wrapper during polling/animation frames; that restarts CSS effects on cards.
    if(!gameLayout){
      gameLayout=node('div','hk-game-layout');
      gameTop=node('div','hk-topline');
      gameTable=node('div','hk-table');
      gameHandWrap=node('div','hk-hand-wrap');
      gameFooter=node('div','hk-footer');
      gameLayout.append(gameTop,gameTable,gameHandWrap,gameFooter);
      shell.replaceChildren(gameLayout);
    }
    gameTop.replaceChildren();gameTable.replaceChildren();gameFooter.replaceChildren();
    const top=gameTop;
    const score=node('div','hk-score');
    score.append(node('span','hk-score-label','تیم تو'),node('strong','',String(s.score?.[team]??0)),node('i','','—'),node('span','hk-score-label','حریف'),node('strong','',String(s.score?.[1-team]??0)));
    const isMyAction=s.phase==='trump'?Number(s.hakem)===me:(s.phase==='play'&&mine);
    const turnText=finished?'بازی تمام شد':s.phase==='trump'?(isMyAction?'نوبت توئه؛ حکم رو انتخاب کن':'نوبت حاکم برای انتخاب حکم'):mine?'نوبت توئه؛ کارت بازی کن':`نوبت ${names[turn]||'بازیکن'} است`;
    const turnBadge=node('div','hk-turn-badge'+(isMyAction?' is-mine':''),turnText);
    top.append(score,turnBadge,node('div','hk-round','دور '+(s.round||1)+' · تا ۷ امتیاز'));
    const table=gameTable;
    const trumpLabel=s.trump==null?'حکم مشخص نشده':`حکم: ${SUITS[s.trump].symbol} ${SUITS[s.trump].name}`;
    table.append(node('div','hk-trump',trumpLabel));
    const seats=[];
    for(let rel=0;rel<4;rel++){
      const seat=(me+rel)%4, isMe=seat===me, partner=seat%2===team;
      const el=node('div','hk-seat hk-seat-'+rel+(isMe?' is-me':'')+(turn===seat?' is-turn':''));
      el.append(node('span','hk-seat-name',(isMe?'تو':(names[seat]||('بازیکن '+(seat+1))))+(seat===s.hakem?' 👑':'')));
      el.append(node('small','hk-seat-meta',partner?'هم‌تیمی':'حریف'));
      el.append(node('span','hk-card-count',`${s.counts?.[seat]??0} کارت`));
      seats.push(el);table.append(el);
    }
    const center=node('div','hk-center');
    // Only show cards in the active trick. The backend's `last` is historical
    // and remains populated after collection; rendering it here made old cards
    // look as if they were still on the table.
    const current=Array.isArray(s.trick)?s.trick:[];
    const trickGrid=node('div','hk-trick'+(current.length===4?' is-complete':'')+(collectWinner!==null?' is-collecting':''));
    for(const rel of [2,3,0,1]){
      const seat=(me+rel)%4, played=current.find(x=>Number(x.seat)===seat);
      const slot=node('div','hk-trick-slot');
      if(played){
        const cardCode=Number(played.c);
        const card=makeCard(cardCode,'hk-table-card');
        const animationKey=`${Number(s.round)||1}:${seat}:${cardCode}`;
        if(shownTableCards.has(animationKey)) card.style.animation='none';
        else shownTableCards.add(animationKey);
        if(collectWinner!==null){
          const relativeWinner=(Number(collectWinner)-me+4)%4;
          // Relative seats: user lower-right, right opponent, partner top, left opponent.
          const targets={0:[.86,.84],1:[.86,.50],2:[.50,.16],3:[.14,.50]};
          const target=targets[relativeWinner]||targets[2];
          card.style.setProperty('--hk-collect-x',`${Math.round((target[0]-.5)*(table.clientWidth||320))}px`);
          card.style.setProperty('--hk-collect-y',`${Math.round((target[1]-.5)*(table.clientHeight||300))}px`);
          card.classList.add('hk-collect-card');
        }
        slot.append(card);
      }
      else slot.append(node('span','hk-empty-card','·'));
      trickGrid.append(slot);
    }
    center.append(trickGrid);
    if(current.length===4)center.append(node('div','hk-trick-note',collectWinner!==null?`دست برای ${names[Number(collectWinner)]||'برنده'} جمع می‌شود`:'دست کامل شد'));
    if(s.res && s.phase==='trump')center.append(node('div','hk-round-result',`${s.res.kot?'کُت! ':'دست تمام شد · '}${s.res.points||1} امتیاز برای ${s.res.team===team?'تیم تو':'حریف'}`));
    table.append(center);
    const action=node('div','hk-action');
    if(finished){
      action.append(node('div','hk-result-banner',s.w===1?'🎉 تیم تو برنده شد!':'این بازی به پایان رسید'));
    }else if(s.phase==='trump'){
      action.append(node('div','hk-howto','شروع بازی: حاکم ۵ کارت اول را می‌بیند، حکم را انتخاب می‌کند و بعد بازی به نوبت ادامه پیدا می‌کند.'));
      if(Number(s.hakem)===me){
        action.append(node('div','hk-action-title','نوبت توئه؛ حاکمی 👑 خال حکم رو انتخاب کن'));
        const suits=node('div','hk-suit-choices');
        SUITS.forEach((suit,index)=>{const b=button(`${suit.symbol} ${suit.name}`,()=>move({trump:index}),'hk-suit'+(suit.red?' red':''));suits.append(b);});
        action.append(suits);
      }else action.append(node('div','hk-wait-turn',`نوبت ${(names[Number(s.hakem)]||'حاکم')} است؛ منتظر انتخاب حکم هستیم…`));
    }else{
      if((Number(s.tricks?.[0]||0)+Number(s.tricks?.[1]||0))===0&&(!Array.isArray(s.trick)||s.trick.length===0)){
        const chosen=SUITS[Number(s.trump)];
        if(chosen)action.append(node('div','hk-howto',`حاکم ${names[Number(s.hakem)]||'بازیکن'} حکم ${chosen.symbol} ${chosen.name} رو انتخاب کرد.`));
      }
      action.append(node('div','hk-action-title',mine?'نوبت توئه؛ کارتت رو انتخاب کن':`نوبت ${(names[turn]||'بازیکن')} است`));
    }
    table.append(action);
    const handBox=gameHandWrap;
    let handTitle=handBox.querySelector('.hk-hand-title');
    if(!handTitle){handTitle=node('div','hk-hand-title');handBox.append(handTitle);}
    handTitle.textContent=s.phase==='trump'?(Number(s.hakem)===me?'۵ کارت اول تو':'۵ کارت حاکم'):'دست تو';
    let hand=handBox.querySelector('.hk-hand');
    if(!hand){
      hand=node('div','hk-hand');
      hand.addEventListener('click',event=>{
        if(event.target===hand&&selectedCard!==null){selectedCard=null;render();}
      });
      handBox.append(hand);
    }
    const handCards=(Array.isArray(s.hand)?s.hand:[]).map(Number).filter(Number.isInteger);
    const trickCards=(Array.isArray(s.trick)?s.trick:[]).map(x=>({...x,c:Number(x.c)}));
    const legal=s.phase==='play'&&mine?legalCards(handCards,trickCards):[];
    if(selectedCard!==null&&(!handCards.includes(selectedCard)||!legal.includes(selectedCard)||!mine||s.phase!=='play'))selectedCard=null;
    const orderedHand=sortHand(handCards);
    if(s.phase==='trump'&&Number(s.hakem)!==me){
      // The hakem's first five cards are private; show card backs while the
      // bot examines them and selects the trump suit.
      hand.replaceChildren();
      for(let i=0;i<5;i++)hand.append(node('div','hk-card-back','🂠'));
    }else{
      const existing=new Map([...hand.querySelectorAll('.pc.hc')].map(el=>[Number(el.dataset.card),el]));
      orderedHand.forEach((card,index)=>{
        const allowed=legal.includes(card);
        let b=existing.get(card);
        if(!b){
          b=makeCard(card,'','button');
          b.dataset.card=String(card);
          b.addEventListener('click',()=>{
            if(b.disabled||busy)return;
            const tapped=Number(b.dataset.card);
            if(selectedCard===tapped){
              selectedCard=null;
              move({c:tapped});
            }else{
              selectedCard=tapped;
              render();
            }
          });
        }
        b.className='pc hc'+(SUITS[suitOf(card)].red?' r':'')+(allowed?' ok':'')+(mine&&s.phase==='play'&&!allowed?' no':'')+(selectedCard===card?' is-selected':'');
        const fanOffset=index-(orderedHand.length-1)/2;
        const fanMaxAngle=Math.min(27,Math.max(10,orderedHand.length*2.1));
        const fanAngle=orderedHand.length>1?fanOffset*fanMaxAngle/(orderedHand.length-1):0;
        b.style.setProperty('--fan-angle',fanAngle.toFixed(2)+'deg');
        b.style.setProperty('--fan-lift',(Math.pow(Math.abs(fanOffset),1.25)*1.8).toFixed(1)+'px');
        b.disabled=!(mine&&s.phase==='play'&&allowed)||busy;
        const at=hand.children[index];
        if(at!==b)hand.insertBefore(b,at||null);
      });
      while(hand.children.length>orderedHand.length)hand.lastElementChild.remove();
    }
    const footer=gameFooter;
    footer.append(node('span','',`برد دست‌ها: ${s.tricks?.[team]||0} - ${s.tricks?.[1-team]||0}`));
    footer.append(button('خروج از میز',()=>leave(true),'hk-btn hk-quiet'));
    if(finished) footer.append(button('بازگشت به منو',()=>leave(true),'hk-btn hk-primary'));
  }
  function winnerOfTrick(trick,trump){
    if(!Array.isArray(trick)||!trick.length)return -1;
    const lead=suitOf(Number(trick[0].c));
    const power=item=>{const suit=suitOf(Number(item.c));return suit===trump?100+rankOf(Number(item.c)):suit===lead?rankOf(Number(item.c)):0;};
    let best=trick[0];
    for(const item of trick.slice(1))if(power(item)>power(best))best=item;
    return Number(best.seat);
  }
  function legalCards(hand,trick){
    if(!trick||!trick.length)return hand||[];
    const lead=suitOf(trick[0].c),following=(hand||[]).filter(card=>suitOf(card)===lead);
    return following.length?following:(hand||[]);
  }
  // Standard French-suited playing-card face: mirrored corner indices,
  // conventional pip layouts, and original classic double-ended court art.
  function makeCard(card,cls='',tag='div'){
    const suit=SUITS[suitOf(card)], rank=rankOf(card), label=RANKS[rank]||String(rank);
    const el=node(tag,'pc'+(suit.red?' r':'')+(cls?' '+cls:''));
    el.setAttribute('aria-label',cardText(card));
    if(tag==='button')el.type='button';
    el.dataset.card=String(card);
    const corner=(extra='')=>{
      const c=node('span','pc-index'+(extra?' '+extra:''));
      c.append(node('b','pc-index-rank',label),node('i','pc-index-suit',suit.symbol));
      return c;
    };
    el.append(corner('pc-index-tl'));
    const face=node('span','pc-face');
    if(rank===14){
      face.append(node('span','pc-ace-pip',suit.symbol));
    }else if(rank>=11){
      const court=node('span','pc-court pc-court-'+label.toLowerCase());
      court.append(node('span','pc-court-frame'),node('span','pc-court-crown'),node('span','pc-court-head'),node('span','pc-court-body'),node('span','pc-court-scepter'),node('span','pc-court-center',suit.symbol));
      face.append(court);
    }else{
      const points=PIP_LAYOUTS[rank]||[];
      for(const [x,y] of points){
        const pip=node('span','pc-pip',suit.symbol);
        pip.style.left=x+'%'; pip.style.top=y+'%';
        if(y>50) pip.classList.add('is-lower');
        face.append(pip);
      }
    }
    el.append(face,corner('pc-index-br'));
    return el;
  }
  function render(){
    if(dead)return;
    if(!room){renderMenu();return;}
    if(room.status==='waiting'||!room.state){renderWaiting();return;}
    renderGame();
  }
  if(room){render();schedulePoll();}else renderMenu();
  const unmount=async()=>{if(dead)return;dead=true;stopPoll();const old=room;room=null;if(old?.code){try{await request('/room/leave',{code:old.code});}catch(_){}}shell.replaceChildren();};
  context.cleanup.add(()=>{dead=true;stopPoll();});
  return {unmount,destroy:unmount};
}

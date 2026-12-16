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
const sortHand = cards => cards.slice().sort((a,b)=>suitOf(a)-suitOf(b)||rankOf(b)-rankOf(a));
const esc = value => String(value ?? '').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));

export async function mount(context, container) {
  if (!container || typeof container.replaceChildren!=='function') throw new TypeError('[Hokm] Invalid mount container');
  const {services,effects,timers}=context;
  const doc=container.ownerDocument || document;
  let room=context.room || null, dead=false, busy=false, pollId=null, displayState=null, lastRenderedState=null;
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
    if(dead||!room||busy)return schedulePoll();
    busy=true;const current=room;
    try{
      const next=await request('/room/state',{code:current.code,v:current.v});
      if(!dead&&room&&room.code===current.code&&next&&!next.same&&!next.error){await applyRoom(next);}
    }catch(_){}
    finally{busy=false;schedulePoll();}
  }
  async function applyRoom(next){
    if(!next||!next.code)return;
    room=next;displayState=null;
    const frames=Array.isArray(next.frames)&&next.frames.length>1?next.frames:null;
    if(frames){
      busy=true;
      for(const frame of frames){
        if(dead)return;
        displayState=frame.s;
        render();
        await new Promise(resolve=>timers.setTimeout(resolve,Math.max(420,Number(frame.h)||0)));
      }
      displayState=null;busy=false;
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
    stopPoll();const old=room;room=null;
    if(old&&old.code){try{await request('/room/leave',{code:old.code});}catch(_){}}
    if(!dead&&toMenu)renderMenu();
  }
  async function move(payload){
    if(!room||dead||busy)return;
    busy=true;haptic('light');
    try{const next=await request('/room/move',{code:room.code,v:room.v,move:payload});if(next&&next.code){await applyRoom(next);}}
    catch(e){notify(e.message||'این حرکت انجام نشد');}
    finally{busy=false;schedulePoll();}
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
    stopPoll();room=null;lastRenderedState=null;shell.replaceChildren();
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
    shell.replaceChildren();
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
  // Visual restoration: preserve card positions between renders so cards fly rather than pop.
  function visualSnapshot(){
    const hand=new Map(), table=[];
    shell.querySelectorAll('.hk-card[data-card]').forEach(el=>{
      const card=el.dataset.card, rect=el.getBoundingClientRect();
      if(!rect.width||!rect.height)return;
      if(el.classList.contains('hk-table-card')) table.push({card,el:el.cloneNode(true),rect:{left:rect.left,top:rect.top,width:rect.width,height:rect.height}});
      else hand.set(card,{left:rect.left,top:rect.top,width:rect.width,height:rect.height});
    });
    const deck=shell.querySelector('.hk-table')?.getBoundingClientRect();
    return {hand,table,deck:deck?{left:deck.left+deck.width/2,top:deck.top+deck.height/2}:null};
  }
  function flyElement(el,from,opts={}){
    if(!el||!from||!el.animate||doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches)return;
    const r=el.getBoundingClientRect(); if(!r.width||!r.height)return;
    const dx=from.left+from.width/2-(r.left+r.width/2),dy=from.top+from.height/2-(r.top+r.height/2);
    el.animate([
      {transform:`translate(${dx}px,${dy}px) scale(${opts.scale||.68}) rotate(${opts.rotate||-9}deg)`,opacity:.35},
      {transform:'translate(0,0) scale(1) rotate(0)',opacity:1}
    ],{duration:opts.duration||470,delay:opts.delay||0,easing:'cubic-bezier(.2,.8,.25,1)',fill:'both'});
  }
  function animateVisual(before,s){
    if(!before)return;
    const tableNow=[...shell.querySelectorAll('.hk-table-card[data-card]')];
    tableNow.forEach((el,i)=>{
      const from=before.hand.get(el.dataset.card);
      if(from)flyElement(el,from,{duration:430,rotate:i%2?8:-8});
    });
    const handNow=[...shell.querySelectorAll('.hk-hand .hk-card[data-card]')];
    handNow.forEach((el,i)=>{
      if(!before.hand.has(el.dataset.card)&&!before.table.some(x=>x.card===el.dataset.card)&&before.deck)
        flyElement(el,{left:before.deck.left-8,top:before.deck.top-10,width:16,height:20},{duration:520,delay:i*24,rotate:i%2?7:-7,scale:.52});
    });
    const old=lastRenderedState;
    if(old&&old.trick?.length===4&&(!s.trick||s.trick.length===0)&&s.last?.w!==undefined){
      const target=s.last.w, seat=shell.querySelector(`.hk-seat[data-seat="${target}"]`), dest=seat?.getBoundingClientRect();
      if(dest&&!doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches){
        before.table.forEach((g,i)=>{
          const ghost=g.el, r=g.rect;
          ghost.style.cssText+=`;position:fixed;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;margin:0;z-index:80;pointer-events:none`;
          doc.body.append(ghost);
          const dx=dest.left+dest.width/2-(r.left+r.width/2),dy=dest.top+dest.height/2-(r.top+r.height/2);
          if(ghost.animate){const a=ghost.animate([{transform:'none',opacity:1},{transform:`translate(${dx}px,${dy}px) scale(.38) rotate(${i%2?12:-12}deg)`,opacity:0}],{duration:680,delay:i*55,easing:'cubic-bezier(.5,0,.8,.4)',fill:'forwards'});a.onfinish=()=>ghost.remove();}else ghost.remove();
        });
      }
    }
    lastRenderedState=s;
  }
  // Patch existing nodes instead of replacing the whole game tree on every move/poll.
  // This keeps the table/hand mounted, prevents the page-flash effect, and preserves focus.
  function nodeKey(el){return el.nodeType===1?(el.dataset.card?`card:${el.dataset.card}`:el.dataset.seat?`seat:${el.dataset.seat}`:null):null;}
  function patchNode(oldNode,newNode){
    if(oldNode.nodeType!==newNode.nodeType||oldNode.nodeName!==newNode.nodeName){oldNode.replaceWith(newNode);return newNode;}
    if(oldNode.nodeType===3){if(oldNode.nodeValue!==newNode.nodeValue)oldNode.nodeValue=newNode.nodeValue;return oldNode;}
    for(const a of [...oldNode.attributes])if(!newNode.hasAttribute(a.name))oldNode.removeAttribute(a.name);
    for(const a of [...newNode.attributes])if(oldNode.getAttribute(a.name)!==a.value)oldNode.setAttribute(a.name,a.value);
    if(oldNode instanceof (doc.defaultView?.HTMLButtonElement||Object)){if('disabled'in oldNode)oldNode.disabled=!!newNode.disabled;}
    patchChildren(oldNode,newNode);
    return oldNode;
  }
  function patchChildren(parent,template){
    const old=[...parent.childNodes], fresh=[...template.childNodes], keyed=new Map();
    old.forEach(el=>{const k=nodeKey(el);if(k)keyed.set(k,el);});
    const used=new Set();
    fresh.forEach((candidate,index)=>{
      const key=nodeKey(candidate);let match=key?keyed.get(key):old[index];
      if(match&&(!key&&nodeKey(match))||match&&used.has(match))match=null;
      if(match&&match.nodeName!==candidate.nodeName)match=null;
      if(match){used.add(match);const patched=patchNode(match,candidate);if(parent.childNodes[index]!==patched)parent.insertBefore(patched,parent.childNodes[index]||null);}
      else parent.insertBefore(candidate,parent.childNodes[index]||null);
    });
    while(parent.childNodes.length>fresh.length)parent.removeChild(parent.lastChild);
  }
  function renderGame(){
    const before=visualSnapshot();
    const s=displayState||room.state, me=Number(room.you)||0, names=room.players||['بازیکن ۱','بازیکن ۲','بازیکن ۳','بازیکن ۴'];
    const team=me%2, mine=Number(s.turn)===me, finished=s.phase==='over'||s.w!==null;
    const view=doc.createDocumentFragment();
    const top=node('div','hk-topline');
    const score=node('div','hk-score');
    score.append(node('span','hk-score-label','تیم تو'),node('strong','',String(s.score?.[team]??0)),node('i','','—'),node('span','hk-score-label','حریف'),node('strong','',String(s.score?.[1-team]??0)));
    top.append(score,node('div','hk-round','دور '+(s.round||1)+' · تا ۷ امتیاز'));
    view.append(top);
    const table=node('div','hk-table');
    const trumpLabel=s.trump==null?'حکم مشخص نشده':`حکم: ${SUITS[s.trump].symbol} ${SUITS[s.trump].name}`;
    table.append(node('div','hk-trump',trumpLabel));
    const seats=[];
    for(let rel=0;rel<4;rel++){
      const seat=(me+rel)%4, isMe=seat===me, partner=seat%2===team;
      const el=node('div','hk-seat hk-seat-'+rel+(isMe?' is-me':'')+(s.turn===seat?' is-turn':''));el.dataset.seat=String(seat);
      el.append(node('span','hk-seat-name',(isMe?'تو':(names[seat]||('بازیکن '+(seat+1))))+(seat===s.hakem?' 👑':'')));
      el.append(node('small','hk-seat-meta',partner?'هم‌تیمی':'حریف'));
      el.append(node('span','hk-card-count',`${s.counts?.[seat]??0} کارت`));
      seats.push(el);table.append(el);
    }
    const center=node('div','hk-center');
    // Normalize trick data defensively: keep table cards visible across API/state variants.
    const current=Array.isArray(s.trick)?s.trick:[];
    const lastCards=Array.isArray(s.last?.cards)?s.last.cards:[];
    const shown=current.length?current:lastCards;
    const stale=!current.length&&shown.length>0;
    const trickGrid=node('div','hk-trick'+(stale?' is-last':''));
    for(const rel of [2,3,0,1]){
      const seat=(me+rel)%4;
      const played=shown.find(x=>Number(x?.seat ?? x?.player ?? x?.p)===seat);
      const slot=node('div','hk-trick-slot');
      const playedCard=played?.c ?? played?.card ?? played?.value;
      if(played && Number.isInteger(Number(playedCard))){
        const card=makeCard(Number(playedCard),'hk-card hk-table-card'+(stale?' muted':''));
        slot.append(card);
      }else slot.append(node('span','hk-empty-card','·'));
      trickGrid.append(slot);
    }
    center.append(trickGrid);
    if(current.length===4&&s.last)center.append(node('div','hk-trick-note','دست کامل شد'));
    if(s.res)center.append(node('div','hk-round-result',`${s.res.kot?'کُت! ':'دست تمام شد · '}${s.res.points||1} امتیاز برای ${s.res.team===team?'تیم تو':'حریف'}`));
    table.append(center);
    const action=node('div','hk-action');
    if(finished){
      action.append(node('div','hk-result-banner',s.w===1?'🎉 تیم تو برنده شد!':'این بازی به پایان رسید'));
    }else if(s.phase==='trump'){
      if(s.hakem===me){
        action.append(node('div','hk-action-title','تو حاکمی؛ خال حکم رو انتخاب کن'));
        const suits=node('div','hk-suit-choices');
        SUITS.forEach((suit,index)=>{const b=button(`${suit.symbol} ${suit.name}`,()=>move({trump:index}),'hk-suit'+(suit.red?' red':''));suits.append(b);});
        action.append(suits);
      }else action.append(node('div','hk-wait-turn',`منتظر انتخاب حکم توسط ${(names[s.hakem]||'حاکم')} هستیم…`));
    }else{
      action.append(node('div','hk-action-title',mine?'نوبت توئه؛ کارتت رو انتخاب کن':`نوبت ${(names[s.turn]||'بازیکن')} است`));
    }
    table.append(action);
    view.append(table);
    const handWrap=node('div','hk-hand-wrap');
    handWrap.append(node('div','hk-hand-title',s.phase==='trump'?'۵ کارت اول تو':'دست تو'));
    const hand=node('div','hk-hand');
    const normalizedHand=(s.hand||[]).map(Number).filter(Number.isInteger);
    const normalizedTrick=(Array.isArray(s.trick)?s.trick:[]).map(x=>({...x,c:Number(x.c)}));
    const legal=s.phase==='play'&&mine?legalCards(normalizedHand,normalizedTrick):[];
    const handCards=sortHand(normalizedHand);
    hand.style.gridTemplateColumns=`repeat(${Math.max(1,handCards.length)},minmax(0,1fr))`;
    handCards.forEach(card=>{
      const allowed=legal.includes(card), b=makeCard(card,'hk-card'+(allowed?' legal':'')+(mine&&s.phase==='play'&&!allowed?' disabled':''),'button');
      b.disabled=!(mine&&s.phase==='play'&&allowed)||busy;
      if(!b.disabled)b.addEventListener('click',()=>move({c:card}));
      hand.append(b);
    });
    handWrap.append(hand);view.append(handWrap);
    const footer=node('div','hk-footer');
    footer.append(node('span','',`برد دست‌ها: ${s.tricks?.[team]||0} - ${s.tricks?.[1-team]||0}`));
    footer.append(button('خروج از میز',()=>leave(true),'hk-btn hk-quiet'));
    view.append(footer);
    if(finished) view.append(button('بازگشت به منو',()=>leave(true),'hk-btn hk-primary'));
    patchChildren(shell,view);
    animateVisual(before,s);
  }
  function legalCards(hand,trick){
    if(!trick||!trick.length)return hand||[];
    const lead=suitOf(trick[0].c),following=(hand||[]).filter(card=>suitOf(card)===lead);
    return following.length?following:(hand||[]);
  }
  function makeCard(card,cls,tag='div'){
    const suit=SUITS[suitOf(card)],el=node(tag,cls+(suit.red?' red':''));el.dataset.card=String(card);el.setAttribute('aria-label',cardText(card));if(tag==='button')el.type='button';
    el.append(node('strong','hk-rank',RANKS[rankOf(card)]||String(rankOf(card))));
    el.append(node('span','hk-suit-symbol',suit.symbol));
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

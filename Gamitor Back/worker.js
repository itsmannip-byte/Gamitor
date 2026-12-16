import { XoGame } from './games/xo.js';
import { guessGame } from './games/guess.js';
import { blackjackGame } from './games/blackjack.js';
import { createHokmGame } from './games/hokm/index.js';
import { createHokm2Game } from './games/hokm2/index.js';
import { hSuit, hRank, hWinner, hLegal } from './games/card-utils.js';
// بک‌اند گیمیتور — Cloudflare Worker + D1
// مقدار هر بازی: true یعنی عدد کمتر بهتره، false یعنی عدد بیشتر بهتره
const GAMES = { xo: false, mem: true, snake: false, tap: false, g2048: false, rps: false, guess: true, bj: false, nard: false, hokm: false, hokm2: false };

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type'
};
const json = (d, s = 200) =>
  new Response(JSON.stringify(d), { status: s, headers: { 'Content-Type': 'application/json', ...CORS } });

// ضبط فریم‌ها برای انیمیشن: هر مرحله‌ی مهم بازی یه عکس از وضعیت ذخیره می‌کنه تا برنامه حرکت‌ها رو یکی‌یکی و با مکث نشون بده
let REC = null;
function snap(st, hold) {
  if (!REC) return;
  REC.push({s: JSON.parse(JSON.stringify(st, (k, v) => k === '_f' ? undefined : v)), h: hold || 0});
}
function takeFrames() {
  const out = [];
  for (const f of REC || []) {
    const last = out[out.length - 1];
    if (last && JSON.stringify(last.s) === JSON.stringify(f.s)) last.h = Math.max(last.h, f.h);
    else out.push(f);
  }
  REC = null;
  return out.slice(-30);
}

async function hmac(key, data) {
  const raw = typeof key === 'string' ? new TextEncoder().encode(key) : key;
  const k = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(data)));
}
const hex = u8 => [...u8].map(b => b.toString(16).padStart(2, '0')).join('');

// بررسی می‌کنه اطلاعات کاربر واقعاً از طرف تلگرام اومده
async function verify(initData, token) {
  const p = new URLSearchParams(initData);
  const hash = p.get('hash');
  if (!hash) return null;
  p.delete('hash');
  const check = [...p.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => k + '=' + v)
    .join('\n');
  const secret = await hmac('WebAppData', token);
  if (hex(await hmac(secret, check)) !== hash) return null;
  if (Date.now() / 1000 - Number(p.get('auth_date') || 0) > 86400) return null;
  try { return JSON.parse(p.get('user')); } catch (e) { return null; }
}


/* ---------- اتاق‌های چندنفره ---------- */
// موتور تخته نرد (همون که توی برنامه هست)

// خانه‌ها ۰ تا ۲۳. عدد مثبت = مهره‌ی تو (به سمت ۰ می‌ره)، منفی = مهره‌ی ربات (به سمت ۲۳)
function nMoves(st, s, d) {
  const sd = s === 1 ? 0 : 1, res = [], P = st.p;
  const ok = t => P[t] * s > -2;
  if (st.bar[sd] > 0) {
    const t = s === 1 ? 24 - d : d - 1;
    if (ok(t)) res.push({f: 'bar', t, d});
    return res;
  }
  const home = s === 1 ? P.every((v, i) => !(v > 0 && i > 5)) : P.every((v, i) => !(v < 0 && i < 18));
  for (let i = 0; i < 24; i++) {
    if (P[i] * s <= 0) continue;
    const t = i - s * d;
    if (t >= 0 && t < 24) { if (ok(t)) res.push({f: i, t, d}); }
    else if (home) {
      const exact = s === 1 ? t === -1 : t === 24;
      const behind = s === 1 ? P.some((v, j) => v > 0 && j > i) : P.some((v, j) => v < 0 && j < i);
      if (exact || !behind) res.push({f: i, t: 'off', d});
    }
  }
  return res;
}
function nApply(st, s, m) {
  const n = {p: st.p.slice(), bar: st.bar.slice(), off: st.off.slice()}, sd = s === 1 ? 0 : 1;
  if (m.f === 'bar') n.bar[sd]--; else n.p[m.f] -= s;
  if (m.t === 'off') n.off[sd]++;
  else { if (n.p[m.t] === -s) { n.p[m.t] = 0; n.bar[1 - sd]++; } n.p[m.t] += s; }
  return n;
}
// همه‌ی حرکت‌های کامل ممکن با رعایت قانون «تا جایی که می‌شه بازی کن»
function nGen(st, s, dice) {
  const out = [];
  (function go(cur, left, seq) {
    let any = false;
    for (const d of new Set(left)) {
      for (const m of nMoves(cur, s, d)) {
        any = true;
        const rest = left.slice(); rest.splice(rest.indexOf(d), 1);
        go(nApply(cur, s, m), rest, seq.concat([m]));
      }
    }
    if (!any) out.push({m: seq, st: cur});
  })(st, dice, []);
  const mx = Math.max(...out.map(o => o.m.length));
  let r = out.filter(o => o.m.length === mx);
  if (mx === 1 && dice.length === 2 && dice[0] !== dice[1]) {
    const big = Math.max(...dice), b = r.filter(o => o.m[0].d === big);
    if (b.length) r = b;
  }
  return r;
}
function nEval(st) {
  let pb = st.bar[1] * 25, ph = st.bar[0] * 25, sc = 0;
  st.p.forEach((v, i) => {
    if (v < 0) { pb += -v * (24 - i); sc += v === -1 ? -10 : 6; }
    if (v > 0) ph += v * (i + 1);
  });
  return sc + (ph - pb) + 40 * st.bar[0] - 40 * st.bar[1] + 100 * (st.off[1] - st.off[0]);
}
function nStart() {
  const p = Array(24).fill(0);
  p[23] = 2; p[12] = 5; p[7] = 3; p[5] = 5;
  p[0] = -2; p[11] = -5; p[16] = -3; p[18] = -5;
  return {p, bar: [0, 0], off: [0, 0]};
}

const nowS = () => Math.floor(Date.now() / 1000);
// کد اتاق‌های عمومی (حریف تصادفی) با Q شروع می‌شه و کد اتاق‌های دوستانه هیچ‌وقت با Q شروع نمی‌شه
const genCode = pub => {
  const c = Array.from(crypto.getRandomValues(new Uint8Array(6)), b => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');
  return pub ? 'Q' + c.slice(1) : (c[0] === 'Q' ? 'R' + c.slice(1) : c);
};

function nRoll(st) {
  for (let k = 0; k < 50; k++) {
    const x = Math.random() * 6 + 1 | 0, y = Math.random() * 6 + 1 | 0;
    st.dice = x === y ? [x, x, x, x] : [x, y];
    if (nGen(st, st.turn === 0 ? 1 : -1, st.dice)[0].m.length) return;
    st.passed = st.turn; st.turn = 1 - st.turn;
  }
}

// هر بازی: max = تعداد بازیکن، init = شروع، view = چیزی که هر بازیکن می‌بینه، move = اعمال حرکت (متن خطا برمی‌گردونه)
const MP = {
  xo: XoGame,
  nard: {
    max: 2,
    init() {
      const st = Object.assign(nStart(), {turn: Math.random() < .5 ? 0 : 1, dice: [], w: null, passed: null});
      nRoll(st);
      return st;
    },
    // برای بازیکن دوم صفحه برعکس می‌شه تا هر کس مهره‌های خودش رو پایین راست ببینه
    view(st, seat) {
      const fl = seat === 1;
      return {
        p: fl ? st.p.map((_, i) => -st.p[23 - i]) : st.p,
        bar: fl ? [st.bar[1], st.bar[0]] : st.bar,
        off: fl ? [st.off[1], st.off[0]] : st.off,
        mine: st.turn === seat, dice: st.dice, lt: st.lt || 0, lmMine: st.lmSeat === seat,
        lm: (st.lm || []).map(m => ({f: fl && typeof m.f === 'number' ? 23 - m.f : m.f, t: fl && typeof m.t === 'number' ? 23 - m.t : m.t, d: m.d})),
        w: st.w === null ? null : (st.w === seat ? 1 : -1),
        passed: st.passed == null ? null : (st.passed === seat ? 1 : -1)
      };
    },
    move(st, seat, m) {
      if (st.w !== null) return 'بازی تموم شده';
      if (st.turn !== seat) return 'نوبت تو نیست';
      const s = seat === 0 ? 1 : -1, fl = seat === 1;
      const ix = x => (typeof x === 'number' && fl) ? 23 - x : x;
      const mv = {f: ix(m.f), t: ix(m.t), d: m.d};
      const ok = nGen(st, s, st.dice).some(o => o.m[0] && o.m[0].f === mv.f && o.m[0].t === mv.t && o.m[0].d === mv.d);
      if (!ok) return 'این حرکت مجاز نیست';
      const n = nApply(st, s, mv);
      st.p = n.p; st.bar = n.bar; st.off = n.off;
      st.dice.splice(st.dice.indexOf(mv.d), 1);
      st.passed = null;
      if (st.lmSeat !== seat) { st.lm = []; st.lmSeat = seat; st.lt = (st.lt || 0) + 1; }
      st.lm.push({f: mv.f, t: mv.t, d: mv.d});
      if (st.off[seat] === 15) { st.w = seat; return; }
      if (!st.dice.length || !nGen(st, s, st.dice)[0].m.length) { st.turn = 1 - st.turn; nRoll(st); }
    }
  }
};

/* ---------- حکم چهار نفره: موتور مستقل ---------- */
MP.hokm = createHokmGame((state, hold) => snap(state, hold));
MP.hokm2 = createHokm2Game((state, hold) => snap(state, hold));

/* ---------- شلم چهار نفره: دو تیم، مزایده، چهار کارت وسط و حکم ---------- */
const SH_TARGET = 500;
function shDeal(st) {
  const d = Array.from({length:52}, (_,i)=>i);
  for (let i=51;i>0;i--) { const j=Math.random()*(i+1)|0; [d[i],d[j]]=[d[j],d[i]]; }
  st.hands=[0,1,2,3].map(k=>d.slice(k*12,k*12+12));
  st.kitty=d.slice(48); st.phase='auction'; st.turn=(st.dealer+1)%4;
  st.highBid=95; st.highSeat=-1; st.passes=0; st.trump=null;
  st.trick=[]; st.last=null; st.tricks=[0,0]; st.points=[0,0];
}
function shCardPoints(c) { const r=hRank(c); return r===14||r===10?10:r===5?5:0; }
function shPlay(st,seat,c) {
  st.hands[seat]=st.hands[seat].filter(x=>x!==c); st.trick.push({seat,c});
  if(st.trick.length<4){st.turn=(seat+1)%4;return;}
  // مثل حکم، هر چهار کارت روی میز می‌مانند تا فریم کامل دیده و انیمیشن جمع‌شدن اجرا شود.
  st.turn=-1; snap(st,1300);
  const win=hWinner(st.trick,st.trump), cardPts=st.trick.reduce((a,x)=>a+shCardPoints(x.c),0);
  st.points[win%2]+=cardPts+5; st.tricks[win%2]++; st.last={cards:st.trick,w:win,pts:cardPts+5};
  st.trick=[]; st.turn=win;
  if(st.hands.every(h=>h.length===0)){
    const bidderTeam=st.highSeat%2, made=st.points[bidderTeam]>=st.highBid;
    st.score[bidderTeam]+=made?st.points[bidderTeam]:-st.highBid;
    st.score[1-bidderTeam]+=st.points[1-bidderTeam];
    st.res={team:bidderTeam,bid:st.highBid,made,points:st.points.slice()};
    if(st.score[0]>=SH_TARGET||st.score[1]>=SH_TARGET){if(st.score[0]!==st.score[1]){st.w=st.score[0]>st.score[1]?0:1;st.phase='over';return;}}
    st.round++; st.dealer=(st.dealer+1)%4; shDeal(st); return;
  }
  st.turn=win;
}
function shBot(st) {
  const seat=st.turn, hand=st.hands[seat];
  if(st.phase==='auction'){
    const strength=hand.reduce((n,c)=>n+(hRank(c)>=14?2:hRank(c)>=12?1:0),0);
    const bid=st.highBid<100?100:st.highBid+5;
    return (strength>=6 && bid<=Math.min(160,100+Math.floor(strength/2)*5))?{bid}:{pass:true};
  }
  if(st.phase==='discard'){
    const sorted=hand.slice().sort((a,b)=>shCardPoints(a)-shCardPoints(b)||hRank(a)-hRank(b));
    return {discard:sorted.slice(0,4)};
  }
  if(st.phase==='trump'){
    const counts=[0,0,0,0]; hand.forEach(c=>counts[hSuit(c)]++);
    return {trump:counts.indexOf(Math.max(...counts))};
  }
  const legal=hLegal(st,seat), low=a=>a.slice().sort((x,y)=>hRank(x)-hRank(y))[0];
  const dump=a=>{const non=a.filter(c=>hSuit(c)!==st.trump);return low(non.length?non:a);};
  if(!st.trick.length){const aces=legal.filter(c=>hRank(c)===14&&hSuit(c)!==st.trump);return {c:aces.length?aces[0]:dump(legal)};}
  const lead=hSuit(st.trick[0].c), pw=x=>hSuit(x.c)===st.trump?100+hRank(x.c):hSuit(x.c)===lead?hRank(x.c):0;
  let cur=st.trick[0]; for(const x of st.trick)if(pw(x)>pw(cur))cur=x;
  if(cur.seat%2===seat%2)return {c:dump(legal)};
  const wins=legal.filter(c=>pw({c})>pw(cur)).sort((a,b)=>pw({c:a})-pw({c:b}));
  return {c:wins.length?wins[0]:dump(legal)};
}
MP.sholam={max:4,bots:true,
  init(){const st={dealer:Math.random()*4|0,round:1,score:[0,0],w:null,last:null,res:null};shDeal(st);return st;},
  view(st,seat){return {hand:st.hands[seat],counts:st.hands.map(h=>h.length),kittyCount:st.kitty.length,dealer:st.dealer,phase:st.phase,turn:st.turn,highBid:st.highBid,highSeat:st.highSeat,passes:st.passes,trump:st.trump,trick:st.trick,last:st.last,tricks:st.tricks,points:st.points,score:st.score,round:st.round,res:st.res,w:st.w===null?null:(st.w===seat%2?1:-1)};},
  move(st,seat,m){
    if(st.w!==null)return 'بازی تموم شده'; if(st.turn!==seat)return 'نوبت تو نیست';
    if(st.phase==='auction'){
      if(m.pass){st.passes++;if(st.highSeat<0&&st.passes>=4){st.dealer=(st.dealer+1)%4;shDeal(st);return;}if(st.highSeat>=0&&st.passes>=3){st.phase='discard';st.turn=st.highSeat;st.hands[st.highSeat].push(...st.kitty);st.kitty=[];return;}st.turn=(seat+1)%4;return;}
      const bid=Number(m.bid);if(!Number.isInteger(bid)||bid<100||bid>165||bid%5||bid<=st.highBid)return 'پیشنهاد باید بین ۱۰۰ تا ۱۶۵ و مضرب ۵ باشد و از پیشنهاد قبلی بیشتر باشد';
      st.highBid=bid;st.highSeat=seat;st.passes=0;st.turn=(seat+1)%4;return;
    }
    if(st.phase==='discard'){
      const a=Array.isArray(m.discard)?m.discard:[];if(a.length!==4||new Set(a).size!==4||a.some(c=>!st.hands[seat].includes(c)))return 'باید دقیقاً چهار کارت از دستت انتخاب کنی';
      st.hands[seat]=st.hands[seat].filter(c=>!a.includes(c));
      // چهار کارت کنارگذاشته‌شده هم کارت‌امتیازی‌شان به تیم حاکم می‌رسد و یک دست مجازی ۵ امتیازی دارند.
      st.points[seat%2]+=a.reduce((sum,c)=>sum+shCardPoints(c),5);
      st.phase='trump';st.turn=seat;return;
    }
    if(st.phase==='trump'){
      if(!Number.isInteger(m.trump)||m.trump<0||m.trump>3)return 'خال حکم رو انتخاب کن';st.trump=m.trump;st.phase='play';st.turn=st.highSeat;return;
    }
    if(st.phase==='play'){
      if(!st.hands[seat].includes(m.c)||!hLegal(st,seat).includes(m.c))return 'این کارت رو نمی‌تونی بازی کنی';shPlay(st,seat,m.c);return;
    }
    return 'حرکت نامعتبر';
  },
  botMove(st){const m=shBot(st);const e=MP.sholam.move(st,st.turn,m);if(e){if(st.phase==='auction')MP.sholam.move(st,st.turn,{pass:true});else if(st.phase==='discard')MP.sholam.move(st,st.turn,{discard:st.hands[st.turn].slice(0,4)});else if(st.phase==='trump')MP.sholam.move(st,st.turn,{trump:0});else MP.sholam.move(st,st.turn,{c:hLegal(st,st.turn)[0]});}},
  auto(st,players){for(let n=0;n<800&&st.w===null&&players[st.turn]&&players[st.turn].bot;n++){MP.sholam.botMove(st);snap(st);}}
};

/* ---------- سنگ‌کاغذقیچی (اول به ۳ برد) ---------- */
MP.rps = {
  max: 2,
  init: () => ({pick: [null, null], score: [0, 0], round: 1, last: null, w: null}),
  view(st, seat) {
    const o = 1 - seat, l = st.last;
    return {
      mine: st.pick[seat], oppPicked: st.pick[o] !== null, score: [st.score[seat], st.score[o]], round: st.round,
      last: l ? {me: l.p[seat], opp: l.p[o], r: l.r === 0 ? 0 : (l.r - 1 === seat ? 1 : -1)} : null,
      w: st.w === null ? null : (st.w === seat ? 1 : -1)
    };
  },
  move(st, seat, m) {
    if (st.w !== null) return 'بازی تموم شده';
    if (!Number.isInteger(m.p) || m.p < 0 || m.p > 2) return 'انتخاب نامعتبر';
    if (st.pick[seat] !== null) return 'انتخابت رو کردی، منتظر حریف باش';
    st.pick[seat] = m.p;
    if (st.pick[0] === null || st.pick[1] === null) return;
    const [a, b] = st.pick, r = a === b ? 0 : ((a - b + 3) % 3 === 1 ? 1 : 2);
    if (r) st.score[r - 1]++;
    st.last = {p: [a, b], r}; st.pick = [null, null]; st.round++;
    if (st.score[0] >= 3) st.w = 0; else if (st.score[1] >= 3) st.w = 1;
  }
};

/* ---------- حدس عدد — موتور مستقل ---------- */
MP.guess = guessGame;

/* ---------- ۲۱ — موتور مستقل پنج‌نفره در برابر دیلر مشترک ---------- */
MP.bj = blackjackGame;

/* ---------- شکار (هر دو ۲۰ ثانیه می‌زنن، امتیاز بیشتر برنده‌ست) ---------- */
MP.tap = {
  max: 2,
  init: () => ({t0: [0, 0], sc: [null, null], w: null}),
  view: (st, seat) => ({
    started: st.t0[seat] > 0, oppStarted: st.t0[1 - seat] > 0, mine: st.sc[seat], oppDone: st.sc[1 - seat] !== null,
    opp: st.w !== null ? st.sc[1 - seat] : null, w: st.w === null ? null : (st.w === 'draw' ? 0 : (st.w === seat ? 1 : -1))
  }),
  move(st, seat, m) {
    if (st.w !== null) return 'بازی تموم شده';
    if (m.start) { if (!st.t0[seat]) st.t0[seat] = Date.now(); return; }
    const n = m.score;
    if (!st.t0[seat] || st.sc[seat] !== null) return 'الان نوبت ثبت امتیاز نیست';
    if (!Number.isInteger(n) || n < 0 || n > 160) return 'امتیاز نامعتبر';
    if (Date.now() - st.t0[seat] < 20000) return 'زود فرستادی';
    st.sc[seat] = n;
    if (st.sc[0] !== null && st.sc[1] !== null) st.w = st.sc[0] === st.sc[1] ? 'draw' : (st.sc[0] > st.sc[1] ? 0 : 1);
  }
};

/* ---------- دومینو (۲ نفره، دومینوی کشیدنی، دوشش، تا ۵۰ امتیاز) ---------- */
const DOM_TARGET = 50;
const DOMS = [];
for (let a = 0; a <= 6; a++) for (let b = a; b <= 6; b++) DOMS.push([a, b]); // شناسه‌ی هر مهره = جایگاهش توی این لیست (۲۸ مهره)
const dPips = id => DOMS[id][0] + DOMS[id][1];
function dLegal(st, seat) {
  const out = [];
  st.hands[seat].forEach(id => {
    const [a, b] = DOMS[id];
    if (!st.chain.length) { out.push({id, side: 'R'}); return; }
    const L = st.chain[0].a, R = st.chain[st.chain.length - 1].b;
    if (a === L || b === L) out.push({id, side: 'L'});
    if (a === R || b === R) out.push({id, side: 'R'});
  });
  return out;
}
function dDeal(st, first) {
  const ids = Array.from({length: 28}, (_, i) => i);
  for (let i = 27; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [ids[i], ids[j]] = [ids[j], ids[i]]; }
  st.hands = [ids.slice(0, 7), ids.slice(7, 14)]; st.yard = ids.slice(14); st.chain = [];
  st.passes = 0; st.phase = 'play'; st.turn = first; st.note = null; st.res = null;
  dSettle(st);
}
// اگه بازیکنی مهره‌ی قابل‌بازی نداره، خودکار از انبار می‌کشه؛ اگه انبار هم خالی بود رد می‌شه
function dSettle(st) {
  for (let k = 0; k < 4; k++) {
    const s = st.turn;
    let drew = 0;
    while (!dLegal(st, s).length && st.yard.length) { st.hands[s].push(st.yard.pop()); drew++; }
    if (dLegal(st, s).length) { st.note = drew ? {s, drew, pass: false} : st.note; return; }
    st.note = {s, drew, pass: true};
    if (++st.passes >= 2) return dEnd(st);
    st.turn = 1 - s;
  }
}
function dEnd(st) {
  const p = st.hands.map(h => h.reduce((x, id) => x + dPips(id), 0));
  const emptied = st.hands.findIndex(h => !h.length);
  const win = emptied >= 0 ? emptied : (p[0] === p[1] ? -1 : (p[0] < p[1] ? 0 : 1));
  const pts = win < 0 ? 0 : (emptied >= 0 ? p[1 - win] : Math.abs(p[0] - p[1]));
  if (win >= 0) st.score[win] += pts;
  st.res = {winner: win, pts, blocked: emptied < 0};
  st.phase = 'result'; st.turn = -1;
  if (win >= 0 && st.score[win] >= DOM_TARGET) { st.phase = 'over'; st.w = win; }
}
function dPlay(st, seat, id, side) {
  const [a, b] = DOMS[id];
  if (!st.chain.length) st.chain.push({id, a, b});
  else if (side === 'L') { const e = st.chain[0].a; st.chain.unshift(a === e ? {id, a: b, b: a} : {id, a, b}); }
  else { const e = st.chain[st.chain.length - 1].b; st.chain.push(a === e ? {id, a, b} : {id, a: b, b: a}); }
  st.hands[seat] = st.hands[seat].filter(x => x !== id);
  st.passes = 0; st.note = null;
  if (!st.hands[seat].length) return dEnd(st);
  st.turn = 1 - seat;
  dSettle(st);
}
MP.dom = {
  max: 2, bots: true,
  init() { const st = {score: [0, 0], round: 1, w: null}; dDeal(st, Math.random() < .5 ? 0 : 1); return st; },
  view: (st, seat) => ({
    hand: st.hands[seat], oppCount: st.hands[1 - seat].length, yard: st.yard.length, chain: st.chain, turn: st.turn, phase: st.phase,
    score: st.score, round: st.round, res: st.res, note: st.note, w: st.w, target: DOM_TARGET,
    opp: st.phase === 'play' ? null : st.hands[1 - seat]
  }),
  move(st, seat, m) {
    if (st.w !== null) return 'بازی تموم شده';
    if (m.next) { if (st.phase === 'result') { st.round++; dDeal(st, st.res.winner >= 0 ? st.res.winner : st.round % 2); } return; }
    if (st.phase !== 'play' || st.turn !== seat) return 'نوبت تو نیست';
    const opt = dLegal(st, seat).find(o => o.id === m.t && (!st.chain.length || o.side === m.side));
    if (!opt) return 'این مهره اینجا جا نمی‌شه';
    dPlay(st, seat, opt.id, opt.side);
  },
  botMove(st) {
    if (st.phase !== 'play') return;
    const o = dLegal(st, st.turn).sort((x, y) => dPips(y.id) - dPips(x.id))[0];
    if (o) dPlay(st, st.turn, o.id, o.side);
  },
  auto(st, players) {
    for (let n = 0; n < 100 && st.w === null && st.phase === 'play' && players[st.turn] && players[st.turn].bot; n++) { MP.dom.botMove(st); snap(st); }
  }
};

/* هر دو نسخه حکم مستقل‌اند: MP.hokm (چهارنفره) و MP.hokm2 (دونفره). */

/* ---------- پاسور ۱۱ تایی (۲ نفره، قوانین استاندارد ایرانی، تا ۶۲ امتیاز) ---------- */
const PASUR_TARGET = 62;
const pS = c => c / 13 | 0, pR = c => c % 13 + 2;          // خال: ۰ پیک ۱ دل ۲ خشت ۳ گشنیز | رتبه: ۱۱ سرباز ۱۲ بی‌بی ۱۳ شاه ۱۴ آس
const pNum = c => pR(c) <= 10 || pR(c) === 14;              // آس تا ده
const pV = c => pR(c) === 14 ? 1 : (pR(c) <= 10 ? pR(c) : 0); // ارزش عددی (آس = ۱)
function pDealHands(st) { st.hands = [st.deck.splice(-4), st.deck.splice(-4)]; st.lastDeal = st.deck.length === 0; }
function pRound(st) {
  const d = Array.from({length: 52}, (_, i) => i);
  for (let i = 51; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [d[i], d[j]] = [d[j], d[i]]; }
  st.table = [];
  while (st.table.length < 4) { const c = d.pop(); if (pR(c) === 11) d.unshift(c); else st.table.push(c); } // سرباز نباید جزو ۴ کارت اول میز باشه
  st.deck = d; st.piles = [[], []]; st.surs = [0, 0]; st.lastCap = null; st.last = null; st.res = null;
  pDealHands(st);
  st.phase = 'play'; st.turn = st.starter;
}
// همه‌ی گرفتن‌های مجاز با کارت c
function pTakes(st, c) {
  const r = pR(c), tb = st.table;
  if (r === 11) { const t = tb.filter(x => pNum(x) || pR(x) === 11); return t.length ? [t] : []; } // سرباز همه‌ی عددها و سرباز رو می‌گیره (نه بی‌بی و شاه)
  if (r === 12 || r === 13) return tb.filter(x => pR(x) === r).map(x => [x]);                       // بی‌بی فقط بی‌بی، شاه فقط شاه
  const num = tb.filter(pNum), need = 11 - pV(c), out = [];
  (function go(i, sum, pick) {
    if (sum === need) { out.push(pick.slice()); return; }
    if (sum > need) return;
    for (let j = i; j < num.length; j++) { pick.push(num[j]); go(j + 1, sum + pV(num[j]), pick); pick.pop(); }
  })(0, 0, []);
  return out;
}
function pValid(st, c, take) {
  const key = a => a.slice().sort((x, y) => x - y).join(',');
  return pTakes(st, c).some(o => key(o) === key(take));
}
function pPlay(st, seat, c, take) {
  st.hands[seat] = st.hands[seat].filter(x => x !== c);
  let sur = false;
  if (take.length) {
    st.table.push(c); st.hl = [c, ...take]; st.last = {seat, c, take, sur: false};
    const t0 = st.turn; st.turn = -1; snap(st, 900); st.turn = t0; st.hl = []; // کارت‌هایی که گرفته می‌شن یه لحظه روی میز دیده می‌شن
    st.table = st.table.filter(x => x !== c && !take.includes(x));
    st.piles[seat].push(c, ...take);
    st.lastCap = seat;
    if (!st.table.length && pR(c) !== 11 && !st.lastDeal) { st.surs[seat]++; sur = true; } // سور: میز رو خالی کنی (به‌جز با سرباز و به‌جز دست آخر)
  } else st.table.push(c);
  st.last = {seat, c, take, sur};
  if (st.hands[0].length || st.hands[1].length) { st.turn = 1 - seat; return; }
  st.turn = -1; snap(st, 800);
  if (st.deck.length) { pDealHands(st); st.turn = 1 - seat; return; }
  pEnd(st);
}
function pEnd(st) {
  if (st.lastCap !== null) { st.piles[st.lastCap].push(...st.table); st.table = []; } // آخرین گیرنده بقیه‌ی میز رو می‌بره
  const br = [0, 1].map(s => {
    const p = st.piles[s], cl = p.filter(x => pS(x) === 3).length;
    const o = {nClubs: cl, clubs: cl >= 7 ? 7 : 0, tenD: p.includes(34) ? 3 : 0, twoC: p.includes(39) ? 2 : 0,
      aces: p.filter(x => pR(x) === 14).length, jacks: p.filter(x => pR(x) === 11).length,
      surs: st.surs[s], sur: Math.max(0, st.surs[s] - st.surs[1 - s]) * 5, nCards: p.length}; // سورها همدیگه رو خنثی می‌کنن
    o.total = o.clubs + o.tenD + o.twoC + o.aces + o.jacks + o.sur;
    return o;
  });
  br.forEach((o, s) => { st.score[s] += o.total; });
  st.res = {br};
  const [a, b] = st.score;
  if (Math.max(a, b) >= PASUR_TARGET && a !== b) { st.phase = 'over'; st.w = a > b ? 0 : 1; } else st.phase = 'result';
  st.turn = -1;
}
function pBot(st) {
  const seat = st.turn;
  const val = c => (pS(c) === 3 && pR(c) === 2) ? 3.5 : c === 34 ? 5 : (pR(c) === 14 || pR(c) === 11) ? 2 : pS(c) === 3 ? 1.2 : 0.4;
  let best = null, bs = -1e9;
  for (const c of st.hands[seat]) {
    const available = pTakes(st, c);
    for (const take of available) {
      let sc = val(c) + take.reduce((a, x) => a + val(x), 0) + take.length * 0.3;
      if (take.length === st.table.length && pR(c) !== 11 && !st.lastDeal) sc += 6;
      if (sc > bs) { bs = sc; best = {c, take}; }
    }
    if (!available.length) {
      const pl = -val(c) * 1.5;
      if (pl > bs) { bs = pl; best = {c, take: []}; }
    }
  }
  return best;
}
MP.pasur = {
  max: 2, bots: true,
  init() { const st = {score: [0, 0], round: 1, w: null, starter: Math.random() < .5 ? 0 : 1}; pRound(st); return st; },
  view: (st, seat) => ({
    hand: st.hands[seat], oppCount: st.hands[1 - seat].length, table: st.table, deck: st.deck.length,
    piles: [st.piles[seat].length, st.piles[1 - seat].length], surs: [st.surs[seat], st.surs[1 - seat]],
    turn: st.turn, phase: st.phase, score: st.score, round: st.round, last: st.last, res: st.res, w: st.w, target: PASUR_TARGET, lastDeal: st.lastDeal, hl: st.hl || []
  }),
  move(st, seat, m) {
    if (st.w !== null) return 'بازی تموم شده';
    if (m.next) { if (st.phase === 'result') { st.round++; st.starter = 1 - st.starter; pRound(st); } return; }
    if (st.phase !== 'play' || st.turn !== seat) return 'نوبت تو نیست';
    const take = Array.isArray(m.take) ? m.take : [];
    if (!st.hands[seat].includes(m.c)) return 'این کارت مال تو نیست';
    if (new Set(take).size !== take.length) return 'گرفتن نامعتبر';
    const availableTakes = pTakes(st, m.c);
    if (availableTakes.length && !take.length) return 'با این کارت امکان گرفتن داری؛ باید یکی از گرفتن‌های مجاز را انتخاب کنی';
    if (take.length && !pValid(st, m.c, take)) return 'این گرفتن مجاز نیست';
    pPlay(st, seat, m.c, take);
  },
  botMove(st) { if (st.phase !== 'play') return; const b = pBot(st); pPlay(st, st.turn, b.c, b.take); },
  auto(st, players) {
    for (let n = 0; n < 100 && st.w === null && st.phase === 'play' && players[st.turn] && players[st.turn].bot; n++) { MP.pasur.botMove(st); snap(st); }
  }
};

// Game rules are isolated in backend/games/*.js.
/* Gamitor Memory backend engine — isolated game adapter. */
const DEFAULT_GRID = Object.freeze({rows: 3, cols: 4});
const ALLOWED_GRIDS = Object.freeze(['2x4', '3x4', '4x4', '4x5', '5x6', '6x6']);
function normalizeGrid(input) {
  const rows = Number(input && input.rows), cols = Number(input && input.cols);
  const key = rows + 'x' + cols;
  if (!ALLOWED_GRIDS.includes(key)) return {...DEFAULT_GRID};
  return {rows, cols};
}
function makeDeck(grid) {
  const count = grid.rows * grid.cols;
  if (count % 2 !== 0) throw new RangeError('Memory grids must contain an even number of cards');
  const pairs = count / 2;
  const values = Array.from({length: pairs}, (_, i) => i).flatMap(value => [value, value]);
  for (let i = values.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [values[i], values[j]] = [values[j], values[i]];
  }
  return values;
}
const MemoryGame = Object.freeze({
  max: 2,
  init(_players, inputGrid) {
    const grid = normalizeGrid(inputGrid);
    const cards = makeDeck(grid);
    const bonus = cards.indexOf(-1);
    const owner = Array(cards.length).fill(-1);
    if (bonus >= 0) owner[bonus] = -2;
    return {cards, owner, open: [], turn: Math.random() < 0.5 ? 0 : 1,
      score: [0, 0], w: null, grid, pairs: cards.filter(x => x >= 0).length / 2};
  },
  view(state, seat) {
    return {
      cards: state.cards.map((value, index) => state.owner[index] >= 0 || value === -1 || state.open.includes(index) ? value : null),
      owner: state.owner.map(owner => owner === -2 ? -2 : owner < 0 ? -1 : owner === seat ? 1 : 0),
      open: state.open.slice(), turn: state.turn, score: state.score.slice(), w: state.w,
      grid: {...(state.grid || DEFAULT_GRID)}, pairs: state.pairs || state.cards.filter(x => x >= 0).length / 2
    };
  },
  move(state, seat, move) {
    if (!Number.isInteger(seat) || seat < 0 || seat > 1) return 'بازیکن معتبر نیست';
    if (state.w !== null) return 'بازی تموم شده';
    if (state.turn !== seat) return 'نوبت تو نیست';
    const index = move && move.i;
    if (!Number.isInteger(index) || index < 0 || index >= state.cards.length || state.owner[index] !== -1) return 'این کارت معتبر نیست';
    if (state.open.includes(index)) return 'این کارت بازه';
    if (state.open.length === 2) state.open = [];
    state.open.push(index);
    if (state.open.length < 2) return;
    const [first, second] = state.open;
    if (state.cards[first] === state.cards[second]) {
      state.owner[first] = state.owner[second] = seat;
      state.score[seat]++;
      state.open = [];
      if (state.owner.every(owner => owner !== -1)) {
        state.w = state.score[0] === state.score[1] ? 'draw' : state.score[0] > state.score[1] ? 0 : 1;
      }
    } else {
      state.turn = 1 - seat;
    }
  }
});


MP.mem = MemoryGame;

async function loadRoom(env, code) {
  const r = await env.DB.prepare('SELECT * FROM rooms WHERE id = ?').bind(code).first();
  return r ? {id: r.id, game: r.game, status: r.status, v: r.v, u: r.updated_at, players: JSON.parse(r.players), st: JSON.parse(r.state)} : null;
}
function roomGrid(r) {
  if (r.game !== 'mem') return undefined;
  const stateGrid = r.st && r.st.grid;
  if (stateGrid && Number(stateGrid.rows) && Number(stateGrid.cols)) return {rows: Number(stateGrid.rows), cols: Number(stateGrid.cols)};
  const host = r.players && r.players[0];
  return {rows: Number(host && host.memoryRows) || 3, cols: Number(host && host.memoryCols) || 4};
}
function roomView(r, uid) {
  const activePlayers = (r.players || []).filter(p => p && !p.left);
  // Live seat-based games must keep stable indexes after a player leaves.
  const bjLiveSeats = r.game === 'bj' && r.status !== 'waiting';
  const hokmLiveSeats = (r.game === 'hokm' || r.game === 'hokm2') && r.status !== 'waiting';
  const preserveSeats = bjLiveSeats || hokmLiveSeats;
  const seatPlayers = preserveSeats ? r.players : activePlayers;
  const seat = seatPlayers.findIndex(p => p && p.id === uid && !p.left), g = MP[r.game];
  const visiblePlayers = preserveSeats ? r.players : activePlayers;
  const memoryGrid = roomGrid(r);
  // Never expose a departed player's name or private state to remaining players.
  const hideDepartedSeats = state => {
    if (preserveSeats && state && Array.isArray(state.players)) {
      r.players.forEach((player, index) => { if (player && player.left && index < state.players.length) state.players[index] = null; });
    }
    return state;
  };
  const gameState = r.status === 'waiting' ? null : hideDepartedSeats(g.view(r.st, seat));
  const visibleFrames = r.st && r.st._f ? r.st._f.map(f => ({s: hideDepartedSeats(g.view(f.s, seat)), h: f.h})) : undefined;
  return {code: r.id, game: r.game, status: r.status, v: r.v, you: seat, max: g.max,
          players: visiblePlayers.map(p => !p ? null : p.left ? (hokmLiveSeats ? 'ربات جایگزین' : null) : (p.name || 'بازیکن') + badge(p.tier || 0)),
          tiers: visiblePlayers.map(p => !p || p.left ? 0 : (p.tier || 0)), uids: visiblePlayers.map(p => !p || p.left ? -1 : p.id), grid: memoryGrid,
          table: r.game === 'bj' ? ((r.st && r.st._table) || r.table || null) : undefined,
          nextAt: r.game === 'bj' && r.st ? (r.st._nextAt || null) : null,
          round: r.game === 'bj' && r.st ? (r.st._round || 1) : null,
          roundKey: r.game === 'bj' && r.st ? (r.st._roundKey || null) : null,
          state: gameState,
          frames: visibleFrames};
}
async function commit(env, r, uid) {
  const old = r.v;
  r.v = old + 1;
  if (r.st) { if (r._frames && r._frames.length > 1) r.st._f = r._frames; else delete r.st._f; }
  const res = await env.DB.prepare('UPDATE rooms SET status=?, v=?, players=?, state=?, updated_at=? WHERE id=? AND v=?')
    .bind(r.status, r.v, JSON.stringify(r.players), JSON.stringify(r.st), nowS(), r.id, old).run();
  if (!res.meta.changes) return json({error: 'همزمان حرکت کردید، دوباره امتحان کن'}, 409);
  return json(roomView(r, uid));
}
// وضعیت آنلاین بازیکن‌های اتاق (و تازه کردن حضور خودم)
async function onlineOf(env, r, myId) {
  const now = nowS(), ids = r.players.map(p => p.id).filter(i => i > 0);
  if (!ids.length) return r.players.map(p => !p.left);
  const rows = (await env.DB.prepare('SELECT user_id, last_seen FROM profiles WHERE user_id IN (' + ids.map(() => '?').join(',') + ')').bind(...ids).all()).results;
  const seen = Object.fromEntries(rows.map(x => [x.user_id, x.last_seen || 0]));
  if (seen[myId] !== undefined && now - seen[myId] > 45) { await env.DB.prepare('UPDATE profiles SET last_seen = ? WHERE user_id = ?').bind(now, myId).run(); seen[myId] = now; }
  // حضور در اتاق مستقل از آنلاین بودن عمومی سایت است؛ بازیکن خارج‌شده همیشه آفلاین است.
  return r.players.map(p => p.left ? false : (p.id < 0 ? true : (seen[p.id] || 0) > now - 120));
}
async function bjChargePlayers(env, room, players, bet, roundKey, strict) {
  const charged=[];
  for(const player of players){
    const ref='bj:'+room.id+':'+roundKey+':bet:'+player.id;
    const result=await changeGameChips(env,player.id,'bj',-bet,'bet',ref,JSON.stringify({room:room.id,round:roundKey,bet}));
    if(!result.ok){
      if(strict){
        for(const done of charged){
          const f=done._bjFunding||{};
          const refund=(Number(f.paid||0)+(f.day===gameDay()?Number(f.daily||0):0));
          if(refund>0) await changeGameChips(env,done.id,'bj',refund,'bet_refund','bj:'+room.id+':'+roundKey+':refund:'+done.id,JSON.stringify({room:room.id,round:roundKey}),{daily:f.day===gameDay()?f.daily:0,paid:refund-(f.day===gameDay()?Number(f.daily||0):0),day:f.day});
          delete done._bjFunding;
        }
        return {ok:false,error:'حداقل یکی از بازیکنان چیپ کافی ندارد؛ همه باید حداقل شرط میز را داشته باشند.'};
      }
      player.left=true; player.leftAt=nowS(); player.chipsOut=true;
      continue;
    }
    player._bjFunding={daily:result.dailyUsed,paid:result.paidUsed,total:bet,day:gameDay(),roundKey};
    charged.push(player);
  }
  return {ok:true,players:charged};
}
async function bjRefundPlayers(env,room,players,roundKey){
  for(const player of players){
    const f=player._bjFunding||{}; const amount=Number(f.paid||0)+(f.day===gameDay()?Number(f.daily||0):0);
    if(amount>0) await changeGameChips(env,player.id,'bj',amount,'bet_refund','bj:'+room.id+':'+roundKey+':refund:'+player.id,JSON.stringify({room:room.id,round:roundKey}),{daily:f.day===gameDay()?f.daily:0,paid:amount-(f.day===gameDay()?Number(f.daily||0):0),day:f.day});
    delete player._bjFunding;
  }
}
async function bjSettleRound(env,room){
  if(!room || room.game!=='bj' || !room.st || room.st.phase!=='result' || room.st._chipsSettled===true) return;
  const roundKey=String(room.st._roundKey || ('round-'+(room.st._round||1)));
  for(let seat=0;seat<(room.st.players||[]).length;seat++){
    const enginePlayer=room.st.players[seat], player=room.players[seat];
    if(!enginePlayer || !player || player.id<=0) continue;
    const funding=player._bjFunding||{daily:0,paid:0,total:0,day:gameDay()};
    if(Number(funding.total||0)<=0) continue; // Legacy hands from before chip accounting never mint chips.
    const payout=(enginePlayer.hands||[]).reduce((sum,hand)=>sum+Math.max(0,Number(hand.bet||0)+Number(hand.net||0)),0);
    if(payout>0){
      const total=Math.max(1,Number(funding.total||0));
      let dailyShare=Math.floor(payout*Math.max(0,Number(funding.daily||0))/total);
      let paidShare=Math.floor(payout*Math.max(0,Number(funding.paid||0))/total);
      if(funding.day===gameDay()) paidShare=payout-dailyShare; // روزانه‌های منقضی‌شده به چیپ دائمی تبدیل نمی‌شوند.
      const credit=dailyShare+paidShare;
      if(credit>0) await changeGameChips(env,player.id,'bj',credit,'payout','bj:'+room.id+':'+roundKey+':settle:'+player.id,JSON.stringify({room:room.id,round:roundKey}),{daily:dailyShare,paid:paidShare,day:funding.day});
    }
  }
  room.st._chipsSettled=true;
}
async function roomApi(path, b, user, env) {
  const heavy = path === '/room/create' || path === '/room/join' || path === '/room/quick' || path === '/room/bj-create' || path === '/room/bj-start';
  const mi = heavy ? await meInfo(env, user) : null;
  if (mi && mi.banned) return json({error: 'حساب شما مسدود شده'}, 403);
  const me = mi ? {id: user.id, name: mi.name, tier: mi.tier} : {id: user.id, name: user.first_name || 'بازیکن'};
  if (b.game === 'mem') {
    const rows = Number(b.grid && b.grid.rows), cols = Number(b.grid && b.grid.cols);
    const allowed = ['2x4','3x4','4x4','4x5','5x6','6x6'];
    const key = rows + 'x' + cols;
    me.memoryRows = allowed.includes(key) ? rows : 3;
    me.memoryCols = allowed.includes(key) ? cols : 4;
  }
  if (path === '/room/bj-tables') {
    // A fixed pool: five categories, three permanent tables per category.
    // Deterministic IDs + INSERT OR IGNORE make initialization safe across
    // simultaneous lobby requests without a schema migration.
    const categories = [
      {type:'beginner',code:'BG',title:'مبتدی',minBet:10},
      {type:'normal',code:'NM',title:'معمولی',minBet:50},
      {type:'pro',code:'PR',title:'حرفه‌ای',minBet:100},
      {type:'special',code:'SP',title:'ویژه',minBet:250},
      {type:'vip',code:'VP',title:'VIP',minBet:500}
    ];
    const initializeStatements = [];
    const initializedAt = nowS();
    for (const category of categories) {
      for (let number = 1; number <= 3; number++) {
        const id = 'BJFIX' + category.code + String(number).padStart(2,'0');
        const table = {fixed:true,type:category.type,title:category.title,minBet:category.minBet,tableNo:number};
        initializeStatements.push(env.DB.prepare('INSERT OR IGNORE INTO rooms(id, game, status, v, players, state, updated_at) VALUES(?,?,?,?,?,?,?)')
          .bind(id,'bj','waiting',1,'[]',JSON.stringify({_table:table}),initializedAt));
      }
    }
    await env.DB.batch(initializeStatements);
    const rows = (await env.DB.prepare("SELECT id, status, players, state, updated_at FROM rooms WHERE game='bj' AND id LIKE 'BJFIX%' AND status IN ('waiting','playing','done') ORDER BY id ASC").all()).results;
    const tables = rows.map(row => {
      let players = [], state = null;
      try { players = JSON.parse(row.players || '[]'); } catch (_) {}
      try { state = JSON.parse(row.state || 'null'); } catch (_) {}
      const meta = state && state._table || {};
      const active = players.filter(x => !x.left);
      return {code:row.id, type:meta.type || 'normal', title:meta.title || 'معمولی', tableNo:Number(meta.tableNo)||1,
        minBet:Number(meta.minBet)||50, status:row.status, count:active.length, max:5,
        seats:active.map(x=>({name:x.name, id:x.id})), updatedAt:row.updated_at};
    });
    return json({tables});
  }
  if (path === '/room/bj-create') {
    return json({error:'ساخت میز جدید غیرفعال است؛ یکی از میزهای ثابت دسته‌بندی‌شده را انتخاب کن.'},410);
  }
  if (path === '/room/bj-start') {
    const r = await loadRoom(env, String(b.code || '').toUpperCase());
    if (!r || r.game !== 'bj') return json({error:'میز پیدا نشد'},404);
    if(Number.isInteger(b.v) && b.v!==r.v) return json(roomView(r,me.id));
    const seat = r.players.findIndex(p=>p.id===me.id && !p.left);
    if (seat < 0) return json({error:'عضو این میز نیستی'},403);
    // Any seated player may start; tables have no permanent creator/host.
    if (r.status !== 'waiting') return json(roomView(r,me.id));
    if (r.players.filter(p=>!p.left).length < 1) return json({error:'حداقل یک بازیکن لازم است'},400);
    const meta = r.st && r.st._table || {type:'normal',title:'معمولی',minBet:50};
    const active = r.players.filter(p=>!p.left);
    const roundKey='initial-'+genCode(false);
    const charge=await bjChargePlayers(env,r,active,Number(meta.minBet||50),roundKey,true);
    if(!charge.ok) return json({error:charge.error},400);
    r.players = active;
    r.st = MP.bj.init(active.length,{bets:active.map(()=>meta.minBet)});
    r.st._table = meta; r.st._round=1; r.st._roundKey=roundKey;
    r.status = r.st.w !== null ? 'done' : 'playing';
    if (r.status === 'done') { r.st._nextAt = nowS() + 10; r.st._chipsSettled=false; }
    const started=await commit(env,r,me.id);
    if(started.status===409) { await bjRefundPlayers(env,r,active,roundKey); return started; }
    if(r.status==='done'){ await bjSettleRound(env,r); const settled=await commit(env,r,me.id); if(settled.status===409){const latest=await loadRoom(env,r.id);return latest?json(roomView(latest,me.id)):settled;} return await finish(env,r,settled); }
    return started;
  }
  if (path === '/room/create') {
    if (!Object.hasOwn(MP, b.game)) return json({error: 'این بازی هنوز آنلاین نیست'}, 400);
    const gate = await gameGate(env, b.game, user.id);
    if (gate) return gate;
    const g0 = MP[b.game], r = {id: genCode(!!b.pub), game: b.game, status: 'waiting', v: 1, players: /** @type {Array<{id: number, name: string, tier?: number, bot?: boolean, left?: boolean, leftAt?: number}>} */ ([me]), st: null};
    if (b.bots) {
      if (!g0.bots) return json({error: 'این بازی با ربات آنلاین نیست'}, 400);
      for (let i = 1; i < g0.max; i++) r.players.push({id: -i, name: 'ربات ' + i, bot: true});
      r.status = 'playing'; r.st = g0.init(r.players.length, b.game === 'mem' ? {rows: me.memoryRows, cols: me.memoryCols} : undefined);
      // Capture the initial hakem/trump phase and every bot action so practice
      // games are replayed visibly instead of arriving after several bot moves.
      if (b.game === 'hokm') { REC = []; snap(r.st, 700); g0.auto(r.st, r.players); r._frames = takeFrames(); if (r._frames.length > 1) r.st._f = r._frames; else delete r.st._f; }
      else g0.auto(r.st, r.players);
    }
    await env.DB.prepare('INSERT INTO rooms(id, game, status, v, players, state, updated_at) VALUES(?,?,?,?,?,?,?)')
      .bind(r.id, r.game, r.status, 1, JSON.stringify(r.players), JSON.stringify(r.st), nowS()).run();
    return json(roomView(r, me.id));
  }
  if (path === '/room/quick') {
    // Matchmaking is idempotent per Telegram user: an account can own only one
    // active Q-room. The partial unique index in migration.sql is the final
    // concurrency guard; these reads make repeated requests return that room.
    if (!Object.hasOwn(MP, b.game)) return json({error: 'این بازی هنوز آنلاین نیست'}, 400);
    const gate = await gameGate(env, b.game, user.id);
    if (gate) return gate;

    const findOwnWaitingRoom = async () => {
      const ownRow = await env.DB.prepare(
        "SELECT id FROM rooms WHERE id LIKE 'Q%' AND game = ? AND status = 'waiting' " +
        "AND json_valid(players) = 1 AND json_array_length(players) > 0 " +
        "AND CAST(json_extract(players, '$[0].id') AS INTEGER) = ? " +
        "AND COALESCE(json_extract(players, '$[0].left'), 0) = 0 " +
        "AND (? <> 'mem' OR (COALESCE(CAST(json_extract(players, '$[0].memoryRows') AS INTEGER),3)=? AND COALESCE(CAST(json_extract(players, '$[0].memoryCols') AS INTEGER),4)=?)) " +
        "ORDER BY updated_at DESC LIMIT 1"
      ).bind(b.game, me.id, b.game, me.memoryRows || 3, me.memoryCols || 4).first();
      if (!ownRow) return null;
      const ownRoom = await loadRoom(env, ownRow.id);
      if (!ownRoom || ownRoom.status !== 'waiting') return null;
      const owner = ownRoom.players.find(p => p.id === me.id && !p.left);
      if (!owner) return null;
      const refreshedAt = nowS();
      await env.DB.prepare("UPDATE rooms SET updated_at = ? WHERE id = ? AND status = 'waiting'")
        .bind(refreshedAt, ownRoom.id).run();
      ownRoom.u = refreshedAt;
      return json(roomView(ownRoom, me.id));
    };

    // Repeated taps, a second device, or a retried HTTP request must not create
    // another waiting entry for the same account.
    // A user may already have entered a match from another tab/device. Check
    // every active room membership before matchmaking, otherwise a delayed
    // duplicate request could create a new lobby while that user is playing.
    const activeRow = await env.DB.prepare(
      "SELECT id, game, status FROM rooms WHERE status IN ('waiting', 'playing') " +
      "AND json_valid(players) = 1 AND EXISTS (" +
      "SELECT 1 FROM json_each(rooms.players) AS member " +
      "WHERE CAST(json_extract(member.value, '$.id') AS INTEGER) = ? " +
      "AND COALESCE(json_extract(member.value, '$.left'), 0) = 0) " +
      "ORDER BY updated_at DESC LIMIT 1"
    ).bind(me.id).first();
    if (activeRow) {
      const activeRoom = await loadRoom(env, activeRow.id);
      if (activeRoom && activeRoom.players.some(p => p.id === me.id && !p.left)) {
        if (activeRoom.game !== b.game) {
          return json({error: 'ابتدا از بازی فعلی خارج شو، بعد حریف جدید پیدا کن.'}, 409);
        }
        if (activeRoom.status === 'waiting') {
          const refreshedAt = nowS();
          await env.DB.prepare("UPDATE rooms SET updated_at = ? WHERE id = ? AND status = 'waiting'")
            .bind(refreshedAt, activeRoom.id).run();
          activeRoom.u = refreshedAt;
        }
        return json(roomView(activeRoom, me.id));
      }
    }

    const alreadyWaiting = await findOwnWaitingRoom();
    if (alreadyWaiting) return alreadyWaiting;

    for (let k = 0; k < 5; k++) {
      const row = await env.DB.prepare(
        "SELECT id FROM rooms WHERE id LIKE 'Q%' AND game = ? AND status = 'waiting' AND updated_at > ? " +
        "AND json_valid(players) = 1 AND json_array_length(players) > 0 " +
        "AND COALESCE(json_extract(players, '$[0].left'), 0) = 0 " +
        "AND CAST(json_extract(players, '$[0].id') AS INTEGER) <> ? " +
        "AND (? <> 'mem' OR (COALESCE(CAST(json_extract(players, '$[0].memoryRows') AS INTEGER),3)=? AND COALESCE(CAST(json_extract(players, '$[0].memoryCols') AS INTEGER),4)=?)) " +
        "ORDER BY updated_at DESC LIMIT 1"
      ).bind(b.game, nowS() - 30, me.id, b.game, me.memoryRows || 3, me.memoryCols || 4).first();
      if (!row) break;

      const q = await loadRoom(env, row.id);
      if (!q || q.status !== 'waiting') continue;
      const existing = q.players.find(p => p.id === me.id);
      if (existing && !existing.left) return json(roomView(q, me.id));

      if (existing && existing.left) {
        existing.left = false;
        delete existing.leftAt;
      } else {
        // Only active seats count. A waiting XO room must have one free seat.
        q.players = q.players.filter(p => !p.left);
        if (q.players.length >= MP[q.game].max) continue;
        q.players.push(me);
      }

      if (q.players.length === MP[q.game].max) {
        q.status = 'playing';
        q.st = MP[q.game].init(q.players.length, q.game === 'mem' ? roomGrid(q) : undefined);
        if (MP[q.game].auto) MP[q.game].auto(q.st, q.players);
      }

      const result = await commit(env, q, me.id);
      if (result.status !== 409) return result;

      // A competing request may have won the compare-and-swap. Re-read the
      // room before creating a new queue: same-account retries must attach to
      // the committed room instead of leaving a second lobby behind.
      const latest = await loadRoom(env, q.id);
      if (latest) {
        const joined = latest.players.find(p => p.id === me.id && !p.left);
        if (joined) return json(roomView(latest, me.id));
      }
    }

    const n = {id: genCode(true), game: b.game, status: 'waiting', v: 1, players: [me], st: null};
    try {
      await env.DB.prepare('INSERT INTO rooms(id, game, status, v, players, state, updated_at) VALUES(?,?,?,?,?,?,?)')
        .bind(n.id, n.game, n.status, 1, JSON.stringify(n.players), 'null', nowS()).run();
      return json(roomView(n, me.id));
    } catch (error) {
      // If another request for this user inserted/joined first, return that
      // active room. This also handles two devices racing across game buttons.
      const racedActiveRow = await env.DB.prepare(
        "SELECT id, game, status FROM rooms WHERE status IN ('waiting', 'playing') " +
        "AND json_valid(players) = 1 AND EXISTS (" +
        "SELECT 1 FROM json_each(rooms.players) AS member " +
        "WHERE CAST(json_extract(member.value, '$.id') AS INTEGER) = ? " +
        "AND COALESCE(json_extract(member.value, '$.left'), 0) = 0) " +
        "ORDER BY updated_at DESC LIMIT 1"
      ).bind(me.id).first();
      if (racedActiveRow) {
        const racedActive = await loadRoom(env, racedActiveRow.id);
        if (racedActive && racedActive.players.some(p => p.id === me.id && !p.left)) {
          if (racedActive.game !== b.game) {
            return json({error: 'ابتدا از بازی فعلی خارج شو، بعد حریف جدید پیدا کن.'}, 409);
          }
          return json(roomView(racedActive, me.id));
        }
      }
      const raced = await findOwnWaitingRoom();
      if (raced) return raced;
      throw error;
    }
  }
  let r = await loadRoom(env, String(b.code || '').toUpperCase());
  if (!r) return json({error: 'اتاقی با این کد پیدا نشد'}, 404);
  const g = MP[r.game];
  const playerIndex = r.players.findIndex(p => p.id === me.id);
  const player = playerIndex >= 0 ? r.players[playerIndex] : null;
  const member = !!player && !player.left;
  if (path === '/room/join') {
    if (r.game === 'bj' && r.status !== 'waiting' && (!player || player.left)) return json({error:'این دست در حال اجراست؛ بعد از پایان دست می‌توانی وارد شوی.'},409);
    if (player && !player.left) return json(roomView(r, me.id));
    if (r.game === 'bj') {
      const meta=r.st && r.st._table || {minBet:50};
      const chips=await readGameChipWallet(env,me.id,'bj');
      if(chips.balance<Number(meta.minBet||50)) return json({error:'برای ورود به این میز حداقل '+Number(meta.minBet||50)+' چیپ بلک‌جک لازم داری. اول کیف پول بلک‌جک رو شارژ کن.'},400);
    }
    // Waiting blackjack tables reuse free seats; old departed records are
    // compacted before a new member is added. A returning user reclaims a seat
    // only when that table is still waiting.
    if (r.game === 'bj' && r.status === 'waiting') {
      r.players = r.players.filter(p => !p.left);
      const returning = r.players.find(p => p.id === me.id);
      if (returning) return json(roomView(r, me.id));
    } else if (player && player.left) {
      player.left = false;
      delete player.leftAt; delete player.chipsOut; delete player.bot;
      return await commit(env, r, me.id);
    }
    if ((r.game === 'hokm' || r.game === 'hokm2') && r.status === 'waiting') r.players = r.players.filter(p => !p.left);
    if (r.status !== 'waiting' || r.players.filter(p => !p.left).length >= g.max) return json({error: 'این میز پر شده'}, 409);
    if (r.game === 'mem') { const grid = roomGrid(r); me.memoryRows = grid.rows; me.memoryCols = grid.cols; }
    r.players.push(me);
    if (r.players.length === g.max) { const grid = roomGrid(r); r.status = 'playing'; r.st = g.init(r.players.length, r.game === 'mem' ? grid : undefined); if (g.auto) g.auto(r.st, r.players); }
    return await commit(env, r, me.id);
  }
  // خروج باید حتی در بازیِ درحال‌اجرا ثبت شود؛ جایگاه بازیکن حفظ می‌شود تا seatها جابه‌جا نشوند.
  if (path === '/room/leave') {
    if (!player) return json({ok: true});
    if (player.left) return json({ok: true});
    if(r.game==='bj' && r.status==='done' && r.st && r.st._roundKey && r.st._chipsSettled!==true) await bjSettleRound(env,r);
    player.left = true;
    player.leftAt = nowS();
    // A departed Hokm seat remains positional and is played by a bot so the
    // three remaining players are not blocked by an abandoned turn.
    if ((r.game === 'hokm' || r.game === 'hokm2') && r.status === 'playing') player.bot = true;
    if (r.game === 'bj' && r.status === 'waiting') r.players = r.players.filter(p => !p.left);
    if (r.game === 'bj' && r.status === 'done' && !r.players.some(p => !p.left)) {
      const meta = r.st && r.st._table || {type:'normal',title:'معمولی',minBet:50};
      r.status = 'waiting'; r.st = {_table:meta};
    }
    let leaveResult = await commit(env, r, me.id);
    // If the 10-second auto-start wins a simultaneous D1 CAS, retry the leave
    // against the new version so the exiting player is still excluded.
    for (let attempt = 0; leaveResult.status === 409 && attempt < 2; attempt++) {
      const latest = await loadRoom(env, r.id);
      if (!latest) break;
      const latestPlayer = latest.players.find(p => p.id === me.id);
      if (!latestPlayer || latestPlayer.left) { leaveResult = json({ok:true}); break; }
      if(latest.game==='bj' && latest.status==='done' && latest.st && latest.st._roundKey && latest.st._chipsSettled!==true) await bjSettleRound(env,latest);
      latestPlayer.left = true; latestPlayer.leftAt = nowS();
      if ((latest.game === 'hokm' || latest.game === 'hokm2') && latest.status === 'playing') latestPlayer.bot = true;
      if (latest.game === 'bj' && latest.status === 'waiting') latest.players = latest.players.filter(p => !p.left);
      if (latest.game === 'bj' && latest.status === 'done' && !latest.players.some(p => !p.left)) {
        const meta = latest.st && latest.st._table || {type:'normal',title:'معمولی',minBet:50};
        latest.status = 'waiting'; latest.st = {_table:meta};
      }
      leaveResult = await commit(env, latest, me.id);
    }
    return leaveResult;
  }
  if (!member) return json({error: 'تو توی این اتاق نیستی'}, 403);
  if (path === '/room/state') {
    // Keep live Hokm seats stable. If a player left, the bot takes that seat
    // on its turn and the other three players can continue the hand.
    if ((r.game === 'hokm' || r.game === 'hokm2') && r.status === 'playing' && r.st && r.players[r.st.turn] && r.players[r.st.turn].bot) {
      try {
        REC = [];
        g.auto(r.st, r.players);
        r._frames = takeFrames();
      } finally { REC = null; }
      if (r.st.w !== null) r.status = 'done';
      const automated = await commit(env, r, me.id);
      if (automated.status !== 409) return await finish(env, r, automated);
      const latest = await loadRoom(env, r.id);
      if (latest) return json(roomView(latest, me.id));
    }
    // A departed blackjack player must not block the shared hand when their
    // turn arrives. Auto-stand their seat while preserving the original engine
    // indices so bets and payouts remain attached to the correct account.
    if (r.game === 'bj' && r.status === 'playing' && r.st && r.st.phase === 'players') {
      let skipped = false;
      for (let guard = 0; guard < r.players.length + 1 && r.st.phase === 'players'; guard++) {
        const turn = Number(r.st.turn);
        const turnPlayer = r.players[turn];
        if (!turnPlayer || !turnPlayer.left) break;
        const error = g.move(r.st, turn, {a:'stand'});
        if (error) break;
        skipped = true;
      }
      if (skipped) {
        if (r.st.phase === 'result') { r.status = 'done'; r.st._nextAt = nowS() + 10; r.st._chipsSettled = false; }
        const skippedResult = await commit(env, r, me.id);
        if (skippedResult.status !== 409) return await finish(env, r, skippedResult);
        const latest = await loadRoom(env, r.id);
        if (latest) return json(roomView(latest, me.id));
      }
    }
    if(r.game==='bj' && r.status==='done' && r.st && r.st._roundKey && r.st._chipsSettled!==true){
      await bjSettleRound(env,r);
      const settled=await commit(env,r,me.id);
      if(settled.status!==409) return await finish(env,r,settled);
      const latest=await loadRoom(env,r.id);
      if(latest) return json(roomView(latest,me.id));
    }
    // Server-authoritative blackjack grace period. The first state poll after the
    // deadline performs the transition; D1 version CAS ensures only one request wins.
    if (r.game === 'bj' && r.status === 'done' && Number(r.st && r.st._nextAt) > 0 && nowS() >= Number(r.st._nextAt)) {
      const meta = r.st._table || {type:'normal',title:'معمولی',minBet:50};
      const active = r.players.filter(p => !p.left);
      const nextRound=Number(r.st._round||1)+1, roundKey='round-'+nextRound;
      if (active.length) {
        const charge=await bjChargePlayers(env,r,active,Number(meta.minBet||50),roundKey,false);
        const funded=charge.players||[];
        const out=active.filter(p=>!funded.includes(p));
        r.players=[...funded,...out];
        if(funded.length){
          r.st = g.init(funded.length, {bets:funded.map(() => meta.minBet)});
          r.st._table = meta; r.st._round=nextRound; r.st._roundKey=roundKey;
          r.status = r.st.w !== null ? 'done' : 'playing';
          if (r.status === 'done') { r.st._nextAt = nowS() + 10; r.st._chipsSettled=false; }
        } else { r.status='waiting'; r.st={_table:meta}; }
      } else {
        r.status = 'waiting'; r.st = {_table:meta};
      }
      let transition = await commit(env, r, me.id);
      if (transition.status !== 409) {
        if(r.status==='done' && r.st && r.st._roundKey && r.st._chipsSettled!==true){ await bjSettleRound(env,r); transition=await commit(env,r,me.id); if(transition.status===409){const latest=await loadRoom(env,r.id);return latest?json(roomView(latest,me.id)):transition;} }
        return await finish(env,r,transition);
      }
      // Another poll won the compare-and-swap. Reload instead of returning stale state.
      const latest = await loadRoom(env, r.id);
      if (latest) {
        const latestView = roomView(latest, me.id);
        latestView.online = await onlineOf(env, latest, me.id);
        if (b.v === latest.v) return json({same:true, online:latestView.online});
        return json(latestView);
      }
    }
    // اتاق منتظر هر ~۱۰ ثانیه تازه می‌شه تا اتاق‌های رهاشده به کسی وصل نشن
    if (r.status === 'waiting' && nowS() - r.u > 10) await env.DB.prepare('UPDATE rooms SET updated_at = ? WHERE id = ?').bind(nowS(), r.id).run();
    // اگه نوبت یه بازیکن بیشتر از ۴۰ ثانیه بی‌حرکت مونده، ربات به‌جاش بازی می‌کنه تا بازی نخوابه
    if (g.botMove && r.status === 'playing' && nowS() - r.u > 40) {
      try { REC = []; g.botMove(r.st); snap(r.st); if (g.auto) g.auto(r.st, r.players); r._frames = takeFrames(); } finally { REC = null; }
      if (r.st.w !== null) r.status = 'done';
      const res = await commit(env, r, me.id);
      if (res.status !== 409) return await finish(env, r, res);
    }
    const rv = roomView(r, me.id);
    if (b.v !== r.v - 1) delete rv.frames; // فریم‌ها فقط برای کسی که دقیقاً یه نسخه عقبه معنی دارن
    const online = await onlineOf(env, r, me.id);
    rv.online = online;
    return b.v === r.v ? json({same: true, online}) : json(rv);
  }
  if (path === '/room/fill') {
    if (r.status !== 'waiting' || !g.bots || r.players[0].id !== me.id) return json({error: 'فقط سازنده‌ی اتاق می‌تونه با ربات شروع کنه'}, 403);
    for (let i = 1; r.players.length < g.max; i++) r.players.push({id: -i, name: 'ربات ' + i, bot: true});
    const grid = roomGrid(r); r.status = 'playing'; r.st = g.init(r.players.length, r.game === 'mem' ? grid : undefined);
    if (r.game === 'hokm') { REC = []; snap(r.st, 700); g.auto(r.st, r.players); r._frames = takeFrames(); }
    else g.auto(r.st, r.players);
    return await commit(env, r, me.id);
  }
  const seat = r.players.findIndex(p => p.id === me.id);
  if (path === '/room/move') {
    if(Number.isInteger(b.v) && b.v!==r.v) return json(roomView(r,me.id));
    if (r.status !== 'playing') return json({error: 'بازی در جریان نیست'}, 400);
    const action=b.move && b.move.a;
    let extraCharge=null, extraRef='';
    const economyRound=r.game==='bj' && !!r.st._roundKey;
    if(economyRound && ['double','split'].includes(action)){
      const playerState=r.st.players[seat], hand=playerState && playerState.hands[r.st.handIndex];
      if(r.st.turn!==seat || !hand || !g.allowedActions(hand,playerState).includes(action)) return json({error:'این حرکت در حال حاضر مجاز نیست'},400);
      const extra=Number(hand && hand.bet||0);
      if(extra>0){
        const actionId=String(b.actionId||genCode(false)).replace(/[^A-Za-z0-9_-]/g,'').slice(0,40)||genCode(false);
        extraRef='bj:'+r.id+':'+String(r.st._roundKey||r.st._round||1)+':v'+r.v+':extra:'+me.id+':'+action+':'+actionId;
        extraCharge=await changeGameChips(env,me.id,'bj',-extra,'extra_bet',extraRef,JSON.stringify({room:r.id,action,extra}));
        if(!extraCharge.ok) return json({error:'برای دوبرابر یا تقسیم، چیپ کافی نداری.'},400);
        const funding=r.players[seat]._bjFunding||(r.players[seat]._bjFunding={daily:0,paid:0,total:0,day:gameDay(),roundKey:r.st._roundKey});
        funding.daily+=extraCharge.dailyUsed; funding.paid+=extraCharge.paidUsed; funding.total+=extra;
      }
    }
    let err;
    try {
      REC = [];
      err = g.move(r.st, seat, b.move || {});
      if (!err) { snap(r.st); if (g.auto && r.st.w === null) g.auto(r.st, r.players); r._frames = takeFrames(); }
    } finally { REC = null; }
    if (err) {
      if(extraCharge && extraCharge.ok && !extraCharge.duplicate){
        const f={daily:extraCharge.dailyUsed,paid:extraCharge.paidUsed,day:gameDay()};
        const refund=f.paid+(f.day===gameDay()?f.daily:0);
        if(refund>0) await changeGameChips(env,me.id,'bj',refund,'extra_refund',extraRef+':refund',JSON.stringify({room:r.id}),{daily:f.daily,paid:f.paid,day:f.day});
      }
      return json({error: err}, 400);
    }
    if (r.st.w !== null) { r.status = 'done'; if (r.game === 'bj') { r.st._nextAt = nowS() + 10; if(economyRound) r.st._chipsSettled=false; } }
    let committed=await commit(env, r, me.id);
    if(committed.status===409 && extraCharge && extraCharge.ok && !extraCharge.duplicate){
      const f={daily:extraCharge.dailyUsed,paid:extraCharge.paidUsed,day:gameDay()};
      const refund=f.paid+(f.day===gameDay()?f.daily:0);
      if(refund>0) await changeGameChips(env,me.id,'bj',refund,'extra_refund',extraRef+':refund',JSON.stringify({room:r.id}),{daily:f.daily,paid:f.paid,day:f.day});
    }
    if(committed.status===200 && economyRound && r.status==='done' && r.st._chipsSettled!==true){ await bjSettleRound(env,r); committed=await commit(env,r,me.id); if(committed.status===409){const latest=await loadRoom(env,r.id);return latest?json(roomView(latest,me.id)):committed;} }
    return await finish(env, r, committed);
  }
  if (path === '/room/reset') {
    if (r.game === 'bj') return json({error:'دست بعدی به‌صورت خودکار آغاز می‌شود'},400);
    if (r.status !== 'done') return json(roomView(r, me.id));
    const grid = roomGrid(r);
    if (r.game === 'bj') {
      const meta = r.st && r.st._table || {type:'normal',title:'معمولی',minBet:50};
      r.st = g.init(r.players.filter(p=>!p.left).length,{bets:r.players.filter(p=>!p.left).map(()=>meta.minBet)});
      r.st._table = meta; r.players = r.players.filter(p=>!p.left);
    } else r.st = g.init(r.players.length, r.game === 'mem' ? grid : undefined);
    r.status = 'playing';
    if (r.game === 'hokm') { REC = []; snap(r.st, 700); if (g.auto) g.auto(r.st, r.players); r._frames = takeFrames(); }
    else if (g.auto) g.auto(r.st, r.players);
    return await commit(env, r, me.id);
  }
  return json({error: 'bad request'}, 400);
}

/* ---------- فروشگاه، سکه، پریمیوم، دعوت دوستان، تبلیغ پاداشی، تورنمنت ---------- */
// تورنمنت اسپانسری: برای فعال کردنش «title» رو پر کن (تاریخ‌ها به شکل سال-ماه-روز). خالی = بدون تورنمنت
const EVENT = {title: '', sponsor: '', prize: '', link: '', from: '2026-01-01', to: '2026-01-07',
  games: ['hokm', 'hokm2', 'nard', 'xo', 'bj', 'rps', 'mem', 'guess', 'tap']};
const AD_DAILY_MAX = 10;
const PREMIUM = {period: 2592000}; // اشتراک‌ها ماهانه‌ان (۳۰ روز)
// کیف پول چیپ بازی‌ها: مستقل از profiles.coins و قابل استفاده برای بازی‌های آینده.
const GAME_CHIP_PACKAGES_DEFAULT = [
  {id:'bj_500', game:'bj', name:'شروع', chips:500, price:500, enabled:true},
  {id:'bj_1200', game:'bj', name:'اقتصادی', chips:1200, price:1200, enabled:true},
  {id:'bj_3000', game:'bj', name:'متوسط', chips:3000, price:3000, enabled:true},
  {id:'bj_7000', game:'bj', name:'حرفه‌ای', chips:7000, price:7000, enabled:true},
  {id:'bj_16000', game:'bj', name:'ویژه', chips:16000, price:16000, enabled:true}
];
const GAME_DAILY_CHIPS = {bj:500};
const gameDay = () => new Date(nowS() * 1000).toISOString().slice(0,10);
const safeGameId = value => /^[a-z0-9_-]{2,24}$/.test(String(value || '')) ? String(value) : '';
async function gameChipPackages(env, game) {
  let list = GAME_CHIP_PACKAGES_DEFAULT;
  try {
    const row = await env.DB.prepare('SELECT v FROM settings WHERE k=?').bind('gameChipPackages').first();
    if (row && row.v) {
      const parsed = JSON.parse(row.v);
      if (Array.isArray(parsed)) list = parsed;
    }
  } catch (_) {}
  return list.filter(x => x && x.game === game && x.enabled !== false).map(x => ({
    id:String(x.id), game, name:String(x.name || 'بسته').slice(0,24),
    chips:Math.max(1,Math.min(100000000,Math.trunc(Number(x.chips)||0))),
    price:Math.max(1,Math.min(100000000,Math.trunc(Number(x.price)||0)))
  })).filter(x => x.chips > 0 && x.price > 0);
}
async function ensureGameChipWallet(env, uid, game) {
  await env.DB.prepare('INSERT OR IGNORE INTO game_chip_wallets(user_id,game_id,paid_balance,daily_balance,daily_day,v,updated_at) VALUES(?,?,0,0,\'\',1,?)').bind(uid,game,nowS()).run();
}
async function readGameChipWallet(env, uid, game) {
  await ensureGameChipWallet(env,uid,game);
  const today=gameDay();
  const row=await env.DB.prepare('SELECT paid_balance,daily_balance,daily_day FROM game_chip_wallets WHERE user_id=? AND game_id=?').bind(uid,game).first();
  const dailyDay=String(row && row.daily_day || '');
  const daily=dailyDay===today?Number(row.daily_balance||0):0;
  const paid=Number(row && row.paid_balance || 0);
  const main=await env.DB.prepare('SELECT coins FROM profiles WHERE user_id=?').bind(uid).first();
  return {paid,daily,balance:paid+daily,mainBalance:Number(main && main.coins || 0),dailyReady:dailyDay!==today};
}
// تغییر موجودی با optimistic version و ref یکتا؛ daily chips اول خرج می‌شوند.
async function changeGameChips(env, uid, game, delta, kind, ref, metadata='', creditBuckets=null) {
  await ensureGameChipWallet(env,uid,game);
  const amount=Math.trunc(Number(delta));
  if (!Number.isSafeInteger(amount) || amount===0 || !ref) return {ok:false,error:'تراکنش چیپ نامعتبر است'};
  const prior=await env.DB.prepare('SELECT paid_delta,daily_delta FROM game_chip_transactions WHERE ref=?').bind(ref).first();
  if (prior) return {ok:true,duplicate:true,dailyUsed:Math.max(0,-Number(prior.daily_delta||0)),paidUsed:Math.max(0,-Number(prior.paid_delta||0))};
  const today=gameDay();
  for(let attempt=0;attempt<4;attempt++){
    const row=await env.DB.prepare('SELECT paid_balance,daily_balance,daily_day,v FROM game_chip_wallets WHERE user_id=? AND game_id=?').bind(uid,game).first();
    if(!row) return {ok:false,error:'کیف پول بازی پیدا نشد'};
    const paid=Number(row.paid_balance||0), daily=String(row.daily_day||'')===today?Number(row.daily_balance||0):0;
    let nextPaid=paid,nextDaily=daily,dailyUsed=0,paidUsed=0;
    if(amount<0){
      const need=-amount;
      if(paid+daily<need) return {ok:false,error:'چیپ کافی برای این شرط نداری'};
      dailyUsed=Math.min(daily,need); paidUsed=need-dailyUsed;
      nextDaily=daily-dailyUsed; nextPaid=paid-paidUsed;
    }else{
      const creditDay=String(creditBuckets && creditBuckets.day || today);
      const d=creditDay===today?Math.max(0,Math.min(amount,Math.trunc(Number(creditBuckets && creditBuckets.daily)||0))):0;
      const p=amount-d;
      nextDaily=daily+d; nextPaid=paid+p; dailyUsed=d; paidUsed=p;
    }
    const upd=env.DB.prepare('UPDATE game_chip_wallets SET paid_balance=?,daily_balance=?,daily_day=?,v=v+1,updated_at=? WHERE user_id=? AND game_id=? AND v=? AND NOT EXISTS(SELECT 1 FROM game_chip_transactions WHERE ref=?)')
      .bind(nextPaid,nextDaily,today,nowS(),uid,game,row.v,ref);
    const tx=env.DB.prepare('INSERT INTO game_chip_transactions(ref,user_id,game_id,kind,delta,paid_delta,daily_delta,metadata,created_at) SELECT ?,?,?,?,?,?,?,?,? WHERE changes()=1')
      .bind(ref,uid,game,kind,amount,amount<0?-paidUsed:paidUsed,amount<0?-dailyUsed:dailyUsed,String(metadata||'').slice(0,300),nowS());
    const result=await env.DB.batch([upd,tx]);
    if(result[0] && result[0].meta && result[0].meta.changes===1) return {ok:true,dailyUsed,paidUsed};
    const dup=await env.DB.prepare('SELECT 1 x FROM game_chip_transactions WHERE ref=?').bind(ref).first();
    if(dup) return {ok:true,duplicate:true,dailyUsed:0,paidUsed:0};
  }
  return {ok:false,error:'تراکنش هم‌زمان بود؛ دوباره تلاش کن'};
}
async function buyGameChips(env, uid, game, packageId, ref) {
  const packs=await gameChipPackages(env,game), pack=packs.find(x=>x.id===packageId);
  if(!pack) return json({error:'بسته چیپ در دسترس نیست'},404);
  if(!/^[A-Za-z0-9:_-]{8,120}$/.test(String(ref||''))) return json({error:'شناسه خرید نامعتبر است'},400);
  await ensureGameChipWallet(env,uid,game);
  const prior=await env.DB.prepare('SELECT user_id,game_id FROM game_chip_transactions WHERE ref=?').bind(ref).first();
  if(prior){
    if(Number(prior.user_id)!==Number(uid) || prior.game_id!==game) return json({error:'شناسه خرید تکراری یا نامعتبر است'},409);
    return json({ok:true,duplicate:true,wallet:await readGameChipWallet(env,uid,game)});
  }
  const debit=env.DB.prepare('UPDATE profiles SET coins=coins-? WHERE user_id=? AND coins>=? AND NOT EXISTS(SELECT 1 FROM game_chip_transactions WHERE ref=?)')
    .bind(pack.price,uid,pack.price,ref);
  const credit=env.DB.prepare('UPDATE game_chip_wallets SET paid_balance=paid_balance+?,v=v+1,updated_at=? WHERE user_id=? AND game_id=? AND changes()=1')
    .bind(pack.chips,nowS(),uid,game);
  const tx=env.DB.prepare('INSERT INTO game_chip_transactions(ref,user_id,game_id,kind,delta,paid_delta,daily_delta,metadata,created_at) SELECT ?,?,?,\'purchase\',?,?,0,?,? WHERE changes()=1')
    .bind(ref,uid,game,pack.chips,pack.chips,JSON.stringify({package:pack.id,price:pack.price}),nowS());
  const result=await env.DB.batch([debit,credit,tx]);
  if(!result[0] || !result[0].meta || result[0].meta.changes!==1){
    const raced=await env.DB.prepare('SELECT user_id,game_id FROM game_chip_transactions WHERE ref=?').bind(ref).first();
    if(raced && Number(raced.user_id)===Number(uid) && raced.game_id===game) return json({ok:true,duplicate:true,wallet:await readGameChipWallet(env,uid,game)});
    if(raced) return json({error:'شناسه خرید تکراری یا نامعتبر است'},409);
    return json({error:'موجودی حساب اصلی برای خرید این بسته کافی نیست'},400);
  }
  return json({ok:true,package:pack,wallet:await readGameChipWallet(env,uid,game)});
}
async function gameChipsApi(path,b,user,env){
  const mi=await meInfo(env,user);
  if(mi.banned) return json({error:'حساب شما مسدود شده'},403);
  const uid=user.id,game=safeGameId(b.game||'bj');
  if(!game) return json({error:'شناسه بازی نامعتبر است'},400);
  if(path==='/game-chips/state'){
    const wallet=await readGameChipWallet(env,uid,game);
    const transactions=(await env.DB.prepare('SELECT kind,delta,created_at FROM game_chip_transactions WHERE user_id=? AND game_id=? ORDER BY created_at DESC,id DESC LIMIT 12').bind(uid,game).all()).results;
    return json({game,wallet,dailyGift:Number(GAME_DAILY_CHIPS[game]||0),packages:await gameChipPackages(env,game),transactions});
  }
  if(path==='/game-chips/claim-daily'){
    const gift=Math.max(0,Math.trunc(Number(GAME_DAILY_CHIPS[game]||0)));
    if(!gift) return json({error:'برای این بازی هدیه روزانه تعریف نشده'},400);
    await ensureGameChipWallet(env,uid,game);
    const day=gameDay(),ref='daily:'+game+':'+uid+':'+day;
    const upd=env.DB.prepare('UPDATE game_chip_wallets SET daily_balance=CASE WHEN daily_day=? THEN daily_balance+? ELSE ? END,daily_day=?,v=v+1,updated_at=? WHERE user_id=? AND game_id=? AND daily_day<>? AND NOT EXISTS(SELECT 1 FROM game_chip_transactions WHERE ref=?)')
      .bind(day,gift,gift,day,nowS(),uid,game,day,ref);
    const tx=env.DB.prepare('INSERT INTO game_chip_transactions(ref,user_id,game_id,kind,delta,paid_delta,daily_delta,metadata,created_at) SELECT ?,?,?,\'daily\',?,0,?,?,? WHERE changes()=1')
      .bind(ref,uid,game,gift,gift,day,nowS());
    const result=await env.DB.batch([upd,tx]);
    const changed=Number(result && result[0] && result[0].meta && result[0].meta.changes || 0);
    const wallet=await readGameChipWallet(env,uid,game);
    if(changed!==1) {
      if(String((await env.DB.prepare('SELECT daily_day FROM game_chip_wallets WHERE user_id=? AND game_id=?').bind(uid,game).first())?.daily_day||'')===day) return json({ok:true,alreadyClaimed:true,wallet});
      return json({error:'دریافت هدیه انجام نشد؛ دوباره تلاش کن.'},409);
    }
    return json({ok:true,wallet});
  }
  if(path==='/game-chips/buy') return await buyGameChips(env,uid,game,String(b.package||''),String(b.ref||''));
  return json({error:'bad request'},400);
}

// بسته‌های اولیه شارژ موجودی عمومی؛ مالک/سوپرادمین می‌تواند از پنل تغییرشان دهد.
const WALLET_PACKAGES_DEFAULT = [
  {id:'wallet_1000', name:'شروع', amount:1000, stars:25, enabled:true},
  {id:'wallet_2500', name:'اقتصادی', amount:2500, stars:50, enabled:true},
  {id:'wallet_6000', name:'متوسط', amount:6000, stars:100, enabled:true},
  {id:'wallet_15000', name:'بزرگ', amount:15000, stars:200, enabled:true},
  {id:'wallet_40000', name:'ویژه', amount:40000, stars:500, enabled:true}
];
async function walletPackages(env) {
  try {
    const row = await env.DB.prepare('SELECT v FROM settings WHERE k = ?').bind('walletPackages').first();
    if (row && row.v) {
      const parsed = JSON.parse(row.v);
      if (Array.isArray(parsed) && parsed.length === 5) return WALLET_PACKAGES_DEFAULT.map((d, i) => {
        const p = parsed[i] || {};
        return {id:d.id, name:String(p.name || d.name).slice(0,24), amount:Math.max(1,Math.min(100000000,Math.trunc(Number(p.amount)||d.amount))), stars:Math.max(1,Math.min(10000,Math.trunc(Number(p.stars)||d.stars))), enabled:p.enabled !== false};
      });
    }
  } catch (e) {}
  return WALLET_PACKAGES_DEFAULT.map(x => ({...x}));
}
// قیمت‌ها و جایزه‌ها از پنل مدیریت قابل ویرایشن؛ این‌ها مقدار پیش‌فرضن
const CFG_DEFAULT = {daily: 25, dailyPremium: 50, dailyVip: 100, adReward: 5, refReward: 50, premiumStars: 100, vipStars: 300, announce: '', disabled: '', maintenance: ''};
let CFG_CACHE = {at: 0, v: null};
async function cfg(env) {
  if (CFG_CACHE.v && Date.now() - CFG_CACHE.at < 15000) return CFG_CACHE.v;
  const v = Object.assign({}, CFG_DEFAULT);
  try {
    (await env.DB.prepare('SELECT k, v FROM settings').all()).results.forEach(x => {
      if (Object.hasOwn(CFG_DEFAULT, x.k)) v[x.k] = typeof CFG_DEFAULT[x.k] === 'number' ? Number(x.v) : String(x.v);
    });
  } catch (e) {}
  CFG_CACHE = {at: Date.now(), v};
  return v;
}
const tierOf = (p, now) => p.vip_until > now ? 2 : (p.premium_until > now ? 1 : 0); // ۰ عادی، ۱ پریمیوم، ۲ وی‌آی‌پی
const badge = t => t === 2 ? ' 👑' : t === 1 ? ' 💎' : '';
const ownerIds = env => String(env.ADMIN_IDS || '').split(',').map(s => s.trim()).filter(Boolean);
// نقش: 'owner' (آیدی‌های ADMIN_IDS)، 'super' سوپر ادمین، 'admin' ادمین، '' کاربر عادی
async function roleOf(env, uid) {
  if (ownerIds(env).includes(String(uid))) return 'owner';
  try { const r = await env.DB.prepare('SELECT role FROM admins WHERE user_id = ?').bind(uid).first(); return r ? r.role : ''; } catch (e) { return ''; }
}
async function meInfo(env, user) {
  const now = nowS();
  let p = await env.DB.prepare('SELECT * FROM profiles WHERE user_id = ?').bind(user.id).first();
  if (!p) { await env.DB.prepare('INSERT OR IGNORE INTO profiles(user_id) VALUES(?)').bind(user.id).run(); p = await env.DB.prepare('SELECT * FROM profiles WHERE user_id = ?').bind(user.id).first(); }
  if (now - (p.last_seen || 0) > 45) { // حضور آنلاین: حداکثر هر ۴۵ ثانیه یه‌بار نوشته می‌شه
    await env.DB.prepare('INSERT INTO users(id, first_name, username, created_at) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET first_name = excluded.first_name, username = excluded.username')
      .bind(user.id, user.first_name || '', user.username || '', now).run();
    await env.DB.prepare('UPDATE profiles SET last_seen = ? WHERE user_id = ?').bind(now, user.id).run();
    p.last_seen = now;
  }
  return {id: user.id, name: p.nick || user.first_name || 'بازیکن', tier: tierOf(p, now), banned: !!p.banned, prof: p};
}
async function gameGate(env, game, uid) {
  const C = await cfg(env);
  const msg = C.maintenance ? C.maintenance : (C.disabled.split(',').map(s => s.trim()).includes(game) ? 'این بازی فعلاً غیرفعاله' : '');
  if (!msg) return null;
  if (await roleOf(env, uid)) return null; // مدیرها برای تست می‌تونن بازی رو شروع کنن
  return json({error: msg}, C.maintenance ? 503 : 403);
}
// coins = قیمت با سکه، stars = قیمت با Telegram Stars، premium = فقط برای مشترک‌های پریمیوم
const CATALOG = {
  th_default: {kind: 'theme', name: 'کلاسیک'},
  th_ocean:   {kind: 'theme', name: 'اقیانوس', coins: 150},
  th_sunset:  {kind: 'theme', name: 'غروب', stars: 30},
  th_neon:    {kind: 'theme', name: 'نئون', stars: 50},
  th_royal:   {kind: 'theme', name: 'سلطنتی', stars: 75},
  th_gold:    {kind: 'theme', name: 'طلایی', premium: true},
  th_aurora:  {kind: 'theme', name: 'شفق (VIP)', vip: true},
  cb_default: {kind: 'back', name: 'کلاسیک'},
  cb_stripes: {kind: 'back', name: 'راه‌راه', coins: 100},
  cb_royal:   {kind: 'back', name: 'شاهی', stars: 25},
  cb_gold:    {kind: 'back', name: 'طلایی', premium: true},
  cb_aurora:  {kind: 'back', name: 'شفق (VIP)', vip: true}
};
const isFree = it => !(it.coins || it.stars || it.premium || it.vip);

function eventInfo() {
  if (!EVENT.title) return null;
  const fromTs = Date.parse(EVENT.from + 'T00:00:00Z') / 1000, toTs = Date.parse(EVENT.to + 'T23:59:59Z') / 1000;
  if (!Number.isFinite(fromTs) || !Number.isFinite(toTs)) return null;
  const n = nowS();
  return {title: EVENT.title, sponsor: EVENT.sponsor, prize: EVENT.prize, link: EVENT.link, from: EVENT.from, to: EVENT.to, fromTs, toTs,
    state: n < fromTs ? 'soon' : n > toTs ? 'over' : 'live'};
}
async function tgApi(env, method, body) {
  const r = await fetch('https://api.telegram.org/bot' + env.BOT_TOKEN + '/' + method, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
  return r.json();
}
// ثبت برد آنلاین (فقط وقتی حداقل دو آدم واقعی توی بازی بودن)
async function recordWins(env, r) {
  try {
    if (r.players.filter(p => p.id > 0).length < 2 || r.st.w === null || r.st.w === 'draw') return;
    const win = (r.game === 'hokm' || r.game === 'sholam') ? r.players.filter((p, i) => i % 2 === r.st.w) : [r.players[r.st.w]];
    const day = Math.floor(nowS() / 86400);
    for (const p of win) if (p && p.id > 0) {
      await env.DB.prepare('INSERT OR IGNORE INTO users(id, first_name, username, created_at) VALUES(?,?,?,?)').bind(p.id, p.name || '', '', nowS()).run();
      await env.DB.prepare('INSERT INTO wins(day, user_id, game, n) VALUES(?,?,?,1) ON CONFLICT(day, user_id, game) DO UPDATE SET n = n + 1').bind(day, p.id, r.game).run();
    }
  } catch (e) {}
}
async function finish(env, r, res) {
  if (res.status === 200 && r.status === 'done') await recordWins(env, r);
  return res;
}
async function winboard(url, env) {
  const scope = url.searchParams.get('scope') === 'event' ? 'event' : 'week', day = Math.floor(nowS() / 86400);
  let from = day - 6, to = day, games = Object.keys(MP);
  const ev = eventInfo();
  if (scope === 'event') {
    if (!ev) return json({rows: [], event: null});
    from = Math.floor(ev.fromTs / 86400); to = Math.floor(ev.toTs / 86400); games = EVENT.games.filter(g => Object.hasOwn(MP, g));
  }
  const r = await env.DB.prepare('SELECT u.first_name AS name, SUM(w.n) AS n FROM wins w JOIN users u ON u.id = w.user_id WHERE w.day >= ? AND w.day <= ? AND w.game IN (' + games.map(() => '?').join(',') + ') GROUP BY w.user_id ORDER BY n DESC LIMIT 20')
    .bind(from, to, ...games).all();
  return json({rows: r.results, event: scope === 'event' ? ev : null});
}
async function deliver(env, uid, item, exp) {
  await env.DB.prepare('INSERT OR IGNORE INTO profiles(user_id) VALUES(?)').bind(uid).run();
  if (item === 'premium') await env.DB.prepare('UPDATE profiles SET premium_until = MAX(premium_until, ?) WHERE user_id = ?').bind(exp || nowS() + PREMIUM.period, uid).run();
  else if (item === 'vip') await env.DB.prepare('UPDATE profiles SET vip_until = MAX(vip_until, ?) WHERE user_id = ?').bind(exp || nowS() + PREMIUM.period, uid).run();
  else if (Object.hasOwn(CATALOG, item)) await env.DB.prepare('INSERT OR IGNORE INTO inventory(user_id, item) VALUES(?,?)').bind(uid, item).run();
}
// وب‌هوک تلگرام: تأیید خرید و تحویل آیتم
async function botHook(req, env) {
  if (!env.WEBHOOK_SECRET || req.headers.get('X-Telegram-Bot-Api-Secret-Token') !== env.WEBHOOK_SECRET) return new Response('forbidden', {status: 403});
  try {
    const u = await req.json();
    if (u.pre_checkout_query) {
      const q = u.pre_checkout_query, parts = String(q.invoice_payload).split('|');
      let ok = false;
      if (parts[0] === 'wallet' && parts.length === 3) {
        const orderId = parts[1], uid = Number(parts[2]);
        const order = await env.DB.prepare('SELECT user_id, stars, status FROM wallet_orders WHERE id = ?').bind(orderId).first();
        ok = !!(order && order.status === 'pending' && Number(order.user_id) === Number(q.from.id) && uid === Number(q.from.id) && q.currency === 'XTR' && Number(q.total_amount) === Number(order.stars));
      } else {
        const [item, uid] = parts;
        const C = await cfg(env);
        const it = item === 'premium' ? {stars: C.premiumStars} : item === 'vip' ? {stars: C.vipStars} : CATALOG[item];
        ok = !!(it && it.stars && Number(uid) === q.from.id && q.currency === 'XTR' && q.total_amount === it.stars);
      }
      await tgApi(env, 'answerPreCheckoutQuery', ok ? {pre_checkout_query_id: q.id, ok: true} : {pre_checkout_query_id: q.id, ok: false, error_message: 'این خرید معتبر نیست'});
    } else if (u.message && u.message.successful_payment) {
      const sp = u.message.successful_payment, payload = String(sp.invoice_payload), parts = payload.split('|');
      if (parts[0] === 'wallet' && parts.length === 3) {
        const orderId = parts[1], uid = Number(parts[2]);
        const order = await env.DB.prepare("SELECT user_id, amount, stars, status FROM wallet_orders WHERE id = ?").bind(orderId).first();
        if (!order || Number(order.user_id) !== uid || uid !== Number(u.message.from && u.message.from.id) || Number(order.stars) !== Number(sp.total_amount) || sp.currency !== 'XTR') throw new Error('invalid wallet payment');
        if (order.status !== 'paid') {
          await env.DB.batch([
            env.DB.prepare('INSERT OR IGNORE INTO wallet_transactions(ref, charge_id, order_id, user_id, amount, stars, created_at) VALUES(?,?,?,?,?,?,?)')
              .bind('telegram:' + sp.telegram_payment_charge_id, sp.telegram_payment_charge_id, orderId, uid, order.amount, sp.total_amount, nowS()),
            env.DB.prepare('UPDATE profiles SET coins = coins + ? WHERE user_id = ? AND changes() = 1').bind(order.amount, uid),
            env.DB.prepare("UPDATE wallet_orders SET status = 'paid', paid_at = ? WHERE id = ? AND status = 'pending' AND EXISTS (SELECT 1 FROM wallet_transactions WHERE order_id = ? AND charge_id = ?)").bind(nowS(), orderId, orderId, sp.telegram_payment_charge_id)
          ]);
        }
      } else {
        const [item, uid] = parts, exp = sp.subscription_expiration_date || 0;
        await deliver(env, Number(uid), item, exp);
        await env.DB.prepare('INSERT OR IGNORE INTO payments(charge, exp, user_id, item, stars, created_at) VALUES(?,?,?,?,?,?)')
          .bind(sp.telegram_payment_charge_id, exp, Number(uid), item, sp.total_amount, nowS()).run();
      }
    }
  } catch (e) { return new Response('error', {status: 500}); }
  return new Response('ok');
}
// یک‌بار این آدرس رو توی مرورگر باز کن تا تلگرام خریدها رو به Worker بفرسته
async function setupHook(url, env) {
  if (!env.WEBHOOK_SECRET || url.searchParams.get('key') !== env.WEBHOOK_SECRET) return json({error: 'forbidden'}, 403);
  return json(await tgApi(env, 'setWebhook', {url: url.origin + '/bot', secret_token: env.WEBHOOK_SECRET, allowed_updates: ['pre_checkout_query', 'message']}));
}
async function walletApi(path, b, user, env) {
  const mi = await meInfo(env, user), uid = user.id;
  if (mi.banned) return json({error: 'حساب شما مسدود شده'}, 403);
  if (path === '/wallet/state') {
    const p = await env.DB.prepare('SELECT coins FROM profiles WHERE user_id = ?').bind(uid).first();
    const tx = (await env.DB.prepare('SELECT amount, stars, created_at FROM wallet_transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 20').bind(uid).all()).results;
    return json({balance: Number(p && p.coins || 0), packages: (await walletPackages(env)).filter(x => x.enabled), transactions: tx});
  }
  if (path === '/wallet/buy') {
    const packs = await walletPackages(env), pack = packs.find(x => x.id === String(b.package || '') && x.enabled);
    if (!pack) return json({error:'این بسته فعلاً در دسترس نیست'}, 404);
    const orderId = crypto.randomUUID().replace(/-/g, '');
    await env.DB.prepare("INSERT INTO wallet_orders(id,user_id,package_id,amount,stars,status,created_at) VALUES(?,?,?,?,?,'pending',?)")
      .bind(orderId, uid, pack.id, pack.amount, pack.stars, nowS()).run();
    const invoice = await tgApi(env, 'createInvoiceLink', {title:'شارژ موجودی گیمیتور', description:pack.amount.toLocaleString('en-US') + ' موجودی برای حساب گیمیتور', payload:'wallet|' + orderId + '|' + uid, currency:'XTR', prices:[{label:pack.name + ' · ' + pack.amount + ' موجودی', amount:pack.stars}]});
    if (!invoice || !invoice.ok || !invoice.result) {
      await env.DB.prepare("UPDATE wallet_orders SET status = 'failed' WHERE id = ? AND status = 'pending'").bind(orderId).run();
      return json({error:'ساخت فاکتور پرداخت ناموفق بود'}, 502);
    }
    return json({link:invoice.result, amount:pack.amount, stars:pack.stars});
  }
  return json({error:'bad request'}, 400);
}

async function shopApi(path, b, user, env) {
  const C = await cfg(env), mi = await meInfo(env, user), uid = user.id, now = nowS(), day = Math.floor(now / 86400);
  if (mi.banned) return json({error: 'حساب شما مسدود شده'}, 403);
  const prof = () => env.DB.prepare('SELECT * FROM profiles WHERE user_id = ?').bind(uid).first();
  const owned = async () => (await env.DB.prepare('SELECT item FROM inventory WHERE user_id = ?').bind(uid).all()).results.map(x => x.item);
  const state = async () => {
    const p = await prof(), inv = await owned(), tier = tierOf(p, now), premium = tier > 0;
    const has = id => { const c = CATALOG[id]; return isFree(c) || inv.includes(id) || (c.premium && premium) || (c.vip && tier === 2); };
    const eq = id => has(id) ? id : id.slice(0, 3) + 'default';
    return {
      coins: p.coins, theme: eq(p.theme), back: eq(p.back), premium, vip: tier === 2, tier, premiumUntil: p.premium_until, vipUntil: p.vip_until,
      premiumStars: C.premiumStars, vipStars: C.vipStars,
      owned: Object.keys(CATALOG).filter(has),
      catalog: Object.entries(CATALOG).map(([id, c]) => ({id, kind: c.kind, name: c.name, coins: c.coins || 0, stars: c.stars || 0, premium: !!c.premium, vip: !!c.vip})),
      daily: {ready: now - p.last_daily >= 72000, amount: tier === 2 ? C.dailyVip : premium ? C.dailyPremium : C.daily},
      ads: {left: premium ? 0 : Math.max(0, AD_DAILY_MAX - (p.ad_day === day ? p.ad_n : 0)), reward: C.adReward},
      refs: p.refs, refReward: C.refReward, uid, event: eventInfo()
    };
  };
  const p = mi.prof, tier = mi.tier;
  if (path === '/shop/state') return json(await state());
  if (path === '/daily') {
    const amount = tier === 2 ? C.dailyVip : tier === 1 ? C.dailyPremium : C.daily;
    const r = await env.DB.prepare('UPDATE profiles SET coins = coins + ?, last_daily = ? WHERE user_id = ? AND ? - last_daily >= 72000').bind(amount, now, uid, now).run();
    if (!r.meta.changes) return json({error: 'جایزه‌ی امروزت رو گرفتی، بعداً بیا'}, 400);
    return json({ok: true, state: await state()});
  }
  if (path === '/ad/reward') {
    if (tier > 0) return json({error: 'پریمیوم و VIP تبلیغ ندارن'}, 400);
    const n = p.ad_day === day ? p.ad_n : 0;
    if (n >= AD_DAILY_MAX) return json({error: 'سقف جایزه‌ی تبلیغ امروز تموم شد'}, 400);
    if (now - p.ad_last < 45) return json({error: 'کمی صبر کن و دوباره امتحان کن'}, 400);
    await env.DB.prepare('UPDATE profiles SET coins = coins + ?, ad_day = ?, ad_n = ?, ad_last = ? WHERE user_id = ?').bind(C.adReward, day, n + 1, now, uid).run();
    return json({ok: true, state: await state()});
  }
  if (path === '/ref') {
    const inv = Number(b.inviter), me = await env.DB.prepare('SELECT created_at FROM users WHERE id = ?').bind(uid).first();
    if (!Number.isInteger(inv) || inv <= 0 || inv === uid || !me || now - me.created_at > 600) return json({ok: false});
    if (!(await env.DB.prepare('SELECT user_id FROM profiles WHERE user_id = ?').bind(inv).first())) return json({ok: false});
    const r = await env.DB.prepare('UPDATE profiles SET ref_by = ?, coins = coins + ? WHERE user_id = ? AND ref_by = 0').bind(inv, C.refReward, uid).run();
    if (!r.meta.changes) return json({ok: false});
    await env.DB.prepare('UPDATE profiles SET coins = coins + ?, refs = refs + 1 WHERE user_id = ?').bind(C.refReward, inv).run();
    return json({ok: true});
  }
  if (path === '/shop/equip') {
    const it = CATALOG[b.item];
    if (!it) return json({error: 'آیتم پیدا نشد'}, 404);
    if (!(await state()).owned.includes(b.item)) return json({error: 'این آیتم رو نداری'}, 400);
    await env.DB.prepare('UPDATE profiles SET ' + (it.kind === 'theme' ? 'theme' : 'back') + ' = ? WHERE user_id = ?').bind(b.item, uid).run();
    return json({ok: true, state: await state()});
  }
  if (path === '/shop/buy') {
    if (b.item === 'premium' || b.item === 'vip') {
      const vip = b.item === 'vip';
      const r = await tgApi(env, 'createInvoiceLink', {
        title: vip ? 'VIP گیمیتور' : 'پریمیوم گیمیتور',
        description: vip ? 'یک ماه VIP: همه‌ی امکانات پریمیوم، تاج 👑، ورود ویژه، آیتم‌های اختصاصی و جایزه‌ی روزانه‌ی ۴ برابر' : 'یک ماه بدون تبلیغ، چت خصوصی، نشان 💎، ورود ویژه، جایزه‌ی روزانه دو برابر، تم و پشت‌کارت طلایی',
        payload: b.item + '|' + uid, currency: 'XTR', prices: [{label: vip ? 'VIP ماهانه' : 'پریمیوم ماهانه', amount: vip ? C.vipStars : C.premiumStars}], subscription_period: PREMIUM.period});
      return r.ok ? json({link: r.result}) : json({error: 'ساخت فاکتور ناموفق بود'}, 502);
    }
    const it = CATALOG[b.item];
    if (!it) return json({error: 'آیتم پیدا نشد'}, 404);
    if ((await state()).owned.includes(b.item)) return json({error: 'این آیتم رو داری'}, 400);
    if (it.premium || it.vip) return json({error: it.vip ? 'این آیتم مخصوص VIP هست' : 'این آیتم مخصوص پریمیومه'}, 400);
    if (it.coins) {
      const r = await env.DB.prepare('UPDATE profiles SET coins = coins - ? WHERE user_id = ? AND coins >= ?').bind(it.coins, uid, it.coins).run();
      if (!r.meta.changes) return json({error: 'سکه‌ی کافی نداری'}, 400);
      await env.DB.prepare('INSERT OR IGNORE INTO inventory(user_id, item) VALUES(?,?)').bind(uid, b.item).run();
      return json({ok: true, state: await state()});
    }
    const r = await tgApi(env, 'createInvoiceLink', {title: it.name, description: 'آیتم ظاهری گیمیتور', payload: b.item + '|' + uid, currency: 'XTR', prices: [{label: it.name, amount: it.stars}]});
    return r.ok ? json({link: r.result}) : json({error: 'ساخت فاکتور ناموفق بود'}, 502);
  }
  return json({error: 'bad request'}, 400);
}

/* ---------- اتاق انتظار، آنلاین‌ها، چت، پروفایل، بنر، مدیریت ---------- */
async function presenceApi(b, user, env) {
  const mi = await meInfo(env, user);
  const c = (await env.DB.prepare('SELECT COUNT(*) c FROM profiles WHERE last_seen > ?').bind(nowS() - 120).first()).c;
  return json({ok: true, tier: mi.tier, banned: mi.banned, online: c});
}
async function publicConfig(env) {
  const C = await cfg(env);
  return {announce: C.announce, maintenance: C.maintenance, disabled: C.disabled.split(',').map(s => s.trim()).filter(Boolean)};
}
// اتاق انتظار: کسایی که منتظر حریفن + آنلاین‌ها
async function lobbyApi(path, b, user, env) {
  const mi = await meInfo(env, user), now = nowS();
  if (mi.banned) return json({error: 'حساب شما مسدود شده'}, 403);
  if (path !== '/lobby/list') return json({error: 'bad request'}, 400);
  const rows = (await env.DB.prepare("SELECT id, game, players FROM rooms WHERE id LIKE 'Q%' AND status = 'waiting' AND updated_at > ? ORDER BY updated_at DESC LIMIT 40").bind(now - 30).all()).results;
  const waiting = rows.map(r => {
    const ps = JSON.parse(r.players), h = ps[0] || {};
    return {code: r.id, game: r.game, host: h.name || '', hostId: h.id, tier: h.tier || 0, players: ps.length, max: MP[r.game] ? MP[r.game].max : 2, mine: ps.some(p => p.id === user.id)};
  });
  const on = (await env.DB.prepare('SELECT p.user_id id, p.nick, p.premium_until pu, p.vip_until vu, u.first_name fn FROM profiles p LEFT JOIN users u ON u.id = p.user_id WHERE p.last_seen > ? ORDER BY p.last_seen DESC LIMIT 40').bind(now - 120).all()).results;
  const count = (await env.DB.prepare('SELECT COUNT(*) c FROM profiles WHERE last_seen > ?').bind(now - 120).first()).c;
  return json({waiting, online: on.map(x => ({id: x.id, name: x.nick || x.fn || 'بازیکن', tier: x.vu > now ? 2 : x.pu > now ? 1 : 0})), count});
}

const CHAT_MAX = 300;
async function chatApi(path, b, user, env) {
  const mi = await meInfo(env, user), p = mi.prof, now = nowS();
  if (mi.banned) return json({error: 'حساب شما مسدود شده'}, 403);
  if (path === '/chat/inbox') {
    const rows = (await env.DB.prepare("SELECT room, MAX(id) mid FROM chat WHERE room LIKE 'dm:%' AND (room LIKE ? OR room LIKE ?) GROUP BY room ORDER BY mid DESC LIMIT 30").bind('dm:' + user.id + ':%', 'dm:%:' + user.id).all()).results;
    const out = [];
    for (const r of rows) {
      const m = await env.DB.prepare('SELECT uid, text, ts FROM chat WHERE id = ?').bind(r.mid).first();
      const ids = r.room.split(':').slice(1).map(Number), peer = ids[0] === user.id ? ids[1] : ids[0];
      const pn = await env.DB.prepare('SELECT p.nick, p.premium_until pu, p.vip_until vu, u.first_name fn FROM profiles p LEFT JOIN users u ON u.id = p.user_id WHERE p.user_id = ?').bind(peer).first();
      const rd = await env.DB.prepare('SELECT last_id FROM dm_read WHERE uid = ? AND room = ?').bind(user.id, r.room).first();
      out.push({peer, name: pn ? (pn.nick || pn.fn || 'کاربر') : 'کاربر', tier: pn ? (pn.vu > now ? 2 : pn.pu > now ? 1 : 0) : 0, text: m.text, mine: m.uid === user.id, ts: m.ts, unread: m.uid !== user.id && r.mid > (rd ? rd.last_id : 0)});
    }
    return json({inbox: out, tier: mi.tier});
  }
  const room = String(b.room || 'public');
  let peer = 0;
  if (room !== 'public') {
    const m = /^dm:(\d{1,15})$/.exec(room);
    peer = m ? Number(m[1]) : 0;
    if (!peer || peer === user.id) return json({error: 'گفتگو نامعتبره'}, 400);
  }
  const key = room === 'public' ? 'public' : 'dm:' + Math.min(user.id, peer) + ':' + Math.max(user.id, peer);
  const list = async (after, limit) => {
    const r = (await env.DB.prepare('SELECT id, uid, name, tier, kind, text, ts FROM chat WHERE room = ? AND id > ? ORDER BY id DESC LIMIT ?').bind(key, after, limit).all()).results.reverse();
    if (peer && r.length) await env.DB.prepare('INSERT INTO dm_read(uid, room, last_id) VALUES(?,?,?) ON CONFLICT(uid, room) DO UPDATE SET last_id = excluded.last_id').bind(user.id, key, r[r.length - 1].id).run();
    return r;
  };
  if (path === '/chat/join') {
    // ورود پریمیوم و VIP به چت عمومی برای همه اعلام می‌شه (حداکثر هر ۱۰ دقیقه)
    if (key === 'public' && mi.tier > 0 && now - (p.chat_join || 0) > 600) {
      await env.DB.prepare('INSERT INTO chat(room, uid, name, tier, kind, text, ts) VALUES(?,?,?,?,1,?,?)').bind('public', user.id, mi.name, mi.tier, '', now).run();
      await env.DB.prepare('UPDATE profiles SET chat_join = ? WHERE user_id = ?').bind(now, user.id).run();
    }
    return json({msgs: await list(0, 40), tier: mi.tier, me: user.id});
  }
  if (path === '/chat/list') return json({msgs: await list(Math.max(0, Number(b.after) || 0), 60), tier: mi.tier, me: user.id});
  if (path === '/chat/send') {
    const text = String(b.text || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, CHAT_MAX);
    if (!text) return json({error: 'پیام خالیه'}, 400);
    if (p.muted_until > now) return json({error: 'تا ' + Math.ceil((p.muted_until - now) / 60) + ' دقیقه‌ی دیگه نمی‌تونی پیام بدی'}, 403);
    if (now - (p.last_msg || 0) < 2) return json({error: 'آروم‌تر! چند ثانیه صبر کن'}, 429);
    if (peer) {
      if (!(await env.DB.prepare('SELECT user_id FROM profiles WHERE user_id = ?').bind(peer).first())) return json({error: 'کاربر پیدا نشد'}, 404);
      if (await env.DB.prepare('SELECT 1 x FROM blocks WHERE user_id = ? AND blocked = ?').bind(peer, user.id).first()) return json({error: 'این کاربر پیام‌های تو رو نمی‌گیره'}, 403);
      const replied = await env.DB.prepare('SELECT 1 x FROM chat WHERE room = ? AND uid = ? LIMIT 1').bind(key, peer).first();
      if (mi.tier === 0 && !replied) return json({error: 'پیام خصوصی مخصوص کاربرای پریمیوم و VIP هست (جواب دادن به پیام‌ها رایگانه)', premium: true}, 403);
    }
    await env.DB.prepare('INSERT INTO chat(room, uid, name, tier, kind, text, ts) VALUES(?,?,?,?,0,?,?)').bind(key, user.id, mi.name, mi.tier, text, now).run();
    await env.DB.prepare('UPDATE profiles SET last_msg = ? WHERE user_id = ?').bind(now, user.id).run();
    if (Math.random() < .02) await env.DB.prepare('DELETE FROM chat WHERE ts < ?').bind(now - 3 * 86400).run();
    return json({msgs: await list(Math.max(0, Number(b.after) || 0), 60), tier: mi.tier, me: user.id});
  }
  return json({error: 'bad request'}, 400);
}

const NICK_RE = /^[A-Za-z0-9_\u0600-\u06FF]{3,16}$/;
const NICK_BAD = ['admin', 'support', 'telegram', 'moderator', 'ادمین', 'پشتیبان', 'مدیر'];
const nickError = (staff, nick) => !NICK_RE.test(nick) ? 'نیک‌نیم باید ۳ تا ۱۶ حرف باشه و فقط حروف فارسی یا انگلیسی، عدد و _ داشته باشه'
  : (!staff && NICK_BAD.some(w => nick.toLowerCase().includes(w))) ? 'این نیک‌نیم مجاز نیست' : null;
async function profileApi(path, b, user, env) {
  const mi = await meInfo(env, user), p = mi.prof, now = nowS();
  if (mi.banned) return json({error: 'حساب شما مسدود شده'}, 403);
  const winsOf = async id => {
    const r = (await env.DB.prepare('SELECT game, SUM(n) n FROM wins WHERE user_id = ? GROUP BY game').bind(id).all()).results;
    return {wins: Object.fromEntries(r.map(x => [x.game, x.n])), total: r.reduce((a, x) => a + x.n, 0)};
  };
  if (path === '/profile/me') {
    const u = await env.DB.prepare('SELECT created_at FROM users WHERE id = ?').bind(user.id).first(), role = await roleOf(env, user.id);
    return json(Object.assign({
      id: user.id, name: user.first_name || '', nick: p.nick || '', display: mi.name, tier: mi.tier, premiumUntil: p.premium_until, vipUntil: p.vip_until,
      coins: p.coins, refs: p.refs, joined: u ? u.created_at : now, nickWait: p.nick ? Math.max(0, (p.nick_at || 0) + 7 * 86400 - now) : 0, admin: !!role, role
    }, await winsOf(user.id)));
  }
  if (path === '/profile/nick') {
    const nick = String(b.nick || '').trim(), bad = nickError(!!(await roleOf(env, user.id)), nick);
    if (bad) return json({error: bad}, 400);
    if (p.nick && now - (p.nick_at || 0) < 7 * 86400) return json({error: 'هر ۷ روز فقط یه‌بار می‌تونی نیک‌نیم رو عوض کنی'}, 429);
    if (await env.DB.prepare('SELECT 1 x FROM profiles WHERE nick = ? COLLATE NOCASE AND user_id != ?').bind(nick, user.id).first()) return json({error: 'این نیک‌نیم قبلاً گرفته شده'}, 409);
    try { await env.DB.prepare('UPDATE profiles SET nick = ?, nick_at = ? WHERE user_id = ?').bind(nick, now, user.id).run(); }
    catch (e) { return json({error: 'این نیک‌نیم قبلاً گرفته شده'}, 409); }
    return json({ok: true, nick});
  }
  const id = Number(b.id);
  if (path === '/profile/view') {
    if (!Number.isInteger(id) || id <= 0) return json({error: 'کاربر پیدا نشد'}, 404);
    const q = await env.DB.prepare('SELECT p.nick, p.premium_until pu, p.vip_until vu, p.last_seen ls, u.first_name fn, u.created_at ca FROM profiles p LEFT JOIN users u ON u.id = p.user_id WHERE p.user_id = ?').bind(id).first();
    if (!q) return json({error: 'کاربر پیدا نشد'}, 404);
    const blocked = !!(await env.DB.prepare('SELECT 1 x FROM blocks WHERE user_id = ? AND blocked = ?').bind(user.id, id).first());
    return json(Object.assign({id, name: q.nick || q.fn || 'بازیکن', hasNick: !!q.nick, tier: q.vu > now ? 2 : q.pu > now ? 1 : 0, online: (q.ls || 0) > now - 120, joined: q.ca, blocked, me: id === user.id}, await winsOf(id)));
  }
  if (path === '/profile/block') {
    if (!Number.isInteger(id) || id <= 0 || id === user.id) return json({error: 'نامعتبر'}, 400);
    if (b.on) await env.DB.prepare('INSERT OR IGNORE INTO blocks(user_id, blocked) VALUES(?,?)').bind(user.id, id).run();
    else await env.DB.prepare('DELETE FROM blocks WHERE user_id = ? AND blocked = ?').bind(user.id, id).run();
    return json({ok: true});
  }
  if (path === '/profile/report') {
    if (!Number.isInteger(id) || id <= 0 || id === user.id) return json({error: 'نامعتبر'}, 400);
    await env.DB.prepare('INSERT INTO reports(uid, target, reason, ts, done) VALUES(?,?,?,?,0)').bind(user.id, id, String(b.reason || '').slice(0, 200), now).run();
    return json({ok: true});
  }
  return json({error: 'bad request'}, 400);
}

// بنرهای تبلیغاتی (پریمیوم و VIP بنر نمی‌بینن)
async function bannerApi(path, b, user, env) {
  const mi = await meInfo(env, user), now = nowS();
  if (path === '/banners') {
    // مدیرها برای بررسی تبلیغ‌های ثبت‌شده، حتی اگر حسابشان پریمیوم/VIP باشد، نسخه‌ی نمایشی را می‌بینند.
    const isAdmin = !!(await roleOf(env, user.id));
    if (mi.tier > 0 && !isAdmin) return json({banners: [], tier: mi.tier});
    const r = (await env.DB.prepare('SELECT id, title, sub, img, link, games, color, slot FROM banners WHERE active = 1 AND (ends = 0 OR ends > ?) ORDER BY id').bind(now).all()).results;
    return json({banners: r, tier: mi.tier, preview: isAdmin});
  }
  const id = Number(b.id);
  if (Number.isInteger(id) && id > 0) await env.DB.prepare('UPDATE banners SET ' + (b.kind === 'click' ? 'clicks = clicks + 1' : 'views = views + 1') + ' WHERE id = ?').bind(id).run();
  return json({ok: true});
}

// پنل مدیریت: فقط برای آیدی‌هایی که توی ADMIN_IDS هستن
const okUrl = u => u === '' || /^https:\/\/[^\s<>"']{3,500}$/.test(u);
async function adminApi(path, b, user, env) {
  const role = await roleOf(env, user.id);
  if (!role) return json({error: 'دسترسی نداری'}, 403);
  const now = nowS(), uid = Number(b.id);
  const one = (sql, ...a) => env.DB.prepare(sql).bind(...a).first();
  const all = async (sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results;
  const run = (sql, ...a) => env.DB.prepare(sql).bind(...a).run();
  const ensure = () => run('INSERT OR IGNORE INTO profiles(user_id) VALUES(?)', uid);
  const needUser = () => !Number.isInteger(uid) || uid <= 0;
  if (path === '/admin/stats') {
    const c = async (sql, ...a) => (await one(sql, ...a)).c;
    return json({
      users: await c('SELECT COUNT(*) c FROM users'), new24: await c('SELECT COUNT(*) c FROM users WHERE created_at > ?', now - 86400),
      online: await c('SELECT COUNT(*) c FROM profiles WHERE last_seen > ?', now - 120), active24: await c('SELECT COUNT(*) c FROM profiles WHERE last_seen > ?', now - 86400),
      premium: await c('SELECT COUNT(*) c FROM profiles WHERE premium_until > ? AND vip_until <= ?', now, now), vip: await c('SELECT COUNT(*) c FROM profiles WHERE vip_until > ?', now),
      playing: await c("SELECT COUNT(*) c FROM rooms WHERE status = 'playing'"), waiting: await c("SELECT COUNT(*) c FROM rooms WHERE status = 'waiting'"),
      stars: await c('SELECT COALESCE(SUM(stars), 0) c FROM payments'), msgs24: await c('SELECT COUNT(*) c FROM chat WHERE ts > ? AND kind = 0', now - 86400),
      reports: await c('SELECT COUNT(*) c FROM reports WHERE done = 0'), wins7: await c('SELECT COALESCE(SUM(n), 0) c FROM wins WHERE day >= ?', Math.floor(now / 86400) - 6)
    });
  }
  if (path === '/admin/users') {
    const q = String(b.q || '').trim().slice(0, 40), like = '%' + q.replace(/[%_]/g, '') + '%', off = Math.max(0, Number(b.offset) || 0);
    const rows = await all("SELECT u.id, u.first_name, u.username, u.created_at, p.nick, p.coins, p.premium_until pu, p.vip_until vu, p.last_seen ls, p.banned, p.muted_until mu FROM users u LEFT JOIN profiles p ON p.user_id = u.id WHERE (? = '' OR u.first_name LIKE ? OR u.username LIKE ? OR p.nick LIKE ? OR CAST(u.id AS TEXT) = ?) ORDER BY COALESCE(p.last_seen, 0) DESC LIMIT 25 OFFSET ?", q, like, like, like, q, off);
    return json({users: rows.map(x => ({id: x.id, name: x.nick || x.first_name || '', first: x.first_name, username: x.username, nick: x.nick || '', joined: x.created_at, coins: x.coins || 0,
      tier: x.vu > now ? 2 : x.pu > now ? 1 : 0, online: (x.ls || 0) > now - 120, last: x.ls || 0, banned: !!x.banned, muted: (x.mu || 0) > now}))});
  }
  if (path === '/admin/user') {
    if (needUser()) return json({error: 'آیدی نامعتبر'}, 400);
    const u = await one('SELECT u.id, u.first_name, u.username, u.created_at, p.nick, p.coins, p.premium_until, p.vip_until, p.last_seen, p.banned, p.muted_until, p.refs, p.ref_by, p.theme, p.back FROM users u LEFT JOIN profiles p ON p.user_id = u.id WHERE u.id = ?', uid);
    if (!u) return json({error: 'کاربر پیدا نشد'}, 404);
    return json({user: u,
      wins: await all('SELECT game, SUM(n) n FROM wins WHERE user_id = ? GROUP BY game', uid),
      scores: await all('SELECT game, best FROM scores WHERE user_id = ?', uid),
      payments: await all('SELECT item, stars, created_at FROM payments WHERE user_id = ? ORDER BY created_at DESC LIMIT 10', uid),
      rooms: await all('SELECT id, game, status, updated_at FROM rooms WHERE players LIKE ? ORDER BY updated_at DESC LIMIT 10', '%"id":' + uid + ',%')});
  }
  if (path === '/admin/grant') {
    if (needUser()) return json({error: 'آیدی نامعتبر'}, 400);
    await ensure();
    const col = b.tier === 'vip' ? 'vip_until' : 'premium_until', days = Math.max(0, Math.min(3650, Number(b.days) || 0));
    if (days === 0) await run('UPDATE profiles SET ' + col + ' = 0 WHERE user_id = ?', uid);
    else await run('UPDATE profiles SET ' + col + ' = MAX(' + col + ', ?) + ? WHERE user_id = ?', now, days * 86400, uid);
    return json({ok: true});
  }
  if (path === '/admin/coins') {
    if (needUser()) return json({error: 'آیدی نامعتبر'}, 400);
    await ensure();
    await run('UPDATE profiles SET coins = MAX(0, coins + ?) WHERE user_id = ?', Math.max(-1e6, Math.min(1e6, Math.trunc(Number(b.delta) || 0))), uid);
    return json({ok: true});
  }
  if (path === '/admin/nick') {
    if (needUser()) return json({error: 'آیدی نامعتبر'}, 400);
    await ensure();
    const nick = String(b.nick || '').trim();
    if (nick === '') { await run('UPDATE profiles SET nick = NULL WHERE user_id = ?', uid); return json({ok: true}); }
    if (!NICK_RE.test(nick)) return json({error: 'نیک‌نیم نامعتبره'}, 400);
    if (await one('SELECT 1 x FROM profiles WHERE nick = ? COLLATE NOCASE AND user_id != ?', nick, uid)) return json({error: 'این نیک‌نیم قبلاً گرفته شده'}, 409);
    await run('UPDATE profiles SET nick = ?, nick_at = ? WHERE user_id = ?', nick, now, uid);
    return json({ok: true});
  }
  if (path === '/admin/mute') {
    if (needUser()) return json({error: 'آیدی نامعتبر'}, 400);
    await ensure();
    const h = Math.max(0, Math.min(24 * 365, Number(b.hours) || 0));
    await run('UPDATE profiles SET muted_until = ? WHERE user_id = ?', h ? now + h * 3600 : 0, uid);
    return json({ok: true});
  }
  if (path === '/admin/ban') {
    if (needUser()) return json({error: 'آیدی نامعتبر'}, 400);
    await ensure();
    await run('UPDATE profiles SET banned = ? WHERE user_id = ?', b.on ? 1 : 0, uid);
    return json({ok: true});
  }
  if (path === '/admin/rooms') {
    const rows = await all("SELECT id, game, status, players, updated_at FROM rooms WHERE status IN ('waiting','playing') ORDER BY updated_at DESC LIMIT 50");
    return json({rooms: rows.map(r => ({code: r.id, game: r.game, status: r.status, updated: r.updated_at, players: JSON.parse(r.players).map(p => p.name)}))});
  }
  if (path === '/admin/closeroom') {
    await run("UPDATE rooms SET status = 'done', v = v + 1, updated_at = ? WHERE id = ?", now, String(b.code || ''));
    return json({ok: true});
  }
  if (path === '/admin/game-chips') {
    if (role !== 'owner' && role !== 'super') return json({error:'فقط مالک یا سوپرادمین اجازه مدیریت بسته‌های چیپ را دارد'},403);
    let packages=GAME_CHIP_PACKAGES_DEFAULT;
    try { const row=await one('SELECT v FROM settings WHERE k=?','gameChipPackages'); if(row && row.v) packages=JSON.parse(row.v); } catch(_) {}
    return json({packages});
  }
  if (path === '/admin/game-chips/save') {
    if (role !== 'owner' && role !== 'super') return json({error:'فقط مالک یا سوپرادمین اجازه تغییر بسته‌های چیپ را دارد'},403);
    if(!Array.isArray(b.packages) || b.packages.length<1 || b.packages.length>100) return json({error:'فهرست بسته‌ها نامعتبر است'},400);
    const clean=[], ids=new Set();
    for(const p of b.packages){
      const game=safeGameId(p && p.game), chips=Math.trunc(Number(p && p.chips)), price=Math.trunc(Number(p && p.price));
      if(!game || !/^[a-z0-9_-]{2,40}$/.test(String(p.id||'')) || ids.has(String(p.id)) || !Number.isSafeInteger(chips) || chips<1 || chips>100000000 || !Number.isSafeInteger(price) || price<1 || price>100000000) return json({error:'مقادیر بسته نامعتبر است'},400);
      ids.add(String(p.id));
      clean.push({id:String(p.id),game,name:String(p.name||'بسته').trim().slice(0,24),chips,price,enabled:p.enabled!==false});
    }
    await run('INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v','gameChipPackages',JSON.stringify(clean));
    return json({ok:true,packages:clean});
  }
  if (path === '/admin/wallet') {
    if (role !== 'owner' && role !== 'super') return json({error:'فقط مالک یا سوپرادمین اجازه مدیریت بسته‌های شارژ را دارد'}, 403);
    return json({packages: await walletPackages(env)});
  }
  if (path === '/admin/wallet/save') {
    if (role !== 'owner' && role !== 'super') return json({error:'فقط مالک یا سوپرادمین اجازه تغییر بسته‌های شارژ را دارد'}, 403);
    if (!Array.isArray(b.packages) || b.packages.length !== 5) return json({error:'باید دقیقاً پنج بسته ارسال شود'}, 400);
    const clean = [];
    for (let i = 0; i < WALLET_PACKAGES_DEFAULT.length; i++) {
      const d = WALLET_PACKAGES_DEFAULT[i], p = b.packages[i] || {};
      const amount = Math.trunc(Number(p.amount)), stars = Math.trunc(Number(p.stars));
      if (!Number.isSafeInteger(amount) || amount < 1 || amount > 100000000 || !Number.isSafeInteger(stars) || stars < 1 || stars > 10000) return json({error:'مقادیر بسته نامعتبر است'}, 400);
      clean.push({id:d.id, name:String(p.name || d.name).trim().slice(0,24) || d.name, amount, stars, enabled:p.enabled === true});
    }
    await run('INSERT INTO settings(k, v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', 'walletPackages', JSON.stringify(clean));
    return json({ok:true, packages:clean});
  }
  if (path === '/admin/settings') return json({settings: await cfg(env), defaults: CFG_DEFAULT});
  if (path === '/admin/setting') {
    const k = String(b.key || '');
    if (!Object.hasOwn(CFG_DEFAULT, k)) return json({error: 'تنظیم نامعتبر'}, 400);
    let v = b.value;
    if (typeof CFG_DEFAULT[k] === 'number') { v = Math.trunc(Number(v)); if (!Number.isFinite(v) || v < 0 || v > 1e6) return json({error: 'عدد نامعتبر'}, 400); }
    else v = String(v == null ? '' : v).slice(0, 500);
    await run('INSERT INTO settings(k, v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', k, String(v));
    CFG_CACHE.at = 0;
    return json({ok: true});
  }
  if (path === '/admin/banners') return json({banners: await all('SELECT * FROM banners ORDER BY id DESC LIMIT 100')});
  if (path === '/admin/banner') {
    const title = String(b.title || '').slice(0, 60), sub = String(b.sub || '').slice(0, 100), img = String(b.img || '').trim(), link = String(b.link || '').trim();
    const games = String(b.games || '*').replace(/[^a-z0-9,*]/gi, '').slice(0, 100) || '*', color = /^#[0-9a-f]{6}$/i.test(b.color || '') ? b.color : '#2b1d55';
    if (!title && !img) return json({error: 'عنوان یا تصویر لازمه'}, 400);
    if (!okUrl(img) || !okUrl(link)) return json({error: 'لینک‌ها باید با https:// شروع بشن'}, 400);
    const days = Math.max(0, Math.min(3650, Number(b.days) || 0)), ends = days ? now + days * 86400 : 0, active = b.active === 0 || b.active === false ? 0 : 1;
    const slots = Array.isArray(b.slots)
      ? [...new Set(b.slots.filter(x => x === 'top' || x === 'bottom'))]
      : (['top', 'bottom'].includes(b.slot) ? [b.slot] : ['top', 'bottom']);
    if (!slots.length) return json({error: 'حداقل یک محل نمایش انتخاب کن'}, 400);
    const slot = slots.join(',');
    if (Number.isInteger(Number(b.bid)) && Number(b.bid) > 0) await run('UPDATE banners SET title = ?, sub = ?, img = ?, link = ?, games = ?, color = ?, active = ?, ends = ?, slot = ? WHERE id = ?', title, sub, img, link, games, color, active, ends, slot, Number(b.bid));
    else await run('INSERT INTO banners(title, sub, img, link, games, color, active, ends, slot) VALUES(?,?,?,?,?,?,?,?,?)', title, sub, img, link, games, color, active, ends, slot);
    return json({ok: true});
  }
  if (path === '/admin/bannerdel') { await run('DELETE FROM banners WHERE id = ?', Number(b.bid) || 0); return json({ok: true}); }
  if (path === '/admin/chat') return json({msgs: await all("SELECT id, uid, name, tier, kind, text, ts FROM chat WHERE room = 'public' ORDER BY id DESC LIMIT 60")});
  if (path === '/admin/delmsg') { await run("DELETE FROM chat WHERE room = 'public' AND id = ?", Number(b.mid) || 0); return json({ok: true}); }
  if (path === '/admin/delmsgs') {
    // حذف گروهی پیام‌های چت عمومی (پیام‌های خصوصی هیچ‌وقت حذف نمی‌شن)
    const ids = (Array.isArray(b.ids) ? b.ids : []).map(Number).filter(n => Number.isInteger(n) && n > 0).slice(0, 200);
    if (!ids.length) return json({ok: true, n: 0});
    const uniqueIds = [...new Set(ids)];
    const deleted = await run("DELETE FROM chat WHERE room = 'public' AND id IN (" + uniqueIds.map(() => '?').join(',') + ')', ...uniqueIds);
    const count = Number(deleted && deleted.meta && deleted.meta.changes) || 0;
    await run('INSERT INTO admin_log(uid, action, target, ts) VALUES(?,?,?,?)', user.id, 'delmsgs:' + count, 0, now);
    return json({ok: true, n: count});
  }
  if (path === '/admin/staff') {
    if (role === 'admin') return json({error: 'فقط سوپر ادمین‌ها به این بخش دسترسی دارن'}, 403);
    const owners = ownerIds(env).map(Number).filter(Number.isFinite);
    const rows = await all('SELECT a.user_id id, a.role, a.added_by, a.ts, u.first_name fn, p.nick FROM admins a LEFT JOIN users u ON u.id = a.user_id LEFT JOIN profiles p ON p.user_id = a.user_id ORDER BY a.ts');
    const ownRows = owners.length ? await all('SELECT u.id, u.first_name fn, p.nick FROM users u LEFT JOIN profiles p ON p.user_id = u.id WHERE u.id IN (' + owners.map(() => '?').join(',') + ')', ...owners) : [];
    const staff = owners.map(id => { const x = ownRows.find(r => r.id === id); return {id, name: x ? (x.nick || x.fn || String(id)) : String(id), role: 'owner'}; })
      .concat(rows.map(r => ({id: r.id, name: r.nick || r.fn || String(r.id), role: r.role, since: r.ts, by: r.added_by})));
    const log = await all('SELECT l.uid, l.action, l.target, l.ts, u.first_name fn FROM admin_log l LEFT JOIN users u ON u.id = l.uid ORDER BY l.id DESC LIMIT 20');
    return json({staff, me: role, canSuper: role === 'owner', log});
  }
  if (path === '/admin/staffset') {
    // مالک (ADMIN_IDS) هم ادمین و هم سوپر ادمین تعیین می‌کنه؛ سوپر ادمین فقط ادمین معمولی؛ ادمین هیچ‌کدوم
    if (role === 'admin') return json({error: 'فقط سوپر ادمین‌ها می‌تونن ادمین اضافه یا حذف کنن'}, 403);
    const target = Number(b.id), want = String(b.role || '');
    if (!Number.isInteger(target) || target <= 0 || !['admin', 'super', 'none'].includes(want)) return json({error: 'درخواست نامعتبره'}, 400);
    if (target === user.id) return json({error: 'نقش خودت رو نمی‌تونی تغییر بدی'}, 400);
    if (ownerIds(env).includes(String(target))) return json({error: 'نقش مالک قابل تغییر نیست'}, 400);
    const cur = await one('SELECT role FROM admins WHERE user_id = ?', target), curRole = cur ? cur.role : '';
    if ((want === 'super' || curRole === 'super') && role !== 'owner') return json({error: 'فقط مالک می‌تونه سوپر ادمین تعیین یا حذف کنه'}, 403);
    if (want !== 'none' && !(await one('SELECT id FROM users WHERE id = ?', target))) return json({error: 'این کاربر پیدا نشد؛ باید حداقل یه‌بار برنامه رو باز کرده باشه'}, 404);
    if (want === 'none') { if (!curRole) return json({ok: true}); await run('DELETE FROM admins WHERE user_id = ?', target); }
    else await run('INSERT INTO admins(user_id, role, added_by, ts) VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET role = excluded.role, added_by = excluded.added_by, ts = excluded.ts', target, want, user.id, now);
    await run('INSERT INTO admin_log(uid, action, target, ts) VALUES(?,?,?,?)', user.id, 'role:' + want, target, now);
    return json({ok: true});
  }
  if (path === '/admin/reports') return json({reports: await all('SELECT r.id, r.uid, r.target, r.reason, r.ts, u.first_name tn, p.nick tnick FROM reports r LEFT JOIN users u ON u.id = r.target LEFT JOIN profiles p ON p.user_id = r.target WHERE r.done = 0 ORDER BY r.id DESC LIMIT 50')});
  if (path === '/admin/resolve') { await run('UPDATE reports SET done = 1 WHERE id = ?', Number(b.rid) || 0); return json({ok: true}); }
  return json({error: 'bad request'}, 400);
}

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    const url = new URL(req.url);
    try {
      // Health checks and a clear landing page for this API Worker.
      if (req.method === 'GET' && url.pathname === '/health') {
        return json({ ok: true, service: 'gamitor-api', status: 'online' });
      }
      if (req.method === 'GET' && url.pathname === '/') {
        return new Response(
          '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Gamitor API</title><body style="font:16px system-ui;max-width:680px;margin:12vh auto;padding:24px;line-height:1.7;color:#202124"><h1>Gamitor API is online</h1><p>This address is the game backend, not the game website.</p><p>Open the game from its Telegram Mini App or the Gamitor Worker URL.</p><p>Health check: <a href="/health">/health</a></p></body></html>',
          { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
        );
      }
      // نمایش تصویرهای تبلیغاتی ذخیره‌شده در Cloudflare Workers KV
      if (req.method === 'GET' && url.pathname.startsWith('/media/')) {
        if (!env.AD_IMAGES) return new Response('Image storage is not configured', {status: 503, headers: CORS});
        let key = '';
        try { key = decodeURIComponent(url.pathname.slice('/media/'.length)); } catch (e) {}
        if (!/^banners\/[a-f0-9-]+\.(jpg|png|webp|gif)$/i.test(key)) return new Response('Not found', {status: 404, headers: CORS});
        const stored = await env.AD_IMAGES.getWithMetadata(key, {type: 'arrayBuffer'});
        if (!stored || !stored.value) return new Response('Not found', {status: 404, headers: CORS});
        const headers = new Headers(CORS);
        headers.set('Content-Type', stored.metadata && stored.metadata.contentType || 'application/octet-stream');
        headers.set('Cache-Control', 'public, max-age=31536000, immutable');
        headers.set('X-Content-Type-Options', 'nosniff');
        headers.set('Content-Disposition', 'inline');
        return new Response(stored.value, {headers});
      }

      // بارگذاری امن تصویر تبلیغ؛ نیازمند KV binding با نام AD_IMAGES است.
      if (req.method === 'POST' && url.pathname === '/admin/banner/upload') {
        const form = await req.formData();
        const user = await verify(String(form.get('initData') || ''), env.BOT_TOKEN);
        if (!user) return json({error: 'نشست تلگرام معتبر نیست؛ دوباره وارد شو'}, 401);
        if (!(await roleOf(env, user.id))) return json({error: 'دسترسی نداری'}, 403);
        if (!env.AD_IMAGES) return json({error: 'فضای ذخیره تصویر تنظیم نشده؛ اتصال KV با نام AD_IMAGES لازم است'}, 503);
        const file = form.get('file');
        if (!file || typeof file.stream !== 'function') return json({error: 'فایل تصویر انتخاب نشده'}, 400);
        if (file.size <= 0 || file.size > 5 * 1024 * 1024) return json({error: 'حجم تصویر باید کمتر از ۵ مگابایت باشد'}, 400);
        const extensions = {'image/jpeg':'jpg', 'image/png':'png', 'image/webp':'webp', 'image/gif':'gif'};
        const ext = extensions[file.type];
        if (!ext) return json({error: 'فقط تصویرهای JPG، PNG، WEBP یا GIF مجاز هستند'}, 400);
        const key = 'banners/' + crypto.randomUUID() + '.' + ext;
        await env.AD_IMAGES.put(key, await file.arrayBuffer(), {
          metadata: {contentType: file.type}
        });
        return json({ok: true, url: new URL('/media/' + key, req.url).toString()});
      }

      // لیدربورد: ۲۰ نفر برتر هر بازی
      if (url.pathname === '/leaderboard') {
        const g = url.searchParams.get('game');
        if (!Object.hasOwn(GAMES, g)) return json({ error: 'bad game' }, 400);
        const order = GAMES[g] ? 'ASC' : 'DESC';
        const r = await env.DB.prepare(
          `SELECT u.first_name AS name, s.best AS best FROM scores s JOIN users u ON u.id = s.user_id WHERE s.game = ? ORDER BY s.best ${order} LIMIT 20`
        ).bind(g).all();
        return json({ rows: r.results });
      }

      // فروشگاه و پرداخت
      if (url.pathname === '/bot' && req.method === 'POST') return await botHook(req, env);
      if (url.pathname === '/setup') return await setupHook(url, env);
      if (url.pathname === '/winboard') return await winboard(url, env);
      if (req.method === 'POST' && (url.pathname.startsWith('/shop/') || url.pathname.startsWith('/wallet/') || url.pathname.startsWith('/game-chips/') || ['/daily', '/ad/reward', '/ref'].includes(url.pathname))) {
        const body = await req.json();
        const user = await verify(body.initData || '', env.BOT_TOKEN);
        if (!user) return json({ error: 'unauthorized' }, 401);
        if (url.pathname.startsWith('/wallet/')) return await walletApi(url.pathname, body, user, env);
        if (url.pathname.startsWith('/game-chips/')) return await gameChipsApi(url.pathname, body, user, env);
        return await shopApi(url.pathname, body, user, env);
      }

      // اتاق انتظار، چت، پروفایل، بنر و مدیریت
      if (url.pathname === '/config') return json(await publicConfig(env));
      if (req.method === 'POST' && (/^\/(lobby|chat|profile|admin)\//.test(url.pathname) || ['/presence', '/banners', '/banner/hit'].includes(url.pathname))) {
        const body = await req.json();
        const user = await verify(body.initData || '', env.BOT_TOKEN);
        if (!user) return json({ error: 'unauthorized' }, 401);
        const p = url.pathname;
        if (p === '/lobby/host') return await roomApi('/room/create', Object.assign({}, body, {pub: true}), user, env);
        if (p.startsWith('/lobby/')) return await lobbyApi(p, body, user, env);
        if (p.startsWith('/chat/')) return await chatApi(p, body, user, env);
        if (p.startsWith('/profile/')) return await profileApi(p, body, user, env);
        if (p.startsWith('/admin/')) return await adminApi(p, body, user, env);
        if (p === '/presence') return await presenceApi(body, user, env);
        return await bannerApi(p, body, user, env);
      }

      // اتاق‌های چندنفره
      if (req.method === 'POST' && url.pathname.startsWith('/room/')) {
        const body = await req.json();
        const user = await verify(body.initData || '', env.BOT_TOKEN);
        if (!user) return json({ error: 'unauthorized' }, 401);
        return await roomApi(url.pathname, body, user, env);
      }

      // ورود کاربر و ثبت امتیاز
      if (req.method === 'POST' && (url.pathname === '/me' || url.pathname === '/score')) {
        const body = await req.json();
        const user = await verify(body.initData || '', env.BOT_TOKEN);
        if (!user) return json({ error: 'unauthorized' }, 401);
        const now = Math.floor(Date.now() / 1000);

        await env.DB.prepare(
          'INSERT INTO users(id, first_name, username, created_at) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET first_name = excluded.first_name, username = excluded.username'
        ).bind(user.id, user.first_name || '', user.username || '', now).run();

        if (url.pathname === '/score') {
          const g = body.game;
          const sc = Math.floor(Number(body.score));
          if (!Object.hasOwn(GAMES, g) || !Number.isFinite(sc) || sc < 0 || sc > 1000000) {
            return json({ error: 'bad input' }, 400);
          }
          const better = GAMES[g] ? 'excluded.best < scores.best' : 'excluded.best > scores.best';
          await env.DB.prepare(
            `INSERT INTO scores(user_id, game, best, updated_at) VALUES(?,?,?,?) ON CONFLICT(user_id, game) DO UPDATE SET best = excluded.best, updated_at = excluded.updated_at WHERE ${better}`
          ).bind(user.id, g, sc, now).run();
        }

        const r = await env.DB.prepare('SELECT game, best FROM scores WHERE user_id = ?').bind(user.id).all();
        const bests = {};
        r.results.forEach(x => { bests[x.game] = x.best; });
        return json({ user: { id: user.id, name: user.first_name }, bests });
      }

      return json({ ok: true });
    } catch (e) {
      return json({ error: 'server error' }, 500);
    }
  }
};

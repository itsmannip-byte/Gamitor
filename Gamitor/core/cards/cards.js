/* =========================================================
   GAMITOR CORE / CARDS — v1.0.0
   Shared card rendering + fan hand + two-tap selection.
   This module is intentionally independent from game rules.
   Load cards.css and this file before mounting a card game.
   ========================================================= */
(function (root) {
  'use strict';
  const Core = root.GamitorCore = root.GamitorCore || {};
  if (Core.Cards) throw new Error('[GamitorCards] Already initialized');

  const SUITS = Object.freeze([
    Object.freeze({ id: 'spades', symbol: '♠', name: 'پیک', color: 'black' }),
    Object.freeze({ id: 'hearts', symbol: '♥', name: 'دل', color: 'red' }),
    Object.freeze({ id: 'diamonds', symbol: '♦', name: 'خشت', color: 'red' }),
    Object.freeze({ id: 'clubs', symbol: '♣', name: 'گشنیز', color: 'black' })
  ]);
  const RANK_LABELS = Object.freeze({ 11: 'J', 12: 'Q', 13: 'K', 14: 'A' });
  const PIP_LAYOUTS = Object.freeze({
    2:[[50,25],[50,75]],
    3:[[50,18],[50,50],[50,82]],
    4:[[28,25],[72,25],[28,75],[72,75]],
    5:[[28,22],[72,22],[50,50],[28,78],[72,78]],
    6:[[28,20],[72,20],[28,50],[72,50],[28,80],[72,80]],
    7:[[28,18],[72,18],[28,43],[72,43],[50,57],[28,82],[72,82]],
    8:[[28,18],[72,18],[28,43],[72,43],[28,57],[72,57],[28,82],[72,82]],
    9:[[28,16],[72,16],[28,36],[72,36],[50,50],[28,64],[72,64],[28,84],[72,84]],
    10:[[28,14],[72,14],[28,32],[72,32],[28,50],[72,50],[28,68],[72,68],[28,86],[72,86]]
  });
  const themes = new Map();
  themes.set('classic', Object.freeze({
    id: 'classic', version: '1.0.0', label: 'کلاسیک',
    tokens: Object.freeze({ '--gm-card-paper':'#fffdf7', '--gm-card-ink':'#171717', '--gm-card-red':'#c51f32', '--gm-card-border':'#d9d3c7' })
  }));

  function assertDocument(doc) {
    if (!doc || typeof doc.createElement !== 'function') throw new TypeError('[GamitorCards] A valid Document is required');
  }
  function cardInfo(value) {
    const id = Number(value);
    if (!Number.isInteger(id) || id < 0 || id > 51) throw new RangeError('[GamitorCards] Card id must be an integer from 0 to 51');
    const suitIndex = Math.floor(id / 13), rank = id % 13 + 2;
    return Object.freeze({ id, suit: SUITS[suitIndex], suitIndex, rank, label: RANK_LABELS[rank] || String(rank), text: (RANK_LABELS[rank] || String(rank)) + SUITS[suitIndex].symbol });
  }
  function el(doc, tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function corner(doc, info, className) {
    const index = el(doc, 'span', 'gm-card-index ' + className);
    index.append(el(doc, 'b', 'gm-card-index-rank', info.label), el(doc, 'i', 'gm-card-index-suit', info.suit.symbol));
    return index;
  }
  function createCard(doc, cardId, options) {
    assertDocument(doc);
    const opts = options || {}, info = cardInfo(cardId);
    const tag = opts.tag === 'div' ? 'div' : 'button';
    const card = el(doc, tag, 'gm-card' + (info.suit.color === 'red' ? ' is-red' : '') + (opts.className ? ' ' + opts.className : ''));
    card.dataset.cardId = String(info.id);
    card.dataset.suit = info.suit.id;
    card.dataset.rank = String(info.rank);
    card.setAttribute('aria-label', info.text);
    if (tag === 'button') { card.type = 'button'; card.setAttribute('aria-pressed', 'false'); }
    card.append(corner(doc, info, 'is-top-left'));
    const face = el(doc, 'span', 'gm-card-face');
    if (info.rank === 14) {
      face.append(el(doc, 'span', 'gm-card-ace', info.suit.symbol));
    } else if (info.rank >= 11) {
      const court = el(doc, 'span', 'gm-card-court gm-card-court-' + info.label.toLowerCase());
      court.append(el(doc,'span','gm-card-court-frame'),el(doc,'span','gm-card-court-crown'),el(doc,'span','gm-card-court-head'),el(doc,'span','gm-card-court-body'),el(doc,'span','gm-card-court-scepter'),el(doc,'span','gm-card-court-center',info.suit.symbol));
      face.append(court);
    } else {
      (PIP_LAYOUTS[info.rank] || []).forEach(([x,y]) => {
        const pip = el(doc, 'span', 'gm-card-pip' + (y > 50 ? ' is-lower' : ''), info.suit.symbol);
        pip.style.left = x + '%'; pip.style.top = y + '%'; face.append(pip);
      });
    }
    card.append(face, corner(doc, info, 'is-bottom-right'));
    if (opts.disabled) card.disabled = true;
    if (opts.theme) applyTheme(card, opts.theme);
    return card;
  }
  function applyTheme(element, themeId) {
    const theme = themes.get(String(themeId)) || themes.get('classic');
    Object.entries(theme.tokens || {}).forEach(([key, value]) => element.style.setProperty(key, value));
    element.dataset.theme = theme.id;
    return element;
  }
  function registerTheme(theme) {
    if (!theme || typeof theme.id !== 'string' || !/^[a-z0-9][a-z0-9-]{1,39}$/.test(theme.id)) throw new TypeError('[GamitorCards] Invalid theme id');
    if (theme.id === 'classic') throw new Error('[GamitorCards] The classic theme is reserved');
    if (!theme.tokens || typeof theme.tokens !== 'object' || Array.isArray(theme.tokens)) throw new TypeError('[GamitorCards] Theme tokens are required');
    const tokens = {};
    for (const [key, value] of Object.entries(theme.tokens)) {
      if (!/^--gm-card-[a-z0-9-]+$/.test(key) || typeof value !== 'string' || value.length > 100) throw new TypeError('[GamitorCards] Invalid theme token');
      tokens[key] = value;
    }
    const saved = Object.freeze({ id: theme.id, version: String(theme.version || '1.0.0'), label: String(theme.label || theme.id), tokens: Object.freeze(tokens) });
    themes.set(saved.id, saved);
    return saved;
  }
  function listThemes() { return Array.from(themes.values()); }
  function createFanHand(doc, cards, options) {
    assertDocument(doc);
    if (!Array.isArray(cards)) throw new TypeError('[GamitorCards] cards must be an array');
    const opts = options || {}, hand = el(doc, 'div', 'gm-card-hand' + (opts.className ? ' ' + opts.className : ''));
    hand.setAttribute('role', 'group');
    if (opts.label) hand.setAttribute('aria-label', String(opts.label));
    const count = cards.length, maxAngle = Math.min(Number(opts.maxAngle) || 27, Math.max(10, count * 2.1));
    cards.forEach((id, index) => {
      const card = createCard(doc, id, { tag: 'button', theme: opts.theme, className: 'gm-card-in-hand' });
      const offset = index - (count - 1) / 2;
      const angle = count > 1 ? offset * maxAngle / (count - 1) : 0;
      const lift = Math.pow(Math.abs(offset), 1.25) * 1.8;
      card.style.setProperty('--gm-fan-angle', angle.toFixed(2) + 'deg');
      card.style.setProperty('--gm-fan-lift', lift.toFixed(1) + 'px');
      if (typeof opts.isDisabled === 'function') card.disabled = !!opts.isDisabled(Number(id), index);
      hand.append(card);
    });
    return hand;
  }
  function bindTwoTap(hand, options) {
    if (!hand || typeof hand.addEventListener !== 'function') throw new TypeError('[GamitorCards] A hand element is required');
    const opts = options || {};
    let selected = null, locked = false, destroyed = false;
    function clearVisual() {
      hand.querySelectorAll('.gm-card-in-hand.is-selected').forEach(card => {
        card.classList.remove('is-selected'); card.setAttribute('aria-pressed', 'false');
      });
    }
    function reset() { selected = null; clearVisual(); }
    function onClick(event) {
      const card = event.target && event.target.closest ? event.target.closest('.gm-card-in-hand') : null;
      if (!card || !hand.contains(card) || card.disabled || locked || destroyed) return;
      const id = Number(card.dataset.cardId);
      if (!Number.isInteger(id)) return;
      if (typeof opts.canSelect === 'function' && !opts.canSelect(id, card)) return;
      if (selected === id) {
        reset();
        if (typeof opts.onConfirm === 'function') {
          locked = true;
          try {
            const result = opts.onConfirm(id, card);
            if (result && typeof result.then === 'function') result.then(() => { locked = false; }, () => { locked = false; });
            else locked = false;
          } catch (error) { locked = false; throw error; }
        }
        return;
      }
      reset(); selected = id;
      card.classList.add('is-selected'); card.setAttribute('aria-pressed', 'true');
      if (typeof opts.onSelect === 'function') opts.onSelect(id, card);
    }
    function onBackground(event) { if (event.target === hand) { reset(); if (typeof opts.onClear === 'function') opts.onClear(); } }
    hand.addEventListener('click', onClick);
    hand.addEventListener('click', onBackground);
    return Object.freeze({
      get selectedCard() { return selected; },
      setLocked(value) { locked = !!value; if (locked) reset(); },
      reset,
      destroy() { if (destroyed) return; destroyed = true; hand.removeEventListener('click', onClick); hand.removeEventListener('click', onBackground); reset(); }
    });
  }

  Core.Cards = Object.freeze({ version:'1.0.0', suits:SUITS, cardInfo, createCard, createFanHand, bindTwoTap, registerTheme, listThemes, applyTheme });
})(typeof globalThis !== 'undefined' ? globalThis : window);

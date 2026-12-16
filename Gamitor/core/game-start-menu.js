/* Gamitor shared start menu — visual reference: Hokm 2-player menu.
 * Presentation only; each game's rules and actions remain in its own module.
 */
(function (root) {
  'use strict';
  const Core = root.GamitorCore = root.GamitorCore || {};
  const STYLE_ID = 'gamitor-shared-start-menu-styles';

  function install(doc) {
    if (doc.getElementById && doc.getElementById(STYLE_ID)) return;
    const style = doc.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      .gm-start-screen{width:100%;max-width:920px;margin:0 auto;padding:0;box-sizing:border-box;color:#f7f3e9;font-family:inherit;-webkit-tap-highlight-color:transparent}
      .gm-start-screen *{box-sizing:border-box}
      .gm-start-head{text-align:center;padding:9px 8px 15px}
      .gm-start-kicker{font-size:10px;letter-spacing:2px;color:#e6c47b;font-weight:900}
      .gm-start-title{font-size:clamp(23px,5vw,34px);font-weight:950;margin:7px 0;color:#fff;line-height:1.35}
      .gm-start-subtitle{font-size:13px;line-height:1.7;color:#c4d7cb;margin:5px auto;max-width:540px}
      .gm-start-heading{font-size:13px;font-weight:950;text-align:center;color:#f0d69b;margin:0 0 9px}
      .gm-start-menu{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;width:100%;margin:4px auto 0}
      .gm-start-menu[data-count="1"]{grid-template-columns:minmax(0,1fr);max-width:520px}
      .gm-start-menu[data-count="2"]{grid-template-columns:repeat(2,minmax(0,1fr));max-width:680px}
      .gm-start-choice{display:flex;align-items:center;gap:10px;min-width:0;min-height:68px;padding:14px 12px;border:1px solid #e1cb9733;border-radius:18px;background:linear-gradient(145deg,#213f37,#142c28);color:#fff;text-align:right;cursor:pointer;box-shadow:0 8px 22px #0003;transition:transform .16s,border-color .16s,filter .16s;font:inherit;touch-action:manipulation}
      .gm-start-choice:hover{filter:brightness(1.08);border-color:#e6c47b99}
      .gm-start-choice:active{transform:scale(.985);border-color:#e6c47b}
      .gm-start-choice.is-selected{border-color:#f1d58c;box-shadow:0 0 0 2px #e6c47b44,0 8px 22px #0004;background:linear-gradient(145deg,#315b4b,#1b3b31)}
      .gm-start-icon{display:grid;place-items:center;flex:0 0 38px;width:38px;height:38px;border-radius:12px;background:#e6c47b1c;font-size:25px}
      .gm-start-copy{display:grid;gap:4px;min-width:0;text-align:right}
      .gm-start-copy strong{font-size:14px;font-weight:900;line-height:1.35}
      .gm-start-copy small{font-size:10px;line-height:1.5;color:#bdcec4;font-weight:500}
      .gm-start-arrow{font-size:26px;color:#e6c47b;margin-right:auto;flex:0 0 auto}
      .gm-start-choice:focus-visible,.gm-start-action:focus-visible{outline:3px solid #f1d58c;outline-offset:2px}
      .gm-start-actions{display:grid;gap:8px;width:100%;max-width:520px;margin:14px auto 0}
      .gm-start-action{border:1px solid #ffffff24;border-radius:12px;padding:10px 14px;background:#142c27;color:#d3e2d8;font:inherit;font-size:12px;font-weight:850;cursor:pointer;min-height:42px;touch-action:manipulation}
      .gm-start-action:active{transform:scale(.985)}
      .gm-start-action.primary{background:linear-gradient(135deg,#b58a45,#80602d);border-color:#e9ce91;color:#fff}
      @media(max-width:560px){
        .gm-start-screen{padding:0}
        .gm-start-head{padding:7px 5px 12px}
        .gm-start-title{font-size:clamp(22px,6vw,29px)}
        .gm-start-menu{gap:7px}
        .gm-start-choice{min-height:68px;padding:8px 6px;gap:5px;border-radius:15px;flex-direction:row;justify-content:flex-start;text-align:right}
        .gm-start-icon{width:27px;height:30px;flex:0 0 27px;font-size:21px;border-radius:9px}
        .gm-start-copy{text-align:right;gap:2px}
        .gm-start-copy strong{font-size:10px}
        .gm-start-copy small{font-size:8px;line-height:1.3}
        .gm-start-arrow{display:block;font-size:20px}
      }
      @media(prefers-reduced-motion:reduce){.gm-start-screen *{transition:none!important;animation:none!important}}
    `;
    (doc.head || doc.documentElement).appendChild(style);
  }

  function create(doc, config) {
    if (!doc || !config || !Array.isArray(config.choices)) throw new TypeError('[GameStartMenu] Invalid configuration');
    install(doc);

    const screen = doc.createElement('section');
    screen.className = 'gm-start-screen';
    screen.setAttribute('aria-label', config.title || config.heading || 'انتخاب روش شروع بازی');

    const hasHeader = !!(config.kicker || config.subtitle || config.heading || (config.title && (config.kicker || config.subtitle)));
    if (hasHeader) {
      const head = doc.createElement('header');
      head.className = 'gm-start-head';
      if (config.kicker) { const kicker=doc.createElement('div'); kicker.className='gm-start-kicker'; kicker.textContent=config.kicker; head.appendChild(kicker); }
      if (config.title) { const title=doc.createElement('h2'); title.className='gm-start-title'; title.textContent=config.title; head.appendChild(title); }
      if (config.subtitle) { const subtitle=doc.createElement('p'); subtitle.className='gm-start-subtitle'; subtitle.textContent=config.subtitle; head.appendChild(subtitle); }
      screen.appendChild(head);
    }

    const headingText = config.heading || (!hasHeader ? config.title : '');
    if (headingText) { const heading=doc.createElement('div'); heading.className='gm-start-heading'; heading.textContent=headingText; screen.appendChild(heading); }

    const menu = doc.createElement('div');
    menu.className = 'gm-start-menu';
    menu.dataset.count = String(config.choices.length);
    menu.setAttribute('role', 'group');
    menu.setAttribute('aria-label', headingText || config.title || 'انتخاب نوع بازی');

    config.choices.forEach(choice => {
      const button = doc.createElement('button');
      button.type = 'button';
      button.className = 'gm-start-choice' + (choice.selected ? ' is-selected' : '');
      const icon = doc.createElement('span');
      icon.className = 'gm-start-icon';
      icon.textContent = choice.icon || ((choice.label || '').match(/^\S+/) || ['🎮'])[0];
      const copy = doc.createElement('span');
      copy.className = 'gm-start-copy';
      const title = doc.createElement('strong');
      title.textContent = choice.title || (choice.label || '').replace(/^\S+\s*/, '');
      copy.appendChild(title);
      if (choice.description || choice.detail) {
        const desc = doc.createElement('small');
        desc.textContent = choice.description || choice.detail;
        copy.appendChild(desc);
      }
      const arrow = doc.createElement('span');
      arrow.className = 'gm-start-arrow';
      arrow.textContent = '‹';
      button.append(icon, copy, arrow);
      button.addEventListener('click', () => { if (typeof choice.onClick === 'function') choice.onClick(); });
      menu.appendChild(button);
    });
    screen.appendChild(menu);

    if (Array.isArray(config.actions) && config.actions.length) {
      const actions = doc.createElement('div');
      actions.className = 'gm-start-actions';
      config.actions.forEach(action => {
        const button = doc.createElement('button');
        button.type = 'button';
        button.className = 'gm-start-action' + (action.primary ? ' primary' : '');
        button.textContent = action.label || 'بازگشت';
        button.addEventListener('click', () => { if (typeof action.onClick === 'function') action.onClick(); });
        actions.appendChild(button);
      });
      screen.appendChild(actions);
    }
    return {element: screen, destroy() { screen.replaceChildren(); }};
  }

  Core.GameStartMenu = Object.freeze({version:'2.0.0', create});
})(typeof globalThis !== 'undefined' ? globalThis : window);

/* DETENTION: NO SCHOOLBACKS ON THE DESK
 * Visual layer: renders the Python engine state with Canvas, drives input,
 * DOM HUD and menu. Python owns clock, nights, teacher AI and audio.
 */
'use strict';

(function () {
  const LW = 1600;
  const LH = 900;
  const canvas = document.getElementById('scene');
  const ctx = canvas.getContext('2d', { alpha: false });

  // ------------------------------------------------------------------ DOM
  const el = {
    hud: document.getElementById('hud'),
    menu: document.getElementById('menu'),
    js: document.getElementById('jumpscare'),
    jsText: document.getElementById('jumpscare-text'),
    jsSub: document.getElementById('jumpscare-sub'),
    end: document.getElementById('endscreen'),
    endTitle: document.getElementById('end-title'),
    endSub: document.getElementById('end-sub'),
    endEyebrow: document.getElementById('end-eyebrow'),
    btnNext: document.getElementById('btn-next'),
    night: document.getElementById('hud-night'),
    title: document.getElementById('hud-title'),
    clock: document.getElementById('hud-clock'),
    clockFill: document.getElementById('clock-fill'),
    dangerFill: document.getElementById('danger-fill'),
    dangerVal: document.getElementById('danger-val'),
    focusMeter: document.getElementById('focus-meter'),
    focusFill: document.getElementById('focus-fill'),
    focusVal: document.getElementById('focus-val'),
    focusLabel: document.getElementById('focus-label'),
    quizMeter: document.getElementById('quiz-meter'),
    quizFill: document.getElementById('quiz-fill'),
    quizVal: document.getElementById('quiz-val'),
    prompt: document.getElementById('promptline'),
    toast: document.getElementById('toast'),
    status: document.getElementById('menu-status'),
    engine: document.getElementById('engine-status'),
    boot: document.getElementById('boot'),
    sub: document.getElementById('hud-sub'),
    guide: document.getElementById('guide'),
    progression: document.getElementById('progression'),
  };

  // ---------------------------------------------------------------- state
  const defaultState = {
    phase: 'menu',
    night: 1,
    nightTitle: 'PROFESSORA DE INGLÊS',
    nightSubtitle: 'A Mochila e o Caderno',
    clock: '12:00 AM',
    progress: 0,
    danger: 0,
    tension: 0,
    flicker: 1,
    shake: 0,
    flash: 0,
    static: 0.1,
    look: 0,
    message: '',
    prompt: '',
    jumpscare: { text: '', kind: 'desk', t: 0 },
    unlocked: 1,
    player: { bag: 0, study: 0, stamina: 1, aiOpen: false, copying: false, quiz: 0 },
    teacher: { x: 0.15, state: 'board', facing: 0, screenLook: 0, visible: true, eyes: 0, head: 0 },
  };

  let state = JSON.parse(JSON.stringify(defaultState));
  let api = null;
  let selectedNight = 1;
  let fullscreen = false;
  let bootChecked = false;
  let guideOpen = false;

  const keys = { hide: false, study: false, left: false, right: false };
  let presses = [];

  const view = { bag: 0, study: 0, teacherX: 0.15, look: 0, danger: 0, aiOpen: 0 };

  const VERBS = [
    'GO - WENT - GONE',
    'SEE - SAW - SEEN',
    'BREAK - BROKE - BROKEN',
    'FORGET - FORGOT - FORGOTTEN',
    'HIDE - HID - HIDDEN',
    'BEGIN - BEGAN - BEGUN',
    'BITE - BIT - BITTEN',
    'FREEZE - FROZE - FROZEN',
    'FALL - FELL - FALLEN',
    'TEAR - TORE - TORN',
    'STEAL - STOLE - STOLEN',
    'SHAKE - SHOOK - SHAKEN',
  ];
  const NOTEBOOK = [
    'UNIT 6 - IRREGULAR VERBS',
    'Present Perfect: have / has + past participle',
    'I have hidden my bag.',
    'She has seen everything.',
    'We have not slept.',
    'Don\u2019t look up.  Don\u2019t look up.  Don\u2019t look up.',
  ];

  const dust = [];
  for (let i = 0; i < 70; i++) {
    dust.push({
      x: Math.random() * LW,
      y: Math.random() * LH,
      r: 0.5 + Math.random() * 1.8,
      vy: -0.08 - Math.random() * 0.22,
      vx: (Math.random() - 0.5) * 0.12,
      a: 0.08 + Math.random() * 0.35,
      ph: Math.random() * Math.PI * 2,
    });
  }

  // ------------------------------------------------------------- noise ctx
  const noiseCanvas = document.createElement('canvas');
  noiseCanvas.width = 240;
  noiseCanvas.height = 135;
  const nctx = noiseCanvas.getContext('2d');
  let noiseFrame = 0;

  function drawStatic(alpha) {
    if (alpha <= 0.01) return;
    if (noiseFrame++ % 2 === 0) {
      const img = nctx.createImageData(240, 135);
      const d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        const v = (Math.random() * 255) | 0;
        d[i] = v;
        d[i + 1] = v;
        d[i + 2] = v;
        d[i + 3] = 255;
      }
      nctx.putImageData(img, 0, 0);
    }
    ctx.save();
    ctx.globalAlpha = Math.min(0.5, alpha);
    ctx.globalCompositeOperation = 'overlay';
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(noiseCanvas, 0, 0, LW, LH);
    ctx.restore();
  }

  // ---------------------------------------------------------------- resize
  function resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.max(640, Math.floor(window.innerWidth * dpr));
    canvas.height = Math.max(360, Math.floor(window.innerHeight * dpr));
  }
  window.addEventListener('resize', resize);
  resize();

  // ---------------------------------------------------------------- bridge
  // Python serves this page and exposes a small JSON API on the same origin.
  // Opened straight from disk (file://) the page talks to the local server.
  const API_BASE = location.protocol === 'file:' ? 'http://127.0.0.1:8000' : '';

  function post(path, body) {
    return fetch(API_BASE + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
      cache: 'no-store',
    }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }

  const BRIDGE = {
    init: function () { return post('/api/init'); },
    frame: function (p) { return post('/api/frame', p); },
    state: function () { return post('/api/state'); },
    start: function (n) { return post('/api/start', { night: n }); },
    retry: function () { return post('/api/retry'); },
    next_night: function () { return post('/api/next'); },
    menu: function () { return post('/api/menu'); },
    toggle_fullscreen: function () {
      return post('/api/fullscreen');
    },
  };

  // Browser copy of the engine (engine.js): used when no Python server answers,
  // so web/index.html works when opened straight from disk.
  let localAudio = null;

  function localBridge() {
    if (!window.GameEngineJS) return null;
    const eng = new window.GameEngineJS();
    return {
      init: function () {
        return Promise.resolve({
          ok: true,
          title: 'DETENTION: NO SCHOOLBACKS ON THE DESK',
          fullscreen: false,
          mode: 'local',
          audio: !!window.AudioContext,
          version: '1.0',
        });
      },
      frame: function (p) { return Promise.resolve(eng.advance(p.dt, p.keys, p.presses)); },
      state: function () { return Promise.resolve(eng.state()); },
      start: function (n) { return Promise.resolve(eng.start(n)); },
      retry: function () { return Promise.resolve(eng.retry()); },
      next_night: function () { return Promise.resolve(eng.next_night()); },
      menu: function () { return Promise.resolve(eng.menu()); },
      toggle_fullscreen: function () { return Promise.resolve({ browser: true }); },
    };
  }

  function useLocalEngine() {
    const local = localBridge();
    if (!local) return false;
    api = local;
    bootChecked = true;
    el.boot.classList.add('hidden');
    const quit = document.getElementById('btn-quit');
    if (quit) quit.classList.add('hidden');
    el.engine.textContent = 'modo index · motor no navegador';
    const startAudio = function () {
      if (!window.LocalAudio) return;
      if (!localAudio) localAudio = new window.LocalAudio();
      localAudio.start();
    };
    window.addEventListener('pointerdown', startAudio);
    window.addEventListener('keydown', startAudio);
    local.state().then(function (s) {
      if (s && s.phase) {
        state = s;
        updateUI(s);
      }
    }).catch(function () {});
    return true;
  }

  function connectBridge() {
    if (api) return;
    BRIDGE.init().then(function (info) {
      if (!info || !info.ok) throw new Error('no engine');
      api = BRIDGE;
      bootChecked = true;
      el.boot.classList.add('hidden');
      fullscreen = !!info.fullscreen;
      if (info.mode === 'web') {
        const quit = document.getElementById('btn-quit');
        if (quit) quit.classList.add('hidden');
        el.engine.textContent = 'modo site · áudio ' + (info.audio ? 'activo' : 'silencioso');
      } else {
        el.engine.textContent = 'motor Python ligado · áudio ' + (info.audio ? 'activo' : 'silencioso');
      }
      BRIDGE.state().then(function (s) {
        if (s && s.phase) {
          state = s;
          updateUI(s);
        }
      }).catch(function () {});
    }).catch(function () {
      if (useLocalEngine()) return;
      setTimeout(connectBridge, 1200);
    });
  }

  window.addEventListener('load', connectBridge);
  if (document.readyState === 'complete') connectBridge();

  let sending = false;
  let acc = 0;

  function pump(dt) {
    if (!api) return;
    acc += dt;
    if (sending || acc < 0.04) return;
    const payload = {
      dt: Math.min(0.08, acc),
      keys: { hide: keys.hide, study: keys.study, left: keys.left, right: keys.right },
      presses: presses.slice(),
    };
    acc = 0;
    presses = [];
    sending = true;
    api.frame(payload).then(function (s) {
      if (s) {
        state = s;
        updateUI(s);
      }
    }).catch(function () {}).then(function () { sending = false; });
  }

  // ------------------------------------------------------------- transitions
  function startNight(n) {
    selectedNight = Math.max(1, Math.min(3, n | 0));
    guideOpen = false;
    el.guide.classList.add('hidden');
    if (!api) return;
    api.start(selectedNight).then(function (s) {
      if (s) {
        state = s;
        updateUI(s);
      }
    }).catch(function () {});
  }

  function goMenu() {
    guideOpen = false;
    el.guide.classList.add('hidden');
    if (!api) return;
    api.menu().then(function (s) {
      if (s) {
        state = s;
        updateUI(s);
      }
    }).catch(function () {});
  }

  function retry() {
    if (!api) return;
    api.retry().then(function (s) {
      if (s) {
        state = s;
        updateUI(s);
      }
    }).catch(function () {});
  }

  function nextNight() {
    if (!api) return;
    api.next_night().then(function (s) {
      if (s) {
        state = s;
        updateUI(s);
      }
    }).catch(function () {});
  }

  function toggleFullscreen() {
    const d = document.documentElement;
    const browserToggle = function () {
      if (!document.fullscreenElement && d.requestFullscreen) {
        d.requestFullscreen().catch(function () {});
      } else if (document.exitFullscreen) {
        document.exitFullscreen().catch(function () {});
      }
    };
    if (api) {
      api.toggle_fullscreen().then(function (r) {
        if (r && r.browser) {
          browserToggle();
          return;
        }
        fullscreen = !!(r && r.fullscreen);
      }).catch(function () {});
    } else {
      browserToggle();
    }
  }

  // ------------------------------------------------------------------ input
  window.addEventListener('keydown', function (e) {
    const code = e.code;
    if (code === 'F11' || (e.altKey && code === 'Enter')) {
      e.preventDefault();
      toggleFullscreen();
      return;
    }
    if (e.repeat) {
      if (code === 'Space' || code === 'ShiftLeft' || code === 'ShiftRight' ||
          code === 'KeyA' || code === 'KeyD' || code === 'ArrowLeft' || code === 'ArrowRight') {
        e.preventDefault();
      }
      return;
    }
    const phase = state.phase;
    if (code === 'Enter' || code === 'NumpadEnter') {
      if (phase === 'menu') {
        e.preventDefault();
        startNight(selectedNight);
        return;
      }
      if (phase === 'nightwin') {
        e.preventDefault();
        if (state.night < 3) nextNight();
        else goMenu();
        return;
      }
      if (phase === 'gameover') {
        e.preventDefault();
        retry();
        return;
      }
      if (phase === 'victory') {
        e.preventDefault();
        startNight(1);
        return;
      }
    }
    if (code === 'Escape') {
      if (guideOpen && phase === 'menu') {
        closeGuide();
        return;
      }
      if (phase === 'playing' || phase === 'gameover' || phase === 'nightwin' || phase === 'victory') {
        goMenu();
      }
      return;
    }
    if (phase === 'menu' && /^Digit[123]$/.test(code)) {
      selectNight(parseInt(code.slice(5), 10));
      return;
    }
    if (phone(phase)) return;
    if (code === 'Space') {
      e.preventDefault();
      if (!keys.hide) {
        keys.hide = true;
        presses.push('space');
      }
      keys.hide = true;
    } else if (code === 'ShiftLeft' || code === 'ShiftRight') {
      e.preventDefault();
      keys.study = true;
    } else if (code === 'KeyA' || code === 'ArrowLeft') {
      e.preventDefault();
      keys.left = true;
    } else if (code === 'KeyD' || code === 'ArrowRight') {
      e.preventDefault();
      keys.right = true;
    }
  });

  function phone(phase) {
    return phase !== 'playing';
  }

  window.addEventListener('keyup', function (e) {
    const code = e.code;
    if (code === 'Space') keys.hide = false;
    if (code === 'ShiftLeft' || code === 'ShiftRight') keys.study = false;
    if (code === 'KeyA' || code === 'ArrowLeft') keys.left = false;
    if (code === 'KeyD' || code === 'ArrowRight') keys.right = false;
  });

  window.addEventListener('blur', function () {
    keys.hide = keys.study = keys.left = keys.right = false;
  });

  // ------------------------------------------------------------- menu wiring
  function selectNight(n) {
    selectedNight = Math.max(1, Math.min(3, n));
    const cards = document.querySelectorAll('.night-card');
    for (let i = 0; i < cards.length; i++) {
      cards[i].classList.toggle('selected', parseInt(cards[i].dataset.night, 10) === selectedNight);
    }
    const picks = document.querySelectorAll('.night-pick');
    for (let i = 0; i < picks.length; i++) {
      picks[i].classList.toggle('active', parseInt(picks[i].dataset.night, 10) === selectedNight);
    }
    el.status.textContent = 'Noite ' + selectedNight + ' selecionada · ENTER para começar';
  }

  function openGuide() {
    guideOpen = true;
    el.guide.classList.remove('hidden');
    el.menu.classList.add('hidden');
  }

  function closeGuide() {
    guideOpen = false;
    el.guide.classList.add('hidden');
    el.menu.classList.remove('hidden');
  }

  document.getElementById('btn-start').addEventListener('click', function () {
    startNight(selectedNight);
  });

  document.getElementById('btn-new').addEventListener('click', function () {
    startNight(1);
  });

  document.getElementById('btn-continue').addEventListener('click', function () {
    startNight(state.unlocked || 1);
  });

  document.getElementById('btn-guide').addEventListener('click', openGuide);
  document.getElementById('btn-guide-back').addEventListener('click', closeGuide);

  document.getElementById('btn-quit').addEventListener('click', function () {
    post('/api/quit').catch(function () {});
  });

  const picks = document.querySelectorAll('.night-pick');
  picks.forEach(function (btn) {
    btn.addEventListener('click', function () {
      selectNight(parseInt(btn.dataset.night, 10));
    });
  });

  const cards = document.querySelectorAll('.night-card');
  cards.forEach(function (card) {
    card.addEventListener('click', function () {
      selectNight(parseInt(card.dataset.night, 10));
    });
  });

  document.getElementById('btn-fullscreen-hud').addEventListener('click', toggleFullscreen);
  document.getElementById('btn-menu-hud').addEventListener('click', goMenu);
  document.getElementById('btn-retry').addEventListener('click', retry);
  document.getElementById('btn-next').addEventListener('click', nextNight);
  document.getElementById('btn-menu').addEventListener('click', goMenu);

  // ------------------------------------------------------------------- bits
  function clamp(v, a, b) {
    return v < a ? a : v > b ? b : v;
  }

  function rnd(seed) {
    const x = Math.sin(seed * 12.9898) * 43758.5453;
    return x - Math.floor(x);
  }

  function roundRect(x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function chalkText(text, x, y, size, color, alpha, align) {
    ctx.save();
    ctx.font = size + 'px "Courier New", monospace';
    ctx.textAlign = align || 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = color;
    ctx.globalAlpha = (alpha === undefined ? 0.92 : alpha);
    ctx.fillText(text, x, y);
    ctx.globalAlpha = 0.18;
    ctx.fillText(text, x + 0.8, y + 0.7);
    ctx.restore();
  }

  // ================================================================ UI sync
  function updateUI(s) {
    const phase = s.phase;
    if (localAudio) localAudio.setTension(s.tension, s.phase);
    el.menu.classList.toggle('hidden', phase !== 'menu' || guideOpen);
    el.guide.classList.toggle('hidden', !(phase === 'menu' && guideOpen));
    el.hud.classList.toggle('hidden', phase !== 'playing');
    el.js.classList.toggle('hidden', phase !== 'jumpscare');
    el.end.classList.toggle('hidden', !(phase === 'gameover' || phase === 'nightwin' || phase === 'victory'));

    if (phase === 'playing' || phase === 'jumpscare') {
      el.night.textContent = String(s.night);
      el.title.textContent = s.nightTitle;
      if (s.roomName) el.sub.textContent = s.teacherName + ' · ' + s.room;
      el.clock.textContent = s.clock;
      el.clockFill.style.width = (s.progress * 100).toFixed(1) + '%';

      const d = Math.round(s.danger * 100);
      el.dangerFill.style.width = d + '%';
      el.dangerVal.textContent = d + '%';
      el.dangerFill.classList.toggle('hot', s.danger > 0.6);

      const showFocus = s.night === 1;
      el.focusMeter.classList.toggle('hidden', !showFocus);
      if (showFocus) {
        el.focusFill.style.width = (s.player.stamina * 100).toFixed(0) + '%';
        el.focusVal.textContent = Math.round(s.player.stamina * 100) + '%';
      }
      const showQuiz = s.night === 3;
      el.quizMeter.classList.toggle('hidden', !showQuiz);
      if (showQuiz) {
        el.quizFill.style.width = (s.player.quiz * 100).toFixed(0) + '%';
        el.quizVal.textContent = Math.round(s.player.quiz * 100) + '%';
      }
      el.prompt.textContent = s.prompt || '';

      if (s.message && s.message !== (el.toast.dataset.last || '')) {
        el.toast.textContent = s.message;
        el.toast.dataset.last = s.message;
        el.toast.classList.add('show');
        clearTimeout(el.toast._t);
        el.toast._t = setTimeout(function () { el.toast.classList.remove('show'); }, 2600);
      }
      if (!s.message) {
        el.toast.classList.remove('show');
        el.toast.dataset.last = '';
      }
    }

    if (phase === 'jumpscare') {
      el.jsText.textContent = s.jumpscare.text || 'NO SCHOOLBACKS ON THE DESK!';
      el.jsSub.textContent = 'NOITE ' + s.night + ' · ' + s.clock + ' · NÃO DEVIA ESTAR AQUI';
    }

    if (phase === 'gameover' || phase === 'nightwin' || phase === 'victory') {
      if (phase === 'nightwin') {
        el.endEyebrow.textContent = '06:00 AM';
        el.endTitle.textContent = 'SINO';
        el.endSub.textContent = 'Sobreviveste à Noite ' + s.night + '. ' + (s.teacherName || 'O professor') + ' fica sozinho na ' + (s.room || 'sala') + '.';
        el.btnNext.classList.toggle('hidden', s.night >= 3);
        el.btnNext.textContent = 'PRÓXIMA NOITE';
      } else if (phase === 'victory') {
        el.endEyebrow.textContent = '06:00 AM';
        el.endTitle.textContent = 'SAÍSTE DA SALA';
        el.endSub.textContent = 'Três noites, três professores, três salas. Nenhum te viu sair. O caderno está cheio de frases que não escreveste.';
        el.btnNext.classList.add('hidden');
      } else {
        el.endEyebrow.textContent = s.clock;
        el.endTitle.textContent = 'DETENÇÃO';
        el.endSub.textContent = 'Falhaste a Noite ' + s.night + '. ' + (s.jumpscare.text || s.message || '');
        el.btnNext.classList.add('hidden');
      }
    }

    if (phase === 'menu') {
      const unlocked = s.unlocked || 1;
      document.querySelectorAll('.night-pick').forEach(function (b) {
        b.disabled = false;
        if (parseInt(b.dataset.night, 10) <= unlocked) b.title = 'Aberta';
      });
      if (s.unlocked && s.unlocked > 1) {
        el.status.textContent = 'Progresso: Noite ' + s.unlocked + ' desbloqueada · ENTER para começar';
      }
    }
  }

  // ============================================================== smoothing
  function smooth(dt) {
    const k = 1 - Math.pow(0.0009, dt);
    view.bag += (state.player.bag - view.bag) * k;
    view.study += (state.player.study - view.study) * k;
    view.teacherX += (state.teacher.x - view.teacherX) * Math.min(1, k * 1.6);
    view.look += (state.look - view.look) * k;
    view.danger += (state.danger - view.danger) * Math.min(1, k * 2);
    view.aiOpen += ((state.player.aiOpen ? 1 : 0) - view.aiOpen) * Math.min(1, k * 3);
  }

  // ================================================================ drawing
  function draw(now) {
    const w = canvas.width;
    const h = canvas.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);

    const scale = Math.min(w / LW, h / LH);
    const ox = (w - LW * scale) / 2;
    const oy = (h - LH * scale) / 2;
    ctx.setTransform(scale, 0, 0, scale, ox, oy);

    const t = now / 1000;
    const st = state;

    if (st.phase === 'menu') {
      drawMenuScene(t);
      return;
    }

    const shake = st.shake || 0;
    const sx = (Math.random() - 0.5) * 26 * shake;
    const sy = (Math.random() - 0.5) * 22 * shake;

    ctx.save();
    ctx.translate(sx, sy);
    drawRoom(st, t);
    drawTeacher(st, t);
    drawPlayerDesk(st, t);
    ctx.restore();

    drawLighting(st, t);

    if (st.phase === 'jumpscare') {
      drawJumpscare(st, t);
    } else {
      drawStatic(st.static * 0.5);
      drawDust(t, st);
    }

  }

  // ================================================================== ROOMS
  // One-point perspective shell. Each night is a different classroom.
  const CEIL_Y = 110;
  const FLOOR_Y = 560;
  const INSET_X = 140;

  function wallPt(side, u, v) {
    const x = side < 0 ? INSET_X * u : LW - INSET_X * u;
    const top = CEIL_Y * u;
    const bottom = LH - (LH - FLOOR_Y) * u;
    return { x: x, y: top + v * (bottom - top) };
  }

  function wallPatch(side, u0, u1, v0, v1, fill, stroke, lw) {
    const a = wallPt(side, u0, v0);
    const b = wallPt(side, u1, v0);
    const c = wallPt(side, u1, v1);
    const d = wallPt(side, u0, v1);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(c.x, c.y);
    ctx.lineTo(d.x, d.y);
    ctx.closePath();
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lw || 2;
      ctx.stroke();
    }
  }

  function drawShell(c) {
    let g = ctx.createLinearGradient(0, CEIL_Y, 0, FLOOR_Y);
    g.addColorStop(0, c.back0);
    g.addColorStop(0.55, c.back1);
    g.addColorStop(1, c.back2);
    ctx.fillStyle = g;
    ctx.fillRect(INSET_X, CEIL_Y, LW - INSET_X * 2, FLOOR_Y - CEIL_Y);

    g = ctx.createLinearGradient(0, 0, 0, CEIL_Y);
    g.addColorStop(0, c.ceil0);
    g.addColorStop(1, c.ceil1);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(LW, 0);
    ctx.lineTo(LW - INSET_X, CEIL_Y);
    ctx.lineTo(INSET_X, CEIL_Y);
    ctx.closePath();
    ctx.fill();

    g = ctx.createLinearGradient(0, FLOOR_Y, 0, LH);
    g.addColorStop(0, c.floor0);
    g.addColorStop(0.55, c.floor1);
    g.addColorStop(1, c.floor2);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(INSET_X, FLOOR_Y);
    ctx.lineTo(LW - INSET_X, FLOOR_Y);
    ctx.lineTo(LW, LH);
    ctx.lineTo(0, LH);
    ctx.closePath();
    ctx.fill();

    for (let side = -1; side <= 1; side += 2) {
      const gx0 = side < 0 ? 0 : LW;
      const gx1 = side < 0 ? INSET_X : LW - INSET_X;
      const wg = ctx.createLinearGradient(gx0, 0, gx1, 0);
      wg.addColorStop(0, c.side0);
      wg.addColorStop(1, c.side1);
      ctx.fillStyle = wg;
      ctx.beginPath();
      ctx.moveTo(gx0, 0);
      ctx.lineTo(gx1, CEIL_Y);
      ctx.lineTo(gx1, FLOOR_Y);
      ctx.lineTo(gx0, LH);
      ctx.closePath();
      ctx.fill();
    }

    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(INSET_X, CEIL_Y);
    ctx.lineTo(INSET_X, FLOOR_Y);
    ctx.moveTo(LW - INSET_X, CEIL_Y);
    ctx.lineTo(LW - INSET_X, FLOOR_Y);
    ctx.stroke();
  }

  function drawFloorGrid(vx, color, lw, cols) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = lw || 1.4;
    for (let i = -cols; i <= cols; i++) {
      ctx.beginPath();
      ctx.moveTo(vx + i * 26, FLOOR_Y);
      ctx.lineTo(vx + i * 170, LH + 30);
      ctx.stroke();
    }
    for (let i = 1; i <= 8; i++) {
      const y = FLOOR_Y + Math.pow(i / 8, 1.85) * (LH - FLOOR_Y);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(LW, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawWallClock(cx, cy, r, prog, face, rim, hand) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.beginPath();
    ctx.arc(3, 4, r + 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = rim;
    ctx.beginPath();
    ctx.arc(0, 0, r + 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = face;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(30,36,30,0.7)';
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (r - 6), Math.sin(a) * (r - 6));
      ctx.lineTo(Math.cos(a) * (r - 1), Math.sin(a) * (r - 1));
      ctx.stroke();
    }
    // 12:00 AM to 6:00 AM is half a turn on the clock face
    const hourA = -Math.PI / 2 + Math.PI * prog;
    const minA = -Math.PI / 2 + Math.PI * 2 * (prog * 6);
    ctx.strokeStyle = hand;
    ctx.lineCap = 'round';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(hourA) * r * 0.5, Math.sin(hourA) * r * 0.5);
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(minA) * r * 0.78, Math.sin(minA) * r * 0.78);
    ctx.stroke();
    ctx.fillStyle = hand;
    ctx.beginPath();
    ctx.arc(0, 0, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawPaperScraps(shift, seed) {
    ctx.save();
    for (let i = 0; i < 14; i++) {
      const y = 610 + rnd(i + seed) * 270;
      const x = 160 + rnd(i + 30 + seed) * 1240 - shift * (0.6 + rnd(i) * 0.5);
      const w = 14 + rnd(i + 2) * 26;
      const h = 6 + rnd(i + 5) * 14;
      ctx.fillStyle = 'rgba(214,210,190,' + (0.06 + rnd(i + 8) * 0.12).toFixed(3) + ')';
      ctx.beginPath();
      ctx.ellipse(x, y, w, h, rnd(i + 4) * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawRoom(st, t) {
    if (st.night === 2) drawRoomLab(st, t);
    else if (st.night === 3) drawRoomExam(st, t);
    else drawRoomEnglish(st, t);
  }

  // ------------------------------------------------------------------ night 1
  function drawRoomEnglish(st, t) {
    const shift = view.look * 60;
    const flick = st.flicker === undefined ? 1 : st.flicker;

    drawShell({
      ceil0: '#04070a', ceil1: '#101a14',
      back0: '#23331f', back1: '#17241c', back2: '#0c1410',
      side0: '#0a1310', side1: '#141f18',
      floor0: '#0d1210', floor1: '#121a14', floor2: '#060809',
    });

    // plaster grime on the back wall
    for (let i = 0; i < 44; i++) {
      const bx = INSET_X + rnd(i + 1) * (LW - INSET_X * 2);
      const by = CEIL_Y + rnd(i + 21) * (FLOOR_Y - CEIL_Y);
      ctx.fillStyle = 'rgba(46,66,48,' + (0.035 + rnd(i + 3) * 0.055).toFixed(3) + ')';
      ctx.beginPath();
      ctx.ellipse(bx, by, 30 + rnd(i + 7) * 110, 14 + rnd(i + 9) * 46, rnd(i + 4) * 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // wooden wainscot on the back wall and both side walls
    ctx.fillStyle = 'rgba(9,15,11,0.92)';
    ctx.fillRect(INSET_X, 468, LW - INSET_X * 2, 40);
    ctx.fillStyle = 'rgba(120,150,120,0.16)';
    ctx.fillRect(INSET_X, 466, LW - INSET_X * 2, 3);
    wallPatch(-1, 0, 1, 0.71, 0.79, 'rgba(9,14,11,0.9)', 'rgba(120,150,120,0.14)', 2);
    wallPatch(1, 0, 1, 0.71, 0.79, 'rgba(9,14,11,0.9)', 'rgba(120,150,120,0.14)', 2);

    drawChalkBoard(st, t, shift, flick);
    drawEnglishWindow(st, t, shift);
    drawEnglishDoor(st, t, shift);
    drawCeilingTubes(flick, t);
    drawFloorGrid(800 - shift, 'rgba(140,170,145,0.05)', 1.3, 9);
    drawSchoolDesks(shift);
    drawClassPosters(shift);
    drawPaperScraps(shift, 1);

    // wall clock between the door and the board
    drawWallClock(382, 208, 30, st.progress || 0, '#c9cbb8', '#3b352a', '#232019');
  }

  function drawChalkBoard(st, t, shift, flick) {
    const bx = 428 - shift * 0.3;
    const by = 132;
    const bw = 716;
    const bh = 300;

    ctx.fillStyle = '#2b2016';
    ctx.fillRect(bx - 18, by - 18, bw + 36, bh + 36);
    ctx.fillStyle = '#3d2d1f';
    ctx.fillRect(bx - 18, by - 18, bw + 36, 7);
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(bx - 18, by + bh + 18, bw + 36, 6);

    const g = ctx.createLinearGradient(bx, by, bx + bw, by + bh);
    g.addColorStop(0, '#0e2619');
    g.addColorStop(0.45, '#0a1f15');
    g.addColorStop(1, '#081811');
    ctx.fillStyle = g;
    ctx.fillRect(bx, by, bw, bh);

    // old chalk smudges
    for (let i = 0; i < 30; i++) {
      const rx = bx + rnd(i + 3) * bw;
      const ry = by + rnd(i + 11) * bh;
      ctx.fillStyle = 'rgba(205,224,208,0.035)';
      ctx.beginPath();
      ctx.ellipse(rx, ry, 24 + rnd(i) * 70, 6 + rnd(i + 5) * 18, rnd(i + 2), 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.save();
    ctx.translate(bx, by);
    chalkText('UNIT 6 - IRREGULAR VERBS', bw / 2, 40, 26, '#e6eee4', 0.94, 'center');
    ctx.strokeStyle = 'rgba(230,238,228,0.3)';
    ctx.beginPath();
    ctx.moveTo(150, 52);
    ctx.lineTo(bw - 150, 52);
    ctx.stroke();
    for (let i = 0; i < VERBS.length; i++) {
      const col = i < 6 ? 0 : 1;
      const row = i % 6;
      chalkText(VERBS[i], 44 + col * 344, 84 + row * 27, 17, '#cfe0d2', 0.8);
    }
    chalkText('NO BAGS ON THE DESK', bw / 2, bh - 36, 20, '#d8a89a', 0.78, 'center');
    chalkText('I CAN HEAR YOU', bw - 34, bh - 12, 14, '#c9857a', 0.6, 'right');
    chalkText('STAY - STAYED - STAYED FOREVER', 30, bh - 58, 12, '#a9b8a6', 0.45);
    ctx.restore();

    // chalk tray and stubs
    ctx.fillStyle = '#3d2d1f';
    ctx.fillRect(bx - 26, by + bh + 8, bw + 52, 15);
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(bx - 26, by + bh + 23, bw + 52, 4);
    ctx.fillStyle = '#d9dfd2';
    ctx.fillRect(bx + 118, by + bh + 10, 26, 7);
    ctx.fillRect(bx + 198, by + bh + 10, 20, 6);
    ctx.fillStyle = '#b9bdb0';
    ctx.fillRect(bx + 512, by + bh + 11, 34, 6);

    for (let i = 0; i < 12; i++) {
      const tt = (t * 0.4 + i * 0.37) % 1;
      const px = bx + 60 + rnd(i) * (bw - 120);
      const py = by + bh - tt * 86;
      ctx.fillStyle = 'rgba(220,235,220,' + (0.1 * (1 - tt)).toFixed(3) + ')';
      ctx.beginPath();
      ctx.arc(px, py, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawEnglishWindow(st, t, shift) {
    const wx = 1210 - shift * 0.5;
    const wy = 168;
    const ww = 250;
    const wh = 268;

    // recess
    ctx.fillStyle = '#182219';
    ctx.fillRect(wx - 14, wy - 14, ww + 28, wh + 28);
    const g = ctx.createLinearGradient(wx, wy, wx, wy + wh);
    g.addColorStop(0, '#0c1722');
    g.addColorStop(0.62, '#0a1320');
    g.addColorStop(1, '#060d16');
    ctx.fillStyle = g;
    ctx.fillRect(wx, wy, ww, wh);

    // moon behind thin cloud
    ctx.save();
    ctx.shadowColor = 'rgba(200,220,240,0.5)';
    ctx.shadowBlur = 36;
    ctx.fillStyle = '#cbd6e0';
    ctx.beginPath();
    ctx.arc(wx + 176, wy + 56, 21, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = 'rgba(205,216,226,0.09)';
    ctx.beginPath();
    ctx.arc(wx + 176, wy + 56, 52, 0, Math.PI * 2);
    ctx.fill();

    // rooflines and bare trees
    ctx.fillStyle = '#04090e';
    ctx.beginPath();
    ctx.moveTo(wx, wy + wh);
    for (let i = 0; i <= 12; i++) {
      const px = wx + (i / 12) * ww;
      const hgt = 30 + rnd(i + 2) * 68;
      ctx.lineTo(px, wy + wh - hgt);
      ctx.lineTo(px + ww / 24, wy + wh - hgt);
    }
    ctx.lineTo(wx + ww, wy + wh);
    ctx.closePath();
    ctx.fill();

    // rain
    ctx.strokeStyle = 'rgba(168,196,220,0.12)';
    ctx.lineWidth = 1.3;
    for (let i = 0; i < 22; i++) {
      const sp = 90 + rnd(i) * 130;
      const px = wx + ((rnd(i + 9) * ww + t * sp) % ww);
      const py = wy + ((rnd(i + 4) * wh + t * sp * 2.6) % wh);
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px - 6, py + 18);
      ctx.stroke();
    }

    // mullions
    ctx.fillStyle = '#1d2a20';
    ctx.fillRect(wx, wy + wh / 2 - 4, ww, 8);
    ctx.fillRect(wx + ww / 2 - 4, wy, 8, wh);
    ctx.fillStyle = '#243126';
    ctx.fillRect(wx - 14, wy + wh, ww + 28, 12);

    // radiator under the sill
    ctx.fillStyle = '#1a221c';
    ctx.fillRect(wx + 10, wy + wh + 12, ww - 20, 62);
    ctx.strokeStyle = 'rgba(120,150,130,0.18)';
    ctx.lineWidth = 3;
    for (let i = 0; i < 11; i++) {
      const x = wx + 20 + i * 21;
      ctx.beginPath();
      ctx.moveTo(x, wy + wh + 16);
      ctx.lineTo(x, wy + wh + 68);
      ctx.stroke();
    }

    // light spill on the floor
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const lg = ctx.createLinearGradient(wx, wy + wh, wx, wy + wh + 230);
    lg.addColorStop(0, 'rgba(90,130,175,0.11)');
    lg.addColorStop(1, 'rgba(90,130,175,0)');
    ctx.fillStyle = lg;
    ctx.beginPath();
    ctx.moveTo(wx, wy + wh);
    ctx.lineTo(wx + ww, wy + wh);
    ctx.lineTo(wx + ww + 70, wy + wh + 250);
    ctx.lineTo(wx - 70, wy + wh + 250);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawEnglishDoor(st, t, shift) {
    const dx = 160 - shift * 0.28;
    const dy = 196;
    const dw = 196;
    const dh = 364;

    ctx.fillStyle = '#121b14';
    ctx.fillRect(dx - 16, dy - 16, dw + 32, dh + 16);
    const g = ctx.createLinearGradient(dx, dy, dx + dw, dy);
    g.addColorStop(0, '#0e1a13');
    g.addColorStop(1, '#0a1410');
    ctx.fillStyle = g;
    ctx.fillRect(dx, dy, dw, dh);

    ctx.strokeStyle = 'rgba(120,150,130,0.16)';
    ctx.lineWidth = 2;
    ctx.strokeRect(dx + 20, dy + 26, dw - 40, 120);
    ctx.strokeRect(dx + 20, dy + 168, dw - 40, 132);

    // glass panel with corridor light
    ctx.fillStyle = '#05090b';
    ctx.fillRect(dx + 36, dy + 48, dw - 72, 70);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const cg = ctx.createLinearGradient(dx + 36, dy + 48, dx + 36, dy + 118);
    cg.addColorStop(0, 'rgba(130,160,140,0.24)');
    cg.addColorStop(1, 'rgba(130,160,140,0.02)');
    ctx.fillStyle = cg;
    ctx.fillRect(dx + 36, dy + 48, dw - 72, 70);
    ctx.restore();

    ctx.fillStyle = '#39413a';
    ctx.beginPath();
    ctx.arc(dx + dw - 24, dy + 214, 7, 0, Math.PI * 2);
    ctx.fill();

    chalkText('SALA 6', dx + dw / 2, dy - 34, 15, 'rgba(200,215,200,0.4)', 0.7, 'center');

    // corridor light under the door
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const sp = ctx.createLinearGradient(dx, dy + dh, dx, dy + dh + 90);
    sp.addColorStop(0, 'rgba(140,165,145,0.13)');
    sp.addColorStop(1, 'rgba(140,165,145,0)');
    ctx.fillStyle = sp;
    ctx.beginPath();
    ctx.moveTo(dx, dy + dh);
    ctx.lineTo(dx + dw, dy + dh);
    ctx.lineTo(dx + dw + 60, dy + dh + 96);
    ctx.lineTo(dx - 60, dy + dh + 96);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawCeilingTubes(flick, t) {
    const tubes = [
      { x: 240, y: 34, w: 250, h: 16, local: 0.8 },
      { x: 690, y: 24, w: 300, h: 18, local: flick },
      { x: 1170, y: 34, w: 240, h: 16, local: 0.82 },
    ];
    for (let i = 0; i < tubes.length; i++) {
      const tb = tubes[i];
      const local = tb.local * (0.9 + 0.1 * Math.sin(t * 13 + i));
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.shadowColor = 'rgba(222,240,222,0.5)';
      ctx.shadowBlur = 38 * local;
      ctx.fillStyle = 'rgba(214,231,208,' + (0.5 * local).toFixed(3) + ')';
      ctx.fillRect(tb.x, tb.y, tb.w, tb.h);
      ctx.restore();

      ctx.fillStyle = '#2b332c';
      ctx.fillRect(tb.x - 12, tb.y - 7, tb.w + 24, 7);

      const lg = ctx.createLinearGradient(0, tb.y + tb.h, 0, tb.y + 380);
      lg.addColorStop(0, 'rgba(200,225,200,' + (0.09 * local).toFixed(3) + ')');
      lg.addColorStop(1, 'rgba(200,225,200,0)');
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.moveTo(tb.x, tb.y + tb.h);
      ctx.lineTo(tb.x + tb.w, tb.y + tb.h);
      ctx.lineTo(tb.x + tb.w + 130, tb.y + 380);
      ctx.lineTo(tb.x - 130, tb.y + 380);
      ctx.closePath();
      ctx.fill();
    }
  }

  function drawSchoolDesks(shift) {
    const rows = [
      { y: 486, s: 0.6, a: 0.5 },
      { y: 514, s: 0.78, a: 0.72 },
      { y: 552, s: 0.98, a: 1.0 },
    ];
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r];
      for (let c = 0; c < 4; c++) {
        const x = 330 + c * 250 - shift * (0.45 + r * 0.15) - r * 26;
        const y = row.y;
        const s = row.s;
        ctx.save();
        ctx.globalAlpha = row.a;
        // metal frame shadow
        ctx.fillStyle = 'rgba(0,0,0,0.4)';
        ctx.beginPath();
        ctx.ellipse(x + 106 * s, y + 96 * s, 118 * s, 12 * s, 0, 0, Math.PI * 2);
        ctx.fill();
        // top
        const g = ctx.createLinearGradient(x, y, x, y + 26 * s);
        g.addColorStop(0, '#3a2c1f');
        g.addColorStop(1, '#1b1510');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + 210 * s, y - 8 * s);
        ctx.lineTo(x + 224 * s, y + 16 * s);
        ctx.lineTo(x + 10 * s, y + 24 * s);
        ctx.closePath();
        ctx.fill();
        // edge highlight
        ctx.strokeStyle = 'rgba(198,168,124,0.18)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + 210 * s, y - 8 * s);
        ctx.stroke();
        // legs
        ctx.fillStyle = '#120e0a';
        ctx.fillRect(x + 20 * s, y + 22 * s, 7 * s, 78 * s);
        ctx.fillRect(x + 190 * s, y + 12 * s, 7 * s, 78 * s);
        ctx.fillStyle = '#191919';
        ctx.fillRect(x + 24 * s, y + 96 * s, 30 * s, 4 * s);
        // chair
        ctx.fillStyle = '#15100c';
        ctx.fillRect(x + 60 * s, y + 8 * s, 92 * s, 9 * s);
        ctx.fillRect(x + 62 * s, y - 36 * s, 88 * s, 8 * s);
        ctx.fillRect(x + 62 * s, y - 36 * s, 6 * s, 46 * s);
        ctx.fillRect(x + 143 * s, y - 36 * s, 6 * s, 46 * s);
        // paper on the desk
        ctx.fillStyle = 'rgba(206,204,186,' + (0.16 * row.a) + ')';
        ctx.fillRect(x + 66 * s, y + 3 * s, 52 * s, 9 * s);
        ctx.restore();
      }
    }
  }

  function drawClassPosters(shift) {
    // paper notice on the left wall, in perspective
    wallPatch(-1, 0.34, 0.74, 0.2, 0.44, 'rgba(210,206,186,0.16)', 'rgba(210,206,186,0.22)', 2);
    const p1 = wallPt(-1, 0.38, 0.24);
    const p2 = wallPt(-1, 0.62, 0.24);
    ctx.strokeStyle = 'rgba(210,210,190,0.22)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();

    // fire extinguisher on the right wall
    const fx = LW - 96;
    ctx.fillStyle = '#4a1a16';
    ctx.fillRect(fx, 400, 26, 74);
    ctx.fillStyle = '#2d1210';
    ctx.fillRect(fx + 6, 388, 14, 14);
    ctx.fillStyle = 'rgba(200,200,190,0.25)';
    ctx.fillRect(fx + 2, 404, 6, 40);

    ctx.save();
    ctx.globalAlpha = 0.5;
    chalkText('NO', 330 - shift * 0.3, 228, 14, 'rgba(200,210,195,0.6)', 0.7, 'center');
    chalkText('BAGS', 330 - shift * 0.3, 246, 14, 'rgba(200,210,195,0.6)', 0.7, 'center');
    ctx.restore();
  }

  // ------------------------------------------------------------------ night 2
  function drawRoomLab(st, t) {
    const shift = view.look * 60;
    const flick = st.flicker === undefined ? 1 : st.flicker;

    drawShell({
      ceil0: '#04070b', ceil1: '#111a24',
      back0: '#1e2a36', back1: '#151e28', back2: '#0a1018',
      side0: '#080e14', side1: '#141d26',
      floor0: '#0c1218', floor1: '#111a22', floor2: '#05080c',
    });

    // painted block wall
    ctx.strokeStyle = 'rgba(120,150,175,0.06)';
    ctx.lineWidth = 1.6;
    for (let y = 130; y < FLOOR_Y; y += 34) {
      ctx.beginPath();
      ctx.moveTo(INSET_X, y);
      ctx.lineTo(LW - INSET_X, y);
      ctx.stroke();
      for (let x = INSET_X + ((y / 34) % 2 === 0 ? 0 : 60); x < LW - INSET_X; x += 120) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + 34);
        ctx.stroke();
      }
    }

    // blue LED strip along the top of the back wall
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.shadowColor = 'rgba(90,200,255,0.6)';
    ctx.shadowBlur = 26;
    ctx.fillStyle = 'rgba(90,200,255,0.5)';
    ctx.fillRect(INSET_X + 10, CEIL_Y + 6, LW - INSET_X * 2 - 20, 4);
    ctx.restore();

    drawCableTray(shift);
    drawCodeBoard(st, t, shift, flick);
    drawLabWindow(st, t, shift);
    drawLabDoor(st, t, shift);
    drawServerRack(shift);
    drawFloorGrid(800 - shift, 'rgba(110,170,200,0.05)', 1.2, 10);
    drawLabRows(shift);
    drawPaperScraps(shift, 7);

    drawWallClock(386, 196, 26, st.progress || 0, '#c7d2d8', '#2a333b', '#1c2a33');
  }

  function drawCableTray(shift) {
    ctx.save();
    for (let i = 0; i < 3; i++) {
      const y = 30 + i * 22;
      const w = 700 - i * 90;
      const x = 450 + i * 45 - shift * 0.2;
      ctx.fillStyle = 'rgba(30,40,50,0.85)';
      ctx.fillRect(x, y, w, 8);
      ctx.strokeStyle = 'rgba(110,150,180,0.12)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x, y + 9);
      ctx.lineTo(x + w, y + 9);
      ctx.stroke();
      // hanging cables
      ctx.strokeStyle = 'rgba(20,26,32,0.9)';
      ctx.lineWidth = 2.4;
      for (let c = 0; c < 5; c++) {
        ctx.beginPath();
        ctx.moveTo(x + 40 + c * (w / 5), y + 8);
        ctx.quadraticCurveTo(x + 60 + c * (w / 5), y + 70, x + 80 + c * (w / 5), y + 20);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawCodeBoard(st, t, shift, flick) {
    const bx = 430 - shift * 0.3;
    const by = 150;
    const bw = 620;
    const bh = 264;

    ctx.fillStyle = '#465259';
    ctx.fillRect(bx - 14, by - 14, bw + 28, bh + 28);
    const g = ctx.createLinearGradient(bx, by, bx + bw, by + bh);
    g.addColorStop(0, '#c9d2d4');
    g.addColorStop(0.55, '#b7c2c6');
    g.addColorStop(1, '#9fabb0');
    ctx.fillStyle = g;
    ctx.fillRect(bx, by, bw, bh);
    // glare
    const gg = ctx.createLinearGradient(bx + 60, by, bx + 260, by + bh);
    gg.addColorStop(0, 'rgba(255,255,255,0.22)');
    gg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gg;
    ctx.fillRect(bx, by, bw, bh);
    // old marker ghosts
    ctx.fillStyle = 'rgba(70,90,100,0.09)';
    for (let i = 0; i < 12; i++) {
      ctx.fillRect(bx + 30 + rnd(i) * (bw - 120), by + 26 + rnd(i + 5) * (bh - 70), 60 + rnd(i + 2) * 120, 4);
    }

    ctx.save();
    ctx.translate(bx, by);
    ctx.font = 'bold 22px "Consolas", monospace';
    ctx.fillStyle = '#1d3a4d';
    ctx.fillText('AULA 07  ·  ESTRUTURAS DE DADOS', 34, 44);
    ctx.strokeStyle = 'rgba(30,60,80,0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(34, 56);
    ctx.lineTo(bw - 40, 56);
    ctx.stroke();
    const lines = [
      'while (alive) {',
      '    write_code();     // no IA',
      '    hide_chat();      // ESPACO',
      '    if (teacher_looks) {',
      '        pretend_to_work();',
      '    }',
      '}',
    ];
    ctx.font = '17px "Consolas", monospace';
    for (let i = 0; i < lines.length; i++) {
      ctx.fillStyle = i === 4 ? '#8a3a2c' : '#25404f';
      ctx.fillText(lines[i], 42, 88 + i * 24);
    }
    ctx.fillStyle = '#8a3a2c';
    ctx.font = 'bold 15px "Consolas", monospace';
    ctx.fillText('COMPILAR NAO E APRENDER.', bw - 236, bh - 22);
    ctx.restore();

    // markers
    ctx.fillStyle = '#2c353a';
    ctx.fillRect(bx - 18, by + bh + 8, bw + 36, 12);
    ctx.fillStyle = '#c24a3a';
    ctx.fillRect(bx + 90, by + bh + 10, 30, 6);
    ctx.fillStyle = '#3f7fbf';
    ctx.fillRect(bx + 140, by + bh + 10, 26, 6);
  }

  function drawLabWindow(st, t, shift) {
    const wx = 1160 - shift * 0.55;
    const wy = 156;
    const ww = 296;
    const wh = 286;

    ctx.fillStyle = '#0c141b';
    ctx.fillRect(wx - 12, wy - 12, ww + 24, wh + 24);
    const g = ctx.createLinearGradient(wx, wy, wx, wy + wh);
    g.addColorStop(0, '#0d1a26');
    g.addColorStop(0.6, '#0a141e');
    g.addColorStop(1, '#060c14');
    ctx.fillStyle = g;
    ctx.fillRect(wx, wy, ww, wh);

    // distant city lights
    for (let i = 0; i < 40; i++) {
      const lx = wx + 8 + rnd(i + 4) * (ww - 16);
      const ly = wy + wh - 40 - rnd(i + 9) * 110;
      const warm = rnd(i + 2) > 0.45;
      ctx.fillStyle = warm ? 'rgba(232,196,120,0.5)' : 'rgba(150,190,220,0.35)';
      ctx.fillRect(lx, ly, 3, 3 + rnd(i) * 5);
      if (rnd(i + 6) > 0.6) {
        ctx.fillStyle = 'rgba(10,16,24,0.9)';
        ctx.fillRect(lx - 4, ly - 2, 12, 22);
      }
    }
    // skyline silhouette
    ctx.fillStyle = '#04080d';
    for (let i = 0; i < 9; i++) {
      const bw2 = 24 + rnd(i + 12) * 46;
      const bh2 = 30 + rnd(i + 3) * 100;
      ctx.fillRect(wx + i * (ww / 9), wy + wh - bh2, bw2, bh2);
    }

    // rain
    ctx.strokeStyle = 'rgba(160,195,225,0.12)';
    ctx.lineWidth = 1.2;
    for (let i = 0; i < 26; i++) {
      const sp = 100 + rnd(i) * 140;
      const px = wx + ((rnd(i + 9) * ww + t * sp) % ww);
      const py = wy + ((rnd(i + 4) * wh + t * sp * 2.4) % wh);
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px - 5, py + 17);
      ctx.stroke();
    }

    // venetian blinds, half open
    for (let i = 0; i < 11; i++) {
      const y = wy + i * 22;
      ctx.fillStyle = 'rgba(52,64,74,0.9)';
      ctx.fillRect(wx - 4, y, ww + 8, 11);
      ctx.fillStyle = 'rgba(120,150,170,0.10)';
      ctx.fillRect(wx - 4, y, ww + 8, 2);
    }
    ctx.fillStyle = '#2b363e';
    ctx.fillRect(wx - 4, wy + 11 * 22, ww + 8, 8);
    // pull cord
    ctx.strokeStyle = 'rgba(160,175,185,0.4)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(wx + ww - 18, wy + 20);
    ctx.lineTo(wx + ww - 18, wy + wh - 10);
    ctx.stroke();

    // frame
    ctx.strokeStyle = '#1b252d';
    ctx.lineWidth = 8;
    ctx.strokeRect(wx - 6, wy - 6, ww + 12, wh + 12);

    // cool spill
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const lg = ctx.createLinearGradient(wx, wy + wh, wx, wy + wh + 210);
    lg.addColorStop(0, 'rgba(110,170,215,0.13)');
    lg.addColorStop(1, 'rgba(110,170,215,0)');
    ctx.fillStyle = lg;
    ctx.beginPath();
    ctx.moveTo(wx, wy + wh);
    ctx.lineTo(wx + ww, wy + wh);
    ctx.lineTo(wx + ww + 50, wy + wh + 230);
    ctx.lineTo(wx - 50, wy + wh + 230);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawLabDoor(st, t, shift) {
    const dx = 168 - shift * 0.28;
    const dy = 210;
    const dw = 188;
    const dh = 350;

    ctx.fillStyle = '#131b22';
    ctx.fillRect(dx - 14, dy - 14, dw + 28, dh + 14);
    const g = ctx.createLinearGradient(dx, dy, dx + dw, dy);
    g.addColorStop(0, '#16212b');
    g.addColorStop(1, '#0d151c');
    ctx.fillStyle = g;
    ctx.fillRect(dx, dy, dw, dh);

    // steel kick plate
    ctx.fillStyle = 'rgba(150,170,185,0.13)';
    ctx.fillRect(dx + 10, dy + dh - 70, dw - 20, 62);

    // narrow glass slit
    ctx.fillStyle = '#050a0e';
    ctx.fillRect(dx + 66, dy + 44, dw - 132, 118);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = 'rgba(120,160,190,0.14)';
    ctx.fillRect(dx + 66, dy + 44, dw - 132, 118);
    ctx.restore();

    ctx.fillStyle = '#3a444c';
    ctx.fillRect(dx + 20, dy + 196, 46, 9);
    chalkText('LAB 2', dx + dw / 2, dy - 30, 15, 'rgba(180,205,220,0.45)', 0.7, 'center');

    // teacher shadow behind the glass during corridor patrol
    if (st.teacher.state === 'corridor') {
      ctx.fillStyle = 'rgba(6,10,14,0.8)';
      ctx.beginPath();
      ctx.ellipse(dx + dw / 2, dy + 96, 18, 22, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(dx + dw / 2 - 20, dy + 112, 40, 46);
    }
  }

  function drawServerRack(shift) {
    const x = LW - 128;
    const y = 300;
    ctx.fillStyle = '#0f161d';
    ctx.fillRect(x, y, 96, 258);
    ctx.strokeStyle = 'rgba(120,160,190,0.2)';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, 96, 258);
    for (let i = 0; i < 7; i++) {
      const sy = y + 12 + i * 34;
      ctx.fillStyle = '#151f28';
      ctx.fillRect(x + 8, sy, 80, 28);
      for (let k = 0; k < 3; k++) {
        const on = rnd(i * 3 + k + Math.floor(performance.now() / 420)) > 0.45;
        ctx.fillStyle = on ? (k === 1 ? 'rgba(90,220,150,0.9)' : 'rgba(90,170,255,0.85)') : 'rgba(40,60,72,0.7)';
        ctx.fillRect(x + 58 + k * 10, sy + 10, 5, 5);
      }
    }
  }

  function drawLabRows(shift) {
    const rows = [
      { y: 490, s: 0.6, a: 0.55 },
      { y: 524, s: 0.8, a: 0.8 },
      { y: 566, s: 1.0, a: 1.0 },
    ];
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r];
      for (let c = 0; c < 3; c++) {
        const x = 290 + c * 330 - shift * (0.45 + r * 0.16) - r * 30;
        const y = row.y;
        const s = row.s;
        ctx.save();
        ctx.globalAlpha = row.a;

        // desk
        const g = ctx.createLinearGradient(x, y, x, y + 30 * s);
        g.addColorStop(0, '#33414b');
        g.addColorStop(1, '#18222a');
        ctx.fillStyle = g;
        ctx.fillRect(x, y, 258 * s, 26 * s);
        ctx.fillStyle = 'rgba(140,175,200,0.12)';
        ctx.fillRect(x, y, 258 * s, 3 * s);
        ctx.fillStyle = '#111820';
        ctx.fillRect(x + 16 * s, y + 26 * s, 8 * s, 72 * s);
        ctx.fillRect(x + 232 * s, y + 26 * s, 8 * s, 72 * s);

        // monitor seen from behind
        const mx = x + 70 * s;
        const my = y - 96 * s;
        ctx.fillStyle = '#0b1117';
        ctx.beginPath();
        ctx.moveTo(mx, my);
        ctx.lineTo(mx + 120 * s, my);
        ctx.lineTo(mx + 126 * s, my + 76 * s);
        ctx.lineTo(mx - 6 * s, my + 76 * s);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(120,150,175,0.16)';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        // vent slots
        ctx.strokeStyle = 'rgba(120,150,175,0.1)';
        for (let v = 0; v < 5; v++) {
          ctx.beginPath();
          ctx.moveTo(mx + 16 * s, my + 20 * s + v * 9 * s);
          ctx.lineTo(mx + 100 * s, my + 20 * s + v * 9 * s);
          ctx.stroke();
        }
        // stand
        ctx.fillStyle = '#0a0f14';
        ctx.fillRect(mx + 50 * s, my + 76 * s, 24 * s, 16 * s);
        // screen glow bleeding around the edges
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const pulse = 0.35 + 0.18 * Math.sin(performance.now() / 900 + c + r);
        const rg = ctx.createRadialGradient(mx + 60 * s, my + 36 * s, 6, mx + 60 * s, my + 36 * s, 120 * s);
        rg.addColorStop(0, 'rgba(90,190,240,' + (0.16 * pulse).toFixed(3) + ')');
        rg.addColorStop(1, 'rgba(90,190,240,0)');
        ctx.fillStyle = rg;
        ctx.fillRect(mx - 90 * s, my - 70 * s, 300 * s, 260 * s);
        ctx.restore();

        // keyboard and mug
        ctx.fillStyle = '#1a242c';
        ctx.fillRect(mx + 14 * s, y + 8 * s, 96 * s, 12 * s);
        ctx.fillStyle = 'rgba(160,185,200,0.2)';
        for (let k = 0; k < 12; k++) {
          ctx.fillRect(mx + 18 * s + k * 8 * s, y + 10 * s, 5 * s, 8 * s);
        }
        ctx.fillStyle = '#2c3a44';
        ctx.beginPath();
        ctx.ellipse(x + 200 * s, y + 6 * s, 11 * s, 14 * s, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  // ------------------------------------------------------------------ night 3
  function drawRoomExam(st, t) {
    const shift = view.look * 60;
    const flick = st.flicker === undefined ? 1 : st.flicker;
    const bolt = Math.pow(Math.max(0, Math.sin(t * 0.85)), 26);

    drawShell({
      ceil0: '#05040a', ceil1: '#15121a',
      back0: '#2a231c', back1: '#1b1713', back2: '#0c0a09',
      side0: '#0a0808', side1: '#16120f',
      floor0: '#0d0c0b', floor1: '#141210', floor2: '#060505',
    });

    // pealing plaster on the back wall
    for (let i = 0; i < 52; i++) {
      const bx = INSET_X + rnd(i + 1) * (LW - INSET_X * 2);
      const by = CEIL_Y + rnd(i + 21) * (FLOOR_Y - CEIL_Y);
      ctx.fillStyle = 'rgba(70,58,44,' + (0.03 + rnd(i + 3) * 0.06).toFixed(3) + ')';
      ctx.beginPath();
      ctx.ellipse(bx, by, 26 + rnd(i + 7) * 130, 12 + rnd(i + 9) * 52, rnd(i + 4) * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    // water stain under the window
    ctx.fillStyle = 'rgba(40,34,26,0.4)';
    ctx.beginPath();
    ctx.ellipse(1232, 386, 130, 54, 0.1, 0, Math.PI * 2);
    ctx.fill();

    // skirting board
    ctx.fillStyle = 'rgba(10,9,8,0.92)';
    ctx.fillRect(INSET_X, 528, LW - INSET_X * 2, 32);
    wallPatch(-1, 0, 1, 0.83, 0.9, 'rgba(10,9,8,0.9)', 'rgba(120,100,80,0.1)', 2);
    wallPatch(1, 0, 1, 0.83, 0.9, 'rgba(10,9,8,0.9)', 'rgba(120,100,80,0.1)', 2);

    drawExamBoard(st, t, shift);
    drawExamWindows(st, t, shift, bolt);
    drawExamDoor(st, t, shift);
    drawPendantLamps(st, t, flick);
    drawFloorGrid(800 - shift, 'rgba(180,160,130,0.045)', 1.4, 9);
    drawExamRows(shift);
    drawPaperScraps(shift, 13);
    drawWallClock(404, 214, 32, st.progress || 0, '#c8c2ac', '#2e2a24', '#1d1a16');

    // lightning wash on the whole room
    if (bolt > 0.02) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = 'rgba(150,180,225,' + (0.16 * bolt).toFixed(3) + ')';
      ctx.fillRect(0, 0, LW, LH);
      ctx.restore();
    }
  }

  function drawExamBoard(st, t, shift) {
    const bx = 446 - shift * 0.3;
    const by = 150;
    const bw = 610;
    const bh = 288;

    ctx.fillStyle = '#2d2318';
    ctx.fillRect(bx - 16, by - 16, bw + 32, bh + 32);
    const g = ctx.createLinearGradient(bx, by, bx + bw, by + bh);
    g.addColorStop(0, '#101c14');
    g.addColorStop(0.6, '#0b160f');
    g.addColorStop(1, '#08110c');
    ctx.fillStyle = g;
    ctx.fillRect(bx, by, bw, bh);

    ctx.save();
    ctx.translate(bx, by);
    chalkText('AVALIAÇÃO  ·  REDES DE COMUNICAÇÃO', bw / 2, 38, 21, '#e6eee4', 0.9, 'center');
    ctx.strokeStyle = 'rgba(230,238,228,0.28)';
    ctx.beginPath();
    ctx.moveTo(120, 50);
    ctx.lineTo(bw - 120, 50);
    ctx.stroke();
    const qs = [
      '1. Porta padrão do HTTPS?',
      '2. Em que camada OSI vive o IP?',
      '3. O que faz o DNS?',
      '4. TCP é orientado a...?',
      '5. MAC address pertence a que camada?',
      '6. O que é um broadcast?',
    ];
    for (let i = 0; i < qs.length; i++) {
      chalkText(qs[i], 44, 82 + i * 28, 16, '#cfe0d2', 0.78);
    }
    chalkText('OLHOS NO QUADRO. NÃO NOS COLEGAS.', bw / 2, bh - 32, 17, '#d8a89a', 0.72, 'center');
    chalkText('120 MINUTOS', 34, bh - 10, 12, '#a9b8a6', 0.45);
    ctx.restore();

    // tray
    ctx.fillStyle = '#2d2318';
    ctx.fillRect(bx - 24, by + bh + 6, bw + 48, 14);
    ctx.fillStyle = '#d9dfd2';
    ctx.fillRect(bx + 96, by + bh + 9, 24, 6);
  }

  function drawExamWindows(st, t, shift, bolt) {
    const wins = [
      { x: 1090, w: 168, y: 138, h: 356 },
      { x: 1284, w: 160, y: 138, h: 356 },
    ];
    for (let w = 0; w < wins.length; w++) {
      const win = wins[w];
      const wx = win.x - shift * 0.5;
      const wy = win.y;
      const ww = win.w;
      const wh = win.h;

      // stone surround
      ctx.fillStyle = '#241f19';
      ctx.fillRect(wx - 12, wy - 14, ww + 24, wh + 28);
      ctx.fillStyle = 'rgba(150,135,110,0.14)';
      ctx.fillRect(wx - 12, wy - 14, 6, wh + 28);

      const g = ctx.createLinearGradient(wx, wy, wx, wy + wh);
      g.addColorStop(0, '#0d1a2a');
      g.addColorStop(0.55, '#0a1420');
      g.addColorStop(1, '#050b12');
      ctx.fillStyle = g;
      ctx.fillRect(wx, wy, ww, wh);

      // storm clouds
      for (let i = 0; i < 6; i++) {
        const cx = wx + rnd(i + w * 4) * ww;
        const cy = wy + 20 + rnd(i + 2 + w) * 120;
        ctx.fillStyle = 'rgba(40,58,82,' + (0.1 + rnd(i) * 0.14).toFixed(3) + ')';
        ctx.beginPath();
        ctx.ellipse(cx, cy, 50 + rnd(i + 5) * 40, 18 + rnd(i + 3) * 16, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // lightning
      if (bolt > 0.05) {
        ctx.save();
        ctx.globalAlpha = bolt;
        ctx.strokeStyle = 'rgba(220,235,255,0.9)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(wx + ww * 0.55, wy + 16);
        ctx.lineTo(wx + ww * 0.42, wy + 90);
        ctx.lineTo(wx + ww * 0.56, wy + 96);
        ctx.lineTo(wx + ww * 0.38, wy + 180);
        ctx.stroke();
        ctx.restore();
      }

      // heavy rain
      ctx.strokeStyle = 'rgba(170,200,225,0.2)';
      ctx.lineWidth = 1.4;
      for (let i = 0; i < 30; i++) {
        const sp = 220 + rnd(i) * 200;
        const px = wx + ((rnd(i + 9) * ww + t * sp * 0.45) % ww);
        const py = wy + ((rnd(i + 4) * wh + t * sp) % wh);
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px - 10, py + 30);
        ctx.stroke();
      }

      // mullions and frame
      ctx.fillStyle = '#1a1712';
      ctx.fillRect(wx, wy + wh * 0.36, ww, 9);
      ctx.fillRect(wx, wy + wh * 0.68, ww, 9);
      ctx.fillRect(wx + ww / 2 - 4, wy, 8, wh);
      ctx.fillStyle = '#221d17';
      ctx.fillRect(wx - 12, wy + wh, ww + 24, 12);

      // sill
      ctx.fillStyle = '#2a241c';
      ctx.fillRect(wx - 18, wy + wh + 12, ww + 36, 10);
    }
  }

  function drawExamDoor(st, t, shift) {
    const dx = 178 - shift * 0.26;
    const dy = 214;
    const dw = 190;
    const dh = 342;

    ctx.fillStyle = '#181410';
    ctx.fillRect(dx - 14, dy - 14, dw + 28, dh + 14);
    ctx.fillStyle = '#0d0b09';
    ctx.fillRect(dx, dy, dw, dh);
    ctx.strokeStyle = 'rgba(150,130,105,0.14)';
    ctx.lineWidth = 2;
    ctx.strokeRect(dx + 22, dy + 24, dw - 44, 112);
    ctx.strokeRect(dx + 22, dy + 158, dw - 44, 140);

    ctx.fillStyle = '#3a352c';
    ctx.beginPath();
    ctx.arc(dx + dw - 22, dy + 206, 7, 0, Math.PI * 2);
    ctx.fill();
    chalkText('SALA 12', dx + dw / 2, dy - 30, 15, 'rgba(200,190,165,0.4)', 0.7, 'center');
  }

  function drawPendantLamps(st, t, flick) {
    const lamps = [
      { x: 470, y: 96, s: 1.0, a: 0.9 },
      { x: 1070, y: 88, s: 1.15, a: 0.85 },
    ];
    for (let i = 0; i < lamps.length; i++) {
      const lp = lamps[i];
      const sway = Math.sin(t * 0.7 + i * 2) * 3;
      const local = lp.a * (i === 1 ? flick : 1);

      // cord
      ctx.strokeStyle = '#101010';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(lp.x, 0);
      ctx.lineTo(lp.x + sway, lp.y);
      ctx.stroke();

      // shade
      ctx.fillStyle = '#1b1a16';
      ctx.beginPath();
      ctx.moveTo(lp.x + sway - 44 * lp.s, lp.y + 14 * lp.s);
      ctx.lineTo(lp.x + sway + 44 * lp.s, lp.y + 14 * lp.s);
      ctx.lineTo(lp.x + sway + 22 * lp.s, lp.y - 12 * lp.s);
      ctx.lineTo(lp.x + sway - 22 * lp.s, lp.y - 12 * lp.s);
      ctx.closePath();
      ctx.fill();

      // bulb
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.shadowColor = 'rgba(240,205,140,0.7)';
      ctx.shadowBlur = 30 * local;
      ctx.fillStyle = 'rgba(245,215,150,' + (0.85 * local).toFixed(3) + ')';
      ctx.beginPath();
      ctx.ellipse(lp.x + sway, lp.y + 20 * lp.s, 16 * lp.s, 12 * lp.s, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // light cone
      const cg = ctx.createLinearGradient(0, lp.y, 0, lp.y + 520);
      cg.addColorStop(0, 'rgba(235,205,150,' + (0.09 * local).toFixed(3) + ')');
      cg.addColorStop(1, 'rgba(235,205,150,0)');
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.moveTo(lp.x + sway - 26 * lp.s, lp.y + 20 * lp.s);
      ctx.lineTo(lp.x + sway + 26 * lp.s, lp.y + 20 * lp.s);
      ctx.lineTo(lp.x + sway + 250 * lp.s, lp.y + 560);
      ctx.lineTo(lp.x + sway - 250 * lp.s, lp.y + 560);
      ctx.closePath();
      ctx.fill();
    }
  }

  function drawExamRows(shift) {
    const rows = [
      { y: 480, s: 0.56, a: 0.5 },
      { y: 516, s: 0.76, a: 0.75 },
      { y: 560, s: 0.98, a: 1.0 },
    ];
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r];
      for (let c = 0; c < 4; c++) {
        const x = 300 + c * 262 - shift * (0.42 + r * 0.16) - r * 28;
        const y = row.y;
        const s = row.s;
        ctx.save();
        ctx.globalAlpha = row.a;

        // single exam desk
        const g = ctx.createLinearGradient(x, y - 40 * s, x, y + 26 * s);
        g.addColorStop(0, '#3b2f22');
        g.addColorStop(1, '#1a1410');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(x, y - 26 * s);
        ctx.lineTo(x + 196 * s, y - 32 * s);
        ctx.lineTo(x + 206 * s, y + 8 * s);
        ctx.lineTo(x + 8 * s, y + 12 * s);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(200,170,130,0.12)';
        ctx.fillRect(x + 6 * s, y - 26 * s, 90 * s, 2 * s);

        // legs
        ctx.fillStyle = '#141110';
        ctx.fillRect(x + 18 * s, y + 10 * s, 7 * s, 82 * s);
        ctx.fillRect(x + 180 * s, y + 4 * s, 7 * s, 84 * s);
        ctx.fillStyle = 'rgba(0,0,0,0.45)';
        ctx.beginPath();
        ctx.ellipse(x + 104 * s, y + 96 * s, 110 * s, 10 * s, 0, 0, Math.PI * 2);
        ctx.fill();

        // exam paper, slightly turned
        ctx.save();
        ctx.translate(x + 56 * s, y - 22 * s);
        ctx.rotate(-0.03 + rnd(r * 4 + c) * 0.06);
        ctx.fillStyle = 'rgba(0,0,0,0.16)';
        ctx.fillRect(3 * s, 3 * s, 76 * s, 22 * s);
        ctx.fillStyle = '#c9c2ab';
        ctx.fillRect(0, 0, 76 * s, 22 * s);
        ctx.fillStyle = 'rgba(80,86,90,0.45)';
        for (let l = 0; l < 3; l++) {
          ctx.fillRect(7 * s, 5 * s + l * 6 * s, (56 - l * 8) * s, 1.3 * s);
        }
        ctx.restore();

        // chair behind
        ctx.fillStyle = '#15110d';
        ctx.fillRect(x + 54 * s, y + 24 * s, 96 * s, 8 * s);
        ctx.fillRect(x + 58 * s, y - 18 * s, 88 * s, 6 * s);
        ctx.restore();
      }
    }
  }

  // ---------------------------------------------------------------- teacher
  function drawTeacher(st, t) {
    const tr = st.teacher;
    if (!tr.visible) return;
    const x = view.teacherX;
    let px = 330 + x * 760 - view.look * 48;
    let ground = 566 + x * 66;
    let sc = 0.66 + x * 0.95;
    let big = false;

    if (st.night === 2 && tr.state === 'behind') {
      px = 1268;
      ground = 1030;
      sc = 3.0;
      big = true;
    }

    const bob = Math.sin(t * 1.3) * 1.6;

    ctx.save();
    ctx.translate(px, ground);
    ctx.scale(sc, sc);

    // soft contact shadow
    const sg = ctx.createRadialGradient(0, 2, 8, 0, 2, 96);
    sg.addColorStop(0, 'rgba(0,0,0,0.72)');
    sg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.ellipse(0, 2, 96, 22, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(0, bob);
    if (st.night === 1) drawTeacherEnglish(t, tr);
    else if (st.night === 2) drawTeacherCode(t, tr);
    else drawTeacherNetworks(t, tr);

    ctx.restore();

    if (big) {
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(0, 0, LW, LH);
    }
  }

  // ------------------------------------------------------------- face parts
  function drawEye(x, y, rx, ry, tr, glowColor, look) {
    const e = clamp(tr.eyes, 0, 1);
    // deep socket
    ctx.fillStyle = 'rgba(14,9,8,0.55)';
    ctx.beginPath();
    ctx.ellipse(x, y, rx * 1.7, ry * 1.9, 0, 0, Math.PI * 2);
    ctx.fill();
    // eyeball
    ctx.fillStyle = e > 0.55 ? '#8a7c66' : '#b3a892';
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    const px = x + (look || 0) * rx * 0.35;
    // iris
    ctx.fillStyle = '#241a14';
    ctx.beginPath();
    ctx.arc(px, y + ry * 0.08, rx * 0.62, 0, Math.PI * 2);
    ctx.fill();
    // pupil
    ctx.fillStyle = '#070505';
    ctx.beginPath();
    ctx.arc(px, y + ry * 0.08, rx * 0.3, 0, Math.PI * 2);
    ctx.fill();
    // wet highlight
    ctx.fillStyle = 'rgba(240,238,225,0.5)';
    ctx.beginPath();
    ctx.arc(px - rx * 0.2, y - ry * 0.25, rx * 0.12, 0, Math.PI * 2);
    ctx.fill();
    if (e > 0.05) {
      ctx.save();
      ctx.shadowColor = glowColor;
      ctx.shadowBlur = 12 * e;
      ctx.fillStyle = glowColor.replace('RGB', (0.45 + 0.55 * e).toFixed(2));
      ctx.beginPath();
      ctx.arc(px, y + ry * 0.08, rx * 0.24, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    // upper lid
    ctx.fillStyle = 'rgba(18,11,9,0.4)';
    ctx.beginPath();
    ctx.ellipse(x, y - ry * 0.8, rx * 1.1, ry * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    // lower lid
    ctx.strokeStyle = 'rgba(40,26,22,0.5)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x - rx, y + ry * 0.85);
    ctx.quadraticCurveTo(x, y + ry * 1.15, x + rx, y + ry * 0.85);
    ctx.stroke();
  }

  function drawHand(x, y, ang, s, skin, spread) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.scale(s, s);
    ctx.fillStyle = skin;
    ctx.beginPath();
    ctx.ellipse(0, 0, 6.5, 8.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = skin;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    for (let i = 0; i < 4; i++) {
      const a = -0.55 + i * 0.36 + spread * 0.12;
      const len = 9 + (i === 1 || i === 2 ? 2 : 0);
      ctx.beginPath();
      ctx.moveTo(Math.sin(a) * 4, -5);
      ctx.lineTo(Math.sin(a) * 7, -5 - len);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(-4, 0);
    ctx.lineTo(-10, -4 - spread * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(60,40,30,0.18)';
    ctx.beginPath();
    ctx.ellipse(0, -2, 5, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function arm(pts, width, color) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.stroke();
  }

  // night 1: Miss Halloway, tall and thin, bun and long dark skirt
  function drawTeacherEnglish(t, tr) {
    const writing = tr.state === 'board';
    const facing = tr.facing;
    const breath = Math.sin(t * 1.1) * 1.2;
    const twitch = Math.sin(t * 0.37) > 0.985 ? 1 : 0;
    const skin = '#b3a894';
    const skinDark = '#8d8270';

    // long skirt with folds
    const skirt = ctx.createLinearGradient(-58, -150, 58, 0);
    skirt.addColorStop(0, '#0a100e');
    skirt.addColorStop(0.45, '#151f19');
    skirt.addColorStop(1, '#070b09');
    ctx.fillStyle = skirt;
    ctx.beginPath();
    ctx.moveTo(-30, -150);
    ctx.quadraticCurveTo(-42, -80, -58, -4);
    ctx.quadraticCurveTo(0, 8, 58, -4);
    ctx.quadraticCurveTo(42, -80, 30, -150);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.4)';
    ctx.lineWidth = 1.8;
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath();
      ctx.moveTo(i * 9, -146);
      ctx.quadraticCurveTo(i * 15, -70, i * 19, -6);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(150,175,155,0.14)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-56, -6);
    ctx.quadraticCurveTo(0, 6, 56, -6);
    ctx.stroke();
    // shoes
    ctx.fillStyle = '#050807';
    ctx.beginPath();
    ctx.ellipse(-36, -3, 26, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(36, -3, 26, 7, 0, 0, Math.PI * 2);
    ctx.fill();

    // torso: blouse under an open cardigan
    ctx.save();
    ctx.translate(0, breath);
    const blouse = ctx.createLinearGradient(-22, -228, 22, -150);
    blouse.addColorStop(0, '#b5ae9c');
    blouse.addColorStop(0.6, '#9c9482');
    blouse.addColorStop(1, '#7a7364');
    ctx.fillStyle = blouse;
    ctx.beginPath();
    ctx.moveTo(-22, -226);
    ctx.lineTo(22, -226);
    ctx.lineTo(18, -148);
    ctx.lineTo(-18, -148);
    ctx.closePath();
    ctx.fill();
    const card = ctx.createLinearGradient(-50, -230, 50, -140);
    card.addColorStop(0, '#1a241d');
    card.addColorStop(0.5, '#121a15');
    card.addColorStop(1, '#0a100d');
    ctx.fillStyle = card;
    ctx.beginPath();
    ctx.moveTo(-40, -228);
    ctx.quadraticCurveTo(-52, -186, -34, -146);
    ctx.lineTo(-14, -150);
    ctx.lineTo(-16, -226);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(40, -228);
    ctx.quadraticCurveTo(52, -186, 34, -146);
    ctx.lineTo(14, -150);
    ctx.lineTo(16, -226);
    ctx.closePath();
    ctx.fill();
    // collar
    ctx.fillStyle = 'rgba(200,196,178,0.5)';
    ctx.beginPath();
    ctx.moveTo(-16, -230);
    ctx.lineTo(0, -216);
    ctx.lineTo(16, -230);
    ctx.lineTo(10, -234);
    ctx.lineTo(0, -224);
    ctx.lineTo(-10, -234);
    ctx.closePath();
    ctx.fill();
    // buttons
    ctx.fillStyle = 'rgba(210,205,185,0.45)';
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc(0, -196 + i * 16, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(160,190,165,0.22)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-40, -226);
    ctx.quadraticCurveTo(-52, -186, -34, -148);
    ctx.stroke();
    ctx.restore();

    // arms
    const sleeve = '#111a15';
    arm([[-38, -222 + breath], [-54, -186 + breath], [-46, -150 + breath]], 14, sleeve);
    if (writing) {
      arm([[38, -222 + breath], [76, -240 + breath], [92, -272 + breath]], 14, sleeve);
    } else {
      arm([[38, -222 + breath], [54, -186 + breath], [46, -150 + breath]], 14, sleeve);
    }
    // cuffs
    ctx.fillStyle = 'rgba(190,186,168,0.35)';
    ctx.fillRect(-53, -156 + breath, 13, 5);
    if (!writing) ctx.fillRect(40, -156 + breath, 13, 5);

    // notebook in the left hand
    if (!writing) {
      ctx.save();
      ctx.translate(-48, -152 + breath);
      ctx.rotate(0.16);
      ctx.fillStyle = '#2f332d';
      ctx.fillRect(-18, -12, 32, 24);
      ctx.fillStyle = 'rgba(198,194,172,0.5)';
      ctx.fillRect(-14, -9, 24, 18);
      ctx.fillStyle = 'rgba(90,90,80,0.5)';
      ctx.fillRect(-14, -4, 24, 1.2);
      ctx.fillRect(-14, 0, 20, 1.2);
      ctx.restore();
    }

    // hands
    drawHand(-46, -146 + breath, 0.15, 1.1, skin, 0.2);
    if (writing) {
      drawHand(94, -276 + breath, -0.5, 1.1, skin, 0.6);
      ctx.fillStyle = '#e2e6d8';
      ctx.fillRect(92, -282 + breath, 14, 4);
    } else {
      drawHand(46, -146 + breath, -0.15, 1.1, skin, 0.2);
    }

    // neck
    const neck = ctx.createLinearGradient(-7, -238, 7, -222);
    neck.addColorStop(0, '#6f6555');
    neck.addColorStop(1, '#8d8270');
    ctx.fillStyle = neck;
    ctx.fillRect(-7, -238 + breath, 14, 16);
    ctx.fillStyle = 'rgba(40,32,26,0.45)';
    ctx.fillRect(-7, -238 + breath, 14, 5);

    const tilt = Math.sin(t * 0.5) * 0.03 + twitch * 0.12;
    ctx.save();
    ctx.translate(0, -252 + breath);
    ctx.rotate(tilt);

    // hair mass and bun
    ctx.fillStyle = '#0a0d0b';
    ctx.beginPath();
    ctx.ellipse(0, -12, 23, 26, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, -34, 11, 0, Math.PI * 2);
    ctx.fill();

    if (facing >= 0.45) {
    // face
    const face = ctx.createLinearGradient(-18, -24, 18, 22);
    face.addColorStop(0, '#c2b7a1');
    face.addColorStop(0.55, '#a99e89');
    face.addColorStop(1, '#7d7362');
    ctx.fillStyle = face;
    ctx.beginPath();
    ctx.moveTo(-17, -18);
    ctx.bezierCurveTo(-19, -2, -12, 15, 0, 17);
    ctx.bezierCurveTo(12, 15, 19, -2, 17, -18);
    ctx.bezierCurveTo(14, -30, -14, -30, -17, -18);
    ctx.closePath();
    ctx.fill();
    // light from the left, shadow on the right
    ctx.fillStyle = 'rgba(40,30,24,0.2)';
    ctx.beginPath();
    ctx.ellipse(11, 0, 8, 16, 0.1, 0, Math.PI * 2);
    ctx.fill();
    // hollow cheeks
    ctx.fillStyle = 'rgba(90,78,62,0.35)';
    ctx.beginPath();
    ctx.ellipse(-13, 2, 5, 9, 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(13, 2, 5, 9, -0.2, 0, Math.PI * 2);
    ctx.fill();
    // brow shadow
    ctx.fillStyle = 'rgba(70,58,46,0.3)';
    ctx.beginPath();
    ctx.ellipse(0, -12, 16, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    // eyes
    drawEye(-7.5, -7, 4.4, 3.8, tr, 'rgba(240,80,55,RGB)', 0.2);
    drawEye(7.5, -7, 4.4, 3.8, tr, 'rgba(240,80,55,RGB)', -0.2);
    // eyebrows
    ctx.strokeStyle = 'rgba(40,32,26,0.75)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-12, -13);
    ctx.quadraticCurveTo(-7.5, -15, -3, -13);
    ctx.moveTo(3, -13);
    ctx.quadraticCurveTo(7.5, -15, 12, -13);
    ctx.stroke();
    // nose
    ctx.strokeStyle = 'rgba(90,76,60,0.55)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(-2, 2);
    ctx.lineTo(2, 3);
    ctx.stroke();
    // mouth, thin and slightly open
    ctx.fillStyle = 'rgba(40,22,20,0.85)';
    ctx.beginPath();
    ctx.ellipse(0, 10, 6, 1.5 + tr.eyes * 1.1, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(214,208,190,0.6)';
    ctx.fillRect(-4, 9.2, 8, 1);
    }
    // fringe and side strands
    ctx.fillStyle = '#0a0d0b';
    ctx.beginPath();
    ctx.ellipse(0, -22, 20, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(-19, -6, 5, 16, 0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(19, -6, 5, 16, -0.15, 0, Math.PI * 2);
    ctx.fill();
    // loose strands
    ctx.strokeStyle = 'rgba(12,14,12,0.9)';
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(-14 + i * 9, -26);
      ctx.quadraticCurveTo(-16 + i * 9, -14, -12 + i * 9, -4);
      ctx.stroke();
    }
    // rim light on the hair
    ctx.strokeStyle = 'rgba(150,180,158,0.3)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, -12, 23, 26, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // night 2: Mr. Vasques, broad, glasses, tie and coffee mug
  function drawTeacherCode(t, tr) {
    const writing = tr.state === 'board';
    const facing = tr.facing;
    const breath = Math.sin(t * 1.25) * 1.4;
    const twitch = Math.sin(t * 0.41) > 0.99 ? 1 : 0;
    const skin = '#b39c82';
    const skinDark = '#8e7a62';

    // trousers
    const trous = ctx.createLinearGradient(-44, -140, 44, 0);
    trous.addColorStop(0, '#151b22');
    trous.addColorStop(0.5, '#1d252e');
    trous.addColorStop(1, '#0d1218');
    ctx.fillStyle = trous;
    ctx.beginPath();
    ctx.moveTo(-42, -142);
    ctx.lineTo(-46, -4);
    ctx.lineTo(-8, -4);
    ctx.lineTo(-4, -142);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(42, -142);
    ctx.lineTo(46, -4);
    ctx.lineTo(8, -4);
    ctx.lineTo(4, -142);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(140,165,190,0.12)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-24, -138);
    ctx.lineTo(-28, -8);
    ctx.moveTo(24, -138);
    ctx.lineTo(28, -8);
    ctx.stroke();
    // shoes
    ctx.fillStyle = '#05080a';
    ctx.beginPath();
    ctx.ellipse(-28, -3, 30, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(28, -3, 30, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    // belt
    ctx.fillStyle = '#0b0f13';
    ctx.fillRect(-42, -148, 84, 9);
    ctx.fillStyle = 'rgba(180,180,170,0.4)';
    ctx.fillRect(-6, -147, 12, 7);

    // torso
    ctx.save();
    ctx.translate(0, breath);
    const shirt = ctx.createLinearGradient(-58, -224, 58, -140);
    shirt.addColorStop(0, '#3a4a5c');
    shirt.addColorStop(0.45, '#2a3746');
    shirt.addColorStop(1, '#1b242e');
    ctx.fillStyle = shirt;
    ctx.beginPath();
    ctx.moveTo(-54, -220);
    ctx.quadraticCurveTo(-70, -180, -46, -142);
    ctx.lineTo(46, -142);
    ctx.quadraticCurveTo(70, -180, 54, -220);
    ctx.quadraticCurveTo(0, -236, -54, -220);
    ctx.closePath();
    ctx.fill();
    // wrinkles
    ctx.strokeStyle = 'rgba(10,16,22,0.35)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-30, -190);
    ctx.quadraticCurveTo(-10, -184, 8, -192);
    ctx.moveTo(-24, -168);
    ctx.quadraticCurveTo(0, -162, 22, -170);
    ctx.stroke();
    // sweat stains
    ctx.fillStyle = 'rgba(20,28,36,0.35)';
    ctx.beginPath();
    ctx.ellipse(-44, -196, 10, 14, 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(44, -196, 10, 14, -0.3, 0, Math.PI * 2);
    ctx.fill();
    // collar
    ctx.fillStyle = 'rgba(200,208,216,0.6)';
    ctx.beginPath();
    ctx.moveTo(-14, -228);
    ctx.lineTo(0, -212);
    ctx.lineTo(14, -228);
    ctx.lineTo(20, -222);
    ctx.lineTo(5, -202);
    ctx.lineTo(-5, -202);
    ctx.lineTo(-20, -222);
    ctx.closePath();
    ctx.fill();
    // tie
    ctx.fillStyle = '#7d2b26';
    ctx.beginPath();
    ctx.moveTo(-6, -204);
    ctx.lineTo(6, -204);
    ctx.lineTo(8, -156);
    ctx.lineTo(0, -146);
    ctx.lineTo(-8, -156);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(-6, -196 + i * 12);
      ctx.lineTo(7, -190 + i * 12);
      ctx.lineTo(6, -186 + i * 12);
      ctx.lineTo(-7, -190 + i * 12);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // arms with rolled sleeves
    arm([[-50, -214 + breath], [-70, -180 + breath], [-62, -158 + breath]], 18, '#2a3746');
    arm([[-62, -158 + breath], [-58, -146 + breath]], 12, skin);
    if (writing) {
      arm([[50, -214 + breath], [86, -232 + breath], [102, -262 + breath]], 18, '#2a3746');
      arm([[102, -262 + breath], [110, -276 + breath]], 12, skin);
    } else {
      arm([[50, -214 + breath], [70, -180 + breath], [62, -158 + breath]], 18, '#2a3746');
      arm([[62, -158 + breath], [58, -146 + breath]], 12, skin);
    }

    // mug in the left hand
    ctx.fillStyle = '#cfd6d8';
    ctx.beginPath();
    ctx.moveTo(-70, -150 + breath);
    ctx.lineTo(-48, -150 + breath);
    ctx.lineTo(-51, -126 + breath);
    ctx.lineTo(-67, -126 + breath);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#cfd6d8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(-72, -138 + breath, 7, -1.4, 1.4);
    ctx.stroke();
    ctx.fillStyle = 'rgba(40,30,20,0.8)';
    ctx.beginPath();
    ctx.ellipse(-59, -149 + breath, 10, 3.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // hands
    drawHand(-58, -142 + breath, 0.2, 1.2, skin, 0.3);
    if (writing) {
      drawHand(112, -280 + breath, -0.6, 1.2, skin, 0.7);
      ctx.fillStyle = '#e2e6d8';
      ctx.fillRect(110, -286 + breath, 14, 4);
    } else {
      drawHand(58, -142 + breath, -0.2, 1.2, skin, 0.3);
    }

    // neck
    const neck = ctx.createLinearGradient(-10, -228, 10, -212);
    neck.addColorStop(0, '#6f5f4c');
    neck.addColorStop(1, '#8e7a62');
    ctx.fillStyle = neck;
    ctx.fillRect(-10, -228 + breath, 20, 16);
    ctx.fillStyle = 'rgba(40,32,26,0.45)';
    ctx.fillRect(-10, -228 + breath, 20, 5);

    const tilt = Math.sin(t * 0.7) * 0.02 + twitch * 0.1;
    ctx.save();
    ctx.translate(0, -244 + breath);
    ctx.rotate(tilt);

    // short hair
    ctx.fillStyle = '#121110';
    ctx.beginPath();
    ctx.ellipse(0, -14, 24, 24, 0, 0, Math.PI * 2);
    ctx.fill();

    if (facing >= 0.45) {
    // square face
    const face = ctx.createLinearGradient(-22, -26, 22, 20);
    face.addColorStop(0, '#c3ab8d');
    face.addColorStop(0.55, '#ab9276');
    face.addColorStop(1, '#7f6a54');
    ctx.fillStyle = face;
    ctx.beginPath();
    ctx.moveTo(-19, -16);
    ctx.lineTo(-18, 4);
    ctx.quadraticCurveTo(-14, 15, 0, 16);
    ctx.quadraticCurveTo(14, 15, 18, 4);
    ctx.lineTo(19, -16);
    ctx.quadraticCurveTo(0, -30, -19, -16);
    ctx.closePath();
    ctx.fill();
    // light from the left, shadow on the right
    ctx.fillStyle = 'rgba(40,30,24,0.2)';
    ctx.beginPath();
    ctx.ellipse(13, 0, 9, 17, 0.1, 0, Math.PI * 2);
    ctx.fill();
    // stubble
    ctx.fillStyle = 'rgba(40,34,28,0.3)';
    ctx.beginPath();
    ctx.ellipse(0, 8, 17, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    // ears
    ctx.fillStyle = skinDark;
    ctx.beginPath();
    ctx.ellipse(-22, -4, 4, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(22, -4, 4, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    // eyes
    drawEye(-9, -6, 5.4, 4.4, tr, 'rgba(120,215,255,RGB)', 0.25);
    drawEye(9, -6, 5.4, 4.4, tr, 'rgba(120,215,255,RGB)', -0.25);
    // heavy eyebrows
    ctx.strokeStyle = 'rgba(30,24,20,0.8)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-14, -13);
    ctx.quadraticCurveTo(-9, -16, -4, -13);
    ctx.moveTo(4, -13);
    ctx.quadraticCurveTo(9, -16, 14, -13);
    ctx.stroke();
    // glasses
    ctx.strokeStyle = 'rgba(200,220,235,0.75)';
    ctx.lineWidth = 1.4;
    for (let s = -1; s <= 1; s += 2) {
      roundRect(s * 8 - 7, -11, 14, 10, 3);
      ctx.stroke();
      ctx.fillStyle = 'rgba(120,200,240,' + (0.08 + 0.22 * tr.eyes).toFixed(2) + ')';
      ctx.fill();
    }
    ctx.beginPath();
    ctx.moveTo(-1, -6);
    ctx.lineTo(1, -6);
    ctx.stroke();
    // nose
    ctx.strokeStyle = 'rgba(90,72,56,0.6)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(0, -4);
    ctx.lineTo(-3, 4);
    ctx.lineTo(3, 5);
    ctx.stroke();
    // mouth, wide and flat
    ctx.strokeStyle = 'rgba(40,24,20,0.9)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-9, 10);
    ctx.quadraticCurveTo(0, 11 + 2.4 * tr.eyes, 9, 10);
    ctx.stroke();
    // teeth glint
    ctx.fillStyle = 'rgba(214,208,190,0.45)';
    ctx.fillRect(-5, 9.6, 10, 1);
    }
    // hair on top
    ctx.fillStyle = '#121110';
    ctx.beginPath();
    ctx.ellipse(0, -24, 22, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(120,160,190,0.22)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, -14, 24, 24, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // night 3: Mr. Ferreira, old, stooped, coat and papers
  function drawTeacherNetworks(t, tr) {
    const writing = tr.state === 'board';
    const facing = tr.facing;
    const breath = Math.sin(t * 0.95) * 1.1;
    const twitch = Math.sin(t * 0.33) > 0.98 ? 1 : 0;
    const skin = '#b3a68c';
    const skinDark = '#8d826c';
    const stoop = 8;

    // shoes and legs under the long coat
    ctx.fillStyle = '#050505';
    ctx.beginPath();
    ctx.ellipse(-28, -3, 30, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(28, -3, 30, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#15130f';
    ctx.fillRect(-32, -46, 22, 44);
    ctx.fillRect(10, -46, 22, 44);

    // long coat
    const coat = ctx.createLinearGradient(-58, -232, 58, -20);
    coat.addColorStop(0, '#3d3a2f');
    coat.addColorStop(0.45, '#302d25');
    coat.addColorStop(1, '#1c1a16');
    ctx.fillStyle = coat;
    ctx.beginPath();
    ctx.moveTo(-44, -228);
    ctx.quadraticCurveTo(-62, -160, -56, -34);
    ctx.lineTo(50, -34);
    ctx.quadraticCurveTo(58, -160, 46, -228);
    ctx.quadraticCurveTo(0, -244, -44, -228);
    ctx.closePath();
    ctx.fill();
    // coat folds
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 1.8;
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.moveTo(i * 16, -210);
      ctx.quadraticCurveTo(i * 22, -120, i * 26, -38);
      ctx.stroke();
    }
    // lapels
    ctx.fillStyle = 'rgba(70,66,54,0.85)';
    ctx.beginPath();
    ctx.moveTo(-16, -226);
    ctx.lineTo(-2, -196);
    ctx.lineTo(-12, -190);
    ctx.lineTo(-24, -220);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(16, -226);
    ctx.lineTo(2, -196);
    ctx.lineTo(12, -190);
    ctx.lineTo(24, -220);
    ctx.closePath();
    ctx.fill();
    // buttons
    ctx.fillStyle = 'rgba(200,190,160,0.35)';
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.arc(-2, -186 + i * 36, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    // arm seams
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-38, -214);
    ctx.quadraticCurveTo(-46, -150, -44, -60);
    ctx.moveTo(38, -214);
    ctx.quadraticCurveTo(46, -150, 44, -60);
    ctx.stroke();
    // rim light
    ctx.strokeStyle = 'rgba(220,190,140,0.2)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-44, -226);
    ctx.quadraticCurveTo(-61, -160, -55, -36);
    ctx.stroke();
    // hunched back
    ctx.fillStyle = 'rgba(60,56,46,0.75)';
    ctx.beginPath();
    ctx.ellipse(-6, -238, 42, 20, -0.12, 0, Math.PI * 2);
    ctx.fill();

    // arms
    arm([[-40, -220 + breath], [-66, -190 + breath], [-60, -150 + breath]], 16, '#2a2820');
    if (writing) {
      arm([[40, -220 + breath], [84, -226 + breath], [100, -262 + breath]], 16, '#2a2820');
    } else {
      arm([[40, -220 + breath], [64, -186 + breath], [58, -146 + breath]], 16, '#2a2820');
    }

    // stack of exam papers under the left arm
    ctx.save();
    ctx.translate(-58, -152 + breath);
    ctx.rotate(-0.14);
    ctx.fillStyle = '#b9b3a0';
    ctx.fillRect(-16, -6, 34, 20);
    ctx.fillStyle = 'rgba(120,120,110,0.45)';
    for (let i = 0; i < 3; i++) ctx.fillRect(-11, -2 + i * 5, 24, 1.2);
    ctx.restore();

    // hands
    drawHand(-58, -146 + breath, 0.1, 1.15, skin, 0.15);
    if (writing) {
      drawHand(102, -266 + breath, -0.55, 1.15, skin, 0.6);
      ctx.fillStyle = '#e2e6d8';
      ctx.fillRect(100, -272 + breath, 14, 4);
    } else {
      drawHand(58, -142 + breath, -0.1, 1.15, skin, 0.15);
    }

    // neck
    const neck = ctx.createLinearGradient(-8, -238, 8, -222);
    neck.addColorStop(0, '#6d6353');
    neck.addColorStop(1, '#8d826c');
    ctx.fillStyle = neck;
    ctx.fillRect(-8, -238 + breath, 16, 16);
    ctx.fillStyle = 'rgba(40,32,26,0.5)';
    ctx.fillRect(-8, -238 + breath, 16, 5);

    // head, pushed forward by the stoop
    const tilt = 0.08 + Math.sin(t * 0.8) * 0.04 + (tr.state === 'scan' ? 0.12 : 0) + twitch * 0.1;
    ctx.save();
    ctx.translate(stoop, -248 + breath);
    ctx.rotate(tilt);

    // grey hair
    ctx.fillStyle = '#5d594e';
    ctx.beginPath();
    ctx.ellipse(0, -20, 24, 26, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(38,34,28,0.55)';
    ctx.beginPath();
    ctx.ellipse(0, -18, 18, 21, 0, 0, Math.PI * 2);
    ctx.fill();

    if (facing >= 0.45) {
    // gaunt face
    const face = ctx.createLinearGradient(-20, -26, 20, 22);
    face.addColorStop(0, '#c6b99e');
    face.addColorStop(0.55, '#ab9d82');
    face.addColorStop(1, '#7c715c');
    ctx.fillStyle = face;
    ctx.beginPath();
    ctx.moveTo(-19, -16);
    ctx.bezierCurveTo(-21, 0, -13, 14, 0, 16);
    ctx.bezierCurveTo(13, 14, 21, 0, 19, -16);
    ctx.bezierCurveTo(16, -28, -16, -28, -19, -16);
    ctx.closePath();
    ctx.fill();
    // light from the left, shadow on the right
    ctx.fillStyle = 'rgba(40,30,24,0.22)';
    ctx.beginPath();
    ctx.ellipse(11, 0, 8, 16, 0.1, 0, Math.PI * 2);
    ctx.fill();
    // hollow cheeks
    ctx.fillStyle = 'rgba(80,68,52,0.4)';
    ctx.beginPath();
    ctx.ellipse(-12, 4, 5, 10, 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(12, 4, 5, 10, -0.2, 0, Math.PI * 2);
    ctx.fill();
    // wrinkles
    ctx.strokeStyle = 'rgba(110,96,78,0.5)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(-15, -2);
    ctx.quadraticCurveTo(0, 2, 15, -2);
    ctx.moveTo(-13, -20);
    ctx.quadraticCurveTo(0, -16, 13, -20);
    ctx.moveTo(-8, 12);
    ctx.quadraticCurveTo(0, 14, 8, 12);
    ctx.stroke();
    // eyes
    drawEye(-8, -8, 4.8, 4, tr, 'rgba(255,90,60,RGB)', 0.2);
    drawEye(8, -8, 4.8, 4, tr, 'rgba(255,90,60,RGB)', -0.2);
    // bushy grey eyebrows
    ctx.strokeStyle = 'rgba(90,84,72,0.85)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(-13, -14);
    ctx.quadraticCurveTo(-8, -17, -3, -14);
    ctx.moveTo(3, -14);
    ctx.quadraticCurveTo(8, -17, 13, -14);
    ctx.stroke();
    // nose
    ctx.strokeStyle = 'rgba(90,76,60,0.6)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(-2, 3);
    ctx.lineTo(2, 4);
    ctx.stroke();
    // moustache
    ctx.fillStyle = '#6a6558';
    ctx.beginPath();
    ctx.moveTo(-11, 7);
    ctx.quadraticCurveTo(0, 1, 11, 7);
    ctx.quadraticCurveTo(0, 12, -11, 7);
    ctx.closePath();
    ctx.fill();
    // mouth under the moustache
    ctx.fillStyle = 'rgba(40,26,22,0.85)';
    ctx.beginPath();
    ctx.ellipse(0, 12, 6, 1.8 + tr.eyes * 1.4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(210,204,186,0.5)';
    ctx.fillRect(-4, 11, 8, 1);
    }
    // hair over the ears
    ctx.fillStyle = '#5d594e';
    ctx.beginPath();
    ctx.ellipse(0, -38, 21, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(-19, -22, 6, 17, 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(19, -22, 6, 17, -0.2, 0, Math.PI * 2);
    ctx.fill();
    // rim light
    ctx.strokeStyle = 'rgba(200,180,140,0.25)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, -20, 24, 26, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // -------------------------------------------------------------- the desk
  function drawPlayerDesk(st, t) {
    const study = view.study;
    const bag = view.bag;

    const night = st.night || 1;
    const surf = night === 2
      ? ['#33414c', '#1d2731', '#101820', '#080d13']
      : night === 3
        ? ['#33261b', '#1e1610', '#100b08', '#070505']
        : ['#3a2a1c', '#241a12', '#140f0b', '#0a0705'];
    // front desk
    const g = ctx.createLinearGradient(0, 640, 0, LH);
    g.addColorStop(0, surf[0]);
    g.addColorStop(0.12, surf[1]);
    g.addColorStop(0.6, surf[2]);
    g.addColorStop(1, surf[3]);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(180, LH);
    ctx.lineTo(1420, LH);
    ctx.lineTo(1270, 700);
    ctx.lineTo(330, 700);
    ctx.closePath();
    ctx.fill();

    // desk edge highlight
    ctx.fillStyle = 'rgba(190,160,120,0.14)';
    ctx.beginPath();
    ctx.moveTo(330, 700);
    ctx.lineTo(1270, 700);
    ctx.lineTo(1262, 708);
    ctx.lineTo(338, 708);
    ctx.closePath();
    ctx.fill();

    // wood grain
    ctx.strokeStyle = 'rgba(0,0,0,0.22)';
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 9; i++) {
      const y = 720 + i * 20;
      ctx.beginPath();
      ctx.moveTo(300 + i * 14, y);
      ctx.bezierCurveTo(600, y - 4, 900, y + 5, 1300 - i * 10, y);
      ctx.stroke();
    }

    if (st.night === 1) drawNotebook(st, t);
    if (st.night === 2) drawWorkstation(st, t);
    if (st.night === 3) drawQuizDesk(st, t);

    // backpack (night 1 only) — rises by itself
    if (st.night === 1) drawBackpack(bag, t);

    // studying: head down, notebook fills the lower view
    if (st.night === 1 && study > 0.25) {
      const a = clamp((study - 0.25) / 0.75, 0, 1) * 0.55;
      const ng = ctx.createLinearGradient(0, 560, 0, LH);
      ng.addColorStop(0, 'rgba(0,0,0,' + a + ')');
      ng.addColorStop(1, 'rgba(0,0,0,' + a * 1.25 + ')');
      ctx.fillStyle = ng;
      ctx.fillRect(0, 0, LW, LH);
      ctx.save();
      ctx.globalAlpha = a * 1.5;
      ctx.fillStyle = 'rgba(230,225,205,0.10)';
      ctx.fillRect(250, 660, 1100, 240);
      ctx.restore();
    }

    // chair back in the foreground
    ctx.fillStyle = '#0c0906';
    roundRect(520, 810, 560, 150, 16);
    ctx.fill();
    ctx.fillStyle = 'rgba(80,60,40,0.22)';
    roundRect(534, 822, 532, 26, 10);
    ctx.fill();
  }

  function drawNotebook(st, t) {
    const bx = 520;
    const by = 664;
    const bw = 560;
    const bh = 190;

    ctx.save();
    ctx.translate(bx + bw / 2, by + bh / 2);
    ctx.rotate(-0.025);
    // shadow
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    roundRect(-bw / 2 + 8, -bh / 2 + 12, bw, bh, 6);
    ctx.fill();
    // cover
    ctx.fillStyle = '#1b1a16';
    roundRect(-bw / 2 - 6, -bh / 2 - 6, bw + 12, bh + 12, 6);
    ctx.fill();
    // pages
    ctx.fillStyle = '#ddd8c6';
    roundRect(-bw / 2, -bh / 2, bw, bh, 4);
    ctx.fill();
    // ruled lines
    ctx.strokeStyle = 'rgba(110,120,140,0.45)';
    ctx.lineWidth = 1.2;
    for (let i = 0; i < 9; i++) {
      const y = -bh / 2 + 26 + i * 19;
      ctx.beginPath();
      ctx.moveTo(-bw / 2 + 16, y);
      ctx.lineTo(bw / 2 - 16, y);
      ctx.stroke();
    }
    // margin
    ctx.strokeStyle = 'rgba(170,80,70,0.55)';
    ctx.beginPath();
    ctx.moveTo(-bw / 2 + 62, -bh / 2 + 8);
    ctx.lineTo(-bw / 2 + 62, bh / 2 - 8);
    ctx.stroke();

    // handwriting
    ctx.fillStyle = '#2a3340';
    ctx.font = 'italic 17px Georgia, serif';
    ctx.textAlign = 'left';
    ctx.fillText('UNIT 6 - IRREGULAR VERBS', -bw / 2 + 22, -bh / 2 + 26);
    ctx.font = 'italic 13px Georgia, serif';
    const lines = [
      'Present Perfect: have / has + past participle',
      'I have hidden my bag.',
      'She has seen everything.',
      'We have not slept.',
      'Don\u2019t look up.  Don\u2019t look up.',
      'Don\u2019t look up.',
    ];
    for (let i = 0; i < lines.length; i++) {
      ctx.globalAlpha = 0.85 - i * 0.03;
      ctx.fillText(lines[i], -bw / 2 + 22, -bh / 2 + 50 + i * 22);
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    // pencil
    ctx.save();
    ctx.translate(1090, 760);
    ctx.rotate(-0.5);
    ctx.fillStyle = '#caa64a';
    ctx.fillRect(0, 0, 96, 8);
    ctx.fillStyle = '#3a2a1c';
    ctx.beginPath();
    ctx.moveTo(-14, 0);
    ctx.lineTo(0, 4);
    ctx.lineTo(-14, 8);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#e7c463';
    ctx.fillRect(-22, -1, 10, 10);
    ctx.restore();
  }

  function drawWorkstation(st, t) {
    const open = view.aiOpen > 0.5;
    const sx = 900;
    const sy = 500;
    const sw = 400;
    const sh = 240;

    // stand
    ctx.fillStyle = '#0a0d0c';
    ctx.fillRect(sx + sw / 2 - 44, sy + sh, 88, 44);
    ctx.fillRect(sx + sw / 2 - 110, sy + sh + 38, 220, 16);

    // bezel
    ctx.fillStyle = '#0b0f10';
    roundRect(sx - 12, sy - 12, sw + 24, sh + 24, 10);
    ctx.fill();

    // screen glow
    ctx.save();
    ctx.shadowColor = open ? 'rgba(90,170,255,0.5)' : 'rgba(90,200,140,0.35)';
    ctx.shadowBlur = 60;
    ctx.fillStyle = open ? '#101c2b' : '#08130f';
    ctx.fillRect(sx, sy, sw, sh);
    ctx.restore();

    // content
    ctx.save();
    ctx.beginPath();
    ctx.rect(sx, sy, sw, sh);
    ctx.clip();

    if (open) {
      ctx.fillStyle = '#0d1826';
      ctx.fillRect(sx, sy, sw, sh);
      ctx.fillStyle = '#152538';
      ctx.fillRect(sx, sy, sw, 34);
      ctx.fillStyle = '#8fd6ff';
      ctx.font = 'bold 15px "Consolas", monospace';
      ctx.fillText('CHAT IA  ·  ajuda-me com o trabalho', sx + 14, sy + 23);

      // chat bubbles
      ctx.fillStyle = '#1d3a55';
      roundRect(sx + 20, sy + 52, 240, 44, 8);
      ctx.fill();
      ctx.fillStyle = '#bcd6e6';
      ctx.font = '13px "Consolas", monospace';
      ctx.fillText('Escreve o trabalho todo,', sx + 32, sy + 72);
      ctx.fillText('ninguém vai notar.', sx + 32, sy + 89);

      ctx.fillStyle = '#22384a';
      roundRect(sx + 130, sy + 110, 240, 40, 8);
      ctx.fill();
      ctx.fillStyle = '#9fd8b0';
      ctx.fillText('A gerar resposta...', sx + 142, sy + 136);

      // typing dots
      const dots = 1 + Math.floor((t * 2) % 3);
      ctx.fillStyle = '#6fa6c9';
      for (let i = 0; i < dots; i++) {
        ctx.beginPath();
        ctx.arc(sx + 40 + i * 14, sy + 172, 4, 0, Math.PI * 2);
        ctx.fill();
      }
      // red warning
      ctx.fillStyle = 'rgba(200, 60, 45, ' + (0.35 + 0.25 * Math.sin(t * 6)).toFixed(2) + ')';
      ctx.font = 'bold 12px "Consolas", monospace';
      ctx.fillText('ESPAÇO: ESCONDER', sx + 190, sy + 178);
    } else {
      ctx.fillStyle = '#06110c';
      ctx.fillRect(sx, sy, sw, sh);
      const code = [
        '#include <stdio.h>',
        '',
        'int soma(int a, int b) {',
        '    return a + b;',
        '}',
        '',
        'int main(void) {',
        '    for (int i = 0; i < 10; i++)',
        '        printf("%d\\n", soma(i, 2));',
        '    return 0;',
        '}',
      ];
      const scroll = Math.floor((t * 1.1) % 4);
      ctx.font = '13px "Consolas", monospace';
      for (let i = 0; i < code.length; i++) {
        const line = code[(i + scroll) % code.length];
        ctx.fillStyle = i % 3 === 0 ? '#79c39b' : '#8fb6a1';
        ctx.globalAlpha = 0.75;
        ctx.fillText(line, sx + 16, sy + 26 + i * 19);
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = 'rgba(120, 220, 160, 0.75)';
      ctx.fillRect(sx + 16, sy + sh - 18, 200, 3);
    }
    ctx.restore();

    // desk keyboard
    ctx.fillStyle = '#15181a';
    roundRect(880, 748, 440, 34, 6);
    ctx.fill();
    ctx.fillStyle = 'rgba(120,140,150,0.25)';
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 16; c++) {
        ctx.fillRect(892 + c * 26, 754 + r * 9, 20, 6);
      }
    }
  }

  function drawQuizDesk(st, t) {
    // quiz sheet
    ctx.save();
    ctx.translate(760, 690);
    ctx.rotate(0.02);
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(-190, -120, 400, 260);
    ctx.fillStyle = '#e2ddcb';
    ctx.fillRect(-196, -126, 400, 254);
    ctx.fillStyle = '#33404f';
    ctx.font = 'bold 16px "Consolas", monospace';
    ctx.fillText('REDES DE COMUNICAÇÃO — TESTE', -176, -96);
    ctx.font = '13px "Consolas", monospace';
    const rows = ['1. HTTPS porta ...', '2. Camada do IP ...', '3. DNS serve para ...', '4. TCP é ...', '5. MAC está na camada ...'];
    for (let i = 0; i < rows.length; i++) {
      ctx.fillStyle = '#4a5866';
      ctx.fillText(rows[i], -176, -66 + i * 30);
      ctx.strokeStyle = 'rgba(90,110,130,0.45)';
      ctx.beginPath();
      ctx.moveTo(-20, -64 + i * 30);
      ctx.lineTo(180, -64 + i * 30);
      ctx.stroke();
    }
    // copied answers appear with progress
    const quiz = state.player.quiz;
    ctx.fillStyle = '#27384a';
    for (let i = 0; i < Math.floor(quiz * 5.99); i++) {
      ctx.fillText(i % 2 ? '443' : 'Rede', 40, -64 + i * 30);
    }
    ctx.restore();

    // cage/window at left with wind
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(180, 620, 120, 260);
  }

  function drawBackpack(bag, t) {
    const level = clamp(bag, 0, 1);
    const bx = 1000;
    const baseY = 700;
    const by = baseY - level * 150;
    const bw = 190;
    const bh = 150;

    if (level <= 0.01) return;

    // shadow on the desk
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.ellipse(bx + bw / 2, baseY + 4, bw * 0.52, 12, 0, 0, Math.PI * 2);
    ctx.fill();

    // body
    const g = ctx.createLinearGradient(bx, by, bx + bw, by + bh);
    g.addColorStop(0, '#243245');
    g.addColorStop(1, '#121c29');
    ctx.fillStyle = g;
    roundRect(bx, by + 8, bw, bh, 26);
    ctx.fill();

    // top flap
    ctx.fillStyle = '#1a2737';
    ctx.beginPath();
    ctx.moveTo(bx + 4, by + 40);
    ctx.quadraticCurveTo(bx + bw / 2, by - 16, bx + bw - 4, by + 40);
    ctx.lineTo(bx + bw - 4, by + 58);
    ctx.quadraticCurveTo(bx + bw / 2, by + 10, bx + 4, by + 58);
    ctx.closePath();
    ctx.fill();

    // zipper
    ctx.strokeStyle = 'rgba(160,180,200,0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(bx + 12, by + 66);
    ctx.quadraticCurveTo(bx + bw / 2, by + 44, bx + bw - 12, by + 66);
    ctx.stroke();

    // front pocket
    ctx.fillStyle = '#0f1926';
    roundRect(bx + 26, by + 92, bw - 52, 46, 14);
    ctx.fill();
    ctx.strokeStyle = 'rgba(120,150,180,0.25)';
    ctx.stroke();

    // straps
    ctx.strokeStyle = '#0b121b';
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.moveTo(bx + 32, by + 18);
    ctx.quadraticCurveTo(bx + 22, by + 96, bx + 40, by + bh + 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(bx + bw - 32, by + 18);
    ctx.quadraticCurveTo(bx + bw - 22, by + 96, bx + bw - 40, by + bh + 2);
    ctx.stroke();

    // tag
    ctx.fillStyle = 'rgba(220,220,200,0.8)';
    ctx.fillRect(bx + bw - 46, by + 104, 30, 20);
    ctx.fillStyle = '#2a2f36';
    ctx.font = '10px "Consolas", monospace';
    ctx.fillText('6B', bx + bw - 41, by + 118);

    // danger pulse
    if (level > 0.55) {
      ctx.save();
      const pulse = 0.28 + 0.22 * Math.sin(t * 9);
      ctx.globalCompositeOperation = 'lighter';
      const rg = ctx.createRadialGradient(bx + bw / 2, by + bh / 2, 20, bx + bw / 2, by + bh / 2, 200);
      rg.addColorStop(0, 'rgba(220,60,45,' + pulse.toFixed(3) + ')');
      rg.addColorStop(1, 'rgba(220,60,45,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(bx - 200, by - 200, bw + 400, bh + 400);
      ctx.restore();

      ctx.fillStyle = 'rgba(235,90,70,' + (0.6 + 0.35 * Math.sin(t * 9)).toFixed(2) + ')';
      ctx.font = 'bold 16px "Consolas", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('MOCHILA NA MESA', bx + bw / 2, by - 14);
      ctx.textAlign = 'left';
    }
  }

  // --------------------------------------------------------------- lighting
  function drawLighting(st, t) {
    const flick = st.flicker === undefined ? 1 : st.flicker;
    const night = st.night || 1;

    // per-room light pools
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    if (night === 2) {
      const pools = [
        { x: 1090, y: 640, r: 540, c: 'rgba(85,165,230,0.15)' },
        { x: 520, y: 520, r: 400, c: 'rgba(70,190,165,0.07)' },
        { x: 1330, y: 420, r: 380, c: 'rgba(110,170,215,0.09)' },
      ];
      for (let i = 0; i < pools.length; i++) {
        const p = pools[i];
        const g = ctx.createRadialGradient(p.x, p.y, 30, p.x, p.y, p.r);
        g.addColorStop(0, p.c);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, LW, LH);
      }
    } else if (night === 3) {
      const pools = [
        { x: 470, y: 320, r: 560, c: 'rgba(240,205,145,0.13)' },
        { x: 1070, y: 300, r: 560, c: 'rgba(240,205,145,0.11)' },
        { x: 1270, y: 400, r: 420, c: 'rgba(120,160,210,0.10)' },
      ];
      for (let i = 0; i < pools.length; i++) {
        const p = pools[i];
        const g = ctx.createRadialGradient(p.x, p.y, 30, p.x, p.y, p.r);
        g.addColorStop(0, p.c);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, LW, LH);
      }
    } else {
      const g = ctx.createRadialGradient(800, 700, 40, 800, 700, 640);
      g.addColorStop(0, 'rgba(205,190,145,0.12)');
      g.addColorStop(0.5, 'rgba(140,160,135,0.045)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, LW, LH);
      const mg = ctx.createRadialGradient(1330, 430, 30, 1330, 480, 520);
      mg.addColorStop(0, 'rgba(110,150,195,0.10)');
      mg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = mg;
      ctx.fillRect(0, 0, LW, LH);
    }
    ctx.restore();

    // darkness closing in from the edges
    const dg = ctx.createRadialGradient(800, 520, 160, 800, 560, night === 3 ? 900 : 950);
    dg.addColorStop(0, 'rgba(2,4,4,0)');
    dg.addColorStop(0.45, 'rgba(2,4,4,' + (night === 3 ? 0.3 : 0.26) + ')');
    dg.addColorStop(0.8, 'rgba(1,3,3,0.64)');
    dg.addColorStop(1, 'rgba(0,0,0,0.9)');
    ctx.fillStyle = dg;
    ctx.fillRect(0, 0, LW, LH);

    if (flick < 0.98) {
      ctx.fillStyle = 'rgba(0,0,0,' + ((1 - flick) * 0.22).toFixed(3) + ')';
      ctx.fillRect(0, 0, LW, LH);
    }

    const danger = view.danger;
    if (danger > 0.05) {
      const pulse = danger * (0.24 + 0.12 * Math.sin(t * 5.2));
      const rg = ctx.createRadialGradient(800, 460, 220, 800, 500, 1000);
      rg.addColorStop(0, 'rgba(120,20,14,0)');
      rg.addColorStop(1, 'rgba(150,25,18,' + pulse.toFixed(3) + ')');
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, LW, LH);
    }

    if (st.flash > 0.02) {
      ctx.fillStyle = 'rgba(150,20,15,' + (st.flash * 0.35).toFixed(3) + ')';
      ctx.fillRect(0, 0, LW, LH);
    }
  }

  function drawDust(t, st) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < dust.length; i++) {
      const p = dust[i];
      p.y += p.vy;
      p.x += p.vx + Math.sin(t * 0.6 + p.ph) * 0.15;
      if (p.y < -10) {
        p.y = LH + 10;
        p.x = Math.random() * LW;
      }
      if (p.x < -10) p.x = LW + 10;
      if (p.x > LW + 10) p.x = -10;
      const a = p.a * (0.4 + 0.6 * Math.abs(Math.sin(t * 0.7 + p.ph)));
      ctx.fillStyle = 'rgba(210,225,205,' + a.toFixed(3) + ')';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // --------------------------------------------------------------- scares
  function drawJumpscare(st, t) {
    const js = st.jumpscare || { t: 0 };
    const k = clamp(js.t || 0, 0, 1);
    const kind = js.kind || 'desk';
    const night = st.night || 1;

    ctx.save();
    ctx.fillStyle = '#100404';
    ctx.fillRect(0, 0, LW, LH);

    // red pulse
    const rg = ctx.createRadialGradient(800, 420, 80, 800, 460, 900);
    rg.addColorStop(0, 'rgba(180,30,20,0.55)');
    rg.addColorStop(1, 'rgba(20,0,0,0.95)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, LW, LH);

    // glitch bars
    for (let i = 0; i < 14; i++) {
      const y = rnd(i + Math.floor(t * 9)) * LH;
      const h = 6 + rnd(i + 3) * 26;
      ctx.fillStyle = 'rgba(255,60,40,' + (0.06 + 0.12 * rnd(i + 7)).toFixed(3) + ')';
      ctx.fillRect(0, y, LW, h);
    }

    // face
    const faceX = 800 + Math.sin(t * 40) * 12;
    const faceY = 470 - k * 30;
    const r = 210 + k * 150;

    // hair mass, per teacher
    ctx.fillStyle = night === 3 ? '#46413a' : night === 2 ? '#121110' : '#080605';
    ctx.beginPath();
    ctx.ellipse(faceX, faceY - 40, r * 1.12, r * 1.3, 0, 0, Math.PI * 2);
    ctx.fill();

    // skin, per teacher
    const skin = night === 2
      ? ['#d3dbe0', '#a9b6bd', '#5f7078']
      : night === 3
        ? ['#d8c9ab', '#ae9a7c', '#6b5c47']
        : ['#ded4bd', '#b5aa92', '#6d6354'];
    const sg = ctx.createRadialGradient(faceX - 60, faceY - 90, 40, faceX, faceY, r * 1.15);
    sg.addColorStop(0, skin[0]);
    sg.addColorStop(0.7, skin[1]);
    sg.addColorStop(1, skin[2]);
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.ellipse(faceX, faceY, r * 0.86, r * 1.08, 0, 0, Math.PI * 2);
    ctx.fill();

    // veins under the skin
    ctx.strokeStyle = 'rgba(95,30,30,0.32)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 7; i++) {
      const a = -0.9 + i * 0.3;
      ctx.beginPath();
      ctx.moveTo(faceX + Math.cos(a) * r * 0.2, faceY - r * 0.58);
      ctx.quadraticCurveTo(
        faceX + Math.cos(a) * r * 0.45, faceY - r * 0.3,
        faceX + Math.cos(a) * r * 0.62, faceY - r * 0.02
      );
      ctx.stroke();
    }
    // wet highlight on the cheek
    ctx.fillStyle = 'rgba(240,235,220,0.10)';
    ctx.beginPath();
    ctx.ellipse(faceX - r * 0.4, faceY - r * 0.1, r * 0.2, r * 0.34, 0.2, 0, Math.PI * 2);
    ctx.fill();

    // eye sockets
    for (let s = -1; s <= 1; s += 2) {
      const ex = faceX + s * r * 0.34;
      const ey = faceY - r * 0.16;
      ctx.fillStyle = '#060404';
      ctx.beginPath();
      ctx.ellipse(ex, ey, r * 0.20, r * 0.26, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.save();
      ctx.shadowColor = 'rgba(255,50,35,0.95)';
      ctx.shadowBlur = 40;
      ctx.fillStyle = '#ff4a33';
      ctx.beginPath();
      ctx.arc(ex + Math.sin(t * 22) * 3, ey + 4, r * 0.055, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      // blood tear
      ctx.fillStyle = 'rgba(140,20,15,0.85)';
      ctx.fillRect(ex - r * 0.02, ey + r * 0.2, r * 0.04, r * (0.3 + 0.35 * k));
    }

    // screaming mouth
    const mw = r * 0.56;
    const mh = r * (0.36 + 0.3 * k);
    ctx.fillStyle = '#120505';
    ctx.beginPath();
    ctx.ellipse(faceX, faceY + r * 0.5, mw, mh, 0, 0, Math.PI * 2);
    ctx.fill();
    // tongue
    ctx.fillStyle = 'rgba(120,30,30,0.7)';
    ctx.beginPath();
    ctx.ellipse(faceX, faceY + r * 0.62, mw * 0.5, mh * 0.4, 0, 0, Math.PI * 2);
    ctx.fill();
    // uneven teeth
    ctx.fillStyle = '#e8e1cc';
    for (let i = 0; i < 8; i++) {
      const tx = faceX - mw * 0.88 + i * (mw * 1.76 / 7);
      const th = mh * (0.26 + rnd(i + 3) * 0.22);
      const bh = mh * (0.22 + rnd(i + 9) * 0.2);
      ctx.fillRect(tx, faceY + r * 0.5 - mh * 0.9, mw * 0.11, th);
      ctx.fillRect(tx, faceY + r * 0.5 + mh * 0.9 - bh, mw * 0.11, bh);
    }
    // drool
    ctx.strokeStyle = 'rgba(220,225,215,0.35)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
      const dx = faceX - mw * 0.5 + i * mw * 0.5;
      ctx.beginPath();
      ctx.moveTo(dx, faceY + r * 0.5 + mh * 0.85);
      ctx.quadraticCurveTo(dx + 3, faceY + r * 0.5 + mh * 1.2, dx - 2, faceY + r * 0.5 + mh * 1.5);
      ctx.stroke();
    }

    // hair strands
    ctx.strokeStyle = night === 3 ? 'rgba(70,65,58,0.9)' : night === 2 ? 'rgba(18,17,16,0.9)' : 'rgba(8,6,5,0.9)';
    ctx.lineWidth = night === 2 ? 4 : 7;
    const strands = night === 2 ? 9 : 16;
    for (let i = 0; i < strands; i++) {
      const a = (i / strands) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(faceX + Math.cos(a) * r * 0.8, faceY + Math.sin(a) * r);
      ctx.quadraticCurveTo(
        faceX + Math.cos(a) * r * 1.1,
        faceY + Math.sin(a) * r * 1.3,
        faceX + Math.cos(a + 0.2) * r * 1.35,
        faceY + Math.sin(a + 0.2) * r * 1.5
      );
      ctx.stroke();
    }

    // face details that belong to this teacher only
    if (night === 2) {
      for (let s = -1; s <= 1; s += 2) {
        roundRect(faceX + s * r * 0.34 - r * 0.25, faceY - r * 0.42, r * 0.5, r * 0.42, 12);
        ctx.strokeStyle = 'rgba(205,228,240,0.8)';
        ctx.lineWidth = 6;
        ctx.stroke();
        ctx.fillStyle = 'rgba(120,200,240,0.14)';
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(205,228,240,0.7)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(faceX - r * 0.09, faceY - r * 0.21);
      ctx.lineTo(faceX + r * 0.09, faceY - r * 0.21);
      ctx.stroke();
      ctx.fillStyle = 'rgba(40,44,48,0.3)';
      ctx.beginPath();
      ctx.ellipse(faceX, faceY + r * 0.18, r * 0.5, r * 0.34, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (night === 3) {
      ctx.strokeStyle = 'rgba(70,60,50,0.55)';
      ctx.lineWidth = 4;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.moveTo(faceX - r * 0.42, faceY - r * 0.5 + i * r * 0.1);
        ctx.quadraticCurveTo(faceX, faceY - r * 0.56 + i * r * 0.1, faceX + r * 0.42, faceY - r * 0.5 + i * r * 0.1);
        ctx.stroke();
      }
      ctx.fillStyle = '#6a6252';
      ctx.beginPath();
      ctx.moveTo(faceX - r * 0.3, faceY + r * 0.24);
      ctx.quadraticCurveTo(faceX, faceY + r * 0.1, faceX + r * 0.3, faceY + r * 0.24);
      ctx.quadraticCurveTo(faceX, faceY + r * 0.4, faceX - r * 0.3, faceY + r * 0.24);
      ctx.closePath();
      ctx.fill();
    } else {
      // wet hair stuck to the face
      ctx.strokeStyle = 'rgba(8,6,5,0.85)';
      ctx.lineWidth = 8;
      for (let i = -3; i <= 3; i++) {
        ctx.beginPath();
        ctx.moveTo(faceX + i * r * 0.13, faceY - r * 0.72);
        ctx.quadraticCurveTo(faceX + i * r * 0.19, faceY - r * 0.2, faceX + i * r * 0.15, faceY + r * 0.4);
        ctx.stroke();
      }
    }

    // window kind: show the window frame closing over the view
    if (kind === 'window') {
      ctx.strokeStyle = 'rgba(200,210,220,0.5)';
      ctx.lineWidth = 22;
      ctx.strokeRect(60, 60, LW - 120, LH - 120);
      ctx.lineWidth = 12;
      ctx.beginPath();
      ctx.moveTo(800, 60);
      ctx.lineTo(800, LH - 60);
      ctx.moveTo(60, 450);
      ctx.lineTo(LW - 60, 450);
      ctx.stroke();
    } else if (kind === 'screen') {
      ctx.fillStyle = 'rgba(90,170,255,' + (0.10 + 0.1 * Math.sin(t * 18)).toFixed(3) + ')';
      ctx.fillRect(0, 0, LW, LH);
    }

    // heavy static
    ctx.restore();
    drawStatic(0.42 + 0.25 * k);

    // vignette
    const vg = ctx.createRadialGradient(800, 470, 220, 800, 470, 900);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.85)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, LW, LH);
  }

  // ------------------------------------------------------------ menu scene
  // Dark room, one huge teacher in the light, flicker, static and a twitch.
  function drawMenuScene(t) {
    const zoom = 1 + 0.03 * Math.sin(t * 0.2);
    const drift = Math.sin(t * 0.13) * 12;
    const cyc = t % 8.6;
    const twitch = cyc > 8.25 ? 1 : 0;
    const flick = Math.random() < 0.045 ? 0.4 + Math.random() * 0.35 : 1;

    let g = ctx.createLinearGradient(0, 0, 0, LH);
    g.addColorStop(0, '#02050a');
    g.addColorStop(0.5, '#070d10');
    g.addColorStop(1, '#010203');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, LW, LH);

    // back wall
    g = ctx.createLinearGradient(0, 120, 0, 640);
    g.addColorStop(0, '#101a16');
    g.addColorStop(1, '#060b09');
    ctx.fillStyle = g;
    ctx.fillRect(0, 120, LW, 520);
    ctx.strokeStyle = 'rgba(90,120,100,0.06)';
    ctx.lineWidth = 2;
    for (let x = 0; x < LW; x += 180) {
      ctx.beginPath();
      ctx.moveTo(x, 120);
      ctx.lineTo(x, 640);
      ctx.stroke();
    }

    // floor
    g = ctx.createLinearGradient(0, 640, 0, LH);
    g.addColorStop(0, '#0a0f0c');
    g.addColorStop(1, '#020303');
    ctx.fillStyle = g;
    ctx.fillRect(0, 640, LW, LH - 640);

    // cold window on the left
    ctx.fillStyle = '#060d14';
    ctx.fillRect(120, 200, 300, 300);
    ctx.fillStyle = 'rgba(120,160,200,0.06)';
    ctx.fillRect(120, 200, 300, 300);
    ctx.fillStyle = '#0a1219';
    ctx.fillRect(264, 200, 12, 300);
    ctx.fillRect(120, 344, 300, 12);

    // spotlight from above
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const cone = ctx.createLinearGradient(0, 0, 0, LH);
    cone.addColorStop(0, 'rgba(235,210,155,' + (0.24 * flick).toFixed(3) + ')');
    cone.addColorStop(1, 'rgba(235,210,155,0)');
    ctx.fillStyle = cone;
    ctx.beginPath();
    ctx.moveTo(1040, -20);
    ctx.lineTo(1180, -20);
    ctx.lineTo(1460, LH);
    ctx.lineTo(740, LH);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // the teacher, huge and half in the dark
    ctx.save();
    ctx.translate(1080 + drift, 1100);
    ctx.scale(2.9 * zoom, 2.9 * zoom);
    ctx.translate(twitch * 7, 0);
    drawTeacherEnglish(t, {
      state: 'menu',
      facing: 1,
      eyes: 0.25 + 0.35 * Math.abs(Math.sin(t * 0.7)) + twitch * 0.5,
    });
    ctx.restore();

    // key light on the face
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const key = ctx.createRadialGradient(1080, 360, 20, 1080, 380, 300);
    key.addColorStop(0, 'rgba(240,215,170,' + (0.16 * flick).toFixed(3) + ')');
    key.addColorStop(1, 'rgba(240,215,170,0)');
    ctx.fillStyle = key;
    ctx.fillRect(740, 60, 700, 640);
    ctx.restore();

    // scrim on the left so the menu text stays readable
    g = ctx.createLinearGradient(0, 0, 1000, 0);
    g.addColorStop(0, 'rgba(2,4,6,0.92)');
    g.addColorStop(0.55, 'rgba(2,4,6,0.6)');
    g.addColorStop(1, 'rgba(2,4,6,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 1000, LH);

    const vg = ctx.createRadialGradient(980, 420, 320, 980, 470, 1040);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(0.62, 'rgba(0,0,0,0.4)');
    vg.addColorStop(1, 'rgba(0,0,0,0.95)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, LW, LH);

    if (flick < 0.95) {
      ctx.fillStyle = 'rgba(0,0,0,' + ((1 - flick) * 0.35).toFixed(3) + ')';
      ctx.fillRect(0, 0, LW, LH);
    }
    if (twitch) {
      ctx.fillStyle = 'rgba(150,25,18,0.10)';
      ctx.fillRect(0, 0, LW, LH);
    }

    drawStatic(0.045 + twitch * 0.1);
  }

  // ================================================================== loop
  let last = 0;
  function loop(now) {
    if (!last) last = now;
    let dt = (now - last) / 1000;
    last = now;
    if (dt > 0.2) dt = 0.2;
    if (dt < 0) dt = 0;

    pump(dt);
    smooth(dt);
    draw(now);
    requestAnimationFrame(loop);
  }

  // boot timeout: if pywebview never appears, tell the user how to start.
  setTimeout(function () {
    if (!api && !bootChecked) {
      el.boot.classList.remove('hidden');
    }
  }, location.protocol === 'file:' ? 1800 : 6000);

  selectNight(1);
  requestAnimationFrame(loop);
})();

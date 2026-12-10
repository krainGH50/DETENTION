/* DETENTION: NO SCHOOLBACKS ON THE DESK
 * Browser copy of the Python engine. Used only when web/index.html is opened
 * straight from disk and no local Python server answers. Same rules, same
 * state shape, so the renderer does not change.
 */
'use strict';

(function () {
  const NIGHT_SECONDS = 110.0;

  const NIGHTS = [
    {
      n: 1,
      title: 'PROFESSORA DE INGLÊS',
      subtitle: 'A Mochila e o Caderno',
      rule: 'Esconde a mochila (ESPAÇO) e estuda (SHIFT) quando ela se aproxima.',
      jumpscare: 'NO SCHOOLBACKS ON THE DESK!',
      kind: 'desk',
      teacher: 'MISS HALLOWAY',
      room: 'SALA 6',
      roomName: 'SALA DE INGLÊS',
    },
    {
      n: 2,
      title: 'PROFESSOR DE PROGRAMAÇÃO',
      subtitle: 'O Ecrã e a Janela da IA',
      rule: 'Esconde a janela da IA (ESPAÇO) quando ele olha para o teu ecrã.',
      jumpscare: 'USING AI IN MY CLASS?! GET OUT!',
      kind: 'screen',
      teacher: 'MR. VASQUES',
      room: 'LAB 2',
      roomName: 'LABORATÓRIO DE INFORMÁTICA',
    },
    {
      n: 3,
      title: 'PROFESSOR DE REDES',
      subtitle: 'O Questionário e Copiar do Colega',
      rule: 'Copia do colega (ESPAÇO) só quando ele está de costas.',
      jumpscare: 'COPYING? GO OUT THE WINDOW!',
      kind: 'window',
      teacher: 'MR. FERREIRA',
      room: 'SALA 12',
      roomName: 'SALA DE EXAMES',
    },
  ];

  function clockString(progress) {
    const total = Math.max(0, Math.min(1, progress)) * 6 * 60;
    let hour = Math.floor(total / 60);
    let minute = Math.floor(total % 60);
    if (hour >= 6) {
      hour = 5;
      minute = 59;
    }
    const display = hour === 0 ? 12 : hour;
    return display + ':' + String(minute).padStart(2, '0') + ' AM';
  }

  function clamp(v, lo, hi) {
    if (lo === undefined) lo = 0;
    if (hi === undefined) hi = 1;
    return v < lo ? lo : v > hi ? hi : v;
  }

  function approach(cur, target, step) {
    if (cur < target) return Math.min(target, cur + step);
    return Math.max(target, cur - step);
  }

  function rand(a, b) {
    return a + Math.random() * (b - a);
  }

  class GameEngineJS {
    constructor() {
      this.night = 1;
      this.unlocked = 1;
      this.phase = 'menu';
      this.elapsed = 0;
      this.progress = 0;
      this.time = 0;
      this.tension = 0;
      this.message = 'Prepara-te. O relógio só anda para a frente.';
      this.message_t = 3.0;
      this.flicker = 1;
      this._resetNight(1, 'menu');
    }

    // ---------------------------------------------------------------- setup
    _resetNight(night, keepPhase) {
      this.night = Math.max(1, Math.min(3, night | 0));
      this.phase = keepPhase || 'playing';
      this.elapsed = 0;
      this.progress = 0;
      this.flash = 0;
      this.shake = 0;
      this.static = 0.12;
      this.jumpscare = { text: '', kind: 'desk', t: 0 };
      this.quiz = 0;

      this.bag = 0;
      this.study = 0;
      this.stamina = 1;
      this.ai_open = true;
      this.copying = false;
      this.look = 0;
      this.look_target = 0;

      this.teacher = {
        x: 0.15,
        target: 0.15,
        state: 'board',
        state_t: 4.0,
        facing: 0,
        screen_look: 0,
        visible: true,
        eyes: 0,
        head: 0,
      };
      this.alert = 0;
      this.exposure = 0;
      this.caught = 0;
      this.tension = 0;
      this.message = {
        1: 'Ela escreve no quadro. A mochila sobe sozinha.',
        2: 'Ele está no corredor. A janela da IA está aberta.',
        3: 'Ele de costas. Copia agora, rápido.',
      }[this.night];
      this.message_t = 3.5;
      this._planTeacher();
    }

    start(night) {
      this._resetNight(night || 1, 'playing');
      return this.state();
    }

    retry() {
      return this.start(this.night);
    }

    menu() {
      this.phase = 'menu';
      this.jumpscare = { text: '', kind: 'desk', t: 0 };
      this.shake = 0;
      this.flash = 0;
      this._resetNight(1, 'menu');
      return this.state();
    }

    next_night() {
      if (this.night >= 3) {
        this.phase = 'victory';
        return this.state();
      }
      return this.start(this.night + 1);
    }

    // ------------------------------------------------------------- main loop
    advance(dt, keys, presses) {
      dt = Math.max(0, Math.min(0.1, Number(dt) || 0));
      keys = keys || {};
      presses = presses || [];
      this.time += dt;
      this.message_t = Math.max(0, this.message_t - dt);
      this.shake = Math.max(0, this.shake - dt * 2.2);
      this.flash = Math.max(0, this.flash - dt * 2.6);
      this.look = approach(this.look, this.look_target, dt * 3.0);
      this.flicker = Math.random() > 0.06 ? 1 : rand(0.35, 0.75);

      if (this.phase === 'playing') {
        this.elapsed += dt;
        this.progress = clamp(this.elapsed / NIGHT_SECONDS);
        if (this.night === 1) this._tick1(dt, keys, presses);
        else if (this.night === 2) this._tick2(dt, keys, presses);
        else this._tick3(dt, keys, presses);

        if (this.phase === 'playing') {
          this._tickTeacherCommon(dt);
          if (this.progress >= 1.0) {
            if (this.night === 3 && this.quiz < 0.45) this._emptyQuiz();
            else this._finishNight();
          }
        }
      } else if (this.phase === 'jumpscare') {
        this.jumpscare.t = Math.min(1, this.jumpscare.t + dt * 0.85);
        this.shake = Math.min(1, this.shake + dt * 1.4);
        this.static = Math.min(0.85, this.static + dt * 0.8);
        if (this.jumpscare.t >= 0.999) {
          this.phase = 'gameover';
          this.message = 'Falhaste a Noite ' + this.night + '.';
          this.message_t = 5.0;
        }
      } else {
        this.static = 0.10 + 0.03 * Math.sin(this.time * 3.0);
      }

      const d = this.danger();
      this.tension = clamp(this.tension + (d - this.tension) * Math.min(1, dt * 2.0));
      return this.state();
    }

    // ------------------------------------------------------------ teacher AI
    _tickTeacherCommon(dt) {
      const t = this.teacher;
      t.state_t -= dt;
      t.x = approach(t.x, t.target, dt * 0.40);
      t.eyes = clamp(t.eyes + (t.facing > 0.45 ? 1 : -1) * dt * 0.6);
      t.head += dt * 0.8;
    }

    _planTeacher() {
      const t = this.teacher;
      const states = this.night === 1
        ? ['board', 'walk', 'loom', 'board', 'loom']
        : this.night === 2
          ? ['corridor', 'patrol', 'monitor', 'behind', 'patrol', 'monitor']
          : ['board', 'patrol', 'scan', 'board', 'scan', 'patrol'];
      t._plan = states.slice(1);
      t.state = states[0];
      this._enterState(t.state);
    }

    _nextState() {
      const t = this.teacher;
      if (!t._plan || t._plan.length === 0) {
        this._planTeacher();
        return;
      }
      t.state = t._plan.shift();
      this._enterState(t.state);
    }

    _enterState(state) {
      const t = this.teacher;
      const p = this.progress;
      if (state === 'board' || state === 'blackboard') {
        t.state_t = rand(4.0, 7.0) * (1.0 - 0.35 * p);
        t.target = 0.07;
        t.facing = 0.0;
        t.screen_look = 0.0;
        t.visible = true;
      } else if (state === 'walk') {
        t.state_t = rand(2.5, 4.0);
        t.target = rand(0.35, 0.62);
        t.facing = 0.25;
        t.screen_look = 0.0;
        t.visible = true;
      } else if (state === 'loom') {
        t.state_t = rand(2.2, 3.6) * (1.0 - 0.3 * p);
        t.target = 0.95;
        t.facing = 1.0;
        t.screen_look = 0.4;
        t.visible = true;
      } else if (state === 'corridor') {
        t.state_t = rand(2.2, 4.0);
        t.target = 0.02;
        t.facing = 0.0;
        t.screen_look = 0.0;
        t.visible = false;
      } else if (state === 'patrol') {
        t.state_t = rand(3.0, 5.0);
        t.target = rand(0.3, 0.72);
        t.facing = 0.35;
        t.screen_look = 0.2;
        t.visible = true;
      } else if (state === 'monitor') {
        t.state_t = rand(2.6, 4.2);
        t.target = 0.88;
        t.facing = 0.9;
        t.screen_look = 1.0;
        t.visible = true;
      } else if (state === 'behind') {
        t.state_t = rand(1.8, 3.0);
        t.target = 1.0;
        t.facing = 1.0;
        t.screen_look = 1.0;
        t.visible = true;
        t.x = 0.98;
      } else if (state === 'scan') {
        t.state_t = rand(1.8, 3.2);
        t.target = rand(0.55, 0.8);
        t.facing = 1.0;
        t.screen_look = 0.5;
        t.visible = true;
      } else if (state === 'return') {
        t.state_t = 2.0;
        t.target = 0.2;
        t.facing = 0.2;
        t.screen_look = 0.0;
        t.visible = true;
      }
    }

    // ---------------------------------------------------------------- night 1
    _tick1(dt, keys, presses) {
      const p = this.progress;
      const t = this.teacher;
      const holding = !!keys.hide;
      const studying = !!keys.study && this.stamina > 0.03;
      if (keys.left) this.look_target = Math.max(-1, this.look_target - dt * 2.2);
      if (keys.right) this.look_target = Math.min(1, this.look_target + dt * 2.2);

      const rise = 0.075 + 0.085 * p;
      if (holding) this.bag = Math.max(0, this.bag - dt * 0.62);
      else this.bag = Math.min(1, this.bag + dt * rise);

      if (studying) {
        this.study = Math.min(1, this.study + dt * 1.8);
        this.stamina = Math.max(0, this.stamina - dt * 0.20);
      } else {
        this.study = Math.max(0, this.study - dt * 1.0);
        this.stamina = Math.min(1, this.stamina + dt * 0.28);
      }

      if (t.state_t <= 0) this._nextState();

      if (t.state === 'board' && this.bag > 0.8) {
        this.alert = Math.min(1, this.alert + dt * 0.30);
      }

      const loom = t.state === 'loom' && t.x > 0.72;
      if (loom) {
        const bad = this.bag > 0.32 || this.study < 0.35;
        const glow = 0.6 + 0.4 * this.alert;
        t.eyes = clamp(this.alert * glow);
        if (bad) {
          const rate = 0.80 + 0.80 * this.bag + 0.60 * (1.0 - this.study);
          this.alert = Math.min(1.2, this.alert + dt * rate);
        } else {
          this.alert = Math.max(0, this.alert - dt * 1.2);
        }
      } else {
        this.alert = Math.max(0, this.alert - dt * 0.50);
      }

      if (this.alert >= 1.0) {
        this._jumpscare(NIGHTS[0].jumpscare, 'desk');
      } else if (this.alert > 0.75 && Math.random() < dt * 1.5) {
        this.message = 'I CAN HEAR YOU.';
        this.message_t = 1.4;
      }
    }

    // ---------------------------------------------------------------- night 2
    _tick2(dt, keys, presses) {
      const t = this.teacher;
      if (presses.indexOf('space') >= 0) {
        this.ai_open = !this.ai_open;
        this.message = this.ai_open ? 'IA aberta outra vez.' : 'IA escondida. Código normal.';
        this.message_t = 1.6;
      }
      if (keys.left) this.look_target = Math.max(-1, this.look_target - dt * 2.2);
      if (keys.right) this.look_target = Math.min(1, this.look_target + dt * 2.2);

      if (t.state_t <= 0) this._nextState();

      const watching = t.screen_look > 0.45 && t.facing > 0.5;
      if (watching && this.ai_open) {
        let rate = 0.75 + 1.10 * t.screen_look;
        if (t.state === 'behind') rate *= 1.9;
        this.exposure = Math.min(1.2, this.exposure + dt * rate);
        t.eyes = clamp(t.eyes + dt * 1.5);
        if (this.exposure > 0.4) {
          this.message = 'Ele está a olhar para o teu monitor.';
          this.message_t = 0.5;
        }
      } else {
        this.exposure = Math.max(0, this.exposure - dt * 0.85);
      }

      if (this.exposure >= 1.0) this._jumpscare(NIGHTS[1].jumpscare, 'screen');
    }

    // ---------------------------------------------------------------- night 3
    _tick3(dt, keys, presses) {
      const p = this.progress;
      const t = this.teacher;
      if (t.state_t <= 0) this._nextState();
      if (keys.left) this.look_target = Math.max(-1, this.look_target - dt * 2.2);
      if (keys.right) this.look_target = Math.min(1, this.look_target + dt * 2.2);

      const copying = !!keys.hide;
      this.copying = copying;
      if (copying) this.quiz = Math.min(1, this.quiz + dt * (0.10 + 0.035 * p));

      let watching = (t.state === 'scan' || t.state === 'patrol') && t.facing > 0.55;
      if (t.state === 'scan' && t.x > 0.5) watching = true;
      if (copying && watching) {
        this.caught = Math.min(1.2, this.caught + dt * 1.00);
        t.eyes = clamp(t.eyes + dt * 1.6);
        if (this.caught > 0.35) {
          this.message = 'STOP. He is looking.';
          this.message_t = 0.4;
        }
      } else {
        this.caught = Math.max(0, this.caught - dt * 1.1);
      }

      if (this.caught >= 1.0) this._jumpscare(NIGHTS[2].jumpscare, 'window');
    }

    // ------------------------------------------------------------- endings
    _jumpscare(text, kind) {
      if (this.phase !== 'playing') return;
      this.phase = 'jumpscare';
      this.jumpscare = { text: text, kind: kind, t: 0 };
      this.shake = 1.0;
      this.flash = 1.0;
      this.static = 0.6;
      this.tension = 1.0;
      this.message = text;
      this.message_t = 6.0;
    }

    _emptyQuiz() {
      this.phase = 'gameover';
      this.progress = 1.0;
      this.message = '6:00 AM, mas o questionário foi entregue quase em branco.';
      this.message_t = 8.0;
    }

    _finishNight() {
      this.progress = 1.0;
      this.unlocked = Math.max(this.unlocked, Math.min(3, this.night + 1));
      if (this.night >= 3) {
        this.phase = 'victory';
        this.message = '6:00 AM. Sobreviveste às três noites.';
      } else {
        this.phase = 'nightwin';
        this.message = '6:00 AM. Sobreviveste à Noite ' + this.night + '.';
      }
    }

    danger() {
      if (this.night === 1) return clamp(Math.max(this.alert, this.bag * 0.45));
      if (this.night === 2) return clamp(this.exposure);
      return clamp(this.caught);
    }

    // ----------------------------------------------------------------- state
    state() {
      const meta = NIGHTS[this.night - 1];
      const t = this.teacher;
      let prompt = '';
      if (this.phase === 'playing') {
        if (this.night === 1) prompt = 'ESPAÇO: esconder a mochila   ·   SHIFT: estudar';
        else if (this.night === 2) prompt = 'ESPAÇO: esconder/mostrar a IA';
        else prompt = 'ESPAÇO: copiar do colega';
      }
      return {
        phase: this.phase,
        night: this.night,
        nightTitle: meta.title,
        nightSubtitle: meta.subtitle,
        teacherName: meta.teacher,
        room: meta.room,
        roomName: meta.roomName,
        clock: clockString(this.progress),
        progress: Math.round(this.progress * 100000) / 100000,
        elapsed: Math.round(this.elapsed * 1000) / 1000,
        danger: Math.round(this.danger() * 10000) / 10000,
        tension: Math.round(this.tension * 10000) / 10000,
        flicker: Math.round(this.flicker * 1000) / 1000,
        shake: Math.round(this.shake * 1000) / 1000,
        flash: Math.round(this.flash * 1000) / 1000,
        static: Math.round(this.static * 1000) / 1000,
        look: Math.round(this.look * 10000) / 10000,
        message: this.message_t > 0 ? this.message : '',
        prompt: prompt,
        jumpscare: { text: this.jumpscare.text, kind: this.jumpscare.kind, t: this.jumpscare.t },
        unlocked: this.unlocked,
        player: {
          bag: Math.round(this.bag * 10000) / 10000,
          study: Math.round(this.study * 10000) / 10000,
          stamina: Math.round(this.stamina * 10000) / 10000,
          aiOpen: !!this.ai_open,
          copying: !!this.copying,
          quiz: Math.round(this.quiz * 10000) / 10000,
        },
        teacher: {
          x: Math.round(t.x * 10000) / 10000,
          state: t.state,
          facing: Math.round(t.facing * 10000) / 10000,
          screenLook: Math.round(t.screen_look * 10000) / 10000,
          visible: !!t.visible,
          eyes: Math.round(t.eyes * 10000) / 10000,
          head: Math.round(t.head * 1000) / 1000,
        },
        nights: NIGHTS.map(function (n) {
          return { n: n.n, title: n.title, subtitle: n.subtitle, rule: n.rule, teacher: n.teacher, room: n.room };
        }),
      };
    }
  }

  window.GameEngineJS = GameEngineJS;
})();

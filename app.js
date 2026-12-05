/* Senior 2027 — platform logic: exams, scoring, review, progress, streaks. All local. */
(function () {
  'use strict';

  var KEY = 'senior2027.v1';
  var UNITS = window.UNITS || [];
  var BANK = window.BANK || [];
  var UNIT_BY_ID = {};
  var TEACHERS = {
    physics: { name: 'مستر محمد عبد المعبود ومستر محمد حمدان', links: [
      { t: 'منصة مستر محمد عبد المعبود', u: 'https://abdelmaaboud.com/' },
      { t: 'مراجعة الفصل الأول (يوتيوب)', u: 'https://www.youtube.com/watch?v=J4CtsurQ8EU' },
      { t: 'موقع مستر محمد حمدان', u: 'https://mohamed-hemdan.com/' }
    ]},
    maths: { name: 'أسلوب مستر فتحي رمسيس', links: [] }
  };
  UNITS.forEach(function (u) { UNIT_BY_ID[u.id] = u; });

  var DEFAULTS = {
    profile: { name: '', track: 'science', onboarded: false, createdAt: null },
    points: 0,
    attempts: [],
    days: {},
    wrong: {},
    daily: {},
    settings: { theme: 'light', sound: true }
  };

  var S = load();
  var ACTIVE = null;   // running exam
  var TICK = null;
  var view = 'home';

  /* ---------- storage ---------- */
  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return clone(DEFAULTS);
      var d = JSON.parse(raw);
      var out = clone(DEFAULTS);
      ['profile', 'points', 'attempts', 'days', 'wrong', 'daily', 'settings'].forEach(function (k) {
        if (d[k] !== undefined && d[k] !== null) out[k] = d[k];
      });
      out.settings = Object.assign({}, DEFAULTS.settings, d.settings || {});
      out.profile = Object.assign({}, DEFAULTS.profile, d.profile || {});
      return out;
    } catch (e) { return clone(DEFAULTS); }
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {}
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  /* ---------- utils ---------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function dayKey(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function fmtClock(ms) {
    if (ms < 0) ms = 0;
    var s = Math.round(ms / 1000);
    var m = Math.floor(s / 60);
    s = s % 60;
    return pad(m) + ':' + pad(s);
  }
  function fmtDur(ms) {
    var s = Math.round(ms / 1000);
    if (s < 60) return s + ' ث';
    var m = Math.floor(s / 60), r = s % 60;
    return m + ' د' + (r ? ' ' + r + ' ث' : '');
  }
  function uid() { return 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function rng(seed) {
    var x = seed % 2147483647; if (x <= 0) x += 2147483646;
    return function () { x = (x * 16807) % 2147483647; return (x - 1) / 2147483646; };
  }
  function shuffle(arr, rand) {
    var a = arr.slice(), r = rand || Math.random;
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(r() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function unitQuestions(uidv) { return BANK.filter(function (q) { return q.u === uidv; }); }
  function qById(id) {
    for (var i = 0; i < BANK.length; i++) if (BANK[i].id === id) return BANK[i];
    return null;
  }
  function todayCount() { return S.days[dayKey()] || 0; }

  /* ---------- sound ---------- */
  var actx = null;
  function beep(kind) {
    if (!S.settings.sound) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      var o = actx.createOscillator(), g = actx.createGain();
      o.connect(g); g.connect(actx.destination);
      var t = actx.currentTime;
      if (kind === 'ok') { o.frequency.setValueAtTime(660, t); o.frequency.setValueAtTime(880, t + 0.08); }
      else if (kind === 'no') { o.frequency.setValueAtTime(320, t); o.frequency.setValueAtTime(220, t + 0.09); }
      else { o.frequency.setValueAtTime(520, t); }
      g.gain.setValueAtTime(0.06, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      o.type = 'sine'; o.start(t); o.stop(t + 0.24);
    } catch (e) {}
  }

  /* ---------- toast ---------- */
  var toastT = null;
  function toast(msg) {
    var el = $('#toast');
    el.textContent = msg; el.hidden = false;
    clearTimeout(toastT);
    toastT = setTimeout(function () { el.hidden = true; }, 2600);
  }

  /* ---------- modal ---------- */
  function modal(html, onMount) {
    var root = $('#modalRoot');
    root.innerHTML = '<div class="modal" role="dialog" aria-modal="true">' + html + '</div>';
    root.hidden = false;
    if (onMount) onMount(root);
    root.addEventListener('click', function (e) { if (e.target === root) closeModal(); }, { once: true });
    var first = root.querySelector('input,select,button');
    if (first) setTimeout(function () { first.focus(); }, 30);
  }
  function closeModal() { var r = $('#modalRoot'); r.hidden = true; r.innerHTML = ''; }

  /* ---------- streak / stats ---------- */
  function streakInfo() {
    var cur = 0, d = new Date();
    if (!S.days[dayKey(d)]) d.setDate(d.getDate() - 1);
    while (S.days[dayKey(d)]) { cur++; d.setDate(d.getDate() - 1); }
    var keys = Object.keys(S.days).sort();
    var best = 0, run = 0, prev = null;
    keys.forEach(function (k) {
      var t = new Date(k + 'T12:00:00');
      if (prev && (t - prev) === 86400000) run++; else run = 1;
      if (run > best) best = run;
      prev = t;
    });
    return { current: cur, best: best, activeToday: !!S.days[dayKey()] };
  }
  function unitStats(uidv) {
    var attempts = S.attempts.filter(function (a) { return a.unit === uidv; });
    var best = 0, totalQ = unitQuestions(uidv).length;
    attempts.forEach(function (a) { if (a.pct > best) best = a.pct; });
    return { attempts: attempts.length, best: best, totalQ: totalQ, mastery: best };
  }
  function overall() {
    var n = S.attempts.length, sum = 0, q = 0;
    S.attempts.forEach(function (a) { sum += a.pct; q += a.total; });
    return { attempts: n, avg: n ? Math.round(sum / n) : 0, questions: q };
  }
  function level() { return Math.floor(S.points / 300) + 1; }
  function wrongIds() { return Object.keys(S.wrong); }

  /* ---------- exam engine ---------- */
  function startExam(cfg) {
    var qs = cfg.qs;
    ACTIVE = {
      id: uid(),
      mode: cfg.mode,
      unit: cfg.unit || 'mixed',
      title: cfg.title,
      qs: qs,
      answers: qs.map(function () { return null; }),
      flags: {},
      idx: 0,
      startedAt: Date.now(),
      ms: cfg.minutes * 60000,
      endsAt: Date.now() + cfg.minutes * 60000
    };
    location.hash = '#/exam';
  }
  function startUnit(uidv) {
    var pool = unitQuestions(uidv);
    if (!pool.length) return toast('مفيش أسئلة في الوحدة دي');
    var qs = shuffle(pool).slice(0, Math.min(10, pool.length));
    startExam({ mode: 'unit', unit: uidv, title: UNIT_BY_ID[uidv].name, qs: qs, minutes: 12 });
  }
  function startShamel() {
    var qs = shuffle(BANK).slice(0, 20);
    startExam({ mode: 'shamel', unit: 'mixed', title: 'امتحان شامل — فيزياء ورياضيات', qs: qs, minutes: 30 });
  }
  function startDaily() {
    var dk = dayKey();
    if (S.daily.done && S.daily.date === dk) { toast('حليت تحدي النهاردة ✅'); return; }
    var seed = parseInt(dk.replace(/-/g, ''), 10);
    var qs = shuffle(BANK, rng(seed)).slice(0, 8);
    startExam({ mode: 'daily', unit: 'mixed', title: 'تحدي اليوم', qs: qs, minutes: 10 });
  }
  function startRetry(ids) {
    var qs = ids.map(qById).filter(Boolean);
    if (!qs.length) return toast('مفيش أسئلة للمراجعة');
    startExam({ mode: 'retry', unit: 'mixed', title: 'مراجعة أخطاءك', qs: qs, minutes: Math.max(5, qs.length + 2) });
  }

  function answer(i, choice) {
    if (!ACTIVE) return;
    ACTIVE.answers[ACTIVE.idx] = choice;
    renderExam();
  }

  function submitExam(auto) {
    if (!ACTIVE) return;
    var a = ACTIVE;
    clearInterval(TICK); TICK = null;
    var correct = 0, wrong = 0, skipped = 0, details = [];
    a.qs.forEach(function (q, i) {
      var c = a.answers[i];
      var ok = c === q.a;
      if (c === null || c === undefined) skipped++;
      else if (ok) correct++; else wrong++;
      details.push({ qid: q.id, c: (c === undefined ? null : c) });
      if (c !== null && c !== undefined) {
        if (ok) { if (S.wrong[q.id]) delete S.wrong[q.id]; }
        else { S.wrong[q.id] = { n: (S.wrong[q.id] ? S.wrong[q.id].n : 0) + 1, at: Date.now() }; }
      }
    });
    var total = a.qs.length;
    var pct = Math.round((correct / total) * 100);
    var gained = correct * 10 + 20 + (correct === total ? 30 : 0);
    S.points += gained;
    var dk = dayKey();
    S.days[dk] = (S.days[dk] || 0) + total;
    var attempt = {
      id: a.id, mode: a.mode, unit: a.unit, title: a.title,
      at: Date.now(), ms: Date.now() - a.startedAt,
      total: total, correct: correct, wrong: wrong, skipped: skipped,
      pct: pct, points: gained, answers: details
    };
    S.attempts.unshift(attempt);
    if (S.attempts.length > 200) S.attempts.length = 200;
    if (a.mode === 'daily') S.daily = { date: dk, done: true, attemptId: a.id };
    save();
    ACTIVE = null;
    beep(pct >= 60 ? 'ok' : 'no');
    location.hash = '#/result/' + attempt.id;
  }

  /* ---------- views ---------- */
  function render() {
    var hash = location.hash.replace(/^#\/?/, '');
    var parts = hash.split('/').filter(Boolean);
    var route = parts[0] || 'home';
    var main = $('#main');
    document.querySelectorAll('.tab').forEach(function (t) {
      var k = t.getAttribute('data-tab');
      t.classList.toggle('active', k === route || (route === 'result' && k === 'progress'));
    });

    if (route === 'home') { view = 'home'; main.innerHTML = viewHome(); bindHome(); }
    else if (route === 'exams') { view = 'exams'; main.innerHTML = viewExams(); bindExams(); }
    else if (route === 'exam') {
      if (!ACTIVE) { location.hash = '#/exams'; return; }
      view = 'exam'; main.innerHTML = viewExam(); bindExam(); startTick();
    }
    else if (route === 'result') { view = 'result'; main.innerHTML = viewResult(parts[1]); bindResult(parts[1]); }
    else if (route === 'progress') { view = 'progress'; main.innerHTML = viewProgress(); bindProgress(); }
    else if (route === 'bank') { view = 'bank'; main.innerHTML = viewBank(parts[1]); bindBank(); }
    else if (route === 'method') { view = 'method'; main.innerHTML = viewMethod(); }
    else if (route === 'admin') { view = 'admin'; main.innerHTML = ''; if (window.S27Admin) window.S27Admin.renderAdmin(main); else main.innerHTML = '<section class="card"><p class="muted">لوحة التحكم مش محمّلة.</p></section>'; }
    else if (route === 'x') { view = 'x'; main.innerHTML = ''; if (window.S27Admin) window.S27Admin.renderShared(main, parts.slice(1).join('/')); }
    else if (route === 'live') { view = 'live'; main.innerHTML = ''; if (window.S27Live) { if (parts[1]) window.S27Live.renderExam(main, parts[1]); else window.S27Live.renderList(main); } }
    else if (route === 'r') { view = 'r'; main.innerHTML = ''; if (window.S27Admin) window.S27Admin.renderReview(main, parts.slice(1).join('/')); }
    else { location.hash = '#/'; return; }
    window.scrollTo(0, 0);
    updateHeader();
    if (!S.profile.onboarded && route !== 'x' && route !== 'admin' && route !== 'r') onboard();
  }

  function updateHeader() {
    var st = streakInfo();
    $('#streakVal').textContent = st.current;
    $('#pointsVal').textContent = S.points;
    document.documentElement.setAttribute('data-theme', S.settings.theme === 'dark' ? 'dark' : 'light');
  }

  function greet() {
    var h = new Date().getHours();
    if (h < 12) return 'صباح الخير';
    if (h < 18) return 'مساء الخير';
    return 'مساء الخير';
  }

  function viewHome() {
    var st = streakInfo(), ov = overall(), lv = level();
    var today = todayCount();
    var goal = 20, pctGoal = Math.min(100, Math.round(today / goal * 100));
    var circ = 2 * Math.PI * 30;
    var name = S.profile.name ? esc(S.profile.name) : 'يا بطل';
    var last = S.attempts[0];
    var dailyDone = S.daily.done && S.daily.date === dayKey();
    var wrongN = wrongIds().length;

    var unitsHtml = UNITS.map(function (u) {
      var s = unitStats(u.id);
      return unitCard(u, s);
    }).join('');

    return '' +
      '<section class="hero">' +
        '<div class="hero-top">' +
          '<div>' +
            '<h1>' + greet() + '، ' + name + ' 👋</h1>' +
            '<p>Senior 2027 — امتحانات، نتيجة فورية، ومراجعة أخطاء بالشرح.</p>' +
          '</div>' +
          '<div class="ring" aria-label="هدف اليوم ' + pctGoal + '%">' +
            '<svg width="74" height="74" viewBox="0 0 74 74">' +
              '<circle class="bg" cx="37" cy="37" r="30"></circle>' +
              '<circle class="fg" cx="37" cy="37" r="30" stroke-dasharray="' + circ.toFixed(1) + '" stroke-dashoffset="' + (circ * (1 - pctGoal / 100)).toFixed(1) + '"></circle>' +
            '</svg>' +
            '<div class="ring-label">' + pctGoal + '%</div>' +
          '</div>' +
        '</div>' +
        '<div class="hero-stats">' +
          '<div class="hero-stat"><span>ستريك</span><b>' + st.current + ' يوم 🔥</b></div>' +
          '<div class="hero-stat"><span>نقاطك</span><b>' + S.points + ' ⭐</b></div>' +
          '<div class="hero-stat"><span>المستوى</span><b>' + lv + '</b></div>' +
          '<div class="hero-stat"><span>النهاردة</span><b>' + today + ' سؤال</b></div>' +
        '</div>' +
        '<div class="hero-cta">' +
          '<button class="btn btn-white" id="goQuick">ابدأ امتحان سريع</button>' +
          '<button class="btn btn-outline-white" id="goDaily">' + (dailyDone ? 'تحدي اليوم ✅' : 'تحدي اليوم') + '</button>' +
        '</div>' +
      '</section>' +

      '<section class="section">' +
        '<div class="grid grid-3">' +
          '<div class="stat"><span>امتحانات خلّصتها</span><b>' + ov.attempts + '</b></div>' +
          '<div class="stat"><span>متوسط درجاتك</span><b>' + ov.avg + '%</b></div>' +
          '<div class="stat"><span>أسئلة محتاجة مراجعة</span><b>' + wrongN + '</b></div>' +
        '</div>' +
      '</section>' +

      (wrongN ? '<section class="section"><div class="card" style="border-color:var(--amber);background:var(--amber-soft)">' +
        '<div class="row-between"><div><b>عندك ' + wrongN + ' سؤال غلطت فيهم</b><div class="hint">راجعهم دلوقتي قبل ما يتجمعوا</div></div>' +
        '<button class="btn btn-sm" id="goRetry">راجعهم</button></div></div></section>' : '') +

      (last ? '<section class="section"><div class="section-head"><h2>آخر امتحان</h2><a class="link" href="#/progress">كل النتائج</a></div>' +
        lastCard(last) + '</section>' : '') +

      '<section class="section"><div class="card" style="background:var(--bg-soft)">' +
        '<div class="row-between"><div><b>إزاي بنشرح؟</b>' +
        '<div class="hint">القانون ← التعويض بالوحدات ← الناتج، وكل سؤال معاه شرحه خطوة بخطوة.</div></div>' +
        '<a class="btn btn-sm btn-ghost" href="#/method">التفاصيل</a></div></div></section>' +

      '<section class="section">' +
        '<div class="section-head"><h2>الوحدات</h2><a class="link" href="#/exams">الامتحانات</a></div>' +
        '<div class="grid grid-2">' + unitsHtml + '</div>' +
      '</section>' +

      '<section class="section"><div class="card card-flat" style="background:var(--bg-soft)">' +
        '<div class="row-between"><div><b>امتحان شامل</b><div class="hint">20 سؤال من كل المنهج في 30 دقيقة</div></div>' +
        '<button class="btn btn-soft btn-sm" id="goShamel">ابدأ</button></div></div></section>';
  }

  function lastCard(a) {
    var u = a.unit === 'mixed' ? null : UNIT_BY_ID[a.unit];
    return '<a class="unit-card" href="#/result/' + a.id + '" style="text-decoration:none;color:inherit">' +
      '<div class="row-between"><div><b>' + esc(a.title || (u ? u.name : 'امتحان')) + '</b>' +
      '<div class="unit-sub">' + new Date(a.at).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long' }) + ' · ' + fmtDur(a.ms) + '</div></div>' +
      '<span class="pill ' + (a.pct >= 60 ? 'pill-maths' : 'pill-physics') + '">' + a.pct + '%</span></div>' +
      '<div class="bar"><i style="width:' + a.pct + '%"></i></div>' +
      '</a>';
  }

  function unitCard(u, s) {
    var cls = u.subject === 'maths' ? 'maths' : '';
    var bar = u.subject === 'maths' ? 'teal' : '';
    return '<div class="unit-card">' +
      '<div class="unit-head">' +
        '<div class="unit-ico ' + cls + '">' + (u.subject === 'maths' ? '∑' : '⚛') + '</div>' +
        '<div><div class="unit-title">' + esc(u.name) + '</div>' +
        '<div class="unit-sub">' + (u.subject === 'maths' ? 'رياضيات' : 'فيزياء') + ' · ' + s.totalQ + ' سؤال</div></div>' +
      '</div>' +
      (u.src ? '<a class="unit-sub" style="text-decoration:none" href="' + u.src.u + '" target="_blank" rel="noopener">📺 مبني على: ' + esc(u.src.t) + '</a>' : '') +
      '<div class="bar ' + bar + '"><i style="width:' + s.mastery + '%"></i></div>' +
      '<div class="unit-foot"><span class="best">أفضل نتيجة: <b>' + s.best + '%</b></span>' +
      '<button class="btn btn-sm btn-soft" data-unit="' + u.id + '">امتحان</button></div>' +
      '</div>';
  }

  function bindHome() {
    var q = $('#goQuick'); if (q) q.onclick = function () { startUnit(UNITS[Math.floor(Math.random() * UNITS.length)].id); };
    var d = $('#goDaily'); if (d) d.onclick = startDaily;
    var r = $('#goRetry'); if (r) r.onclick = function () { startRetry(wrongIds()); };
    var sh = $('#goShamel'); if (sh) sh.onclick = startShamel;
    document.querySelectorAll('[data-unit]').forEach(function (b) {
      b.onclick = function () { startUnit(b.getAttribute('data-unit')); };
    });
  }

  function viewExams() {
    var phys = UNITS.filter(function (u) { return u.subject === 'physics'; });
    var math = UNITS.filter(function (u) { return u.subject === 'maths'; });
    function group(title, list, cls) {
      return '<div class="section-head"><h2>' + title + '</h2><span class="pill ' + cls + '">' + list.length + ' وحدة</span></div>' +
        '<div class="grid grid-2">' + list.map(function (u) { return unitCard(u, unitStats(u.id)); }).join('') + '</div>';
    }
    return '<h1>الامتحانات</h1><p class="muted">كل امتحان 10 أسئلة في 12 دقيقة، والنتيجة والشرح بيظهروا فورًا.</p>' +
      '<section class="section"><div class="card" style="background:linear-gradient(135deg,var(--primary-soft),var(--bg))">' +
        '<div class="row-between"><div><b>الامتحان الشامل</b><div class="hint">20 سؤال من الفيزياء والرياضيات · 30 دقيقة</div></div>' +
        '<button class="btn" id="shamel2">ابدأ الشامل</button></div></div></section>' +
      '<section class="section">' + group('فيزياء', phys, 'pill-physics') + '</section>' +
      '<section class="section">' + group('رياضيات', math, 'pill-maths') + '</section>';
  }
  function bindExams() {
    var s = $('#shamel2'); if (s) s.onclick = startShamel;
    document.querySelectorAll('[data-unit]').forEach(function (b) {
      b.onclick = function () { startUnit(b.getAttribute('data-unit')); };
    });
  }

  function viewExam() {
    var a = ACTIVE;
    var q = a.qs[a.idx];
    var chosen = a.answers[a.idx];
    var opts = q.o.map(function (t, i) {
      return '<button class="opt' + (chosen === i ? ' sel' : '') + '" data-opt="' + i + '">' +
        '<span class="key">' + ['أ', 'ب', 'ج', 'د'][i] + '</span><span>' + esc(t) + '</span></button>';
    }).join('');
    var answered = a.answers.filter(function (x) { return x !== null; }).length;
    var pal = a.qs.map(function (_, i) {
      var cls = 'pal-btn';
      if (a.answers[i] !== null) cls += ' done';
      if (a.flags[i]) cls += ' flag';
      if (i === a.idx) cls += ' cur';
      return '<button class="' + cls + '" data-jump="' + i + '">' + (i + 1) + '</button>';
    }).join('');

    return '<div class="exam-top">' +
        '<div class="exam-meta">' +
          '<div><b>' + esc(a.title) + '</b><div class="hint">سؤال ' + (a.idx + 1) + ' من ' + a.qs.length + ' · اتجاوب ' + answered + '</div></div>' +
          '<div class="timer" id="timer">⏱ <span id="timeLeft">--:--</span></div>' +
        '</div>' +
        '<div class="bar"><i style="width:' + Math.round((answered / a.qs.length) * 100) + '%"></i></div>' +
      '</div>' +
      '<div class="q-card">' +
        '<div class="q-num">سؤال ' + (a.idx + 1) + '</div>' +
        '<div class="q-text">' + esc(q.q) + '</div>' +
        opts +
        '<div class="exam-nav">' +
          '<button class="btn btn-ghost btn-sm" id="prev"' + (a.idx === 0 ? ' disabled' : '') + '>السابق</button>' +
          '<button class="btn btn-ghost btn-sm" id="flag">' + (a.flags[a.idx] ? 'شيل العلامة' : 'علّم للمراجعة') + '</button>' +
          '<span class="spacer"></span>' +
          (a.idx === a.qs.length - 1
            ? '<button class="btn" id="finish">سلّم الامتحان</button>'
            : '<button class="btn" id="next">التالي</button>') +
        '</div>' +
      '</div>' +
      '<div class="card card-flat" style="margin-top:12px">' +
        '<div class="hint" style="margin-bottom:6px">روابط سريعة للأسئلة</div>' +
        '<div class="palette">' + pal + '</div>' +
        '<div class="exam-nav"><button class="btn btn-danger btn-sm" id="quit">خروج من الامتحان</button><span class="spacer"></span>' +
        '<button class="btn btn-soft btn-sm" id="finish2">تسليم</button></div>' +
      '</div>';
  }

  function bindExam() {
    document.querySelectorAll('[data-opt]').forEach(function (b) {
      b.onclick = function () { answer(ACTIVE.idx, parseInt(b.getAttribute('data-opt'), 10)); beep('tap'); };
    });
    document.querySelectorAll('[data-jump]').forEach(function (b) {
      b.onclick = function () { ACTIVE.idx = parseInt(b.getAttribute('data-jump'), 10); renderExam(); };
    });
    var n = $('#next'); if (n) n.onclick = function () { ACTIVE.idx++; renderExam(); };
    var p = $('#prev'); if (p) p.onclick = function () { ACTIVE.idx--; renderExam(); };
    var f = $('#flag'); if (f) f.onclick = function () { ACTIVE.flags[ACTIVE.idx] = !ACTIVE.flags[ACTIVE.idx]; renderExam(); };
    var fin = $('#finish'); if (fin) fin.onclick = confirmSubmit;
    var fin2 = $('#finish2'); if (fin2) fin2.onclick = confirmSubmit;
    var q = $('#quit'); if (q) q.onclick = function () {
      modal('<h2>خروج من الامتحان؟</h2><p class="muted">لو خرجت مش هتتحسب المحاولة دي.</p>' +
        '<div class="modal-actions"><button class="btn btn-ghost" id="mNo">رجعني</button><button class="btn btn-danger" id="mYes">اخرج</button></div>', function (root) {
          root.querySelector('#mNo').onclick = closeModal;
          root.querySelector('#mYes').onclick = function () { clearInterval(TICK); ACTIVE = null; closeModal(); location.hash = '#/exams'; };
        });
    };
  }

  function renderExam() {
    $('#main').innerHTML = viewExam();
    bindExam();
    tick();
  }

  function confirmSubmit() {
    var left = ACTIVE.answers.filter(function (x) { return x === null; }).length;
    if (left > 0) {
      modal('<h2>لسه فيه ' + left + ' سؤال من غير إجابة</h2><p class="muted">متأكد إنك عايز تسلّم؟</p>' +
        '<div class="modal-actions"><button class="btn btn-ghost" id="mNo">أكمل</button><button class="btn" id="mYes">سلّم</button></div>', function (root) {
          root.querySelector('#mNo').onclick = closeModal;
          root.querySelector('#mYes').onclick = function () { closeModal(); submitExam(false); };
        });
    } else submitExam(false);
  }

  function startTick() {
    clearInterval(TICK);
    TICK = setInterval(tick, 1000);
    tick();
  }
  function tick() {
    if (!ACTIVE) { clearInterval(TICK); return; }
    var left = ACTIVE.endsAt - Date.now();
    var el = $('#timeLeft'), box = $('#timer');
    if (el) {
      el.textContent = fmtClock(left);
      if (box) {
        box.classList.toggle('warn', left < 180000 && left >= 60000);
        box.classList.toggle('danger', left < 60000);
      }
    }
    if (left <= 0) { clearInterval(TICK); TICK = null; toast('انتهى الوقت — تم التسليم'); submitExam(true); }
  }

  function viewResult(id) {
    var a = S.attempts.filter(function (x) { return x.id === id; })[0];
    if (!a) return '<div class="empty"><span class="em">🤔</span>النتيجة مش موجودة</div>';
    var circ = 2 * Math.PI * 52;
    var msg = a.pct >= 90 ? 'ماشاء الله! مستوى عالي 🔥' : a.pct >= 75 ? 'شغل حلو جدًا 👏' : a.pct >= 60 ? 'كويس، لسه فيه تحسين' : 'متزعلش، راجع الشرح وحاول تاني';
    var color = a.pct >= 75 ? 'var(--green)' : a.pct >= 50 ? 'var(--amber)' : 'var(--red)';
    var review = a.answers.map(function (d, i) {
      var q = qById(d.qid);
      if (!q) return '';
      var ok = d.c === q.a;
      var skipped = d.c === null;
      var tag = skipped ? '<span class="tag skip">من غير إجابة</span>' : ok ? '<span class="tag ok">صح</span>' : '<span class="tag no">غلط</span>';
      return '<div class="review-item">' +
        '<div class="row-between" style="align-items:flex-start"><div class="qt" style="font-weight:700">' + (i + 1) + '. ' + esc(q.q) + '</div>' + tag + '</div>' +
        (skipped ? '' : '<div class="ans-line">إجابتك: <b style="color:' + (ok ? 'var(--green)' : 'var(--red)') + '">' + esc(q.o[d.c]) + '</b></div>') +
        (!ok ? '<div class="ans-line">الإجابة الصحيحة: <b style="color:var(--green)">' + esc(q.o[q.a]) + '</b></div>' : '') +
        '<div class="why">' + esc(q.why) + '</div>' +
        '</div>';
    }).join('');
    var wrongList = a.answers.filter(function (d) { var q = qById(d.qid); return q && d.c !== q.a; }).map(function (d) { return d.qid; });

    return '<section class="card">' +
      '<div class="score-wrap">' +
        '<div class="score-ring">' +
          '<svg width="118" height="118" viewBox="0 0 118 118">' +
            '<circle class="bg" cx="59" cy="59" r="52"></circle>' +
            '<circle class="fg" cx="59" cy="59" r="52" stroke="' + color + '" stroke-dasharray="' + circ.toFixed(1) + '" stroke-dashoffset="' + (circ * (1 - a.pct / 100)).toFixed(1) + '"></circle>' +
          '</svg>' +
          '<div class="val"><div><b>' + a.pct + '%</b><span>النتيجة</span></div></div>' +
        '</div>' +
        '<div style="flex:1;min-width:180px">' +
          '<h1 style="font-size:1.15rem">' + esc(a.title) + '</h1>' +
          '<p style="margin:0 0 6px;color:var(--ink-2)">' + msg + '</p>' +
          '<p class="hint" style="margin:0 0 8px">الشرح على أسلوب: القانون ← التعويض بالوحدات ← الناتج</p>' +
          '<div class="row wrap" style="gap:6px">' +
            '<span class="pill pill-maths">صح ' + a.correct + '</span>' +
            '<span class="pill" style="background:var(--red-soft);color:var(--red)">غلط ' + a.wrong + '</span>' +
            (a.skipped ? '<span class="pill">متروك ' + a.skipped + '</span>' : '') +
            '<span class="pill">⏱ ' + fmtDur(a.ms) + '</span>' +
            '<span class="pill">+' + a.points + ' نقطة</span>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="exam-nav">' +
        (wrongList.length ? '<button class="btn" id="retryWrong">راجع أخطاءك (' + wrongList.length + ')</button>' : '') +
        '<button class="btn btn-ghost" id="againSame">امتحان تاني</button>' +
        '<a class="btn btn-ghost" href="#/progress">تقدمي</a>' +
      '</div>' +
    '</section>' +
    '<section class="section"><div class="section-head"><h2>المراجعة</h2><span class="hint">' + a.total + ' سؤال</span></div>' + review + '</section>';
  }

  function bindResult(id) {
    var a = S.attempts.filter(function (x) { return x.id === id; })[0];
    if (!a) return;
    var rw = $('#retryWrong');
    if (rw) rw.onclick = function () {
      var ids = a.answers.filter(function (d) { var q = qById(d.qid); return q && d.c !== q.a; }).map(function (d) { return d.qid; });
      startRetry(ids);
    };
    var ag = $('#againSame');
    if (ag) ag.onclick = function () {
      if (a.unit === 'mixed') startShamel(); else startUnit(a.unit);
    };
  }

  function viewMethod() {
    var ph = TEACHERS.physics, ma = TEACHERS.maths;
    function links(list) {
      return list.map(function (l) {
        return '<a class="pill pill-physics" style="text-decoration:none" href="' + l.u + '" target="_blank" rel="noopener">' + esc(l.t) + '</a>';
      }).join(' ');
    }
    return '<h1>إزاي بنشرح</h1>' +
      '<p class="muted">الأسئلة مكتوبة من عندنا — مش منقولة من كتاب ولا مذكرة ولا فيديو مدفوع — ومكتوبة على أسلوب شرح المدرسين اللي بتتابعهم.</p>' +
      '<section class="section"><div class="card">' +
        '<h3>فيزياء</h3><p class="muted">' + esc(ph.name) + '</p><div class="row wrap">' + links(ph.links) + '</div>' +
        '<div class="why" style="margin-top:12px">طريقة الشرح: نكتب القانون الرمزي الأول، بعدها التعويض بالوحدات، بعدها الناتج بالوحدة الصح، وفي الآخر ملاحظة سريعة على الحركة اللي بتتكرر في الامتحان.</div>' +
      '</div></section>' +
      '<section class="section"><div class="card">' +
        '<h3>رياضيات</h3><p class="muted">' + esc(ma.name) + '</p>' +
        '<div class="why" style="margin-top:12px">طريقة الشرح: نبدأ بالقاعدة أو المتطابقة، نشتغل خطوة خطوة من غير طفرة، ونوضح ليه اخترنا الخطوة دي، وبعدها الناتج النهائي.</div>' +
      '</div></section>' +
      '<section class="section"><div class="card card-flat" style="background:var(--bg-soft)">' +
        '<b>ليه كده؟</b><div class="hint">عشان السؤال يبقى زي اللي في الحصة والامتحان: نفس ترتيب الخطوات ونفس اللغة، بس بمحتوى خاص بالمنصة.</div>' +
      '</div></section>';
  }

  function viewProgress() {
    var st = streakInfo(), ov = overall();
    var units = UNITS.map(function (u) { var s = unitStats(u.id); return { u: u, s: s }; });
    var weak = units.filter(function (x) { return x.s.attempts > 0 && x.s.best < 60; });
    var rows = units.map(function (x) {
      return '<tr><td>' + esc(x.u.short) + '</td><td>' + (x.s.attempts || '—') + '</td>' +
        '<td><b>' + (x.s.attempts ? x.s.best + '%' : '—') + '</b></td></tr>';
    }).join('');

    var days = [];
    for (var i = 27; i >= 0; i--) {
      var d = new Date(); d.setDate(d.getDate() - i);
      var n = S.days[dayKey(d)] || 0;
      var lvl = n === 0 ? '' : n < 5 ? 'l1' : n < 12 ? 'l2' : n < 20 ? 'l3' : 'l4';
      days.push('<i class="' + lvl + '" title="' + dayKey(d) + ' · ' + n + ' سؤال"></i>');
    }

    var last10 = S.attempts.slice(0, 10).reverse();
    var spark = last10.map(function (a) {
      return '<div style="height:' + Math.max(6, a.pct) + '%" title="' + a.pct + '%"><span>' + a.pct + '</span></div>';
    }).join('') || '<p class="hint">لسه مفيش محاولات</p>';

    var hist = S.attempts.slice(0, 8).map(function (a) {
      return '<tr><td><a href="#/result/' + a.id + '">' + esc(a.title) + '</a></td>' +
        '<td>' + new Date(a.at).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' }) + '</td>' +
        '<td><b>' + a.pct + '%</b></td></tr>';
    }).join('');

    var badges = [
      { em: '🔥', t: 'ستريك 3 أيام', on: st.best >= 3, d: 'ذاكر 3 أيام ورا بعض' },
      { em: '⚡', t: 'ستريك أسبوع', on: st.best >= 7, d: '7 أيام متواصلة' },
      { em: '🎯', t: '10 امتحانات', on: ov.attempts >= 10, d: 'خلّص 10 امتحانات' },
      { em: '💯', t: 'نتيجة كاملة', on: S.attempts.some(function (a) { return a.pct === 100; }), d: '100% في امتحان' },
      { em: '🧠', t: '100 سؤال', on: ov.questions >= 100, d: 'جاوب 100 سؤال' },
      { em: '🚀', t: 'المستوى 5', on: level() >= 5, d: 'اجمع 1200 نقطة' }
    ].map(function (b) {
      return '<div class="badge' + (b.on ? '' : ' locked') + '"><span class="em">' + b.em + '</span><b>' + b.t + '</b><small>' + b.d + '</small></div>';
    }).join('');

    return '<h1>تقدمي</h1>' +
      '<section class="section"><div class="grid grid-3">' +
        '<div class="stat"><span>ستريك حالي</span><b>' + st.current + ' 🔥</b></div>' +
        '<div class="stat"><span>أطول ستريك</span><b>' + st.best + '</b></div>' +
        '<div class="stat"><span>امتحانات</span><b>' + ov.attempts + '</b></div>' +
        '<div class="stat"><span>متوسط</span><b>' + ov.avg + '%</b></div>' +
        '<div class="stat"><span>أسئلة</span><b>' + ov.questions + '</b></div>' +
        '<div class="stat"><span>نقاط</span><b>' + S.points + '</b></div>' +
      '</div></section>' +

      (weak.length ? '<section class="section"><div class="card" style="border-color:var(--amber);background:var(--amber-soft)">' +
        '<b>وحدات محتاجة شغل</b><div class="hint">أفضل نتيجة أقل من 60%: ' + weak.map(function (x) { return esc(x.u.short); }).join(' · ') + '</div>' +
        '<button class="btn btn-sm" style="margin-top:8px" id="weakGo">امتحن أضعف وحدة</button></div></section>' : '') +

      '<section class="section"><div class="section-head"><h2>آخر 28 يوم</h2><span class="hint">كل مربع = يوم</span></div>' +
        '<div class="card"><div class="heat">' + days.join('') + '</div></div></section>' +

      '<section class="section"><div class="section-head"><h2>مستوى الدرجات</h2><span class="hint">آخر 10 امتحانات</span></div>' +
        '<div class="card"><div class="spark">' + spark + '</div><div style="height:22px"></div></div></section>' +

      '<section class="section"><div class="section-head"><h2>الوحدات</h2></div>' +
        '<div class="card"><table class="hist"><thead><tr><th>الوحدة</th><th>محاولات</th><th>أفضل</th></tr></thead><tbody>' + rows + '</tbody></table></div></section>' +

      '<section class="section"><div class="section-head"><h2>سجل الامتحانات</h2></div>' +
        '<div class="card">' + (hist ? '<table class="hist"><thead><tr><th>الامتحان</th><th>التاريخ</th><th>النتيجة</th></tr></thead><tbody>' + hist + '</tbody></table>' : '<p class="hint">لسه مفيش امتحانات</p>') + '</div></section>' +

      '<section class="section"><div class="section-head"><h2>الأوسمة</h2></div><div class="badge-grid">' + badges + '</div></section>';
  }

  function bindProgress() {
    var w = $('#weakGo');
    if (w) w.onclick = function () {
      var units = UNITS.map(function (u) { return { u: u, s: unitStats(u.id) }; })
        .filter(function (x) { return x.s.best < 60; })
        .sort(function (a, b) { return a.s.best - b.s.best; });
      if (units.length) startUnit(units[0].u.id);
    };
  }

  function viewBank(unitId) {
    var sel = unitId || UNITS[0].id;
    var u = UNIT_BY_ID[sel] || UNITS[0];
    var list = unitQuestions(u.id);
    var tabs = UNITS.map(function (x) {
      return '<a class="pill ' + (x.id === u.id ? (x.subject === 'maths' ? 'pill-maths' : 'pill-physics') : '') + '" href="#/bank/' + x.id + '" style="margin:0 0 6px 6px;text-decoration:none">' + esc(x.short) + '</a>';
    }).join('');
    var items = list.map(function (q, i) {
      var mine = S.wrong[q.id];
      return '<div class="bank-q">' +
        '<div class="qt">' + (i + 1) + '. ' + esc(q.q) + (mine ? ' <span class="tag no" style="font-size:.68rem">غلطتها ' + mine.n + ' مرة</span>' : '') + '</div>' +
        '<ol style="margin:0;padding-inline-start:1.2em;font-size:.9rem;color:var(--ink-2)">' +
          q.o.map(function (t, j) { return '<li' + (j === q.a ? ' style="font-weight:700;color:var(--green)"' : '') + '>' + esc(t) + '</li>'; }).join('') +
        '</ol>' +
        '<button class="btn btn-sm btn-ghost" data-rev="' + q.id + '" style="margin-top:8px">الشرح</button>' +
        '<div class="reveal" id="rev-' + q.id + '"><div class="why">' + esc(q.why) + '</div></div>' +
      '</div>';
    }).join('');

    return '<h1>بنك الأسئلة</h1><p class="muted">' + BANK.length + ' سؤال بالشرح — ذاكر أو راجع اللي غلطت فيه.</p>' +
      '<section class="section">' + tabs + '</section>' +
      '<section class="section"><div class="card">' +
        (u.src ? '<div class="hint" style="margin-bottom:4px">📺 مبني على <a href="' + u.src.u + '" target="_blank" rel="noopener">' + esc(u.src.t) + '</a></div>' : '') +
        '<div class="row-between" style="margin-bottom:6px"><b>' + esc(u.name) + '</b>' +
        '<button class="btn btn-sm btn-soft" data-unit="' + u.id + '">امتحان</button></div>' +
        items +
      '</div></section>';
  }

  function bindBank() {
    document.querySelectorAll('[data-rev]').forEach(function (b) {
      b.onclick = function () {
        var el = document.getElementById('rev-' + b.getAttribute('data-rev'));
        el.classList.toggle('show');
      };
    });
    document.querySelectorAll('[data-unit]').forEach(function (b) {
      b.onclick = function () { startUnit(b.getAttribute('data-unit')); };
    });
  }

  /* ---------- settings ---------- */
  function openSettings() {
    var name = esc(S.profile.name || '');
    modal('<h2>الإعدادات</h2>' +
      '<label class="field">اسمك<input type="text" id="stName" value="' + name + '" placeholder="اسمك اللي يظهرلك"></label>' +
      '<label class="field">شعبتك<select id="stTrack">' +
        '<option value="science"' + (S.profile.track === 'science' ? ' selected' : '') + '>علمي علوم</option>' +
        '<option value="math"' + (S.profile.track === 'math' ? ' selected' : '') + '>علمي رياضة</option>' +
        '<option value="other"' + (S.profile.track === 'other' ? ' selected' : '') + '>أدبي / تاني</option>' +
      '</select></label>' +
      '<div class="switch"><div><b>الوضع الليلي</b><div class="hint">مريح للعين بالليل</div></div>' +
        '<input type="checkbox" id="stDark"' + (S.settings.theme === 'dark' ? ' checked' : '') + '></div>' +
      '<div class="switch"><div><b>صوت الإجابات</b><div class="hint">تنبيه خفيف مع كل إجابة</div></div>' +
        '<input type="checkbox" id="stSound"' + (S.settings.sound ? ' checked' : '') + '></div>' +
      '<div class="modal-actions"><button class="btn btn-ghost" id="stReset">تصفير التقدم</button><button class="btn" id="stSave">حفظ</button></div>', function (root) {
      root.querySelector('#stSave').onclick = function () {
        S.profile.name = root.querySelector('#stName').value.trim();
        S.profile.track = root.querySelector('#stTrack').value;
        S.profile.onboarded = true;
        S.settings.theme = root.querySelector('#stDark').checked ? 'dark' : 'light';
        S.settings.sound = root.querySelector('#stSound').checked;
        save(); closeModal(); updateHeader(); render(); toast('تم الحفظ');
      };
      root.querySelector('#stReset').onclick = function () {
        modal('<h2>تصفير كل التقدم؟</h2><p class="muted">هتخسر النقاط والنتائج والستريك. مش ممكن الرجوع بعد كده.</p>' +
          '<div class="modal-actions"><button class="btn btn-ghost" id="rNo">إلغاء</button><button class="btn btn-danger" id="rYes">امسح</button></div>', function (r2) {
            r2.querySelector('#rNo').onclick = closeModal;
            r2.querySelector('#rYes').onclick = function () {
              var name = S.profile.name, track = S.profile.track, settings = S.settings;
              S = clone(DEFAULTS);
              S.profile.name = name; S.profile.track = track; S.profile.onboarded = true; S.settings = settings;
              save(); closeModal(); updateHeader(); render(); toast('تم التصفير');
            };
          });
      };
    });
  }

  function onboard() {
    modal('<div class="onboard"><h2>أهلاً بيك في Senior 2027</h2>' +
      '<p class="muted">اكتب اسمك (اختياري) واختار شعبتك، ونبدأ. كل حاجة بتتحفظ على جهازك.</p>' +
      '<label class="field">اسمك<input type="text" id="obName" placeholder="مثال: أحمد"></label>' +
      '<label class="field">شعبتك<select id="obTrack">' +
        '<option value="science">علمي علوم</option><option value="math">علمي رياضة</option><option value="other">أدبي / تاني</option>' +
      '</select></label>' +
      '<div class="modal-actions"><button class="btn btn-ghost" id="obSkip">تخطي</button><button class="btn" id="obGo">يلا نبدأ</button></div></div>', function (root) {
      root.querySelector('#obGo').onclick = function () {
        S.profile.name = root.querySelector('#obName').value.trim();
        S.profile.track = root.querySelector('#obTrack').value;
        S.profile.onboarded = true;
        S.profile.createdAt = Date.now();
        save(); closeModal(); render();
      };
      root.querySelector('#obSkip').onclick = function () {
        S.profile.onboarded = true; save(); closeModal(); render();
      };
    });
  }

  /* ---------- boot ---------- */
  function boot() {
    document.documentElement.setAttribute('data-theme', S.settings.theme === 'dark' ? 'dark' : 'light');
    document.getElementById('btnSettings').onclick = openSettings;
    document.getElementById('chipStreak').onclick = function () { location.hash = '#/progress'; };
    document.getElementById('chipPoints').onclick = function () { location.hash = '#/progress'; };
    window.addEventListener('hashchange', render);
    render();
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('sw.js').catch(function () {});
      });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();

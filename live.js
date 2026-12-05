// Senior 2027 — exams that live in the database (server-scored, server-badged)
(function () {
  var CFG = window.S27CFG || {};
  function h() {
    return { apikey: CFG.key, Authorization: 'Bearer ' + CFG.key, 'Content-Type': 'application/json' };
  }
  function rpc(name, body) {
    return fetch(CFG.url + '/rest/v1/rpc/' + name, {
      method: 'POST', headers: h(), body: JSON.stringify(body || {})
    }).then(function (r) {
      if (!r.ok) return r.text().then(function (t) { throw new Error(t || ('HTTP ' + r.status)); });
      return r.json();
    });
  }
  function list() {
    return fetch(CFG.url + '/rest/v1/exams?select=id,title,subject,minutes&status=eq.published&order=created_at.desc&limit=50', { headers: h() })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function dev() {
    var k = 's27.dev';
    var v = localStorage.getItem(k);
    if (!v) { v = Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem(k, v); }
    return v;
  }
  function studentName() {
    try { var s = JSON.parse(localStorage.getItem('senior2027.v1') || '{}'); return (s.profile && s.profile.name) || ''; } catch (e) { return ''; }
  }

  function renderList(main) {
    main.innerHTML = '<section class="card"><h2>امتحانات المنصة</h2><p class="muted">بنجيب الامتحانات…</p></section>';
    list().then(function (rows) {
      if (!rows.length) {
        main.innerHTML = '<section class="card"><h2>امتحانات المنصة</h2><p class="muted">مفيش امتحانات منشورة لسه. أول ما الأدمن ينشر امتحان هيظهر هنا.</p></section>';
        return;
      }
      main.innerHTML = '<section class="card"><h2>امتحانات المنصة</h2>' +
        rows.map(function (e) {
          return '<a class="unit" href="#/live/' + esc(e.id) + '" style="display:block;text-decoration:none;margin-bottom:10px">' +
            '<strong>' + esc(e.title) + '</strong><p class="muted" style="margin:4px 0 0">' +
            esc(e.subject) + ' · ' + e.minutes + ' دقيقة</p></a>';
        }).join('') + '</section>';
    }).catch(function () {
      main.innerHTML = '<section class="card"><h2>امتحانات المنصة</h2><p class="muted">مش قادر أوصل للسيرفر دلوقتي. جرّب تاني بعد شوية.</p></section>';
    });
  }

  function renderExam(main, id) {
    main.innerHTML = '<section class="card"><p class="muted">بنجهز الامتحان…</p></section>';
    var name = studentName() || 'طالب';
    rpc('start_attempt', { p_exam: id, p_name: name, p_device: dev() }).then(function (ex) {
      if (!ex) throw new Error('not found');
      var answers = {};
      var left = Math.max(1, ex.m || 12) * 60;
      var tick = null, done = false;
      main.innerHTML = '<section class="card"><h2>' + esc(ex.t) + '</h2>' +
        '<p class="muted">' + esc(ex.s) + ' · ' + ex.q.length + ' سؤال · ' + ex.m + ' دقيقة</p>' +
        '<p id="lvclock" style="font-weight:800">' + fmt(left) + '</p>' +
        '<div id="lvqs"></div>' +
        '<button class="btn primary" id="lvsub" style="width:100%;margin-top:10px">سلّم الامتحان</button>' +
        '<div id="lvout"></div></section>';
      function fmt(s) { var m = Math.floor(s / 60), r = s % 60; return m + ':' + ('0' + r).slice(-2); }
      document.getElementById('lvqs').innerHTML = ex.q.map(function (q) {
        return '<div class="card" style="box-shadow:none;border:1px solid rgba(0,0,0,.08);margin-bottom:10px">' +
          '<p class="q-text" style="font-weight:700">' + (q.i + 1) + '. ' + esc(q.q) + '</p>' +
          q.o.map(function (o, j) {
            return '<label class="adm-opt"><input type="radio" name="lq' + q.i + '" data-i="' + q.i + '" data-j="' + j + '"><span>' + esc(o) + '</span></label>';
          }).join('') + '</div>';
      }).join('');
      document.getElementById('lvqs').addEventListener('click', function (ev) {
        var inp = ev.target.closest('input[type=radio]');
        if (!inp) return;
        answers[inp.getAttribute('data-i')] = parseInt(inp.getAttribute('data-j'), 10);
      });
      tick = setInterval(function () {
        left -= 1;
        var c = document.getElementById('lvclock');
        if (c) c.textContent = fmt(Math.max(0, left));
        if (left <= 0) { clearInterval(tick); submit(); }
      }, 1000);
      function submit() {
        if (done) return; done = true; clearInterval(tick);
        var out = document.getElementById('lvout');
        out.innerHTML = '<p class="muted">بنصحّح…</p>';
        rpc('submit_attempt', { p_attempt: ex.attempt, p_answers: answers }).then(function (r) {
          if (r.error) { out.innerHTML = '<p class="muted">مشكلة في التسليم: ' + esc(r.error) + '</p>'; return; }
          var badge = r.badge ? '<div style="text-align:center;background:#6D28D9;color:#fff;border-radius:18px;padding:18px;margin-top:12px">' +
              '<p style="margin:0;font-size:.85rem;opacity:.85">وسام الامتحان</p>' +
              '<p style="margin:6px 0 0;font-size:1.8rem;font-weight:800;color:#fff">' + esc(r.badge) + '</p>' +
              '<p style="margin:4px 0 0;color:#fff">' + r.pct + '%</p></div>' : '';
          out.innerHTML = badge +
            '<div class="card" style="margin-top:12px"><h3 style="margin-top:0">نتيجتك: ' + r.score + ' من ' + r.total + '</h3>' +
            (r.review || []).map(function (q) {
              return '<div style="border-top:1px solid rgba(0,0,0,.08);padding:8px 0">' +
                '<p style="margin:0 0 4px"><b>' + (q.i + 1) + '.</b> ' + (q.ok ? '✓' : '✗') + '</p>' +
                (q.why ? '<p class="muted" style="margin:0">' + esc(q.why) + '</p>' : '') + '</div>';
            }).join('') + '</div>';
        }).catch(function () {
          out.innerHTML = '<p class="muted">التسليم مشي وحش. جرّب تاني.</p>';
        });
      }
      document.getElementById('lvsub').onclick = submit;
    }).catch(function () {
      main.innerHTML = '<section class="card"><h2>الامتحان مش موجود</h2><p class="muted">يمكن اتشال أو اللينك غلط.</p><p><a class="btn" href="#/live">كل الامتحانات</a></p></section>';
    });
  }

  window.S27Live = { list: list, renderList: renderList, renderExam: renderExam, rpc: rpc };
})();

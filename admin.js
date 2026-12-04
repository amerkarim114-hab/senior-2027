/* Senior 2027 — لوحة التحكم وامتحانات المشاركة (بدون سيرفر) */
(function () {
  'use strict';

  var KEY = 's27.admin.v1';
  var DRAFT = 's27.draft.v1';
  var enc = new TextEncoder();
  var dec = new TextDecoder();

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function hex(buf) {
    return Array.prototype.map.call(new Uint8Array(buf), function (b) {
      return ('0' + b.toString(16)).slice(-2);
    }).join('');
  }
  function b64url(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function unb64url(str) {
    str = str.replace(/-/g, '+').replace(/_/g, '/');
    while (str.length % 4) str += '=';
    var bin = atob(str);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function pack(obj) {
    var bytes = enc.encode(JSON.stringify(obj));
    if (window.CompressionStream) {
      return new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw')))
        .arrayBuffer()
        .then(function (buf) { return 'z' + b64url(new Uint8Array(buf)); })
        .catch(function () { return 'p' + b64url(bytes); });
    }
    return Promise.resolve('p' + b64url(bytes));
  }
  function unpack(str) {
    var kind = str.charAt(0);
    var bytes;
    try { bytes = unb64url(str.slice(1)); }
    catch (e) { return Promise.reject(new Error('badpayload')); }
    if (kind === 'z') {
      if (!window.DecompressionStream) return Promise.reject(new Error('decompress'));
      return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')))
        .arrayBuffer()
        .then(function (buf) { return JSON.parse(dec.decode(buf)); });
    }
    return Promise.resolve(JSON.parse(dec.decode(bytes)));
  }

  function getGate() {
    try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { return null; }
  }
  function derive(pass, salt) {
    if (!(window.crypto && crypto.subtle)) return Promise.reject(new Error('nosubtle'));
    return crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveBits'])
      .then(function (k) {
        return crypto.subtle.deriveBits({ name: 'PBKDF2', salt: unb64url(salt), iterations: 150000, hash: 'SHA-256' }, k, 256);
      })
      .then(hex);
  }
  function setPass(pass) {
    var salt = b64url(crypto.getRandomValues(new Uint8Array(16)));
    return derive(pass, salt).then(function (h) {
      localStorage.setItem(KEY, JSON.stringify({ salt: salt, hash: h }));
    });
  }
  function checkPass(pass) {
    var g = getGate();
    if (!g) return Promise.resolve(false);
    return derive(pass, g.salt).then(function (h) { return h === g.hash; });
  }

  function emptyExam() { return { t: '', s: 'فيزياء', m: 12, q: [] }; }
  function loadDraft() {
    try {
      var d = JSON.parse(localStorage.getItem(DRAFT) || 'null');
      if (d && Array.isArray(d.q)) return d;
    } catch (e) {}
    return emptyExam();
  }
  function saveDraft(d) {
    try { localStorage.setItem(DRAFT, JSON.stringify(d)); } catch (e) {}
  }

  function renderAdmin(main) {
    if (!getGate()) return renderSetup(main);
    if (sessionStorage.getItem('s27.admin.ok') === '1') return renderEditor(main);
    renderLock(main);
  }

  function renderSetup(main) {
    main.innerHTML =
      '<section class="card">' +
      '<h2>لوحة التحكم — أول مرة</h2>' +
      '<p class="muted">اختار كلمة سر للوحة التحكم. الكلمة بتتحفظ على الجهاز ده بس (مش بتتبعت لأي حد)، ومفيش استرجاع لو نسيتها غير إنك تصفّرها وتعمل واحدة جديدة.</p>' +
      '<label class="adm-field"><span>كلمة السر</span><input type="password" id="p1" autocomplete="new-password" placeholder="8 حروف على الأقل"></label>' +
      '<label class="adm-field"><span>تأكيد كلمة السر</span><input type="password" id="p2" autocomplete="new-password"></label>' +
      '<p id="msg" class="muted"></p>' +
      '<div class="adm-actions"><button class="btn primary" id="go">حفظ وفتح اللوحة</button></div>' +
      '</section>';
    $('#go').onclick = function () {
      var a = $('#p1').value, b = $('#p2').value, msg = $('#msg');
      if (a.length < 8) { msg.textContent = 'خليها 8 حروف على الأقل.'; return; }
      if (a !== b) { msg.textContent = 'الكلمتين مش زي بعض.'; return; }
      msg.textContent = 'بيتحفظ…';
      setPass(a).then(function () {
        sessionStorage.setItem('s27.admin.ok', '1');
        renderEditor(main);
      }).catch(function () {
        msg.textContent = 'المتصفح مش بيدعم الحماية هنا. افتح الموقع على https.';
      });
    };
  }

  function renderLock(main) {
    main.innerHTML =
      '<section class="card">' +
      '<h2>لوحة التحكم</h2>' +
      '<p class="muted">ادخل كلمة السر اللي عملتها على الجهاز ده.</p>' +
      '<label class="adm-field"><span>كلمة السر</span><input type="password" id="p" autocomplete="current-password"></label>' +
      '<p id="msg" class="muted"></p>' +
      '<div class="adm-actions"><button class="btn primary" id="go">دخول</button></div>' +
      '<p class="muted" style="margin-top:14px">نسيتها؟ <a href="#" id="reset">امسح الحماية وابدأ من جديد</a> (الجهاز ده بس).</p>' +
      '</section>';
    $('#go').onclick = function () {
      $('#msg').textContent = 'بنتحقق…';
      checkPass($('#p').value).then(function (ok) {
        if (!ok) { $('#msg').textContent = 'كلمة السر غلط.'; return; }
        sessionStorage.setItem('s27.admin.ok', '1');
        renderEditor(main);
      });
    };
    $('#reset').onclick = function (ev) {
      ev.preventDefault();
      if (!confirm('تمسح حماية لوحة التحكم على الجهاز ده؟')) return;
      localStorage.removeItem(KEY);
      sessionStorage.removeItem('s27.admin.ok');
      renderSetup(main);
    };
  }

  function renderEditor(main) {
    var exam = loadDraft();
    main.innerHTML =
      '<section class="card">' +
      '<div class="adm-head">' +
      '<h2 style="margin:0">امتحان جديد</h2>' +
      '<button class="btn" id="lock">قفل</button></div>' +
      '<label class="adm-field"><span>عنوان الامتحان</span><input id="et" placeholder="مثال: مراجعة الفصل الأول" value="' + esc(exam.t) + '"></label>' +
      '<div class="adm-row">' +
      '<label class="adm-field"><span>المادة</span><select id="es"><option' + (exam.s === 'فيزياء' ? ' selected' : '') + '>فيزياء</option><option' + (exam.s === 'رياضيات' ? ' selected' : '') + '>رياضيات</option><option' + (exam.s !== 'فيزياء' && exam.s !== 'رياضيات' ? ' selected' : '') + '>عام</option></select></label>' +
      '<label class="adm-field"><span>المدة (دقايق)</span><input id="em" type="number" min="1" max="180" value="' + (exam.m || 12) + '"></label>' +
      '</div>' +
      '<div id="qlist"></div>' +
      '<button class="btn" id="addq" style="margin:6px 0 14px">+ ضيف سؤال</button>' +
      '<div class="adm-actions">' +
      '<button class="btn primary" id="mk">اعمل رابط الامتحان</button>' +
      '<button class="btn" id="pr">ابعت للموافقة</button>' +
      '<button class="btn" id="prev">تجربة الامتحان</button>' +
      '<button class="btn" id="clr">امسح الكل</button>' +
      '</div>' +
      '<div id="out"></div>' +
      '</section>' +
      '<section class="card"><h3>تثبيت الموقع كتطبيق</h3><div id="installBox" class="adm-note">لو المتصفح بيدعم التثبيت هيظهر هنا زرار «ثبّت التطبيق». على الآيفون: زرار المشاركة ثم «إضافة إلى الشاشة الرئيسية».</div></section>';

    function collect() {
      exam.t = $('#et').value.trim();
      exam.s = $('#es').value;
      exam.m = Math.max(1, Math.min(180, parseInt($('#em').value, 10) || 12));
      saveDraft(exam);
      return exam;
    }
    $('#et').oninput = collect;
    $('#es').onchange = collect;
    $('#em').oninput = collect;
    $('#lock').onclick = function () { sessionStorage.removeItem('s27.admin.ok'); renderLock(main); };
    $('#addq').onclick = function () { exam.q.push({ q: '', o: ['', '', '', ''], a: 0, why: '' }); collect(); drawQs(); };
    $('#clr').onclick = function () {
      if (!confirm('تمسح كل الأسئلة؟')) return;
      exam.q = []; collect(); drawQs();
    };
    $('#mk').onclick = function () { makeLink(collect()); };
    $('#pr').onclick = function () { makeProposal(collect()); };
    $('#prev').onclick = function () {
      var e = collect();
      if (!e.q.length) { alert('ضيف سؤال واحد على الأقل.'); return; }
      showExam(main, e, true);
    };

    function drawQs() {
      var box = $('#qlist');
      box.innerHTML = exam.q.map(function (q, i) {
        return '<div class="adm-q">' +
          '<div class="adm-q-head"><b>سؤال ' + (i + 1) + '</b>' +
          '<button class="btn" data-del="' + i + '">حذف</button></div>' +
          '<label class="adm-field"><span>نص السؤال</span><textarea data-q="' + i + '" rows="2">' + esc(q.q) + '</textarea></label>' +
          q.o.map(function (o, j) {
            return '<div class="adm-opt">' +
              '<input type="radio" name="a' + i + '" data-a="' + i + '" data-j="' + j + '"' + (q.a === j ? ' checked' : '') + ' title="الإجابة الصح">' +
              '<input type="text" data-o="' + i + '" data-j="' + j + '" value="' + esc(o) + '" placeholder="اختيار ' + (j + 1) + '">' +
              '</div>';
          }).join('') +
          '<label class="adm-field"><span>الشرح</span><textarea data-w="' + i + '" rows="2">' + esc(q.why) + '</textarea></label>' +
          '</div>';
      }).join('') || '<p class="muted">مفيش أسئلة لسه. اضغط «+ ضيف سؤال».</p>';

      box.querySelectorAll('[data-q]').forEach(function (el) {
        el.oninput = function () { exam.q[+el.dataset.q].q = el.value; saveDraft(exam); };
      });
      box.querySelectorAll('[data-o]').forEach(function (el) {
        el.oninput = function () { exam.q[+el.dataset.o].o[+el.dataset.j] = el.value; saveDraft(exam); };
      });
      box.querySelectorAll('[data-w]').forEach(function (el) {
        el.oninput = function () { exam.q[+el.dataset.w].why = el.value; saveDraft(exam); };
      });
      box.querySelectorAll('[data-a]').forEach(function (el) {
        el.onchange = function () { exam.q[+el.dataset.a].a = +el.dataset.j; saveDraft(exam); };
      });
      box.querySelectorAll('[data-del]').forEach(function (el) {
        el.onclick = function () { exam.q.splice(+el.dataset.del, 1); collect(); drawQs(); };
      });
    }
    drawQs();
    bindInstall();
  }

  function makeLink(exam) {
    var out = $('#out');
    if (!exam.q.length) { alert('ضيف سؤال واحد على الأقل.'); return; }
    if (!exam.t) { alert('اكتب عنوان للامتحان.'); return; }
    out.innerHTML = '<p class="muted">بنجهز الرابط…</p>';
    pack(exam).then(function (payload) {
      var url = location.origin + location.pathname + '#/x/' + payload;
      var wa = 'https://wa.me/?text=' + encodeURIComponent(exam.t + '\n' + url);
      out.innerHTML =
        '<div class="card" style="box-shadow:none;border:1px solid rgba(0,0,0,.08)">' +
        '<h3 style="margin-top:0">الرابط جاهز</h3>' +
        '<p class="muted">' + exam.q.length + ' سؤال · ' + exam.m + ' دقيقة · طول الرابط ' + url.length + ' حرف</p>' +
        '<textarea id="lnk" class="adm-link" rows="3" readonly>' + esc(url) + '</textarea>' +
        '<div class="adm-actions">' +
        '<button class="btn primary" id="cp">انسخ الرابط</button>' +
        '<a class="btn" href="' + wa + '" target="_blank" rel="noopener">ابعته على واتساب</a>' +
        '</div>' +
        (url.length > 1800 ? '<p class="muted" style="margin-top:10px">الرابط طويل شوية؛ لو اتقطع في واتساب قلّل الشرح أو عدد الأسئلة.</p>' : '') +
        '</div>';
      $('#cp').onclick = function () {
        var ta = $('#lnk');
        ta.select();
        if (navigator.clipboard) navigator.clipboard.writeText(url).then(function () { $('#cp').textContent = 'اتنسخ ✓'; });
        else document.execCommand('copy');
      };
    }).catch(function () {
      out.innerHTML = '<p class="muted">حصلت مشكلة في تجهيز الرابط. جرّب تقلّل عدد الأسئلة.</p>';
    });
  }

  function makeProposal(exam) {
    var out = $('#out');
    if (!exam.q.length) { alert('ضيف سؤال واحد على الأقل.'); return; }
    if (!exam.t) { alert('اكتب عنوان للامتحان.'); return; }
    out.innerHTML = '<p class="muted">بنجهز رابط المقترح…</p>';
    pack({ r: 1, at: Date.now(), e: exam }).then(function (payload) {
      var url = location.origin + location.pathname + '#/r/' + payload;
      var wa = 'https://wa.me/?text=' + encodeURIComponent('مقترح امتحان على Senior 2027 — محتاج موافقتك قبل ما ينزل:\n' + exam.t + '\n' + url);
      out.innerHTML =
        '<div class="card" style="box-shadow:none;border:1px solid rgba(0,0,0,.08)">' +
        '<h3 style="margin-top:0">رابط المقترح جاهز</h3>' +
        '<p class="muted">' + exam.q.length + ' سؤال · ' + exam.m + ' دقيقة · مايتنشرش غير لما التاني يوافق.</p>' +
        '<textarea id="lnk" class="adm-link" rows="3" readonly>' + esc(url) + '</textarea>' +
        '<div class="adm-actions">' +
        '<button class="btn primary" id="cp">انسخ الرابط</button>' +
        '<a class="btn" href="' + wa + '" target="_blank" rel="noopener">ابعته على واتساب</a>' +
        '</div>' +
        '<p class="adm-note" style="margin-top:10px">اللي يفتح الرابط يشوف الامتحان كله بالإجابات والشرح، ويوافق أو يرفض. الموافقة بتطلع رابط الامتحان النهائي اللي يتبعت للطلاب.</p>' +
        '</div>';
      $('#cp').onclick = function () {
        var ta = $('#lnk');
        ta.select();
        if (navigator.clipboard) navigator.clipboard.writeText(url).then(function () { $('#cp').textContent = 'اتنسخ ✓'; });
        else document.execCommand('copy');
      };
    }).catch(function () {
      out.innerHTML = '<p class="muted">حصلت مشكلة في تجهيز المقترح.</p>';
    });
  }

  function renderReview(main, payload) {
    main.innerHTML = '<section class="card"><p class="muted">بنجهز المقترح…</p></section>';
    unpack(payload).then(function (obj) {
      if (!obj || !obj.r || !obj.e || !Array.isArray(obj.e.q) || !obj.e.q.length) throw new Error('bad');
      var exam = obj.e;
      var when = obj.at ? new Date(obj.at).toLocaleString('ar-EG') : '';
      var rows = exam.q.map(function (q, i) {
        return '<div class="card" style="box-shadow:none;border:1px solid rgba(0,0,0,.08);margin-bottom:10px">' +
          '<p class="q-text" style="font-weight:700;margin-bottom:6px">' + (i + 1) + '. ' + esc(q.q) + '</p>' +
          q.o.map(function (o, j) {
            var right = (j === q.a);
            return '<p class="adm-opt" style="margin:4px 0' + (right ? ';font-weight:800' : '') + '">' +
              (right ? '✓ ' : '• ') + esc(o) + '</p>';
          }).join('') +
          (q.why ? '<p class="adm-note" style="margin-top:6px">الشرح: ' + esc(q.why) + '</p>' : '') +
          '</div>';
      }).join('');
      main.innerHTML =
        '<section class="card">' +
        '<h2>مقترح امتحان — محتاج موافقة</h2>' +
        '<p class="muted">' + esc(exam.t || '') + ' · ' + esc(exam.s || '') + ' · ' + exam.q.length + ' سؤال · ' + (exam.m || 12) + ' دقيقة' + (when ? ' · اتعمل ' + esc(when) : '') + '</p>' +
        '<p class="muted">راجع الأسئلة والإجابات (المظللة بـ ✓) قبل ما توافق.</p>' +
        '<div id="rvqs">' + rows + '</div>' +
        '<div class="adm-actions">' +
        '<button class="btn primary" id="ok">موافقة</button>' +
        '<button class="btn" id="no">رفض</button>' +
        '</div>' +
        '<div id="rvout"></div>' +
        '</section>';
      $('#no').onclick = function () {
        $('#rvout').innerHTML = '<p class="muted" style="margin-top:12px">اترفض. بلّغ التاني إنه يعدّل ويبعت تاني.</p>';
      };
      $('#ok').onclick = function () {
        $('#rvout').innerHTML = '<p class="muted" style="margin-top:12px">بنجهز الرابط…</p>';
        pack(exam).then(function (p2) {
          var url = location.origin + location.pathname + '#/x/' + p2;
          var wa = 'https://wa.me/?text=' + encodeURIComponent(exam.t + '\n' + url);
          $('#rvout').innerHTML =
            '<div class="card" style="box-shadow:none;border:1px solid rgba(0,0,0,.08);margin-top:12px">' +
            '<h3 style="margin-top:0">اتوافق عليه</h3>' +
            '<p class="muted">ده رابط الامتحان النهائي اللي يتبعت للطلاب.</p>' +
            '<textarea id="lnk2" class="adm-link" rows="3" readonly>' + esc(url) + '</textarea>' +
            '<div class="adm-actions">' +
            '<button class="btn primary" id="cp2">انسخ الرابط</button>' +
            '<a class="btn" href="' + wa + '" target="_blank" rel="noopener">ابعته على واتساب</a>' +
            '</div>' +
            '<p class="adm-note" style="margin-top:10px">ملاحظة: الموافقة بتطلع الرابط بس. عشان الامتحان يظهر جوه الموقع لكل الطلاب، لازم مخزن مشترك، وده لسه محتاج قرار.</p>' +
            '</div>';
          $('#cp2').onclick = function () {
            var ta = $('#lnk2');
            ta.select();
            if (navigator.clipboard) navigator.clipboard.writeText(url).then(function () { $('#cp2').textContent = 'اتنسخ ✓'; });
            else document.execCommand('copy');
          };
        });
      };
    }).catch(function () {
      main.innerHTML = '<section class="card"><h2>الرابط مش مظبوط</h2><p class="muted">يمكن الرابط اتقطع وقت الإرسال. اطلب من صاحبه يبعته تاني.</p><p><a class="btn" href="#/">الرئيسية</a></p></section>';
    });
  }

  function renderShared(main, payload) {
    main.innerHTML = '<section class="card"><p class="muted">بنجهز الامتحان…</p></section>';
    unpack(payload).then(function (exam) {
      if (!exam || !Array.isArray(exam.q) || !exam.q.length) throw new Error('empty');
      showExam(main, exam, false);
    }).catch(function () {
      main.innerHTML = '<section class="card"><h2>الرابط مش مظبوط</h2><p class="muted">يمكن الرابط اتقطع وقت الإرسال. اطلب من صاحب الامتحان يبعته تاني، أو افتحه من متصفح تاني.</p><p><a class="btn" href="#/">الرئيسية</a></p></section>';
    });
  }

  function showExam(main, exam, preview) {
    var total = exam.q.length;
    var mins = Math.max(1, exam.m || 12);
    var started = Date.now();
    var left = mins * 60;
    var tick = null;
    var answers = new Array(total).fill(-1);
    var submitted = false;

    main.innerHTML =
      '<section class="card">' +
      '<h2>' + esc(exam.t || 'امتحان') + '</h2>' +
      '<p class="muted">' + esc(exam.s || '') + ' · ' + total + ' سؤال · ' + mins + ' دقيقة' + (preview ? ' · معاينة' : '') + '</p>' +
      '<p id="clock" style="font-weight:800;font-size:1.1rem">' + fmt(left) + '</p>' +
      '<div id="qs"></div>' +
      '<button class="btn primary" id="sub" style="width:100%;margin-top:10px">سلّم الامتحان</button>' +
      '</section>';

    function fmt(s) {
      var m = Math.floor(s / 60), r = s % 60;
      return m + ':' + ('0' + r).slice(-2);
    }
    function draw() {
      $('#qs').innerHTML = exam.q.map(function (q, i) {
        return '<div class="card" style="box-shadow:none;border:1px solid rgba(0,0,0,.08);margin-bottom:10px">' +
          '<p class="q-text" style="font-weight:700">' + (i + 1) + '. ' + esc(q.q) + '</p>' +
          q.o.map(function (o, j) {
            return '<label class="adm-opt">' +
              '<input type="radio" name="sq' + i + '" data-i="' + i + '" data-j="' + j + '"' + (answers[i] === j ? ' checked' : '') + '>' +
              '<span>' + esc(o) + '</span></label>';
          }).join('') +
          '</div>';
      }).join('');
      $('#qs').querySelectorAll('[data-i]').forEach(function (el) {
        el.onchange = function () { answers[+el.dataset.i] = +el.dataset.j; };
      });
    }
    function submit() {
      if (submitted) return;
      submitted = true;
      clearInterval(tick);
      var right = 0;
      exam.q.forEach(function (q, i) { if (answers[i] === q.a) right++; });
      var pct = Math.round(right / total * 100);
      var used = Math.min(mins * 60, Math.round((Date.now() - started) / 1000));
      $('#clock').textContent = 'خلصت';
      $('#sub').style.display = 'none';
      $('#qs').innerHTML =
        '<div class="card" style="box-shadow:none;border:1px solid rgba(0,0,0,.08)">' +
        '<h3 style="margin-top:0">نتيجتك: ' + right + ' من ' + total + ' (' + pct + '%)</h3>' +
        '<p class="muted">الوقت المستخدم: ' + fmt(used) + '</p></div>' +
        exam.q.map(function (q, i) {
          return '<div class="card" style="box-shadow:none;border:1px solid rgba(0,0,0,.08);margin-top:10px">' +
            '<p style="font-weight:700">' + (i + 1) + '. ' + esc(q.q) + '</p>' +
            q.o.map(function (o, j) {
              var style = j === q.a ? 'color:#0a7d3f;font-weight:700' : (j === answers[i] ? 'color:#b3261e' : '');
              return '<div style="' + style + '">' + esc(o) + (j === q.a ? ' ✓' : (j === answers[i] ? ' ✗' : '')) + '</div>';
            }).join('') +
            (q.why ? '<p class="muted" style="margin-top:8px">' + esc(q.why) + '</p>' : '') +
            '</div>';
        }).join('');
      window.scrollTo(0, 0);
    }
    draw();
    tick = setInterval(function () {
      left--;
      if (left <= 0) { submit(); return; }
      var c = $('#clock');
      if (c) c.textContent = fmt(left);
    }, 1000);
    $('#sub').onclick = submit;
  }

  var deferred = null;
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferred = e;
    var box = document.getElementById('installBox');
    if (box) drawInstall(box);
  });
  function bindInstall() {
    var box = document.getElementById('installBox');
    if (box) drawInstall(box);
  }
  function drawInstall(box) {
    if (!deferred) return;
    box.innerHTML = '<button class="btn primary" id="inst">ثبّت التطبيق</button>';
    document.getElementById('inst').onclick = function () {
      deferred.prompt();
      deferred = null;
      box.textContent = 'تم. لو مظهرش، اعمله من قائمة المتصفح «تثبيت التطبيق».';
    };
  }

  window.S27Admin = { renderAdmin: renderAdmin, renderShared: renderShared, renderReview: renderReview, pack: pack, unpack: unpack };
})();

/* Small extras for this template. Plain JavaScript, no libraries. */
(function () {
  var d = document, hdr = d.querySelector('.hdr'), burger = d.querySelector('.burger');
  if (burger) burger.addEventListener('click', function () { var o = hdr.classList.toggle('nav-open'); burger.setAttribute('aria-expanded', o); });
  d.querySelectorAll('.menu a').forEach(function (a) { a.addEventListener('click', function () { hdr && hdr.classList.remove('nav-open'); burger && burger.setAttribute('aria-expanded', 'false'); }); });
  function onScroll() { if (hdr) hdr.classList.toggle('scrolled', window.scrollY > 8); } onScroll(); window.addEventListener('scroll', onScroll, { passive: true });
  /* tabs: <div data-tabs> with buttons [data-tab=x] and panels [data-panel=x] */
  d.querySelectorAll('[data-tabs]').forEach(function (g) {
    var bs = g.querySelectorAll('[data-tab]'), sel = g.getAttribute('data-tabs'), scope = (sel && d.querySelector(sel)) || d;
    bs.forEach(function (b) { b.addEventListener('click', function () { bs.forEach(function (x) { x.setAttribute('aria-selected', x === b); });
      scope.querySelectorAll('[data-panel]').forEach(function (p) { p.hidden = p.getAttribute('data-panel') !== b.getAttribute('data-tab'); }); }); });
  });
  /* price toggle: buttons [data-period=m|y], prices [data-m][data-y] */
  d.querySelectorAll('[data-periods]').forEach(function (g) {
    g.querySelectorAll('[data-period]').forEach(function (b) { b.addEventListener('click', function () { var p = b.getAttribute('data-period');
      g.querySelectorAll('[data-period]').forEach(function (x) { x.setAttribute('aria-selected', x === b); });
      d.querySelectorAll('[data-m]').forEach(function (el) { el.textContent = el.getAttribute('data-' + p); }); }); });
  });
  /* countdown: <div data-countdown="2027-05-14T09:00:00"> with [data-u=d|h|m|s] */
  d.querySelectorAll('[data-countdown]').forEach(function (el) {
    var t = new Date(el.getAttribute('data-countdown')).getTime();
    function tick() { var s = Math.max(0, Math.floor((t - Date.now()) / 1000)), v = { d: Math.floor(s / 86400), h: Math.floor(s % 86400 / 3600), m: Math.floor(s % 3600 / 60), s: s % 60 };
      el.querySelectorAll('[data-u]').forEach(function (u) { var k = u.getAttribute('data-u'); u.textContent = k === 'd' ? v[k] : String(v[k]).padStart(2, '0'); }); }
    tick(); setInterval(tick, 1000);
  });
  /* demo forms: show a thank-you line instead of sending (connect your own form service) */
  d.querySelectorAll('form[data-demo]').forEach(function (f) { f.addEventListener('submit', function (e) { e.preventDefault(); var m = f.querySelector('[data-done]'); if (m) { m.hidden = false; m.focus && m.focus(); } }); });
  /* reveal on scroll */
  var rv = d.querySelectorAll('.rv');
  if ('IntersectionObserver' in window) { var io = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }); }, { rootMargin: '0px 0px -8% 0px' }); rv.forEach(function (el) { io.observe(el); }); }
  else rv.forEach(function (el) { el.classList.add('in'); });
  d.querySelectorAll('[data-year]').forEach(function (el) { el.textContent = new Date().getFullYear(); });
  /* ---- handy extras (only run when the page uses them) ---- */
  var RMx = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  function toast(msg) { var t = d.querySelector('.uw-toast'); if (!t) { t = d.createElement('div'); t.className = 'uw-toast'; t.setAttribute('role', 'status'); d.body.appendChild(t); }
    t.textContent = msg; t.classList.add('on'); clearTimeout(t._h); t._h = setTimeout(function () { t.classList.remove('on'); }, 2200); }
  function save(name, type, txt) { var a = d.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: type })); a.download = name; d.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 800); }
  function A(el, k) { return el.getAttribute('data-' + k) || ''; }
  /* copy: <button data-copy="hello@example.com"> */
  d.querySelectorAll('[data-copy]').forEach(function (b) { b.addEventListener('click', function () { var v = A(b, 'copy');
    if (navigator.clipboard) navigator.clipboard.writeText(v).then(function () { toast('Copied: ' + v); }, function () { toast(v); }); else toast(v); }); });
  /* add to calendar: <button data-ics data-title="" data-start="2027-05-14T18:00" data-end="2027-05-14T22:00" data-where="" data-details=""> */
  d.querySelectorAll('[data-ics]').forEach(function (b) { b.addEventListener('click', function () { var f = function (s) { return s.replace(/[-:]/g, '').slice(0, 13) + '00'; }, e = function (s) { return s.replace(/([,;\\])/g, '\\$1'); };
    save((A(b, 'title') || 'event').replace(/[^a-z0-9]+/gi, '-').toLowerCase() + '.ics', 'text/calendar', ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Ultimate Web Templates//EN', 'BEGIN:VEVENT', 'UID:' + Date.now() + '@site', 'DTSTAMP:' + new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z',
      'DTSTART:' + f(A(b, 'start')), 'DTEND:' + f(A(b, 'end') || A(b, 'start')), 'SUMMARY:' + e(A(b, 'title')), 'LOCATION:' + e(A(b, 'where')), 'DESCRIPTION:' + e(A(b, 'details')), 'END:VEVENT', 'END:VCALENDAR'].join('\r\n'));
    toast('Saved to your calendar file'); }); });
  /* save contact: <button data-vcard data-name="" data-org="" data-role="" data-tel="" data-email="" data-url="" data-adr=""> */
  d.querySelectorAll('[data-vcard]').forEach(function (b) { b.addEventListener('click', function () { var n = A(b, 'name');
    save(n.replace(/[^a-z0-9]+/gi, '-').toLowerCase() + '.vcf', 'text/vcard', ['BEGIN:VCARD', 'VERSION:3.0', 'FN:' + n, 'N:' + n.split(' ').slice(-1)[0] + ';' + n.split(' ').slice(0, -1).join(' ') + ';;;', 'ORG:' + A(b, 'org'), 'TITLE:' + A(b, 'role'), 'TEL;TYPE=CELL:' + A(b, 'tel'), 'EMAIL:' + A(b, 'email'), 'URL:' + A(b, 'url'), 'ADR;TYPE=WORK:;;' + A(b, 'adr') + ';;;;', 'END:VCARD'].join('\r\n'));
    toast('Contact card downloaded'); }); });
  /* share: <button data-share> */
  d.querySelectorAll('[data-share]').forEach(function (b) { b.addEventListener('click', function () { var u = location.href;
    if (navigator.share) navigator.share({ title: d.title, url: u }).catch(function () {}); else if (navigator.clipboard) navigator.clipboard.writeText(u).then(function () { toast('Link copied'); }); }); });
  d.querySelectorAll('[data-print]').forEach(function (b) { b.addEventListener('click', function () { window.print(); }); });
  /* confetti: <button data-confetti> or <form data-confetti> */
  function confetti(x, y) { if (RMx) return; var c = d.createElement('canvas'), g = c.getContext('2d'), P = [], C = ['#f43f5e', '#f59e0b', '#10b981', '#3b82f6', '#a855f7', '#ec4899'], k = 0;
    c.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:998'; c.width = innerWidth; c.height = innerHeight; d.body.appendChild(c);
    for (var i = 0; i < 140; i++) { var a = Math.random() * 6.28, v = 3 + Math.random() * 8; P.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 5, r: 4 + Math.random() * 5, c: C[i % 6], s: Math.random() * 6 }); }
    (function f() { g.clearRect(0, 0, c.width, c.height); P.forEach(function (p) { p.vy += .25; p.x += p.vx; p.y += p.vy; p.s += .2; g.save(); g.translate(p.x, p.y); g.rotate(p.s); g.fillStyle = p.c; g.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2); g.restore(); }); if (++k < 120) requestAnimationFrame(f); else c.remove(); })(); }
  d.querySelectorAll('button[data-confetti],a[data-confetti]').forEach(function (b) { b.addEventListener('click', function () { var r = b.getBoundingClientRect(); confetti(r.left + r.width / 2, r.top); }); });
  d.querySelectorAll('form[data-confetti]').forEach(function (f) { f.addEventListener('submit', function () { var b = f.querySelector('button'), r = (b || f).getBoundingClientRect(); confetti(r.left + r.width / 2, r.top); }); });
  window.toast = toast; window.uwConfetti = function () { confetti(innerWidth / 2, innerHeight / 3); };
  /* open now: <span data-hours="1-5 09:00-17:00, 6 10:00-14:00"> days 0 Sunday to 6 Saturday */
  d.querySelectorAll('[data-hours]').forEach(function (el) { var now = new Date(), day = now.getDay(), m = now.getHours() * 60 + now.getMinutes(), open = false;
    A(el, 'hours').split(',').forEach(function (part) { var p = part.trim().split(' '), ds = p[0].split('-'), lo = +ds[0], hi = +(ds[1] || ds[0]), t = (p[1] || '').split('-');
      if (t.length === 2 && day >= lo && day <= hi) { var a = t[0].split(':'), z = t[1].split(':'), s = +a[0] * 60 + +a[1], e = +z[0] * 60 + +z[1]; if (m >= s && m < e) open = true; } });
    el.textContent = open ? (A(el, 'open-text') || 'Open now') : (A(el, 'closed-text') || 'Closed now'); el.classList.add(open ? 'is-open' : 'is-closed'); });
})();

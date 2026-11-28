// Landing page motion: reveal on scroll, count-up numbers, white-label switcher
(function () {
  'use strict';
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function countUp(el) {
    var to = parseInt(el.getAttribute('data-to'), 10) || 0;
    if (reduce || to === 0) { el.textContent = String(to); return; }
    var start = null, dur = 1200;
    function step(t) {
      if (!start) start = t;
      var p = Math.min(1, (t - start) / dur);
      el.textContent = String(Math.round(to * (1 - Math.pow(1 - p, 3))));
      if (p < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  document.addEventListener('DOMContentLoaded', function () {
    var items = document.querySelectorAll('.reveal');
    if (!('IntersectionObserver' in window) || reduce) {
      items.forEach(function (el) { el.classList.add('in'); });
      document.querySelectorAll('.count').forEach(countUp);
    } else {
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (e) {
          if (!e.isIntersecting) return;
          e.target.classList.add('in');
          e.target.querySelectorAll('.count').forEach(countUp);
          io.unobserve(e.target);
        });
      }, { threshold: 0.18, rootMargin: '0px 0px -40px 0px' });
      items.forEach(function (el) { io.observe(el); });
    }

    // White-label switcher: click a swatch or let it rotate
    var wl = document.querySelector('[data-wl]');
    if (wl) {
      var sws = wl.querySelectorAll('.sw');
      var name = wl.querySelector('[data-wl-name]');
      var term = wl.querySelector('[data-wl-term]');
      var idx = 0, timer = null;
      var apply = function (i) {
        idx = i;
        sws.forEach(function (s, k) { s.classList.toggle('on', k === i); });
        var s = sws[i];
        wl.style.setProperty('--c', s.getAttribute('data-c'));
        name.textContent = s.getAttribute('data-n');
        term.textContent = s.getAttribute('data-t');
        wl.classList.remove('flash');
        void wl.offsetWidth;
        wl.classList.add('flash');
      };
      var start = function () {
        if (reduce) return;
        stop();
        timer = setInterval(function () { apply((idx + 1) % sws.length); }, 2800);
      };
      var stop = function () { if (timer) clearInterval(timer); timer = null; };
      sws.forEach(function (s, i) {
        s.addEventListener('click', function () { apply(i); start(); });
      });
      wl.addEventListener('mouseenter', stop);
      wl.addEventListener('mouseleave', start);
      start();
    }
  });
})();

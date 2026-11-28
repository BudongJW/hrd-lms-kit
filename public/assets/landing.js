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

    // White-label showcase: tabs switch the LMS screen. The progress line on the active tab
    // is a CSS animation; when it ends the next institution is shown. Hover or scrolling away pauses it.
    var wl = document.querySelector('[data-wl]');
    if (wl) {
      var tabs = wl.querySelectorAll('.wl-tab');
      var screens = wl.querySelectorAll('.wl-screen');
      var domain = wl.querySelector('[data-wl-domain]');
      var idx = 0;
      var show = function (i) {
        idx = i;
        tabs.forEach(function (t, k) {
          t.classList.toggle('on', k === i);
          t.setAttribute('aria-selected', k === i ? 'true' : 'false');
        });
        screens.forEach(function (s, k) {
          s.classList.toggle('on', k === i);
          s.setAttribute('aria-hidden', k === i ? 'false' : 'true');
        });
        if (domain) domain.textContent = tabs[i].getAttribute('data-domain');
      };
      tabs.forEach(function (t, i) {
        t.addEventListener('click', function () { if (i !== idx) show(i); });
      });
      wl.addEventListener('animationend', function (e) {
        if (e.animationName === 'wlprog') show((idx + 1) % tabs.length);
      });
      wl.addEventListener('mouseenter', function () { wl.classList.add('hold'); });
      wl.addEventListener('mouseleave', function () { wl.classList.remove('hold'); });
      // Keyboard users: pause while focus is inside; anyone can stop it for good (WCAG 2.2.2)
      wl.addEventListener('focusin', function () { wl.classList.add('hold'); });
      wl.addEventListener('focusout', function (e) { if (!wl.contains(e.relatedTarget)) wl.classList.remove('hold'); });
      var pause = wl.querySelector('[data-wl-pause]');
      if (pause) pause.addEventListener('click', function () {
        var stop = !wl.classList.contains('stop');
        wl.classList.toggle('stop', stop);
        pause.setAttribute('aria-pressed', stop ? 'true' : 'false');
        pause.textContent = stop ? '자동 전환 다시 시작' : '자동 전환 멈춤';
      });
      if ('IntersectionObserver' in window) {
        new IntersectionObserver(function (entries) {
          entries.forEach(function (e) { wl.classList.toggle('away', !e.isIntersecting); });
        }, { threshold: 0.25 }).observe(wl);
      }
    }
  });
})();

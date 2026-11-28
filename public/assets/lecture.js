// Video lecture player. Collects the ranges actually played and sends them every 15 s.
// The server decides what counts (real elapsed time, playback rate, hidden tab, active session);
// this script keeps the viewer from skipping ahead or speeding up and shows the server's result.
(function () {
  'use strict';
  var root = document.getElementById('lecture');
  if (!root) return;
  var id = root.getAttribute('data-id');
  var type = root.getAttribute('data-type');
  // YouTube terms do not allow blocking player functions, so seeking and speed are only reported there
  var control = type === 'file';
  var maxRate = parseFloat(root.getAttribute('data-rate')) || 1;
  var countHidden = root.getAttribute('data-hidden') === '1';
  var fill = document.getElementById('lecture-fill');
  var pctEl = document.getElementById('lecture-pct');
  var msg = document.getElementById('lecture-msg');
  var BEAT_MS = 15000;

  var session = null;
  var allowedMax = 0; // furthest second the viewer may seek to
  var rangeStart = null; // start of the range being played now
  var lastTime = 0;
  var pending = []; // ranges not yet accepted by the server
  var rateSeen = 1;
  var hiddenSeen = false;
  var sending = false;
  var stopped = false;
  var player; // adapter: time(), rate(), setRate(r), seek(t), playing(), pause()

  function say(text) { if (msg) msg.textContent = text ? ' ' + text : ''; }
  function show(p) {
    if (typeof p.pct === 'number') { fill.style.width = p.pct + '%'; pctEl.textContent = p.pct + '%'; }
    if (typeof p.max === 'number') allowedMax = Math.max(allowedMax, p.max);
    if (p.done) say(p.status === '지각' ? '지각 인정 이수' : '이수 완료');
    else if (p.reason === 'window') say('출석 인정 기간이 아니어서 진도 미반영');
    else if (p.reason === 'rate') say('배속 재생 구간 진도 미인정');
    else if (p.reason === 'hidden') say('창 이탈 구간 진도 미인정');
    else if (p.reason === 'daily') say('1일 인정 시간(8시간) 초과');
  }

  function post(path, body) {
    return fetch('/me/lectures/' + id + '/' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(body || {}),
      keepalive: path === 'beat',
    }).then(function (r) {
      if (r.status === 409) {
        stopped = true;
        if (player) player.pause();
        say('다른 창 또는 기기에서 재생 중이어서 이 화면의 진도 기록 중지. 새로고침 후 다시 재생 가능');
        return null;
      }
      return r.ok ? r.json() : null;
    });
  }

  function closeRange(end) {
    if (rangeStart !== null && end > rangeStart) pending.push([Math.floor(rangeStart), Math.floor(end)]);
    rangeStart = null;
  }

  function send() {
    if (stopped || !session || sending || !pending.length) return;
    sending = true;
    var batch = pending.slice(0, 50);
    post('beat', { s: session, ranges: batch, rate: rateSeen, hidden: hiddenSeen || document.hidden })
      .then(function (p) {
        if (p && !p.deferred) {
          pending = pending.slice(batch.length);
          rateSeen = player ? player.rate() : 1;
          hiddenSeen = false;
        }
        if (p) show(p);
      })
      .catch(function () {})
      .then(function () { sending = false; });
  }

  function flush() {
    if (!player) return;
    var t = player.time();
    closeRange(t);
    if (player.playing()) rangeStart = t;
    send();
  }

  // About once a second
  function tick() {
    if (!player || stopped) return;
    var t = player.time();
    if (player.playing()) {
      var jump = t - lastTime;
      if (rangeStart !== null && (jump > 2.5 || jump < -1)) {
        // A seek: keep what was played before it, then start a new range
        closeRange(lastTime);
        if (control && t > allowedMax + 2) { player.seek(allowedMax); t = allowedMax; say('아직 시청하지 않은 구간으로 이동 불가'); }
      }
      if (rangeStart === null) rangeStart = t;
      allowedMax = Math.max(allowedMax, Math.floor(t));
    }
    var r = player.rate();
    if (r > maxRate + 0.01) {
      if (control) player.setRate(1);
      say(maxRate > 1 ? maxRate + '배속까지 진도 인정' : '배속 재생 진도 미인정');
    }
    rateSeen = Math.max(rateSeen, r);
    lastTime = t;
  }

  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) return;
    hiddenSeen = true;
    if (!countHidden && player && player.playing()) { flush(); player.pause(); say('다른 창으로 이동하여 일시정지'); }
  });
  window.addEventListener('pagehide', flush);

  function begin() {
    post('start').then(function (p) {
      if (!p) return;
      session = p.s;
      show(p);
      if (p.pos && player && p.pos <= allowedMax) { player.seek(p.pos); lastTime = p.pos; }
      setInterval(tick, 1000);
      setInterval(flush, BEAT_MS);
    });
  }

  if (type === 'file') {
    var v = document.getElementById('lecture-video');
    player = {
      time: function () { return v.currentTime || 0; },
      rate: function () { return v.playbackRate || 1; },
      setRate: function (r) { v.playbackRate = r; },
      seek: function (t) { v.currentTime = t; },
      playing: function () { return !v.paused && !v.ended; },
      pause: function () { v.pause(); },
    };
    v.addEventListener('seeking', function () {
      if (v.currentTime > allowedMax + 2) { v.currentTime = allowedMax; say('아직 시청하지 않은 구간으로 이동 불가'); }
    });
    v.addEventListener('ratechange', function () { if (v.playbackRate > maxRate + 0.01) v.playbackRate = 1; });
    v.addEventListener('pause', flush);
    v.addEventListener('ended', flush);
    v.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    begin();
  } else {
    var yt = null;
    var ready = false;
    player = {
      time: function () { return ready ? yt.getCurrentTime() : 0; },
      rate: function () { return ready ? yt.getPlaybackRate() : 1; },
      setRate: function (r) { if (ready) yt.setPlaybackRate(r); },
      seek: function (t) { if (ready) yt.seekTo(t, true); },
      playing: function () { return ready && yt.getPlayerState() === 1; },
      pause: function () { if (ready) yt.pauseVideo(); },
    };
    var create = function () {
      yt = new YT.Player('lecture-yt', {
        videoId: root.getAttribute('data-src'),
        host: 'https://www.youtube-nocookie.com',
        playerVars: { rel: 0, playsinline: 1, disablekb: 1 },
        events: {
          onReady: function () { ready = true; begin(); },
          onStateChange: function (e) { if (e.data === 2 || e.data === 0) flush(); },
        },
      });
    };
    if (window.YT && window.YT.Player) create();
    else window.onYouTubeIframeAPIReady = create;
  }
})();

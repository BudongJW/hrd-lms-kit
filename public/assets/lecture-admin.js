// Lecture form: reads the length of a video file so staff do not have to type it
(function () {
  'use strict';
  document.addEventListener('click', function (e) {
    var btn = e.target.closest && e.target.closest('[data-duration-detect]');
    if (!btn) return;
    var form = btn.closest('form');
    var src = form.querySelector('[data-duration-source]');
    var out = form.querySelector('[data-duration-target]');
    var type = form.querySelector('select[name="source_type"]');
    if (type && type.value !== 'file') { alert('YouTube 영상은 재생 시간을 직접 입력 바람'); return; }
    if (!src.value) { alert('영상 주소를 먼저 입력 바람'); return; }
    var v = document.createElement('video');
    v.preload = 'metadata';
    v.muted = true;
    btn.disabled = true;
    var done = function () { btn.disabled = false; v.removeAttribute('src'); v.load(); };
    v.onloadedmetadata = function () {
      var s = Math.round(v.duration);
      if (isFinite(s) && s > 0) {
        var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
        out.value = (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(r).padStart(2, '0');
      } else alert('재생 시간을 읽을 수 없음. 직접 입력 바람');
      done();
    };
    v.onerror = function () { alert('영상을 불러올 수 없음. 주소와 공개 설정 확인 바람'); done(); };
    v.src = src.value;
  });
})();

// HRD LMS Kit UI helpers (no framework)
(function () {
  'use strict';

  document.addEventListener('DOMContentLoaded', function () {
    // Submit on change
    document.querySelectorAll('[data-autosubmit]').forEach(function (el) {
      el.addEventListener('change', function () {
        if (el.form) el.form.submit();
      });
    });

    // Confirm hard-to-undo actions
    document.querySelectorAll('form[data-confirm]').forEach(function (f) {
      f.addEventListener('submit', function (e) {
        if (!window.confirm(f.getAttribute('data-confirm'))) e.preventDefault();
      });
    });

    // File size check before upload, so a large phone photo gets a clear message instead of a failed request
    document.querySelectorAll('input[type=file][data-max]').forEach(function (inp) {
      inp.addEventListener('change', function () {
        var max = Number(inp.getAttribute('data-max')) || 0;
        var f = inp.files && inp.files[0];
        if (f && max && f.size > max) {
          window.alert('파일 용량 초과: ' + (f.size / 1048576).toFixed(1) + 'MB. 최대 ' + Math.round(max / 1048576) + 'MB까지 제출 가능');
          inp.value = '';
        }
      });
    });

    // Mobile menu
    document.querySelectorAll('[data-toggle]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var t = document.getElementById(btn.getAttribute('data-toggle'));
        if (t) t.classList.toggle('open');
      });
    });

    // Print
    document.querySelectorAll('[data-print]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        window.print();
      });
    });

    // Fill empty selects (daily attendance)
    document.querySelectorAll('[data-fill-select]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var group = btn.getAttribute('data-fill-select');
        var value = btn.getAttribute('data-fill-value');
        var n = 0;
        document.querySelectorAll('select[data-fill="' + group + '"]').forEach(function (s) {
          if (s.value === '') {
            s.value = value;
            n++;
          }
        });
        btn.textContent = n + '명 채움 (저장 필요)';
      });
    });

    // White-label live preview
    var form = document.getElementById('brand-form');
    var pv = document.getElementById('brand-preview');
    if (form && pv) {
      var root = document.documentElement;
      var ink = function (hex) {
        var r = parseInt(hex.substr(1, 2), 16), g = parseInt(hex.substr(3, 2), 16), b = parseInt(hex.substr(5, 2), 16);
        return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.6 ? '#111827' : '#ffffff';
      };
      form.querySelectorAll('[data-preview]').forEach(function (el) {
        el.addEventListener('input', function () {
          var key = el.getAttribute('data-preview');
          if (key === 'primary') {
            root.style.setProperty('--brand', el.value);
            root.style.setProperty('--brand-ink', ink(el.value));
          } else if (key === 'accent') {
            root.style.setProperty('--accent', el.value);
            root.style.setProperty('--accent-ink', ink(el.value));
          } else if (key === 'org') {
            pv.querySelectorAll('[data-pv="org"]').forEach(function (n) { n.textContent = el.value; });
          } else if (key === 'short') {
            pv.querySelectorAll('[data-pv="short"]').forEach(function (n) { n.textContent = el.value.slice(0, 2); });
          }
        });
      });
    }
  });
})();

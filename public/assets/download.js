// Install package builder: keeps the summary card in step with the form
(function () {
  'use strict';
  document.addEventListener('DOMContentLoaded', function () {
    var form = document.getElementById('dl-form');
    if (!form) return;
    var data = {};
    try { data = JSON.parse(document.getElementById('dl-data').textContent || '{}'); } catch (e) { data = {}; }
    var tiers = data.tiers || [];
    var mods = Array.prototype.slice.call(form.querySelectorAll('[data-mod]'));
    var hidden = form.querySelector('input[name="modules"]');
    var files = form.querySelector('[data-files]');

    function value(name) {
      var el = form.querySelector('input[name="' + name + '"]:checked');
      return el ? el.value : '';
    }

    // Checking a feature also checks what it needs; unchecking one unchecks what depends on it
    mods.forEach(function (box) {
      box.addEventListener('change', function () {
        var key = box.getAttribute('data-mod');
        if (box.checked) {
          (box.getAttribute('data-requires') || '').split(',').forEach(function (dep) {
            var d = form.querySelector('[data-mod="' + dep + '"]');
            if (d && !d.checked) { d.checked = true; d.dispatchEvent(new Event('change')); }
          });
        } else {
          mods.forEach(function (other) {
            if (other.checked && (other.getAttribute('data-requires') || '').split(',').indexOf(key) >= 0) {
              other.checked = false; other.dispatchEvent(new Event('change'));
            }
          });
        }
        sync();
      });
    });

    function sync() {
      var target = value('target') || 'docker';
      var custom = form.querySelector('input[name="custom"]');
      hidden.value = mods.filter(function (m) { return m.checked; }).map(function (m) { return m.getAttribute('data-mod'); }).join(',');

      form.querySelectorAll('[data-for]').forEach(function (el) {
        var show = el.getAttribute('data-for').split(' ').indexOf(target) >= 0;
        el.hidden = !show;
        el.querySelectorAll('input').forEach(function (i) { i.disabled = !show; });
      });

      var tier = tiers.filter(function (t) { return t.key === value('scale'); })[0] || tiers[0];
      var cf = target === 'cloudflare';
      if (tier) {
        ['cpu', 'ram', 'disk', 'note'].forEach(function (k) {
          var el = form.querySelector('[data-spec="' + k + '"]');
          if (el) el.textContent = cf ? (k === 'note' ? '' : '필요 없음') : tier[k];
        });
      }
      var cfNote = form.querySelector('[data-cloudflare]');
      if (cfNote) cfNote.hidden = !cf;

      var list = target === 'windows' ? ['README.txt', '.env', 'install.ps1']
        : cf ? ['README.txt', 'wrangler.jsonc', 'deploy-cloudflare.sh']
        : ['README.txt', 'install.sh', '.env', 'docker-compose.yml', 'Caddyfile'].concat(custom && custom.checked ? ['Dockerfile'] : []);
      files.innerHTML = '';
      list.forEach(function (f) { var li = document.createElement('li'); li.textContent = f; files.appendChild(li); });
    }

    form.addEventListener('change', sync);
    sync();

    document.querySelectorAll('[data-copy]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var text = btn.getAttribute('data-copy');
        var done = function () { btn.textContent = '복사됨'; setTimeout(function () { btn.textContent = '복사'; }, 1600); };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, function () {});
      });
    });
  });
})();

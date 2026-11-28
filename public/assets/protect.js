// Screen protection (module "protect"): blocks the context menu, text drag and selection,
// image dragging, and the usual keyboard shortcuts for developer tools, view-source and save.
// Form fields stay fully usable. This deters casual copying only: the browser menu,
// view-source: URLs and network tools still work, and the source code is public on GitHub.
(function () {
  'use strict';
  var editable = function (el) {
    if (!el || el.nodeType !== 1) return false;
    var tag = el.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable || !!(el.closest && el.closest('input, textarea, select, [contenteditable="true"], [data-allow-copy]'));
  };

  var css = document.createElement('style');
  css.textContent =
    'html.protect body{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}' +
    'html.protect input,html.protect textarea,html.protect select,html.protect [contenteditable="true"],html.protect [data-allow-copy]{-webkit-user-select:text;user-select:text}' +
    'html.protect img{-webkit-user-drag:none;user-drag:none}';
  document.head.appendChild(css);
  document.documentElement.classList.add('protect');

  var stop = function (e) {
    if (editable(e.target)) return;
    e.preventDefault();
  };
  document.addEventListener('contextmenu', stop, true);
  document.addEventListener('selectstart', stop, true);
  document.addEventListener('dragstart', function (e) { e.preventDefault(); }, true);
  document.addEventListener('copy', stop, true);
  document.addEventListener('cut', stop, true);

  document.addEventListener('keydown', function (e) {
    var k = (e.key || '').toLowerCase();
    var mod = e.ctrlKey || e.metaKey;
    var blocked =
      k === 'f12' ||
      (mod && e.shiftKey && (k === 'i' || k === 'j' || k === 'c' || k === 'k')) || // DevTools, console, inspector
      (e.metaKey && e.altKey && (k === 'i' || k === 'j' || k === 'c' || k === 'u')) || // macOS variants
      (mod && !e.shiftKey && (k === 'u' || k === 's')); // view source, save page
    if (blocked) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);
})();

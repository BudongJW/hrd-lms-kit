// Guided tours for the demo (admin, instructor, trainee).
// Progress is kept in localStorage so a tour survives page navigation.
// Step fields:
//   path   page the step belongs to (prefix match on location.pathname)
//   go     URL to open when the visitor is on another page
//   sel    CSS selector(s) to highlight, first match wins (comma list)
//   title  short title, text  one-line hint
//   click  true: wait for the visitor to click the highlighted element
(function () {
  'use strict';

  var TOURS = {
    admin: [
      { path: '/admin', exact: true, sel: '.stats', title: '운영 현황', text: '운영 과정, 재적 인원, 위험 인원 현황' },
      { path: '/admin', exact: true, sel: '.grid2 .card', title: '중도탈락 위험', text: '출석률과 제적 기준에 따른 자동 분류' },
      { path: '/admin', exact: true, sel: 'a[href="/admin/allowance"]', title: '훈련장려금', text: '훈련장려금 메뉴 선택', click: true },
      { path: '/admin/allowance', sel: '.stats', title: '단위기간 산정', text: '지급 대상 및 지급액 자동 산정' },
      { path: '/admin/allowance', sel: '.card table tbody tr', title: '80% 기준 판정', text: '출석률 80% 미만 시 미지급 표시' },
      { path: '/admin/allowance', sel: 'a[href="/admin/settings/brand"]', title: '화이트라벨', text: '브랜드 설정 화면으로 이동', click: true },
      { path: '/admin/settings/brand', sel: 'input[name="primary"]', title: '주 색상', text: '주 색상 변경' },
      { path: '/admin/settings/brand', sel: '#brand-form button.btn', title: '적용', text: '적용 버튼 선택', click: true },
      { path: '/admin/settings/brand', sel: '.side-nav a.on', title: '브랜드 적용 완료', text: '메뉴와 버튼 색상 변경 확인' },
      { path: '/admin/settings/brand', sel: 'a[href="/admin/completion"]', title: '수료 판정', text: '수료 판정 화면으로 이동', click: true, go: '/admin/completion?course=2' },
      { path: '/admin/completion', sel: '.stats', title: '수료 판정', text: '출석률과 평가 점수 기준 수료 여부 판정' },
      { path: '/admin/completion', sel: '.card table', title: '수료증 출력', text: '수료자 수료증 출력' },
    ],
    instructor: [
      { path: '/admin', exact: true, sel: 'a[href="/admin/attendance"]', title: '일일 출결', text: '일일 출결 메뉴 선택', click: true },
      { path: '/admin/attendance', exact: true, sel: '.daynav', title: '훈련일 선택', text: '이전, 다음 훈련일 이동' },
      { path: '/admin/attendance', exact: true, sel: '[data-fill-select]', title: '한 번에 채우기', text: '미입력자 일괄 출석 처리', click: true },
      { path: '/admin/attendance', exact: true, sel: 'select[data-fill]', title: '상태 선택', text: '지각, 조퇴, 결석 등 출결 상태 선택' },
      { path: '/admin/attendance', exact: true, sel: '.form-actions .btn', title: '저장', text: '저장 버튼 선택', click: true },
      { path: '/admin/attendance', exact: true, sel: '.flash.ok, .stats', title: '저장 완료', text: '출석률과 훈련장려금에 즉시 반영' },
      { path: '/admin/attendance', sel: 'a[href="/admin/logs"]', title: '훈련일지', text: '당일 훈련 내용 기록', click: true },
      { path: '/admin/logs', sel: '.chips, .stats', title: '미작성 점검', text: '미작성 일자 자동 표시' },
      { path: '/admin/logs', sel: 'textarea[name="content"]', title: '훈련 내용', text: '훈련 내용 입력' },
      { path: '/admin/logs', sel: 'a[href="/admin/assessments"]', title: '평가', text: '점수 입력 화면으로 이동', click: true },
      { path: '/admin/assessments', sel: 'input[name^="s_"]', title: '점수 입력', text: '가중 평균 자동 산출' },
    ],
    trainee: [
      { path: '/me', sel: '.today, .card', title: '오늘', text: '당일 입실 및 퇴실 시각 표시' },
      { path: '/me', sel: 'form[action="/me/checkin"] button, form[action="/me/checkout"] button', title: '입실', text: '입실 버튼 선택', click: true, optional: true },
      { path: '/me', sel: '.stats', title: '내 출석률', text: '수료 기준 80% 대비 출석률 표시' },
      { path: '/me', sel: '.card table', title: '예상 장려금', text: '단위기간별 예상 지급액' },
      { path: '/me', sel: 'form[action="/me/leave"]', title: '공가 신청', text: '예비군, 면접 등 공가 신청' },
      { path: '/me', sel: '.timeline', title: '공지', text: '기관 공지 확인' },
    ],
  };
  var LABEL = { admin: '관리자', instructor: '강사', trainee: '교육생' };
  var KEY = 'hrd_tour';

  function load() {
    try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { return null; }
  }
  function save(s) {
    try { if (s) localStorage.setItem(KEY, JSON.stringify(s)); else localStorage.removeItem(KEY); } catch (e) {}
  }

  function pathOk(step) {
    var p = location.pathname;
    return step.exact ? p === step.path : p === step.path || p.indexOf(step.path + '/') === 0 || p.indexOf(step.path + '?') === 0;
  }
  function find(sel) {
    var parts = sel.split(',');
    for (var i = 0; i < parts.length; i++) {
      var list = document.querySelectorAll(parts[i].trim());
      for (var j = 0; j < list.length; j++) {
        var r = list[j].getBoundingClientRect();
        if (r.width > 0 && r.height > 0) return list[j];
      }
    }
    return null;
  }

  var ui = null;
  function build() {
    if (ui) return ui;
    var root = document.createElement('div');
    root.className = 'tour-root';
    root.innerHTML =
      '<div class="tour-spot"></div>' +
      '<div class="tour-tip" role="dialog" aria-live="polite">' +
      '<div class="tour-role"></div>' +
      '<h4 class="tour-title"></h4><p class="tour-text"></p>' +
      '<div class="tour-dots"></div>' +
      '<div class="tour-btns"><button type="button" class="tour-skip">종료</button>' +
      '<span></span><button type="button" class="tour-prev">이전</button><button type="button" class="tour-next">다음</button></div>' +
      '</div>';
    document.body.appendChild(root);
    ui = {
      root: root,
      spot: root.querySelector('.tour-spot'),
      tip: root.querySelector('.tour-tip'),
      role: root.querySelector('.tour-role'),
      title: root.querySelector('.tour-title'),
      text: root.querySelector('.tour-text'),
      dots: root.querySelector('.tour-dots'),
      prev: root.querySelector('.tour-prev'),
      next: root.querySelector('.tour-next'),
      skip: root.querySelector('.tour-skip'),
    };
    ui.skip.addEventListener('click', function () { save(null); teardown(); });
    return ui;
  }
  function teardown() {
    if (ui) { ui.root.remove(); ui = null; }
    if (target) target.classList.remove('tour-target');
    window.removeEventListener('resize', place);
    window.removeEventListener('scroll', place, true);
  }

  var state = null, target = null;

  function place() {
    if (!ui || !target) return;
    var r = target.getBoundingClientRect();
    var pad = 8;
    var s = ui.spot.style;
    s.left = r.left - pad + 'px';
    s.top = r.top - pad + 'px';
    s.width = r.width + pad * 2 + 'px';
    s.height = Math.min(r.height + pad * 2, window.innerHeight - 16) + 'px';
    var tw = ui.tip.offsetWidth, th = ui.tip.offsetHeight;
    var vw = window.innerWidth, vh = window.innerHeight;
    var top = r.bottom + 16;
    if (top + th > vh - 12) top = r.top - th - 16;
    if (top < 12) top = Math.min(vh - th - 12, Math.max(12, r.top + 12));
    var left = Math.min(Math.max(12, r.left + r.width / 2 - tw / 2), vw - tw - 12);
    ui.tip.style.top = top + 'px';
    ui.tip.style.left = left + 'px';
  }

  function finish() {
    save(null);
    teardown();
    var done = document.createElement('div');
    done.className = 'tour-done';
    var others = Object.keys(LABEL).filter(function (k) { return k !== state.role; });
    done.innerHTML =
      '<div class="tour-done-card"><div class="tour-burst" aria-hidden="true">' + new Array(13).join('<i></i>') + '</div>' +
      '<h4>' + LABEL[state.role] + ' 체험 완료</h4><p>다른 역할 체험 가능</p><div class="tour-done-btns">' +
      others.map(function (k) { return '<a class="tour-again" href="/tour/' + k + '">' + LABEL[k] + ' 체험</a>'; }).join('') +
      '<button type="button" class="tour-close">닫기</button></div></div>';
    document.body.appendChild(done);
    done.querySelector('.tour-close').addEventListener('click', function () { done.remove(); });
  }

  function show() {
    var steps = TOURS[state.role];
    if (!steps) { save(null); return; }
    if (state.i >= steps.length) { finish(); return; }
    var step = steps[state.i];
    build();
    ui.role.textContent = LABEL[state.role] + ' 체험 ' + (state.i + 1) + ' / ' + steps.length;
    ui.dots.innerHTML = steps.map(function (_, k) { return '<i class="' + (k < state.i ? 'done' : k === state.i ? 'on' : '') + '"></i>'; }).join('');
    ui.prev.disabled = state.i === 0;

    if (target) target.classList.remove('tour-target');
    target = null;

    if (!pathOk(step)) {
      // Visitor is somewhere else: offer to jump to the step's page
      ui.root.classList.add('floating');
      ui.title.textContent = step.title;
      ui.text.textContent = '해당 화면으로 이동 후 계속 진행';
      ui.next.textContent = '이동';
      ui.next.onclick = function () { location.href = step.go || step.path; };
      ui.prev.onclick = function () { state.i = Math.max(0, state.i - 1); save(state); show(); };
      return;
    }
    ui.root.classList.remove('floating');
    target = find(step.sel);
    if (!target) {
      if (step.optional) { state.i++; save(state); show(); return; }
      ui.root.classList.add('floating');
    }
    ui.title.textContent = step.title;
    ui.text.textContent = step.text;
    ui.next.textContent = step.click && target ? '건너뛰기' : state.i === steps.length - 1 ? '완료' : '다음';
    ui.prev.onclick = function () { state.i = Math.max(0, state.i - 1); save(state); show(); };
    ui.next.onclick = function () { state.i++; save(state); show(); };

    if (target) {
      target.classList.add('tour-target');
      target.scrollIntoView({ block: 'center', behavior: 'smooth' });
      if (step.click) {
        // Advance first, then let the click go through (it may navigate)
        var at = state.i;
        target.addEventListener('click', function () {
          if (state.i !== at) return;
          state.i++;
          save(state);
          // Links and submits navigate away; anything else moves on in place
          setTimeout(function () { if (state.i === at + 1) show(); }, 400);
        }, { once: true });
        ui.root.classList.add('clickable');
      } else ui.root.classList.remove('clickable');
      setTimeout(place, 350);
      place();
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    var q = new URLSearchParams(location.search);
    var start = q.get('tour');
    if (start && TOURS[start]) {
      save({ role: start, i: 0 });
      q.delete('tour');
      var rest = q.toString();
      history.replaceState(null, '', location.pathname + (rest ? '?' + rest : '') + location.hash);
    }
    state = load();
    if (!state || !TOURS[state.role]) return;
    document.documentElement.classList.add('touring');
    show();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
  });
})();

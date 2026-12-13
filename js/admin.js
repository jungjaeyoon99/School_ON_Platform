/* ==========================================================================
   중계 온(ON) — admin.js
   Role-gated admin console
   ========================================================================== */
(function () {
  'use strict';

  const U = SOP.util, C = SOP.core, cfg = SOP.config;
  const $ = (sel, root) => U.$(sel, root);
  const $$ = (sel, root) => U.$$(sel, root);
  const S = () => C.state;

  let store = null;
  let current = 'overview';
  let allUsers = {};
  let allRoles = {};
  let usersLoadError = false;
  let usersLoadMessage = '';
  let pendingQueueCount = 0;
  /* 승인 대기 목록 — 사이드바 숫자 배지와 「회원가입 승인」 화면이 **같은 목록**을 쓴다
     (2026-12-12: 배지는 1인데 목록은 비어 보이는 불일치 수정). */
  let pendingList = [];

  const SECTIONS = [
    { key: 'overview', label: '개요', icon: '📊', roles: ['admin', 'subadmin', 'studentcouncil'], desc: '현황과 최근 활동', render: renderOverview },
    { key: 'approvals', label: '회원가입 승인', icon: '✅', roles: ['admin', 'subadmin', 'studentcouncil'], desc: '가입 신청 승인·거절', render: renderApprovals, gate: (role) => C.canApproveSignups(role) },
    { key: 'suggestions', label: '건의함', icon: '📮', roles: ['admin', 'subadmin', 'studentcouncil'], desc: '건의 확인·답변', render: renderSuggestions, gate: (role) => C.canReplySuggestions(role) },
    { key: 'ontalk', label: 'ON톡', icon: '🗨️', roles: ['admin', 'subadmin', 'studentcouncil'], desc: '채팅방 승인·중지·삭제', render: renderOntalk, gate: (role) => C.ontalk.canApprove(role) },
    { key: 'notices', label: '공지사항', icon: '📢', roles: ['admin', 'subadmin', 'studentcouncil'], desc: '공지 전송·관리', render: renderNotices },
    { key: 'schedules', label: '스케줄 관리', icon: '📅', roles: ['admin', 'subadmin', 'studentcouncil'], desc: '전교·전학년·전반 일정', render: renderSchedules },
    { key: 'tabs', label: '탭 관리', icon: '🧭', roles: ['admin', 'subadmin'], desc: '탭·기능 켜고 끄기', render: renderTabs },
    { key: 'studentids', label: '학번 관리', icon: '🪪', roles: ['admin', 'subadmin', 'studentcouncil'], desc: '학번 수정·승인', render: renderStudentIds },
    { key: 'access', label: '접근 관리', icon: '🛡️', roles: ['admin', 'subadmin', 'studentcouncil'], desc: 'IP·차단·제한', render: renderAccess },
    { key: 'audit', label: '운영 기록', icon: '🧾', roles: ['admin', 'subadmin'], desc: '활동·감사 로그 실시간', render: renderAudit, gate: (role) => C.canViewModeration(role) },
    { key: 'timetable', label: '시간표 설정', icon: '🗓️', roles: ['admin'], desc: '허용 학교·차단 반', render: renderTimetableSettings },
    { key: 'userlimits', label: '학생별 탭 제한', icon: '🚦', roles: ['admin'], desc: 'UID별 탭 차단', render: renderUserLimits },
    { key: 'messages', label: '쪽지 전송', icon: '✉️', roles: ['admin'], desc: '학번·학년·반으로 쪽지', render: renderMessages },
    { key: 'accounts', label: '계정 조회', icon: '👥', roles: ['admin'], desc: '계정 목록·역할', render: renderAccounts },
    { key: 'reels', label: '릴스 도메인', icon: '🎬', roles: ['admin'], desc: '허용 도메인 관리', render: renderReels },
    { key: 'screentime', label: '스크린타임', icon: '⏱️', roles: ['admin'], desc: '이용 한도·기간 제한', render: renderScreenTime },
    { key: 'settings', label: '설정', icon: '⚙️', roles: ['admin'], desc: '학교·링크 설정', render: renderSettings },
    { key: 'tabAccess', label: '권한 관리', icon: '🔑', roles: ['admin'], locked: true, desc: '역할별 탭 접근·동작 권한 · 가입 승인 권한', render: renderTabAccess },
  ];

  /* 2026-12-14 — 「승인 권한 관리」 탭을 「권한 관리」 안으로 합쳤다.
     예전 북마크(#approvalSettings)로 들어와도 같은 화면으로 보낸다. */
  const HASH_ALIAS = { approvalSettings: 'tabAccess' };

  /* admin 콘솔 탭 접근 규칙
     - admin 은 항상 접근할 수 있고, 끌 수도 없다.
     - locked 섹션(탭 접근 관리 · 승인 권한 관리)은 다른 역할에 열리지 않는다.
     - 역할 자체가 고정된 칸(운영 기록 → 학생회)은 토글을 잠근다.
     - 값이 없으면 지금까지의 기본값(역할 목록 + 권한 게이트)을 그대로 쓴다. */
  const TAB_ROLE_LOCKED = { audit: ['studentcouncil'] };
  /* 관리 콘솔 탭 중 부관리자에게도 열지 않는 탭 (토글 자체를 만들지 않는다) */
  const VIEW_FIXED_ADMIN = ['settings', 'accounts', 'userlimits'];
  /* 학생회에게 열 수 없는 콘솔 탭 */
  const VIEW_SUBADMIN_ONLY = ['tabs', 'timetable', 'userlimits', 'accounts', 'reels', 'screentime', 'settings', 'messages'];
  function roleFixLocked(sec, role) {
    return !!(TAB_ROLE_LOCKED[sec.key] && TAB_ROLE_LOCKED[sec.key].indexOf(role) >= 0);
  }
  function viewRoleAllowed(sec, role) {
    if (!sec || sec.locked) return false;
    if (VIEW_FIXED_ADMIN.indexOf(sec.key) >= 0) return false;
    if (roleFixLocked(sec, role)) return false;
    if (role !== 'subadmin' && role !== 'studentcouncil') return false;
    if (role === 'studentcouncil' && VIEW_SUBADMIN_ONLY.indexOf(sec.key) >= 0) return false;
    return true;
  }
  /* 섹션 표시 규칙: 역할 + 관리자가 정한 탭 접근(실시간)을 함께 본다.
     2026-12-12 — 부관리자·학생회는 명시적으로 켜진(true) 탭만 본다. 기본은 꺼짐. */
  function sectionAllowed(sec, roleArg) {
    if (!sec) return false;
    const role = roleArg || S().role;
    if (role === 'admin') return true;
    if (!viewRoleAllowed(sec, role)) return false;
    /* 시간표 직접 수정(timetable_edit)만 켜진 부관리자도 「시간표 설정」에 들어와야 한다. */
    if (sec.key === 'timetable' && C.capOn('timetable_edit', role) === true) return true;
    if (C.capOn(sec.key, role) !== true) return false;
    if (sec.gate && !sec.gate(role)) return false;
    return true;
  }
  function firstAllowedKey() {
    const sec = SECTIONS.find((s) => sectionAllowed(s));
    return sec ? sec.key : null;
  }

  document.addEventListener('DOMContentLoaded', boot);

  /* ══ boot ════════════════════════════════════════════════════════════ */
  function boot() {
    SOP.theme.init();
    SOP.theme.bind();
    $('#signOutBtn').onclick = () => store && store.auth.signOut();
    window.addEventListener('hashchange', () => {
      if (!S().user || !C.isStaff() || $('#shell').hidden) return;
      const raw = location.hash.replace('#', '');
      const key = HASH_ALIAS[raw] || raw;
      const sec = SECTIONS.find((s) => s.key === key);
      if (sec && sectionAllowed(sec) && sec.key !== current) goTo(sec.key);
    });

    try { store = C.initStore(); }
    catch (err) { deny(err.message || 'Firebase 초기화 실패'); return; }

    store.auth.onChange(async (user) => {
      if (!user) { deny('로그인이 필요합니다.'); return; }
      try { await C.loadSession(user); }
      catch (err) { deny(SOP.friendlyError(err)); return; }
      if (!C.isStaff()) { deny('관리자·부관리자·학생회만 접근할 수 있습니다.', true); return; }
      if (!S().profile) { deny('계정 정보를 찾을 수 없습니다. 학생 포털에서 학번을 등록해 주세요.'); return; }

      await C.fetchIp();
      C.logAccess('/admin').catch(() => {});
      await C.ontalk.loadSettings().catch(() => {});
      await C.loadSettings().catch(() => {});

      const lock = await C.guard();
      if (lock) { deny(lock.reason ? `이용이 제한되었습니다: ${lock.reason}` : '이용이 제한된 계정입니다.', true); return; }

      showShell();
      await refreshUsers();
      buildNav();
      startTabAccessWatch();
      startPermissionWatch();
      const rawKey = location.hash.replace('#', '');
      const key = HASH_ALIAS[rawKey] || rawKey;
      goTo(SECTIONS.some((s) => s.key === key) ? key : firstAllowedKey());
    });
  }

  function deny(message, withLogin) {
    $('#shell').hidden = true;
    $('#denyRoot').innerHTML = `
      <div class="deny-screen">
        <div class="deny-card glass">
          <div class="big">🔐</div>
          <h1 style="font-size:21px;margin-top:10px">관리자 콘솔</h1>
          <p class="muted" style="font-size:13.4px;margin-top:10px">${U.esc(message || '권한이 없습니다.')}</p>
          <div class="row" style="justify-content:center;margin-top:18px;gap:8px;flex-wrap:wrap">
            ${withLogin ? '<a class="btn btn-primary" href="../">학생 포털에서 로그인</a>' : ''}
            <button class="btn btn-ghost" type="button" id="denyRetry">다시 확인</button>
            ${store && store.auth.currentUser() ? '<button class="btn btn-ghost" type="button" id="denyLogout">로그아웃</button>' : ''}
          </div>
        </div>
      </div>`;
    const retry = $('#denyRetry');
    if (retry) retry.onclick = () => location.reload();
    const logout = $('#denyLogout');
    if (logout) logout.onclick = () => store.auth.signOut().catch(() => {});
  }

  function showShell() {
    $('#denyRoot').innerHTML = '';
    $('#shell').hidden = false;
    const p = S().profile;
    $('#sideName').textContent = p.name || '관리자';
    $('#sideRole').textContent = U.roleLabel(S().role);
    const av = $('#sideAvatar');
    av.className = 'avatar role-' + S().role;
    av.textContent = U.initials(p.name || 'A');
  }

  function buildNav() {
    const nav = $('#sideNav');
    const allowedSections = SECTIONS.filter((s) => sectionAllowed(s));
    const pendingCount = pendingQueueCount;
    nav.innerHTML = '<div class="side-group">운영</div>' + allowedSections.map((s) =>
      `<button class="side-item ${s.key === current ? 'active' : ''}" type="button" data-section="${s.key}">
        <span class="ico">${s.icon}</span><span class="tm">${U.esc(s.label)}</span>
        ${s.key === 'approvals' && pendingCount ? `<span class="badge badge-accent nav-count">${pendingCount}</span>` : ''}
      </button>`
    ).join('');
    $$('[data-section]', nav).forEach((btn) => {
      btn.onclick = () => {
        const sec = SECTIONS.find((s) => s.key === btn.dataset.section);
        if (!sec || !sectionAllowed(sec)) { U.toast('이 메뉴에 접근할 권한이 없습니다.'); return; }
        goTo(sec.key);
      };
    });
  }

  async function goTo(key) {
    const allowed = SECTIONS.filter((s) => sectionAllowed(s));
    const sec = allowed.find((s) => s.key === key) || allowed[0] || SECTIONS[0];
    if (!sectionAllowed(sec)) {
      current = '';
      $('#panelTitle').textContent = '권한 없음';
      $('#panelRoot').innerHTML = empty('🔒', '허용된 관리자 탭이 없습니다. 관리자에게 권한 설정을 요청하세요.');
      return;
    }
    stopAuditWatch();
    current = sec.key;
    $$('.side-item').forEach((b) => b.classList.toggle('active', b.dataset.section === sec.key));
    $('#panelTitle').textContent = sec.label;
    if (location.hash !== '#' + sec.key) history.replaceState(null, '', '#' + sec.key);
    const host = $('#panelRoot');
    host.innerHTML = '<div class="skeleton" style="height:120px"></div>';
    try {
      await sec.render(host);
    } catch (err) {
      host.innerHTML = `<div class="empty"><span class="big">⚠️</span>${U.esc(SOP.friendlyError(err))}</div>`;
    }
  }

  async function refreshUsers() {
    allUsers = {};
    allRoles = {};
    usersLoadError = false;
    usersLoadMessage = '';
    Object.keys(profileCache).forEach((k) => delete profileCache[k]);
    Object.keys(profileDenied).forEach((k) => delete profileDenied[k]);
    if (!C.isAdmin()) {
      /* 부관리자·학생회에게 /users·/roles 목록은 닫혀 있다. 필요한 행만 그때 그때 읽는다. */
      try { pendingList = await C.loadSignupQueue(); } catch (e) { pendingList = []; }
      pendingQueueCount = pendingList.length;
      return;
    }
    /* 2026-12-12 — /users 와 /roles 를 따로 읽는다. /roles 읽기가 실패해도
       계정 목록(대기 계정 포함)은 그대로 보여야 한다. */
    try {
      allUsers = (await store.db.get('/users')) || {};
      usersLoadError = false;
    } catch (e) {
      allUsers = {};
      usersLoadError = true;
      usersLoadMessage = SOP.friendlyError(e);
    }
    try {
      allRoles = (await store.db.get('/roles')) || {};
    } catch (e) {
      allRoles = {};
    }
    try { pendingList = await C.loadSignupQueue(); }
    catch (e) { pendingList = C.pendingUsers(allUsers); }
    pendingQueueCount = pendingList.length;
  }

  /* 관리자 탭 접근 실시간 반영 — 관리자가 토글하면 접속 중인 화면의 사이드바가
     새로고침 없이 바로 바뀌고, 보던 탭이 닫히면 첫 화면으로 옮긴다. */
  let tabAccessOff = null;
  function startTabAccessWatch() {
    if (tabAccessOff) { try { tabAccessOff(); } catch (e) {} tabAccessOff = null; }
    tabAccessOff = C.watchAdminTabAccess((map) => {
      if (!S().user || !C.isStaff() || $('#shell').hidden) return;
      C.state.tabAccess = map || {};
      buildNav();
      const sec = SECTIONS.find((s) => s.key === current) || SECTIONS[0];
      if (!sectionAllowed(sec)) {
        const next = firstAllowedKey();
        U.toast('탭 접근 권한이 바뀌어 다른 화면으로 이동했습니다.');
        goTo(next);
      } else if (current === 'tabAccess') {
        syncTabAccessControls();
      }
    });
  }
  /* 2026-12-12 — /users 목록과 /roles 목록은 admin 만 읽는다.
     부관리자·학생회는 필요한 계정만 한 건씩 읽고(profileFor), admin 계정은 규칙이 거부하므로
     "권한 없음(= 관리자 계정)"으로 판단해 목록에서 감춘다. */
  const profileCache = {};
  const profileDenied = {};
  async function profileFor(uid) {
    if (!uid) return null;
    if (allUsers[uid]) return allUsers[uid];
    if (Object.prototype.hasOwnProperty.call(profileCache, uid)) return profileCache[uid];
    try {
      const p = await store.db.get('/users/' + uid);
      profileCache[uid] = p || {};
      return profileCache[uid];
    } catch (e) {
      profileDenied[uid] = true;
      profileCache[uid] = null;
      return null;
    }
  }
  function profileDeniedFor(uid) { return !!profileDenied[uid]; }
  function roleOf(uid) {
    if (allRoles[uid]) return allRoles[uid];
    if (uid && S().user && uid === S().user.uid) return S().role;
    return profileDeniedFor(uid) ? 'admin' : 'user';
  }
  function userLabel(uid) {
    const u = allUsers[uid] || profileCache[uid];
    if (profileDeniedFor(uid)) return '관리자 계정';
    return u ? `${u.name || '이름없음'} (${u.studentId || '학번없음'})` : uid;
  }
  function findUidBySid(sid) {
    for (const uid of Object.keys(allUsers)) {
      if (allUsers[uid] && allUsers[uid].studentId === sid) return uid;
    }
    return null;
  }
  function parseUser(u) {
    const sid = u && u.studentId;
    return U.parseStudentId(sid) || null;
  }

  /* ══ shared builders ════════════════════════════════════════════════ */
  function panelHead(title, desc, extra) {
    return `<div class="panel-head"><div><h2>${U.esc(title)}</h2><p>${U.esc(desc || '')}</p></div><div class="row" style="gap:8px;flex-wrap:wrap">${extra || ''}</div></div>`;
  }
  function stat(k, v, s, cls) {
    return `<div class="stat ${cls || ''}"><div class="k">${U.esc(k)}</div><div class="v">${U.esc(v)}</div><div class="s">${U.esc(s || '')}</div></div>`;
  }
  function table(headers, rows, cls) {
    if (!rows.length) return '<div class="empty">표시할 항목이 없습니다.</div>';
    return `<div class="table-wrap"><table class="table ${cls || ''}"><thead><tr>${headers.map((h) => `<th>${U.esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
  }
  function empty(icon, text) { return `<div class="empty"><span class="big">${icon}</span>${U.esc(text)}</div>`; }

  function userCard(uid, profile, role) {
    const info = U.parseStudentId(profile && profile.studentId);
    const banned = null;
    return `<div class="user-card">
      ${C.avatarHtml(profile.name, role)}
      <div class="grow">
        <div style="font-weight:750">${U.esc(profile.name || '이름없음')} ${C.roleBadge(role)}</div>
        <div class="kv">${U.esc(info ? info.fullLabel : '학번 미등록')} · ${U.esc(profile.email || '')}</div>
        <div class="kv mono" style="font-size:11px">uid: ${U.esc(uid)}</div>
      </div>
    </div>`;
  }

  /* ══ overview ═══════════════════════════════════════════════════════ */
  async function renderOverview(host) {
    const [notices, sugRoot, bans, access, usage] = await Promise.all([
      store.db.get('/notices').catch(() => ({})),
      store.db.get('/suggestions').catch(() => ({})),
      store.db.get('/bans').catch(() => ({})),
      C.isAdmin() ? store.db.get('/access').catch(() => ({})) : Promise.resolve({}),
      store.db.get('/screenTime').catch(() => ({})),
    ]);
    const users = Object.values(allUsers).filter(Boolean);
    const noticeList = Object.values(notices || {}).filter((n) => n && !n.deleted);
    const openSug = [];
    Object.keys(sugRoot || {}).forEach((uid) => {
      Object.values(sugRoot[uid] || {}).forEach((s) => { if (s && s.status !== 'answered' && !s.deleted) openSug.push(s); });
    });
    const banCount = Object.keys((bans && bans.uid) || {}).length + Object.keys((bans && bans.ip) || {}).length;
    const today = U.todayKey();
    const todayAccess = Object.values(access || {}).filter((a) => a && U.dateKey(a.at) === today);

    let html = panelHead('개요', `${U.roleLabel(S().role)} 권한 · ${S().profile.name || ''}님`);
    html += `<div class="stat-row">
      ${C.isAdmin() ? stat('전체 계정', String(users.length), '등록된 학생·교직원', 'lav') : ''}
      ${stat('게시 중 공지', String(noticeList.length), '삭제 제외')}
      ${stat('미답변 건의', String(openSug.length), openSug.length ? '학생회 확인 필요' : '모두 답변 완료', openSug.length ? 'accent' : 'sage')}
      ${C.isAdmin() ? stat('오늘 접속', String(todayAccess.length), '페이지 방문 기록', 'sage') : ''}
      ${C.isAdmin() ? stat('차단 중', String(banCount), 'UID + IP', banCount ? 'accent' : '') : ''}
    </div>`;

    html += `<div class="admin-grid">
      <div class="admin-card">
        <h3>권한 체계</h3>
        <table class="role-matrix">
          <thead><tr><th>기능</th><th>관리자</th><th>부관리자</th><th>학생회</th><th>학생</th></tr></thead>
          <tbody>
            ${[
              ['공지 작성', 1, 1, 1, 0],
              ['상위 권한 글 삭제', 1, 0, 0, 0],
              ['메시지 삭제', 1, 1, 1, 0],
              ['시간 제한', 1, 1, 1, 0],
              ['차단', 1, 1, 0, 0],
              ['IP 차단', 1, 0, 0, 0],
              ['탭 관리', 1, 1, 0, 0],
              ['학번 수정', 1, 1, 0, 0],
              ['쪽지 전송', 1, 0, 0, 0],
            ].map((r) => `<tr><td>${r[0]}</td>${[1, 2, 3, 4].map((i) => `<td class="${r[i] ? 'yes' : 'no'}">${r[i] ? 'O' : '—'}</td>`).join('')}</tr>`).join('')}
          </tbody>
        </table>
        <p class="hint" style="margin-top:10px">낮은 권한은 높은 권한의 글·메시지를 수정·삭제·제한할 수 없고, 관리자의 기록(접속·차단·감사 로그)은 관리자만 볼 수 있습니다.
        역할(roles)은 앱에서 바꿀 수 없으며 Firebase Console에서만 변경합니다. 모든 삭제는 소프트 삭제로 기록됩니다.</p>
      </div>
      <div class="admin-card">
        <h3>최근 접속 ${C.isAdmin() ? '' : ''}</h3>
        ${C.isAdmin() ? recentAccessHtml(access) : '<p class="hint">접속 IP 기록은 관리자만 볼 수 있습니다.</p>'}
      </div>
    </div>`;

    host.innerHTML = html;
  }

  function recentAccessHtml(access) {
    const list = Object.keys(access || {}).map((k) => ({ key: k, ...access[k] }))
      .sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 6);
    if (!list.length) return '<p class="hint">아직 접속 기록이 없습니다.</p>';
    return `<div class="list" style="gap:0">${list.map((a) => `
      <div class="row-item" style="border:0;border-bottom:1px solid color-mix(in srgb, var(--line) 40%, transparent);border-radius:0;padding:9px 4px">
        <div class="grow"><strong style="font-size:12.8px">${U.esc(a.studentId || '—')}</strong>
          <div class="sub mono">${U.esc(a.ip)} · ${U.esc(a.path || '/')}</div></div>
        <span class="muted small">${U.esc(U.rel(a.at))}</span>
      </div>`).join('')}</div>`;
  }

  /* ══ notices ════════════════════════════════════════════════════════ */
  async function renderNotices(host) {
    const notices = (await store.db.get('/notices')) || {};
    const list = Object.keys(notices).map((k) => ({ key: k, ...notices[k] }))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const visible = C.isAdmin() ? list : list.filter((n) => !n.deleted);
    const canSend = C.capOn('notices_send');

    host.innerHTML = panelHead('공지사항', '공지를 전송하고 관리합니다. 상위 권한의 공지는 수정·삭제할 수 없습니다.') + `
      ${canSend ? `<div class="admin-card">
        <h3>새 공지 보내기</h3>
        <div class="form-grid">
          <div class="field"><label>제목 *</label><input class="input" id="ntTitle" maxlength="80" placeholder="예: 12월 학사 일정 안내" /></div>
          <div class="field"><label>내용 *</label><textarea class="textarea" id="ntBody" maxlength="2000" placeholder="학생들에게 전달할 내용을 적어 주세요."></textarea></div>
          <label class="checkline"><input type="checkbox" id="ntPinned" /> 상단 고정</label>
          <p class="form-error" id="ntErr"></p>
          <div><button class="btn btn-primary" type="button" id="ntSend">공지 보내기</button></div>
        </div>
      </div>` : '<div class="admin-card"><p class="hint">공지 작성·전송 권한이 꺼져 있습니다. 관리자에게 요청하세요.</p></div>'}
      <div class="admin-card">
        <h3>공지 목록 <span class="badge">${visible.length}</span></h3>
        <div class="list" style="gap:8px">${visible.length ? visible.map((n) => noticeRow(n)).join('') : empty('📢', '공지가 없습니다.')}</div>
      </div>`;

    if ($('#ntSend')) $('#ntSend').onclick = async () => {
      const title = $('#ntTitle').value.trim();
      const body = $('#ntBody').value.trim();
      const err = $('#ntErr');
      if (!title || !body) { err.textContent = '제목과 내용을 모두 입력해 주세요.'; return; }
      try {
        await store.db.push('/notices', {
          title, body, pinned: $('#ntPinned').checked,
          authorUid: S().user.uid, authorName: S().profile.name || '관리자', authorRole: S().role,
          createdAt: Date.now(), deleted: false,
        });
        U.toast('공지를 보냈습니다.', 'ok');
        renderNotices(host);
      } catch (e) { err.textContent = SOP.friendlyError(e); }
    };

    $$('[data-nt-action]', host).forEach((btn) => {
      btn.onclick = async () => {
        const n = list.find((x) => x.key === btn.dataset.key);
        if (!n) return;
        const action = btn.dataset.ntAction;
        const path = '/notices/' + n.key;
        if (action === 'del') {
          const ok = await U.confirmDialog({ title: '공지를 삭제할까요?', message: n.title, confirmText: '삭제', danger: true });
          if (!ok) return;
          try { await C.mod.softDelete(path, n); U.toast('삭제했습니다. (소프트 삭제)', 'ok'); renderNotices(host); }
          catch (e) { U.toast(SOP.friendlyError(e)); }
        } else if (action === 'restore') {
          try { await C.mod.restore(path, n); U.toast('복구했습니다.', 'ok'); renderNotices(host); }
          catch (e) { U.toast(SOP.friendlyError(e)); }
        } else if (action === 'edit') {
          openNoticeEdit(n);
        }
      };
    });
  }

  function noticeRow(n) {
    const canEdit = C.capOn('notices_edit') && (C.canModerateAuthor(n.authorRole || 'user') || n.authorUid === S().user.uid);
    const canDelete = C.capOn('notices_delete') && (C.canModerateAuthor(n.authorRole || 'user') || n.authorUid === S().user.uid);
    return `<div class="row-item ${n.deleted ? 'is-deleted' : ''}" data-key="${U.esc(n.key)}">
      <div class="grow">
        <div style="font-weight:700;font-size:13.8px">${n.pinned ? '📌 ' : ''}${U.esc(n.title || '')}
          ${n.deleted ? '<span class="badge badge-danger">삭제됨</span>' : ''}</div>
        <div class="sub">${U.esc(n.authorName || '')} · ${U.roleLabel(n.authorRole || 'user')} · ${U.esc(U.fmtDateTime(n.createdAt))}</div>
      </div>
      ${C.isAdmin() && n.deleted ? `<button class="btn btn-sm btn-ghost" type="button" data-nt-action="restore" data-key="${U.esc(n.key)}">복구</button>` : ''}
      ${!n.deleted && canEdit ? `<button class="btn btn-sm btn-ghost" type="button" data-nt-action="edit" data-key="${U.esc(n.key)}">수정</button>` : ''}
      ${!n.deleted && canDelete ? `<button class="btn btn-sm btn-danger" type="button" data-nt-action="del" data-key="${U.esc(n.key)}">삭제</button>` : ''}
    </div>`;
  }

  function openNoticeEdit(n) {
    U.modal({
      title: '공지 수정',
      wide: true,
      body: `<div class="form-grid">
        <div class="field"><label>제목</label><input class="input" id="edTitle" value="${U.escAttr(n.title || '')}" /></div>
        <div class="field"><label>내용</label><textarea class="textarea" id="edBody" style="min-height:180px">${U.esc(n.body || '')}</textarea></div>
        <label class="checkline"><input type="checkbox" id="edPinned" ${n.pinned ? 'checked' : ''}/> 상단 고정</label>
        <p class="form-error" id="edErr"></p>
      </div>`,
      actions: [
        { label: '취소', className: 'btn-ghost' },
        {
          label: '저장', className: 'btn-primary', close: false,
          onClick: async (box, close) => {
            const title = box.querySelector('#edTitle').value.trim();
            const body = box.querySelector('#edBody').value.trim();
            if (!title || !body) { box.querySelector('#edErr').textContent = '제목과 내용을 입력해 주세요.'; return false; }
            try {
              await store.db.update('/notices/' + n.key, { title, body, pinned: box.querySelector('#edPinned').checked, editedAt: Date.now(), editedBy: S().user.uid });
              close(); U.toast('수정했습니다.', 'ok'); goTo('notices');
            } catch (e) { box.querySelector('#edErr').textContent = SOP.friendlyError(e); return false; }
          },
        },
      ],
    });
  }

  /* ══ 스케줄 관리 (전교 · 전학년 · 전반) ═══════════════════════════════
     · admin 은 언제나 전 학급(1-1 … 3-12)과 전교(all) 일정을 조회·추가·수정·삭제한다.
     · 부관리자·학생회는 「권한 관리 → 스케줄 관리(schedules)」 가 켜졌을 때만 같다.
     · 저장 위치는 학생 포털과 같다 — /schedules/{학년-반}/{키}, 전교는 /schedules/all.
     규칙(database.rules.json)도 같은 키를 보므로, 화면에서 먼저 막고 규칙이 최종 거부한다. */
  const SCHED_ALL = (C.SCHEDULE_ALL_KEY || 'all');
  const SCHED_SCOPE_MODES = ['school', 'class', 'all'];
  const schedUI = { mode: 'school', grade: 1, classNum: 1, ready: false };

  function schedKeysForUI() {
    if (schedUI.mode === 'school') return [SCHED_ALL];
    if (schedUI.mode === 'all') return C.scheduleClassKeys();
    return [schedUI.grade + '-' + schedUI.classNum];
  }
  function schedTargetKey() {
    if (schedUI.mode === 'all') return null;
    return schedKeysForUI()[0];
  }
  function schedClassSelectOptions(values, selected) {
    return values.map((v) => `<option value="${v}"${String(v) === String(selected) ? ' selected' : ''}>${v}반</option>`).join('');
  }
  function schedRowHtml(classKey, s) {
    const path = '/schedules/' + classKey + '/' + s.key;
    const canManage = C.canManageSchedules();
    const when = s.date ? s.date.slice(5).replace('-', '.') : '날짜 미정';
    return `<div class="list-item ${s.deleted ? 'is-deleted' : ''}" data-sched-path="${U.escAttr(path)}">
      <span class="badge" style="min-width:52px;justify-content:center">${U.esc(when)}</span>
      <div class="grow" style="min-width:0">
        <div class="row" style="gap:7px;flex-wrap:wrap;align-items:center">
          <span class="title">${U.esc(s.title || '')}</span>
          ${C.isSchoolWideKey(classKey) ? '<span class="badge badge-accent">전교</span>' : ''}
          ${s.deleted ? '<span class="badge badge-danger">삭제됨</span>' : ''}
          ${C.roleBadge(s.authorRole || 'user')}
        </div>
        <div class="meta">
          ${s.time ? `<span>🕒 ${U.esc(s.time)}</span>` : ''}
          ${s.place ? `<span>📍 ${U.esc(s.place)}</span>` : ''}
          <span>${U.esc(s.authorName || '')}</span>
          ${s.editedAt ? `<span>· 수정 ${U.esc(U.fmtDateTime(s.editedAt))}</span>` : ''}
        </div>
        ${s.body ? `<div class="body">${U.esc(s.body)}</div>` : ''}
      </div>
      ${canManage ? `<div class="item-actions">
        <button class="btn btn-sm btn-ghost" type="button" data-sched-edit="${U.escAttr(path)}">수정</button>
        ${s.deleted
          ? `<button class="btn btn-sm btn-ghost" type="button" data-sched-restore="${U.escAttr(path)}">복구</button>`
          : `<button class="btn btn-sm btn-danger" type="button" data-sched-del="${U.escAttr(path)}">삭제</button>`}
      </div>` : ''}
    </div>`;
  }

  async function renderSchedules(host) {
    const canManage = C.canManageSchedules();
    const info = C.myStudentInfo();
    if (!schedUI.ready) {
      schedUI.ready = true;
      if (info && info.grade && info.classNum) { schedUI.grade = info.grade; schedUI.classNum = info.classNum; schedUI.mode = 'class'; }
    }
    const keys = schedKeysForUI();
    let data = {};
    let loadErr = '';
    try {
      if (schedUI.mode === 'all') {
        /* 루트 한 번 읽기(규칙 게시 후). 게시 전이거나 거부되면 학급별로 나눠 읽는다. */
        try {
          data = (await store.db.get('/schedules')) || {};
        } catch (rootErr) {
          const pairs = await Promise.all(keys.map(async (k) => {
            try { return [k, (await store.db.get('/schedules/' + k)) || {}]; }
            catch (e) { return [k, {}]; }
          }));
          data = {};
          pairs.forEach(([k, v]) => { data[k] = v; });
        }
      } else {
        const one = (await store.db.get('/schedules/' + keys[0])) || {};
        data = {};
        data[keys[0]] = one;
      }
    } catch (e) {
      loadErr = SOP.friendlyError(e);
      data = {};
    }

    const lists = {};
    let total = 0;
    keys.forEach((k) => {
      const bucket = data[k] || {};
      const list = Object.keys(bucket).map((sid) => ({ key: sid, ...bucket[sid] }))
        .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || (a.createdAt || 0) - (b.createdAt || 0));
      lists[k] = list;
      total += list.length;
    });

    const modeOptions = [
      ['school', '전교 (학교 전체)'],
      ['class', '학년 · 반'],
      ['all', '전 학년 · 전 반 (전체 보기)'],
    ].map(([v, label]) => `<option value="${v}"${schedUI.mode === v ? ' selected' : ''}>${label}</option>`).join('');
    const scopeLabel = schedUI.mode === 'school' ? '전교' : (schedUI.mode === 'all' ? '전 학년 · 전 반' : C.scheduleScopeLabel(keys[0]));

    const listCards = keys.filter((k) => lists[k].length || schedUI.mode !== 'all').map((k) => `
      <div class="admin-card">
        <h3>${U.esc(C.scheduleScopeLabel(k))} <span class="badge">${lists[k].length}</span></h3>
        <div class="list" style="gap:8px">
          ${lists[k].length ? lists[k].map((s) => schedRowHtml(k, s)).join('')
            : '<p class="hint">등록된 일정이 없습니다.</p>'}
        </div>
      </div>`).join('');

    host.innerHTML = panelHead('스케줄 관리',
      '전교 · 전 학년 · 전 반 일정을 조회하고 추가·수정·삭제합니다. 저장한 내용은 학생 포털의 스케줄 탭과 홈 3일 일정에 바로 보입니다.') + `
      <div class="admin-card">
        <h3>범위 <span class="badge badge-lav">${U.esc(scopeLabel)}</span> <span class="badge">${total}건</span></h3>
        <div class="form-grid two">
          <div class="field"><label>범위</label><select class="select" id="scMode">${modeOptions}</select></div>
          <div class="field" id="scClassField"><label>학년 · 반</label>
            <div class="row" style="gap:8px">
              <select class="select" id="scGrade" ${schedUI.mode === 'class' ? '' : 'disabled'}>${C.SCHEDULE_GRADES.map((g) => `<option value="${g}"${String(g) === String(schedUI.grade) ? ' selected' : ''}>${g}학년</option>`).join('')}</select>
              <select class="select" id="scClassNum" ${schedUI.mode === 'class' ? '' : 'disabled'}>${schedClassSelectOptions(C.SCHEDULE_CLASSES, schedUI.classNum)}</select>
            </div>
          </div>
        </div>
        <div class="row" style="margin-top:12px;gap:8px;flex-wrap:wrap">
          <button class="btn btn-primary btn-sm" type="button" id="scAddBtn" ${canManage ? '' : 'disabled'}>＋ 일정 추가</button>
          <button class="btn btn-ghost btn-sm" type="button" id="scReload">새로고침</button>
          <span class="hint">${canManage
            ? (C.isAdmin() ? '관리자는 모든 범위에서 추가·수정·삭제할 수 있습니다.' : '권한 관리에서 켜진 스케줄 관리 권한으로 편집합니다.')
            : '조회 전용입니다. 편집은 관리자 또는 권한을 받은 역할만 가능합니다.'}</span>
        </div>
      </div>
      ${loadErr ? `<div class="admin-card"><p class="hint">⚠️ ${U.esc(loadErr)}</p></div>` : ''}
      ${listCards || '<div class="admin-card"><p class="hint">표시할 일정이 없습니다.</p></div>'}`;

    const applyScope = () => { renderSchedules(host); };
    $('#scMode').onchange = (e) => { schedUI.mode = SCHED_SCOPE_MODES.indexOf(e.target.value) >= 0 ? e.target.value : 'school'; applyScope(); };
    $('#scGrade').onchange = (e) => { schedUI.grade = Number(e.target.value) || 1; applyScope(); };
    $('#scClassNum').onchange = (e) => { schedUI.classNum = Number(e.target.value) || 1; applyScope(); };
    $('#scReload').onclick = () => { renderSchedules(host); };
    $('#scAddBtn').onclick = () => openScheduleEditor({ classKey: schedTargetKey() });

    const findRecord = (path) => {
      const m = /^\/schedules\/([^/]+)\/([^/]+)$/.exec(path || '');
      if (!m) return null;
      const list = lists[m[1]] || [];
      const rec = list.find((s) => s.key === m[2]);
      return rec ? { classKey: m[1], record: rec, path } : null;
    };
    $$('[data-sched-edit]', host).forEach((btn) => {
      btn.onclick = () => {
        const hit = findRecord(btn.dataset.schedEdit);
        if (hit) openScheduleEditor({ classKey: hit.classKey, record: hit.record });
      };
    });
    $$('[data-sched-del]', host).forEach((btn) => {
      btn.onclick = async () => {
        const hit = findRecord(btn.dataset.schedDel);
        if (!hit) return;
        const ok = await U.confirmDialog({
          title: '일정을 삭제할까요?',
          message: `${U.esc(C.scheduleScopeLabel(hit.classKey))} · ${U.esc(hit.record.title || '')}<br/>삭제해도 「복구」로 되살릴 수 있습니다.`,
          confirmText: '삭제', danger: true,
        });
        if (!ok) return;
        btn.disabled = true;
        try {
          await C.mod.softDeleteSchedule('/schedules/' + hit.classKey + '/' + hit.record.key, hit.record);
          U.toast('일정을 삭제했습니다.', 'ok');
          renderSchedules(host);
        } catch (e) { btn.disabled = false; U.toast(SOP.friendlyError(e)); }
      };
    });
    $$('[data-sched-restore]', host).forEach((btn) => {
      btn.onclick = async () => {
        const hit = findRecord(btn.dataset.schedRestore);
        if (!hit) return;
        btn.disabled = true;
        try {
          await C.mod.restoreSchedule('/schedules/' + hit.classKey + '/' + hit.record.key, hit.record);
          U.toast('일정을 복구했습니다.', 'ok');
          renderSchedules(host);
        } catch (e) { btn.disabled = false; U.toast(SOP.friendlyError(e)); }
      };
    });
  }

  /* 일정 추가/수정 — 학생 포털의 일정 폼과 같은 필드(제목·날짜·시간·장소·내용).
     빈 선택 항목은 쓰지 않고(수정 시에는 지운다), 수정 기록(editedAt/editedBy)을 남긴다. */
  function openScheduleEditor(opts) {
    const o = opts || {};
    const rec = o.record || null;
    const isEdit = !!rec;
    const fixedKey = o.classKey || SCHED_ALL;
    const targetOptions = C.scheduleClassKeys()
      .map((k) => `<option value="${U.escAttr(k)}"${k === fixedKey ? ' selected' : ''}>${U.esc(C.scheduleScopeLabel(k))}</option>`).join('');
    const targetField = isEdit
      ? `<div class="field"><label>범위</label><input class="input" value="${U.escAttr(C.scheduleScopeLabel(fixedKey))}" disabled /></div>`
      : `<div class="field"><label>범위 *</label><select class="select" id="scEdKey">${targetOptions}</select></div>`;
    U.modal({
      title: isEdit ? '일정 수정' : '일정 추가',
      body: `<div class="form-grid">
        ${targetField}
        <div class="field"><label>제목 *</label><input class="input" id="scEdTitle" maxlength="60" value="${U.escAttr(rec ? rec.title || '' : '')}" placeholder="예: 기말고사 대비 수학 스터디" /></div>
        <div class="form-grid two">
          <div class="field"><label>날짜 *</label><input class="input" id="scEdDate" type="date" value="${U.escAttr(rec ? rec.date || '' : U.todayKey())}" /></div>
          <div class="field"><label>시간</label><input class="input" id="scEdTime" maxlength="20" value="${U.escAttr(rec ? rec.time || '' : '')}" placeholder="예: 방과 후 16:00" /></div>
        </div>
        <div class="field"><label>장소</label><input class="input" id="scEdPlace" maxlength="40" value="${U.escAttr(rec ? rec.place || '' : '')}" placeholder="예: 2층 도서관" /></div>
        <div class="field"><label>내용</label><textarea class="textarea" id="scEdBody" maxlength="600" placeholder="준비물이나 안내 사항">${U.esc(rec ? rec.body || '' : '')}</textarea></div>
        <p class="form-error" id="scEdErr"></p>
      </div>`,
      actions: [
        { label: '취소', className: 'btn-ghost' },
        {
          label: isEdit ? '저장' : '추가', className: 'btn-primary', close: false,
          onClick: async (box, close) => {
            const title = box.querySelector('#scEdTitle').value.trim();
            const date = box.querySelector('#scEdDate').value;
            const err = box.querySelector('#scEdErr');
            const timeV = box.querySelector('#scEdTime').value.trim();
            const placeV = box.querySelector('#scEdPlace').value.trim();
            const bodyV = box.querySelector('#scEdBody').value.trim();
            const keySelect = box.querySelector('#scEdKey');
            const classKey = isEdit ? fixedKey : (keySelect ? keySelect.value : fixedKey);
            if (!title) { err.textContent = '제목을 입력해 주세요.'; return false; }
            if (!date) { err.textContent = '날짜를 선택해 주세요.'; return false; }
            if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { err.textContent = '날짜 형식이 올바르지 않습니다.'; return false; }
            try {
              if (!isEdit) {
                const add = {
                  title, date,
                  authorUid: S().user.uid, authorName: S().profile.name || '관리자', authorRole: S().role,
                  createdAt: Date.now(), deleted: false,
                };
                if (timeV) add.time = timeV;
                if (placeV) add.place = placeV;
                if (bodyV) add.body = bodyV;
                await store.db.push('/schedules/' + classKey, add);
                close();
                U.toast(`${C.scheduleScopeLabel(classKey)} 일정을 추가했습니다.`, 'ok');
                goTo('schedules');
                return;
              }
              const patch = {
                title, date,
                time: timeV || null, place: placeV || null, body: bodyV || null,
                editedAt: Date.now(), editedBy: S().user.uid,
              };
              await store.db.update('/schedules/' + classKey + '/' + rec.key, patch);
              close();
              U.toast('일정을 수정했습니다.', 'ok');
              goTo('schedules');
            } catch (e) { err.textContent = SOP.friendlyError(e); return false; }
          },
        },
      ],
    });
  }

  /* ══ signup approvals ═══════════════════════════════════════════════ */
  function statusBadge(status) {
    if (status === 'pending') return '<span class="badge badge-accent">대기</span>';
    if (status === 'rejected') return '<span class="badge badge-danger">거절</span>';
    return '<span class="badge badge-green">승인</span>';
  }

  /* 대기 중 전원 승인: 진행 상태·마지막 결과는 모듈에 두어 다시 그려도 남긴다. */
  let bulkRunning = false;
  let bulkReport = null;

  function bulkSummaryText(r) {
    if (!r) return '';
    let s = `${r.approved}명 승인 완료`;
    if (r.failed.length) s += `, ${r.failed.length}명 실패`;
    if (r.skipped.length) s += `, ${r.skipped.length}명 건너뜀`;
    return s;
  }

  function bulkReportHtml(r) {
    if (!r) return '';
    const lines = [];
    if (r.error) lines.push(`<div class="hint">시작하지 못했습니다: ${U.esc(r.error)}</div>`);
    r.failed.forEach((f) => lines.push(`<div class="hint mono">실패 · uid ${U.esc(f.uid)}${f.name ? ' (' + U.esc(f.name) + ')' : ''} — ${U.esc(f.reason)}</div>`));
    r.skipped.forEach((f) => lines.push(`<div class="hint mono">건너뜀 · uid ${U.esc(f.uid)} — 이미 ${U.esc(f.status)} 상태</div>`));
    if (!lines.length) return '';
    return `<div class="bulk-report" style="margin:10px 0 4px;padding:9px 11px;border-radius:10px;border:1px solid color-mix(in srgb, var(--line) 80%, transparent);background: color-mix(in srgb, var(--surface-3) 45%, transparent)">${lines.join('')}</div>`;
  }

  function autoApproveCardHtml(on, last) {
    const lastLine = last && last.at
      ? `<br/>마지막 전체 승인: ${U.esc(U.fmtDateTime(last.at))} · ${U.esc(String(last.count || 0))}명`
      : '';
    return `<div class="admin-card" id="autoApproveCard">
      <div class="row" style="align-items:center;gap:12px;flex-wrap:wrap">
        <div class="grow">
          <div style="font-weight:750;font-size:14px;display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            ⚡ 자동 승인 <span class="badge ${on ? 'badge-green' : ''}" id="autoApproveState">${on ? '켜짐 · 가입 즉시 이용' : '꺼짐 · 관리자 승인 후 이용'}</span>
          </div>
          <div class="hint" style="margin-top:4px">켜면 새로 가입한 학생이 <strong>승인 없이 바로</strong> 앱을 씁니다. 끄면 지금처럼 승인 대기실을 거칩니다.</div>
        </div>
        <label class="switch" title="자동 승인 켜기·끄기">
          <input type="checkbox" data-auto-approve aria-label="자동 승인" ${on ? 'checked' : ''} />
          <span></span>
        </label>
      </div>
      <p class="hint" style="margin-top:10px">⚠️ 켜 두면 확인 없이 통과합니다. 평소에는 꺼 두고, 가입이 몰리는 때에만 켜세요. 이 스위치는 관리자만 볼 수 있습니다.${lastLine}</p>
    </div>`;
  }

  function setApprovalBusy(host, busy) {
    $$('[data-approve], [data-reject], [data-auto-approve]', host).forEach((el) => { el.disabled = busy; });
  }

  async function runBulkApprove(host) {
    if (bulkRunning) return null;
    bulkRunning = true;
    bulkReport = null;
    const btn = $('[data-bulk-approve]', host);
    const statusEl = $('#bulkStatus', host);
    const startCount = C.pendingUsers(allUsers).length;
    setApprovalBusy(host, true);
    if (btn) { btn.disabled = true; btn.textContent = `0 / ${startCount} 승인 중…`; }
    if (statusEl) statusEl.textContent = `${startCount}명을 승인하는 중입니다…`;
    try {
      const res = await C.approveAllPendingUsers({
        onProgress: (done, total) => {
          const t = total || startCount;
          if (btn) btn.textContent = `${done} / ${t} 승인 중…`;
          if (statusEl) statusEl.textContent = `${done} / ${t} 승인 중…`;
        },
      });
      bulkReport = res;
      const tail = res.failed.length ? ` · ${res.failed.length}명 실패` : (res.skipped.length ? ` · ${res.skipped.length}명 건너뜀` : '');
      U.toast(`${res.approved}명을 승인했습니다.${tail}`, res.failed.length ? undefined : 'ok');
    } catch (e) {
      bulkReport = { total: startCount, approved: 0, failed: [], skipped: [], error: SOP.friendlyError(e) };
      U.toast(bulkReport.error);
    } finally {
      bulkRunning = false;
    }
    await refreshUsers();
    await C.loadSettings();
    buildNav();
    await renderApprovals(host);
    return bulkReport;
  }

  /* 승인·거절·대기 버튼이 붙는 한 줄.
     actionable=true : 대기 중인 계정 (승인 권한이 있으면 승인·거절)
     그 밖에는 **admin 에게만** 상태 전환 버튼(승인으로 / 거절로 / 대기로)을 보여 준다.
     admin 계정 자신은 어떤 전환 버튼도 붙이지 않는다(거절·대기 불가). */
  function approvalRow(u, actionable) {
    const info = U.parseStudentId(u.studentId);
    const st = u.status || 'approved';
    /* 대기로 되돌린 계정은 지난 자동 승인 배지를 달지 않는다(상태와 어긋나 보이지 않게). */
    const auto = st !== 'pending' && (u.autoApproved === true || u.approvedByRole === 'auto');
    const sidLine = info ? U.esc(info.fullLabel)
      : (u.studentId ? `<span class="mono">${U.esc(String(u.studentId))}</span>`
                     : '<span class="badge badge-danger">학번 미등록</span>');
    const canFlip = S().role === 'admin' && roleOf(u.uid) !== 'admin';
    const flip = (to, label, cls) => `<button class="btn btn-sm ${cls}" type="button" data-flip="${U.escAttr(u.uid)}" data-flip-to="${to}">${label}</button>`;
    let actions = '';
    if (actionable) {
      actions = `<div class="row" style="gap:6px">
        <button class="btn btn-sm btn-primary" type="button" data-approve="${U.escAttr(u.uid)}">승인</button>
        <button class="btn btn-sm btn-ghost" type="button" data-reject="${U.escAttr(u.uid)}">거절</button>
      </div>`;
    } else if (canFlip && st === 'rejected') {
      actions = `<div class="row" style="gap:6px">${flip('approved', '승인으로', 'btn-primary')}${flip('pending', '대기로', 'btn-ghost')}</div>`;
    } else if (canFlip && st === 'approved') {
      actions = `<div class="row" style="gap:6px">${flip('rejected', '거절로', 'btn-ghost')}${flip('pending', '대기로', 'btn-ghost')}</div>`;
    } else if (canFlip && st === 'pending') {
      actions = `<div class="row" style="gap:6px">${flip('approved', '승인으로', 'btn-primary')}${flip('rejected', '거절로', 'btn-ghost')}</div>`;
    }
    return `<div class="row-item" style="flex-wrap:wrap" data-approval-row="${U.escAttr(u.uid)}">
      <div class="grow">
        <div style="font-weight:750;font-size:13.8px">${U.esc(u.name || '이름없음')} ${statusBadge(st)}${auto ? ' <span class="badge">자동</span>' : ''}</div>
        <div class="sub">${sidLine}${u.email ? ' · ' + U.esc(u.email) : ''}</div>
        <div class="sub">${U.esc(U.fmtDateTime(u.createdAt))} 가입</div>
        <div class="sub mono" style="font-size:11px;display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          uid: ${U.esc(u.uid)}
          <button class="btn btn-sm btn-ghost" type="button" data-copy-uid="${U.escAttr(u.uid)}" style="padding:1px 7px;font-size:11px">복사</button>
        </div>
      </div>
      ${actions}
    </div>`;
  }

  /* 승인·거절 버튼 연결 — 승인 탭 목록과 「계정 찾기」 결과, 계정 조회 표에 같이 쓴다.
     after: 동작 뒤 다시 그릴 화면 (기본: 승인 탭). */
  function bindApprovalActions(scope, host, lookup, after) {
    const refreshView = after || (async () => { await refreshUsers(); buildNav(); renderApprovals(host); });
    const findUser = (uid) => (lookup && lookup.find((x) => x.uid === uid))
      || (host.__pending || []).find((x) => x.uid === uid) || allUsers[uid] || {};
    $$('[data-approve]', scope).forEach((btn) => {
      btn.onclick = async () => {
        const uid = btn.dataset.approve;
        const u = findUser(uid);
        btn.disabled = true;
        try {
          await C.setSignupStatus(uid, 'approved');
          U.toast(`${u.name || '학생'} 계정을 승인했습니다.`, 'ok');
          await refreshView();
        } catch (e) { btn.disabled = false; U.toast(SOP.friendlyError(e)); }
      };
    });
    $$('[data-reject]', scope).forEach((btn) => {
      btn.onclick = () => {
        const uid = btn.dataset.reject;
        const u = findUser(uid);
        U.modal({
          title: `가입 거절 · ${u.name || '학생'}`,
          body: `<p class="muted small" style="margin-bottom:12px">거절된 계정은 앱에 들어갈 수 없고, 로그인하면 거절 안내가 보입니다. (다시 승인할 수도 있습니다)</p>
            <div class="form-grid">
              <div class="field"><label>사유 (선택, 학생에게 보입니다)</label><input class="input" id="rjReason" maxlength="80" placeholder="예: 학번이 확인되지 않음" /></div>
              <p class="form-error" id="rjErr"></p>
            </div>`,
          actions: [
            { label: '취소', className: 'btn-ghost' },
            {
              label: '거절', className: 'btn-primary', close: false,
              onClick: async (box, close) => {
                const reason = box.querySelector('#rjReason').value.trim();
                try {
                  await C.setSignupStatus(uid, 'rejected', reason ? { rejectReason: reason } : {});
                  close();
                  U.toast('가입을 거절했습니다.', 'ok');
                  await refreshView();
                } catch (e) { box.querySelector('#rjErr').textContent = SOP.friendlyError(e); return false; }
              },
            },
          ],
        });
      };
    });
  }

  /* 상태 전환 버튼(승인으로 / 거절로 / 대기로) — **admin 전용**.
     직원(subadmin·studentcouncil)에게는 이 버튼이 아예 그려지지 않는다(approvalRow 참고).
     규칙도 직원에게는 pending → approved/rejected 만 열어 두므로, 버튼을 만들어 넣어도 서버가 거부한다. */
  function bindStatusFlips(scope, host, lookup, after) {
    const refreshView = after || (async () => { await refreshUsers(); buildNav(); renderApprovals(host); });
    const findUser = (uid) => (lookup && lookup.find((x) => x.uid === uid))
      || (host.__pending || []).find((x) => x.uid === uid) || allUsers[uid] || {};
    $$('[data-flip]', scope).forEach((btn) => {
      const uid = btn.dataset.flip;
      const to = btn.dataset.flipTo;
      const u = findUser(uid);
      const name = u.name || '학생';
      const label = to === 'approved' ? '승인' : (to === 'rejected' ? '거절' : '대기');
      const run = async (extra, done) => {
        btn.disabled = true;
        try {
          await C.setSignupStatus(uid, to, extra || {});
          U.toast(`${name} 계정을 ${label} 상태로 바꿨습니다.`, 'ok');
          await refreshView();
          return true;
        } catch (e) { btn.disabled = false; if (done) done(SOP.friendlyError(e)); else U.toast(SOP.friendlyError(e)); return false; }
      };
      btn.onclick = () => {
        if (to === 'approved') { run(); return; }
        if (to === 'rejected') {
          U.modal({
            title: `가입 거절로 변경 · ${name}`,
            body: `<p class="muted small" style="margin-bottom:12px">이 계정을 거절 상태로 바꿉니다. 앱에 들어갈 수 없고, 로그인하면 거절 안내가 보입니다.</p>
              <div class="form-grid">
                <div class="field"><label>사유 (선택, 학생에게 보입니다)</label><input class="input" id="flReason" maxlength="80" placeholder="예: 학번이 확인되지 않음" /></div>
                <p class="form-error" id="flErr"></p>
              </div>`,
            actions: [
              { label: '취소', className: 'btn-ghost' },
              {
                label: '거절로 변경', className: 'btn-primary', close: false,
                onClick: async (box, close) => {
                  const reason = box.querySelector('#flReason').value.trim();
                  const ok = await run(reason ? { rejectReason: reason } : null,
                    (msg) => { box.querySelector('#flErr').textContent = msg; });
                  if (ok) close();
                  return false;
                },
              },
            ],
          });
          return;
        }
        /* pending — 자동 승인이 켜져 있으면 다음 로그인에 다시 승인될 수 있음을 알린다. */
        U.confirmDialog({
          title: `대기로 변경 · ${name}`,
          message: '이 계정을 <strong>승인 대기</strong>로 되돌립니다. 계정은 앱을 쓸 수 없게 되고, 승인 명단에 다시 올라갑니다.'
            + (C.autoApproveOn() ? '<br/><br/>⚠️ 지금 <strong>자동 승인</strong>이 켜져 있어, 이 학생이 다시 로그인하면 자동으로 승인됩니다. 자동 승인을 먼저 끄세요.' : ''),
          confirmText: '대기로 변경',
          cancelText: '취소',
        }).then((go) => { if (go) run(); });
      };
    });
  }

  async function renderApprovals(host) {
    if (!C.canApproveSignups()) { host.innerHTML = empty('🔐', '회원가입 승인 권한이 없습니다.'); return; }
    await refreshUsers();
    const pending = pendingList;
    const everyone = C.isAdmin() ? Object.keys(allUsers).map((uid) => ({ uid, ...(allUsers[uid] || {}) })) : [];
    const isAdmin = S().role === 'admin';
    /* 관리자에게는 승인된 계정도 목록에 보여 준다 — 거절·대기로 되돌리는 버튼이 붙는다.
       (기록이 남지 않은 예전 계정도 상태를 바꿀 수 있어야 하므로 statusBy 유무로 거르지 않는다) */
    const decided = everyone
      .filter((u) => u.status === 'rejected' || u.status === 'approved'
        || (isAdmin && u.status !== 'pending' && (u.statusBy || u.approvedBy)))
      .sort((a, b) => (b.statusUpdatedAt || 0) - (a.statusUpdatedAt || 0))
      .slice(0, isAdmin ? 40 : 25);
    const approvedCount = everyone.filter((u) => u.status === 'approved' && (u.statusBy || u.approvedBy)).length;
    const rejectedCount = everyone.filter((u) => u.status === 'rejected').length;
    const toggleOn = C.approvalToggles();
    const autoOn = C.autoApproveOn();
    const myHint = S().role === 'admin'
      ? '관리자는 항상 승인할 수 있습니다. 역할별 승인 권한은 「승인 권한 관리」에서 바꿉니다.'
      : `${U.roleLabel(S().role)} 승인 권한이 켜져 있어 이 탭이 보입니다.`;

    host.innerHTML = panelHead('회원가입 승인', '새로 가입한 학생은 승인 전까지 앱에 들어갈 수 없습니다. 학번·이름을 확인한 뒤 승인해 주세요.') + `
      <div class="stat-row">
        ${stat('승인 대기', String(pending.length), pending.length ? '확인이 필요합니다' : '모두 처리됨', pending.length ? 'accent' : 'sage')}
        ${stat('승인됨', String(approvedCount), '앱에서 승인한 계정', 'sage')}
        ${stat('거절됨', String(rejectedCount), '가입 거절', rejectedCount ? 'lav' : '')}
      </div>
      ${isAdmin ? autoApproveCardHtml(autoOn, (C.settings().signupApproval || {}).lastBulkApprove) : ''}
      ${usersLoadError ? `<div class="admin-card" id="usersLoadErrorCard"><p class="hint">⚠️ 계정 목록(<code>/users</code>)을 불러오지 못했습니다.${usersLoadMessage ? ' — ' + U.esc(usersLoadMessage) : ''}<br/>아래 <strong>계정 찾기</strong>로 학번·UID를 넣으면 바로 승인할 수 있고, 「다시 불러오기」로 다시 읽을 수 있습니다.</p></div>` : ''}
      <div class="admin-card">
        <h3>계정 찾기 <span class="badge">학번 · UID</span></h3>
        <div class="row" style="gap:8px;flex-wrap:wrap">
          <input class="input" id="apvLookup" placeholder="학번 5자리 (예: 10224) 또는 UID" style="max-width:280px" />
          <button class="btn btn-primary" type="button" id="apvLookupBtn">찾기</button>
          <button class="btn btn-ghost" type="button" data-retry-users>다시 불러오기</button>
        </div>
        <p class="hint" style="margin-top:6px">대기 목록에 보이지 않는 계정도 학번·UID로 찾아 바로 승인·거절할 수 있습니다.${isAdmin ? ' 승인·거절된 계정은 여기서 상태를 되돌릴 수 있습니다.' : ''}</p>
        <div id="apvLookupResult" style="margin-top:10px"></div>
      </div>
      <div class="admin-card">
        <h3>승인 대기 <span class="badge badge-accent">${pending.length}</span></h3>
        <div class="row" style="gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:10px">
          ${isAdmin ? `<button class="btn btn-primary" type="button" data-bulk-approve ${pending.length && !bulkRunning ? '' : 'disabled'}>대기 중 ${pending.length}명 전체 승인</button>` : ''}
          <span class="muted" id="bulkStatus" style="font-size:12.3px">${bulkSummaryText(bulkReport)}</span>
        </div>
        ${isAdmin ? bulkReportHtml(bulkReport) : ''}
        <div class="list" style="gap:8px" id="apvPendingList">
          ${pending.length ? pending.map((u) => approvalRow(u, true)).join('') : empty('✅', '대기 중인 가입 신청이 없습니다.')}
        </div>
        <p class="hint" style="margin-top:12px">${U.esc(myHint)}${isAdmin ? ' 전체 승인은 관리자만 쓸 수 있습니다.' : ''}</p>
      </div>
      <div class="admin-card">
        <h3>최근 승인·거절 <span class="badge">${decided.length}</span></h3>
        <div class="list" style="gap:8px">
          ${decided.length ? decided.map((u) => approvalRow(u, false)).join('') : '<p class="hint">아직 처리한 기록이 없습니다.</p>'}
        </div>
        <p class="hint" style="margin-top:12px">${isAdmin
          ? '관리자는 <strong>승인 · 거절 · 대기</strong> 사이를 자유롭게 바꿀 수 있습니다. 관리자 계정은 거절·대기로 바꿀 수 없습니다.'
          : '상태를 되돌리는 것은 관리자만 할 수 있습니다.'}</p>
      </div>`;

    $$('[data-copy-uid]', host).forEach((btn) => {
      btn.onclick = async () => {
        const ok = await U.copyText(btn.dataset.copyUid);
        U.toast(ok ? 'UID를 복사했습니다.' : '복사하지 못했습니다. 길게 눌러 선택해 주세요.', ok ? 'ok' : undefined);
      };
    });

    /* 승인·거절 버튼 — 목록과 찾기 결과를 함께 처리한다. */
    host.__pending = pending;
    bindApprovalActions(host, host, null);
    /* 상태 전환(승인으로·거절로·대기로) — admin 의 화면에만 버튼이 그려진다. */
    bindStatusFlips(host, host, null);

    /* 다시 불러오기 — 목록이 비었거나 읽기 실패 안내가 똈을 때 */
    $$('[data-retry-users]', host).forEach((btn) => {
      btn.onclick = async () => {
        btn.disabled = true;
        btn.textContent = '불러오는 중…';
        try { await refreshUsers(); await C.loadSettings(); buildNav(); } catch (e) { /* 아래 재그리기에서 안내 */ }
        await renderApprovals(host);
      };
    });

    /* 계정 찾기 — 학번 5자리 또는 UID 로 계정을 콕 집어 승인·거절. */
    const lookupInput = $('#apvLookup', host);
    const lookupBtn = $('#apvLookupBtn', host);
    const lookupRun = async () => {
      const box = $('#apvLookupResult', host);
      const raw = (lookupInput && lookupInput.value || '').trim();
      if (!box) return;
      if (!raw) { box.innerHTML = '<p class="hint">학번 5자리 또는 UID를 입력해 주세요.</p>'; return; }
      box.innerHTML = '<p class="hint">찾는 중…</p>';
      let uid = null;
      let readErr = '';
      try {
        if (/^\d{5}$/.test(raw)) uid = await store.db.get('/studentIds/' + raw);
        else uid = raw;
      } catch (e) { readErr = SOP.friendlyError(e); }
      if (!uid) {
        box.innerHTML = `<p class="hint">${readErr ? '⚠️ ' + U.esc(readErr) : `학번 <b class="mono">${U.esc(raw)}</b> 로 등록된 계정을 찾지 못했습니다.`}</p>`;
        return;
      }
      let profile = null;
      try { profile = await store.db.get('/users/' + uid); }
      catch (e) { readErr = SOP.friendlyError(e); }
      if (!profile) {
        box.innerHTML = `<p class="hint">UID <b class="mono">${U.esc(uid)}</b> 의 계정 정보를 읽지 못했습니다.${readErr ? ' (' + U.esc(readErr) + ')' : ' (아직 프로필이 없을 수 있습니다)'}</p>`;
        return;
      }
      const row = Object.assign({}, profile, { uid, status: profile.status || 'approved' });
      /* 대기 중인 계정만 승인·거절 버튼. 승인·거절된 계정은 아래 상태 전환 버튼(admin)으로 바꾼다. */
      const actionable = row.status === 'pending';
      const stateHint = row.status === 'approved' ? '<p class="hint">이미 승인된 계정입니다.</p>'
        : (row.status === 'rejected' ? '<p class="hint">거절된 계정입니다.</p>' : '');
      box.innerHTML = `<div class="list" style="gap:8px">${approvalRow(row, actionable)}</div>` + stateHint;
      bindApprovalActions(box, host, [row]);
      bindStatusFlips(box, host, [row]);
      $$('[data-copy-uid]', box).forEach((btn) => {
        btn.onclick = async () => { await U.copyText(btn.dataset.copyUid); U.toast('UID를 복사했습니다.', 'ok'); };
      });
    };
    if (lookupBtn) lookupBtn.onclick = lookupRun;
    if (lookupInput) lookupInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); lookupRun(); } });

    /* 유령 행 정리 등으로 대기 수가 바뀌었으면 사이드바 배지도 즉시 맞춘다. */
    buildNav();

    const bulkBtn = $('[data-bulk-approve]', host);
    if (bulkBtn) {
      bulkBtn.onclick = async () => {
        if (bulkRunning) return;
        const n = C.pendingUsers(allUsers).length;
        if (!n) { U.toast('대기 중인 가입 신청이 없습니다.'); return; }
        const go = await U.confirmDialog({
          title: '대기 중 전원 승인',
          message: `대기 중인 <strong>${n}명</strong>을 한 번에 승인합니다.<br/>` +
            '승인은 나중에 개별적으로 거절로 되돌릴 수 있지만, 한 번에 되돌리는 기능은 없습니다.',
          confirmText: `${n}명 전체 승인`,
          cancelText: '취소',
        });
        if (go) await runBulkApprove(host);
      };
    }

    const autoInput = $('[data-auto-approve]', host);
    if (autoInput) {
      autoInput.onchange = async () => {
        const next = autoInput.checked;
        autoInput.disabled = true;
        try {
          await C.setAutoApprove(next);
          U.toast(next ? '자동 승인을 켰습니다. 새 가입은 승인 없이 바로 이용합니다.' : '자동 승인을 껐습니다. 이제 관리자 승인 후 이용합니다.', 'ok');
          await refreshUsers();
          buildNav();
          await renderApprovals(host);
        } catch (e) {
          autoInput.checked = !next;
          autoInput.disabled = false;
          U.toast(SOP.friendlyError(e));
        }
      };
    }

  }

  /* ══ 가입 승인 권한 — 「권한 관리」 안의 카드 (2026-12-14 통합) ════════
     예전 독립 탭 「승인 권한 관리」 의 내용을 그대로 옮겼다. 저장 위치도 그대로
     (/settings/signupApproval/roles/{역할}) 라서 규칙·기존 화면과 호환된다.
     역할별 토글은 권한 표의 다른 행과 같은 data-cap 핸들러를 쓴다(approvals_status). */
  function approvalCardHtml() {
    const cap = capList().find((c) => c.key === 'approvals_status');
    const auto = C.autoApproveOn();
    const roleRow = (role, label, desc) => {
      const on = cap ? capValue(cap, role) === true : false;
      return `<div class="row-item">
        <span class="avatar role-${role}">${U.esc(U.initials(label))}</span>
        <div class="grow"><div style="font-weight:700;font-size:13.6px">${U.esc(label)} 승인 권한</div>
          <div class="sub">${U.esc(desc)}</div></div>
        <label class="switch" aria-label="${U.escAttr(label)} 승인 권한">
          <input type="checkbox" data-cap="approvals_status:${role}" aria-label="${U.escAttr(label)} 승인 권한" ${on ? 'checked' : ''} />
          <span></span>
        </label>
      </div>`;
    };
    return `<div class="admin-card" id="approvalPermCard">
      <h3>회원가입 승인 <span class="badge badge-accent">권한 관리</span></h3>
      <p class="hint" style="margin-bottom:10px">역할별로 가입 신청을 승인·거절할 수 있는지 정합니다. 끄면 그 역할은 「회원가입 승인」 탭이 사라지고, 규칙에서도 승인 쓰기가 거부됩니다.</p>
      <div class="list" style="gap:8px">
        <div class="row-item">
          <span class="avatar role-admin">${U.esc(U.initials('관리자'))}</span>
          <div class="grow"><div style="font-weight:700;font-size:13.6px">관리자 승인 권한</div>
            <div class="sub">항상 승인할 수 있습니다. 끌 수 없습니다.</div></div>
          <span class="badge badge-accent">✔ 항상</span>
        </div>
        ${roleRow('subadmin', '부관리자', '켜면 부관리자도 가입 신청을 승인·거절할 수 있습니다.')}
        ${roleRow('studentcouncil', '학생회', '켜면 학생회도 가입 신청을 승인·거절할 수 있습니다.')}
      </div>
      <div class="row-item" style="margin-top:10px">
        <span style="font-size:17px">⚡</span>
        <div class="grow"><div style="font-weight:700;font-size:13.6px">자동 승인</div>
          <div class="sub">켜 두면 새로 가입한 학생이 승인 절차 없이 바로 들어옵니다. (관리자 전용 · ${auto ? '현재 켜짐' : '현재 꺼짐'})</div></div>
        <label class="switch" title="관리자만 바꿀 수 있습니다.">
          <input type="checkbox" data-auto-approve aria-label="자동 승인" ${auto ? 'checked' : ''} />
          <span></span>
        </label>
      </div>
      <p class="hint" style="margin-top:12px">
        · <strong>관리자(admin)는 항상 승인</strong>할 수 있습니다.<br/>
        · 역할 자체(누가 부관리자·학생회인지)는 <strong>Firebase Console에서만</strong> 바꿀 수 있습니다. 여기서는 승인 권한만 켜고 끕니다.<br/>
        · 토글을 끄면 이미 열려 있는 화면에서도 다음 새로고침부터 승인 탭이 사라집니다.
      </p>
    </div>`;
  }

  /* ══ 관리자 권한 관리 (중앙 설정 · 실시간) ═════════════════════════════
     탭 접근뿐 아니라 **동작(권한)** 까지 한 화면에서 역할별로 정한다.
       · 콘솔 접근 : 그 탭을 볼 수 있는가
       · 운영 권한 : 탭 안에서 실제로 할 수 있는 일 (공지 전송, 승인, 답변, 차단 …)
       · 관리자 전용 : 어떤 역할에도 열 수 없음 (토글 자체를 만들지 않음)
     admin 은 항상 ON 이고 끌 수 없다. 저장은 /settings/adminTabAccess/{키}/{역할} 또는
     기존 권한 노드(승인·답변·운영기록·ON톡)를 그대로 쓴다. */
  const CAP_GROUPS = [
    { key: 'view', label: '콘솔 접근', hint: '관리자 콘솔의 탭을 볼 수 있는 역할' },
    { key: 'action', label: '운영 권한', hint: '탭 안에서 실제로 할 수 있는 일' },
    { key: 'fixed', label: '관리자 전용 (고정)', hint: '어떤 역할에도 열 수 없습니다' },
  ];

  /* 관리자 전용 — 토글을 만들지 않고 — 로 표시한다. 규칙도 admin 만 허용한다. */
  const FIXED_CAPS = [
    { key: 'perm_settings', group: 'fixed', label: '권한 설정', desc: '권한 관리 · 가입 승인 카드 화면 자체' },
    { key: 'access_logs', group: 'fixed', label: '접속 기록 조회', desc: 'IP·방문 로그 (/access) — 규칙에서 admin 전용' },
    { key: 'access_restrict', group: 'fixed', label: '학급·학년 이용 제한', desc: '반·학년 전체 차단 (/restrictions)' },
    { key: 'accounts_list', group: 'fixed', label: '계정 조회·설정', desc: '전체 계정 목록 · 학교 이름/링크 설정 — admin 전용' },
    { key: 'userlimits', group: 'fixed', label: '학생별 탭 제한', desc: 'UID별 탭 차단 — admin 전용' },
    { key: 'ontalk_view', group: 'fixed', label: 'ON톡 대화 열람', desc: '방 대화 실시간 보기 — 규칙에서 admin 전용' },
    { key: 'ontalk_delete', group: 'fixed', label: 'ON톡 방 삭제·복구', desc: '규칙에서 admin 전용' },
    { key: 'roles', group: 'fixed', label: '역할(role) 변경', desc: 'Firebase Console 에서만' },
  ];

  /* 학생회에게는 토글 자체를 만들지 않는 탭 (관리·민감). 규칙도 studentcouncil:true 를 거부한다. */
  const VIEW_CAP_RISK = {
    schedules: '켜면 그 역할이 전교·전 학년·전 반 스케줄을 추가·수정·삭제할 수 있습니다.',
    messages: '켜면 그 역할이 전체 쪽지를 보내고 보낸 쪽지 목록을 볼 수 있습니다.',
    accounts: '켜면 전체 학생의 이름·학번·이메일 목록을 볼 수 있습니다. (지금은 admin 전용)',
    screentime: '켜면 그 역할이 전체 이용 한도·기간 제한을 바꿀 수 있습니다.',
    userlimits: '켜면 그 역할이 자기보다 낮은 계정의 탭을 제한할 수 있습니다.',
    settings: '켜면 그 역할이 학교 이름·링크를 바꿀 수 있습니다.',
    timetable: '켜면 그 역할이 허용 학교·차단 반을 바꿀 수 있습니다.',
    tabs: '켜면 그 역할이 학생 포털 탭을 끌 수 있습니다.',
  };

  /* 동작(권한) — source 가 있으면 기존 권한 노드를 그대로 읽고 쓴다(단일 출처).
     2026-12-12 — 기본값은 전부 **꺼짐**. 역할별로 실제 데이터 노드를 같은 키로 막는다. */
  const ACTION_CAPS = [
    { key: 'notices_send', group: 'action', label: '공지 작성·전송', desc: '새 공지를 씁니다. (공지 탭 접근과 별개)', roles: ['subadmin', 'studentcouncil'] },
    { key: 'notices_edit', group: 'action', label: '공지 수정', desc: '이미 올라온 공지의 내용을 고칩니다.', roles: ['subadmin', 'studentcouncil'] },
    { key: 'notices_delete', group: 'action', label: '공지 삭제·복구', desc: '공지를 내리거나 되살립니다.', roles: ['subadmin'] },
    { key: 'approvals_status', group: 'action', label: '회원가입 승인·거절', desc: '가입 신청을 승인하거나 거절합니다.', source: 'signup', roles: ['subadmin', 'studentcouncil'] },
    { key: 'suggestions_reply', group: 'action', label: '건의함 답변', desc: '건의에 답변을 달고 상태를 바꿉니다.', source: 'reply', roles: ['subadmin', 'studentcouncil'] },
    { key: 'suggestions_delete', group: 'action', label: '건의 삭제·복구', desc: '건의를 내리거나 되살립니다.', roles: ['subadmin'] },
    { key: 'studentids_index', group: 'action', label: '학번 색인 수정', desc: '학번↔계정 연결을 직접 고칩니다.', roles: ['subadmin'] },
    { key: 'studentids_requests', group: 'action', label: '학번 변경 요청 처리', desc: '학생이 올린 학번 변경 요청을 승인·거절합니다.', roles: ['subadmin', 'studentcouncil'] },
    { key: 'access_ban', group: 'action', label: '계정·IP 차단·해제', desc: '차단 기록을 만들고 해제합니다.', roles: ['subadmin'] },
    { key: 'access_timeout', group: 'action', label: '이용 시간 제한', desc: '로그인을 정해진 시간 동안 막습니다.', roles: ['subadmin'] },
    { key: 'ontalk_approve', group: 'action', label: 'ON톡 개설 승인·거절', desc: '새 채팅방 개설을 승인하거나 거절합니다.', source: 'ontalk', roles: ['subadmin', 'studentcouncil'] },
    { key: 'ontalk_suspend', group: 'action', label: 'ON톡 중지·해제', desc: '채팅방을 중지하거나 다시 엽니다. (관리자 개설 방 제외)', roles: ['subadmin'] },
    { key: 'ontalk_restrict', group: 'action', label: 'ON톡 이용 제한', desc: '특정 계정·IP의 ON톡 이용을 막습니다.', roles: ['subadmin'] },
    { key: 'schedule_moderate', group: 'action', label: '스케줄 게시물 관리', desc: '학생 스케줄 글을 삭제·복구합니다.', roles: ['subadmin'] },
    { key: 'info_moderate', group: 'action', label: '정보 공유 글 관리', desc: '정보 공유 글을 삭제·복구합니다.', roles: ['subadmin'] },
    { key: 'chat_moderate', group: 'action', label: '채팅 메시지 관리', desc: '전학년 채팅 메시지를 삭제합니다.', roles: ['subadmin'] },
    { key: 'reels_moderate', group: 'action', label: '릴스 게시물 관리', desc: '릴스 글을 삭제·복구합니다.', roles: ['subadmin'] },
    { key: 'timetable_edit', group: 'action', label: '시간표 직접 수정', desc: '컴시간 시간표의 칸(과목·선생님)을 수기로 고칩니다. (관리자 콘솔 → 시간표 설정)', roles: ['subadmin'] },
    { key: 'audit', group: 'action', label: '운영 기록 열람', desc: '부관리자·학생회의 활동 기록을 읽습니다. (관리자 기록은 제외)', source: 'moderation', roles: ['subadmin'], defaultOff: true },
  ];

  function viewCaps() {
    return SECTIONS.filter((sec) => !sec.locked && sec.key !== 'audit' && VIEW_FIXED_ADMIN.indexOf(sec.key) < 0).map((sec) => {
      const roles = VIEW_SUBADMIN_ONLY.indexOf(sec.key) >= 0 ? ['subadmin'] : ['subadmin', 'studentcouncil'];
      return {
        key: sec.key, group: 'view', label: sec.label, desc: sec.desc, icon: sec.icon,
        view: sec, roles, risk: VIEW_CAP_RISK[sec.key] || '',
      };
    });
  }

  function capList() {
    return viewCaps().concat(ACTION_CAPS, FIXED_CAPS);
  }

  function capValue(cap, role) {
    if (role === 'admin') return true;
    if (cap.fixed) return null;
    if (!cap.roles || cap.roles.indexOf(role) < 0) return null;     // 셀 자체를 만들지 않음
    if (cap.source === 'signup') return C.approvalToggles()[role] === true;
    if (cap.source === 'reply') return C.suggestionReplyToggles()[role] === true;
    if (cap.source === 'moderation') return C.moderationViewOn();
    if (cap.source === 'ontalk') {
      const roles = (C.ontalkCfg() || {}).roles || {};
      return roles[role] === true;
    }
    /* 기본값은 꺼짐 — 값이 없으면(null) false. 예외 없이 명시적 true 만 허용. */
    return C.adminTabAccessValue(cap.key, role) === true;
  }
  function capExplicit(cap, role) {
    if (cap.fixed || cap.source) return false;
    return typeof C.adminTabAccessValue(cap.key, role) === 'boolean';
  }

  async function capSet(cap, role, on) {
    if (S().role !== 'admin') throw new Error('권한은 관리자만 바꿀 수 있습니다.');
    if (cap.source === 'signup') {
      await store.db.set('/settings/signupApproval/roles/' + role, on === true);
      await C.loadSettings();
    } else if (cap.source === 'reply') {
      await store.db.set('/settings/suggestionReply/roles/' + role, on === true);
      await C.loadSettings();
    } else if (cap.source === 'moderation') {
      if (role !== 'subadmin') throw new Error('운영 기록은 부관리자까지만 열 수 있습니다.');
      await store.db.set('/settings/moderationView/subadmin', on === true);
      await C.loadSettings();
    } else if (cap.source === 'ontalk') {
      await store.db.set('/ontalk/settings/roles/' + role, on === true);
      await C.ontalk.loadSettings();
    } else {
      await C.setAdminTabAccess(cap.key, role, on === true);
    }
    buildNav();
  }

  function capCell(cap, role) {
    if (role === 'admin') return '<td><span class="badge badge-accent">✔ 항상</span></td>';
    if (cap.fixed) return '<td><span class="muted" title="관리자 전용입니다">—</span></td>';
    if (!cap.roles || cap.roles.indexOf(role) < 0) {
      return '<td><span class="muted" title="이 역할에는 열 수 없습니다 (규칙에서도 거부)">—</span></td>';
    }
    const on = capValue(cap, role) === true;
    return `<td style="white-space:nowrap">
      <label class="switch"><input type="checkbox" data-cap="${cap.key}:${role}"
        aria-label="${U.escAttr(cap.label)} · ${U.escAttr(U.roleLabel(role))}" ${on ? 'checked' : ''} /><span></span></label>
      ${capExplicit(cap, role) ? `<button class="btn btn-sm btn-ghost" type="button" data-cap-reset="${cap.key}:${role}" title="기본값으로 되돌리기">↺</button>` : ''}
    </td>`;
  }

  function capGroupCard(groupKey) {
    const g = CAP_GROUPS.find((x) => x.key === groupKey);
    /* 가입 승인(approvals_status) 은 「회원가입 승인」 카드에서 따로 보여 준다 — 같은 토글이 두 번 나오지 않게. */
    const rows = capList().filter((c) => c.group === groupKey && c.key !== 'approvals_status');
    const headers = ['권한', '관리자', '부관리자', '학생회'];
    return `<div class="admin-card">
      <h3>${U.esc(g.label)} <span class="badge">${rows.length}</span></h3>
      <p class="hint" style="margin-bottom:10px">${U.esc(g.hint)}</p>
      <div class="table-wrap"><table class="table cap-table">
        <thead><tr>${headers.map((h) => `<th>${U.esc(h)}</th>`).join('')}</tr></thead>
        <tbody>
          ${rows.map((cap) => `<tr>
            <td><div style="display:flex;gap:8px;align-items:center">
              <span style="font-size:15px">${cap.icon || (groupKey === 'fixed' ? '🔒' : '⚙️')}</span>
              <div><div style="font-weight:700;font-size:13.2px">${U.esc(cap.label)}${cap.risk ? ` <span class="badge badge-accent" title="${U.escAttr(cap.risk)}">주의</span>` : ''}</div>
                <div class="sub">${U.esc(cap.desc || '')}</div></div>
            </div></td>
            ${capCell(cap, 'admin')}${capCell(cap, 'subadmin')}${capCell(cap, 'studentcouncil')}
          </tr>`).join('')}
        </tbody>
      </table></div>
    </div>`;
  }

  async function renderTabAccess(host) {
    await C.loadSettings().catch(() => {});
    await C.ontalk.loadSettings().catch(() => {});
    host.innerHTML = panelHead('권한 관리',
      '역할별로 가입 승인·콘솔 탭·동작 권한을 한 곳에서 정합니다. 모든 권한은 기본이 꺼짐이고, 바뀐 내용은 접속 중인 화면에 새로고침 없이 적용됩니다.') +
      approvalCardHtml() + capGroupCard('view') + capGroupCard('action') + capGroupCard('fixed') + `
      <div class="admin-card">
        <p class="hint">
          · <strong>관리자(admin)는 항상 가능</strong>하고, 어떤 역할도 관리자를 막을 수 없습니다. (<span class="badge badge-accent">✔ 항상</span>)<br/>
          · <strong>기본값은 모두 꺼짐(OFF)</strong>입니다. 토글을 직접 켠 권한만 적용되고, ↺ 를 누르면 꺼짐으로 돌아갑니다.<br/>
          · <strong>—</strong> 는 그 역할에 열 수 없는 권한입니다. 토글을 만들지 않고, 규칙도 <code>studentcouncil: true</code> 같은 쓰기를 거부합니다.<br/>
          · 탭을 꺼도 그 안의 <strong>동작 권한</strong>은 따로입니다(예: 공지 탭은 보되 작성은 못 하게).<br/>
          · <strong>스케줄 관리</strong>를 켠 역할은 콘솔에서 전교·전 학년·전 반 일정을 <strong>조회하고 추가·수정·삭제</strong>할 수 있습니다.
        </p>
      </div>`;

    const autoInput = $('[data-auto-approve]', host);
    if (autoInput) {
      autoInput.onchange = async () => {
        const next = autoInput.checked;
        autoInput.disabled = true;
        try {
          await C.setAutoApprove(next);
          await C.loadSettings();
          buildNav();
          U.toast(next ? '자동 승인을 켰습니다. 새 가입은 승인 없이 바로 이용합니다.' : '자동 승인을 껐습니다. 이제 관리자 승인 후 이용합니다.', 'ok');
          await renderTabAccess(host);
        } catch (e) {
          autoInput.checked = !next;
          autoInput.disabled = false;
          U.toast(SOP.friendlyError(e));
        }
      };
    }

    $$('[data-cap]', host).forEach((input) => {
      input.onchange = async () => {
        if (S().role !== 'admin') { input.checked = !input.checked; U.toast('권한은 관리자만 바꿀 수 있습니다.'); return; }
        const [key, role] = input.dataset.cap.split(':');
        const cap = capList().find((c) => c.key === key);
        if (!cap) { input.checked = !input.checked; return; }
        const next = input.checked;
        input.disabled = true;
        try {
          await capSet(cap, role, next);
          U.toast(`${U.roleLabel(role)} · ${cap.label} ${next ? '허용' : '해제'}`, 'ok');
          await renderTabAccess(host);
        } catch (e) {
          input.checked = !next;
          input.disabled = false;
          U.toast(SOP.friendlyError(e));
        }
      };
    });
    $$('[data-cap-reset]', host).forEach((btn) => {
      btn.onclick = async () => {
        const [key, role] = btn.dataset.capReset.split(':');
        btn.disabled = true;
        try {
          await C.clearAdminTabAccess(key, role);
          U.toast('기본값으로 되돌렸습니다.', 'ok');
          await renderTabAccess(host);
        } catch (e) { btn.disabled = false; U.toast(SOP.friendlyError(e)); }
      };
    });
  }

  /* 실시간 변경 시 토글만 다시 맞춘다(입력 중인 화면을 새로 그리지 않는다). */
  function syncTabAccessControls() {
    $$('[data-cap]').forEach((input) => {
      const [key, role] = input.dataset.cap.split(':');
      const cap = capList().find((c) => c.key === key);
      if (!cap || cap.fixed || !cap.roles || cap.roles.indexOf(role) < 0) return;
      input.checked = capValue(cap, role) === true;
    });
  }

  /* /settings·/ontalk/settings 가 다른 곳(다른 관리자 창)에서 바뀌어도 실시간 반영. */
  let settingsWatchOff = [];
  function startPermissionWatch() {
    stopPermissionWatch();
    const refresh = async () => {
      await C.loadSettings().catch(() => {});
      await C.ontalk.loadSettings().catch(() => {});
      if (!S().user || !C.isStaff() || $('#shell').hidden) return;
      buildNav();
      if (current === 'tabAccess') syncTabAccessControls();
    };
    settingsWatchOff.push(store.db.watch('/settings', (value) => {
      C.state.settings = C.mergeSettings(value);
      C.state.tabAccess = (value && value.adminTabAccess) || {};
      refresh();
    }));
    settingsWatchOff.push(store.db.watch('/ontalk/settings', () => refresh()));
  }
  function stopPermissionWatch() {
    settingsWatchOff.forEach((off) => { try { off(); } catch (e) {} });
    settingsWatchOff = [];
  }

  /* ══ tabs ════════════════════════════════════════════════════════════ */
  async function renderTabs(host) {
    await C.loadSettings();
    const tabs = C.settings().tabs || {};
    const rows = C.TABS.filter((t) => t.key !== 'admin');
    host.innerHTML = panelHead('탭 관리', '학생 포털의 탭과 기능을 켜고 끕니다. 관리자가 끈 탭은 부관리자가 다시 켤 수 없습니다.') + `
      <div class="admin-card">
        <div class="list" style="gap:8px">
          ${rows.map((t) => {
            const conf = tabs[t.key] || { enabled: true };
            const enabled = conf.enabled !== false;
            const adminTaken = conf.updatedByRole === 'admin' && S().role !== 'admin';
            const adminLock = (conf.disabledByRole === 'admin' && S().role !== 'admin') || adminTaken;
            const features = ['schedule', 'info', 'chat', 'reels', 'ontalk'].includes(t.key);
            return `<div class="row-item" style="flex-wrap:wrap">
              <span style="font-size:17px">${t.icon}</span>
              <div class="grow"><div style="font-weight:700;font-size:13.6px">${U.esc(t.label)}</div>
                <div class="sub">${U.esc(t.desc)}${!enabled ? ` · <span style="color:var(--danger)">중지됨 (${U.roleLabel(conf.disabledByRole || 'admin')})</span>` : ''}</div></div>
              ${features ? `<div class="pill-row" style="gap:10px">
                ${t.key === 'chat' || t.key === 'ontalk' ? featureToggle(t.key, 'send', t.key === 'chat' ? '메시지 보내기' : '메시지 보내기', conf) : featureToggle(t.key, 'write', '쓰기', conf)}
              </div>` : ''}
              <label class="switch" title="${adminLock ? '관리자가 설정한 탭은 관리자만 바꿀 수 있습니다.' : ''}">
                <input type="checkbox" data-tab-toggle="${t.key}" aria-label="${U.escAttr(t.label)} 탭 사용" ${enabled ? 'checked' : ''} ${adminLock ? 'disabled' : ''} />
                <span></span>
              </label>
            </div>`;
          }).join('')}
        </div>
        <p class="hint" style="margin-top:12px">탭을 끄면 학생 화면에서 즉시 사라집니다. (홈은 항상 유지 권장)</p>
      </div>`;

    $$('[data-tab-toggle]', host).forEach((input) => {
      input.onchange = async () => {
        const key = input.dataset.tabToggle;
        const conf = tabs[key] || {};
        const enable = input.checked;
        if (S().role !== 'admin' && (conf.updatedByRole === 'admin' || (enable && conf.disabledByRole === 'admin'))) {
          input.checked = !enable;
          U.toast('관리자가 설정한 탭은 관리자만 바꿀 수 있습니다.');
          return;
        }
        try {
          if (enable) await store.db.update('/settings/tabs/' + key, {
            enabled: true, disabledBy: null, disabledByRole: null, disabledAt: null,
            updatedBy: S().user.uid, updatedByRole: S().role, updatedAt: Date.now(),
          });
          else await store.db.update('/settings/tabs/' + key, {
            enabled: false, disabledBy: S().user.uid, disabledByRole: S().role, disabledAt: Date.now(),
            updatedBy: S().user.uid, updatedByRole: S().role, updatedAt: Date.now(),
          });
          await C.loadSettings();
          U.toast(enable ? '탭을 켰습니다.' : '탭을 껐습니다.', 'ok');
          renderTabs(host);
        } catch (e) { input.checked = !input.checked; U.toast(SOP.friendlyError(e)); }
      };
    });

    $$('[data-feature-toggle]', host).forEach((input) => {
      input.onchange = async () => {
        const [tab, feature] = input.dataset.featureToggle.split(':');
        try {
          await store.db.update('/settings/tabs/' + tab + '/features', { [feature]: input.checked });
          await store.db.update('/settings/tabs/' + tab, { updatedBy: S().user.uid, updatedByRole: S().role, updatedAt: Date.now() });
          await C.loadSettings();
          U.toast('기능 설정을 저장했습니다.', 'ok');
        } catch (e) { input.checked = !input.checked; U.toast(SOP.friendlyError(e)); }
      };
    });
  }

  function featureToggle(tab, feature, label, conf) {
    const on = !(conf.features && conf.features[feature] === false);
    return `<label class="checkline" style="font-size:12px"><input type="checkbox" data-feature-toggle="${tab}:${feature}" ${on ? 'checked' : ''}/> ${label}</label>`;
  }

  /* ══ student ids ═════════════════════════════════════════════════════ */
  async function renderStudentIds(host) {
    const requestsRaw = (await store.db.get('/studentIdRequests').catch(() => ({}))) || {};
    const requests = Object.keys(requestsRaw).map((uid) => ({ uid, ...requestsRaw[uid] }))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const pending = requests.filter((r) => r.status === 'pending');
    const annual = C.settings().annualStudentIdReset || {};
    const canEdit = C.capOn('studentids_index');
    const canRequests = C.capOn('studentids_requests');
    /* 요청자 역할을 한 건씩 읽는다 — /roles 목록은 admin 만 읽을 수 있어서다.
       읽기가 거부되면(null) 관리자 계정이므로, 목록에서 감추고 처리 버튼도 주지 않는다. */
    const roleMap = {};
    await Promise.all(requests.slice(0, 30).map(async (r) => {
      roleMap[r.uid] = r.uid === (S().user && S().user.uid) ? S().role : await C.getRole(r.uid);
    }));
    const visibleRequests = requests.filter((r) => C.isAdmin() || roleMap[r.uid] !== null);
    const canHandleReq = (r) => C.isAdmin() || (roleMap[r.uid] !== null && roleMap[r.uid] !== undefined
      && C.rank(S().role) > C.rank(roleMap[r.uid] || 'user'));

    host.innerHTML = panelHead('학번 관리', '학번을 조회·수정하고, 학생이 요청한 학번 변경을 승인합니다.') + `
      <div class="admin-grid">
        <div class="admin-card">
          <h3>학번으로 계정 조회</h3>
          <div class="sid-lookup">
            <input class="input" id="sidLookup" maxlength="5" inputmode="numeric" placeholder="10224" />
            <button class="btn btn-primary" type="button" id="sidLookupBtn">조회</button>
          </div>
          <div id="sidLookupResult" style="margin-top:12px"></div>
        </div>
        <div class="admin-card">
          <h3>연간 학번 일괄 변경</h3>
          <p class="hint">진급 시즌에 모든 학생에게 새 학번을 요청합니다.${annual.active ? `<br/><strong>진행 중 · ${annual.year}년</strong> (${U.esc(U.fmtDate(annual.at))} 시작)` : ''}</p>
          <div class="row" style="margin-top:12px;gap:8px;flex-wrap:wrap">
            ${S().role === 'admin' ? (annual.active
              ? `<button class="btn btn-ghost" type="button" id="annualStop">요청 종료</button>`
              : `<button class="btn btn-primary" type="button" id="annualStart">학번 변경 요청 시작</button>`) : '<span class="badge">관리자만 가능</span>'}
          </div>
        </div>
      </div>

      <div class="admin-card">
        <h3>학번 변경 요청 <span class="badge badge-accent">${visibleRequests.filter((r) => r.status === 'pending').length} 대기</span></h3>
        <div class="list" style="gap:8px">
          ${visibleRequests.length ? visibleRequests.slice(0, 30).map((r) => `
            <div class="row-item">
              <div class="grow">
                <div style="font-weight:700;font-size:13.6px">${U.esc(r.name || userLabel(r.uid))}
                  <span class="badge">${U.esc(r.currentId || '—')} → ${U.esc(r.requestedId)}</span>
                  ${r.status === 'approved' ? '<span class="badge badge-green">승인</span>' : r.status === 'rejected' ? '<span class="badge badge-danger">거절</span>' : '<span class="badge badge-accent">대기</span>'}
                </div>
                <div class="sub">${U.esc(r.reason || '사유 없음')} · ${U.esc(U.rel(r.createdAt))}</div>
              </div>
              ${r.status === 'pending' && canRequests && canHandleReq(r) ? `
                <button class="btn btn-sm btn-primary" type="button" data-req-approve="${U.esc(r.uid)}">승인</button>
                <button class="btn btn-sm btn-ghost" type="button" data-req-reject="${U.esc(r.uid)}">거절</button>`
                : (r.status === 'pending' ? '<span class="badge badge-lav">🔒 상위 권한 요청</span>' : '')}
            </div>`).join('') : empty('🪪', '학번 변경 요청이 없습니다.')}
        </div>
      </div>`;

    async function doLookup() {
      const sid = $('#sidLookup').value.trim();
      const box = $('#sidLookupResult');
      if (!/^\d{5}$/.test(sid)) { box.innerHTML = '<p class="form-error">5자리 학번을 입력해 주세요.</p>'; return; }
      const uid = await store.db.get('/studentIds/' + sid);
      if (!uid) { box.innerHTML = '<p class="hint">해당 학번으로 등록된 계정이 없습니다.</p>'; return; }
      let profile = allUsers[uid];
      if (!profile) {
        try { profile = await store.db.get('/users/' + uid); }
        catch (e) { box.innerHTML = '<p class="hint">이 계정은 조회 권한이 없습니다. (관리자 계정은 관리자만 조회할 수 있습니다.)</p>'; return; }
      }
      const role = roleOf(uid);
      if (role === 'admin' && !C.isAdmin()) {
        box.innerHTML = '<p class="hint">관리자 계정은 관리자만 조회할 수 있습니다.</p>';
        return;
      }
      const orphan = !profile || Object.keys(profile).length === 0 || !profile.name;
      profile = profile || {};
      box.innerHTML = userCard(uid, profile, role) + `
        ${orphan ? `<p class="form-note" style="margin-top:8px">이 학번은 <strong>프로필이 없는 계정</strong>에 연결되어 있습니다. (가입이 중간에 실패했거나 탈퇴한 계정)
          필요하면 인덱스를 해제해 다시 가입할 수 있게 해 주세요.</p>
          ${canEdit ? '<button class="btn btn-sm btn-danger" type="button" id="sidRelease" style="margin-top:8px">학번 인덱스 해제</button>' : ''}` : ''}
        ${canEdit ? `<div class="field" style="margin-top:10px"><label>학번 수정 (관리자·부관리자)</label>
          <div class="sid-lookup"><input class="input" id="sidEdit" maxlength="5" value="${U.escAttr(profile.studentId || '')}" />
          <button class="btn btn-sm btn-primary" type="button" id="sidEditBtn">저장</button></div></div>` : ''}`;
      if (canEdit) {
        $('#sidEditBtn').onclick = async () => {
          try {
            await updateStudentId(uid, profile.studentId, $('#sidEdit').value.trim(), 'manual');
            await refreshUsers();
            U.toast('학번을 수정했습니다.', 'ok');
            doLookup();
          } catch (e) { U.toast(SOP.friendlyError(e)); }
        };
        const release = $('#sidRelease');
        if (release) release.onclick = async () => {
          const ok = await U.confirmDialog({
            title: '학번 인덱스를 해제할까요?',
            message: `${sid} → ${uid} 연결을 삭제합니다. 이 학번으로 다시 가입할 수 있게 됩니다.`,
            confirmText: '해제', danger: true,
          });
          if (!ok) return;
          try {
            await store.db.remove('/studentIds/' + sid);
            U.toast('학번 인덱스를 해제했습니다.', 'ok');
            doLookup();
          } catch (e) { U.toast(SOP.friendlyError(e)); }
        };
      }
    }
    $('#sidLookupBtn').onclick = doLookup;
    $('#sidLookup').addEventListener('keydown', (e) => { if (e.key === 'Enter') doLookup(); });

    if ($('#annualStart')) {
      $('#annualStart').onclick = async () => {
        const ok = await U.confirmDialog({
          title: '학번 일괄 변경 요청',
          message: '모든 학생에게 새 학번을 요청하는 안내가 표시됩니다. 진행할까요?',
          confirmText: '시작',
        });
        if (!ok) return;
        try {
          await store.db.set('/settings/annualStudentIdReset', {
            active: true, year: new Date().getFullYear(), at: Date.now(), by: S().user.uid, byName: S().profile.name || '',
          });
          await C.loadSettings();
          U.toast('학번 변경 요청을 시작했습니다.', 'ok');
          renderStudentIds(host);
        } catch (e) { U.toast(SOP.friendlyError(e)); }
      };
    }
    if ($('#annualStop')) {
      $('#annualStop').onclick = async () => {
        try {
          await store.db.update('/settings/annualStudentIdReset', { active: false, stoppedAt: Date.now(), stoppedBy: S().user.uid });
          await C.loadSettings();
          U.toast('요청을 종료했습니다.', 'ok');
          renderStudentIds(host);
        } catch (e) { U.toast(SOP.friendlyError(e)); }
      };
    }

    $$('[data-req-approve]', host).forEach((btn) => {
      btn.onclick = async () => {
        const uid = btn.dataset.reqApprove;
        const req = requests.find((r) => r.uid === uid);
        if (!req) return;
        if (roleOf(uid) === 'admin' && !C.isAdmin()) { U.toast('관리자 계정의 학번은 관리자만 변경할 수 있습니다.'); return; }
        try {
          const profile = allUsers[uid] || (await store.db.get('/users/' + uid)) || {};
          await updateStudentId(uid, profile.studentId, req.requestedId, 'request');
          await store.db.update('/studentIdRequests/' + uid, {
            status: 'approved', resolvedAt: Date.now(), resolvedBy: S().user.uid,
          });
          await refreshUsers();
          U.toast('학번 변경을 승인했습니다.', 'ok');
          renderStudentIds(host);
        } catch (e) { U.toast(SOP.friendlyError(e)); }
      };
    });
    $$('[data-req-reject]', host).forEach((btn) => {
      btn.onclick = async () => {
        const uid = btn.dataset.reqReject;
        try {
          await store.db.update('/studentIdRequests/' + uid, { status: 'rejected', resolvedAt: Date.now(), resolvedBy: S().user.uid });
          U.toast('요청을 거절했습니다.', 'ok');
          renderStudentIds(host);
        } catch (e) { U.toast(SOP.friendlyError(e)); }
      };
    });
  }

  async function updateStudentId(uid, oldSid, newSid, kind) {
    const info = U.parseStudentId(newSid);
    if (!info) throw new Error('새 학번은 5자리 숫자여야 합니다. (예: 10224)');
    const taken = await store.db.get('/studentIds/' + info.studentId);
    if (taken && taken !== uid) throw new Error('이미 사용 중인 학번입니다.');
    if (oldSid && oldSid !== info.studentId) {
      const oldOwner = await store.db.get('/studentIds/' + oldSid);
      if (oldOwner === uid) await store.db.remove('/studentIds/' + oldSid);
    }
    await store.db.set('/studentIds/' + info.studentId, uid);
    await store.db.update('/users/' + uid, {
      studentId: info.studentId, grade: info.grade, classNum: info.classNum, number: info.number,
      studentIdUpdatedAt: Date.now(), studentIdUpdatedBy: S().user.uid,
    });
    if (kind === 'manual') {
      await store.db.update('/studentIdRequests/' + uid, { status: 'resolved-manual', resolvedAt: Date.now(), resolvedBy: S().user.uid }).catch(() => {});
    }
  }

  /* ══ access ═════════════════════════════════════════════════════════ */
  async function renderAccess(host) {
    /* 이용 시간 제한 목록은 /users(관리자 전용)에서 만든다 — 첫 진입에도 비지 않도록 채운다. */
    if (C.isAdmin() && !Object.keys(allUsers).length) {
      try { await refreshUsers(); } catch (e) { /* 목록 없이 진행 */ }
    }
    const [accessRaw, bansRaw, restrictionsRaw] = await Promise.all([
      C.isAdmin() ? store.db.get('/access').catch(() => ({})) : Promise.resolve(null),
      // 차단 목록은 관리자만 조회할 수 있다(관리자의 차단 기록 보호) — 규칙도 같다.
      C.isAdmin() ? store.db.get('/bans').catch(() => ({})) : Promise.resolve({}),
      C.isStaff() ? store.db.get('/restrictions').catch(() => ({})) : Promise.resolve({}),
    ]);
    const bans = bansRaw || {};
    const restrictions = restrictionsRaw || { classes: {}, grades: {} };
    const canIpLogs = C.isAdmin();
    const canBan = C.capOn('access_ban') && (S().role === 'admin' || S().role === 'subadmin');

    let html = panelHead('접근 관리', 'UID·IP 조회와 차단, 학급·학년 제한을 관리합니다.');

    html += `<div class="admin-card">
      <h3>학번 · UID 조회</h3>
      <div class="sid-lookup"><input class="input" id="acLookup" maxlength="64" placeholder="10224 또는 UID" /><button class="btn btn-primary" type="button" id="acLookupBtn">조회</button></div>
      <p class="hint" style="margin-top:8px">학번 5자리 또는 Firebase UID 를 넣으면 그 계정의 이용 시간 제한·차단 상태를 바로 확인합니다.</p>
      <div id="acLookupResult" style="margin-top:12px"></div>
    </div>`;

    if (canIpLogs) {
      const list = Object.keys(accessRaw || {}).map((k) => ({ key: k, ...accessRaw[k] }))
        .sort((a, b) => (b.at || 0) - (a.at || 0));
      const byIp = {};
      list.forEach((a) => {
        if (!a || !a.ip) return;
        const ip = a.ip;
        const rec = byIp[ip] = byIp[ip] || { ip, count: 0, last: 0, sids: new Set(), uids: new Set() };
        rec.count += 1; rec.last = Math.max(rec.last, a.at || 0);
        if (a.studentId) rec.sids.add(a.studentId);
        if (a.uid) rec.uids.add(a.uid);
      });
      const ipRows = Object.values(byIp).sort((a, b) => b.count - a.count).slice(0, 40).map((r) => {
        const banned = bans.ip && bans.ip[C.ipKey(r.ip)];
        return `<tr>
          <td class="ip">${U.esc(r.ip)} ${banned ? '<span class="badge badge-danger">차단</span>' : ''}</td>
          <td>${U.esc(Array.from(r.sids).slice(0, 3).join(', ') || '—')}</td>
          <td>${r.count}</td>
          <td>${U.esc(U.fmtDateTime(r.last))}</td>
          <td>${canBan ? `<button class="btn btn-sm ${banned ? 'btn-ghost' : 'btn-danger'}" type="button" data-ip-ban="${U.escAttr(r.ip)}">${banned ? '해제' : 'IP 차단'}</button>` : ''}</td>
        </tr>`;
      });
      html += `<div class="admin-card">
        <h3>IP 접속 기록 <span class="badge">${list.length}건</span></h3>
        ${table(['IP', '학번', '방문', '최근'], ipRows, 'log-table')}
        <p class="hint" style="margin-top:10px">UID별 방문 기록은 아래 ‘계정 조회’와 UID 조회에서 확인할 수 있습니다. 방문 기록은 추가 전용으로 저장됩니다.</p>
      </div>`;
    }

    if (!C.isAdmin()) {
      html += `<div class="admin-card"><p class="hint">차단 목록과 IP 기록은 관리자만 볼 수 있습니다. 부관리자는 차단 해제만 할 수 있습니다.</p></div>`;
    }
    // 이용 시간 제한 중인 계정 — /users 는 관리자 전용이라 관리자에게만 전체 목록을 보여 준다.
    if (C.isAdmin()) {
      const activeTimeouts = Object.keys(allUsers).map((uid) => ({ uid, ...(allUsers[uid] || {}) }))
        .filter((u) => Number(u.timeoutUntil || 0) > Date.now())
        .sort((a, b) => Number(a.timeoutUntil || 0) - Number(b.timeoutUntil || 0));
      html += `<div class="admin-card">
        <h3>이용 시간 제한 중인 계정 <span class="badge">${activeTimeouts.length}명</span></h3>
        ${activeTimeouts.length ? `<div class="list" style="gap:8px">
          ${activeTimeouts.map((u) => `<div class="row-item">
            <div class="grow"><div style="font-weight:700;font-size:13px">👤 ${U.esc(userLabel(u.uid))}</div>
              <div class="sub">~ ${U.esc(U.fmtDateTime(Number(u.timeoutUntil)))} · ${U.esc(u.timeoutReason || '사유 없음')}</div></div>
            <button class="btn btn-sm btn-ghost" type="button" data-clear-timeout="${U.escAttr(u.uid)}">해제</button>
          </div>`).join('')}
        </div>` : '<p class="hint">지금 이용 시간이 제한된 계정이 없습니다.</p>'}
        <p class="hint" style="margin-top:8px">불러온 계정 목록 기준입니다. 목록에 없더라도 위 <strong>학번 · UID 조회</strong>에 학번을 넣으면 바로 확인할 수 있습니다.</p>
      </div>`;
    }

    // bans — 목록은 관리자만 조회할 수 있습니다 (관리자의 차단 기록 보호).
    const uidBanEntries = Object.keys(bans.uid || {}).map((uid) => ({ uid, ...bans.uid[uid] }));
    const ipBanEntries = Object.keys(bans.ip || {}).map((k) => ({ key: k, ...bans.ip[k] }));
    if (C.isAdmin()) html += `<div class="admin-card">
      <h3>차단 목록</h3>
      ${uidBanEntries.length + ipBanEntries.length ? `<div class="list" style="gap:8px">
        ${uidBanEntries.map((b) => `<div class="row-item">
          <div class="grow"><div style="font-weight:700;font-size:13px">👤 ${U.esc(userLabel(b.uid))}</div>
            <div class="sub">${U.esc(U.roleLabel(b.byRole || 'admin'))} 결정 · ${b.until ? U.esc(U.fmtDateTime(b.until)) + '까지' : '영구'} · ${U.esc(b.reason || '사유 없음')}</div></div>
          ${canUnban(b) ? `<button class="btn btn-sm btn-ghost" type="button" data-unban-uid="${U.escAttr(b.uid)}">해제</button>` : ''}
        </div>`).join('')}
        ${ipBanEntries.map((b) => `<div class="row-item">
          <div class="grow"><div style="font-weight:700;font-size:13px" class="mono">🌐 ${U.esc(b.ip || b.key)}</div>
            <div class="sub">${U.esc(U.roleLabel(b.byRole || 'admin'))} 결정 · ${b.until ? U.esc(U.fmtDateTime(b.until)) + '까지' : '영구'} · ${U.esc(b.reason || '사유 없음')}</div></div>
          ${canUnban(b) ? `<button class="btn btn-sm btn-ghost" type="button" data-unban-ip="${U.escAttr(b.ip || '')}">해제</button>` : ''}
        </div>`).join('')}
      </div>` : '<p class="hint">현재 차단된 사용자·IP가 없습니다.</p>'}
    </div>`;

    // restrictions
    if (S().role === 'admin') {
      html += `<div class="admin-card">
        <h3>학급·학년 단위 제한</h3>
        <div class="row" style="gap:8px;flex-wrap:wrap;align-items:flex-end">
          <div class="field" style="max-width:120px"><label>학급</label><input class="input" id="rsClass" placeholder="1-2" maxlength="5" /></div>
          <div class="field" style="max-width:120px"><label>학년</label><input class="input" id="rsGrade" placeholder="1" maxlength="1" inputmode="numeric" /></div>
          <input class="input" id="rsReason" placeholder="사유 (예: 시험 기간)" style="max-width:240px" />
          <button class="btn btn-primary" type="button" id="rsAddClass">학급 제한</button>
          <button class="btn btn-ghost" type="button" id="rsAddGrade">학년 제한</button>
        </div>
        <div style="margin-top:12px" class="list">
          ${Object.keys(restrictions.classes || {}).map((k) => `<div class="row-item"><div class="grow"><strong>${U.esc(k)}</strong><div class="sub">${U.esc(restrictions.classes[k].reason || '사유 없음')} · ${U.esc(U.rel(restrictions.classes[k].at))}</div></div><button class="btn btn-sm btn-ghost" type="button" data-rs-del="classes:${U.escAttr(k)}">해제</button></div>`).join('')}
          ${Object.keys(restrictions.grades || {}).map((k) => `<div class="row-item"><div class="grow"><strong>${U.esc(k)}학년</strong><div class="sub">${U.esc(restrictions.grades[k].reason || '사유 없음')} · ${U.esc(U.rel(restrictions.grades[k].at))}</div></div><button class="btn btn-sm btn-ghost" type="button" data-rs-del="grades:${U.escAttr(k)}">해제</button></div>`).join('')}
          ${Object.keys(restrictions.classes || {}).length + Object.keys(restrictions.grades || {}).length === 0 ? '<p class="hint">적용 중인 학급·학년 제한이 없습니다.</p>' : ''}
        </div>
      </div>`;
    }

    host.innerHTML = html;

    // lookup — 학번(5자리) 또는 Firebase UID 로 조회한다.
    async function lookup() {
      const raw = $('#acLookup').value.trim();
      const box = $('#acLookupResult');
      const isSid = /^\d{5}$/.test(raw);
      if (!isSid && !/^[A-Za-z0-9_\-]{6,128}$/.test(raw)) {
        box.innerHTML = '<p class="form-error">5자리 학번 또는 Firebase UID를 입력해 주세요.</p>'; return;
      }
      let uid = isSid ? await store.db.get('/studentIds/' + raw) : raw;
      if (!uid) { box.innerHTML = '<p class="hint">등록된 계정이 없습니다.</p>'; return; }
      let profile = isSid ? allUsers[uid] : null;
      if (!profile) {
        try { profile = await store.db.get('/users/' + uid); }
        catch (e) { box.innerHTML = '<p class="hint">이 계정은 조회 권한이 없습니다. (관리자 계정은 관리자만 조회할 수 있습니다.)</p>'; return; }
      }
      if (!profile && !isSid) {
        /* 프로필이 없어도 차단 기록은 보여 준다 — UID 단위 차단을 확인할 수 있어야 한다. */
        const onlyBan = await store.db.get('/bans/uid/' + uid).catch(() => null);
        box.innerHTML = `<div class="user-card"><div class="grow"><strong>UID ${U.esc(uid)}</strong>
          <div class="sub">프로필(/users)이 없는 계정입니다. 학번을 등록하지 않았거나 탈퇴한 계정입니다.</div></div></div>` +
          (onlyBan ? `<div class="row" style="margin-top:10px;gap:8px;flex-wrap:wrap"><span class="badge badge-danger">차단됨</span>
            <span class="sub">${U.esc(onlyBan.until ? U.fmtDateTime(onlyBan.until) + '까지' : '영구')} · ${U.esc(onlyBan.reason || '사유 없음')}</span>
            ${canUnban(onlyBan) ? `<button class="btn btn-sm btn-ghost" type="button" id="acUnban">차단 해제</button>` : ''}</div>` : '');
        const ub = $('#acUnban');
        if (ub) ub.onclick = async () => { try { await C.mod.unbanUid(uid, onlyBan); U.toast('차단을 해제했습니다.', 'ok'); lookup(); } catch (e) { U.toast(SOP.friendlyError(e)); } };
        return;
      }
      const role = roleOf(uid);
      if (role === 'admin' && !C.isAdmin()) {
        box.innerHTML = '<p class="hint">관리자 계정은 관리자만 조회할 수 있습니다.</p>';
        return;
      }
      profile = profile || {};
      const targetRank = C.rank(role);
      const canTime = C.capOn('access_timeout') && C.canActOn(role, 'timeout');
      const canBanTarget = C.capOn('access_ban') && C.canActOn(role, 'ban');
      const banRec = (bans.uid && bans.uid[uid]) || await store.db.get('/bans/uid/' + uid).catch(() => null);
      box.innerHTML = userCard(uid, profile, role) + `
        <div class="row" style="margin-top:10px;gap:8px;flex-wrap:wrap">
          ${profile.timeoutUntil > Date.now() ? `<span class="badge badge-danger">시간 제한 ~ ${U.esc(U.fmtDateTime(profile.timeoutUntil))}</span><button class="btn btn-sm btn-ghost" type="button" id="acClearTimeout">해제</button>` : ''}
          ${banRec ? `<span class="badge badge-danger">차단됨</span>${canUnban(banRec) ? '<button class="btn btn-sm btn-ghost" type="button" id="acUnban">차단 해제</button>' : ''}` : ''}
          ${canTime ? '<button class="btn btn-sm btn-ghost" type="button" id="acTimeout">시간 제한</button>' : ''}
          ${canBanTarget ? '<button class="btn btn-sm btn-danger" type="button" id="acBan">계정 차단</button>' : ''}
        </div>`;

      const clear = $('#acClearTimeout');
      if (clear) clear.onclick = async () => { try { await C.mod.clearTimeout(uid); U.toast('해제했습니다.', 'ok'); lookup(); } catch (e) { U.toast(SOP.friendlyError(e)); } };
      const unban = $('#acUnban');
      if (unban) unban.onclick = async () => { try { await C.mod.unbanUid(uid, banRec); U.toast('차단을 해제했습니다.', 'ok'); lookup(); } catch (e) { U.toast(SOP.friendlyError(e)); } };
      const tBtn = $('#acTimeout');
      if (tBtn) tBtn.onclick = () => openTimeoutDialog(uid, profile.name, role, lookup);
      const bBtn = $('#acBan');
      if (bBtn) bBtn.onclick = () => openBanDialog(uid, profile.name, role, lookup);
    }
    $('#acLookupBtn').onclick = lookup;
    $('#acLookup').addEventListener('keydown', (e) => { if (e.key === 'Enter') lookup(); });

    $$('[data-ip-ban]', host).forEach((btn) => {
      btn.onclick = async () => {
        const ip = btn.dataset.ipBan;
        const key = C.ipKey(ip);
        const existing = (bans.ip || {})[key];
        if (existing) {
          try { await C.mod.unbanIp(ip, existing); U.toast('IP 차단을 해제했습니다.', 'ok'); renderAccess(host); }
          catch (e) { U.toast(SOP.friendlyError(e)); }
          return;
        }
        U.modal({
          title: `IP 차단 · ${ip}`,
          body: `<div class="form-grid">
            <div class="field"><label>기간</label><select class="select" id="ipMin"><option value="60">1시간</option><option value="1440" selected>24시간</option><option value="10080">7일</option><option value="0">영구</option></select></div>
            <div class="field"><label>사유</label><input class="input" id="ipReason" maxlength="80" /></div>
            <p class="form-error" id="ipErr"></p></div>`,
          actions: [
            { label: '취소', className: 'btn-ghost' },
            {
              label: '차단', className: 'btn-primary', close: false,
              onClick: async (box, close) => {
                try {
                  await C.mod.banIp(ip, Number(box.querySelector('#ipMin').value), box.querySelector('#ipReason').value.trim());
                  close(); U.toast('IP를 차단했습니다.', 'ok'); renderAccess(host);
                } catch (e) { box.querySelector('#ipErr').textContent = SOP.friendlyError(e); return false; }
              },
            },
          ],
        });
      };
    });

    $$('[data-clear-timeout]', host).forEach((btn) => {
      btn.onclick = async () => {
        try { await C.mod.clearTimeout(btn.dataset.clearTimeout); U.toast('시간 제한을 해제했습니다.', 'ok'); renderAccess(host); }
        catch (e) { U.toast(SOP.friendlyError(e)); }
      };
    });
    $$('[data-unban-uid]', host).forEach((btn) => {
      btn.onclick = async () => {
        const uid = btn.dataset.unbanUid;
        try { await C.mod.unbanUid(uid, (bans.uid || {})[uid]); U.toast('차단을 해제했습니다.', 'ok'); renderAccess(host); }
        catch (e) { U.toast(SOP.friendlyError(e)); }
      };
    });
    $$('[data-unban-ip]', host).forEach((btn) => {
      btn.onclick = async () => {
        const ip = btn.dataset.unbanIp;
        try { await C.mod.unbanIp(ip, (bans.ip || {})[C.ipKey(ip)]); U.toast('IP 차단을 해제했습니다.', 'ok'); renderAccess(host); }
        catch (e) { U.toast(SOP.friendlyError(e)); }
      };
    });
    $$('[data-rs-del]', host).forEach((btn) => {
      btn.onclick = async () => {
        const [kind, key] = btn.dataset.rsDel.split(':');
        try {
          await store.db.remove('/restrictions/' + kind + '/' + key);
          U.toast('제한을 해제했습니다.', 'ok'); renderAccess(host);
        } catch (e) { U.toast(SOP.friendlyError(e)); }
      };
    });
    const addClass = $('#rsAddClass');
    if (addClass) addClass.onclick = async () => {
      const key = $('#rsClass').value.trim();
      if (!/^\d-\d{1,2}$/.test(key)) { U.toast('학급은 1-2 형식으로 입력해 주세요.'); return; }
      try {
        await store.db.set('/restrictions/classes/' + key, { reason: $('#rsReason').value.trim(), at: Date.now(), by: S().user.uid, byRole: S().role });
        U.toast('학급을 제한했습니다.', 'ok'); renderAccess(host);
      } catch (e) { U.toast(SOP.friendlyError(e)); }
    };
    const addGrade = $('#rsAddGrade');
    if (addGrade) addGrade.onclick = async () => {
      const key = $('#rsGrade').value.trim();
      if (!/^[1-6]$/.test(key)) { U.toast('학년은 1~6 숫자로 입력해 주세요.'); return; }
      try {
        await store.db.set('/restrictions/grades/' + key, { reason: $('#rsReason').value.trim(), at: Date.now(), by: S().user.uid, byRole: S().role });
        U.toast('학년을 제한했습니다.', 'ok'); renderAccess(host);
      } catch (e) { U.toast(SOP.friendlyError(e)); }
    };
  }

  function canUnban(banRecord) {
    if (!banRecord) return false;
    if (S().role === 'admin') return true;
    return C.rank(S().role) > C.rank(banRecord.byRole || 'user');
  }

  function openTimeoutDialog(uid, name, role, after) {
    U.modal({
      title: `시간 제한 · ${name || uid.slice(0, 6)}`,
      body: `<p class="muted small" style="margin-bottom:10px">지정 시간 동안 로그인이 차단됩니다.</p>
        <div class="form-grid">
          <div class="field"><label>시간</label><select class="select" id="toMin"><option value="10">10분</option><option value="30" selected>30분</option><option value="60">1시간</option><option value="360">6시간</option><option value="1440">24시간</option></select></div>
          <div class="field"><label>사유</label><input class="input" id="toReason" maxlength="80" /></div>
          <p class="form-error" id="toErr"></p></div>`,
      actions: [
        { label: '취소', className: 'btn-ghost' },
        {
          label: '적용', className: 'btn-primary', close: false,
          onClick: async (box, close) => {
            try {
              await C.mod.timeout(uid, Number(box.querySelector('#toMin').value), box.querySelector('#toReason').value.trim(), role);
              close(); U.toast('시간 제한을 적용했습니다.', 'ok'); if (after) after();
            } catch (e) { box.querySelector('#toErr').textContent = SOP.friendlyError(e); return false; }
          },
        },
      ],
    });
  }
  function openBanDialog(uid, name, role, after) {
    U.modal({
      title: `계정 차단 · ${name || uid.slice(0, 6)}`,
      body: `<div class="form-grid">
        <div class="field"><label>기간</label><select class="select" id="banMin"><option value="1440">24시간</option><option value="10080">7일</option><option value="0" selected>영구</option></select></div>
        <div class="field"><label>사유</label><input class="input" id="banReason" maxlength="80" /></div>
        <p class="form-error" id="banErr"></p></div>`,
      actions: [
        { label: '취소', className: 'btn-ghost' },
        {
          label: '차단', className: 'btn-primary', close: false,
          onClick: async (box, close) => {
            try {
              await C.mod.banUid(uid, Number(box.querySelector('#banMin').value), box.querySelector('#banReason').value.trim(), role);
              close(); U.toast('차단했습니다.', 'ok'); if (after) after();
            } catch (e) { box.querySelector('#banErr').textContent = SOP.friendlyError(e); return false; }
          },
        },
      ],
    });
  }

  /* ══ 건의함 (답변 · 역할별 답변 권한) ═══════════════════════════════════ */
  const SUG_FILTERS = [['all', '전체'], ['open', '답변 대기'], ['answered', '답변 완료'], ['deleted', '삭제됨']];
  let sugFilter = 'open';

  function sugRoleLock(record) {
    const authorRole = (record && record.authorRole) || 'user';
    const reply = record && record.reply;
    if (S().role === 'admin') return { locked: false, reason: '' };
    if (C.rank(S().role) <= C.rank(authorRole)) {
      return { locked: true, reason: `${U.roleLabel(authorRole)} 작성 건의 — 열람만 가능` };
    }
    if (reply && C.rank(S().role) <= C.rank(reply.byRole || 'studentcouncil')) {
      return { locked: true, reason: `${U.roleLabel(reply.byRole || 'studentcouncil')} 답변 — 수정할 수 없음` };
    }
    return { locked: false, reason: '' };
  }

  async function renderSuggestions(host) {
    await C.loadSettings().catch(() => {});
    let root = {};
    try { root = (await store.db.get('/suggestions')) || {}; } catch (e) { root = {}; }
    const list = [];
    Object.keys(root || {}).forEach((ownerUid) => {
      Object.keys(root[ownerUid] || {}).forEach((sid) => {
        const rec = root[ownerUid][sid];
        if (rec) list.push(Object.assign({ ownerUid, sid }, rec));
      });
    });
    list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const counts = {
      all: list.length,
      open: list.filter((s) => !s.deleted && s.status !== 'answered').length,
      answered: list.filter((s) => !s.deleted && s.status === 'answered').length,
      deleted: list.filter((s) => s.deleted).length,
    };
    const canReply = C.canReplySuggestions();
    const isAdmin = S().role === 'admin';
    const toggles = C.suggestionReplyToggles();

    let html = panelHead('건의함', '학생이 보낸 건의를 확인하고 답변합니다. 답변은 작성자에게만 보입니다.')
      + `<div class="stat-row">
        ${stat('전체 건의', String(counts.all), '삭제 포함')}
        ${stat('답변 대기', String(counts.open), counts.open ? '확인이 필요합니다' : '모두 답변 완료', counts.open ? 'accent' : 'sage')}
        ${stat('답변 완료', String(counts.answered), '학생에게 표시됨', 'sage')}
        ${stat('삭제됨', String(counts.deleted), '소프트 삭제', 'lav')}
      </div>`;

    if (isAdmin) {
      html += `<div class="admin-card">
        <h3>건의 답변 권한 (역할별)</h3>
        <p class="hint">관리자는 항상 답변할 수 있습니다. 부관리자·학생회는 이 스위치를 켰을 때만 답변할 수 있고, 켜지 않은 역할은 건의함 메뉴가 보이지 않습니다. (규칙에서도 거부)</p>
        <div class="list" style="margin-top:10px;gap:8px">
          ${[['admin', '관리자', '항상 답변·삭제', true, true],
             ['subadmin', '부관리자', '켜면 건의를 읽고 답변할 수 있습니다.', toggles.subadmin === true, false],
             ['studentcouncil', '학생회', '켜면 건의를 읽고 답변할 수 있습니다.', toggles.studentcouncil === true, false]]
            .map(([role, label, desc, on, fixed]) => `
            <div class="row-item">
              <span class="avatar role-${role}">${U.esc(U.initials(label))}</span>
              <div class="grow"><div style="font-weight:700;font-size:13.6px">${U.esc(label)}</div>
                <div class="sub">${U.esc(desc)}</div></div>
              <label class="switch" title="${fixed ? '관리자는 항상 모든 권한이 있습니다.' : ''}">
                <input type="checkbox" data-sug-role="${role}" ${on ? 'checked' : ''} ${fixed ? 'disabled' : ''} />
                <span></span>
              </label>
            </div>`).join('')}
        </div>
        <p class="hint" style="margin-top:10px">상위 역할이 쓴 건의·답변은 낮은 역할이 수정·삭제할 수 없습니다(규칙에서 거부).</p>
      </div>`;
    }

    html += `<div class="admin-card">
      <div class="row" style="gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px">
        <h3 style="margin:0">건의 목록 <span class="badge">${list.length}</span></h3>
        <span class="spacer"></span>
        <input class="input" id="sugSearch" placeholder="제목 · 내용 · 이름" style="max-width:230px" />
      </div>
      <div class="pill-row" style="gap:6px;margin-bottom:10px">
        ${SUG_FILTERS.map(([key, label]) => `<button class="btn btn-sm ${sugFilter === key ? 'btn-primary' : 'btn-ghost'}" type="button" data-sug-filter="${key}">${label} ${counts[key] != null ? `<span class="badge">${counts[key]}</span>` : ''}</button>`).join('')}
      </div>
      <div id="sugList" class="list" style="gap:10px"></div>
    </div>`;

    host.innerHTML = html;

    function draw() {
      const box = $('#sugList');
      if (!box) return;
      const q = String(($('#sugSearch') || {}).value || '').trim().toLowerCase();
      const filtered = list.filter((s) => {
        if (sugFilter === 'deleted' ? !s.deleted : s.deleted) return false;
        if (sugFilter === 'open' && s.status === 'answered') return false;
        if (sugFilter === 'answered' && s.status !== 'answered') return false;
        if (!q) return true;
        return String(s.title || '').toLowerCase().includes(q)
          || String(s.body || '').toLowerCase().includes(q)
          || String(s.authorName || '').toLowerCase().includes(q);
      });
      if (!filtered.length) { box.innerHTML = empty('📮', '조건에 맞는 건의가 없습니다.'); return; }
      box.innerHTML = filtered.map((s) => {
        const lock = sugRoleLock(s);
        const reply = s.reply;
        const authorRole = s.authorRole || 'user';
        return `<article class="admin-card ${s.deleted ? 'is-deleted' : ''}" style="opacity:${s.deleted ? 0.55 : 1};padding:14px 16px">
          <div class="row" style="gap:6px;flex-wrap:wrap;align-items:center">
            ${s.status === 'answered' ? '<span class="badge badge-green">답변 완료</span>' : '<span class="badge">답변 대기</span>'}
            ${s.deleted ? '<span class="badge badge-danger">삭제됨</span>' : ''}
            ${C.roleBadge(authorRole)}
            <span class="muted small">${U.esc(s.authorName || '학생')} · ${U.esc(U.rel(s.createdAt))}</span>
            <span class="spacer"></span>
            ${lock.locked ? `<span class="badge badge-lav" title="계층 보호">🔒 ${U.esc(lock.reason)}</span>` : ''}
          </div>
          <h4 style="font-size:14.5px;margin-top:8px">${U.esc(s.title || '')}</h4>
          <p class="muted" style="font-size:13px;white-space:pre-wrap;margin-top:5px">${U.esc(s.body || '')}</p>
          ${reply ? `<div style="margin-top:10px;padding:10px 12px;border-radius:12px;background:color-mix(in srgb, var(--sage) 45%, transparent)">
            <div class="small" style="font-weight:750;color:var(--deep-green)">↳ ${U.esc(reply.byName || U.roleLabel(reply.byRole || 'studentcouncil'))} · ${U.esc(U.roleLabel(reply.byRole || 'studentcouncil'))} · ${U.esc(U.rel(reply.at))}</div>
            <div style="font-size:13px;white-space:pre-wrap;margin-top:4px">${U.esc(reply.text || '')}</div>
          </div>` : ''}
          <div class="row" style="gap:6px;margin-top:10px;flex-wrap:wrap">
            ${!s.deleted && !lock.locked && canReply
              ? `<button class="btn btn-sm btn-primary" type="button" data-sug-reply="${U.escAttr(s.ownerUid)}|${U.escAttr(s.sid)}">${reply ? '답변 수정' : '답변 작성'}</button>` : ''}
            ${!s.deleted && !lock.locked && C.capOn('suggestions_delete')
              ? `<button class="btn btn-sm btn-danger" type="button" data-sug-del="${U.escAttr(s.ownerUid)}|${U.escAttr(s.sid)}">삭제</button>` : ''}
            ${s.deleted && C.capOn('suggestions_delete')
              ? `<button class="btn btn-sm btn-ghost" type="button" data-sug-restore="${U.escAttr(s.ownerUid)}|${U.escAttr(s.sid)}">복구</button>` : ''}
          </div>
        </article>`;
      }).join('');

      $$('[data-sug-reply]', box).forEach((btn) => {
        btn.onclick = () => {
          const [ownerUid, sid] = btn.dataset.sugReply.split('|');
          const rec = list.find((x) => x.ownerUid === ownerUid && x.sid === sid) || {};
          openSugReply(ownerUid, sid, rec);
        };
      });
      $$('[data-sug-del]', box).forEach((btn) => {
        btn.onclick = async () => {
          const [ownerUid, sid] = btn.dataset.sugDel.split('|');
          const rec = list.find((x) => x.ownerUid === ownerUid && x.sid === sid) || {};
          const ok = await U.confirmDialog({
            title: '건의를 삭제할까요?',
            message: '삭제해도 내용은 보존되고, 관리자는 나중에 복구할 수 있습니다.',
            confirmText: '삭제', danger: true,
          });
          if (!ok) return;
          try {
            await C.suggest.remove(ownerUid, sid, rec);
            U.toast('건의를 삭제했습니다.', 'ok');
            goTo('suggestions');
          } catch (e) { U.toast(SOP.friendlyError(e)); }
        };
      });
      $$('[data-sug-restore]', box).forEach((btn) => {
        btn.onclick = async () => {
          const [ownerUid, sid] = btn.dataset.sugRestore.split('|');
          const rec = list.find((x) => x.ownerUid === ownerUid && x.sid === sid) || {};
          try {
            await C.mod.restore('/suggestions/' + ownerUid + '/' + sid, rec);
            U.toast('건의를 복구했습니다.', 'ok');
            goTo('suggestions');
          } catch (e) { U.toast(SOP.friendlyError(e)); }
        };
      });
    }

    function openSugReply(ownerUid, sid, rec) {
      const existing = rec.reply || null;
      U.modal({
        title: existing ? '답변 수정' : '건의 답변',
        body: `<p class="muted small" style="margin-bottom:10px">${U.esc(rec.title || '')}<br/>답변은 <strong>건의한 학생에게만</strong> 보입니다.</p>
          <div class="form-grid">
            <div class="field"><label>답변 *</label>
              <textarea class="textarea" id="sugReplyText" maxlength="3000" placeholder="예: 다음 주부터 도서관 열람실을 8시까지 연장합니다.">${U.esc((existing && existing.text) || '')}</textarea></div>
            <p class="form-error" id="sugReplyErr"></p>
          </div>`,
        actions: [
          { label: '취소', className: 'btn-ghost' },
          {
            label: existing ? '수정 저장' : '답변 보내기', className: 'btn-primary', close: false,
            onClick: async (box, close) => {
              const text = box.querySelector('#sugReplyText').value.trim();
              const err = box.querySelector('#sugReplyErr');
              if (!text) { err.textContent = '답변 내용을 입력해 주세요.'; return false; }
              try {
                await C.suggest.reply(ownerUid, sid, text, rec);
                close();
                U.toast(existing ? '답변을 수정했습니다.' : '답변을 보냈습니다.', 'ok');
                goTo('suggestions');
              } catch (e) { err.textContent = SOP.friendlyError(e); return false; }
            },
          },
        ],
      });
    }

    draw();
    const search = $('#sugSearch');
    if (search) search.oninput = draw;
    $$('[data-sug-filter]', host).forEach((btn) => {
      btn.onclick = () => { sugFilter = btn.dataset.sugFilter; goTo('suggestions'); };
    });
    $$('[data-sug-role]', host).forEach((input) => {
      if (input.disabled) return;
      input.onchange = async () => {
        const role = input.dataset.sugRole;
        const next = input.checked;
        try {
          await store.db.set('/settings/suggestionReply/roles/' + role, next);
          await C.loadSettings();
          buildNav();
          U.toast(next ? `${U.roleLabel(role)} 건의 답변 권한을 켰습니다.` : `${U.roleLabel(role)} 건의 답변 권한을 껐습니다.`, 'ok');
          goTo('suggestions');
        } catch (e) { input.checked = !next; U.toast(SOP.friendlyError(e)); }
      };
    });
  }

  /* ══ 운영 기록 (감사 로그 실시간) ═══════════════════════════════════════ */
  const AUDIT_LABELS = {
    signupApprove: '가입 승인', signupReject: '가입 거절', signupPending: '가입 대기로 변경', softDelete: '소프트 삭제', restore: '복구',
    timeout: '이용 제한', banUid: '계정 차단', banIp: 'IP 차단', unbanUid: '차단 해제', unbanIp: 'IP 차단 해제',
    clearTimeout: '제한 해제', ontalkRoomCreate: 'ON톡 개설', ontalkRoomApprove: 'ON톡 승인',
    ontalkRoomReject: 'ON톡 거절', ontalkRoomSuspend: 'ON톡 중지', ontalkRoomResume: 'ON톡 해제',
    ontalkRoomDelete: 'ON톡 삭제', ontalkRoomTimeout: 'ON톡 타임아웃', ontalkRoomForceCreate: 'ON톡 강제 개설',
    ontalkRestrict: 'ON톡 이용 제한', ontalkUnrestrict: 'ON톡 제한 해제', ontalkMessageDelete: 'ON톡 메시지 삭제',
    suggestionReply: '건의 답변',
  };
  const AUDIT_FILTERS = [['all', '전체'], ['ontalk', 'ON톡'], ['suggest', '건의'], ['account', '계정·차단'], ['content', '글·삭제']];
  let auditFilter = 'all';
  let auditOff = null;
  let auditRows = [];

  function stopAuditWatch() {
    if (typeof auditOff === 'function') { try { auditOff(); } catch (e) {} }
    auditOff = null;
  }

  function auditKind(type) {
    const t = String(type || '');
    if (t.startsWith('ontalk')) return 'ontalk';
    if (t === 'suggestionReply') return 'suggest';
    if (/^(signup|ban|unban|timeout|clearTimeout)/.test(t)) return 'account';
    return 'content';
  }

  async function renderAudit(host) {
    await C.loadSettings().catch(() => {});
    const isAdmin = C.isAdmin();
    const canView = C.canViewModeration();
    if (!canView) { host.innerHTML = empty('🔒', '운영 기록을 볼 권한이 없습니다.'); return; }
    const toggled = C.moderationViewOn();
    const source = isAdmin ? '/moderation' : '/moderationStaff';

    host.innerHTML = panelHead('운영 기록', isAdmin
      ? '모든 운영 활동을 실시간으로 봅니다. (관리자 전용)'
      : '관리자가 허용한 범위의 기록만 실시간으로 봅니다.')
      + (isAdmin ? `<div class="admin-card">
        <div class="row" style="align-items:center;gap:12px;flex-wrap:wrap">
          <div class="grow">
            <div style="font-weight:750;font-size:14px;display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              🧾 부관리자 열람 허용 <span class="badge ${toggled ? 'badge-green' : ''}" id="mvState">${toggled ? '켜짐 · 부관리자 열람 가능' : '꺼짐 · 관리자만 열람'}</span>
            </div>
            <div class="hint" style="margin-top:4px">켜면 부관리자도 <strong>관리자가 아닌 사람의</strong> 운영 기록을 볼 수 있습니다. 관리자의 활동 기록은 켜져 있어도 보이지 않습니다(규칙에서 차단). 학생회는 항상 볼 수 없습니다.</div>
          </div>
          <label class="switch" title="부관리자 운영 기록 열람">
            <input type="checkbox" data-mv-sub aria-label="부관리자 운영 기록 열람" ${toggled ? 'checked' : ''} />
            <span></span>
          </label>
        </div>
      </div>` : `<div class="admin-card"><p class="hint">부관리자에게는 <strong>관리자가 아닌 사람의 기록</strong>만 표시됩니다. 관리자 활동 기록은 볼 수 없습니다.</p></div>`)
      + `<div class="admin-card">
        <div class="row" style="gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px">
          <h3 style="margin:0">활동 기록 <span class="badge" id="auditCount">0</span></h3>
          <span class="badge badge-green">● 실시간</span>
          <span class="spacer"></span>
          <select class="select" id="auditLimit" style="max-width:130px">
            <option value="50">최근 50</option>
            <option value="100">최근 100</option>
            <option value="200" selected>최근 200</option>
          </select>
        </div>
        <div class="pill-row" style="gap:6px;margin-bottom:10px">
          ${AUDIT_FILTERS.map(([key, label]) => `<button class="btn btn-sm ${auditFilter === key ? 'btn-primary' : 'btn-ghost'}" type="button" data-audit-filter="${key}">${label}</button>`).join('')}
        </div>
        <div id="auditList"></div>
      </div>`;

    function drawRows() {
      const box = $('#auditList');
      const countEl = $('#auditCount');
      if (!box) return;
      const rows = auditRows.filter((r) => auditFilter === 'all' || auditKind(r.type) === auditFilter);
      if (countEl) countEl.textContent = String(rows.length);
      if (!rows.length) { box.innerHTML = empty('🧾', '표시할 기록이 없습니다. 운영 작업이 일어나면 실시간으로 나타납니다.'); return; }
      box.innerHTML = `<div class="table-wrap"><table class="table log-table"><thead><tr>
        <th>시각</th><th>작업</th><th>사용자</th><th>대상</th><th>내용</th>
      </tr></thead><tbody>
        ${rows.map((r) => {
          const uid = r.by || '';
          const name = (allUsers[uid] && allUsers[uid].name) || (S().user && uid === S().user.uid ? (S().profile && S().profile.name) : '') || String(uid).slice(0, 8);
          const role = r.byRole || roleOf(uid);
          const detail = r.detail && typeof r.detail === 'object'
            ? Object.keys(r.detail).map((k) => `${k}: ${String(r.detail[k]).slice(0, 40)}`).join(' · ')
            : (r.detail ? String(r.detail) : '');
          return `<tr>
            <td class="nowrap">${U.esc(U.fmtDateTime(r.at))}</td>
            <td><span class="badge">${U.esc(AUDIT_LABELS[r.type] || r.type || '기타')}</span></td>
            <td>${U.esc(name)} ${C.roleBadge(role)}</td>
            <td class="mono" style="font-size:11.5px">${U.esc(r.path || '')}</td>
            <td style="font-size:12px">${U.esc(detail)}</td>
          </tr>`;
        }).join('')}
      </tbody></table></div>`;
    }

    function subscribe() {
      stopAuditWatch();
      const limit = Number(($('#auditLimit') || {}).value || 200);
      const paint = (rows) => { auditRows = (rows || []).slice().sort((a, b) => (b.at || 0) - (a.at || 0)); drawRows(); };
      const failed = (err) => {
        const box = $('#auditList');
        if (!box) return;
        const msg = String((err && (err.message || err.code)) || '');
        box.innerHTML = empty('🔒', /index|indexOn/i.test(msg)
          ? '조회에 필요한 인덱스(/.indexOn)가 규칙에 없습니다. 최신 규칙을 게시해 주세요.'
          : '운영 기록을 읽지 못했습니다. 보안 규칙이 아직 게시되지 않았는지 확인해 주세요.');
      };
      try {
        auditOff = store.db.watchQuery(source, { orderByChild: 'at', limitToLast: limit }, paint, failed);
      } catch (e) {
        failed(e);
      }
    }

    drawRows();
    subscribe();
    const limitSel = $('#auditLimit');
    if (limitSel) limitSel.onchange = subscribe;
    $$('[data-audit-filter]', host).forEach((btn) => {
      btn.onclick = () => {
        auditFilter = btn.dataset.auditFilter;
        $$('[data-audit-filter]', host).forEach((b) => b.classList.toggle('btn-primary', b === btn));
        $$('[data-audit-filter]', host).forEach((b) => b.classList.toggle('btn-ghost', b !== btn));
        drawRows();
      };
    });
    const mvInput = $('[data-mv-sub]', host);
    if (mvInput) {
      mvInput.onchange = async () => {
        const next = mvInput.checked;
        mvInput.disabled = true;
        try {
          await store.db.set('/settings/moderationView/subadmin', next);
          await C.loadSettings();
          buildNav();
          U.toast(next ? '부관리자 운영 기록 열람을 켰습니다.' : '부관리자 운영 기록 열람을 껐습니다.', 'ok');
          goTo('audit');
        } catch (e) {
          mvInput.checked = !next;
          mvInput.disabled = false;
          U.toast(SOP.friendlyError(e));
        }
      };
    }
  }

  /* ══ ON톡 (승인제 메신저) ══════════════════════════════════════════════ */
  const otNames = new Map();
  let otFilter = 'all';

  function otStatus(room) { return (room.state && room.state.status) || 'pending'; }
  function otStatusBadge(st) {
    const cls = st === 'active' ? 'badge-green' : st === 'pending' ? 'badge-accent' : 'badge-danger';
    return `<span class="badge ${cls}">${U.esc(C.ontalk.STATUS_LABEL[st] || st)}</span>`;
  }
  /* 계층 보호: 관리자가 만든 방은 관리자만 손볈 수 있다 (규칙과 같은 경계) */
  function otAdminRoom(room) { return (room && room.createdByRole) === 'admin'; }
  function otCanTouch(room) { return S().role === 'admin' || !otAdminRoom(room); }
  async function otNameFor(uid) {
    if (!uid) return '—';
    if (otNames.has(uid)) return otNames.get(uid);
    let label = String(uid).slice(0, 8);
    if (allUsers[uid] && allUsers[uid].name) label = allUsers[uid].name;
    else {
      try {
        const p = await store.db.get('/users/' + uid);
        if (p && p.name) label = p.name;
      } catch (e) { /* 볼 수 없는 계정은 uid 로 표시 */ }
    }
    otNames.set(uid, label);
    return label;
  }
  function otMembersText(room) {
    const members = room.members || {};
    const names = room.names || {};
    const labels = Object.keys(members).map((uid) => names[uid] || (allUsers[uid] && allUsers[uid].name) || String(uid).slice(0, 6));
    const shown = labels.slice(0, 3).join(', ');
    return `${U.esc(shown)}${labels.length > 3 ? ` 외 ${labels.length - 3}명` : ''} <span class="badge">${labels.length}명</span>`;
  }

  async function renderOntalk(host) {
    await C.loadOntalkSettings();
    const settings = C.ontalk.settings();
    const isAdmin = S().role === 'admin';
    const canApprove = C.ontalk.canApprove();
    const canSuspend = C.ontalk.canSuspend();
    const canDelete = C.ontalk.canDelete();
    const canRestrict = C.capOn('ontalk_restrict');
    const roomsRaw = (await store.db.get('/ontalk/rooms').catch(() => null)) || {};
    const rooms = Object.keys(roomsRaw).map((id) => Object.assign({ id }, roomsRaw[id] || {}))
      .sort((a, b) => (Number(b.lastMessageAt) || Number(b.createdAt) || 0) - (Number(a.lastMessageAt) || Number(a.createdAt) || 0));
    const restrictions = isAdmin
      ? ((await store.db.get('/ontalk/restrictions').catch(() => null)) || { uids: {}, ips: {} })
      : { uids: {}, ips: {} };
    const pending = rooms.filter((r) => otStatus(r) === 'pending');
    const count = (s) => rooms.filter((r) => otStatus(r) === s).length;
    const autoOn = settings.autoApprove === true;
    const hours = settings.chatHours || { enabled: false, startMin: 0, endMin: 1440 };
    const roles = settings.roles || {};

    let html = panelHead('ON톡', '학생 채팅방을 조회하고 개설을 허가·거절합니다. 중지·삭제는 사유와 함께 기록됩니다.')
      + `<div class="stat-row">
      ${stat('전체 채팅방', String(rooms.length), '중지·삭제 포함')}
      ${stat('승인 대기', String(pending.length), pending.length ? '확인이 필요합니다' : '모두 처리됨', pending.length ? 'accent' : 'sage')}
      ${stat('운영 중', String(count('active')), '대화 가능한 방', 'sage')}
      ${stat('중지·삭제', String(count('suspended') + count('deleted') + count('declined')), '이용 정지·개설 거절', 'lav')}
    </div>`;

    if (pending.length && canApprove) {
      html += `<div class="admin-card">
        <h3>개설 승인 대기 <span class="badge badge-accent">${pending.length}</span></h3>
        <div class="list" style="gap:8px">
          ${pending.map((r) => {
            const invites = r.invites || {};
            const accepted = Object.keys(invites).filter((u) => invites[u].status === 'accepted').length;
            const declined = Object.keys(invites).filter((u) => invites[u].status === 'declined').length;
            const need = Number((r.counts || {}).invites) || Object.keys(invites).length;
            return `<div class="row-item" style="flex-wrap:wrap">
              <div class="grow">
                <div style="font-weight:750;font-size:13.8px">${U.esc(r.name || '이름 없음')} ${otStatusBadge('pending')}
                  ${r.createdForce ? '<span class="badge">강제 개설</span>' : ''}</div>
                <div class="sub">${otMembersText(r)}</div>
                <div class="sub">초대 수락 ${accepted}/${need}${declined ? ` · 거절 ${declined}` : ''} · 신청 ${U.esc(U.fmtDateTime(r.createdAt))}</div>
              </div>
              <div class="row" style="gap:6px">
                ${otCanTouch(r)
                  ? `<button class="btn btn-sm btn-primary" type="button" data-ot-approve="${U.escAttr(r.id)}">승인</button>
                     ${isAdmin ? `<button class="btn btn-sm btn-ghost" type="button" data-ot-force="${U.escAttr(r.id)}" title="아직 수락하지 않은 사람이 있어도 지금 엽니다. (관리자 전용)">⚡ 수락 전 개설</button>` : ''}
                     <button class="btn btn-sm btn-ghost" type="button" data-ot-reject="${U.escAttr(r.id)}">거절</button>`
                  : '<span class="badge badge-lav">🔒 관리자 개설 — 관리자만 처리</span>'}
              </div>
            </div>`;
          }).join('')}
        </div>
        <p class="hint" style="margin-top:10px">학생이 모두 초대를 수락하고 관리자가 승인하면 채팅방이 열립니다. (초대가 남아 있으면 승인만 기록되고, 마지막 수락자가 방을 엽니다)${isAdmin ? ' · <strong>⚡ 수락 전 개설</strong>은 아직 수락하지 않은 사람이 있어도 관리자만 지금 바로 엽니다.' : ''}</p>
      </div>`;
    }

    if (isAdmin) {
      html += `<div class="admin-grid">
        <div class="admin-card" id="otAutoCard">
          <div class="row" style="align-items:center;gap:12px;flex-wrap:wrap">
            <div class="grow">
              <div style="font-weight:750;font-size:14px;display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                ⚡ 자동 개설 허가 <span class="badge ${autoOn ? 'badge-green' : ''}" id="otAutoState">${autoOn ? '켜짐 · 승인 없이 개설' : '꺼짐 · 관리자 승인 후 개설'}</span>
              </div>
              <div class="hint" style="margin-top:4px">켜면 새 채팅방이 <strong>승인 없이</strong> 개설됩니다. (초대받은 사람의 수락은 그대로 필요합니다)</div>
            </div>
            <label class="switch" title="자동 개설 허가 켜기·끄기">
              <input type="checkbox" data-ot-auto aria-label="자동 개설 허가" ${autoOn ? 'checked' : ''} />
              <span></span>
            </label>
          </div>
          <p class="hint" style="margin-top:10px">⚠️ 켜 두면 확인 없이 방이 열립니다. 평소에는 꺼 두세요. 학생에게는 「관리자 허가 없이 개설」로 보입니다.</p>
        </div>
        <div class="admin-card">
          <h3>ON톡 권한 (역할별)</h3>
          <div class="list" style="gap:8px">
            ${[['admin', '관리자', '항상 승인·중지·삭제·설정', true, true],
               ['subadmin', '부관리자', '켜면 개설 승인과 중지(삭제 제외)를 할 수 있습니다.', roles.subadmin === true, false],
               ['studentcouncil', '학생회', '켜면 개설 승인만 할 수 있습니다.', roles.studentcouncil === true, false]]
              .map(([role, label, desc, on, fixed]) => `
              <div class="row-item">
                <span class="avatar role-${role}">${U.esc(U.initials(label))}</span>
                <div class="grow"><div style="font-weight:700;font-size:13.6px">${U.esc(label)}</div>
                  <div class="sub">${U.esc(desc)}</div></div>
                <label class="switch" title="${fixed ? '관리자는 항상 모든 권한이 있습니다.' : ''}">
                  <input type="checkbox" data-ot-role="${role}" ${on ? 'checked' : ''} ${fixed ? 'disabled' : ''} />
                  <span></span>
                </label>
              </div>`).join('')}
          </div>
          <p class="hint" style="margin-top:10px">토글을 끄면 그 역할은 ON톡 메뉴 자체가 사라지고, 규칙에서도 쓰기가 거부됩니다.</p>
        </div>
      </div>
      <div class="admin-grid">
        <div class="admin-card">
          <h3>채팅 가능 시간</h3>
          <p class="hint">모든 ON톡 방에 적용됩니다. 한국 시간(KST) 기준이고, 자정을 넘는 시간(예: 22:00–02:00)도 됩니다.</p>
          <label class="checkline" style="margin-top:10px"><input type="checkbox" id="otHoursOn" ${hours.enabled ? 'checked' : ''}/> 채팅 가능 시간 제한 사용</label>
          <div class="row" style="gap:9px;margin-top:10px;flex-wrap:wrap;align-items:flex-end">
            <div class="field" style="max-width:130px"><label>시작</label><input class="input" type="time" id="otHoursStart" value="${U.escAttr(C.ontalk.minutesLabel(hours.startMin))}" /></div>
            <div class="field" style="max-width:130px"><label>종료</label><input class="input" type="time" id="otHoursEnd" value="${U.escAttr(C.ontalk.minutesLabel(hours.endMin))}" /></div>
            <button class="btn btn-primary btn-sm" type="button" id="otHoursSave">저장</button>
          </div>
          <p class="hint" style="margin-top:8px">지금: ${C.ontalk.chatHours(Date.now()).open ? '<strong style="color:var(--ok)">채팅 가능</strong>' : '<strong style="color:var(--danger)">채팅 불가</strong>'} · 표시 ${U.esc(C.ontalk.chatHours(Date.now()).label)}</p>
        </div>
        <div class="admin-card">
          <h3>이용 제한 (채팅방 개설·수락·발화 금지)</h3>
          ${canRestrict ? `<div class="form-grid two">
            <div class="field"><label>UID 또는 학번</label><input class="input mono" id="otRestrictUid" placeholder="10224 또는 UID" /></div>
            <div class="field"><label>사유 *</label><input class="input" id="otRestrictReason" maxlength="120" placeholder="예: 채팅 도배" /></div>
          </div>
          <div class="row" style="gap:8px;margin-top:8px;flex-wrap:wrap">
            <button class="btn btn-primary btn-sm" type="button" id="otRestrictAdd">UID 제한</button>
            <input class="input mono" id="otRestrictIp" placeholder="IP (예: 203.0.113.24)" style="max-width:200px" />
            <button class="btn btn-ghost btn-sm" type="button" id="otRestrictIpAdd">IP 제한</button>
          </div>` : '<p class="hint">ON톡 이용 제한 권한이 꺼져 있습니다. 관리자에게 요청하세요.</p>'}
          <div class="list" style="margin-top:12px;gap:6px">
            ${Object.keys(restrictions.uids || {}).map((uid) => `<div class="row-item" style="padding:8px 11px">
              <div class="grow"><strong style="font-size:12.8px">👤 ${U.esc(uid.slice(0, 10))}</strong>
                <div class="sub">${U.esc((restrictions.uids[uid] || {}).reason || '사유 없음')} · ${U.esc(U.rel((restrictions.uids[uid] || {}).at))}</div></div>
              ${canRestrict ? `<button class="btn btn-sm btn-ghost" type="button" data-ot-unrestrict-uid="${U.escAttr(uid)}">해제</button>` : ''}</div>`).join('')}
            ${Object.keys(restrictions.ips || {}).map((key) => `<div class="row-item" style="padding:8px 11px">
              <div class="grow"><strong style="font-size:12.8px" class="mono">🌐 ${U.esc(key)}</strong>
                <div class="sub">${U.esc((restrictions.ips[key] || {}).reason || '사유 없음')} · ${U.esc(U.rel((restrictions.ips[key] || {}).at))}</div></div>
              ${canRestrict ? `<button class="btn btn-sm btn-ghost" type="button" data-ot-unrestrict-ip="${U.escAttr(key)}">해제</button>` : ''}</div>`).join('')}
            ${Object.keys(restrictions.uids || {}).length + Object.keys(restrictions.ips || {}).length === 0 ? '<p class="hint">적용 중인 이용 제한이 없습니다.</p>' : ''}
          </div>
          <p class="hint" style="margin-top:10px">UID 제한은 규칙에서도 강제됩니다. IP 제한은 앱이 접속 IP를 확인해 적용합니다. (규칙은 접속 IP를 볼 수 없습니다)</p>
        </div>
      </div>
      <div class="admin-card">
        <h3>강제 개설 <span class="badge badge-accent">관리자</span></h3>
        <p class="hint">학번·UID·이름으로 사람을 찾아 2명 이상 고르면, 초대·승인 없이 바로 열리는 채팅방을 만듭니다.</p>
        <div class="row" style="gap:8px;margin-top:10px;flex-wrap:wrap;align-items:flex-end">
          <div class="field" style="max-width:220px"><label>채팅방 이름</label><input class="input" id="otForceName" maxlength="40" placeholder="예: 1-2 임원 회의" /></div>
          <div class="field" style="max-width:260px"><label>사람 찾기</label><input class="input" id="otForceSearch" placeholder="학번 · UID · 이름" /></div>
          <button class="btn btn-primary btn-sm" type="button" id="otForceMake" disabled>강제 개설</button>
          <span class="muted small" id="otForceCount">0명 선택</span>
        </div>
        <div class="list" id="otForceResults" style="margin-top:10px;gap:6px;max-height:280px;overflow:auto"></div>
      </div>`;
    }

    html += `<div class="admin-card">
      <div class="row" style="gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px">
        <h3 style="margin:0">채팅방 목록 <span class="badge">${rooms.length}</span></h3>
        <span class="spacer"></span>
        <input class="input" id="otRoomSearch" placeholder="방 이름 · 참여자 학번/이름" style="max-width:230px" />
      </div>
      <div class="pill-row" style="gap:6px;margin-bottom:10px">
        ${[['all', '전체'], ['pending', '승인 대기'], ['active', '운영 중'], ['suspended', '중지'], ['deleted', '삭제'], ['declined', '개설 거절']]
          .map(([key, label]) => `<button class="btn btn-sm ${otFilter === key ? 'btn-primary' : 'btn-ghost'}" type="button" data-ot-filter="${key}">${label}</button>`).join('')}
      </div>
      <div id="otRoomTable"></div>
    </div>`;

    host.innerHTML = html;

    /* ── 방 목록 표 ── */
    function drawRooms() {
      const q = String(($('#otRoomSearch') || {}).value || '').trim().toLowerCase();
      const filtered = rooms.filter((r) => {
        if (otFilter !== 'all' && otStatus(r) !== otFilter) return false;
        if (!q) return true;
        if (String(r.name || '').toLowerCase().includes(q)) return true;
        const names = r.names || {};
        return Object.keys(r.members || {}).some((uid) => {
          const sid = (allUsers[uid] || {}).studentId || '';
          const label = names[uid] || (allUsers[uid] || {}).name || '';
          return String(sid).includes(q) || String(label).toLowerCase().includes(q) || String(uid).includes(q);
        });
      });
      const box = $('#otRoomTable');
      if (!box) return;
      if (!filtered.length) {
        box.innerHTML = empty('🗨️', '조건에 맞는 채팅방이 없습니다.');
        return;
      }
      box.innerHTML = `<div class="table-wrap"><table class="table"><thead><tr>
        <th>이름</th><th>참여자</th><th>마지막 대화</th><th>상태</th><th>생성일</th><th>개설자</th><th></th>
      </tr></thead><tbody>
        ${filtered.map((r) => {
          const st = otStatus(r);
          const reason = (r.state && r.state.reason) || '';
          const timeoutUntil = Number((r.timeout && r.timeout.until) || 0);
          return `<tr>
            <td>${U.esc(r.name || '이름 없음')}${r.createdForce ? ' <span class="badge">강제</span>' : ''}
              ${timeoutUntil > Date.now() ? ` <span class="badge badge-danger">타임아웃 ~${U.esc(U.fmtTime(timeoutUntil))}</span>` : ''}
              ${reason && st !== 'active' ? `<div class="sub" style="font-size:11px">${U.esc(reason)}</div>` : ''}</td>
            <td style="font-size:12px">${otMembersText(r)}</td>
            <td>${r.lastMessageAt ? U.esc(U.rel(r.lastMessageAt)) : '—'}</td>
            <td>${otStatusBadge(st)}</td>
            <td>${U.esc(U.fmtDate(r.createdAt))}</td>
            <td>${U.esc(r.names && r.names[r.createdBy] ? r.names[r.createdBy] : (r.createdByName || String(r.createdBy || '').slice(0, 8)))}</td>
            <td style="white-space:nowrap">
              ${isAdmin ? `<button class="btn btn-sm btn-ghost" type="button" data-ot-view="${U.escAttr(r.id)}">보기</button>` : ''}
              ${canSuspend && otCanTouch(r) ? `<button class="btn btn-sm btn-ghost" type="button" data-ot-timeout="${U.escAttr(r.id)}">타임아웃</button>` : ''}
              ${canSuspend && otCanTouch(r) && (st === 'active' || st === 'pending') ? `<button class="btn btn-sm btn-danger" type="button" data-ot-suspend="${U.escAttr(r.id)}">중지</button>` : ''}
              ${canSuspend && otCanTouch(r) && st === 'suspended' ? `<button class="btn btn-sm btn-primary" type="button" data-ot-resume="${U.escAttr(r.id)}">해제</button>` : ''}
              ${canDelete && st !== 'deleted' ? `<button class="btn btn-sm btn-danger" type="button" data-ot-delete="${U.escAttr(r.id)}">삭제</button>` : ''}
            </td>
          </tr>`;
        }).join('')}
      </tbody></table></div>`;

      $$('[data-ot-suspend]', box).forEach((btn) => { btn.onclick = () => otReasonDialog('suspend', btn.dataset.otSuspend, host); });
      $$('[data-ot-resume]', box).forEach((btn) => { btn.onclick = () => otReasonDialog('resume', btn.dataset.otResume, host); });
      $$('[data-ot-delete]', box).forEach((btn) => { btn.onclick = () => otReasonDialog('delete', btn.dataset.otDelete, host); });
      $$('[data-ot-timeout]', box).forEach((btn) => { btn.onclick = () => otTimeoutDialog(btn.dataset.otTimeout, host); });
      $$('[data-ot-view]', box).forEach((btn) => {
        btn.onclick = () => {
          const room = rooms.find((r) => r.id === btn.dataset.otView) || {};
          openRoomViewer(room);
        };
      });
    }
    drawRooms();
    const searchInput = $('#otRoomSearch');
    if (searchInput) searchInput.oninput = drawRooms;
    $$('[data-ot-filter]', host).forEach((btn) => {
      btn.onclick = () => {
        otFilter = btn.dataset.otFilter;
        $$('[data-ot-filter]', host).forEach((b) => b.classList.toggle('btn-primary', b === btn));
        $$('[data-ot-filter]', host).forEach((b) => b.classList.toggle('btn-ghost', b !== btn));
        drawRooms();
      };
    });

    /* ── 개설 승인 / 거절 ── */
    $$('[data-ot-approve]', host).forEach((btn) => {
      btn.onclick = async () => {
        const id = btn.dataset.otApprove;
        const room = rooms.find((r) => r.id === id) || {};
        if (!otCanTouch(room)) { U.toast('관리자가 만든 채팅방은 관리자만 처리할 수 있습니다.'); return; }
        const invites = room.invites || {};
        const need = Number((room.counts || {}).invites) || Object.keys(invites).length;
        const accepted = Object.keys(invites).filter((u) => invites[u].status === 'accepted').length;
        const ok = await U.confirmDialog({
          title: '채팅방 개설을 허가할까요?',
          message: `<strong>${U.esc(room.name || '채팅방')}</strong><br/>초대 수락 ${accepted}/${need}. ` +
            (accepted < need ? '아직 수락하지 않은 사람이 있어, 허가만 기록되고 방은 마지막 수락 때 열립니다.'
              : '모두 수락했으므로 바로 열립니다.'),
          confirmText: '허가',
        });
        if (!ok) return;
        btn.disabled = true;
        try {
          await C.ontalk.approveRoom(id);
          U.toast('개설을 허가했습니다.', 'ok');
          goTo('ontalk');
        } catch (e) { btn.disabled = false; U.toast(SOP.friendlyError(e)); }
      };
    });
    /* ── 강제 개설 (관리자 전용 · 별도 버튼) ── */
    $$('[data-ot-force]', host).forEach((btn) => {
      btn.onclick = async () => {
        const id = btn.dataset.otForce;
        if (!C.isAdmin()) { U.toast('강제 개설은 관리자만 할 수 있습니다.'); return; }
        const room = rooms.find((r) => r.id === id) || {};
        const invites = room.invites || {};
        const waiting = Object.keys(invites).filter((u) => invites[u].status === 'pending').length;
        const ok = await U.confirmDialog({
          title: '아직 수락하지 않은 사람이 있어도 열까요? (관리자)',
          message: `<strong>${U.esc(room.name || '채팅방')}</strong><br/>` +
            (waiting ? `아직 수락하지 않은 사람 <strong>${waiting}명</strong>이 있습니다. ` : '') +
            '강제 개설하면 지금 바로 대화할 수 있고, 남은 초대는 나중에 수락해도 방에 들어옵니다.',
          confirmText: '강제 개설', danger: true,
        });
        if (!ok) return;
        btn.disabled = true;
        try {
          await C.ontalk.forceOpenRoom(id);
          U.toast('채팅방을 강제 개설했습니다.', 'ok');
          goTo('ontalk');
        } catch (e) { btn.disabled = false; U.toast(SOP.friendlyError(e)); }
      };
    });
    $$('[data-ot-reject]', host).forEach((btn) => {
      btn.onclick = () => {
        const id = btn.dataset.otReject;
        const room = rooms.find((r) => r.id === id) || {};
        if (!otCanTouch(room)) { U.toast('관리자가 만든 채팅방은 관리자만 처리할 수 있습니다.'); return; }
        U.modal({
          title: `개설 거절 · ${room.name || '채팅방'}`,
          body: `<p class="muted small" style="margin-bottom:10px">거절하면 개설자와 초대받은 사람에게 사유가 보입니다.</p>
            <div class="form-grid"><div class="field"><label>사유 *</label>
              <input class="input" id="otRejectReason" maxlength="120" placeholder="예: 인원이 부족합니다" /></div>
              <p class="form-error" id="otRejectErr"></p></div>`,
          actions: [
            { label: '취소', className: 'btn-ghost' },
            { label: '거절', className: 'btn-primary', close: false, onClick: async (box, close) => {
              const why = box.querySelector('#otRejectReason').value.trim();
              if (!why) { box.querySelector('#otRejectErr').textContent = '사유를 입력해 주세요.'; return false; }
              try { await C.ontalk.rejectRoom(id, why); close(); U.toast('개설을 거절했습니다.', 'ok'); goTo('ontalk'); }
              catch (e) { box.querySelector('#otRejectErr').textContent = SOP.friendlyError(e); return false; }
            } },
          ],
        });
      };
    });

    /* ── 자동 개설 허가 / 권한 토글 ── */
    const autoInput = $('[data-ot-auto]', host);
    if (autoInput) {
      autoInput.onchange = async () => {
        const next = autoInput.checked;
        autoInput.disabled = true;
        try {
          await store.db.set('/ontalk/settings/autoApprove', next);
          await C.loadOntalkSettings();
          U.toast(next ? '자동 개설 허가를 켰습니다.' : '자동 개설 허가를 껐습니다.', 'ok');
          goTo('ontalk');
        } catch (e) {
          autoInput.checked = !next;
          autoInput.disabled = false;
          U.toast(SOP.friendlyError(e));
        }
      };
    }
    $$('[data-ot-role]', host).forEach((input) => {
      if (input.disabled) return;
      input.onchange = async () => {
        const role = input.dataset.otRole;
        const next = input.checked;
        try {
          await store.db.set('/ontalk/settings/roles/' + role, next);
          await C.loadOntalkSettings();
          buildNav();
          U.toast(next ? `${U.roleLabel(role)} ON톡 권한을 켰습니다.` : `${U.roleLabel(role)} ON톡 권한을 껐습니다.`, 'ok');
          goTo('ontalk');
        } catch (e) { input.checked = !next; U.toast(SOP.friendlyError(e)); }
      };
    });
    const hoursSave = $('#otHoursSave');
    if (hoursSave) hoursSave.onclick = async () => {
      const startMin = C.ontalk.labelToMinutes($('#otHoursStart').value);
      const endMin = C.ontalk.labelToMinutes($('#otHoursEnd').value);
      if (startMin === null || endMin === null) { U.toast('시간은 HH:MM 형식으로 입력해 주세요.'); return; }
      try {
        await store.db.set('/ontalk/settings/chatHours', {
          enabled: $('#otHoursOn').checked, startMin, endMin,
        });
        await C.loadOntalkSettings();
        U.toast('채팅 가능 시간을 저장했습니다.', 'ok');
        goTo('ontalk');
      } catch (e) { U.toast(SOP.friendlyError(e)); }
    };

    /* ── 이용 제한 ── */
    const addUidBtn = $('#otRestrictAdd');
    if (addUidBtn) addUidBtn.onclick = async () => {
      const raw = $('#otRestrictUid').value.trim();
      const reason = $('#otRestrictReason').value.trim();
      if (!raw) { U.toast('UID 또는 학번을 입력해 주세요.'); return; }
      if (!reason) { U.toast('사유를 입력해 주세요.'); return; }
      try {
        let uid = raw;
        if (/^\d{5}$/.test(raw)) {
          uid = await store.db.get('/studentIds/' + raw);
          if (!uid) { U.toast('그 학번의 계정이 없습니다.'); return; }
        }
        await store.db.set('/ontalk/restrictions/uids/' + uid, { reason, at: Date.now(), by: S().user.uid });
        await C.mod.audit('ontalkRestrict', 'ontalk/restrictions/uids/' + uid, { reason });
        U.toast('이용을 제한했습니다.', 'ok');
        goTo('ontalk');
      } catch (e) { U.toast(SOP.friendlyError(e)); }
    };
    const addIpBtn = $('#otRestrictIpAdd');
    if (addIpBtn) addIpBtn.onclick = async () => {
      const ip = $('#otRestrictIp').value.trim();
      const reason = $('#otRestrictReason').value.trim();
      if (!ip) { U.toast('IP를 입력해 주세요.'); return; }
      if (!reason) { U.toast('사유를 입력해 주세요.'); return; }
      try {
        await store.db.set('/ontalk/restrictions/ips/' + C.ipKey(ip), { reason, at: Date.now(), by: S().user.uid });
        await C.mod.audit('ontalkRestrict', 'ontalk/restrictions/ips/' + C.ipKey(ip), { reason });
        U.toast('IP 이용을 제한했습니다.', 'ok');
        goTo('ontalk');
      } catch (e) { U.toast(SOP.friendlyError(e)); }
    };
    $$('[data-ot-unrestrict-uid]', host).forEach((btn) => {
      btn.onclick = async () => {
        try {
          await store.db.remove('/ontalk/restrictions/uids/' + btn.dataset.otUnrestrictUid);
          await C.mod.audit('ontalkUnrestrict', 'ontalk/restrictions/uids/' + btn.dataset.otUnrestrictUid, {});
          U.toast('제한을 해제했습니다.', 'ok');
          goTo('ontalk');
        } catch (e) { U.toast(SOP.friendlyError(e)); }
      };
    });
    $$('[data-ot-unrestrict-ip]', host).forEach((btn) => {
      btn.onclick = async () => {
        try {
          await store.db.remove('/ontalk/restrictions/ips/' + btn.dataset.otUnrestrictIp);
          await C.mod.audit('ontalkUnrestrict', 'ontalk/restrictions/ips/' + btn.dataset.otUnrestrictIp, {});
          U.toast('IP 제한을 해제했습니다.', 'ok');
          goTo('ontalk');
        } catch (e) { U.toast(SOP.friendlyError(e)); }
      };
    });

    /* ── 강제 개설 ── */
    const forceSearch = $('#otForceSearch');
    if (forceSearch) {
      const selected = new Map();
      const updateCount = () => {
        const btn = $('#otForceMake');
        if (btn) btn.disabled = selected.size < 2;
        const c = $('#otForceCount');
        if (c) c.textContent = `${selected.size}명 선택`;
      };
      const drawCandidates = () => {
        const q = forceSearch.value.trim().toLowerCase();
        const box = $('#otForceResults');
        if (!box) return;
        if (!q) { box.innerHTML = '<p class="hint">학번·UID·이름을 입력하면 후보가 나옵니다.</p>'; return; }
        const list = Object.keys(allUsers || {}).map((uid) => Object.assign({ uid }, allUsers[uid] || {}))
          .filter((u) => String(u.name || '').toLowerCase().includes(q) || String(u.studentId || '').includes(q) || String(u.uid).includes(q))
          .slice(0, 20);
        if (!list.length) { box.innerHTML = '<p class="hint">해당하는 계정이 없습니다.</p>'; return; }
        box.innerHTML = list.map((u) => `<label class="row-item" style="padding:8px 11px;cursor:pointer">
          <input type="checkbox" data-ot-pick="${U.escAttr(u.uid)}" ${selected.has(u.uid) ? 'checked' : ''} />
          <div class="grow"><strong style="font-size:13px">${U.esc(u.name || '이름없음')}</strong>
            <div class="sub">${U.esc(U.parseStudentId(u.studentId) ? U.parseStudentId(u.studentId).fullLabel : '학번 미등록')} · ${U.esc(u.email || '')}</div></div>
          <span class="mono small">${U.esc(String(u.uid).slice(0, 8))}</span></label>`).join('');
        $$('[data-ot-pick]', box).forEach((input) => {
          input.onchange = () => {
            if (input.checked) selected.set(input.dataset.otPick, true);
            else selected.delete(input.dataset.otPick);
            updateCount();
          };
        });
      };
      forceSearch.oninput = drawCandidates;
      drawCandidates();
      updateCount();
      const make = $('#otForceMake');
      if (make) make.onclick = async () => {
        const members = Array.from(selected.keys());
        if (members.length < 2) { U.toast('2명 이상 골라 주세요.'); return; }
        const names = {};
        members.forEach((uid) => { names[uid] = (allUsers[uid] || {}).name || ''; });
        make.disabled = true;
        try {
          const res = await C.ontalk.forceCreate({ name: $('#otForceName').value, members, names });
          U.toast(res.failed.length ? '채팅방을 만들었습니다. 일부 참여자 목록 갱신은 실패했습니다.' : '채팅방을 강제 개설했습니다.', 'ok');
          goTo('ontalk');
        } catch (e) { make.disabled = false; U.toast(SOP.friendlyError(e)); }
      };
    }
  }

  /* ── 관리자 전용: 방 대화 실시간 열람 + 메시지 삭제 · 발신자 제한 ────────
     '보기'는 관리자에게만 보이고(화면), members 가 아닌 관리자도 읽는 것은 규칙에서
     admin 뿐이다. 삭제는 소프트 삭제만 가능하다(하드 삭제는 규칙이 거부). */
  function openRoomViewer(room) {
    if (S().role !== 'admin') { U.toast('대화 열람은 관리자만 할 수 있습니다.'); return; }
    const roomId = room.id;
    let off = null;
    const body = `<div class="row" style="gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px">
        ${otStatusBadge(otStatus(room))}
        <span class="badge badge-green" title="새 메시지가 바로 반영됩니다">● 실시간</span>
        <span class="muted small">${otMembersText(room)}</span>
      </div>
      <div id="otvList" style="max-height:54vh;overflow:auto;display:flex;flex-direction:column;gap:8px;padding-right:2px"></div>
      <p class="hint" style="margin-top:10px">메시지 삭제는 <strong>소프트 삭제</strong>(내용 보존, 복구 가능)이며, 발신자를 차단·시간 제한할 수 있습니다. 학생회·부관리자에게는 이 화면이 없습니다.</p>`;
    const m = U.modal({
      title: `대화 열람 · ${room.name || '채팅방'}`,
      body, wide: true,
      actions: [{ label: '닫기', className: 'btn-ghost' }],
    });
    const listEl = () => m.box.querySelector('#otvList');

    function roleOfSender(uid) {
      return allRoles[uid] || (uid === (S().user && S().user.uid) ? S().role : 'user');
    }

    function drawMsgs(msgs) {
      const box = listEl();
      if (!box) return;
      const rows = (msgs || []).filter(Boolean);
      if (!rows.length) { box.innerHTML = empty('🗨️', '아직 메시지가 없습니다.'); return; }
      box.innerHTML = rows.map((msg) => {
        const senderRole = roleOfSender(msg.uid);
        const deleted = msg.deleted === true;
        const canModerateSender = C.canActOn(senderRole, 'timeout') && msg.uid !== (S().user && S().user.uid);
        return `<div class="row-item" style="align-items:flex-start;gap:10px;padding:10px 12px;${deleted ? 'opacity:.55' : ''}">
          <div class="grow" style="min-width:0">
            <div class="row" style="gap:6px;flex-wrap:wrap;align-items:center">
              <strong style="font-size:12.8px">${U.esc(msg.name || String(msg.uid || '').slice(0, 8))}</strong>
              ${C.roleBadge(msg.role || senderRole)}
              <span class="muted small">${U.esc(U.fmtDateTime(msg.at))}</span>
              ${deleted ? '<span class="badge badge-danger">삭제됨</span>' : ''}
            </div>
            <div style="font-size:13px;white-space:pre-wrap;margin-top:4px;${deleted ? 'text-decoration:line-through' : ''}">${U.esc(msg.text || '')}</div>
            ${deleted && msg.deletedBy ? `<div class="muted small" style="font-size:11px;margin-top:2px">삭제: ${U.esc(String(msg.deletedBy).slice(0, 8))} · ${U.esc(U.rel(msg.deletedAt))}</div>` : ''}
          </div>
          <div class="row" style="gap:4px;flex-wrap:wrap;justify-content:flex-end">
            ${deleted
              ? `<button class="btn btn-sm btn-ghost" type="button" data-otv-restore="${U.escAttr(msg.key)}">복구</button>`
              : `<button class="btn btn-sm btn-danger" type="button" data-otv-del="${U.escAttr(msg.key)}">삭제</button>`}
            ${!deleted && canModerateSender ? `<button class="btn btn-sm btn-ghost" type="button" data-otv-limit="${U.escAttr(msg.uid)}">발신자 제한</button>` : ''}
          </div>
        </div>`;
      }).join('');

      $$('[data-otv-del]', box).forEach((btn) => {
        btn.onclick = async () => {
          const ok = await U.confirmDialog({
            title: '메시지를 삭제할까요?',
            message: '내용은 보존되고 화면에서만 숨김 처리됩니다. 나중에 복구할 수 있습니다.',
            confirmText: '삭제', danger: true,
          });
          if (!ok) return;
          try { await C.ontalk.softDeleteMessage(roomId, btn.dataset.otvDel); U.toast('메시지를 삭제했습니다.', 'ok'); }
          catch (e) { U.toast(SOP.friendlyError(e)); }
        };
      });
      $$('[data-otv-restore]', box).forEach((btn) => {
        btn.onclick = async () => {
          try { await C.ontalk.softDeleteMessage(roomId, btn.dataset.otvRestore, true); U.toast('메시지를 복구했습니다.', 'ok'); }
          catch (e) { U.toast(SOP.friendlyError(e)); }
        };
      });
      $$('[data-otv-limit]', box).forEach((btn) => {
        btn.onclick = () => openSenderLimit(btn.dataset.otvLimit, rows);
      });
    }

    function openSenderLimit(uid, rows) {
      const senderRole = roleOfSender(uid);
      const name = (rows.find((r) => r.uid === uid) || {}).name || String(uid).slice(0, 8);
      if (senderRole === 'admin') {
        U.toast('관리자 계정에는 제한을 걸 수 없습니다.');
        return;
      }
      U.modal({
        title: `발신자 제한 · ${name}`,
        body: `<p class="muted small" style="margin-bottom:10px">차단하면 로그인·ON톡 이용이 막히고, 시간 제한은 정해진 시간 동안만 막힙니다.</p>
          <div class="form-grid">
            <div class="field"><label>종류</label>
              <select class="select" id="otvLimitKind">
                <option value="timeout">시간 제한 (이용 제한)</option>
                <option value="ban">차단</option>
              </select></div>
            <div class="field"><label>기간</label>
              <select class="select" id="otvLimitMin">
                <option value="10">10분</option><option value="30" selected>30분</option>
                <option value="60">1시간</option><option value="360">6시간</option>
                <option value="1440">24시간</option><option value="0">영구 차단 (기간 없음)</option>
              </select></div>
            <div class="field"><label>사유 *</label><input class="input" id="otvLimitReason" maxlength="120" placeholder="예: 부적절한 말" /></div>
            <p class="form-error" id="otvLimitErr"></p>
          </div>`,
        actions: [
          { label: '취소', className: 'btn-ghost' },
          { label: '적용', className: 'btn-primary', close: false, onClick: async (box, close) => {
            const kind = box.querySelector('#otvLimitKind').value;
            const minutes = Number(box.querySelector('#otvLimitMin').value);
            const reason = box.querySelector('#otvLimitReason').value.trim();
            const err = box.querySelector('#otvLimitErr');
            if (!reason) { err.textContent = '사유를 입력해 주세요.'; return false; }
            try {
              if (kind === 'ban') await C.mod.banUid(uid, minutes, reason, senderRole);
              else await C.mod.timeout(uid, minutes || 30, reason, senderRole);
              close(); U.toast(kind === 'ban' ? '발신자를 차단했습니다.' : '발신자를 제한했습니다.', 'ok');
            } catch (e) { err.textContent = SOP.friendlyError(e); return false; }
          } },
        ],
      });
    }

    const viewerFailed = () => {
      const box = listEl();
      if (box) box.innerHTML = empty('🔒', '대화를 읽지 못했습니다. 보안 규칙이 아직 게시되지 않았는지 확인해 주세요.');
    };
    try {
      off = C.ontalk.watchMessages(roomId, (msgs) => {
        const list = (msgs || []).map((x) => ({ key: x.key, ...x }));
        drawMsgs(list);
      }, 100, viewerFailed);
    } catch (e) {
      viewerFailed();
    }
    // 모달이 닫히면 구독을 해지한다(닫기 버튼·배경 클릭·ESC 모두).
    const observer = new MutationObserver(() => {
      if (!document.body.contains(m.box)) {
        observer.disconnect();
        if (typeof off === 'function') { try { off(); } catch (e) {} }
        off = null;
      }
    });
    observer.observe(document.body, { childList: true });
  }

  function otReasonDialog(kind, roomId, host) {
    const titles = { suspend: '채팅방 중지', resume: '중지 해제', delete: '채팅방 삭제' };
    const phrases = { suspend: '중지하면 참여자 모두가 사유를 보고, 대화를 보낼 수 없습니다.', resume: '다시 대화할 수 있게 됩니다.', delete: '삭제한 방은 목록에서 「삭제됨」으로 남고 대화 내용은 보존됩니다. (복구는 관리자만)' };
    const confirmText = { suspend: '중지', resume: '해제', delete: '삭제' }[kind];
    U.modal({
      title: titles[kind],
      body: `<p class="muted small" style="margin-bottom:12px">${phrases[kind]}</p>
        <div class="form-grid">
          <div class="field"><label>사유 (참여자에게 그대로 보입니다) *</label>
            <input class="input" id="otWhy" maxlength="190" placeholder="${kind === 'delete' ? '예: 부적절한 대화' : kind === 'resume' ? '예: 정리 완료' : '예: 시험 기간 정리'}" /></div>
          <p class="form-error" id="otWhyErr"></p>
        </div>`,
      actions: [
        { label: '취소', className: 'btn-ghost' },
        { label: confirmText, className: 'btn-primary', close: false, onClick: async (box, close) => {
          const why = box.querySelector('#otWhy').value.trim();
          if (!why) { box.querySelector('#otWhyErr').textContent = '사유를 입력해 주세요.'; return false; }
          const status = kind === 'suspend' ? 'suspended' : kind === 'resume' ? 'active' : 'deleted';
          try {
            await C.ontalk.setState(roomId, status, why);
            close();
            U.toast(kind === 'suspend' ? '채팅방을 중지했습니다.' : kind === 'resume' ? '채팅방을 다시 열었습니다.' : '채팅방을 삭제했습니다.', 'ok');
            goTo('ontalk');
          } catch (e) { box.querySelector('#otWhyErr').textContent = SOP.friendlyError(e); return false; }
        } },
      ],
    });
  }

  function otTimeoutDialog(roomId, host) {
    U.modal({
      title: '채팅방 타임아웃',
      body: `<p class="muted small" style="margin-bottom:12px">지정한 시간 동안 그 방에서 메시지를 주고받을 수 없습니다. (규칙에서도 거부됩니다)</p>
        <div class="form-grid">
          <div class="field"><label>시간</label>
            <select class="select" id="otToMin">
              <option value="10">10분</option><option value="30" selected>30분</option>
              <option value="60">1시간</option><option value="360">6시간</option>
              <option value="1440">24시간</option><option value="0">타임아웃 해제</option>
            </select></div>
          <div class="field"><label>사유 (타임아웃일 때 필수)</label><input class="input" id="otToReason" maxlength="120" placeholder="예: 정리 시간" /></div>
          <p class="form-error" id="otToErr"></p>
        </div>`,
      actions: [
        { label: '취소', className: 'btn-ghost' },
        { label: '적용', className: 'btn-primary', close: false, onClick: async (box, close) => {
          try {
            await C.ontalk.setTimeout(roomId, Number(box.querySelector('#otToMin').value), box.querySelector('#otToReason').value.trim());
            close(); U.toast('타임아웃을 적용했습니다.', 'ok'); goTo('ontalk');
          } catch (e) { box.querySelector('#otToErr').textContent = SOP.friendlyError(e); return false; }
        } },
      ],
    });
  }

  /* ══ timetable settings ═════════════════════════════════════════════ */

  const TT_DAY_KEYS = ['월', '화', '수', '목', '금'];
  const TT_GRADES = [1, 2, 3];
  const TT_CLASSES = Array.from({ length: 12 }, (_, i) => i + 1);
  const TT_PERIODS = Array.from({ length: 12 }, (_, i) => i + 1);

  /* 수기 수정 권한 — admin 은 언제나, subadmin 은 「권한 관리 → 시간표 직접 수정(timetable_edit)」을 켰을 때만.
     학생회에게는 토글 자체가 없다(규칙에서도 studentcouncil: true 를 거부). */
  function canEditTimetable() {
    return C.isAdmin() || C.capOn('timetable_edit') === true;
  }

  function timetableSelectOptions(values, selected) {
    return values.map((v) => `<option value="${v}"${String(v) === String(selected) ? ' selected' : ''}>${v}</option>`).join('');
  }

  async function loadTimetableEditorGrid(host) {
    const grid = $('#ttEGrid', host);
    if (!grid) return;
    const grade = Number($('#ttEGrade', host).value);
    const klass = Number($('#ttEClass', host).value);
    const week = Number($('#ttEWeek', host).value);
    grid.innerHTML = '<div class="skeleton" style="height:120px"></div>';
    let snapshot = null;
    try { snapshot = await C.loadTimetableSnapshot({ force: true }); } catch (e) { snapshot = null; }
    const days = C.classSchedule(snapshot, week, grade, klass) || [];
    const maxPeriod = Math.max(7, ...days.map((d) => (d.periods || []).length));
    if (!snapshot || !days.length) {
      grid.innerHTML = `<p class="hint">${snapshot ? '이 반 시간표가 비어 있습니다. 아래에서 교시를 골라 저장하면 바로 보입니다.' : '아직 시간표 스냅숏이 없습니다. 「지금 동기화」로 먼저 가져와 주세요.'}</p>`;
      return;
    }
    let head = '<tr><th>교시</th>' + days.map((d) => `<th>${U.esc(d.day.replace('요일', ''))}</th>`).join('') + '</tr>';
    let body = '';
    for (let p = 1; p <= maxPeriod; p++) {
      body += `<tr><td>${p}</td>` + days.map((d) => {
        const cell = (d.periods || []).find((x) => x.period === p);
        const text = cell && cell.lesson ? U.esc(cell.lesson) : '–';
        const teacher = cell && cell.teacher ? `<span class="tt-teacher">${U.esc(cell.teacher)}</span>` : '';
        return `<td style="cursor:pointer" data-tt-cell="${d.day.replace('요일', '')}:${p}" title="눌러서 수정">${text}${teacher}</td>`;
      }).join('') + '</tr>';
    }
    grid.innerHTML = `<div class="tt-wrap"><table class="tt"><thead>${head}</thead><tbody>${body}</tbody></table></div>
      <p class="hint" style="margin-top:8px">칸을 누르면 아래 입력상자가 그 자리로 채워집니다.</p>`;
    $$('[data-tt-cell]', grid).forEach((cell) => {
      cell.onclick = () => {
        const [day, period] = cell.dataset.ttCell.split(':');
        $('#ttEDay', host).value = TT_DAY_KEYS.indexOf(day) >= 0 ? day : $('#ttEDay', host).value;
        $('#ttEPeriod', host).value = period;
        const match = days.find((d) => d.day === day + '요일');
        const hit = match && (match.periods || []).find((x) => x.period === Number(period));
        $('#ttELesson', host).value = (hit && hit.lesson) || '';
        $('#ttETeacher', host).value = (hit && hit.teacher) || '';
        $('#ttELesson', host).focus();
      };
    });
  }

  async function saveTimetableCell(host) {
    const err = $('#ttEErr', host);
    err.textContent = '';
    if (!canEditTimetable()) { err.textContent = '시간표 수정 권한이 없습니다.'; return; }
    if (!C.isActiveAccount()) { err.textContent = '승인된 계정만 수정할 수 있습니다.'; return; }
    const grade = Number($('#ttEGrade', host).value);
    const klass = Number($('#ttEClass', host).value);
    const week = Number($('#ttEWeek', host).value);
    const day = $('#ttEDay', host).value;
    const period = $('#ttEPeriod', host).value;
    const lesson = $('#ttELesson', host).value.trim().slice(0, 40);
    const teacher = $('#ttETeacher', host).value.trim().slice(0, 20);
    if (TT_DAY_KEYS.indexOf(day) < 0) { err.textContent = '요일이 올바르지 않습니다.'; return; }
    const classKey = `${grade}-${klass}`;
    const cellPath = `/timetable/weeks/${week}/classes/${classKey}/periods/${day}/${period}`;
    const now = Date.now();
    let snapshot = null;
    try { snapshot = await C.loadTimetableSnapshot({ force: true }); } catch (e) { snapshot = null; }
    const school = (snapshot && snapshot.schoolName) || (C.settings().schoolName || cfg.defaultSchool);
    try {
      if (lesson) await store.db.set(cellPath, teacher ? { lesson, teacher } : { lesson });
      else await store.db.remove(cellPath);
      /* 누가·언제 고쳤는지 — 규칙이 updatedBy === auth.uid, updatedAt ±5분을 확인한다 */
      await store.db.update('/timetable', {
        schoolName: school,
        updatedAt: now,
        updatedBy: S().user.uid,
        updatedByRole: S().role,
        manualEdited: true,
      });
      await store.db.update(`/timetable/weeks/${week}/classes/${classKey}`, { updatedAt: now, updatedBy: S().user.uid }).catch(() => {});
      U.toast(lesson ? `${classKey} ${day}${period}교시를 저장했습니다.` : `${classKey} ${day}${period}교시를 비웠습니다.`, 'ok');
      await C.loadTimetableSnapshot({ force: true }).catch(() => null);
      await loadTimetableEditorGrid(host);
    } catch (e) {
      err.textContent = SOP.friendlyError(e);
    }
  }

  async function renderTimetableSettings(host) {
    await C.loadSettings();
    const st = C.settings();
    const allowed = (st.timetable && st.timetable.allowedSchools) || {};
    const blocked = (st.timetable && st.timetable.blockedClasses) || {};
    const cfgT = C.timetableCfg();
    let snapshot = null;
    try { snapshot = await C.loadTimetableSnapshot({ force: true }); } catch (e) { snapshot = null; }
    const updatedAt = C.timetableUpdatedAt(snapshot);
    const editable = canEditTimetable();
    host.innerHTML = panelHead('시간표 설정', '조회할 학교, 수기 수정, 자동 갱신 주기를 관리합니다.') + `
      <div class="admin-card">
        <h3>동기화 상태</h3>
        <div class="list" style="gap:6px">
          <div class="row-item" style="padding:9px 11px"><div class="grow">마지막 갱신</div><span class="mono small">${updatedAt ? U.esc(U.fmtDateTime(updatedAt)) : '없음'}</span></div>
          <div class="row-item" style="padding:9px 11px"><div class="grow">갱신한 주체</div><span class="mono small">${U.esc((snapshot && (snapshot.updatedByRole || snapshot.updatedBy)) || '—')}${snapshot && snapshot.manualEdited ? ' · 수기 수정 포함' : ''}</span></div>
          <div class="row-item" style="padding:9px 11px"><div class="grow">쿨다운 / 자동 갱신</div><span class="mono small">${cfgT.manualCooldownMin}분 · ${cfgT.autoMaxAgeMin}분마다 · 매일 ${cfgT.dailyRefreshTime}</span></div>
        </div>
        <div class="row" style="margin-top:12px;gap:8px;flex-wrap:wrap">
          <button class="btn btn-primary" type="button" id="ttSyncNow">지금 동기화</button>
          <span class="hint" id="ttSyncHint">컴시간에서 가져와 모든 학생 화면을 한 번에 갱신합니다.</span>
        </div>
      </div>
      ${editable ? `<div class="admin-card">
        <h3>시간표 직접 수정 <span class="badge badge-accent">수기</span></h3>
        <p class="hint">자동 동기화가 놓친 칸을 직접 고칩니다. 저장하면 <code>updatedBy</code>·<code>updatedAt</code>·<code>manualEdited</code> 가 함께 기록되고 모든 학생 화면에 바로 반영됩니다.${C.isAdmin() ? '' : ' (부관리자 권한: 시간표 직접 수정)'}</p>
        <div class="form-grid two">
          <div class="field"><label>학년</label><select class="select" id="ttEGrade">${timetableSelectOptions(TT_GRADES, 1)}</select></div>
          <div class="field"><label>반</label><select class="select" id="ttEClass">${timetableSelectOptions(TT_CLASSES, 2)}</select></div>
        </div>
        <div class="form-grid two">
          <div class="field"><label>주</label><select class="select" id="ttEWeek"><option value="0">이번 주</option><option value="1">다음 주</option></select></div>
          <div class="field"><label>요일</label><select class="select" id="ttEDay">${TT_DAY_KEYS.map((d) => `<option value="${d}">${d}요일</option>`).join('')}</select></div>
        </div>
        <div class="form-grid two">
          <div class="field"><label>교시</label><select class="select" id="ttEPeriod">${timetableSelectOptions(TT_PERIODS, 1)}</select></div>
          <div class="field"><label>과목</label><input class="input" id="ttELesson" maxlength="40" placeholder="예: 국어" /></div>
        </div>
        <div class="field"><label>선생님 (선택)</label><input class="input" id="ttETeacher" maxlength="20" placeholder="예: 김선생" /></div>
        <div class="row" style="gap:8px;margin-top:10px;flex-wrap:wrap">
          <button class="btn btn-primary" type="button" id="ttESave">저장</button>
          <button class="btn btn-ghost" type="button" id="ttEClear">칸 비우기</button>
          <button class="btn btn-ghost" type="button" id="ttELoad">새로고침</button>
        </div>
        <p class="form-error" id="ttEErr"></p>
        <div id="ttEGrid" style="margin-top:12px"></div>
      </div>` : ''}
      ${C.isAdmin() ? `<div class="admin-card">
        <h3>자동 갱신 주기 <span class="badge">admin 전용</span></h3>
        <p class="hint">이 값은 관리자만 바꿀 수 있습니다(규칙에서도 admin 쓰기만 허용). 학생 화면은 이 값을 읽어 언제 조용히 동기화할지 정합니다.</p>
        <div class="form-grid two">
          <div class="field"><label>수동 갱신 쿨다운 (분)</label><input class="input" id="ttCooldown" type="number" min="1" max="1440" value="${cfgT.manualCooldownMin}" /></div>
          <div class="field"><label>자동 갱신 최대 경과 (분)</label><input class="input" id="ttMaxAge" type="number" min="1" max="10080" value="${cfgT.autoMaxAgeMin}" /></div>
        </div>
        <div class="field"><label>매일 갱신 시각 (한국 시간 HH:MM)</label><input class="input" id="ttDaily" maxlength="5" placeholder="07:30" value="${U.escAttr(cfgT.dailyRefreshTime)}" /></div>
        <div class="row" style="gap:8px;margin-top:10px"><button class="btn btn-primary" type="button" id="ttPolicySave">저장</button></div>
        <p class="form-error" id="ttPolicyErr"></p>
      </div>` : ''}
      <div class="admin-grid">
        <div class="admin-card">
          <h3>기본 학교</h3>
          <div class="sid-lookup"><input class="input" id="ttSchool" value="${U.escAttr(st.schoolName || cfg.defaultSchool)}" style="max-width:260px;font-family:var(--font)" />
            <button class="btn btn-primary" type="button" id="ttSchoolSave">저장</button></div>
          <p class="hint" style="margin-top:10px">학생 시간표는 이 학교 기준으로 조회됩니다. (컴시간 알리미에 등록된 이름 · Render API 도 이 학교만 조회)</p>
        </div>
        <div class="admin-card">
          <h3>허용 학교</h3>
          <div class="sid-lookup"><input class="input" id="ttAllowed" placeholder="중계중학교" style="font-family:var(--font)" /><button class="btn btn-primary" type="button" id="ttAllowedAdd">추가</button></div>
          <div class="list" style="margin-top:10px;gap:6px">
            ${Object.keys(allowed).map((k) => `<div class="row-item" style="padding:8px 10px"><div class="grow">${U.esc(k)}</div><button class="btn btn-sm btn-ghost" type="button" data-tt-remove="allowed:${U.escAttr(k)}">삭제</button></div>`).join('') || '<p class="hint">등록된 학교가 없습니다. (비어 있으면 제한 없음)</p>'}
          </div>
        </div>
      </div>
      <div class="admin-card">
        <h3>차단 학급</h3>
        <div class="sid-lookup"><input class="input" id="ttBlocked" placeholder="1-2" maxlength="5" /><button class="btn btn-primary" type="button" id="ttBlockedAdd">차단</button></div>
        <div class="list" style="margin-top:10px;gap:6px">
          ${Object.keys(blocked).map((k) => `<div class="row-item" style="padding:8px 10px"><div class="grow">${U.esc(k)}</div><button class="btn btn-sm btn-ghost" type="button" data-tt-remove="blocked:${U.escAttr(k)}">해제</button></div>`).join('') || '<p class="hint">차단된 학급이 없습니다.</p>'}
        </div>
      </div>`;

    $('#ttSyncNow').onclick = async () => {
      const btn = $('#ttSyncNow');
      const hint = $('#ttSyncHint');
      const cd = C.timetableCooldown();
      if (cd.blocked) { hint.textContent = `방금 갱신했습니다. ${C.formatWait(cd.remainingSec)} 뒤에 다시 시도할 수 있어요.`; return; }
      btn.disabled = true; btn.textContent = '가져오는 중…';
      try {
        const result = await C.requestTimetableSync({ manual: true });
        if (result.reason === 'no-api') hint.textContent = 'firebase-config.js 의 timetableApiUrl 이 없습니다.';
        else if (!result.ok) hint.textContent = result.detail || '동기화에 실패했습니다.';
        else if (result.updated) { U.toast('시간표를 갱신했습니다.', 'ok'); await C.loadTimetableSnapshot({ force: true }); renderTimetableSettings(host); }
        else if (result.skipped) hint.textContent = `쿨다운 중입니다. ${C.formatWait(result.remainingSec)} 뒤에 가능합니다.`;
        else hint.textContent = '갱신할 내용이 없습니다.';
      } finally {
        btn.disabled = false; btn.textContent = '지금 동기화';
      }
    };

    const policySave = $('#ttPolicySave');
    if (policySave) {
      policySave.onclick = async () => {
        const err = $('#ttPolicyErr');
        err.textContent = '';
        const cooldown = Number($('#ttCooldown').value);
        const maxAge = Number($('#ttMaxAge').value);
        const daily = $('#ttDaily').value.trim();
        if (!(cooldown >= 1 && cooldown <= 1440)) { err.textContent = '쿨다운은 1~1440분 사이여야 합니다.'; return; }
        if (!(maxAge >= 1 && maxAge <= 10080)) { err.textContent = '자동 갱신 최대 경과는 1~10080분 사이여야 합니다.'; return; }
        if (!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(daily)) { err.textContent = '시각은 HH:MM (00:00~23:59) 형식으로 입력해 주세요.'; return; }
        try {
          await store.db.set('/settings/timetableApi', {
            manualCooldownMin: Math.trunc(cooldown),
            autoMaxAgeMin: Math.trunc(maxAge),
            dailyRefreshTime: daily,
            updatedAt: Date.now(),
            updatedBy: S().user.uid,
          });
          await C.loadSettings();
          U.toast('자동 갱신 주기를 저장했습니다.', 'ok');
          renderTimetableSettings(host);
        } catch (e) { err.textContent = SOP.friendlyError(e); }
      };
    }

    const gradeSel = $('#ttEGrade');
    if (gradeSel) {
      await loadTimetableEditorGrid(host);
      ['#ttEGrade', '#ttEClass', '#ttEWeek'].forEach((sel) => {
        const el = $(sel, host);
        if (el) el.onchange = () => loadTimetableEditorGrid(host);
      });
      $('#ttELoad', host).onclick = () => loadTimetableEditorGrid(host);
      $('#ttESave', host).onclick = () => saveTimetableCell(host);
      $('#ttEClear', host).onclick = async () => {
        $('#ttELesson', host).value = '';
        $('#ttETeacher', host).value = '';
        await saveTimetableCell(host);
      };
    }

    $('#ttSchoolSave').onclick = async () => {
      try { await store.db.set('/settings/schoolName', $('#ttSchool').value.trim()); await C.loadSettings(); U.toast('저장했습니다.', 'ok'); }
      catch (e) { U.toast(SOP.friendlyError(e)); }
    };
    $('#ttAllowedAdd').onclick = async () => {
      const v = $('#ttAllowed').value.trim();
      if (!v) return;
      try { await store.db.set('/settings/timetable/allowedSchools/' + v, true); await C.loadSettings(); U.toast('추가했습니다.', 'ok'); renderTimetableSettings(host); }
      catch (e) { U.toast(SOP.friendlyError(e)); }
    };
    $('#ttBlockedAdd').onclick = async () => {
      const v = $('#ttBlocked').value.trim();
      if (!/^\d-\d{1,2}$/.test(v)) { U.toast('1-2 형식으로 입력해 주세요.'); return; }
      try { await store.db.set('/settings/timetable/blockedClasses/' + v, true); await C.loadSettings(); U.toast('차단했습니다.', 'ok'); renderTimetableSettings(host); }
      catch (e) { U.toast(SOP.friendlyError(e)); }
    };
    $$('[data-tt-remove]', host).forEach((btn) => {
      btn.onclick = async () => {
        const [kind, key] = btn.dataset.ttRemove.split(':');
        const path = kind === 'allowed' ? '/settings/timetable/allowedSchools/' : '/settings/timetable/blockedClasses/';
        try { await store.db.remove(path + key); await C.loadSettings(); U.toast('적용했습니다.', 'ok'); renderTimetableSettings(host); }
        catch (e) { U.toast(SOP.friendlyError(e)); }
      };
    });
  }

  /* ══ per-user limits ════════════════════════════════════════════════ */
  async function renderUserLimits(host) {
    host.innerHTML = panelHead('학생별 탭 이용 제한', '학번으로 학생을 찾아 특정 탭이나 채팅 쓰기만 막을 수 있습니다.') + `
      <div class="admin-card">
        <h3>학생 찾기</h3>
        <div class="sid-lookup"><input class="input" id="ulSid" maxlength="5" placeholder="10224" /><button class="btn btn-primary" type="button" id="ulFind">조회</button></div>
        <div id="ulResult" style="margin-top:14px"></div>
      </div>`;

    $('#ulFind').onclick = async () => {
      const sid = $('#ulSid').value.trim();
      const hostBox = $('#ulResult');
      if (!/^\d{5}$/.test(sid)) { hostBox.innerHTML = '<p class="form-error">5자리 학번을 입력해 주세요.</p>'; return; }
      const uid = await store.db.get('/studentIds/' + sid);
      if (!uid) { hostBox.innerHTML = '<p class="hint">해당 학번의 계정이 없습니다.</p>'; return; }
      const profile = allUsers[uid] || (await store.db.get('/users/' + uid)) || {};
      const targetRole = roleOf(uid);
      if (targetRole === 'admin') {
        hostBox.innerHTML = userCard(uid, profile, targetRole) +
          '<p class="hint" style="margin-top:12px">🔒 관리자 계정은 어떤 제한도 걸 수 없습니다. (역할 자체는 Firebase Console에서만 바꿀 수 있습니다)</p>';
        return;
      }
      const blocks = profile.blocks || {};
      hostBox.innerHTML = userCard(uid, profile, roleOf(uid)) + `
        <div class="list" style="margin-top:12px;gap:6px">
          ${C.TABS.filter((t) => t.key !== 'home' && t.key !== 'admin').map((t) => `
            <div class="row-item" style="padding:9px 11px">
              <span>${t.icon}</span><div class="grow">${U.esc(t.label)}</div>
              <label class="switch"><input type="checkbox" data-block="${t.key}" ${blocks[t.key] ? 'checked' : ''}/><span></span></label>
            </div>`).join('')}
          <div class="row-item" style="padding:9px 11px"><span>💬</span><div class="grow">채팅 메시지 보내기 금지</div>
            <label class="switch"><input type="checkbox" data-block="chat_send" ${blocks['chat_send'] ? 'checked' : ''}/><span></span></label></div>
        </div>
        <p class="hint" style="margin-top:10px">스위치를 켜면 해당 탭/기능이 차단됩니다.</p>`;

      $$('[data-block]', hostBox).forEach((input) => {
        input.onchange = async () => {
          const key = input.dataset.block;
          try {
            await store.db.update('/users/' + uid + '/blocks', { [key]: input.checked ? true : null });
            profile.blocks = profile.blocks || {};
            if (input.checked) profile.blocks[key] = true; else delete profile.blocks[key];
            allUsers[uid] = profile;
            U.toast('저장했습니다.', 'ok');
          } catch (e) { input.checked = !input.checked; U.toast(SOP.friendlyError(e)); }
        };
      });
    };
  }

  /* ══ messages ═══════════════════════════════════════════════════════ */
  async function renderMessages(host) {
    const sent = (await store.db.get('/messages').catch(() => ({}))) || {};
    const list = Object.keys(sent).map((k) => ({ key: k, ...sent[k] })).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 20);
    host.innerHTML = panelHead('쪽지 전송', '특정 학생, 학년, 반 전체에 쪽지를 보냅니다. 받은 사람만 내용을 볼 수 있습니다.') + `
      <div class="admin-card">
        <h3>새 쪽지</h3>
        <div class="form-grid two">
          <div class="field"><label>대상</label>
            <select class="select" id="dmType"><option value="uid">학번</option><option value="class">반</option><option value="grade">학년</option><option value="all">전체</option></select></div>
          <div class="field"><label>값</label><input class="input" id="dmValue" placeholder="10224 또는 1-2 또는 1" /></div>
        </div>
        <div class="form-grid" style="margin-top:12px">
          <div class="field"><label>제목 *</label><input class="input" id="dmTitle" maxlength="80" /></div>
          <div class="field"><label>내용 *</label><textarea class="textarea" id="dmBody" maxlength="1500"></textarea></div>
          <p class="form-error" id="dmErr"></p>
          <div><button class="btn btn-primary" type="button" id="dmSend">쪽지 보내기</button></div>
        </div>
      </div>
      <div class="admin-card">
        <h3>최근 보낸 쪽지 <span class="badge">${list.length}</span></h3>
        <div class="list" style="gap:8px">
          ${list.length ? list.map((m) => `<div class="row-item">
            <div class="grow"><div style="font-weight:700;font-size:13.4px">${U.esc(m.title || '')}</div>
              <div class="sub">${U.esc(targetLabel(m.to))} · ${U.esc(U.fmtDateTime(m.createdAt))}</div></div>
            <span class="badge">${U.esc(m.fromName || '')}</span>
          </div>`).join('') : '<p class="hint">보낸 쪽지가 없습니다.</p>'}
        </div>
      </div>`;

    $('#dmSend').onclick = async () => {
      const type = $('#dmType').value;
      const value = $('#dmValue').value.trim();
      const title = $('#dmTitle').value.trim();
      const body = $('#dmBody').value.trim();
      const err = $('#dmErr');
      if (!title || !body) { err.textContent = '제목과 내용을 입력해 주세요.'; return; }
      try {
        const recipients = await recipientsFor(type, value);
        if (!recipients.length) { err.textContent = '해당하는 받는 사람이 없습니다.'; return; }
        const key = await store.db.push('/messages', {
          title, body, fromUid: S().user.uid, fromName: S().profile.name || '관리자', byRole: S().role,
          to: { type, value: type === 'all' ? 'all' : type === 'class' ? value : type === 'grade' ? Number(value) : value },
          createdAt: Date.now(), readBy: {},
        });
        const patch = {};
        recipients.forEach((uid) => { patch[uid + '/' + key] = true; });
        await store.db.update('/inbox', patch);
        U.toast(`${recipients.length}명에게 쪽지를 보냈습니다.`, 'ok');
        renderMessages(host);
      } catch (e) { err.textContent = SOP.friendlyError(e); }
    };
  }

  function targetLabel(to) {
    if (!to) return '대상 없음';
    if (to.type === 'uid') return `학번 ${to.value} 계정`;
    if (to.type === 'class') return `${to.value}반 전체`;
    if (to.type === 'grade') return `${to.value}학년 전체`;
    return '전체';
  }

  async function recipientsFor(type, value) {
    if (type === 'uid') {
      if (!/^\d{5}$/.test(value)) throw new Error('학번은 5자리 숫자입니다.');
      const uid = await store.db.get('/studentIds/' + value);
      return uid ? [uid] : [];
    }
    /* 2026-12-12 — 부관리자는 /users 목록을 읽을 수 없어, 학번 색인(/studentIds)으로 대상을 고른다.
       학번 5자리는 학년(1)·반(2)·번호(2)이므로 프로필을 열지 않고도 학년·반을 알 수 있다. */
    const users = allUsers && Object.keys(allUsers).length ? allUsers : null;
    if (users) {
      return Object.keys(users).filter((uid) => {
        const u = users[uid] || {};
        if (type === 'all') return true;
        if (type === 'grade') return Number(u.grade) === Number(value);
        if (type === 'class') return `${u.grade}-${u.classNum}` === value;
        return false;
      });
    }
    const sids = (await store.db.get('/studentIds')) || {};
    const wantClass = type === 'class' ? String(value).split('-') : null;
    return Object.keys(sids).filter((sid) => {
      if (!/^\d{5}$/.test(sid)) return false;
      if (type === 'all') return true;
      if (type === 'grade') return sid[0] === String(value);
      if (wantClass) return sid[0] === wantClass[0] && sid[1] === wantClass[1];
      return false;
    }).map((sid) => sids[sid]).filter(Boolean);
  }

  /* ══ accounts ═══════════════════════════════════════════════════════ */
  async function renderAccounts(host) {
    await refreshUsers();
    const users = Object.keys(allUsers).map((uid) => ({ uid, ...allUsers[uid] }));
    const grades = Array.from(new Set(users.map((u) => u.grade).filter((g) => g))).sort();
    const pendingCount = C.pendingUsers(allUsers).length;
    host.innerHTML = panelHead('계정 조회', '계정을 학년·반으로 조회합니다. 역할(roles)은 읽기 전용이며 Firebase Console에서만 변경할 수 있습니다.') + `
      ${usersLoadError ? `<div class="admin-card"><p class="hint">⚠️ 계정 목록을 불러오지 못했습니다.${usersLoadMessage ? ' — ' + U.esc(usersLoadMessage) : ''}</p></div>` : ''}
      <div class="admin-card">
        <div class="row" style="gap:8px;flex-wrap:wrap">
          <select class="select" id="accGrade" style="max-width:130px"><option value="">전체 학년</option>${grades.map((g) => `<option value="${g}">${g}학년</option>`).join('')}</select>
          <input class="input" id="accClass" placeholder="반 (예: 2)" style="max-width:130px" inputmode="numeric" />
          <input class="input" id="accSearch" placeholder="이름 또는 학번" style="max-width:220px" />
          <select class="select" id="accStatus" style="max-width:150px">
            <option value="">모든 가입 상태</option>
            <option value="pending">승인 대기${pendingCount ? ` (${pendingCount})` : ''}</option>
            <option value="rejected">거절</option>
            <option value="approved">승인</option>
          </select>
          <button class="btn btn-primary" type="button" id="accApply">적용</button>
          <span class="muted small" id="accCount"></span>
        </div>
        <div id="accTable" style="margin-top:14px"></div>
      </div>`;

    function draw() {
      const g = $('#accGrade').value;
      const c = $('#accClass').value.trim();
      const q = $('#accSearch').value.trim().toLowerCase();
      const st = $('#accStatus').value;
      const filtered = users.filter((u) => {
        if (g && String(u.grade) !== String(g)) return false;
        if (c && String(u.classNum) !== String(c)) return false;
        if (q && !(`${u.name || ''}`.toLowerCase().includes(q) || String(u.studentId || '').includes(q) || String(u.uid).includes(q))) return false;
        if (st && C.profileStatus(u) !== st) return false;
        return true;
      }).sort((a, b) => String(a.grade).localeCompare(String(b.grade)) || String(a.classNum).localeCompare(String(b.classNum)) || String(a.number).localeCompare(String(b.number)));
      $('#accCount').textContent = `${filtered.length}명`;
      const canAct = C.canApproveSignups() && S().role === 'admin';
      $('#accTable').innerHTML = table(
        ['이름', '학번', '역할', '가입 상태', '이용 상태', ''],
        filtered.slice(0, 200).map((u) => {
          const role = roleOf(u.uid);
          const status = C.profileStatus(u);
          const act = canAct && status !== 'approved'
            ? `<button class="btn btn-sm btn-primary" type="button" data-approve="${U.escAttr(u.uid)}">승인</button>`
              + (status === 'pending' ? ` <button class="btn btn-sm btn-ghost" type="button" data-reject="${U.escAttr(u.uid)}">거절</button>` : '')
            : (status === 'approved' && canAct ? '<span class="badge badge-green">승인됨</span>' : '');
          return `<tr>
            <td>${U.esc(u.name || '—')}</td>
            <td class="mono">${U.esc(u.studentId || '—')}</td>
            <td>${C.roleBadge(role)}</td>
            <td>${statusBadge(status)}</td>
            <td>${u.timeoutUntil > Date.now() ? '<span class="badge badge-danger">시간제한</span>' : '<span class="badge badge-green">정상</span>'}</td>
            <td style="white-space:nowrap">${act}</td>
          </tr>`;
        })
      );
      bindApprovalActions($('#accTable'), host, null, async () => { await refreshUsers(); buildNav(); await renderAccounts(host); });
    }
    $('#accApply').onclick = draw;
    $('#accStatus').onchange = draw;
    $('#accSearch').addEventListener('keydown', (e) => { if (e.key === 'Enter') draw(); });
    draw();
  }

  /* ══ reels domains ═════════════════════════════════════════════════ */
  async function renderReels(host) {
    await C.loadSettings();
    const map = C.settings().allowedReelsDomains || {};
    const list = Object.keys(map).map((k) => ({ key: k, domain: map[k] })).filter((e) => typeof e.domain === 'string' && e.domain);
    host.innerHTML = panelHead('릴스 공유 도메인', '학생이 릴스로 공유할 수 있는 도메인만 허용합니다.') + `
      <div class="admin-card">
        <div class="sid-lookup">
          <input class="input" id="rlDomain" placeholder="instagram.com" style="max-width:260px;font-family:var(--mono)" />
          <button class="btn btn-primary" type="button" id="rlAdd">추가</button>
        </div>
        <div class="list" style="margin-top:12px;gap:6px">
          ${list.length ? list.map((e) => `<div class="row-item" style="padding:9px 11px"><div class="grow mono">${U.esc(e.domain)}</div><button class="btn btn-sm btn-ghost" type="button" data-rl-del="${U.escAttr(e.key)}">삭제</button></div>`).join('') : '<p class="hint">허용 도메인이 없습니다. 학생은 릴스를 공유할 수 없습니다.</p>'}
        </div>
        <p class="hint" style="margin-top:10px">하위 도메인도 허용됩니다. (예: m.youtube.com)</p>
      </div>`;

    $('#rlAdd').onclick = async () => {
      let v = $('#rlDomain').value.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '');
      if (!v || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(v)) { U.toast('도메인 형식으로 입력해 주세요. (예: instagram.com)'); return; }
      try {
        await store.db.set('/settings/allowedReelsDomains/' + v.replace(/\./g, '_'), v);
        await C.loadSettings(); U.toast('추가했습니다.', 'ok'); renderReels(host);
      } catch (e) { U.toast(SOP.friendlyError(e)); }
    };
    $$('[data-rl-del]', host).forEach((btn) => {
      btn.onclick = async () => {
        try { await store.db.remove('/settings/allowedReelsDomains/' + btn.dataset.rlDel); await C.loadSettings(); U.toast('삭제했습니다.', 'ok'); renderReels(host); }
        catch (e) { U.toast(SOP.friendlyError(e)); }
      };
    });
  }

  /* ══ screen time ════════════════════════════════════════════════════ */
  async function renderScreenTime(host) {
    await C.loadSettings();
    const st = C.settings().screenTime || {};
    const usageRaw = (await store.db.get('/screenTime').catch(() => ({}))) || {};
    const today = U.todayKey();
    const rows = Object.keys(usageRaw).map((uid) => {
      const rec = (usageRaw[uid] || {})[today] || {};
      return { uid, seconds: rec.seconds || 0, extraMin: rec.extraMin || 0, lastAt: rec.lastAt || 0 };
    }).filter((r) => r.seconds > 0).sort((a, b) => b.seconds - a.seconds);

    host.innerHTML = panelHead('스크린타임', '하루 이용 한도와 기간별(예: 시험기간) 한도를 설정합니다. 학생은 한도 소진 후 스스로 시간을 추가할 수 있습니다.') + `
      <div class="admin-grid">
        <div class="admin-card">
          <h3>기본 하루 한도</h3>
          <div class="row" style="gap:9px;flex-wrap:wrap">
            <input class="input" id="stDaily" type="number" min="0" max="1440" value="${Number(st.dailyLimitMin || 0)}" style="max-width:120px" />
            <span class="muted small">분 (0 = 제한 없음)</span>
            <button class="btn btn-primary btn-sm" type="button" id="stDailySave">저장</button>
          </div>
          <hr class="divider" style="margin:16px 0" />
          <h3>자발적 시간 추가</h3>
          <label class="checkline"><input type="checkbox" id="stAllow" ${st.allowExtension !== false ? 'checked' : ''}/> 학생이 직접 시간 추가 허용</label>
          <div class="row" style="gap:9px;margin-top:10px;flex-wrap:wrap">
            <div class="field" style="max-width:120px"><label>1회 추가(분)</label><input class="input" id="stStep" type="number" min="1" max="120" value="${Number(st.extensionStepMin || 10)}" /></div>
            <div class="field" style="max-width:120px"><label>최대 추가(분)</label><input class="input" id="stMax" type="number" min="0" max="600" value="${Number(st.maxExtensionMin || 60)}" /></div>
          </div>
          <button class="btn btn-primary btn-sm" type="button" id="stExtSave" style="margin-top:10px">저장</button>
        </div>
        <div class="admin-card">
          <h3>기간별 한도</h3>
          <div class="form-grid">
            <div class="form-grid two">
              <div class="field"><label>시작일</label><input class="input" type="date" id="stFrom" /></div>
              <div class="field"><label>종료일</label><input class="input" type="date" id="stTo" /></div>
            </div>
            <div class="form-grid two">
              <div class="field"><label>한도(분)</label><input class="input" type="number" id="stLimit" min="0" max="1440" value="10" /></div>
              <div class="field"><label>이름</label><input class="input" id="stLabel" placeholder="시험기간" maxlength="20" /></div>
            </div>
            <button class="btn btn-primary btn-sm" type="button" id="stSchedAdd">기간 한도 추가</button>
          </div>
          <div class="list" style="margin-top:12px;gap:6px">
            ${(st.schedules || []).map((s, i) => `<div class="row-item" style="padding:9px 11px"><div class="grow"><strong>${U.esc(s.label || '기간 한도')}</strong>
              <div class="sub">${U.esc(s.from)} ~ ${U.esc(s.to)} · ${Number(s.limitMin)}분</div></div>
              <button class="btn btn-sm btn-ghost" type="button" data-st-del="${i}">삭제</button></div>`).join('') || '<p class="hint">등록된 기간 한도가 없습니다.</p>'}
          </div>
        </div>
      </div>
      <div class="admin-card">
        <h3>오늘 사용 현황 <span class="badge">${U.esc(today)}</span></h3>
        ${rows.length ? table(['학생', '사용 시간', '추가', '최근'], rows.slice(0, 100).map((r) => `<tr>
          <td>${U.esc(userLabel(r.uid))}</td><td>${U.esc(U.fmtDuration(r.seconds))}</td><td>${r.extraMin}분</td>
          <td>${r.lastAt ? U.esc(U.rel(r.lastAt)) : '—'}</td></tr>`)) : '<p class="hint">오늘 기록이 없습니다.</p>'}
      </div>`;

    $('#stDailySave').onclick = async () => {
      try { await store.db.update('/settings/screenTime', { dailyLimitMin: Number($('#stDaily').value || 0) }); await C.loadSettings(); U.toast('저장했습니다.', 'ok'); }
      catch (e) { U.toast(SOP.friendlyError(e)); }
    };
    $('#stExtSave').onclick = async () => {
      try {
        await store.db.update('/settings/screenTime', {
          allowExtension: $('#stAllow').checked,
          extensionStepMin: Number($('#stStep').value || 10),
          maxExtensionMin: Number($('#stMax').value || 60),
        });
        await C.loadSettings(); U.toast('저장했습니다.', 'ok');
      } catch (e) { U.toast(SOP.friendlyError(e)); }
    };
    $('#stSchedAdd').onclick = async () => {
      const from = $('#stFrom').value, to = $('#stTo').value;
      if (!from || !to) { U.toast('시작일과 종료일을 선택해 주세요.'); return; }
      const schedules = (C.settings().screenTime.schedules || []).slice();
      schedules.push({ from, to, limitMin: Number($('#stLimit').value || 0), label: $('#stLabel').value.trim() || '기간 한도' });
      try { await store.db.set('/settings/screenTime/schedules', schedules); await C.loadSettings(); U.toast('추가했습니다.', 'ok'); renderScreenTime(host); }
      catch (e) { U.toast(SOP.friendlyError(e)); }
    };
    $$('[data-st-del]', host).forEach((btn) => {
      btn.onclick = async () => {
        const schedules = (C.settings().screenTime.schedules || []).slice();
        schedules.splice(Number(btn.dataset.stDel), 1);
        try { await store.db.set('/settings/screenTime/schedules', schedules); await C.loadSettings(); U.toast('삭제했습니다.', 'ok'); renderScreenTime(host); }
        catch (e) { U.toast(SOP.friendlyError(e)); }
      };
    });
  }

  /* ══ settings ═══════════════════════════════════════════════════════ */
  async function renderSettings(host) {
    await C.loadSettings();
    const st = C.settings();
    host.innerHTML = panelHead('설정', '학교 기본값과 외부 링크를 관리합니다.') + `
      <div class="admin-grid">
        <div class="admin-card">
          <h3>기본 정보</h3>
          <div class="form-grid">
            <div class="field"><label>학교 이름 (시간표 조회 기준)</label><input class="input" id="setSchool" value="${U.escAttr(st.schoolName || '')}" /></div>
            <div class="field"><label>문제 풀이(Padlet) 주소</label><input class="input" id="setPadlet" value="${U.escAttr(st.padletUrl || '')}" placeholder="https://padlet.com/..." /></div>
            <div><button class="btn btn-primary" type="button" id="setSave">저장</button></div>
          </div>
        </div>
        <div class="admin-card">
          <h3>연결 상태</h3>
          <div class="list" style="gap:6px">
            <div class="row-item" style="padding:9px 11px"><div class="grow">데이터 백엔드</div><span class="badge badge-green">Firebase RTDB</span></div>
            <div class="row-item" style="padding:9px 11px"><div class="grow">프로젝트</div><span class="mono small">${U.esc(cfg.firebase.projectId || '—')}</span></div>
            <div class="row-item" style="padding:9px 11px"><div class="grow">시간표 API</div><span class="mono small">${U.esc(cfg.timetableApiUrl || '미설정')}</span></div>
          </div>
          <p class="hint" style="margin-top:10px">시간표 API 주소는 <code>firebase-config.js</code>의 <code>SOP_ENDPOINTS.timetableApiUrl</code>에서 설정합니다.</p>
        </div>
      </div>`;

    $('#setSave').onclick = async () => {
      try {
        await store.db.update('/settings', {
          schoolName: $('#setSchool').value.trim(),
          padletUrl: $('#setPadlet').value.trim(),
        });
        await C.loadSettings();
        U.toast('저장했습니다.', 'ok');
      } catch (e) { U.toast(SOP.friendlyError(e)); }
    };
  }
})();

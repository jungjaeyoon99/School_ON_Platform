/* ==========================================================================
   중계 온(ON) — student.js
   Student portal: auth, tabs, notices, timetable, schedule, info, chat,
   suggestions, reels, messages, screen time, moderation.
   ========================================================================== */
(function () {
  'use strict';

  const U = SOP.util, C = SOP.core, cfg = SOP.config;
  const $ = (sel, root) => U.$(sel, root);
  const $$ = (sel, root) => U.$$(sel, root);

  let store = null;
  let currentTab = 'home';
  let teardownFns = [];
  let chatStarted = false;
  let records = new Map();       // path → record (for moderation actions)
  let ttCache = { 0: null, 1: null };
  let signupWait = null;
  let booted = false;
  let screenTimer = null;
  let approvalUnsub = null;
  let ttUnsub = null;

  const S = () => C.state;

  document.addEventListener('DOMContentLoaded', boot);

  /* ══ boot ═════════════════════════════════════════════════════════════ */
  function boot() {
    if (booted) return;
    booted = true;
    SOP.theme.init();
    SOP.theme.bind();

    bindAuthUi();
    bindGlobalUi();

    try {
      store = C.initStore();
    } catch (err) {
      showFatal(err.message || 'Firebase를 초기화하지 못했습니다.');
      return;
    }

    const footer = $('#footerMode');
    if (footer) footer.textContent = `Firebase 연결됨 · ${cfg.firebase.projectId || ''}`;

    checkRulesPublished();
    store.auth.onChange(handleAuth);

    window.addEventListener('unhandledrejection', (e) => {
      console.error('[중계온] 처리되지 않은 오류', e.reason);
      const msg = SOP.friendlyError(e.reason);
      if (msg) U.toast(msg);
    });

    window.addEventListener('hashchange', () => {
      const key = location.hash.replace('#', '');
      if (key && key !== currentTab) switchTab(key, { fromHash: true });
    });
  }

  function showFatal(message) {
    const auth = $('#authScreen');
    if (auth) {
      auth.hidden = false;
      auth.innerHTML = `<div class="auth-card glass"><div class="auth-hero"><span class="brand-mark">!</span>
        <h1>연결 오류</h1><p>${U.esc(message)}</p></div>
        <button class="btn btn-primary btn-block" onclick="location.reload()">다시 시도</button></div>`;
    }
  }

  /* ══ auth ════════════════════════════════════════════════════════════ */
  function bindAuthUi() {
    $$('[data-auth-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const which = btn.dataset.authTab;
        $$('[data-auth-tab]').forEach((b) => b.classList.toggle('active', b === btn));
        $('#loginForm').hidden = which !== 'login';
        $('#signupForm').hidden = which !== 'signup';
        const err = $('#loginError'); if (err) err.textContent = '';
        const err2 = $('#signupError'); if (err2) err2.textContent = '';
      });
    });

    $('#loginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = $('#loginEmail').value.trim();
      const password = $('#loginPassword').value;
      const errEl = $('#loginError');
      const btn = $('#loginBtn');
      errEl.textContent = '';
      if (!email || !password) { errEl.textContent = '이메일과 비밀번호를 입력해 주세요.'; return; }
      btn.disabled = true; btn.textContent = '로그인 중…';
      try {
        await store.auth.signIn(email, password);
      } catch (err) {
        errEl.textContent = SOP.friendlyError(err);
      } finally {
        btn.disabled = false; btn.textContent = '로그인';
      }
    });

    $('#signupForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = $('#signupName').value.trim();
      const sidRaw = $('#signupStudentId').value.trim();
      const email = $('#signupEmail').value.trim();
      const password = $('#signupPassword').value;
      const errEl = $('#signupError');
      const btn = $('#signupBtn');
      errEl.textContent = '';
      const info = U.parseStudentId(sidRaw);
      if (!name) { errEl.textContent = '이름을 입력해 주세요.'; return; }
      if (!info) { errEl.textContent = '학번은 학년·반·번호 5자리 숫자입니다. (예: 10224)'; return; }
      if (password.length < 6) { errEl.textContent = '비밀번호는 6자 이상이어야 합니다.'; return; }

      btn.disabled = true; btn.textContent = '가입 중…';
      const profile = {
        name, studentId: info.studentId,
        grade: info.grade, classNum: info.classNum, number: info.number,
        email, createdAt: Date.now(),
        status: 'pending', statusUpdatedAt: Date.now(),
      };
      // 로그인 리스너(handleAuth)가 프로필을 읽기 전에 가입 처리가 끝나도록 기다리는 문.
      let releaseGate = () => {};
      const gate = new Promise((resolve) => { releaseGate = resolve; });
      signupWait = { profile, gate };
      let user = null;
      try {
        user = await store.auth.signUp(email, password);
      } catch (authErr) {
        signupWait = null;
        releaseGate();
        btn.disabled = false; btn.textContent = '학번으로 가입하기';
        if (authErr && authErr.code === 'auth/email-already-in-use') {
          errEl.innerHTML = '이미 가입된 이메일입니다. <strong>로그인</strong>하면 학번 등록을 이어서 할 수 있습니다.';
          $('#loginEmail').value = email;
          const loginTab = document.querySelector('[data-auth-tab="login"]');
          if (loginTab) loginTab.click();
        } else if (authErr && authErr.code === 'auth/operation-not-allowed') {
          errEl.textContent = 'Firebase 콘솔에서 이메일/비밀번호 로그인을 사용 설정해 주세요.';
        } else {
          errEl.textContent = SOP.friendlyError(authErr);
        }
        return;
      }

      signupWait.uid = user.uid;
      // roles/{uid} 가 이미 admin 이면 가입 즉시 스스로 승인한다 (관리자가 콘솔에서 역할을 먼저 준 경우).
      const myRole = await store.db.get('/roles/' + user.uid).catch(() => null);
      const selfAdmin = myRole === 'admin';
      // 자동 승인이 켜져 있으면 처음부터 승인 상태로 만든다.
      // 값을 읽지 못했거나 없으면 pending — 문을 여는 쪽이 아니라 막는 쪽으로 실패한다.
      const autoApprove = selfAdmin ? false : await C.readAutoApproveFlag(4000);
      if (selfAdmin) {
        Object.assign(profile, C.adminSelfApprovalPatch(user.uid));
        delete profile.autoApproved;
      } else if (autoApprove) {
        const now = Date.now();
        profile.status = 'approved';
        profile.statusUpdatedAt = now;
        profile.approvedAt = now;
        profile.approvedBy = user.uid;
        profile.approvedByRole = 'auto';
        profile.autoApproved = true;
      }
      let indexOk = false;
      let autoDowngraded = false;
      const isPermission = (e) => /permission_denied/i.test(String(e && e.message)) || !!(e && (e.code === 'PERMISSION_DENIED' || e.code === 'auth/permission-denied'));
      try {
        await store.db.set('/studentIds/' + info.studentId, user.uid);
        indexOk = true;
        try {
          await store.db.set('/users/' + user.uid, profile);
        } catch (profileErr) {
          /* 자동 승인 규칙(autoApprove)·관리자 자동 승인 규칙이 아직 게시되지 않은 경우:
             가입을 막지 않고 대기(pending)로 다시 접수한다. */
          if ((profile.autoApproved || selfAdmin) && isPermission(profileErr)) {
            profile.status = 'pending';
            profile.statusUpdatedAt = Date.now();
            delete profile.approvedAt;
            delete profile.approvedBy;
            delete profile.approvedByRole;
            delete profile.autoApproved;
            delete profile.statusBy;
            delete profile.statusByRole;
            await store.db.set('/users/' + user.uid, profile);
            autoDowngraded = true;
          } else throw profileErr;
        }
        errEl.textContent = '';
        /* 승인 대기 명단(/signupPending) — 부관리자·학생회가 승인 화면에서 보는 최소 정보.
           실패해도 가입 자체를 막지 않는다. */
        if (profile.status === 'pending') {
          try {
            await store.db.set('/signupPending/' + user.uid, {
              name: profile.name, studentId: profile.studentId, email: profile.email || '',
              createdAt: profile.createdAt, status: 'pending', uid: user.uid,
            });
          } catch (queueErr) { console.warn('signup queue write failed', queueErr); }
        }
      } catch (writeErr) {
        const owner = await store.db.get('/studentIds/' + info.studentId).catch(() => null);
        const permission = /permission_denied/i.test(String(writeErr && writeErr.message)) || (writeErr && (writeErr.code === 'PERMISSION_DENIED' || writeErr.code === 'auth/permission-denied'));
        if (owner && owner !== user.uid) {
          errEl.innerHTML = `학번 ${info.studentId}은(는) 이미 다른 계정에 등록되어 있습니다.<br/>` +
            '관리자에게 학번 정리를 요청하거나, 로그인 후 다른 학번으로 등록해 주세요.';
        } else if (permission) {
          errEl.innerHTML = '가입은 되었지만 데이터베이스에 저장하지 못했습니다.<br/>' +
            '<strong>Firebase Console → Realtime Database → 규칙</strong>에 <code>database.rules.json</code>을 게시했는지 확인해 주세요.';
        } else {
          errEl.textContent = `가입은 되었지만 학번·프로필 저장에 실패했습니다. ${SOP.friendlyError(writeErr)}`;
        }
        // 인증 계정은 만들어졌으므로, 저장 실패 시 세션을 정리하고 로그인 화면에서 안내한다.
        if (!indexOk) {
          signupWait = null;
          await store.auth.signOut().catch(() => {});
          errEl.innerHTML += '<br/>계정은 생성되었습니다. <strong>로그인</strong>하면 학번 등록을 이어서 할 수 있습니다.';
        }
      } finally {
        btn.disabled = false; btn.textContent = '학번으로 가입하기';
        releaseGate();
        if (autoDowngraded) {
          U.toast(selfAdmin
            ? '관리자 자동 승인 규칙이 서버에 적용되지 않아 대기로 접수했습니다. 규칙을 게시하면 다음 로그인 때 자동으로 승인됩니다.'
            : '자동 승인을 서버에 저장하지 못해 대기로 접수했습니다. 자동 승인이 켜져 있으면 다음 로그인 때 자동으로 승인됩니다.', 'error');
        }
      }
    });

    $('#signupStudentId').addEventListener('input', (e) => {
      const info = U.parseStudentId(e.target.value);
      const hint = $('#sidHint');
      if (!e.target.value) {
        hint.className = 'sid-hint';
        hint.innerHTML = '학년·반·번호 5자리 (예: <b>10224</b> = 1학년 2반 24번)';
      } else if (info) {
        hint.className = 'sid-hint';
        hint.innerHTML = `✓ <b>${U.esc(info.fullLabel)}</b>`;
      } else {
        hint.className = 'sid-hint bad';
        hint.textContent = '5자리 숫자로 입력해 주세요. (예: 10224)';
      }
    });

    $('#resetPasswordBtn').addEventListener('click', () => {
      const email = $('#loginEmail').value.trim();
      U.modal({
        title: '비밀번호 재설정',
        body: `<p class="muted small" style="margin-bottom:12px">가입한 이메일로 재설정 링크를 보내 드립니다.</p>
               <div class="field"><label>이메일</label><input class="input" id="resetEmail" type="email" value="${U.esc(email)}" placeholder="student@example.com" /></div>
               <p class="form-error" id="resetErr"></p>`,
        actions: [
          { label: '취소', className: 'btn-ghost' },
          {
            label: '링크 보내기', className: 'btn-primary', close: false,
            onClick: async (box, close) => {
              const value = box.querySelector('#resetEmail').value.trim();
              const errEl = box.querySelector('#resetErr');
              if (!value) { errEl.textContent = '이메일을 입력해 주세요.'; return false; }
              try {
                await store.auth.resetPassword(value);
                close();
                U.toast('재설정 링크를 보냈습니다. 메일함을 확인해 주세요.', 'ok');
              } catch (err) { errEl.textContent = SOP.friendlyError(err); return false; }
            },
          },
        ],
      });
    });
  }

  let rulesWarning = '';

  function renderRulesWarning() {
    const el = $('#rulesWarning');
    if (!el) return;
    el.hidden = !rulesWarning;
    el.textContent = rulesWarning || '';
  }

  /* 보안 규칙 게시 여부 점검.
     2026-12-12 수정: 예전에는 로그인 전에 /studentIds/00000 을 읽어 보았는데,
     규칙이 정상 게시돼 있어도 (auth != null 이라) 거부되므로 **항상**
     "규칙이 게시되지 않았습니다" 배너가 떴다 — 거짓 경고였다.
     이제는 로그인한 뒤, 로그인한 사람이 읽을 수 있는 /settings 로 확인한다. */
  async function checkRulesPublished() {
    if (!S().user) { rulesWarning = ''; renderRulesWarning(); return; }
    try {
      await store.db.get('/settings');
      rulesWarning = '';
    } catch (err) {
      if (/permission_denied/i.test(String(err && err.message))) {
        rulesWarning = '⚠️ Firebase 보안 규칙(database.rules.json)이 아직 게시되지 않았거나 예전 버전입니다. ' +
          'Firebase Console → Realtime Database → 규칙에서 게시해야 가입·승인이 정상 동작합니다.';
        /* 로그인 뒤에는 로그인 화면이 숨겨져 있어 배너가 안 보인다 — 토스트로도 알린다. */
        if ($('#appRoot') && !$('#appRoot').hidden) U.toast(rulesWarning, 'error');
      }
    }
    renderRulesWarning();
  }

  function showAuth() {
    $('#authScreen').hidden = false;
    $('#appRoot').hidden = true;
    renderRulesWarning();
  }

  let authBusy = false;

  function setAuthError(message) {
    const el = $('#loginError');
    if (el) el.textContent = message || '';
    const el2 = $('#signupError');
    if (el2 && message) el2.textContent = message;
  }

  function showAuthFailure(err, expectedUser) {
    const message = SOP.friendlyError(err);
    console.error('[중계온] 로그인 처리 실패', err);
    teardown();
    showAuth();
    setAuthError(message);
    // 로그인은 되었지만 데이터 접근이 실패한 경우, 세션을 정리해 로그인 화면을 다시 쓸 수 있게 한다.
    const current = store && store.auth.currentUser();
    if (current && (!expectedUser || current.uid === expectedUser.uid)) store.auth.signOut().catch(() => {});
  }

  function sessionStillValid(user) {
    const current = store && store.auth.currentUser();
    return !!current && !!user && current.uid === user.uid;
  }

  async function handleAuth(user) {
    // 가입 처리(자동 승인 확인 + 프로필 쓰기)가 끝날 때까지 기다린다.
    // 기다리지 않으면 ensureProfile 이 먼저 pending 프로필을 써 버려 자동 승인이 막힌다.
    if (signupWait) {
      if (signupWait.gate) {
        try { await Promise.race([signupWait.gate, new Promise((r) => setTimeout(r, 8000))]); } catch (e) {}
      } else {
        try { await new Promise((r) => setTimeout(r, 50)); } catch (e) {}
      }
    }
    if (!user) {
      teardown();
      showAuth();
      hideLock();
      return;
    }
    if (authBusy) return;
    authBusy = true;
    try {
      // 성공 전에는 로그인 화면을 유지한다 (실패 시 빈 화면이 되지 않도록).
      showAuth();
      setAuthError('');
      await C.loadSession(user);
      if (!sessionStillValid(user)) return;
      if (!S().profile) {
        await C.ensureProfile(user, signupWait && signupWait.profile);
      } else if (signupWait && signupWait.profile) {
        // signup form's profile write may still be in flight — make sure it lands
        await store.db.set('/users/' + user.uid, signupWait.profile).catch(() => {});
        S().profile = signupWait.profile;
      }
      signupWait = null;
      checkRulesPublished();

      // roles/{uid} 가 admin 이면 대기 화면을 거치지 않고 바로 승인 상태로 보정한다.
      if (S().role === 'admin') { try { await C.ensureAdminApproval(user.uid); } catch (e) { console.warn(e); } }
      // ⚡ 자동 승인이 켜져 있으면, 대기로 남은 본인 계정을 한 번 스스로 승인한다.
      else {
        try {
          if (await C.ensureAutoApproval(user.uid)) {
            U.toast('자동 승인 설정에 따라 바로 승인되었습니다.', 'ok');
          }
        } catch (e) { console.warn('auto approval failed', e); }
      }

      // 회원가입 승인: 승인 대기/거절 계정은 앱을 열지 않고 대기 화면을 보여 준다.
      // (status 가 없는 기존 계정은 C.myStatus() 가 'approved' 로 본다)
      if (C.myStatus() !== 'approved') {
        showApprovalScreen(user);
        return;
      }

      await enterApp(user);
    } catch (err) {
      if (sessionStillValid(user)) showAuthFailure(err, user);
      else { teardown(); showAuth(); }
    } finally {
      authBusy = false;
    }
  }

  /* 승인된 계정을 실제 앱 화면으로 들여보낸다 (로그인 공통 경로). */
  async function enterApp(user) {
    stopApprovalWatch();
    hideApprovalScreen();
    renderChrome();
    // IP 조회는 최대 1.5초만 기다리고, 접속 기록은 백그라운드로 남긴다.
    const ipPromise = C.fetchIp();
    await Promise.race([ipPromise, new Promise((r) => setTimeout(r, 1500))]);
    ipPromise.then(() => C.logAccess(location.pathname)).catch(() => {});

    const lock = await C.guard();
    if (!sessionStillValid(user)) return;
    if (lock) { showGuardLock(lock); return; }
    hideLock();

    $('#authScreen').hidden = true;
    $('#approvalScreen').hidden = true;
    $('#appRoot').hidden = false;

    const key = location.hash.replace('#', '');
    switchTab(key && C.TABS.some((t) => t.key === key) ? key : 'home', { fromHash: true });

    startScreenTime();
    if (S().profile && !S().profile.studentId) openProfileSetup();
    maybeAnnualReset();
    startTimetableWatch();
    /* 사이트를 열었을 때 조용히 한 번 — 오래됐거나 오늘 기준 시각을 지났으면 RTDB 를 채운다. */
    C.maybeAutoTimetableSync()
      .then((result) => { if (result && result.updated) { ttCache = { 0: null, 1: null }; renderTab(currentTab); } })
      .catch(() => {});
  }

  /* RTDB `/timetable` 이 바뀌면(관리자 수정·다른 사람 동기화) 보고 있는 화면만 다시 그린다. */
  function startTimetableWatch() {
    if (ttUnsub) return;
    ttUnsub = C.watchTimetable(() => {
      ttCache = { 0: null, 1: null };
      if (currentTab === 'timetable') renderTimetable();
      else if (currentTab === 'home') renderHomeTimetable();
    });
  }

  /* ══ 승인 대기 / 거절 화면 ═════════════════════════════════════════════ */
  function stopApprovalWatch() {
    if (approvalUnsub) { try { approvalUnsub(); } catch (e) {} approvalUnsub = null; }
    S().approval = S().approval || {};
    S().approval.unsub = null;
  }
  function hideApprovalScreen() {
    const host = $('#approvalScreen');
    if (host) { host.hidden = true; host.innerHTML = ''; }
  }

  function showApprovalScreen(user) {
    const host = $('#approvalScreen');
    if (!host) return;
    stopApprovalWatch();
    $('#authScreen').hidden = true;
    $('#appRoot').hidden = true;
    $('#lockRoot').innerHTML = '';
    host.hidden = false;

    const status = C.myStatus();
    const p = S().profile || {};
    const info = C.myStudentInfo();
    const school = C.settings().schoolName || cfg.defaultSchool;
    const sidLabel = info ? `${info.studentId}` : ((p && p.studentId) || '—');
    const meta = `
      <div class="approval-meta">
        <div><span class="k">학교</span><strong>${U.esc(school)}</strong></div>
        <div><span class="k">이름</span><strong>${U.esc(p.name || '학생')}</strong></div>
        <div><span class="k">학번</span><strong class="mono">${U.esc(sidLabel)}</strong>${info ? `<span class="s">${U.esc(info.fullLabel)}</span>` : ''}</div>
      </div>`;

    if (status === 'rejected') {
      host.innerHTML = `
        <div class="auth-card glass approval-card">
          <div class="auth-hero">
            <span class="brand-mark">온</span>
            <h1>가입이 거절되었습니다</h1>
            <p>${U.esc(school)} 회원가입이 승인되지 않았습니다.</p>
          </div>
          ${meta}
          ${p.rejectReason ? `<p class="approval-reason"><span class="badge badge-danger">사유</span> ${U.esc(p.rejectReason)}</p>` : ''}
          <p class="approval-note">학번이 틀렸거나 학교에 등록되지 않은 계정일 수 있습니다.
            담임 선생님이나 관리자에게 문의해 주세요.</p>
          <button class="btn btn-primary btn-block" type="button" id="approvalLogout">로그아웃</button>
        </div>`;
    } else {
      host.innerHTML = `
        <div class="auth-card glass approval-card">
          <div class="auth-hero">
            <span class="brand-mark">온</span>
            <h1>관리자 승인을 기다리는 중입니다</h1>
            <p>${U.esc(school)} · 가입 신청이 접수되었습니다.</p>
          </div>
          ${meta}
          <p class="approval-note">선생님 또는 학생회가 승인하면 <strong>자동으로</strong> 들어갑니다.
            이 화면을 켜 두세요. (보통 하루 안에 처리됩니다)</p>
          <div class="approval-wait"><span class="dot dot-live"></span> 승인 확인 중…</div>
          <button class="btn btn-ghost btn-block" type="button" id="approvalLogout">로그아웃</button>
        </div>`;
    }

    const logout = $('#approvalLogout');
    if (logout) logout.onclick = () => store.auth.signOut();
    watchApprovalStatus(user);
  }

  function watchApprovalStatus(user) {
    if (!user || !store) return;
    approvalUnsub = store.db.watch('/users/' + user.uid + '/status', async (val) => {
      if (!S().user || S().user.uid !== user.uid) return;
      const next = C.profileStatus({ status: val });
      if (next === 'approved' && S().profile) {
        if (!$('#appRoot').hidden) return; // 이미 들어감
        S().profile.status = 'approved';
        U.toast('승인되었습니다. 환영합니다!', 'ok');
        enterApp(user);
      } else if (next === 'pending') {
        /* 관리자가 계정을 다시 대기로 되돌린 경우 (2026-12-12) — 앱을 바로 닫고 대기 화면으로. */
        if (S().profile && S().profile.status === 'pending') return;
        if (S().profile) S().profile.status = 'pending';
        showApprovalScreen(user);
      } else if (next === 'rejected') {
        if (S().profile && S().profile.status === 'rejected') return; // 이미 거절 화면
        if (S().profile) S().profile.status = 'rejected';
        // 사유(rejectReason)는 프로필에서 오므로 한 번 다시 읽어 온다.
        try { const fresh = await C.getProfile(user.uid); if (fresh) S().profile = fresh; } catch (e) {}
        showApprovalScreen(user);
      }
    });
  }

  function teardown() {
    teardownFns.forEach((fn) => { try { fn(); } catch (e) {} });
    teardownFns = [];
    ontalkStopWatch();
    otv.mode = 'list';
    otv.roomId = null;
    otv.room = null;
    stopApprovalWatch();
    hideApprovalScreen();
    if (ttUnsub) { try { ttUnsub(); } catch (e) {} ttUnsub = null; }
    ttCache = { 0: null, 1: null };
    chatStarted = false;
    if (screenTimer) { clearInterval(screenTimer); screenTimer = null; }
    if (C.screenTime && C.screenTime.stop) C.screenTime.stop();
    $('#appRoot').hidden = true;
    $('#headerNav').innerHTML = '';
    $('#tabBar').innerHTML = '';
    $('#userChip').hidden = true;
    const na = $('#noticesAdminBtn');
    if (na) na.hidden = true;
  }

  /* ══ chrome ══════════════════════════════════════════════════════════ */
  function renderChrome() {
    const tabs = C.visibleTabs();
    const nav = $('#headerNav');
    const bar = $('#tabBar');
    const items = tabs;
    nav.innerHTML = items.map((t) =>
      `<button class="nav-pill" type="button" data-tab="${t.key}">${t.icon} ${U.esc(t.label)}</button>`
    ).join('');
    bar.innerHTML = items.map((t) =>
      `<button class="tabb" type="button" data-tab="${t.key}"><span class="ico">${t.icon}</span>${U.esc(t.label)}</button>`
    ).join('');
    $$('[data-tab]', nav).concat($$('[data-tab]', bar)).forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    const chip = $('#userChip');
    const p = S().profile || {};
    chip.hidden = false;
    $('#userName').textContent = p.name || '학생';
    const av = $('#userAvatar');
    av.className = 'avatar role-' + S().role;
    av.textContent = U.initials(p.name || '학생');
    chip.onclick = openProfileMenu;

    // home hero
    const hour = new Date().getHours();
    const greet = hour < 11 ? '좋은 아침이에요' : hour < 17 ? '좋은 오후예요' : '좋은 저녁이에요';
    $('#homeGreet').textContent = `${greet}, ${p.name || '학생'}님`;
    $('#homeTitle').textContent = '중계 온, 오늘의 학교';
    $('#homeSub').textContent = C.isStaff()
      ? `${U.roleLabel(S().role)} 권한으로 로그인했습니다. 공지와 운영 도구를 사용할 수 있어요.`
      : '오늘의 공지와 우리 반 시간표, 다가오는 일정을 한 번에 확인하세요.';
    const info = C.myStudentInfo();
    $('#homeClass').textContent = info ? `🏫 ${info.classLabel}` : '🏫 학번 미등록';
    $('#homeToday').textContent = `📅 ${U.fmtDate(Date.now())}`;
    renderScreenTimeLabel();

    const quick = $('#homeQuick');
    quick.innerHTML = C.visibleTabs().filter((t) => t.key !== 'home').map((t) =>
      `<button class="quick" type="button" data-goto="${t.key}">
         <span class="ico">${t.icon}</span><span class="t">${U.esc(t.label)}</span>
         <span class="s">${U.esc(t.desc)}</span></button>`
    ).join('');
    $$('[data-goto]', document).forEach((btn) => {
      if (btn.dataset.gotoBound) return;
      btn.dataset.gotoBound = '1';
      btn.addEventListener('click', () => switchTab(btn.dataset.goto));
    });

    // admin tab content
    const adminDesc = $('#adminTabDesc');
    const adminBody = $('#adminTabBody');
    if (adminDesc && adminBody) {
      if (C.isStaff()) {
        adminDesc.textContent = `${U.roleLabel(S().role)} 권한이 확인되었습니다. 관리 콘솔에서 공지·차단·설정을 관리할 수 있습니다.`;
        adminBody.innerHTML = `<a class="btn btn-primary" href="admin/">관리자 콘솔 열기 →</a>`;
      } else {
        adminDesc.textContent = '관리자 탭은 관리자·부관리자·학생회만 사용할 수 있습니다.';
        adminBody.innerHTML = `<span class="badge badge-danger">접근 권한 없음</span>`;
      }
    }

    const na = $('#noticesAdminBtn');
    if (na) {
      na.hidden = !C.isStaff();
      na.onclick = () => { location.href = 'admin/#notices'; };
    }
  }

  function switchTab(key, opts) {
    if (!S().user) return;
    if (key === 'admin' && C.isStaff()) { location.href = 'admin/'; return; }
    if (!C.tabEnabled(key)) key = firstEnabledTab();
    if (key !== 'ontalk') { ontalkStopWatch(); otv.mode = 'list'; }
    currentTab = key;
    $$('[data-tab-page]').forEach((s) => s.classList.toggle('active', s.dataset.tabPage === key));
    $$('.nav-pill').forEach((b) => b.classList.toggle('active', b.dataset.tab === key));
    $$('.tabb').forEach((b) => b.classList.toggle('active', b.dataset.tab === key));
    if (!opts || !opts.fromHash) {
      if (location.hash !== '#' + key) history.replaceState(null, '', '#' + key);
    }
    renderTab(key);
    if (key === 'timetable') {
      C.maybeAutoTimetableSync()
        .then((result) => { if (result && result.updated) { ttCache = { 0: null, 1: null }; renderTimetable(); } })
        .catch(() => {});
    }
    if (!opts || !opts.keepScroll) window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function firstEnabledTab() {
    const t = C.visibleTabs().find((x) => x.key !== 'admin');
    return t ? t.key : 'home';
  }

  function renderTab(key) {
    if (key === 'home') renderHome();
    else if (key === 'notices') renderNotices();
    else if (key === 'timetable') renderTimetable();
    else if (key === 'schedule') renderSchedule();
    else if (key === 'info') renderInfo();
    else if (key === 'mentor') renderMentor();
    else if (key === 'chat') renderChatTab();
    else if (key === 'ontalk') renderOntalk();
    else if (key === 'suggest') renderSuggest();
    else if (key === 'reels') renderReels();
  }

  /* ══ guard / lock overlays ═══════════════════════════════════════════ */
  function showGuardLock(info) {
    $('#appRoot').hidden = true;
    const until = info.until ? new Date(info.until) : null;
    const titles = {
      ban: '이용이 제한되었습니다',
      ipBan: '이 네트워크에서 이용이 제한되었습니다',
      timeout: '잠시 이용이 제한되었습니다',
      class: '학급 이용이 제한되었습니다',
      grade: '학년 이용이 제한되었습니다',
    };
    const body = {
      ban: '관리자에 의해 계정 이용이 정지되었습니다.',
      ipBan: '관리자에 의해 이 네트워크의 접속이 정지되었습니다.',
      timeout: '관리자에 의해 일시적으로 이용이 제한되었습니다.',
      class: '관리자가 우리 반의 이용을 잠시 제한했습니다.',
      grade: '관리자가 우리 학년의 이용을 잠시 제한했습니다.',
    };
    $('#lockRoot').innerHTML = `
      <div class="lock-screen" role="alertdialog" aria-modal="true">
        <div class="lock-card">
          <div class="big-ico">🔒</div>
          <h2>${U.esc(titles[info.type] || '이용 제한')}</h2>
          <p>${U.esc(body[info.type] || '')}</p>
          ${info.reason ? `<p style="margin-top:8px"><span class="badge">사유</span> ${U.esc(info.reason)}</p>` : ''}
          ${until ? `<p style="margin-top:8px">해제 예정: <strong>${U.esc(U.fmtDateTime(until.getTime()))}</strong></p>` : ''}
          ${info.type === 'ban' || info.type === 'ipBan' ? '<p style="margin-top:8px" class="small">문의: 담임 선생님 또는 관리자</p>' : ''}
          <div class="actions">
            <button class="btn btn-ghost btn-block" type="button" id="lockRecheck">다시 확인</button>
            <button class="btn btn-primary btn-block" type="button" id="lockLogout">로그아웃</button>
          </div>
        </div>
      </div>`;
    $('#lockRecheck').onclick = async () => {
      const again = await C.guard();
      if (!again) { hideLock(); $('#appRoot').hidden = false; renderTab(currentTab); }
      else U.toast('아직 이용이 제한되어 있습니다.');
    };
    $('#lockLogout').onclick = () => store.auth.signOut();
  }
  function hideLock() { $('#lockRoot').innerHTML = ''; }

  /* ══ screen time ═════════════════════════════════════════════════════ */
  function startScreenTime() {
    if (screenTimer) clearInterval(screenTimer);
    C.screenTime.start((locked) => {
      if (locked) showScreenTimeLock();
      else hideScreenTimeLock();
      renderScreenTimeLabel();
    });
    screenTimer = setInterval(() => {
      renderScreenTimeLabel();
      C.screenTime.flush();
    }, 30000);
  }
  function renderScreenTimeLabel() {
    const el = $('#homeScreenTime');
    if (!el) return;
    const s = S().screen;
    if (C.isStaff()) { el.textContent = '⏱️ 이용 제한 없음 (운영진)'; return; }
    const lim = Number(s.limitMin || 0);
    el.textContent = lim
      ? `⏱️ 오늘 ${U.fmtDuration(s.seconds)} / ${lim}분`
      : `⏱️ 오늘 ${U.fmtDuration(s.seconds)}`;
  }
  function showScreenTimeLock() {
    if ($('#screenLock')) return;
    const s = S().screen;
    const st = C.settings().screenTime || {};
    const lim = Number(s.limitMin || 0);
    const step = Number(st.extensionStepMin || 10);
    const canExtend = st.allowExtension !== false && S().role !== 'admin';
    const card = document.createElement('div');
    card.id = 'screenLock';
    card.className = 'lock-screen';
    card.innerHTML = `
      <div class="lock-card">
        <div class="big-ico">⏳</div>
        <h2>오늘의 이용 시간을 다 썼어요</h2>
        <p>${U.esc(s.label || '이용 한도')} ${lim}분을 모두 사용했습니다. (사용 ${U.fmtDuration(s.seconds)})</p>
        <p class="small" style="margin-top:6px">필요하면 스스로 시간을 추가할 수 있어요.</p>
        <div class="actions">
          ${canExtend ? `<button class="btn btn-primary btn-block" type="button" id="extendBtn">자발적 시간 추가 (+${step}분)</button>` : ''}
          <button class="btn btn-ghost btn-block" type="button" id="screenLogout">로그아웃</button>
        </div>
      </div>`;
    $('#lockRoot').appendChild(card);
    const extend = card.querySelector('#extendBtn');
    if (extend) extend.onclick = async () => {
      const ok = await C.screenTime.addMinutes(step);
      if (ok) { hideScreenTimeLock(); renderScreenTimeLabel(); }
    };
    card.querySelector('#screenLogout').onclick = () => store.auth.signOut();
  }
  function hideScreenTimeLock() {
    const el = $('#screenLock');
    if (el) el.remove();
  }

  /* ══ home ════════════════════════════════════════════════════════════ */
  async function renderHome() {
    await Promise.all([renderHomeNotice(), renderHomeMessages(), renderHomeTimetable(), renderHomeSchedules()]);
  }

  async function renderHomeNotice() {
    const host = $('#homeNotice');
    try {
      const all = (await store.db.get('/notices')) || {};
      const list = Object.keys(all).map((k) => ({ key: k, ...all[k] }))
        .filter((n) => !n.deleted)
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      if (!list.length) { host.innerHTML = emptyBox('📢', '아직 공지가 없습니다.'); return; }
      const n = list[0];
      host.innerHTML = noticeHtml(n, `/notices/${n.key}`, { compact: true });
      bindModeration(host);
    } catch (e) {
      host.innerHTML = emptyBox('⚠️', '공지를 불러오지 못했습니다.');
    }
  }

  async function renderHomeMessages() {
    const host = $('#homeMessages');
    try {
      const list = await C.myMessages();
      const unread = list.filter((m) => !(m.readBy && m.readBy[S().user.uid]));
      const badge = $('#dmUnreadBadge');
      if (badge) { badge.hidden = unread.length === 0; badge.textContent = unread.length; }
      $('#dmRefresh').onclick = renderHomeMessages;
      if (!list.length) { host.innerHTML = emptyBox('📭', '받은 쪽지가 없습니다.'); return; }
      host.innerHTML = list.slice(0, 3).map((m) => `
        <button class="dm ${m.readBy && m.readBy[S().user.uid] ? '' : 'unread'}" type="button" data-dm="${U.esc(m.key)}" style="text-align:left;width:100%;cursor:pointer">
          <div class="row-between"><strong style="font-size:13.8px">${U.esc(m.title || '쪽지')}</strong>${!m.readBy || !m.readBy[S().user.uid] ? '<span class="dot"></span>' : ''}</div>
          <div class="muted small">${U.esc(m.fromName || '관리자')} · ${U.esc(U.rel(m.createdAt))}</div>
          <div class="dm-body">${U.esc(String(m.body || '').slice(0, 70))}${String(m.body || '').length > 70 ? '…' : ''}</div>
        </button>`).join('');
      $$('[data-dm]', host).forEach((b) => {
        b.addEventListener('click', () => openMessage(b.dataset.dm, list));
      });
    } catch (e) {
      host.innerHTML = emptyBox('⚠️', '쪽지를 불러오지 못했습니다.');
    }
  }

  function openMessage(key, list) {
    const m = (list || []).find((x) => x.key === key);
    if (!m) return;
    C.markMessageRead(key).then(() => renderHomeMessages()).catch(() => {});
    U.modal({
      title: m.title || '쪽지',
      body: `<div class="muted small" style="margin-bottom:10px">보낸 사람 <strong>${U.esc(m.fromName || '관리자')}</strong> · ${U.esc(U.fmtDateTime(m.createdAt))}</div>
             <div style="white-space:pre-wrap;font-size:14.2px;line-height:1.7">${U.esc(m.body || '')}</div>`,
      actions: [{ label: '닫기', className: 'btn-ghost' }],
    });
  }

  async function renderHomeTimetable() {
    const host = $('#homeTimetable');
    const info = C.myStudentInfo();
    if (!info) { host.innerHTML = emptyBox('🗓️', '학번을 등록하면 오늘 시간표가 보입니다.'); return; }
    host.innerHTML = '<div class="skeleton" style="height:120px"></div>';
    try {
      const data = await getTimetable(0, info);
      const dayIdx = new Date().getDay();
      const names = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'];
      const dayName = names[dayIdx];
      const day = (data.schedule || []).find((d) => d.day === dayName);
      $('#homeTtTitle').textContent = `${U.fmtDate(Date.now())} 수업`;
      if (!day) {
        host.innerHTML = `<div class="empty"><span class="big">🌤️</span>${dayName}은 수업이 없습니다. 푹 쉬세요!</div>`;
        return;
      }
      const periods = (day.periods || []).filter((p) => p.lesson);
      if (!periods.length) {
        host.innerHTML = `<div class="empty"><span class="big">🌤️</span>오늘은 등록된 수업이 없습니다.</div>`;
        return;
      }
      const nowPeriod = currentPeriodIndex();
      host.innerHTML = `<div class="pill-row" style="gap:8px">${periods.map((p) => `
        <span class="badge ${p.period === nowPeriod ? 'badge-accent' : ''}" style="padding:7px 12px;font-size:12.5px">
          <strong>${p.period}교시</strong> ${U.esc(p.lesson)}
          ${p.period === nowPeriod ? ' · 진행 중' : ''}
        </span>`).join('')}</div>`;
    } catch (err) {
      host.innerHTML = timetableFallback(err);
    }
  }

  function currentPeriodIndex() {
    const now = new Date();
    const mins = now.getHours() * 60 + now.getMinutes();
    // rough middle-school periods
    const starts = [9 * 60, 9 * 60 + 55, 11 * 60, 11 * 60 + 55, 13 * 60 + 30, 14 * 60 + 25, 15 * 60 + 20];
    let idx = 0;
    starts.forEach((s, i) => { if (mins >= s) idx = i + 1; });
    return idx;
  }

  async function renderHomeSchedules() {
    const host = $('#homeSchedule');
    const info = C.myStudentInfo();
    if (!info) { host.innerHTML = emptyBox('📌', '학번을 등록하면 우리 반 일정이 보입니다.'); return; }
    try {
      /* 우리 반 + 전교(all) 일정 — 전교는 관리자 콘솔에서 학교 전체로 올린 일정이다. */
      const [mine, school] = await Promise.all([
        store.db.get('/schedules/' + info.classKey).catch(() => ({})),
        store.db.get('/schedules/' + C.SCHEDULE_ALL_KEY).catch(() => ({})),
      ]);
      const from = U.todayKey();
      const limit = new Date(); limit.setDate(limit.getDate() + 3);
      const limitKey = U.dateKey(limit);
      const flatten = (obj, classKey) => Object.keys(obj || {}).map((k) => ({ key: k, classKey, ...obj[k] }));
      const list = flatten(mine, info.classKey).concat(flatten(school, C.SCHEDULE_ALL_KEY))
        .filter((s) => !s.deleted && s.date && s.date >= from && s.date <= limitKey)
        .sort((a, b) => String(a.date).localeCompare(String(b.date)));
      if (!list.length) { host.innerHTML = emptyBox('📌', '3일 안에 예정된 학급·전교 일정이 없습니다.'); return; }
      host.innerHTML = list.slice(0, 5).map((s) => `
        <div class="list-item">
          <div class="sched-when"><div class="m">${U.esc(s.date.slice(5, 7))}월</div><div class="d">${U.esc(s.date.slice(8, 10))}</div></div>
          <div class="grow"><div class="title">${U.esc(s.title)}
            ${C.isSchoolWideKey(s.classKey) ? '<span class="badge badge-accent">전교</span>' : ''}</div>
            <div class="meta">${s.time ? `<span>🕒 ${U.esc(s.time)}</span>` : ''}${s.place ? `<span>📍 ${U.esc(s.place)}</span>` : ''}</div></div>
        </div>`).join('');
    } catch (e) {
      host.innerHTML = emptyBox('⚠️', '일정을 불러오지 못했습니다.');
    }
  }

  /* ══ notices ═════════════════════════════════════════════════════════ */
  async function renderNotices() {
    const host = $('#noticeList');
    host.innerHTML = '<div class="skeleton"></div><div class="skeleton"></div>';
    try {
      const all = (await store.db.get('/notices')) || {};
      let list = Object.keys(all).map((k) => ({ key: k, ...all[k] }))
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      if (!C.isAdmin()) list = list.filter((n) => !n.deleted);
      if (!list.length) { host.innerHTML = emptyBox('📢', '아직 공지가 없습니다.'); return; }
      host.innerHTML = list.map((n) => noticeHtml(n, `/notices/${n.key}`)).join('');
      bindModeration(host);
    } catch (e) {
      host.innerHTML = emptyBox('⚠️', '공지를 불러오지 못했습니다. 보안 규칙을 확인해 주세요.');
    }
  }

  function noticeHtml(n, path, opts) {
    records.set(path, n);
    const o = opts || {};
    const canDel = C.canModeratePath('/notices', n.authorRole || 'user', n.authorUid);
    return `<article class="notice-card ${n.deleted ? 'is-deleted' : ''}">
      <div class="head">
        ${n.pinned ? '<span class="badge badge-accent">📌 고정</span>' : ''}
        ${n.deleted ? '<span class="badge badge-danger">삭제됨</span>' : ''}
        ${C.roleBadge(n.authorRole)}
        <span class="muted small">${U.esc(n.authorName || '')} · ${U.esc(U.rel(n.createdAt))}</span>
        ${canDel || C.isAdmin() ? `<span class="spacer"></span>
          ${n.deleted && C.isAdmin() ? `<button class="btn btn-sm btn-ghost" type="button" data-restore="${U.esc(path)}">복구</button>` : ''}
          ${!n.deleted && canDel ? `<button class="btn btn-sm btn-danger" type="button" data-del="${U.esc(path)}">삭제</button>` : ''}` : ''}
      </div>
      <h3 style="font-size:${o.compact ? '16px' : '18px'}">${U.esc(n.title || '')}</h3>
      <div class="body">${U.esc(o.compact ? String(n.body || '').slice(0, 160) + (String(n.body || '').length > 160 ? '…' : '') : n.body || '')}</div>
    </article>`;
  }

  /* ══ moderation bindings (shared) ════════════════════════════════════ */
  function bindModeration(root) {
    $$('[data-del]', root).forEach((btn) => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', async () => {
        const path = btn.dataset.del;
        const rec = records.get(path) || {};
        const ok = await U.confirmDialog({
          title: '삭제할까요?',
          message: '삭제한 글은 관리자 콘솔에서 복구할 수 있습니다.',
          confirmText: '삭제', danger: true,
        });
        if (!ok) return;
        try { await C.mod.softDelete(path, rec); U.toast('삭제했습니다. (복구 가능)', 'ok'); refreshCurrent(); }
        catch (err) { U.toast(SOP.friendlyError(err)); }
      });
    });
    $$('[data-restore]', root).forEach((btn) => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', async () => {
        const path = btn.dataset.restore;
        try { await C.mod.restore(path, records.get(path) || {}); U.toast('복구했습니다.', 'ok'); refreshCurrent(); }
        catch (err) { U.toast(SOP.friendlyError(err)); }
      });
    });
  }

  function refreshCurrent() {
    renderTab(currentTab);
    if (currentTab === 'home') renderHome();
  }

  /* ══ timetable ═══════════════════════════════════════════════════════
     Render 를 직접 부르지 않는다 — Firebase RTDB `/timetable` 스냅숏을 읽는다.
     Render 는 따로 `/api/timetable/sync` 로 그 스냅숏을 채운다(쿨다운 3분). */
  async function getTimetable(week, info) {
    info = info || C.myStudentInfo();
    if (!info) throw new Error('no-student-id');
    const settings = C.settings();
    const blocked = (settings.timetable && settings.timetable.blockedClasses) || {};
    if (blocked[info.classKey]) throw new Error('class-blocked');
    const allowed = (settings.timetable && settings.timetable.allowedSchools) || {};
    const school = settings.schoolName || cfg.defaultSchool;
    if (allowed && Object.keys(allowed).length && !allowed[school]) throw new Error('school-blocked');

    const snapshot = await C.loadTimetableSnapshot();
    if (!snapshot) throw new Error('no-data');
    const schedule = C.classSchedule(snapshot, week, info.grade, info.classNum);
    if (!schedule) throw new Error(week === 1 ? 'no-next-week' : 'no-class');

    const updatedAt = C.timetableUpdatedAt(snapshot);
    if (ttCache[week] && ttCache[week].updatedAt === updatedAt) return ttCache[week];
    const data = {
      school_name: snapshot.schoolName || school,
      grade: info.grade,
      class_num: info.classNum,
      week,
      updatedAt,
      manualEdited: snapshot.manualEdited === true,
      homeroom: C.classHomeroom(snapshot, week, info.grade, info.classNum),
      schedule,
    };
    ttCache[week] = data;
    return data;
  }

  function timetableFallback(err) {
    const msg = String((err && err.message) || '');
    if (msg === 'no-api') {
      return `<div class="empty"><span class="big">🔌</span><strong>시간표 API가 아직 연결되지 않았습니다.</strong>
        <p style="margin-top:8px">관리자가 <code>server/</code>의 FastAPI 서버를 Render 등에 배포하고<br/><code>firebase-config.js</code>의 <code>SOP_ENDPOINTS.timetableApiUrl</code>을 설정하면 표시됩니다.</p></div>`;
    }
    if (msg === 'no-student-id') return emptyBox('🪪', '학번을 먼저 등록해 주세요.');
    if (msg === 'class-blocked') return emptyBox('🚫', '이 반의 시간표 조회가 관리자에 의해 제한되었습니다.');
    if (msg === 'school-blocked') return emptyBox('🏫', '이 학교는 시간표 조회 허용 목록에 없습니다. 관리자에게 문의해 주세요.');
    if (msg === 'no-next-week') {
      return `<div class="empty"><span class="big">🗓️</span><strong>다음 주 시간표가 아직 없습니다.</strong>
        <p style="margin-top:8px">컴시간에 다음 주 시간표가 올라오면 자동으로 표시됩니다.</p>
        <button class="btn btn-sm btn-ghost" style="margin-top:12px" type="button" data-tt-sync>데이터 가져오기</button></div>`;
    }
    if (msg === 'no-data' || msg === 'no-class') {
      return `<div class="empty"><span class="big">🗓️</span><strong>아직 시간표가 준비되지 않았습니다.</strong>
        <p style="margin-top:8px">관리자가 데이터를 가져오면 모든 학생 화면에 바로 표시됩니다.</p>
        <button class="btn btn-sm btn-ghost" style="margin-top:12px" type="button" data-tt-sync>데이터 가져오기</button></div>`;
    }
    return `<div class="empty"><span class="big">⚠️</span><strong>시간표를 불러오지 못했습니다.</strong>
      <p style="margin-top:8px">${U.esc(msg || '잠시 후 다시 시도해 주세요.')}</p>
      <button class="btn btn-sm btn-ghost" style="margin-top:12px" type="button" data-tt-sync>다시 시도</button></div>`;
  }

  async function onTimetableRefresh(btn) {
    const target = btn || $('#ttRefreshBtn');
    const cd = C.timetableCooldown();
    if (cd.blocked) {
      U.toast(`방금 갱신했습니다. ${C.formatWait(cd.remainingSec)} 뒤에 다시 시도할 수 있어요.`);
      return;
    }
    if (target) { target.disabled = true; target.textContent = '가져오는 중…'; }
    try {
      const result = await C.requestTimetableSync({ manual: true });
      if (result.reason === 'no-api') U.toast('시간표 API 주소가 설정되지 않았습니다.');
      else if (!result.ok) U.toast(result.detail || '시간표를 가져오지 못했습니다.');
      else if (result.updated) { U.toast('최신 시간표로 갱신했습니다.', 'ok'); }
      else if (result.skipped && result.remainingSec) U.toast(`방금 갱신했습니다. ${C.formatWait(result.remainingSec)} 뒤에 다시 시도할 수 있어요.`);
      else if (result.busy) U.toast('다른 사람이 갱신 중입니다. 잠시 뒤 자동으로 표시됩니다.');
      else U.toast('이미 최신 시간표입니다.', 'ok');
      ttCache = { 0: null, 1: null };
      await C.loadTimetableSnapshot({ force: true }).catch(() => null);
      renderTimetable();
    } finally {
      if (target) { target.disabled = false; target.textContent = '데이터 가져오기'; }
    }
  }

  function timetableMetaText(data) {
    const cfgT = C.timetableCfg();
    const parts = [];
    if (data && data.updatedAt) parts.push(`마지막 갱신 ${U.fmtDateTime(data.updatedAt)}`);
    else parts.push('아직 갱신 기록이 없습니다');
    if (data && data.manualEdited) parts.push('관리자 수정 포함');
    parts.push(`자동 갱신: ${cfgT.autoMaxAgeMin >= 60 ? Math.round(cfgT.autoMaxAgeMin / 60) + '시간' : cfgT.autoMaxAgeMin + '분'}마다 · 매일 ${cfgT.dailyRefreshTime}`);
    return parts.join(' · ');
  }

  async function renderTimetable() {
    const host = $('#timetableRoot');
    const info = C.myStudentInfo();
    const settings = C.settings();
    $('#ttLead').textContent = `${settings.schoolName || cfg.defaultSchool} · ${info ? info.classLabel : '학번 미등록'}`;
    if (!info) { host.innerHTML = emptyBox('🪪', '학번을 등록하면 우리 반 시간표가 보입니다.'); return; }
    const week = Number($('#weekToggle .active').dataset.week || 0);
    host.innerHTML = '<div class="skeleton" style="height:260px"></div>';
    try {
      const data = await getTimetable(week, info);
      const days = data.schedule || [];
      const maxPeriod = Math.max(7, ...days.map((d) => (d.periods || []).length));
      const todayIdx = new Date().getDay();
      const todayName = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'][todayIdx];
      const nowPeriod = currentPeriodIndex();
      let head = '<tr><th>교시</th>' + days.map((d) => `<th>${U.esc(d.day.replace('요일', ''))}</th>`).join('') + '</tr>';
      let body = '';
      for (let p = 1; p <= maxPeriod; p++) {
        body += `<tr><td>${p}교시</td>` + days.map((d) => {
          const cell = (d.periods || []).find((x) => x.period === p);
          const isToday = d.day === todayName;
          const cls = [cell && cell.lesson ? 'lesson' : 'empty-cell', isToday ? 'today' : '', isToday && p === nowPeriod ? 'now' : ''].filter(Boolean).join(' ');
          const teacher = cell && cell.teacher ? `<span class="tt-teacher">${U.esc(cell.teacher)}</span>` : '';
          return `<td class="${cls}">${U.esc(cell && cell.lesson ? cell.lesson : '–')}${teacher}</td>`;
        }).join('') + '</tr>';
      }
      host.innerHTML = `<div class="tt-wrap"><table class="tt"><thead>${head}</thead><tbody>${body}</tbody></table></div>
        <div class="tt-note">ℹ️ 컴시간 알리미 기준 · 이번 주는 변경될 수 있습니다. ${week === 0 && new Date().getDay() >= 1 && new Date().getDay() <= 5 ? '오늘 열은 강조 표시됩니다.' : ''}</div>
        <div class="tt-note" id="ttMeta">${U.esc(timetableMetaText(data))}</div>`;
      const inline = $$('[data-tt-sync]', host);
      inline.forEach((b) => { b.onclick = () => onTimetableRefresh(b); });
    } catch (err) {
      host.innerHTML = timetableFallback(err);
      $$('[data-tt-sync]', host).forEach((b) => { b.onclick = () => onTimetableRefresh(b); });
    }
  }

  /* ══ schedule ════════════════════════════════════════════════════════
     학생은 자기 반 일정(/schedules/{학년-반})과 전교 일정(/schedules/all)을 함께 본다.
     전교 일정은 관리자 콘솔 「스케줄 관리」 에서 올린 학교 전체 일정이고, 학생은 고칠 수 없다.
     (규칙: user 는 자기 반에만 쓰고, all 은 읽기만) */
  async function renderSchedule() {
    const host = $('#scheduleList');
    const info = C.myStudentInfo();
    const badge = $('#scheduleClassBadge');
    if (badge) badge.textContent = info ? info.classKey : '학번 미등록';
    const addBtn = $('#addScheduleBtn');
    addBtn.hidden = !info || !C.tabEnabled('schedule') || !C.featureEnabled('schedule', 'write');
    addBtn.onclick = () => openScheduleForm();
    if (!info) { host.innerHTML = emptyBox('🪪', '학번을 등록하면 우리 반 일정이 보입니다.'); return; }
    host.innerHTML = '<div class="skeleton"></div>';
    try {
      const ownKey = info.classKey;
      const schoolKey = C.SCHEDULE_ALL_KEY;
      const [mine, school] = await Promise.all([
        store.db.get('/schedules/' + ownKey).catch(() => ({})),
        store.db.get('/schedules/' + schoolKey).catch(() => ({})),
      ]);
      const flatten = (obj, classKey) => Object.keys(obj || {}).map((k) => ({ key: k, classKey, ...obj[k] }));
      let list = flatten(mine, ownKey).concat(flatten(school, schoolKey))
        .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || (a.createdAt || 0) - (b.createdAt || 0));
      if (!C.isAdmin()) list = list.filter((s) => !s.deleted);
      if (!list.length) { host.innerHTML = emptyBox('📌', '아직 우리 반 일정이 없습니다. 첫 일정을 추가해 보세요!'); return; }
      const groups = {};
      list.forEach((s) => { const k = s.date || '날짜 미정'; (groups[k] = groups[k] || []).push(s); });
      const today = U.todayKey();
      host.innerHTML = Object.keys(groups).sort().map((date) => {
        const d = U.parseDateKey(date);
        const isPast = date < today;
        return `<div class="day-group">
          <div class="day-label"><span class="dot" style="background:${isPast ? 'var(--muted)' : 'var(--accent)'}"></span>
            ${d ? `${d.getMonth() + 1}월 ${d.getDate()}일` : '날짜 미정'} <span class="date">${d ? U.WEEKDAYS[d.getDay()] + '요일' : ''}${isPast ? ' · 지남' : ''}</span></div>
          ${groups[date].map((s) => scheduleItemHtml(s, info, isPast)).join('')}
        </div>`;
      }).join('');
      bindModeration(host);
      $$('[data-sched-del]', host).forEach((btn) => {
        btn.addEventListener('click', async () => {
          const s = list.find((x) => x.key === btn.dataset.schedDel && x.classKey === (btn.dataset.schedClass || ownKey));
          if (!s) return;
          if (!(C.canModeratePath('/schedules', s.authorRole || 'user', s.authorUid))) { U.toast('삭제 권한이 없습니다.'); return; }
          const ok = await U.confirmDialog({ title: '일정을 삭제할까요?', message: s.title, confirmText: '삭제', danger: true });
          if (!ok) return;
          try { await C.mod.softDelete('/schedules/' + s.classKey + '/' + s.key, s); U.toast('삭제했습니다.', 'ok'); renderSchedule(); }
          catch (err) { U.toast(SOP.friendlyError(err)); }
        });
      });
    } catch (err) {
      host.innerHTML = emptyBox('⚠️', '일정을 불러오지 못했습니다.');
    }
  }

  function scheduleItemHtml(s, info, isPast) {
    const classKey = s.classKey || info.classKey;
    const schoolWide = C.isSchoolWideKey(classKey);
    records.set(`/schedules/${classKey}/${s.key}`, s);
    const canDel = !schoolWide && C.canModeratePath('/schedules', s.authorRole || 'user', s.authorUid);
    return `<div class="sched-item ${isPast ? 'past' : ''} ${s.deleted ? 'is-deleted' : ''}">
      <div class="sched-when">
        <div class="m">${s.date ? U.esc(s.date.slice(5, 7)) + '월' : '—'}</div>
        <div class="d">${s.date ? U.esc(s.date.slice(8, 10)) : '?'}</div>
      </div>
      <div class="grow">
        <div class="row" style="gap:7px;flex-wrap:wrap">
          <strong style="font-size:14.5px">${U.esc(s.title || '')}</strong>
          ${schoolWide ? '<span class="badge badge-accent">전교</span>' : ''}
          ${s.deleted ? '<span class="badge badge-danger">삭제됨</span>' : ''}
          ${C.roleBadge(s.authorRole)}
        </div>
        <div class="meta" style="font-size:12px;color:var(--muted);display:flex;gap:9px;flex-wrap:wrap;margin-top:4px">
          ${s.time ? `<span>🕒 ${U.esc(s.time)}</span>` : ''}${s.place ? `<span>📍 ${U.esc(s.place)}</span>` : ''}
          <span>${U.esc(s.authorName || '')}</span>
        </div>
        ${s.body ? `<div class="body" style="font-size:13.2px;margin-top:6px;white-space:pre-wrap">${U.esc(s.body)}</div>` : ''}
      </div>
      ${canDel ? `<div class="item-actions"><button class="btn btn-sm btn-danger" type="button" data-sched-del="${U.esc(s.key)}" data-sched-class="${U.esc(classKey)}">삭제</button></div>` : ''}
    </div>`;
  }

  function openScheduleForm() {
    const info = C.myStudentInfo();
    if (!info) { U.toast('학번을 먼저 등록해 주세요.'); return; }
    U.modal({
      title: '일정 추가',
      body: `<div class="form-grid">
        <div class="field"><label>제목 *</label><input class="input" id="scTitle" maxlength="60" placeholder="예: 수학 스터디" /></div>
        <div class="form-grid two">
          <div class="field"><label>날짜 *</label><input class="input" id="scDate" type="date" value="${U.todayKey()}" /></div>
          <div class="field"><label>시간</label><input class="input" id="scTime" maxlength="20" placeholder="예: 방과 후 16:00" /></div>
        </div>
        <div class="field"><label>장소</label><input class="input" id="scPlace" maxlength="40" placeholder="예: 2층 도서관" /></div>
        <div class="field"><label>내용</label><textarea class="textarea" id="scBody" maxlength="600" placeholder="준비물이나 안내 사항"></textarea></div>
        <p class="form-error" id="scErr"></p>
      </div>`,
      actions: [
        { label: '취소', className: 'btn-ghost' },
        {
          label: '추가', className: 'btn-primary', close: false,
          onClick: async (box, close) => {
            const title = box.querySelector('#scTitle').value.trim();
            const date = box.querySelector('#scDate').value;
            const err = box.querySelector('#scErr');
            if (!title) { err.textContent = '제목을 입력해 주세요.'; return false; }
            if (!date) { err.textContent = '날짜를 선택해 주세요.'; return false; }
            try {
              /* 비어 있는 선택 항목은 아예 쓰지 않는다 — 규칙이 빈 문자열을 거부하는 칸이 있다. */
              const rec = {
                title, date,
                authorUid: S().user.uid, authorName: S().profile.name || '학생', authorRole: S().role,
                createdAt: Date.now(), deleted: false,
              };
              const timeV = box.querySelector('#scTime').value.trim();
              const placeV = box.querySelector('#scPlace').value.trim();
              const bodyV = box.querySelector('#scBody').value.trim();
              if (timeV) rec.time = timeV;
              if (placeV) rec.place = placeV;
              if (bodyV) rec.body = bodyV;
              await store.db.push('/schedules/' + info.classKey, rec);
              close();
              U.toast('일정을 추가했습니다.', 'ok');
              renderSchedule();
            } catch (e) { err.textContent = SOP.friendlyError(e); return false; }
          },
        },
      ],
    });
  }

  /* ══ info sharing ════════════════════════════════════════════════════ */
  const NOTE_COLORS = [
    { key: 'lavender', label: '라벤더' }, { key: 'sage', label: '세이지' },
    { key: 'sand', label: '샌드' }, { key: 'ink', label: '딥그린' }, { key: 'plain', label: '기본' },
  ];

  async function renderInfo() {
    const host = $('#infoBoard');
    const addBtn = $('#addInfoBtn');
    addBtn.hidden = !C.featureEnabled('info', 'write');
    addBtn.onclick = () => openInfoForm();
    host.innerHTML = '<div class="skeleton"></div><div class="skeleton"></div>';
    try {
      const all = (await store.db.get('/infoPosts')) || {};
      let list = Object.keys(all).map((k) => ({ key: k, ...all[k] }))
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      if (!C.isAdmin()) list = list.filter((p) => !p.deleted);
      if (!list.length) { host.innerHTML = emptyBox('💡', '아직 공유된 정보가 없습니다. 첫 글을 남겨 보세요!'); return; }
      host.innerHTML = list.map((p) => {
        records.set('/infoPosts/' + p.key, p);
        const canDel = C.canModeratePath('/infoPosts', p.authorRole || 'user', p.authorUid);
        const color = p.color && p.color !== 'plain' ? 'c-' + p.color : '';
        return `<article class="note ${color} ${p.deleted ? 'is-deleted' : ''}">
          <div class="row-between" style="gap:8px;align-items:flex-start">
            <div class="title">${U.esc(p.title || '')}</div>
            ${canDel ? `<button class="btn btn-sm btn-ghost" type="button" data-note-del="${U.esc(p.key)}" title="삭제" style="padding:2px 8px">✕</button>` : ''}
          </div>
          <div class="body">${U.esc(p.body || '')}</div>
          <div class="meta">${C.roleBadge(p.authorRole)}<span>${U.esc(p.authorName || '')}</span><span>· ${U.esc(U.rel(p.createdAt))}</span>${p.deleted ? '<span class="badge badge-danger">삭제됨</span>' : ''}</div>
        </article>`;
      }).join('');
      $$('[data-note-del]', host).forEach((btn) => {
        btn.addEventListener('click', async () => {
          const p = list.find((x) => x.key === btn.dataset.noteDel);
          if (!p) return;
          if (!(C.canModeratePath('/infoPosts', p.authorRole || 'user', p.authorUid))) { U.toast('삭제 권한이 없습니다.'); return; }
          const ok = await U.confirmDialog({ title: '글을 삭제할까요?', message: p.title || '', confirmText: '삭제', danger: true });
          if (!ok) return;
          try { await C.mod.softDelete('/infoPosts/' + p.key, p); U.toast('삭제했습니다.', 'ok'); renderInfo(); }
          catch (err) { U.toast(SOP.friendlyError(err)); }
        });
      });
      bindModeration(host);
    } catch (e) {
      host.innerHTML = emptyBox('⚠️', '정보를 불러오지 못했습니다.');
    }
  }

  function openInfoForm() {
    U.modal({
      title: '정보 공유하기',
      body: `<div class="form-grid">
        <div class="field"><label>제목 *</label><input class="input" id="ipTitle" maxlength="60" placeholder="예: 영어 수행평가 팁" /></div>
        <div class="field"><label>내용 *</label><textarea class="textarea" id="ipBody" maxlength="1500" placeholder="친구들에게 도움이 될 내용을 적어 주세요."></textarea></div>
        <div class="field"><label>색상</label>
          <div class="pill-row" id="ipColors">${NOTE_COLORS.map((c, i) => `<button type="button" class="badge ${i === 0 ? 'badge-accent' : ''}" data-color="${c.key}" style="cursor:pointer">${c.label}</button>`).join('')}</div>
        </div>
        <p class="form-error" id="ipErr"></p>
      </div>`,
      actions: [
        { label: '취소', className: 'btn-ghost' },
        {
          label: '올리기', className: 'btn-primary', close: false,
          onClick: async (box, close) => {
            const title = box.querySelector('#ipTitle').value.trim();
            const body = box.querySelector('#ipBody').value.trim();
            const color = (box.querySelector('#ipColors .badge-accent') || {}).dataset ? box.querySelector('#ipColors .badge-accent').dataset.color : 'lavender';
            const err = box.querySelector('#ipErr');
            if (!title) { err.textContent = '제목을 입력해 주세요.'; return false; }
            if (!body) { err.textContent = '내용을 입력해 주세요.'; return false; }
            try {
              await store.db.push('/infoPosts', {
                title, body, color,
                authorUid: S().user.uid, authorName: S().profile.name || '학생', authorRole: S().role,
                createdAt: Date.now(), deleted: false,
              });
              close(); U.toast('공유했습니다.', 'ok'); renderInfo();
            } catch (e) { err.textContent = SOP.friendlyError(e); return false; }
          },
        },
      ],
      onMount: (box) => {
        box.querySelectorAll('#ipColors [data-color]').forEach((b) => {
          b.addEventListener('click', () => {
            box.querySelectorAll('#ipColors .badge').forEach((x) => x.classList.remove('badge-accent'));
            b.classList.add('badge-accent');
          });
        });
      },
    });
  }

  /* ══ mentor ══════════════════════════════════════════════════════════ */
  function renderMentor() {
    const url = C.settings().padletUrl || cfg.padletUrl;
    const link = $('#mentorOpenBtn');
    link.href = url;
    $('#mentorUrlBadge').textContent = U.domainOf(url) || url;
  }

  /* ══ chat ════════════════════════════════════════════════════════════ */
  function renderChatTab() {
    const canSend = C.featureEnabled('chat', 'send');
    const input = $('#chatInput');
    const btn = $('#chatSendBtn');
    input.disabled = !canSend;
    btn.disabled = !canSend;
    $('#chatSendState').textContent = canSend ? '참여 중' : '쓰기 제한됨';
    $('#chatSendState').className = 'badge ' + (canSend ? '' : 'badge-danger');
    if (!chatStarted) { chatStarted = true; startChat(); }
    else scrollChatBottom();
  }

  function startChat() {
    const log = $('#chatLog');
    log.innerHTML = '<div class="system-msg">채팅을 불러오는 중…</div>';
    const unsub = store.db.watchQuery('/chat', { orderByChild: 'createdAt', limitToLast: 200 }, (list) => {
      renderChatMessages(list || []);
    });
    teardownFns.push(unsub);

    $('#chatForm').onsubmit = async (e) => {
      e.preventDefault();
      const input = $('#chatInput');
      const text = input.value.trim();
      if (!text) return;
      if (!C.featureEnabled('chat', 'send')) { U.toast('채팅 쓰기가 제한되어 있습니다.'); return; }
      input.value = '';
      try {
        await store.db.push('/chat', {
          text, uid: S().user.uid, name: S().profile.name || '학생',
          role: S().role, studentId: (S().profile && S().profile.studentId) || '',
          createdAt: Date.now(), deleted: false,
        });
        scrollChatBottom();
      } catch (err) { U.toast(SOP.friendlyError(err)); input.value = text; }
    };
  }

  function renderChatMessages(list) {
    const log = $('#chatLog');
    const nearBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 120;
    const msgs = list.filter((m) => m && m.createdAt);
    $('#chatCount').textContent = msgs.length ? `${msgs.length}개 메시지` : '';
    if (!msgs.length) {
      log.innerHTML = '<div class="system-msg">아직 대화가 없습니다. 첫 메시지를 남겨 보세요.</div>';
      return;
    }
    log.innerHTML = msgs.map((m) => chatMessageHtml(m)).join('');
    bindChatModeration(msgs);
    if (nearBottom || !log.dataset.scrolled) {
      log.dataset.scrolled = '1';
      scrollChatBottom();
    }
  }


  /* 삭제된 메시지 안내 — 학생이 직접 지운 것과 운영진이 지운 것을 구분한다 (2026-12-12). */
  function deletedMsgText(m) {
    const role = String(m.deletedByRole || '');
    if (role === 'admin' || role === 'subadmin' || role === 'studentcouncil') return '관리자가 삭제한 메시지입니다.';
    if (role === 'user') return '삭제된 메시지입니다.';
    if (m.deletedBy) return m.deletedBy === m.uid ? '삭제된 메시지입니다.' : '관리자가 삭제한 메시지입니다.';
    return '관리자가 삭제한 메시지입니다.';
  }

  function chatMessageHtml(m) {
    const mine = m.uid === S().user.uid;
    const canDel = C.canModeratePath('/chat', m.role || 'user', m.uid);
    const canTimeout = C.capOn('access_timeout') && C.canActOn(m.role || 'user', 'timeout') && m.uid !== S().user.uid;
    const canBan = C.capOn('access_ban') && C.canActOn(m.role || 'user', 'ban') && m.uid !== S().user.uid;
    if (m.deleted) {
      return `<div class="msg ${mine ? 'mine' : ''} is-deleted"><div class="bubble-wrap"><div class="bubble">${U.esc(deletedMsgText(m))}</div><div class="time">${U.esc(U.fmtTime(m.createdAt))}</div></div></div>`;
    }
    return `<div class="msg ${mine ? 'mine' : ''}" data-msg="${U.esc(m.key)}">
      ${mine ? '' : C.avatarHtml(m.name, m.role)}
      <div class="bubble-wrap">
        ${mine ? '' : `<div class="who">${U.esc(m.name || '학생')} ${C.roleBadge(m.role)}</div>`}
        <div class="bubble">${U.esc(m.text || '')}</div>
        <div class="time">${U.esc(U.fmtTime(m.createdAt))}</div>
        ${(canDel || canTimeout || canBan) ? `<div class="mod">
          ${canDel ? `<button class="btn btn-sm btn-danger" type="button" data-msg-del="${U.esc(m.key)}">삭제</button>` : ''}
          ${canTimeout ? `<button class="btn btn-sm btn-ghost" type="button" data-msg-timeout="${U.esc(m.key)}">시간 제한</button>` : ''}
          ${canBan ? `<button class="btn btn-sm btn-ghost" type="button" data-msg-ban="${U.esc(m.key)}">차단</button>` : ''}
        </div>` : ''}
      </div>
    </div>`;
  }

  function bindChatModeration(msgs) {
    const find = (key) => msgs.find((m) => m.key === key);
    $$('[data-msg-del]').forEach((btn) => {
      btn.onclick = async () => {
        const m = find(btn.dataset.msgDel);
        if (!m) return;
        const ok = await U.confirmDialog({ title: '메시지를 삭제할까요?', message: String(m.text || '').slice(0, 80), confirmText: '삭제', danger: true });
        if (!ok) return;
        try { await C.mod.softDelete('/chat/' + m.key, m); U.toast('메시지를 삭제했습니다.', 'ok'); }
        catch (err) { U.toast(SOP.friendlyError(err)); }
      };
    });
    $$('[data-msg-timeout]').forEach((btn) => {
      btn.onclick = () => {
        const m = find(btn.dataset.msgTimeout);
        if (m) openTimeoutDialog(m.uid, m.name, m.role);
      };
    });
    $$('[data-msg-ban]').forEach((btn) => {
      btn.onclick = () => {
        const m = find(btn.dataset.msgBan);
        if (m) openBanDialog(m.uid, m.name, m.role);
      };
    });
  }

  function openTimeoutDialog(uid, name, role) {
    U.modal({
      title: `시간 제한 · ${name || uid.slice(0, 6)}`,
      body: `<p class="muted small" style="margin-bottom:12px">해당 학생은 지정한 시간 동안 로그인할 수 없습니다. (학생회: 시간 제한만 가능)</p>
        <div class="form-grid">
          <div class="field"><label>제한 시간</label>
            <select class="select" id="toMinutes"><option value="10">10분</option><option value="30" selected>30분</option><option value="60">1시간</option><option value="360">6시간</option><option value="1440">24시간</option></select></div>
          <div class="field"><label>사유 (선택)</label><input class="input" id="toReason" maxlength="60" placeholder="예: 채팅 도배" /></div>
          <p class="form-error" id="toErr"></p>
        </div>`,
      actions: [
        { label: '취소', className: 'btn-ghost' },
        {
          label: '제한하기', className: 'btn-primary', close: false,
          onClick: async (box, close) => {
            try {
              await C.mod.timeout(uid, Number(box.querySelector('#toMinutes').value), box.querySelector('#toReason').value.trim(), role);
              close(); U.toast('시간 제한을 적용했습니다.', 'ok');
            } catch (e) { box.querySelector('#toErr').textContent = SOP.friendlyError(e); return false; }
          },
        },
      ],
    });
  }

  function openBanDialog(uid, name, role) {
    U.modal({
      title: `차단 · ${name || uid.slice(0, 6)}`,
      body: `<p class="muted small" style="margin-bottom:12px">차단된 계정은 해제 전까지 로그인할 수 없습니다.</p>
        <div class="form-grid">
          <div class="field"><label>기간</label>
            <select class="select" id="banMinutes"><option value="60">1시간</option><option value="1440">24시간</option><option value="10080">7일</option><option value="0" selected>영구</option></select></div>
          <div class="field"><label>사유</label><input class="input" id="banReason" maxlength="80" placeholder="예: 반복적인 욕설" /></div>
          <p class="form-error" id="banErr"></p>
        </div>`,
      actions: [
        { label: '취소', className: 'btn-ghost' },
        {
          label: '차단하기', className: 'btn-primary', close: false,
          onClick: async (box, close) => {
            try {
              await C.mod.banUid(uid, Number(box.querySelector('#banMinutes').value), box.querySelector('#banReason').value.trim(), role);
              close(); U.toast('차단했습니다.', 'ok');
            } catch (e) { box.querySelector('#banErr').textContent = SOP.friendlyError(e); return false; }
          },
        },
      ],
    });
  }

  function scrollChatBottom() {
    const log = $('#chatLog');
    if (log) log.scrollTop = log.scrollHeight;
  }

  /* ══ suggestions ═════════════════════════════════════════════════════ */
  async function renderSuggest() {
    const host = $('#suggestList');
    const addBtn = $('#addSuggestBtn');
    addBtn.onclick = openSuggestForm;
    host.innerHTML = '<div class="skeleton"></div>';
    try {
      const uid = S().user.uid;
      const mine = (await store.db.get('/suggestions/' + uid)) || {};
      const list = Object.keys(mine).map((k) => ({ key: k, ...mine[k] }))
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      if (!list.length) { host.innerHTML = emptyBox('📮', '아직 건의한 내용이 없습니다. 학생회에 의견을 보내 보세요.'); return; }
      host.innerHTML = list.map((s) => `
        <article class="card ${s.deleted ? 'is-deleted' : ''}" style="padding:16px 18px">
          <div class="row" style="gap:8px;flex-wrap:wrap">
            ${s.status === 'answered' ? '<span class="badge badge-green">답변 완료</span>' : '<span class="badge">답변 대기</span>'}
            ${s.kind === 'annual' ? '<span class="badge badge-lav">학번 변경</span>' : ''}
            <span class="muted small">${U.esc(U.rel(s.createdAt))}</span>
          </div>
          <h3 style="font-size:15.5px;margin-top:8px">${U.esc(s.title || '')}</h3>
          <p class="muted" style="font-size:13.5px;white-space:pre-wrap;margin-top:6px">${U.esc(s.body || '')}</p>
          ${s.reply ? `<div style="margin-top:12px;padding:12px 14px;border-radius:14px;background:color-mix(in srgb, var(--sage) 55%, transparent)">
            <div class="small" style="font-weight:750;color:var(--deep-green)">↳ ${U.esc(s.reply.byName || U.roleLabel(s.reply.byRole || 'studentcouncil'))} · ${U.roleLabel(s.reply.byRole || 'studentcouncil')}${s.reply.at ? ` · ${U.esc(U.rel(s.reply.at))}` : ''}</div>
            <div style="font-size:13.5px;white-space:pre-wrap;margin-top:5px">${U.esc(s.reply.text || '')}</div>
          </div>` : ''}
        </article>`).join('');
    } catch (e) {
      host.innerHTML = emptyBox('⚠️', '건의함을 불러오지 못했습니다.');
    }
  }

  function openSuggestForm() {
    U.modal({
      title: '건의하기',
      body: `<p class="muted small" style="margin-bottom:12px">내 건의와 학생회 답변은 나만 볼 수 있습니다.</p>
        <div class="form-grid">
          <div class="field"><label>제목 *</label><input class="input" id="sgTitle" maxlength="60" placeholder="예: 도서관 연장 건의" /></div>
          <div class="field"><label>내용 *</label><textarea class="textarea" id="sgBody" maxlength="1200" placeholder="구체적으로 적어 주시면 답변이 빨라집니다."></textarea></div>
          <p class="form-error" id="sgErr"></p>
        </div>`,
      actions: [
        { label: '취소', className: 'btn-ghost' },
        {
          label: '보내기', className: 'btn-primary', close: false,
          onClick: async (box, close) => {
            const title = box.querySelector('#sgTitle').value.trim();
            const body = box.querySelector('#sgBody').value.trim();
            const err = box.querySelector('#sgErr');
            if (!title) { err.textContent = '제목을 입력해 주세요.'; return false; }
            if (!body) { err.textContent = '내용을 입력해 주세요.'; return false; }
            try {
              await store.db.push('/suggestions/' + S().user.uid, {
                title, body, authorUid: S().user.uid, authorName: S().profile.name || '학생',
                authorRole: S().role, createdAt: Date.now(), status: 'open', reply: null, deleted: false,
              });
              close(); U.toast('건의를 보냈습니다.', 'ok'); renderSuggest();
            } catch (e) { err.textContent = SOP.friendlyError(e); return false; }
          },
        },
      ],
    });
  }

  /* ══ reels ═══════════════════════════════════════════════════════════ */
  function allowedReelsDomains() {
    const map = C.settings().allowedReelsDomains || {};
    return Object.values(map).filter((d) => typeof d === 'string' && d);
  }

  async function renderReels() {
    const host = $('#reelList');
    const addBtn = $('#addReelBtn');
    addBtn.hidden = !C.featureEnabled('reels', 'write');
    addBtn.onclick = openReelForm;
    host.innerHTML = '<div class="skeleton"></div>';
    try {
      const all = (await store.db.get('/reels')) || {};
      let list = Object.keys(all).map((k) => ({ key: k, ...all[k] })).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      if (!C.isAdmin()) list = list.filter((r) => !r.deleted);
      if (!list.length) { host.innerHTML = emptyBox('🎬', '아직 공유된 릴스가 없습니다.'); return; }
      host.innerHTML = list.map((r) => {
        records.set('/reels/' + r.key, r);
        const canDel = C.canModeratePath('/reels', r.authorRole || 'user', r.authorUid);
        return `<article class="reel-card ${r.deleted ? 'is-deleted' : ''}">
          <div class="reel-thumb">🎬</div>
          <div class="reel-body">
            <div class="row-between" style="gap:6px;align-items:flex-start">
              <strong style="font-size:14px">${U.esc(r.title || '릴스')}</strong>
              <span class="badge badge-lav">${U.esc(r.domain || U.domainOf(r.url))}</span>
            </div>
            <div class="reel-url">${U.esc(r.url)}</div>
            <div class="row" style="gap:8px;flex-wrap:wrap">
              <a class="btn btn-sm btn-ghost" href="${U.escAttr(r.url)}" target="_blank" rel="noopener noreferrer">열기 ↗</a>
              ${canDel ? `<button class="btn btn-sm btn-danger" type="button" data-reel-del="${U.esc(r.key)}">삭제</button>` : ''}
              <span class="muted small" style="margin-left:auto">${U.esc(r.authorName || '')} · ${U.esc(U.rel(r.createdAt))}</span>
            </div>
          </div>
        </article>`;
      }).join('');
      $$('[data-reel-del]', host).forEach((btn) => {
        btn.onclick = async () => {
          const r = list.find((x) => x.key === btn.dataset.reelDel);
          if (!r) return;
          if (!(C.canModeratePath('/reels', r.authorRole || 'user', r.authorUid))) { U.toast('삭제 권한이 없습니다.'); return; }
          const ok = await U.confirmDialog({ title: '릴스를 삭제할까요?', message: r.title || r.url, confirmText: '삭제', danger: true });
          if (!ok) return;
          try { await C.mod.softDelete('/reels/' + r.key, r); U.toast('삭제했습니다.', 'ok'); renderReels(); }
          catch (err) { U.toast(SOP.friendlyError(err)); }
        };
      });
    } catch (e) {
      host.innerHTML = emptyBox('⚠️', '릴스를 불러오지 못했습니다.');
    }
  }

  function openReelForm() {
    const allowed = allowedReelsDomains();
    U.modal({
      title: '릴스 공유',
      body: `<div class="form-grid">
        <div class="field"><label>릴스 URL *</label><input class="input" id="reelUrl" type="url" placeholder="https://www.instagram.com/reel/..." /></div>
        <div class="field"><label>한 줄 소개</label><input class="input" id="reelTitle" maxlength="60" placeholder="어떤 영상인가요?" /></div>
        <p class="form-note">허용 도메인: ${allowed.map((d) => `<span class="tag">${U.esc(d)}</span>`).join(' ') || '없음 (관리자 설정 필요)'}</p>
        <p class="form-error" id="reelErr"></p>
      </div>`,
      actions: [
        { label: '취소', className: 'btn-ghost' },
        {
          label: '공유', className: 'btn-primary', close: false,
          onClick: async (box, close) => {
            const url = box.querySelector('#reelUrl').value.trim();
            const err = box.querySelector('#reelErr');
            const host = U.domainOf(url);
            if (!host) { err.textContent = '올바른 http(s) 주소를 입력해 주세요.'; return false; }
            if (!allowed.some((d) => U.domainMatches(host, d))) {
              err.textContent = `허용되지 않은 도메인입니다. (${allowed.join(', ') || '허용 도메인 없음'})`;
              return false;
            }
            try {
              await store.db.push('/reels', {
                url, domain: host, title: box.querySelector('#reelTitle').value.trim() || '릴스',
                authorUid: S().user.uid, authorName: S().profile.name || '학생', authorRole: S().role,
                createdAt: Date.now(), deleted: false,
              });
              close(); U.toast('공유했습니다.', 'ok'); renderReels();
            } catch (e) { err.textContent = SOP.friendlyError(e); return false; }
          },
        },
      ],
    });
  }

  /* ══ ON톡 (승인제 메신저) ═════════════════════════════════════════════ */
  const otv = { mode: 'list', roomId: null, room: null, unsubs: [], timer: null };

  function ontalkStopWatch() {
    otv.unsubs.forEach((fn) => { try { fn(); } catch (e) {} });
    otv.unsubs = [];
    if (otv.timer) { clearInterval(otv.timer); otv.timer = null; }
  }

  async function renderOntalk() {
    const host = $('#ontalkRoot');
    if (!host) return;
    ontalkStopWatch();
    await C.loadOntalkSettings().catch(() => {});
    if (otv.mode === 'room' && otv.roomId) return renderOntalkRoom(host);
    return renderOntalkList(host);
  }

  async function renderOntalkList(host) {
    otv.mode = 'list';
    otv.roomId = null;
    otv.room = null;
    host.innerHTML = '<div class="skeleton" style="height:130px"></div>';
    const me = S().user.uid;
    let index = {};
    let inbox = {};
    let rulesMissing = false;
    try {
      [index, inbox] = await Promise.all([
        store.db.get('/ontalk/userRooms/' + me),
        store.db.get('/ontalk/invites/' + me),
      ]);
    } catch (e) {
      // 규칙(/ontalk)이 아직 게시되지 않았으면 빈 목록 대신 안내를 보여 준다.
      if (/permission_denied/i.test(String((e && e.message) || ''))) rulesMissing = true;
      index = {};
      inbox = {};
    }
    const ids = Object.keys(index || {});
    const loaded = await Promise.all(ids.map((id) => store.db.get('/ontalk/rooms/' + id).catch(() => null)));
    const rooms = loaded.map((r, i) => (r ? Object.assign({ id: ids[i] }, r) : null)).filter(Boolean);
    const previews = {};
    await Promise.all(rooms.filter((r) => (r.state || {}).status === 'active').map(async (r) => {
      try {
        const last = await store.db.getQuery('/ontalk/messages/' + r.id, { orderByChild: 'at', limitToLast: 1 });
        if (last && last.length) previews[r.id] = last[last.length - 1];
      } catch (e) { /* 미리보기 실패는 무시 */ }
    }));
    const invites = [];
    for (const id of Object.keys(inbox || {})) {
      const entry = inbox[id] || {};
      let room = rooms.find((x) => x.id === id);
      if (!room) room = await store.db.get('/ontalk/rooms/' + id).catch(() => null);
      if (room) invites.push(Object.assign({ roomId: id, entry: entry, room: room }));
    }
    const restricted = await C.ontalk.myRestriction().catch(() => null);
    const canWrite = C.featureEnabled('ontalk', 'send');
    const order = { active: 0, pending: 1, suspended: 2, declined: 3, deleted: 4 };
    rooms.sort((a, b) => (order[(a.state || {}).status] ?? 9) - (order[(b.state || {}).status] ?? 9)
      || (Number(b.lastMessageAt) || 0) - (Number(a.lastMessageAt) || 0));

    const inviteHtml = invites.length ? `
      <div class="card ontalk-invite-banner">
        <div class="card-head" style="margin-bottom:8px">
          <div><span class="section-label">초대</span><div class="card-title" style="margin-top:6px">초대 ${invites.length}건</div></div>
        </div>
        <div class="list" style="gap:8px">
          ${invites.map((it) => `
            <div class="row-between" style="gap:8px;flex-wrap:wrap" data-invite="${U.esc(it.roomId)}">
              <div class="grow">
                <strong style="font-size:14px">${U.esc((it.room && it.room.name) || it.entry.roomName || '채팅방')}</strong>
                <div class="muted small">${U.esc(it.entry.fromName || '학생')}님이 초대했습니다 · ${U.esc(U.rel(it.entry.at))}</div>
              </div>
              <div class="row" style="gap:6px">
                <button class="btn btn-sm btn-primary" type="button" data-invite-accept="${U.esc(it.roomId)}">수락</button>
                <button class="btn btn-sm btn-ghost" type="button" data-invite-decline="${U.esc(it.roomId)}">거절</button>
              </div>
            </div>`).join('')}
        </div>
      </div>` : '';

    host.innerHTML = `
      <div class="section-head">
        <div>
          <span class="section-label">ON TALK</span>
          <h2>ON톡</h2>
          <p class="lead">학번으로 초대하고, 상대가 모두 수락하고 관리자가 허가하면 열리는 메신저입니다.</p>
        </div>
        <button class="btn btn-primary btn-sm" id="otCreate" type="button" ${!canWrite || restricted ? 'disabled' : ''}>＋ 새 채팅방</button>
      </div>
      ${rulesMissing ? `<div class="card card-flat" style="border-color:var(--danger)">
        <strong style="font-size:13.5px">ON톡 보안 규칙이 아직 게시되지 않았습니다</strong>
        <div class="muted small" style="margin-top:4px">Firebase Console → Realtime Database → 규칙에 최신 <code>database.rules.json</code>을 붙여넣고 <strong>게시</strong>하면 채팅방 목록이 나타납니다.</div></div>` : ''}
      ${restricted ? `<div class="card card-flat" style="border-color:var(--danger)"><strong style="font-size:13.5px">채팅방을 만들거나 수락할 수 없습니다</strong>
        <div class="muted small" style="margin-top:4px">${U.esc(restricted.reason)}</div></div>` : ''}
      ${!canWrite && !restricted ? `<div class="card card-flat"><div class="muted small">관리자가 ON톡 쓰기를 꺼 두었습니다. 읽기만 가능합니다.</div></div>` : ''}
      ${inviteHtml}
      <div class="stack" id="otRooms" style="gap:10px">
        ${rooms.length ? rooms.map((r) => ontalkRoomCard(r, previews[r.id])).join('')
          : emptyBox('🗨️', '아직 참여 중인 채팅방이 없습니다. 새 채팅방을 만들어 보세요.')}
      </div>`;

    const createBtn = $('#otCreate');
    if (createBtn) createBtn.onclick = () => openOntalkCreate();
    $$('[data-room-open]', host).forEach((btn) => {
      btn.onclick = () => openOntalkRoom(btn.dataset.roomOpen);
    });
    $$('[data-invite-accept]', host).forEach((btn) => {
      btn.onclick = async () => {
        btn.disabled = true;
        try {
          const room = await C.ontalk.acceptInvite(btn.dataset.inviteAccept);
          U.toast('초대를 수락했습니다.', 'ok');
          if (room && (room.state || {}).status === 'active') openOntalkRoom(btn.dataset.inviteAccept);
          else renderOntalk();
        } catch (e) { btn.disabled = false; U.toast(SOP.friendlyError(e)); }
      };
    });
    $$('[data-invite-decline]', host).forEach((btn) => {
      btn.onclick = async () => {
        const ok = await U.confirmDialog({
          title: '초대를 거절할까요?',
          message: '거절하면 이 채팅방은 열리지 않을 수 있습니다. 개설자에게 거절이 표시됩니다.',
          confirmText: '거절', danger: true,
        });
        if (!ok) return;
        btn.disabled = true;
        try { await C.ontalk.declineInvite(btn.dataset.inviteDecline); U.toast('초대를 거절했습니다.', 'ok'); renderOntalk(); }
        catch (e) { btn.disabled = false; U.toast(SOP.friendlyError(e)); }
      };
    });
  }

  function ontalkRoomCard(room, preview) {
    const st = (room.state && room.state.status) || 'pending';
    const reason = (room.state && room.state.reason) || '';
    const members = room.members || {};
    const invites = room.invites || {};
    const pending = Object.keys(invites).filter((u) => invites[u].status === 'pending').length;
    const declined = Object.keys(invites).filter((u) => invites[u].status === 'declined').length;
    const badge = st === 'active' ? 'badge-green' : (st === 'pending' ? 'badge-accent' : 'badge-danger');
    const dim = st === 'active' || st === 'pending' ? '' : ' is-deleted';
    const when = Number(room.lastMessageAt) ? U.rel(room.lastMessageAt) : (Number(room.createdAt) ? U.rel(room.createdAt) : '');
    let sub = '';
    if (st === 'active' && preview && preview.text) sub = `${U.esc(String(preview.text).slice(0, 60))}${String(preview.text).length > 60 ? '…' : ''} · ${U.esc(U.rel(preview.at))}`;
    else if (st === 'active') sub = `참여자 ${Object.keys(members).length}명 · 대화 없음`;
    else if (st === 'pending') sub = `참여자 ${Object.keys(members).length}명 · 초대 수락 ${Object.keys(invites).filter((u) => invites[u].status === 'accepted').length}/${Number((room.counts || {}).invites) || Object.keys(invites).length} · 관리자 승인 대기`;
    else sub = `참여자 ${Object.keys(members).length}명`;
    return `<article class="card ontalk-room${dim}" data-room-card="${U.esc(room.id)}">
      <div class="row-between" style="gap:8px;align-items:flex-start">
        <div class="grow" style="min-width:0">
          <div class="row" style="gap:7px;flex-wrap:wrap;align-items:center">
            <strong style="font-size:15px">${U.esc(room.name || '채팅방')}</strong>
            <span class="badge ${badge}">${U.esc(C.ontalk.STATUS_LABEL[st] || st)}</span>
            ${pending && st === 'pending' ? `<span class="badge">초대 대기 ${pending}</span>` : ''}
            ${declined ? `<span class="badge badge-danger">초대 거절 ${declined}</span>` : ''}
          </div>
          <div class="muted small" style="margin-top:5px">${sub}${when ? ` · ${U.esc(when)}` : ''}</div>
          ${st === 'suspended' || st === 'deleted' || st === 'declined' ? `<div class="small ontalk-reason" style="margin-top:6px">사유: ${U.esc(reason || '사유 없음')}</div>` : ''}
        </div>
        <button class="btn btn-sm ${st === 'active' ? 'btn-primary' : 'btn-ghost'}" type="button" data-room-open="${U.esc(room.id)}">${st === 'active' ? '열기' : '보기'}</button>
      </div>
    </article>`;
  }

  function openOntalkRoom(roomId) {
    otv.mode = 'room';
    otv.roomId = roomId;
    renderOntalk();
  }

  function openOntalkCreate() {
    const min = C.ontalk.MIN_INVITEES;
    U.modal({
      title: '새 채팅방',
      wide: true,
      body: `<div class="form-grid">
        <div class="field"><label>채팅방 이름 *</label>
          <input class="input" id="otName" maxlength="40" placeholder="예: 1-2 수학 스터디" /></div>
        <div class="field"><label>초대할 학번 (${min}명 이상 · 본인 포함 ${min + 1}명) *</label>
          <div class="stack" id="otRows" style="gap:8px"></div>
          <button class="btn btn-sm btn-ghost" type="button" id="otAddRow" style="margin-top:8px">＋ 학번 추가</button>
        </div>
        <p class="form-note">상대를 <strong>${min}명 이상</strong> 초대해 주세요 (본인 포함 <strong>${min + 1}명 이상</strong>). 상대가 모두 수락하고 관리자가 허가하면 채팅방이 열립니다.</p>
        <p class="form-error" id="otErr"></p>
      </div>`,
      actions: [
        { label: '취소', className: 'btn-ghost' },
        {
          label: '개설 신청', className: 'btn-primary', close: false,
          onClick: async (box, close) => {
            const err = box.querySelector('#otErr');
            const name = box.querySelector('#otName').value.trim();
            const rows = Array.from(box.querySelectorAll('[data-ot-row]'));
            const picked = [];
            err.textContent = '';
            for (const row of rows) {
              const sid = row.querySelector('[data-ot-sid]').value.trim();
              if (!sid) continue;
              /* 학번을 입력하고 바로 '개설 신청' 을 누르면 확인(blur)이 아직 끝나지 않았다.
                 그때는 여기서 확인을 기다린다 — 첫 클릭이 실패하지 않게 (2026-12-12). */
              if ((row.dataset.otState || '') !== 'ok' && typeof row.__lookup === 'function') {
                await row.__lookup();
              }
              const state = row.dataset.otState || '';
              if (state !== 'ok') {
                err.textContent = `학번 ${sid} 을(를) 확인해 주세요.`;
                return false;
              }
              picked.push({ uid: row.dataset.otUid, studentId: sid, name: row.dataset.otNameValue || '' });
            }
            if (picked.length < min) { err.textContent = `상대를 ${min}명 이상 초대해 주세요. (본인 포함 ${min + 1}명 이상)`; return false; }
            const dup = picked.map((p) => p.uid).filter((u, i, arr) => arr.indexOf(u) !== i);
            if (dup.length) { err.textContent = '같은 사람을 두 번 초대했습니다.'; return false; }
            const btn = box.querySelector('.modal-actions .btn-primary');
            if (btn) { btn.disabled = true; btn.textContent = '신청 중…'; }
            try {
              const res = await C.ontalk.createRoom({ name, invitees: picked });
              close();
              U.toast(res.failed.length ? '채팅방을 만들었습니다. 일부 초대는 전달되지 않았습니다.' : '채팅방 개설을 신청했습니다.', res.failed.length ? undefined : 'ok');
              openOntalkRoom(res.roomId);
            } catch (e) {
              if (btn) { btn.disabled = false; btn.textContent = '개설 신청'; }
              err.textContent = SOP.friendlyError(e);
              return false;
            }
          },
        },
      ],
      onMount: (box) => {
        const rows = box.querySelector('#otRows');
        const addRow = () => {
          const row = document.createElement('div');
          row.setAttribute('data-ot-row', '');
          row.className = 'row ontalk-id-row';
          row.innerHTML = `<input class="input mono" data-ot-sid maxlength="5" inputmode="numeric" placeholder="10224" style="max-width:110px" />
            <span class="small grow" data-ot-name style="color:var(--muted)">학번을 입력하세요</span>
            <button class="btn btn-sm btn-ghost" type="button" data-ot-del title="삭제">✕</button>`;
          rows.appendChild(row);
          const input = row.querySelector('[data-ot-sid]');
          const nameEl = row.querySelector('[data-ot-name]');
          const lookup = async () => {
            const sid = input.value.trim();
            /* 2026-12-12 — '개설 신청' 을 누르면 학번 칸이 blur 되며 이 함수가 다시 돌아
               방금 확인한 상태를 지워, 첫 클릭이 늘 '학번 … 을(를) 확인해 주세요' 로 실패했다.
               같은 학번이 이미 확인된 상태면 다시 조회하지 않고 그대로 쓴다. */
            if (sid && sid === row.dataset.otLastSid && row.dataset.otState === 'ok' && row.dataset.otUid) return;
            row.dataset.otState = '';
            row.dataset.otUid = '';
            row.dataset.otNameValue = '';
            row.dataset.otLastSid = '';
            if (!sid) { nameEl.textContent = '학번을 입력하세요'; nameEl.style.color = 'var(--muted)'; return; }
            if (!U.parseStudentId(sid)) { row.dataset.otState = 'bad'; nameEl.textContent = '5자리 학번이 아닙니다'; nameEl.style.color = 'var(--danger)'; return; }
            const me = C.myStudentInfo();
            if (me && me.studentId === sid) { row.dataset.otState = 'bad'; nameEl.textContent = '나 자신은 초대할 수 없습니다'; nameEl.style.color = 'var(--danger)'; return; }
            nameEl.textContent = '확인 중…';
            try {
              const found = await C.getUserByStudentId(sid);
              if (!found) { row.dataset.otState = 'bad'; nameEl.textContent = '등록된 계정이 없습니다'; nameEl.style.color = 'var(--danger)'; return; }
              const other = Array.from(rows.querySelectorAll('[data-ot-row]')).filter((r) => r !== row && r.dataset.otUid === found.uid);
              if (other.length) { row.dataset.otState = 'bad'; nameEl.textContent = '이미 추가한 학번입니다'; nameEl.style.color = 'var(--danger)'; return; }
              row.dataset.otState = 'ok';
              row.dataset.otLastSid = sid;
              row.dataset.otUid = found.uid;
              row.dataset.otNameValue = (found.profile && found.profile.name) || '';
              nameEl.textContent = `✓ ${(found.profile && found.profile.name) || '학생'}`;
              nameEl.style.color = 'var(--ok)';
            } catch (e) {
              row.dataset.otState = 'bad';
              nameEl.textContent = '확인하지 못했습니다';
              nameEl.style.color = 'var(--danger)';
            }
          };
          row.__lookup = lookup;
          input.addEventListener('blur', lookup);
          input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); lookup(); } });
          row.querySelector('[data-ot-del]').onclick = () => {
            if (rows.querySelectorAll('[data-ot-row]').length <= 1) return;
            row.remove();
          };
        };
        box.querySelector('#otAddRow').onclick = addRow;
        addRow();
        addRow();
      },
    });
  }

  async function renderOntalkRoom(host) {
    const id = otv.roomId;
    const me = S().user.uid;
    host.innerHTML = '<div class="skeleton" style="height:220px"></div>';
    const room = await store.db.get('/ontalk/rooms/' + id).catch(() => null);
    if (!room) {
      U.toast('채팅방을 열 수 없습니다.');
      otv.mode = 'list';
      return renderOntalkList(host);
    }
    otv.room = room;
    const members = room.members || {};
    const names = room.names || {};
    const isMember = !!members[me];
    const myInvite = (room.invites || {})[me];
    const st = (room.state && room.state.status) || 'pending';

    const memberPills = Object.keys(members).map((uid) => {
      const label = names[uid] || (uid === me ? ((S().profile && S().profile.name) || '나') : uid.slice(0, 6));
      return `<span class="badge ${members[uid] === 'owner' ? 'badge-accent' : ''}" style="padding:6px 11px">${U.esc(label)}${members[uid] === 'owner' ? ' · 개설자' : ''}</span>`;
    }).join('');

    const head = `
      <div class="row" style="gap:8px;align-items:center;flex-wrap:wrap">
        <button class="btn btn-sm btn-ghost" type="button" id="otBack">← 목록</button>
        <span class="badge ${st === 'active' ? 'badge-green' : st === 'pending' ? 'badge-accent' : 'badge-danger'}" id="otStatusBadge">${U.esc(C.ontalk.STATUS_LABEL[st] || st)}</span>
        <span class="spacer"></span>
        ${isMember && st === 'active' ? '<button class="btn btn-sm btn-ghost" type="button" id="otRename">✏️ 이름 변경</button>' : ''}
        ${isMember ? '<button class="btn btn-sm btn-ghost" type="button" id="otLeave">나가기</button>' : ''}
      </div>
      <div class="card">
        <div class="row-between" style="gap:10px;flex-wrap:wrap">
          <h2 style="font-size:19px" id="otRoomName">${U.esc(room.name || '채팅방')}</h2>
          <span class="muted small">참여자 ${Object.keys(members).length}명</span>
        </div>
        <div class="pill-row" style="margin-top:10px;gap:6px" id="otMembers">${memberPills || '<span class="muted small">아직 참여자가 없습니다.</span>'}</div>
        <p class="small ontalk-reason" style="margin-top:10px" id="otBanner"></p>
      </div>`;

    if (!isMember) {
      host.innerHTML = head + `
        <div class="card">
          ${myInvite && myInvite.status === 'pending' ? `
            <div class="card-title">초대를 받았습니다</div>
            <p class="muted small" style="margin-top:8px">수락하면 이 채팅방의 참여자가 됩니다. (관리자 승인 전에는 대화할 수 없습니다)</p>
            <div class="row" style="gap:8px;margin-top:14px">
              <button class="btn btn-primary" type="button" id="otAccept">수락</button>
              <button class="btn btn-ghost" type="button" id="otDecline">거절</button>
            </div>` : `<div class="empty"><span class="big">🔒</span>이 채팅방의 참여자가 아닙니다.</div>`}
        </div>`;
      $('#otBack').onclick = () => { otv.mode = 'list'; renderOntalk(); };
      const accept = $('#otAccept');
      if (accept) accept.onclick = async () => {
        accept.disabled = true;
        try { await C.ontalk.acceptInvite(id); U.toast('초대를 수락했습니다.', 'ok'); renderOntalk(); }
        catch (e) { accept.disabled = false; U.toast(SOP.friendlyError(e)); }
      };
      const decline = $('#otDecline');
      if (decline) decline.onclick = async () => {
        decline.disabled = true;
        try { await C.ontalk.declineInvite(id); U.toast('초대를 거절했습니다.', 'ok'); otv.mode = 'list'; renderOntalk(); }
        catch (e) { decline.disabled = false; U.toast(SOP.friendlyError(e)); }
      };
      return;
    }

    host.innerHTML = head + `
      <div class="chat-shell ontalk-shell">
        <div class="chat-head">
          <span class="dot dot-live"></span>
          <strong style="font-size:14px" id="otChatTitle">${U.esc(room.name || '채팅방')}</strong>
          <span class="muted small" id="otChatMeta"></span>
          <span class="spacer"></span>
          <span class="badge" id="otSendState">확인 중</span>
        </div>
        <div class="chat-log" id="otLog" aria-live="polite"></div>
        <form class="chat-form" id="otForm">
          <input class="input" id="otInput" maxlength="500" placeholder="메시지를 입력하세요" autocomplete="off" />
          <button class="btn btn-primary" type="submit" id="otSendBtn">보내기</button>
        </form>
      </div>`;

    $('#otBack').onclick = () => { otv.mode = 'list'; renderOntalk(); };
    const renameBtn = $('#otRename');
    if (renameBtn) renameBtn.onclick = () => {
      U.modal({
        title: '채팅방 이름 변경',
        body: `<div class="form-grid"><div class="field"><label>새 이름 (참여자 누구나 바꿀 수 있습니다)</label>
          <input class="input" id="otNewName" maxlength="40" value="${U.escAttr(room.name || '')}" /></div>
          <p class="form-error" id="otRenameErr"></p></div>`,
        actions: [
          { label: '취소', className: 'btn-ghost' },
          { label: '저장', className: 'btn-primary', close: false, onClick: async (box, close) => {
            try {
              await C.ontalk.renameRoom(id, box.querySelector('#otNewName').value);
              close(); U.toast('이름을 바꿨습니다.', 'ok'); renderOntalk();
            } catch (e) { box.querySelector('#otRenameErr').textContent = SOP.friendlyError(e); return false; }
          } },
        ],
      });
    };
    const leaveBtn = $('#otLeave');
    if (leaveBtn) leaveBtn.onclick = async () => {
      const ok = await U.confirmDialog({
        title: '채팅방에서 나갈까요?',
        message: '나가면 대화 목록에서 사라지고 새 메시지를 받을 수 없습니다.',
        confirmText: '나가기', danger: true,
      });
      if (!ok) return;
      try { await C.ontalk.leaveRoom(id); U.toast('채팅방에서 나왔습니다.', 'ok'); otv.mode = 'list'; renderOntalk(); }
      catch (e) { U.toast(SOP.friendlyError(e)); }
    };

    updateOntalkRoomState();
    if (!otv.timer) otv.timer = setInterval(updateOntalkRoomState, 30000);

    const list = await store.db.getQuery('/ontalk/messages/' + id, { orderByChild: 'at', limitToLast: 200 }).catch(() => []);
    renderOntalkMessages(list || []);
    const unsubMsgs = store.db.watchQuery('/ontalk/messages/' + id, { orderByChild: 'at', limitToLast: 200 }, (rows) => {
      renderOntalkMessages(rows || []);
    });
    otv.unsubs.push(unsubMsgs);
    const unsubRoom = store.db.watch('/ontalk/rooms/' + id, (fresh) => {
      if (!fresh) return;
      otv.room = fresh;
      const nameEl = $('#otRoomName');
      if (nameEl) nameEl.textContent = fresh.name || '채팅방';
      const chatTitle = $('#otChatTitle');
      if (chatTitle) chatTitle.textContent = fresh.name || '채팅방';
      updateOntalkRoomState();
    });
    otv.unsubs.push(unsubRoom);

    $('#otForm').onsubmit = async (e) => {
      e.preventDefault();
      const input = $('#otInput');
      const text = input.value.trim();
      if (!text) return;
      const why = C.ontalk.blockReason(otv.room, Date.now());
      if (why) { U.toast(why); return; }
      input.value = '';
      try {
        await C.ontalk.sendMessage(id, text);
        scrollOntalkBottom();
      } catch (err) {
        U.toast(SOP.friendlyError(err));
        input.value = text;
      }
    };
    $('#otInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        const form = $('#otForm');
        if (form) form.requestSubmit();
      }
    });
  }

  function updateOntalkRoomState() {
    const room = otv.room;
    if (!room) return;
    const st = (room.state && room.state.status) || 'pending';
    const badge = $('#otStatusBadge');
    if (badge) {
      badge.textContent = C.ontalk.STATUS_LABEL[st] || st;
      badge.className = 'badge ' + (st === 'active' ? 'badge-green' : st === 'pending' ? 'badge-accent' : 'badge-danger');
    }
    const banner = $('#otBanner');
    const why = C.ontalk.blockReason(room, Date.now());
    if (banner) {
      banner.textContent = why || '';
      banner.hidden = !why;
      banner.style.color = why ? 'var(--danger)' : '';
    }
    const sendState = $('#otSendState');
    if (sendState) {
      sendState.textContent = why ? '보낼 수 없음' : '실시간';
      sendState.className = 'badge ' + (why ? 'badge-danger' : 'badge-green');
    }
    const input = $('#otInput');
    const btn = $('#otSendBtn');
    if (input) input.disabled = !!why;
    if (btn) btn.disabled = !!why;
    const meta = $('#otChatMeta');
    if (meta) {
      const hours = C.ontalk.chatHours(Date.now());
      meta.textContent = hours.enabled ? `채팅 가능 ${hours.label}` : '채팅 가능 시간 제한 없음';
    }
  }

  function renderOntalkMessages(rows) {
    const log = $('#otLog');
    if (!log) return;
    const me = S().user.uid;
    const msgs = (rows || []).filter((m) => m && m.at);
    if (!msgs.length) {
      log.innerHTML = '<div class="system-msg">아직 대화가 없습니다. 첫 메시지를 남겨 보세요.</div>';
      return;
    }
    const nearBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 140;
    log.innerHTML = msgs.map((m) => {
      const mine = m.uid === me;
      const who = (otv.room && otv.room.names && otv.room.names[m.uid]) || m.name || '학생';
      if (m.deleted) {
        return `<div class="msg ${mine ? 'mine' : ''} is-deleted"><div class="bubble-wrap"><div class="bubble">${U.esc(deletedMsgText(m))}</div></div></div>`;
      }
      return `<div class="msg ${mine ? 'mine' : ''}">
        ${mine ? '' : C.avatarHtml(who, m.role)}
        <div class="bubble-wrap">
          ${mine ? '' : `<div class="who">${U.esc(who)}</div>`}
          <div class="bubble">${U.esc(m.text || '')}</div>
          <div class="time">${U.esc(U.fmtTime(m.at))}</div>
        </div>
      </div>`;
    }).join('');
    if (nearBottom || !log.dataset.scrolled) {
      log.dataset.scrolled = '1';
      scrollOntalkBottom();
    }
  }

  function scrollOntalkBottom() {
    const log = $('#otLog');
    if (log) log.scrollTop = log.scrollHeight;
  }

  /* ══ profile menu / student id request ═══════════════════════════════ */
  function openProfileMenu() {
    const p = S().profile || {};
    const info = C.myStudentInfo();
    U.modal({
      title: '내 정보',
      body: `<div class="row" style="gap:12px;margin-bottom:14px">
          ${C.avatarHtml(p.name, S().role)}
          <div class="grow"><strong>${U.esc(p.name || '학생')}</strong>
            <div class="muted small">${U.esc(p.email || '')}</div></div>
          ${C.roleBadge(S().role)}
        </div>
        <div class="list" style="gap:8px">
          <div class="list-item" style="padding:11px 13px"><div class="grow"><div class="muted small">학번</div><strong>${U.esc(info ? info.fullLabel : '미등록')}</strong></div>
            <button class="btn btn-sm btn-ghost" type="button" id="pmSid">변경 요청</button></div>
          <div class="list-item" style="padding:11px 13px"><div class="grow"><div class="muted small">오늘 이용 시간</div><strong>${U.esc(U.fmtDuration(S().screen.seconds))}${Number(S().screen.limitMin) ? ` / ${S().screen.limitMin}분` : ''}</strong></div></div>
        </div>`,
      actions: [
        ...(C.isStaff() ? [{ label: '관리자 콘솔', className: 'btn-primary', close: false, onClick: () => { location.href = 'admin/'; } }] : []),
        { label: '로그아웃', className: 'btn-ghost', onClick: () => store.auth.signOut() },
        { label: '닫기', className: 'btn-ghost' },
      ],
      onMount: (box) => {
        box.querySelector('#pmSid').onclick = () => { box.parentElement.remove(); openStudentIdRequest(); };
      },
    });
  }

  function openProfileSetup() {
    if (document.querySelector('.modal-backdrop')) return;
    U.modal({
      title: '학번 등록',
      body: `<p class="muted small" style="margin-bottom:12px">시간표·스케줄·쪽지를 받으려면 학번이 필요합니다.</p>
        <div class="form-grid">
          <div class="field"><label>이름</label><input class="input" id="setupName" maxlength="20" value="${U.esc((S().profile && S().profile.name) || '')}" /></div>
          <div class="field"><label>학번 (5자리)</label><input class="input mono" id="setupSid" maxlength="5" inputmode="numeric" placeholder="10224" /></div>
          <p class="form-error" id="setupErr"></p>
        </div>`,
      actions: [
        { label: '나중에', className: 'btn-ghost' },
        {
          label: '저장', className: 'btn-primary', close: false,
          onClick: async (box, close) => {
            const name = box.querySelector('#setupName').value.trim();
            const sid = box.querySelector('#setupSid').value.trim();
            const err = box.querySelector('#setupErr');
            const info = U.parseStudentId(sid);
            if (!name) { err.textContent = '이름을 입력해 주세요.'; return false; }
            if (!info) { err.textContent = '학번은 5자리 숫자입니다. (예: 10224)'; return false; }
            try {
              const existing = await store.db.get('/studentIds/' + info.studentId);
              if (existing && existing !== S().user.uid) { err.textContent = '이미 등록된 학번입니다.'; return false; }
              await store.db.set('/studentIds/' + info.studentId, S().user.uid);
              await store.db.update('/users/' + S().user.uid, {
                name, studentId: info.studentId, grade: info.grade, classNum: info.classNum, number: info.number,
              });
              S().profile = Object.assign({}, S().profile, { name, studentId: info.studentId, grade: info.grade, classNum: info.classNum, number: info.number });
              close(); U.toast('학번을 등록했습니다.', 'ok');
              renderChrome(); refreshCurrent();
            } catch (e) { err.textContent = SOP.friendlyError(e); return false; }
          },
        },
      ],
    });
  }

  function openStudentIdRequest() {
    const info = C.myStudentInfo();
    U.modal({
      title: '학번 변경 요청',
      body: `<p class="muted small" style="margin-bottom:12px">학번 변경은 관리자 승인 후 반영됩니다. (현재: <strong>${U.esc(info ? info.studentId : '미등록')}</strong>)</p>
        <div class="form-grid">
          <div class="field"><label>새 학번 (5자리)</label><input class="input mono" id="reqSid" maxlength="5" inputmode="numeric" placeholder="20224" /></div>
          <div class="field"><label>사유</label><input class="input" id="reqReason" maxlength="80" placeholder="예: 2학년 진급" /></div>
          <p class="form-error" id="reqErr"></p>
        </div>`,
      actions: [
        { label: '취소', className: 'btn-ghost' },
        {
          label: '요청하기', className: 'btn-primary', close: false,
          onClick: async (box, close) => {
            const sid = box.querySelector('#reqSid').value.trim();
            const err = box.querySelector('#reqErr');
            const parsed = U.parseStudentId(sid);
            if (!parsed) { err.textContent = '5자리 학번을 입력해 주세요. (예: 20224)'; return false; }
            if (info && parsed.studentId === info.studentId) { err.textContent = '현재 학번과 같습니다.'; return false; }
            try {
              const existing = await store.db.get('/studentIds/' + parsed.studentId);
              if (existing && existing !== S().user.uid) { err.textContent = '이미 사용 중인 학번입니다.'; return false; }
              const pending = await store.db.get('/studentIdRequests/' + S().user.uid);
              if (pending && pending.status === 'pending') { err.textContent = '이미 검토 중인 요청이 있습니다.'; return false; }
              await store.db.set('/studentIdRequests/' + S().user.uid, {
                currentId: info ? info.studentId : '',
                requestedId: parsed.studentId,
                name: (S().profile && S().profile.name) || '',
                reason: box.querySelector('#reqReason').value.trim(),
                status: 'pending', kind: 'manual',
                createdAt: Date.now(), uid: S().user.uid,
              });
              close(); U.toast('학번 변경을 요청했습니다. 관리자 승인을 기다려 주세요.', 'ok');
            } catch (e) { err.textContent = SOP.friendlyError(e); return false; }
          },
        },
      ],
    });
  }

  function maybeAnnualReset() {
    const annual = C.settings().annualStudentIdReset || {};
    if (!annual.active) return;
    const p = S().profile || {};
    if (p.annualResetYear === annual.year) return;
    const key = 'sop.annual.' + S().user.uid + '.' + annual.year;
    try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, '1'); } catch (e) {}
    openStudentIdRequest();
  }

  /* ══ misc ════════════════════════════════════════════════════════════ */
  function emptyBox(icon, text) {
    return `<div class="empty"><span class="big">${icon}</span>${U.esc(text)}</div>`;
  }

  function bindGlobalUi() {
    const ttBtn = $('#ttRefreshBtn');
    if (ttBtn) ttBtn.addEventListener('click', () => onTimetableRefresh(ttBtn));
    $$('#weekToggle [data-week]').forEach((btn) => {
      btn.addEventListener('click', () => {
        $$('#weekToggle [data-week]').forEach((b) => b.classList.toggle('active', b === btn));
        renderTimetable();
      });
    });
    // delegated goto (static buttons)
    document.addEventListener('click', (e) => {
      const g = e.target.closest('[data-goto]');
      if (g) switchTab(g.dataset.goto);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && document.activeElement && document.activeElement.id === 'chatInput') {
        e.preventDefault();
        $('#chatForm').requestSubmit();
      }
    });
  }
})();

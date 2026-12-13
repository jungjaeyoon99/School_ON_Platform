/* ==========================================================================
   중계 온(ON) — core.js
   Session, roles, settings, tabs, moderation, access log, screen time
   ========================================================================== */
(function (global) {
  'use strict';

  const SOP = (global.SOP = global.SOP || {});
  const U = SOP.util;
  const cfg = SOP.config;

  const TABS = [
    { key: 'home', label: '홈', icon: '🏠', desc: '오늘의 알림과 시간표' },
    { key: 'notices', label: '공지사항', icon: '📢', desc: '학교·학생회 공지' },
    { key: 'timetable', label: '시간표', icon: '🗓️', desc: '우리 반 주간 시간표' },
    { key: 'schedule', label: '스케줄', icon: '📌', desc: '반별 일정 공유' },
    { key: 'info', label: '정보 공유', icon: '💡', desc: '공부 팁 보드' },
    { key: 'mentor', label: '문제 풀이', icon: '🧩', desc: '멘토&멘티 문제 풀이' },
    { key: 'chat', label: '채팅', icon: '💬', desc: '전학년 채팅방' },
    { key: 'ontalk', label: 'ON톡', icon: '🗨️', desc: '승인제 메신저' },
    { key: 'suggest', label: '건의함', icon: '📮', desc: '학생회에게 건의' },
    { key: 'reels', label: '릴스', icon: '🎬', desc: '릴스 공유' },
    { key: 'admin', label: '관리자', icon: '🛡️', desc: '관리 콘솔', staffOnly: true },
  ];

  const state = {
    store: null,
    user: null,
    profile: null,
    role: 'user',
    settings: null,
    ip: 'unknown',
    ready: false,
    tabAccess: null,        // /settings/adminTabAccess (관리자 콘솔 탭 접근 · 실시간)
    tabAccessUnsub: null,
    screen: { seconds: 0, limitMin: 0, extraMin: 0, label: '', timer: null, locked: false },
    approval: { unsub: null },
  };

  function isObj(v) { return v && typeof v === 'object' && !Array.isArray(v); }
  function deepMerge(base, extra) {
    const out = Array.isArray(base) ? base.slice() : Object.assign({}, base);
    if (!isObj(extra)) return out;
    Object.keys(extra).forEach((k) => {
      if (isObj(extra[k]) && isObj(out[k])) out[k] = deepMerge(out[k], extra[k]);
      else out[k] = extra[k];
    });
    return out;
  }
  /* ── signup approval ─────────────────────────────────────────────────── */
  /* 프로필에 status 가 없는 기존 계정은 모두 승인된 계정으로 본다(하위 호환). */
  function profileStatus(profile) {
    const s = profile && profile.status;
    return s === 'pending' || s === 'rejected' ? s : 'approved';
  }
  function myStatus() { return profileStatus(state.profile); }
  function isActiveAccount() { return !state.user || myStatus() === 'approved'; }

  /* 승인 권한: admin 은 항상, subadmin·studentcouncil 은 관리자가 켠 토글에서만. */
  function approvalToggles() {
    const sa = settings().signupApproval || {};
    return isObj(sa.roles) ? sa.roles : {};
  }
  function canApproveSignups(roleArg) {
    const role = roleArg || state.role;
    if (role === 'admin') return true;
    if (role === 'subadmin' || role === 'studentcouncil') return approvalToggles()[role] === true;
    return false;
  }
  function pendingUsers(users) {
    return Object.keys(users || {})
      .map((uid) => ({ uid, ...(users[uid] || {}) }))
      .filter((u) => u.status === 'pending')
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  }

  /* 승인 대기 명단 — /signupPending (부관리자·학생회도 읽을 수 있는 최소 정보만).
     admin 은 /users 목록도 읽을 수 있으므로 /users 목록을 기준으로 삼는다.
     2026-12-12 수정: (1) 학번이 아직 없는 대기 계정도 목록에 넣는다(예전에는 빠져서
     "대기 계정이 조회되지 않는다"로 보였다) (2) /signupPending 에만 남은 유령 행
     (이미 승인·거절됐거나 지워진 계정)은 버린다 (3) /users 읽기가 실패해도 명단은 살린다. */
  async function loadSignupQueue() {
    let queue = {};
    try { queue = (await state.store.db.get('/signupPending')) || {}; }
    catch (e) { queue = {}; }
    const rows = Object.keys(queue).map((uid) => ({ uid, ...(queue[uid] || {}) }))
      .filter((u) => u && (u.status || 'pending') === 'pending')
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    if (state.role === 'admin') {
      try {
        const users = (await state.store.db.get('/users')) || {};
        const pending = pendingUsers(users).map((u) => ({
          uid: u.uid,
          name: u.name || '학생',
          studentId: u.studentId || '',
          email: u.email || '',
          createdAt: u.createdAt || 0,
          status: 'pending',
          noStudentId: !u.studentId,
          fromUsers: true,
        }));
        /* 다음부터 다른 역할도 볼 수 있게, 학번이 있는 대기 계정은 명단에도 채워 둔다. */
        pending.forEach((u) => {
          if (!u.studentId) return;
          const rec = {
            name: u.name, studentId: u.studentId, email: u.email || '',
            createdAt: u.createdAt || Date.now(), status: 'pending', uid: u.uid,
          };
          if (!rows.some((r) => r.uid === u.uid)) state.store.db.set('/signupPending/' + u.uid, rec).catch(() => {});
        });
        /* 유령 행 정리 — 명단에는 있는데 /users 기준 대기 목록에 없는 행
           (이미 승인·거절됐거나 지워진 계정)은 지운다. 숫자 배지가 남지 않게. */
        const live = {};
        pending.forEach((u) => { live[u.uid] = true; });
        rows.forEach((r) => {
          if (!live[r.uid]) state.store.db.remove('/signupPending/' + r.uid).catch(() => {});
        });
        return pending.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      } catch (e) {
        /* /users 를 못 읽어도 명단은 그대로 보여 준다 (화면이 비지 않게). */
        return rows;
      }
    }
    return rows;
  }

  /* 자동 승인: 켜 두면 새로 가입하는 학생이 승인 없이 바로 들어온다.
     값이 없거나 읽지 못하면 꺼진 것으로 본다(안전한 기본값). */
  function autoApproveOn() {
    const sa = settings().signupApproval || {};
    return sa.autoApprove === true;
  }
  async function readAutoApproveFlag(ms) {
    try {
      const value = await withTimeout(state.store.db.get('/settings/signupApproval/autoApprove'), ms || 4000);
      return value === true;
    } catch (e) {
      return false;
    }
  }
  async function setAutoApprove(on) {
    if (!state.user) throw new Error('로그인이 필요합니다.');
    if (state.role !== 'admin') throw new Error('자동 승인은 관리자만 바꿀 수 있습니다.');
    await state.store.db.set('/settings/signupApproval/autoApprove', on === true);
    await loadSettings();
    return state.settings;
  }

  /* ── 감사 기록(운영 기록) ──────────────────────────────────────────────
     /moderation 은 관리자 전용이다. 규칙은 목록을 필터링할 수 없으므로,
     관리자가 아닌 사람의 기록은 /moderationStaff 에 같은 모양으로 한 번 더 남긴다.
     (부관리자는 토글이 켜졌을 때 /moderationStaff 만 읽을 수 있어
      관리자의 활동 기록은 구조적으로 보이지 않는다) */
  async function pushAudit(type, path, detail) {
    if (!isStaff() || !state.user) return;
    const rec = {
      type, path, by: state.user.uid, byRole: state.role, at: Date.now(), detail: detail || null,
    };
    try { await state.store.db.push('/moderation', rec); } catch (e) { return; }
    if (state.role !== 'admin') {
      try { await state.store.db.push('/moderationStaff', rec); } catch (e) { /* 사본 실패는 동작을 막지 않는다 */ }
    }
  }

  /* 승인·거절·대기 상태 바꾸기.
     - pending → approved / rejected : 승인 권한이 있는 사람(admin, 토글이 켜진 부관리자·학생회)
     - rejected → approved, approved → rejected, approved/rejected → pending
       : **admin 전용** 상태 전환 (2026-12-12 「승인↔거절↔대기」 요청)
     규칙도 같은 경계를 강제한다(직원은 pending 에서만, admin 만 되돌린다).
     낮은 역할이 부르면 화면에서 먼저 막고, 규칙이 최종 거부한다. */
  async function setSignupStatus(uid, status, extra) {
    if (!state.user) throw new Error('로그인이 필요합니다.');
    if (!canApproveSignups()) throw new Error('회원가입 승인 권한이 없습니다.');
    if (!uid) throw new Error('대상 계정이 없습니다.');
    if (status !== 'approved' && status !== 'rejected' && status !== 'pending') throw new Error('잘못된 상태입니다.');
    let current = null;
    try { current = await state.store.db.get('/users/' + uid + '/status'); } catch (e) { current = null; }
    const from = current || 'pending';
    const adminOnly = status === 'pending' || from === 'rejected' || from === 'approved';
    if (adminOnly && state.role !== 'admin') {
      throw new Error('승인·거절된 계정의 상태를 되돌리는 것은 관리자만 할 수 있습니다.');
    }
    const now = Date.now();
    const patch = Object.assign({
      status,
      statusUpdatedAt: now,
      statusBy: state.user.uid,
      statusByRole: state.role,
    }, status === 'approved' ? { approvedAt: now, approvedBy: state.user.uid, approvedByRole: state.role } : {},
       extra || {});
    /* 대기로 되돌리면 거절 사유는 지운다(지난 승인 기록은 남겨 둔다 — 규칙이 삭제를 막지 않는 필드만). */
    if (status === 'pending') patch.rejectReason = null;
    await state.store.db.update('/users/' + uid, patch);
    if (status === 'pending') {
      /* 다시 대기로 돌아간 계정은 승인 명단(/signupPending)에도 다시 올린다.
         학번 5자리가 있는 계정만 (명단 규칙이 학번을 요구한다). */
      try {
        const p = (await state.store.db.get('/users/' + uid)) || {};
        const sid = String(p.studentId || '');
        if (/^[0-9]{5}$/.test(sid)) {
          await state.store.db.set('/signupPending/' + uid, {
            name: p.name || '학생', studentId: sid, email: p.email || '',
            createdAt: Number(p.createdAt) > 0 ? Number(p.createdAt) : now,
            status: 'pending', uid,
          });
        }
      } catch (e) { console.warn('signup queue re-add failed', e); }
    } else {
      /* 대기 명단에서도 뺀다 (다른 역할이 목록을 볼 때 이미 처리된 신청이 남지 않게). */
      try { await state.store.db.remove('/signupPending/' + uid); } catch (e) { /* 무시 */ }
    }
    const auditType = status === 'approved' ? 'signupApprove' : (status === 'rejected' ? 'signupReject' : 'signupPending');
    await pushAudit(auditType, 'users/' + uid,
      { status, from, reason: (extra && extra.rejectReason) || '' });
    return patch;
  }

  /* 대기 중 전원 승인 — 관리자 전용. 개별 승인과 같은 경로(setSignupStatus)를 그대로 쓴다.
     쓰기 직전에 현재 상태를 다시 읽어, 그 사이 거절된 계정을 승인하지 않는다. */
  async function approveAllPendingUsers(opts) {
    const o = opts || {};
    if (!state.user) throw new Error('로그인이 필요합니다.');
    if (state.role !== 'admin') throw new Error('전체 승인은 관리자만 할 수 있습니다.');
    const users = await state.store.db.get('/users');
    const targets = pendingUsers(users);
    const result = { total: targets.length, approved: 0, failed: [], skipped: [] };
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      if (o.isCancelled && o.isCancelled()) break;
      if (o.onProgress) o.onProgress(i, targets.length, t);
      let live = null;
      try { live = await state.store.db.get('/users/' + t.uid + '/status'); } catch (e) { live = t.status; }
      if (live !== 'pending') {
        result.skipped.push({ uid: t.uid, name: t.name || '', status: live || 'unknown' });
      } else {
        try {
          await setSignupStatus(t.uid, 'approved');
          result.approved += 1;
        } catch (e) {
          result.failed.push({ uid: t.uid, name: t.name || '', reason: SOP.friendlyError(e) });
        }
      }
      if (o.onProgress) o.onProgress(i + 1, targets.length, t);
    }
    /* 전체 승인 기록 — /settings/signupApproval 은 관리자만 쓸 수 있어,
       같은 배치를 부관리자가 그대로 보내면 이 경로에서 막힌다. */
    if (result.total > 0) {
      try {
        await state.store.db.set('/settings/signupApproval/lastBulkApprove', {
          at: Date.now(), by: state.user.uid, count: result.approved,
          failed: result.failed.length, skipped: result.skipped.length,
        });
      } catch (e) { /* 기록 실패가 승인 자체를 되돌리지 않는다 */ }
    }
    return result;
  }

  function mergeSettings(remote) {
    return deepMerge(JSON.parse(JSON.stringify(cfg.defaultSettings)), remote || {});
  }

  /* DB reads can hang when the database URL/rules are wrong — never leave the
     sign-in flow waiting forever. */
  function withTimeout(promise, ms, label) {
    const wait = Number(ms || 12000);
    return Promise.race([
      promise,
      new Promise((_, reject) => setTimeout(() => {
        const err = new Error(label || '데이터베이스 응답이 없습니다. 연결과 규칙을 확인해 주세요.');
        err.code = 'timeout';
        reject(err);
      }, wait)),
    ]);
  }

  /* ── settings access ─────────────────────────────────────────────────── */
  function settings() { return state.settings || (state.settings = mergeSettings(null)); }
  function tabConf(key) { return (settings().tabs || {})[key] || { enabled: true }; }
  function featureEnabled(key, feature) {
    const conf = tabConf(key);
    if (!conf || conf.enabled === false) return false;
    if (conf.features && conf.features[feature] === false) return false;
    const blocks = (state.profile && state.profile.blocks) || {};
    return blocks[key + '_' + feature] !== true;
  }
  function tabEnabled(key) {
    const tab = TABS.find((t) => t.key === key);
    if (!tab) return false;
    if (tab.staffOnly && !isStaff()) return false;
    const conf = tabConf(key);
    if (conf.enabled === false) return false;
    const blocks = (state.profile && state.profile.blocks) || {};
    if (blocks[key] === true) return false;
    return true;
  }
  function visibleTabs() {
    return TABS.filter((t) => tabEnabled(t.key) || (t.staffOnly && isStaff()));
  }

  /* ── 관리자 콘솔 탭 접근 (/settings/adminTabAccess) ────────────────────
     관리자가 탭마다 subadmin·studentcouncil 의 접근을 켜고 끈다. admin 은 항상 허용.
     값이 없으면 호출한 쪽(admin.js)이 역할 기본값을 쓴다 → null 을 돌려준다. */
  const ADMIN_TAB_ROLES = ['subadmin', 'studentcouncil'];
  function adminTabAccessMap() {
    const live = state.tabAccess;
    if (isObj(live)) return live;
    const fromSettings = settings().adminTabAccess;
    return isObj(fromSettings) ? fromSettings : {};
  }
  function adminTabAccessValue(tabKey, roleArg) {
    const role = roleArg || state.role;
    if (!tabKey) return null;
    if (role === 'admin') return true;
    if (ADMIN_TAB_ROLES.indexOf(role) < 0) return false;
    const entry = adminTabAccessMap()[tabKey];
    const value = isObj(entry) ? entry[role] : undefined;
    return typeof value === 'boolean' ? value : null;
  }
  /* 권한 하나를 본다 — 2026-12-12부터 부관리자·학생회의 모든 권한은 **기본 꺼짐**이다.
     /settings/adminTabAccess/{키}/{역할} === true 일 때만 허용하고, admin 은 언제나 허용한다.
     승인·답변·ON톡 승인·운영 기록처럼 기존 설정 노드를 쓰는 권한은 그 노드를 그대로 본다. */
  function capOn(key, roleArg) {
    const role = roleArg || state.role;
    if (role === 'admin') return true;
    if (role !== 'subadmin' && role !== 'studentcouncil') return false;
    if (key === 'approvals_status') return canApproveSignups(role);
    if (key === 'suggestions_reply') return canReplySuggestions(role);
    if (key === 'ontalk_approve') return ontalkRole(role);
    if (key === 'audit') return canViewModeration(role);
    return adminTabAccessValue(key, role) === true;
  }
  /* 학생회에게 열 수 없는 권한 (표시용 · 규칙의 TAB_SUBADMIN_ONLY 와 같은 목록) */
  const CAP_SUBADMIN_ONLY = ['notices_delete', 'suggestions_delete', 'studentids_index', 'access_ban',
    'access_timeout', 'ontalk_suspend', 'ontalk_restrict', 'audit', 'schedule_moderate',
    'info_moderate', 'chat_moderate', 'reels_moderate', 'timetable_edit'];
  function capRoleAllowed(key, role) {
    if (role === 'admin' || role === 'subadmin') return true;
    if (role !== 'studentcouncil') return false;
    return CAP_SUBADMIN_ONLY.indexOf(key) < 0;
  }

  function watchAdminTabAccess(cb) {
    if (!state.store) return () => {};
    if (typeof state.tabAccessUnsub === 'function') {
      try { state.tabAccessUnsub(); } catch (e) { /* ignore */ }
    }
    const off = state.store.db.watch('/settings/adminTabAccess', (value) => {
      state.tabAccess = isObj(value) ? value : {};
      if (typeof cb === 'function') cb(state.tabAccess);
    }, (err) => {
      /* 규칙이 아직 게시되지 않았거나 읽기 권한이 없으면 기본값으로 동작한다. */
      console.warn('adminTabAccess watch failed', err);
      state.tabAccess = null;
      if (typeof cb === 'function') cb({});
    });
    state.tabAccessUnsub = off;
    return off;
  }
  async function setAdminTabAccess(tabKey, role, on) {
    if (!state.user) throw new Error('로그인이 필요합니다.');
    if (state.role !== 'admin') throw new Error('탭 접근은 관리자만 바꿀 수 있습니다.');
    if (!tabKey) throw new Error('탭을 찾을 수 없습니다.');
    if (ADMIN_TAB_ROLES.indexOf(role) < 0) throw new Error('관리자는 항상 접근할 수 있습니다.');
    await state.store.db.set('/settings/adminTabAccess/' + tabKey + '/' + role, on === true);
    const next = JSON.parse(JSON.stringify(adminTabAccessMap()));
    next[tabKey] = next[tabKey] || {};
    next[tabKey][role] = on === true;
    state.tabAccess = next;
    await pushAudit('adminTabAccess', 'settings/adminTabAccess/' + tabKey, { role, on: on === true });
    return next;
  }
  async function clearAdminTabAccess(tabKey, role) {
    if (!state.user) throw new Error('로그인이 필요합니다.');
    if (state.role !== 'admin') throw new Error('탭 접근은 관리자만 바꿀 수 있습니다.');
    if (!tabKey || ADMIN_TAB_ROLES.indexOf(role) < 0) throw new Error('잘못된 대상입니다.');
    await state.store.db.remove('/settings/adminTabAccess/' + tabKey + '/' + role);
    const next = JSON.parse(JSON.stringify(adminTabAccessMap()));
    if (next[tabKey]) { delete next[tabKey][role]; if (!Object.keys(next[tabKey]).length) delete next[tabKey]; }
    state.tabAccess = next;
    await pushAudit('adminTabAccess', 'settings/adminTabAccess/' + tabKey, { role, reset: true });
    return next;
  }

  /* ── 시간표 스냅숏 · 동기화 (/timetable, /settings/timetableApi) ───────
     Render 가 컴시간에서 가져와 RTDB `/timetable` 에 써 둔 스냅숏을 학생·관리자 화면이 읽는다.
     화면은 Render 를 기다리지 않고, 필요할 때만(오래됨 · 매일 기준 시각 지남 · 직접 누름)
     `/api/timetable/sync` 를 한 번 부른다. 쿨다운은 서버와 화면이 같은 값을 본다. */
  const TT_DAY_KEYS = ['월', '화', '수', '목', '금'];
  const TT_DAY_NAMES = ['월요일', '화요일', '수요일', '목요일', '금요일'];
  const TT_HHMM = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
  const ttState = { snapshot: null, at: 0, syncing: false, lastTriggerAt: 0 };

  function timetableCfg() {
    const raw = settings().timetableApi || {};
    function num(value, low, high, fallback) {
      const n = Number(value);
      if (!isFinite(n)) return fallback;
      return Math.min(high, Math.max(low, Math.trunc(n)));
    }
    const hhmm = typeof raw.dailyRefreshTime === 'string' && TT_HHMM.test(raw.dailyRefreshTime)
      ? raw.dailyRefreshTime : '07:30';
    return {
      manualCooldownMin: num(raw.manualCooldownMin, 1, 1440, 3),
      autoMaxAgeMin: num(raw.autoMaxAgeMin, 1, 10080, 120),
      dailyRefreshTime: hhmm,
    };
  }

  /* 한국 시간(UTC+9, DST 없음) 기준 오늘의 "매일 갱신 시각" — epoch ms */
  function kstDailyBoundaryMs(nowMs) {
    const shifted = new Date((nowMs == null ? Date.now() : nowMs) + 9 * 3600 * 1000);
    const parts = timetableCfg().dailyRefreshTime.split(':').map(Number);
    const kstMidnightUtc = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) - 9 * 3600 * 1000;
    return kstMidnightUtc + (parts[0] * 60 + parts[1]) * 60000;
  }

  async function loadTimetableSnapshot(opts) {
    const force = !!(opts && opts.force);
    if (!force && ttState.snapshot && Date.now() - ttState.at < 15000) return ttState.snapshot;
    if (!state.store) return null;
    const snapshot = await state.store.db.get('/timetable');
    ttState.snapshot = snapshot && typeof snapshot === 'object' ? snapshot : null;
    ttState.at = Date.now();
    return ttState.snapshot;
  }

  function watchTimetable(cb) {
    if (!state.store) return () => {};
    return state.store.db.watch('/timetable', (value) => {
      ttState.snapshot = value && typeof value === 'object' ? value : null;
      ttState.at = Date.now();
      if (typeof cb === 'function') cb(ttState.snapshot);
    }, (err) => { console.warn('timetable watch failed', err); });
  }

  /* 스냅숏 → 화면이 쓰는 형태 [{day, periods:[{period, lesson, teacher}]}] (없으면 null) */
  function classSchedule(snapshot, week, grade, classNum) {
    const weeks = snapshot && snapshot.weeks;
    const bucket = weeks && weeks[String(week)];
    const classes = bucket && bucket.classes;
    const cls = classes && classes[`${grade}-${classNum}`];
    if (!cls || !cls.periods) return null;
    return TT_DAY_KEYS.map((key, index) => {
      const byPeriod = cls.periods[key] || {};
      const periods = Object.keys(byPeriod)
        .map((k) => Number(k))
        .filter((n) => isFinite(n) && n > 0)
        .sort((a, b) => a - b)
        .map((p) => {
          const cell = byPeriod[String(p)] || {};
          return { period: p, lesson: cell.lesson || null, teacher: cell.teacher || '' };
        })
        .filter((p) => p.lesson);
      return { day: TT_DAY_NAMES[index], periods };
    });
  }

  function classHomeroom(snapshot, week, grade, classNum) {
    const bucket = snapshot && snapshot.weeks && snapshot.weeks[String(week)];
    const cls = bucket && bucket.classes && bucket.classes[`${grade}-${classNum}`];
    return (cls && cls.homeroom) || '';
  }

  function timetableUpdatedAt(snapshot) {
    const value = snapshot && snapshot.updatedAt;
    return typeof value === 'number' && value > 0 ? value : 0;
  }

  function timetableCooldown(nowMs) {
    const now = nowMs == null ? Date.now() : nowMs;
    const updatedAt = timetableUpdatedAt(ttState.snapshot);
    const total = timetableCfg().manualCooldownMin * 60000;
    if (!updatedAt) return { blocked: false, remainingSec: 0, updatedAt: 0 };
    const elapsed = now - updatedAt;
    return {
      blocked: elapsed < total,
      remainingSec: Math.ceil(Math.max(0, total - Math.max(0, elapsed)) / 1000),
      updatedAt,
    };
  }

  /* 자동 동기화가 필요한 이유 — 없으면 null */
  function timetableStaleReason(snapshot, nowMs) {
    const now = nowMs == null ? Date.now() : nowMs;
    const cfgT = timetableCfg();
    const updatedAt = timetableUpdatedAt(snapshot);
    if (!updatedAt) return 'empty';
    if (now - updatedAt >= cfgT.autoMaxAgeMin * 60000) return 'max-age';
    const boundary = kstDailyBoundaryMs(now);
    if (now >= boundary && updatedAt < boundary) return 'daily';
    return null;
  }

  function formatWait(sec) {
    const s = Math.max(1, Math.round(Number(sec) || 0));
    if (s < 60) return `${s}초`;
    const m = Math.floor(s / 60);
    const rest = s % 60;
    return rest ? `${m}분 ${rest}초` : `${m}분`;
  }

  async function requestTimetableSync(opts) {
    if (!SOP.config.timetableApiUrl) return { ok: false, reason: 'no-api' };
    const cd = timetableCooldown();
    if (cd.blocked) return { ok: true, skipped: true, remainingSec: cd.remainingSec, reason: 'cooldown' };
    if (ttState.syncing) return { ok: true, skipped: true, busy: true, reason: 'busy' };
    ttState.syncing = true;
    ttState.lastTriggerAt = Date.now();
    try {
      const res = await fetch(SOP.config.timetableApiUrl + '/api/timetable/sync', {
        method: 'POST', headers: { Accept: 'application/json' },
      });
      let data = {};
      try { data = await res.json(); } catch (e) { data = {}; }
      if (!res.ok) return { ok: false, reason: 'http-' + res.status, detail: data.detail || '' };
      if (data.updated) { ttState.at = 0; }
      return {
        ok: true,
        updated: !!data.updated,
        skipped: !!data.skipped_cooldown,
        busy: !!data.busy,
        remainingSec: data.remainingSec || 0,
        updatedAt: data.updatedAt || 0,
      };
    } catch (e) {
      return { ok: false, reason: 'network' };
    } finally {
      ttState.syncing = false;
    }
  }

  /* 화면 열 때 조용히 한 번 — 오래됐거나 오늘 기준 시각을 지났으면 RTDB 를 새로 채운다.
     1분 안에 또 부르지 않고, 한 번에 한 요청만 나간다(탭 하나가 계속 부르지 않게). */
  async function maybeAutoTimetableSync() {
    if (!SOP.config.timetableApiUrl || !state.user) return null;
    if (Date.now() - ttState.lastTriggerAt < 60000) return null;
    let snapshot = null;
    try { snapshot = await loadTimetableSnapshot({ force: true }); } catch (e) { return null; }
    if (!timetableStaleReason(snapshot)) return null;
    if (timetableCooldown().blocked) return null;
    const result = await requestTimetableSync({ manual: false });
    if (result && result.updated) {
      try { await loadTimetableSnapshot({ force: true }); } catch (e) { /* 다음 렌더에서 다시 */ }
    }
    return result;
  }

  /* ── roles ───────────────────────────────────────────────────────────── */
  function rank(role) { return U.roleRank(role); }
  function isStaff() { return rank(state.role) >= 1; }
  function isAdmin() { return state.role === 'admin'; }
  function canModerateAuthor(authorRole) { return isStaff() && (state.role === 'admin' || rank(state.role) > rank(authorRole || 'user')); }
  /* 글 종류별 운영(삭제·복구) 권한 — 2026-12-12부터 기본 꺼짐. 자기 글은 언제나 가능. */
  const MODERATE_CAP = {
    notices: 'notices_delete', suggestions: 'suggestions_delete', schedules: 'schedule_moderate',
    infoPosts: 'info_moderate', chat: 'chat_moderate', reels: 'reels_moderate',
  };
  function canModeratePath(path, authorRole, authorUid) {
    if (!state.user) return false;
    if (authorUid && authorUid === state.user.uid) return true;
    if (!canModerateAuthor(authorRole)) return false;
    const kind = String(path || '').replace(/^\//, '').split('/')[0];
    const cap = MODERATE_CAP[kind];
    if (!cap) return state.role === 'admin';
    return capOn(cap);
  }
  /* ── 전교·전학년 스케줄 관리 (관리자 콘솔 「스케줄 관리」) ──────────────
     admin 은 언제나, subadmin·studentcouncil 은 「권한 관리 → 스케줄 관리(schedules)」 를
     켰을 때만 전 학급(1-1 … 3-12)과 전교(all) 일정을 읽고 쓴다. 기본은 꺼짐.
     규칙(database.rules.json)의 /schedules 도 같은 키(schedules)를 본다. */
  const SCHEDULE_ALL_KEY = 'all';
  const SCHEDULE_GRADES = [1, 2, 3];
  const SCHEDULE_CLASSES = Array.from({ length: 12 }, (_, i) => i + 1);
  function canManageSchedules(roleArg) {
    const role = roleArg || state.role;
    if (role === 'admin') return true;
    return capOn('schedules', role) === true;
  }
  function isSchoolWideKey(classKey) { return String(classKey || '') === SCHEDULE_ALL_KEY; }
  function scheduleClassKeys() {
    const out = [SCHEDULE_ALL_KEY];
    SCHEDULE_GRADES.forEach((g) => SCHEDULE_CLASSES.forEach((c) => out.push(g + '-' + c)));
    return out;
  }
  function scheduleScopeLabel(classKey) {
    if (isSchoolWideKey(classKey)) return '전교';
    const m = /^(\d)-([0-9]{1,2})$/.exec(String(classKey || ''));
    return m ? `${m[1]}학년 ${m[2]}반` : String(classKey || '');
  }
  function canActOn(targetRole, action) {
    if (!isStaff()) return false;
    if ((targetRole || 'user') === 'admin') return false;   // admin 계정에는 어떤 제한도 걸 수 없다
    if (rank(state.role) <= rank(targetRole || 'user')) return false;
    if (action === 'ban' || action === 'ipBan') return state.role === 'admin' || state.role === 'subadmin';
    if (action === 'unban') return true;
    return true;
  }
  function roleBadge(role) {
    const label = U.roleLabel(role);
    const cls = role === 'admin' ? 'badge-accent' : role === 'subadmin' ? 'badge-lav' : role === 'studentcouncil' ? 'badge-green' : '';
    return `<span class="badge ${cls}">${U.esc(label)}</span>`;
  }
  function avatarHtml(name, role) {
    return `<span class="avatar role-${U.esc(role || 'user')}">${U.esc(U.initials(name))}</span>`;
  }

  /* ── student id ──────────────────────────────────────────────────────── */
  function myStudentInfo() {
    const p = state.profile || {};
    if (p.studentId && /^\d{5}$/.test(p.studentId)) return U.parseStudentId(p.studentId);
    return null;
  }

  /* ── data helpers ────────────────────────────────────────────────────── */
  async function getRole(uid) {
    if (!uid) return 'user';
    try {
      const r = await state.store.db.get('/roles/' + uid);
      return r || 'user';
    } catch (e) {
      /* 2026-12-12 — /roles 목록은 admin 만 읽는다. 다른 사람의 역할을 못 읽으면
         'user' 로 낮춰 잡지 않고 null 을 돌려준다 (화면은 "알 수 없음"으로 처리). */
      return null;
    }
  }
  async function getProfile(uid) {
    if (!uid) return null;
    return state.store.db.get('/users/' + uid);
  }
  async function getUserByStudentId(studentId) {
    const uid = await state.store.db.get('/studentIds/' + studentId);
    if (!uid) return null;
    const profile = await getProfile(uid);
    return profile ? { uid, profile } : null;
  }

  async function loadSettings() {
    let remote = null;
    try { remote = await state.store.db.get('/settings'); } catch (e) { console.warn('settings load failed', e); }
    state.settings = mergeSettings(remote);
    return state.settings;
  }

  /* ── session ─────────────────────────────────────────────────────────── */
  /* roles/{uid} === 'admin' 인 계정은 승인 절차 없이 스스로 승인된 상태로 둔다.
     관리자가 콘솔에서 역할을 먼저 주고 가입하는 경우에도 대기 화면에 걸리지 않게,
     세션을 읽을 때마다(로그인·새로고침) 빠진 승인 흔적을 채운다. */
  function adminSelfApprovalPatch(uid) {
    const now = Date.now();
    return {
      status: 'approved',
      statusUpdatedAt: now,
      statusBy: uid,
      statusByRole: 'admin',
      approvedAt: now,
      approvedBy: uid,
      approvedByRole: 'admin',
    };
  }
  async function ensureAdminApproval(uid) {
    if (!uid || state.role !== 'admin') return false;
    if (profileStatus(state.profile) === 'approved') return false;
    const patch = adminSelfApprovalPatch(uid);
    await withTimeout(state.store.db.update('/users/' + uid, patch), 10000, '관리자 승인 상태를 저장하지 못했습니다. Firebase 보안 규칙을 확인해 주세요.');
    state.profile = Object.assign({}, state.profile || {}, patch);
    return true;
  }

  /* ⚡ 자동 승인 자가 복구 (2026-12-12).
     자동 승인이 켜져 있는데도 대기(pending)로 남은 본인 계정을 로그인 때 한 번 승인 상태로 올린다.
     - 가입 중 경합으로 pending 이 먼저 쓰였거나
     - 자동 승인 규칙이 게시되기 전에 가입해 대기로 남은 계정
     이 스스로 풀린다. 거절(rejected)된 계정은 건드리지 않는다. */
  async function ensureAutoApproval(uid) {
    if (!uid || !state.user || state.user.uid !== uid) return false;
    if (state.role === 'admin') return false;
    if (profileStatus(state.profile) !== 'pending') return false;
    let on = false;
    try { on = await readAutoApproveFlag(4000); } catch (e) { on = false; }
    if (!on) return false;
    const now = Date.now();
    const patch = {
      status: 'approved', statusUpdatedAt: now,
      approvedAt: now, approvedBy: uid, approvedByRole: 'auto', autoApproved: true,
    };
    await withTimeout(state.store.db.update('/users/' + uid, patch), 10000,
      '자동 승인 상태를 저장하지 못했습니다. Firebase 보안 규칙을 확인해 주세요.');
    state.profile = Object.assign({}, state.profile || {}, patch);
    /* 대기 명단(있으면)에서도 뺀다 — 실패해도 로그인은 그대로 진행한다. */
    try { await state.store.db.remove('/signupPending/' + uid); } catch (e) { /* 무시 */ }
    return true;
  }

  async function loadSession(user) {
    state.user = user;
    const [profile, role] = await Promise.all([
      withTimeout(getProfile(user.uid), 12000, '계정 정보를 불러오지 못했습니다. Firebase 보안 규칙을 게시했는지 확인해 주세요.'),
      withTimeout(getRole(user.uid), 12000),
    ]);
    state.profile = profile;
    state.role = role;
    /* 승인 상태 보정은 로그인을 막지 않는다 — 실패하면 기존 흐름(대기 화면) 그대로. */
    try { await ensureAdminApproval(user.uid); } catch (e) { console.warn('admin self-approval failed', e); }
    await loadSettings();
    state.ready = true;
    return state;
  }

  async function ensureProfile(user, fallback) {
    if (state.profile) return state.profile;
    const f = fallback || {};
    const email = (user && user.email) || '';
    const base = {
      name: f.name || email.split('@')[0] || '학생',
      email,
      createdAt: Date.now(),
      status: 'pending',
      statusUpdatedAt: Date.now(),
    };
    if (f.studentId && /^[0-9]{5}$/.test(f.studentId)) {
      base.studentId = f.studentId;
      base.grade = f.grade || 0;
      base.classNum = f.classNum || 0;
      base.number = f.number || 0;
    }
    await withTimeout(state.store.db.set('/users/' + user.uid, base), 12000, '프로필을 저장하지 못했습니다. Firebase 보안 규칙을 확인해 주세요.');
    state.profile = base;
    /* 승인 대기 명단(/signupPending) — 부관리자·학생회는 /users 목록을 읽을 수 없어,
       대기 중인 가입만 따로 모아 둔다. 실패해도 가입을 막지 않는다. */
    if (base.status === 'pending' && base.studentId) {
      try {
        await state.store.db.set('/signupPending/' + user.uid, {
          name: base.name, studentId: base.studentId, email: base.email || '',
          createdAt: base.createdAt, status: 'pending', uid: user.uid,
        });
      } catch (e) { console.warn('signup queue write failed', e); }
    }
    return base;
  }

  /* ── guard: bans, timeouts, class/grade restrictions ─────────────────── */
  async function guard() {
    if (!state.user) return null;
    if (isAdmin()) return null;
    const now = Date.now();
    const uid = state.user.uid;
    const info = myStudentInfo();
    const safeGet = (path) => withTimeout(state.store.db.get(path), 8000).catch(() => null);
    try {
      const [banUid, banIp, restrictions] = await Promise.all([
        safeGet('/bans/uid/' + uid),
        state.ip && state.ip !== 'unknown' ? safeGet('/ipBlocks/' + ipKey(state.ip)) : null,
        safeGet('/restrictions'),
      ]);
      const until = (b) => (b ? (b.until || 0) : 0);
      const activeBan = (b) => b && (until(b) === 0 || until(b) > now);
      if (activeBan(banUid)) {
        return { type: 'ban', byRole: banUid.byRole, reason: banUid.reason || '', until: until(banUid) };
      }
      if (activeBan(banIp)) {
        return { type: 'ipBan', byRole: banIp.byRole, reason: banIp.reason || '', until: until(banIp) };
      }
      const timeoutUntil = (state.profile && state.profile.timeoutUntil) || 0;
      if (timeoutUntil > now) {
        return { type: 'timeout', until: timeoutUntil, reason: (state.profile && state.profile.timeoutReason) || '' };
      }
      if (restrictions) {
        if (info && restrictions.classes && restrictions.classes[info.classKey]) {
          return { type: 'class', reason: restrictions.classes[info.classKey].reason || '', until: 0 };
        }
        if (info && restrictions.grades && restrictions.grades[String(info.grade)]) {
          return { type: 'grade', reason: restrictions.grades[String(info.grade)].reason || '', until: 0 };
        }
      }
    } catch (e) { console.warn('guard check failed', e); }
    return null;
  }

  /* ── access logging ──────────────────────────────────────────────────── */
  async function fetchIp() {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 2500);
      const res = await fetch('https://api.ipify.org?format=json', { signal: ctrl.signal, cache: 'no-store' });
      clearTimeout(t);
      const data = await res.json();
      state.ip = (data && data.ip) || 'unknown';
    } catch (e) { state.ip = 'unknown'; }
    return state.ip;
  }
  function ipKey(ip) { return String(ip || 'unknown').replace(/[.#$/\[\]]/g, '_'); }

  async function logAccess(path) {
    if (!state.user) return;
    const dayKey = 'sop.access.' + state.user.uid + '.' + path + '.' + new Date().getHours();
    try { if (sessionStorage.getItem(dayKey)) return; sessionStorage.setItem(dayKey, '1'); } catch (e) {}
    const info = myStudentInfo();
    try {
      await state.store.db.push('/access', {
        uid: state.user.uid,
        studentId: info ? info.studentId : (state.profile && state.profile.studentId) || '',
        ip: state.ip || 'unknown',
        at: Date.now(),
        path,
      });
    } catch (e) { console.warn('access log failed', e); }
  }

  /* ── screen time ─────────────────────────────────────────────────────── */
  function effectiveLimit() {
    const st = settings().screenTime || {};
    const today = U.todayKey();
    let limit = Number(st.dailyLimitMin || 0);
    let label = '하루 이용 한도';
    (st.schedules || []).forEach((s) => {
      if (!s) return;
      const from = s.from || '0000-00-00';
      const to = s.to || '9999-99-99';
      if (today >= from && today <= to && s.limitMin != null && s.limitMin !== '') {
        limit = Number(s.limitMin);
        label = s.label || '기간 한도';
      }
    });
    return { limit, label };
  }

  const screenTime = {
    _timer: null,
    _lastWrite: 0,
    async start(onLimit) {
      if (!state.user || isStaff()) return;
      const st = settings().screenTime || {};
      const today = U.todayKey();
      const path = '/screenTime/' + state.user.uid + '/' + today;
      let rec = null;
      try { rec = await state.store.db.get(path); } catch (e) {}
      const lim = effectiveLimit();
      state.screen.seconds = (rec && rec.seconds) || 0;
      state.screen.extraMin = (rec && rec.extraMin) || 0;
      state.screen.limitMin = lim.limit;
      state.screen.label = lim.label;
      state.screen.onLimit = onLimit;
      const tick = () => {
        if (document.hidden) return;
        state.screen.seconds += 10;
        this.check();
      };
      if (this._timer) clearInterval(this._timer);
      this._timer = setInterval(tick, 10000);
      const flush = () => this.flush();
      document.addEventListener('visibilitychange', flush);
      window.addEventListener('beforeunload', flush);
      setTimeout(() => this.flush(), 4000);
      this.check();
    },
    stop() {
      if (this._timer) { clearInterval(this._timer); this._timer = null; }
    },
    async flush(force) {
      // 로그아웃 뒤에 남은 타이머가 남의 세션으로 쓰지 않도록 현재 세션도 확인한다.
      if (!state.user || isStaff() || !state.store.auth.currentUser()) return;
      const path = '/screenTime/' + state.user.uid + '/' + U.todayKey();
      const now = Date.now();
      if (!force && now - this._lastWrite < 3000) return;
      this._lastWrite = now;
      try {
        await state.store.db.update(path, {
          seconds: state.screen.seconds,
          extraMin: state.screen.extraMin,
          lastAt: now,
        });
      } catch (e) { /* ignore */ }
    },
    limitSeconds() {
      return (Number(state.screen.limitMin || 0) + Number(state.screen.extraMin || 0)) * 60;
    },
    check() {
      const lim = Number(state.screen.limitMin || 0);
      if (!lim) { state.screen.locked = false; if (state.screen.onLimit) state.screen.onLimit(false); return; }
      const over = state.screen.seconds >= this.limitSeconds();
      if (over !== state.screen.locked) {
        state.screen.locked = over;
        if (state.screen.onLimit) state.screen.onLimit(over);
      }
    },
    async addMinutes(minutes) {
      const st = settings().screenTime || {};
      const step = Number(minutes || st.extensionStepMin || 10);
      const max = Number(st.maxExtensionMin || 0);
      const next = Number(state.screen.extraMin || 0) + step;
      if (max && next > max) { U.toast(`자발적 추가는 최대 ${max}분까지 가능합니다.`); return false; }
      state.screen.extraMin = next;
      await this.flush(true);
      this.check();
      U.toast(`${step}분을 추가했습니다.`);
      return true;
    },
    remainingLabel() {
      const lim = this.limitSeconds();
      if (!lim) return '제한 없음';
      const left = Math.max(0, lim - state.screen.seconds);
      return U.fmtDuration(left);
    },
  };

  /* ── moderation ──────────────────────────────────────────────────────── */
  const mod = {
    /* 관리자 콘솔 「스케줄 관리」 전용 — 전 학급·전교 일정 소프트 삭제/복구.
       학생 포털의 mod.softDelete(자기 글·자기 반 운영)와 달리, 권한 관리에서 켜진
       스케줄 관리자(canManageSchedules)는 다른 반·다른 사람 글도 내리고 되살린다. */
    async softDeleteSchedule(path, record) {
      if (!state.user) throw new Error('로그인이 필요합니다.');
      if (!canManageSchedules()) throw new Error('스케줄 관리 권한이 없습니다.');
      if (!new RegExp('^/schedules/[^/]+/[^/]+$').test(String(path || ''))) throw new Error('잘못된 경로입니다.');
      await state.store.db.update(path, {
        deleted: true,
        deletedBy: state.user.uid,
        deletedByRole: state.role,
        deletedAt: Date.now(),
      });
      await this.audit('softDelete', path, record);
    },
    async restoreSchedule(path, record) {
      if (!state.user) throw new Error('로그인이 필요합니다.');
      if (!canManageSchedules()) throw new Error('스케줄 관리 권한이 없습니다.');
      if (!new RegExp('^/schedules/[^/]+/[^/]+$').test(String(path || ''))) throw new Error('잘못된 경로입니다.');
      await state.store.db.update(path, {
        deleted: false,
        restoredBy: state.user.uid,
        restoredByRole: state.role,
        restoredAt: Date.now(),
      });
      await this.audit('restore', path, record);
    },
    async softDelete(path, record) {
      if (!state.user) throw new Error('로그인이 필요합니다.');
      const authorRole = (record && record.authorRole) || (record && record.role) || 'user';
      if (!canModeratePath(path, authorRole, record && (record.authorUid || record.uid))) throw new Error('이 글을 삭제할 권한이 없습니다.');
      await state.store.db.update(path, {
        deleted: true,
        deletedBy: state.user.uid,
        deletedByRole: state.role,
        deletedAt: Date.now(),
      });
      await this.audit('softDelete', path, record);
    },
    async restore(path, record) {
      if (!isStaff()) throw new Error('권한이 없습니다.');
      const authorRole = (record && record.authorRole) || (record && record.role) || 'user';
      if (!canModeratePath(path, authorRole, record && (record.authorUid || record.uid))) throw new Error('상위 권한의 글은 복구할 수 없습니다.');
      await state.store.db.update(path, {
        deleted: false,
        restoredBy: state.user.uid,
        restoredByRole: state.role,
        restoredAt: Date.now(),
      });
      await this.audit('restore', path, record);
    },
    async timeout(uid, minutes, reason, targetRole) {
      if ((targetRole || 'user') === 'admin') throw new Error('관리자 계정에는 시간 제한을 걸 수 없습니다.');
      if (!canActOn(targetRole || 'user', 'timeout')) throw new Error('이 사용자를 제한할 권한이 없습니다.');
      if (uid === state.user.uid) throw new Error('자기 자신은 제한할 수 없습니다.');
      const until = Date.now() + Math.max(1, Number(minutes || 10)) * 60000;
      await state.store.db.update('/users/' + uid, { timeoutUntil: until, timeoutReason: reason || '', timeoutBy: state.role });
      await this.audit('timeout', '/users/' + uid, { minutes, reason, targetRole });
      return until;
    },
    async banUid(uid, minutes, reason, targetRole) {
      if ((targetRole || 'user') === 'admin') throw new Error('관리자 계정은 차단할 수 없습니다.');
      if (!canActOn(targetRole || 'user', 'ban')) throw new Error('이 사용자를 차단할 권한이 없습니다.');
      if (uid === state.user.uid) throw new Error('자기 자신은 차단할 수 없습니다.');
      const until = Number(minutes) > 0 ? Date.now() + Number(minutes) * 60000 : 0;
      await state.store.db.set('/bans/uid/' + uid, {
        until, reason: reason || '', by: state.user.uid, byRole: state.role, at: Date.now(),
      });
      await this.audit('banUid', '/bans/uid/' + uid, { minutes, reason, targetRole });
    },
    async banIp(ip, minutes, reason) {
      if (!canActOn('user', 'ipBan')) throw new Error('IP 차단은 관리자·부관리자만 가능합니다.');
      const until = Number(minutes) > 0 ? Date.now() + Number(minutes) * 60000 : 0;
      const key = ipKey(ip);
      await state.store.db.set('/ipBlocks/' + key, { until, reason: reason || '', at: Date.now() });
      await state.store.db.set('/bans/ip/' + key, {
        ip, until, reason: reason || '', by: state.user.uid, byRole: state.role, at: Date.now(),
      });
      await this.audit('banIp', '/bans/ip/' + ipKey(ip), { minutes, reason });
    },
    async unbanUid(uid, record) {
      if (!isStaff()) throw new Error('권한이 없습니다.');
      const bannedByRole = (record && record.byRole) || 'user';
      if (state.role !== 'admin' && rank(state.role) <= rank(bannedByRole)) {
        throw new Error('상위 권한이 차단한 사용자는 해제할 수 없습니다.');
      }
      await state.store.db.remove('/bans/uid/' + uid);
      await this.audit('unbanUid', '/bans/uid/' + uid, {});
    },
    async unbanIp(ip, record) {
      if (state.role !== 'admin' && rank(state.role) <= rank((record && record.byRole) || 'user')) {
        throw new Error('상위 권한이 차단한 IP는 해제할 수 없습니다.');
      }
      await state.store.db.remove('/bans/ip/' + ipKey(ip));
      await state.store.db.remove('/ipBlocks/' + ipKey(ip)).catch(() => {});
      await this.audit('unbanIp', '/bans/ip/' + ipKey(ip), {});
    },
    async clearTimeout(uid) {
      if (!isStaff()) throw new Error('권한이 없습니다.');
      const targetRole = await getRole(uid);
      if (rank(state.role) <= rank(targetRole)) throw new Error('상위 권한 사용자의 제한은 해제할 수 없습니다.');
      await state.store.db.update('/users/' + uid, { timeoutUntil: 0, timeoutReason: '' });
      await this.audit('clearTimeout', '/users/' + uid, {});
    },
    async audit(type, path, detail) {
      // auditing must never break the action
      try { await pushAudit(type, path, detail); } catch (e) { /* ignore */ }
    },
  };

  /* ── 건의함 답변 권한 · 운영 기록 열람 권한 ────────────────────────────
     둘 다 관리자가 켜고 끄는 토글이고, admin 은 항상 켜져 있다. */
  function suggestionReplyToggles() {
    const sr = settings().suggestionReply || {};
    return isObj(sr.roles) ? sr.roles : {};
  }
  function canReplySuggestions(roleArg) {
    const role = roleArg || state.role;
    if (role === 'admin') return true;
    if (role === 'subadmin' || role === 'studentcouncil') return suggestionReplyToggles()[role] === true;
    return false;
  }
  function moderationViewOn() {
    const mv = settings().moderationView || {};
    return mv.subadmin === true;
  }
  function canViewModeration(roleArg) {
    const role = roleArg || state.role;
    if (role === 'admin') return true;
    if (role === 'subadmin') return moderationViewOn();
    return false;   // 학생회·학생은 항상 불가
  }

  /* ── messages (쪽지) ─────────────────────────────────────────────────── */
  function messageTargetsMe(msg) {
    if (!msg || !msg.to || !state.user) return false;
    const info = myStudentInfo();
    const t = msg.to;
    if (t.type === 'uid') return t.value === state.user.uid;
    if (t.type === 'class') return !!info && t.value === info.classKey;
    if (t.type === 'grade') return !!info && Number(t.value) === info.grade;
    if (t.type === 'all') return true;
    return false;
  }
  async function myMessages() {
    if (!state.user) return [];
    const db = state.store.db;
    // Preferred path: a per-user inbox index (도달한 쪽지만 읽을 수 있음)
    let inbox = null;
    try { inbox = await db.get('/inbox/' + state.user.uid); } catch (e) { inbox = null; }
    const ids = Object.keys(inbox || {});
    if (ids.length) {
      const list = await Promise.all(ids.map(async (id) => {
        try {
          const m = await db.get('/messages/' + id);
          return m ? { key: id, ...m } : null;
        } catch (e) { return null; }
      }));
      return list.filter(Boolean).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    }
    return [];
  }
  async function markMessageRead(key) {
    if (!state.user) return;
    await state.store.db.update('/messages/' + key + '/readBy', { [state.user.uid]: true });
  }

  /* ══ ON톡 (승인제 메신저) ══════════════════════════════════════════════
     - 방 개설에는 초대받은 사람 전원의 수락과 관리자(또는 허가된 역할) 승인이 필요하다.
     - 설정·방 데이터는 모두 /ontalk 아래에만 둔다 (기존 노드는 건드리지 않음).
     - 규칙(database.rules.json)과 같은 계산을 클라이언트에서 미리 해 화면에 사유를 보여 준다. */
  const ONTALK_MIN_INVITEES = 1;   // 개설자 본인 외에 초대해야 하는 최소 인원 — 본인 포함 2명부터 (1:1 방 허용)
  const ONTALK_MAX_INVITEES = 20;
  const ONTALK_STATUS_LABEL = {
    pending: '승인 대기', active: '운영 중', suspended: '중지됨', declined: '개설 거절', deleted: '삭제됨',
  };
  const ONTALK_DEFAULT = {
    autoApprove: false,
    roles: { subadmin: false, studentcouncil: false },
    chatHours: { enabled: false, startMin: 0, endMin: 1440 },
    lastBulkApprove: null,
  };

  function ontalkCfg() {
    if (!isObj(state.ontalk)) state.ontalk = deepMerge(JSON.parse(JSON.stringify(ONTALK_DEFAULT)), null);
    return state.ontalk;
  }
  async function loadOntalkSettings() {
    let remote = null;
    try { remote = await state.store.db.get('/ontalk/settings'); } catch (e) { remote = null; }
    state.ontalk = deepMerge(JSON.parse(JSON.stringify(ONTALK_DEFAULT)), remote || {});
    return state.ontalk;
  }
  function ontalkRole(role) {
    const roles = ontalkCfg().roles || {};
    return roles[role] === true;
  }
  /* 개설 허가: 관리자 / (부관리자·학생회는 관리자가 토글을 켰을 때만) */
  function canApproveRooms(roleArg) {
    const role = roleArg || state.role;
    if (role === 'admin') return true;
    if (role === 'subadmin' || role === 'studentcouncil') return ontalkRole(role);
    return false;
  }
  /* 중지·해제: 관리자, (부관리자 토글 켜짐). 삭제는 관리자만. */
  function canSuspendRooms() {
    if (state.role === 'admin') return true;
    if (state.role !== 'subadmin') return false;
    /* 「관리자 권한 관리」에서 중지·해제를 끄면 화면에서도 막는다(규칙도 같은 키를 본다). */
    return adminTabAccessValue('ontalk_suspend', 'subadmin') === true;
  }
  function canDeleteRooms() { return state.role === 'admin'; }

  function pad2(n) { return String(n).padStart(2, '0'); }
  function minutesLabel(min) {
    const m = Number(min);
    if (!Number.isFinite(m) || m < 0) return '00:00';
    if (m >= 1440) return '24:00';
    return `${pad2(Math.floor(m / 60))}:${pad2(Math.floor(m % 60))}`;
  }
  function labelToMinutes(text) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(text || '').trim());
    if (!m) return null;
    const h = Number(m[1]); const mi = Number(m[2]);
    if (h === 24 && mi === 0) return 1440;
    if (h > 23 || mi > 59) return null;
    return h * 60 + mi;
  }
  /* 지금이 채팅 가능 시간인지 — 규칙과 같은 식 (KST, 자정을 넘는 창 지원) */
  function ontalkMinutes(ts) {
    const t = Number(ts || Date.now());
    return Math.floor(((t + 32400000) / 60000) % 1440);
  }
  function chatHoursState(now) {
    const h = ontalkCfg().chatHours || {};
    const startMin = Number(h.startMin);
    const endMin = Number(h.endMin);
    const label = `${minutesLabel(startMin)}–${minutesLabel(endMin)}`;
    if (h.enabled !== true) return { open: true, enabled: false, startMin, endMin, label };
    if (!Number.isFinite(startMin) || !Number.isFinite(endMin)) return { open: true, enabled: true, startMin, endMin, label };
    if (startMin === endMin) return { open: true, enabled: true, startMin, endMin, label };  // 같은 시각 = 24시간
    const m = ontalkMinutes(now);
    const open = startMin < endMin ? (m >= startMin && m < endMin) : (m >= startMin || m < endMin);
    return { open, enabled: true, startMin, endMin, label };
  }
  /* 방에서 지금 메시지를 보낼 수 없는 이유 (없으면 null) */
  function roomBlockReason(room, now) {
    if (!room) return '채팅방을 찾을 수 없습니다.';
    const st = (room.state && room.state.status) || 'pending';
    const reason = (room.state && room.state.reason) || '';
    if (st === 'suspended') return `관리자에 의해 중지되었습니다${reason ? ': ' + reason : ''}`;
    if (st === 'deleted') return `관리자에 의해 삭제되었습니다${reason ? ': ' + reason : ''}`;
    if (st === 'declined') return `개설이 거절되었습니다${reason ? ': ' + reason : ''}`;
    if (st === 'pending') return '아직 개설이 완료되지 않았습니다. (초대 수락·관리자 승인 대기)';
    const until = Number((room.timeout && room.timeout.until) || 0);
    if (until > Number(now || Date.now())) {
      const why = (room.timeout && room.timeout.reason) || '';
      return `이 채팅방은 ${U.fmtDateTime(until)}까지 타임아웃 상태입니다${why ? ' (' + why + ')' : ''}`;
    }
    const hours = chatHoursState(now);
    if (!hours.open) return `지금은 채팅 가능 시간이 아닙니다 (${hours.label})`;
    return null;
  }
  /* 내 UID/IP 이용 제한 — 없으면 null. 읽지 못하면 제한 없음으로 본다(안전한 기본값). */
  async function myRoomRestriction() {
    if (!state.user) return null;
    const safe = (p) => state.store.db.get(p).catch(() => null);
    const byUid = await safe('/ontalk/restrictions/uids/' + state.user.uid);
    if (byUid && byUid.reason) return { kind: 'uid', reason: byUid.reason };
    if (state.ip && state.ip !== 'unknown') {
      const byIp = await safe('/ontalk/restrictions/ips/' + ipKey(state.ip));
      if (byIp && byIp.reason) return { kind: 'ip', reason: byIp.reason };
    }
    return null;
  }

  async function ontalkAudit(type, path, detail) {
    await pushAudit(type, path, detail);   // 규칙상 감사 기록은 운영진만 쓸 수 있다
  }

  /* ── ON톡 쓰기 동작 (학생 포털·관리자 콘솔 공용) ─────────────────────── */
  const ontalk = {
    MIN_INVITEES: ONTALK_MIN_INVITEES,
    MAX_INVITEES: ONTALK_MAX_INVITEES,
    STATUS_LABEL: ONTALK_STATUS_LABEL,
    settings: ontalkCfg,
    loadSettings: loadOntalkSettings,
    roleOn: ontalkRole,
    canApprove: canApproveRooms,
    canSuspend: canSuspendRooms,
    canDelete: canDeleteRooms,
    chatHours: chatHoursState,
    blockReason: roomBlockReason,
    myRestriction: myRoomRestriction,
    minutesLabel,
    labelToMinutes,

    async createRoom(opts) {
      if (!state.user) throw new Error('로그인이 필요합니다.');
      const o = opts || {};
      const invitees = (o.invitees || []).filter((p) => p && p.uid);
      if (invitees.length < ONTALK_MIN_INVITEES) {
        throw new Error(`상대를 ${ONTALK_MIN_INVITEES}명 이상 초대해 주세요. (본인 포함 ${ONTALK_MIN_INVITEES + 1}명 이상)`);
      }
      if (invitees.length > ONTALK_MAX_INVITEES) throw new Error(`한 번에 ${ONTALK_MAX_INVITEES}명까지 초대할 수 있습니다.`);
      const blocked = await myRoomRestriction();
      if (blocked) throw new Error(`채팅방을 만들거나 수락할 수 없습니다: ${blocked.reason}`);
      const now = Date.now();
      const name = String(o.name || '').trim().slice(0, 40) || '새 채팅방';
      const invites = {};
      const names = { [state.user.uid]: (state.profile && state.profile.name) || '학생' };
      invitees.forEach((p) => {
        invites[p.uid] = { status: 'pending', at: now, byStudentId: p.studentId };
        if (p.name) names[p.uid] = String(p.name).slice(0, 40);
      });
      const record = {
        name,
        createdBy: state.user.uid,
        createdByName: (state.profile && state.profile.name) || '학생',
        createdByRole: state.role,
        createdAt: now,
        createdIpKey: ipKey(state.ip),
        state: { status: 'pending', reason: '개설 신청', at: now, by: state.user.uid, byRole: state.role },
        counts: { invites: invitees.length, accepted: 0 },
        members: { [state.user.uid]: 'owner' },
        invites,
        names,
      };
      if (ontalkCfg().autoApprove === true) {
        record.approval = { at: now, by: state.user.uid, byRole: 'auto' };
      }
      const roomId = await state.store.db.push('/ontalk/rooms', record);
      await state.store.db.set('/ontalk/userRooms/' + state.user.uid + '/' + roomId, true);
      const failed = [];
      for (let i = 0; i < invitees.length; i++) {
        const p = invitees[i];
        try {
          await state.store.db.set('/ontalk/invites/' + p.uid + '/' + roomId, {
            roomName: name, fromName: (state.profile && state.profile.name) || '학생', at: now,
          });
        } catch (e) { failed.push(p); }
      }
      await ontalkAudit('ontalkRoomCreate', 'ontalk/rooms/' + roomId, { name, invites: invitees.length });
      return { roomId, record, failed };
    },

    async acceptInvite(roomId) {
      if (!state.user) throw new Error('로그인이 필요합니다.');
      const uid = state.user.uid;
      const room = await state.store.db.get('/ontalk/rooms/' + roomId);
      if (!room) throw new Error('채팅방을 찾을 수 없습니다.');
      const inv = (room.invites || {})[uid];
      if (!inv) throw new Error('초대 기록이 없습니다.');
      if (inv.status !== 'pending') throw new Error('이미 처리한 초대입니다.');
      const blocked = await myRoomRestriction();
      if (blocked) throw new Error(`채팅방을 만들거나 수락할 수 없습니다: ${blocked.reason}`);
      const now = Date.now();
      const counts = room.counts || {};
      const info = myStudentInfo();
      // counts 를 먼저, 초대 상태를 그 다음에 — 순차 적용·원자적 update 모두에서 규칙이 성립한다.
      await state.store.db.update('/ontalk/rooms/' + roomId, {
        counts: { invites: Number(counts.invites || 0), accepted: Number(counts.accepted || 0) + 1 },
        ['invites/' + uid]: {
          status: 'accepted', at: now,
          byStudentId: inv.byStudentId || (info ? info.studentId : ((state.profile && state.profile.studentId) || '')),
        },
      });
      await state.store.db.set('/ontalk/rooms/' + roomId + '/members/' + uid, 'member');
      if (!(room.names || {})[uid]) {
        try {
          await state.store.db.set('/ontalk/rooms/' + roomId + '/names/' + uid,
            (state.profile && state.profile.name) || '학생');
        } catch (e) { /* 이름 표시는 실패해도 수락은 유지 */ }
      }
      await state.store.db.set('/ontalk/userRooms/' + uid + '/' + roomId, true);
      try { await state.store.db.remove('/ontalk/invites/' + uid + '/' + roomId); } catch (e) {}
      return this.openIfReady(roomId);
    },

    async declineInvite(roomId) {
      if (!state.user) throw new Error('로그인이 필요합니다.');
      const uid = state.user.uid;
      const room = await state.store.db.get('/ontalk/rooms/' + roomId);
      if (!room) throw new Error('채팅방을 찾을 수 없습니다.');
      const inv = (room.invites || {})[uid];
      if (!inv || inv.status !== 'pending') throw new Error('이미 처리한 초대입니다.');
      await state.store.db.set('/ontalk/rooms/' + roomId + '/invites/' + uid, {
        status: 'declined', at: Date.now(), byStudentId: inv.byStudentId || '',
      });
      try { await state.store.db.remove('/ontalk/invites/' + uid + '/' + roomId); } catch (e) {}
      return true;
    },

    /* 승인까지 끝났고 초대가 모두 수락됐으면 방을 연다 (마지막 수락자·승인자가 호출) */
    async openIfReady(roomId) {
      const room = await state.store.db.get('/ontalk/rooms/' + roomId);
      if (!room || !room.state || room.state.status !== 'pending') return room;
      const c = room.counts || {};
      const allIn = Number(c.invites) > 0 && Number(c.accepted) === Number(c.invites);
      if (!room.approval || !allIn) return room;
      await state.store.db.set('/ontalk/rooms/' + roomId + '/state', {
        status: 'active', reason: '모든 초대 수락 · 개설 완료', at: Date.now(),
        by: state.user.uid, byRole: state.role,
      });
      return state.store.db.get('/ontalk/rooms/' + roomId);
    },

    async approveRoom(roomId) {
      if (!canApproveRooms()) throw new Error('채팅방 개설을 허가할 권한이 없습니다.');
      const now = Date.now();
      await state.store.db.set('/ontalk/rooms/' + roomId + '/approval', { at: now, by: state.user.uid, byRole: state.role });
      await ontalkAudit('ontalkRoomApprove', 'ontalk/rooms/' + roomId, {});
      return this.openIfReady(roomId);
    },

    /* 관리자 전용 강제 개설 (2026-12-12) — 초대받은 사람이 모두 수락하지 않았어도 지금 연다.
       자동 승인(autoApprove)은 그대로 '모두 수락' 을 기다린다. */
    async forceOpenRoom(roomId) {
      if (state.role !== 'admin') throw new Error('강제 개설은 관리자만 할 수 있습니다.');
      const room = await state.store.db.get('/ontalk/rooms/' + roomId);
      if (!room) throw new Error('채팅방을 찾을 수 없습니다.');
      if (!room.approval) {
        await state.store.db.set('/ontalk/rooms/' + roomId + '/approval',
          { at: Date.now(), by: state.user.uid, byRole: 'admin' });
      }
      const now = Date.now();
      await state.store.db.set('/ontalk/rooms/' + roomId + '/state', {
        status: 'active', reason: '관리자 강제 개설', at: now, by: state.user.uid, byRole: state.role,
      });
      await ontalkAudit('ontalkRoomForceOpen', 'ontalk/rooms/' + roomId, {});
      return true;
    },

    async rejectRoom(roomId, reason) {
      if (!canApproveRooms()) throw new Error('채팅방 개설을 거절할 권한이 없습니다.');
      const why = String(reason || '').trim().slice(0, 160) || '사유 없음';
      await state.store.db.set('/ontalk/rooms/' + roomId + '/state', {
        status: 'declined', reason: '개설 거절: ' + why, at: Date.now(), by: state.user.uid, byRole: state.role,
      });
      await ontalkAudit('ontalkRoomReject', 'ontalk/rooms/' + roomId, { reason: why });
      return true;
    },

    async setState(roomId, status, reason) {
      const why = String(reason || '').trim().slice(0, 190);
      if (!why) throw new Error('사유를 입력해 주세요.');
      if (status === 'deleted' && !canDeleteRooms()) throw new Error('채팅방 삭제는 관리자만 할 수 있습니다.');
      if ((status === 'suspended' || status === 'active') && !canSuspendRooms()) throw new Error('채팅방을 중지하거나 해제할 권한이 없습니다.');
      await state.store.db.set('/ontalk/rooms/' + roomId + '/state', {
        status, reason: why, at: Date.now(), by: state.user.uid, byRole: state.role,
      });
      const auditType = status === 'deleted' ? 'ontalkRoomDelete' : status === 'suspended' ? 'ontalkRoomSuspend' : 'ontalkRoomResume';
      await ontalkAudit(auditType, 'ontalk/rooms/' + roomId, { reason: why });
      return true;
    },

    async setTimeout(roomId, minutes, reason) {
      if (!canSuspendRooms()) throw new Error('채팅방 타임아웃을 설정할 권한이 없습니다.');
      const min = Math.max(0, Math.min(1440, Number(minutes) || 0));
      const why = String(reason || '').trim().slice(0, 120);
      if (min > 0 && !why) throw new Error('타임아웃 사유를 입력해 주세요.');
      const now = Date.now();
      await state.store.db.set('/ontalk/rooms/' + roomId + '/timeout', {
        until: min > 0 ? now + min * 60000 : 0, reason: min > 0 ? why : '', at: now,
        by: state.user.uid, byRole: state.role,
      });
      await ontalkAudit('ontalkRoomTimeout', 'ontalk/rooms/' + roomId, { minutes: min, reason: why });
      return true;
    },

    async renameRoom(roomId, name) {
      const clean = String(name || '').trim().slice(0, 40);
      if (!clean) throw new Error('채팅방 이름을 입력해 주세요.');
      const now = Date.now();
      await state.store.db.update('/ontalk/rooms/' + roomId, {
        name: clean, nameAt: now, nameBy: state.user.uid,
      });
      return clean;
    },

    async leaveRoom(roomId) {
      const uid = state.user.uid;
      await state.store.db.remove('/ontalk/rooms/' + roomId + '/members/' + uid);
      try { await state.store.db.remove('/ontalk/userRooms/' + uid + '/' + roomId); } catch (e) {}
      return true;
    },

    async sendMessage(roomId, text) {
      const clean = String(text || '').trim().slice(0, 500);
      if (!clean) throw new Error('메시지를 입력해 주세요.');
      const room = await state.store.db.get('/ontalk/rooms/' + roomId);
      const why = roomBlockReason(room, Date.now());
      if (why) throw new Error(why);
      const blocked = await myRoomRestriction();
      if (blocked) throw new Error(`채팅방을 만들거나 수락할 수 없습니다: ${blocked.reason}`);
      const info = myStudentInfo();
      const now = Date.now();
      await state.store.db.push('/ontalk/messages/' + roomId, {
        text: clean, uid: state.user.uid, name: (state.profile && state.profile.name) || '학생',
        role: state.role, studentId: (state.profile && state.profile.studentId) || '',
        at: now, deleted: false,
      });
      try {
        await state.store.db.update('/ontalk/rooms/' + roomId, {
          lastMessageAt: now, messageCount: Number((room && room.messageCount) || 0) + 1,
        });
      } catch (e) { /* 카운터 갱신 실패는 전송을 되돌리지 않는다 */ }
      return true;
    },

    /* 관리자 전용: 방 대화 실시간 열람 (members 가 아니어도 읽을 수 있는 것은 규칙에서 admin 뿐) */
    watchMessages(roomId, cb, limit, onErr) {
      if (!state.user) return () => {};
      return state.store.db.watchQuery('/ontalk/messages/' + roomId,
        { orderByChild: 'at', limitToLast: Number(limit) || 100 }, cb, onErr);
    },

    /* 관리자 전용: 부적절한 메시지 소프트 삭제(되돌리기 가능). 하드 삭제는 규칙에서 거부된다. */
    async softDeleteMessage(roomId, msgId, restore) {
      if (!state.user) throw new Error('로그인이 필요합니다.');
      if (state.role !== 'admin') throw new Error('ON톡 메시지 삭제는 관리자만 할 수 있습니다.');
      const now = Date.now();
      if (restore) {
        await state.store.db.update('/ontalk/messages/' + roomId + '/' + msgId, { deleted: false });
        await ontalkAudit('restore', 'ontalk/messages/' + roomId + '/' + msgId, { message: 'ON톡 메시지 복구' });
      } else {
        await state.store.db.update('/ontalk/messages/' + roomId + '/' + msgId, {
          deleted: true, deletedBy: state.user.uid, deletedByRole: state.role, deletedAt: now,
        });
        await ontalkAudit('ontalkMessageDelete', 'ontalk/messages/' + roomId + '/' + msgId, {});
      }
      return true;
    },

    /* 관리자 강제 개설 — 초대·승인 절차를 건너뛰고 바로 active */
    async forceCreate(opts) {
      if (state.role !== 'admin') throw new Error('강제 개설은 관리자만 할 수 있습니다.');
      const o = opts || {};
      const members = (o.members || []).filter(Boolean);
      if (members.length < 2) throw new Error('대화방에 넣을 사람을 2명 이상 골라 주세요.');
      const now = Date.now();
      const name = String(o.name || '').trim().slice(0, 40) || '관리자 개설방';
      const memberMap = {};
      const names = {};
      const given = o.names || {};
      members.forEach((uid) => {
        memberMap[uid] = 'member';
        if (given[uid]) names[uid] = String(given[uid]).slice(0, 40);
      });
      const record = {
        name,
        createdBy: state.user.uid,
        createdByName: (state.profile && state.profile.name) || '관리자',
        createdByRole: state.role,
        createdAt: now,
        createdIpKey: ipKey(state.ip),
        createdForce: true,
        state: { status: 'active', reason: '관리자 강제 개설', at: now, by: state.user.uid, byRole: state.role },
        counts: { invites: 0, accepted: 0 },
        members: memberMap,
        names,
      };
      const roomId = await state.store.db.push('/ontalk/rooms', record);
      const failed = [];
      for (let i = 0; i < members.length; i++) {
        try { await state.store.db.set('/ontalk/userRooms/' + members[i] + '/' + roomId, true); }
        catch (e) { failed.push(members[i]); }
      }
      await ontalkAudit('ontalkRoomForceCreate', 'ontalk/rooms/' + roomId, { name, members: members.length });
      return { roomId, failed };
    },
  };

  /* ── 건의함 답변 (운영진) ─────────────────────────────────────────────
     답변 권한은 /settings/suggestionReply/roles/{role} 토글로 정해지고(admin 항상),
     자기보다 높은 역할이 쓴 건의·답변은 건드릴 수 없다. */
  const suggest = {
    canReply: canReplySuggestions,
    replyToggles: suggestionReplyToggles,

    async reply(ownerUid, sid, text, record) {
      if (!state.user) throw new Error('로그인이 필요합니다.');
      if (!canReplySuggestions()) throw new Error('건의 답변 권한이 없습니다.');
      if (!ownerUid || !sid) throw new Error('건의를 찾을 수 없습니다.');
      const clean = String(text || '').trim().slice(0, 3000);
      if (!clean) throw new Error('답변 내용을 입력해 주세요.');
      const targetRole = (record && record.authorRole) || 'user';
      if (state.role !== 'admin' && rank(state.role) <= rank(targetRole)) {
        throw new Error('상위 권한이 작성한 건의는 답변할 수 없습니다.');
      }
      const existing = record && record.reply;
      if (existing && state.role !== 'admin' && rank(state.role) <= rank(existing.byRole || 'studentcouncil')) {
        throw new Error('상위 권한이 작성한 답변은 수정할 수 없습니다.');
      }
      const now = Date.now();
      const reply = {
        text: clean, byUid: state.user.uid, byName: (state.profile && state.profile.name) || '운영진',
        byRole: state.role, at: now,
      };
      if (existing) reply.editedAt = now;
      await state.store.db.update('/suggestions/' + ownerUid + '/' + sid, { reply, status: 'answered' });
      await pushAudit('suggestionReply', 'suggestions/' + ownerUid + '/' + sid, { role: state.role });
      return reply;
    },

    async remove(ownerUid, sid, record) {
      if (!state.user) throw new Error('로그인이 필요합니다.');
      if (!canReplySuggestions()) throw new Error('건의 관리 권한이 없습니다.');
      const targetRole = (record && record.authorRole) || 'user';
      if (state.role !== 'admin' && rank(state.role) <= rank(targetRole)) {
        throw new Error('상위 권한이 작성한 건의는 삭제할 수 없습니다.');
      }
      const path = '/suggestions/' + ownerUid + '/' + sid;
      await mod.softDelete(path, record);
      return true;
    },
  };

  /* ── boot ────────────────────────────────────────────────────────────── */
  function initStore() {
    state.store = SOP.createStore();
    return state.store;
  }

  SOP.core = {
    TABS, state, initStore, mergeSettings, settings, tabConf, tabEnabled, featureEnabled, visibleTabs,
    rank, isStaff, isAdmin, canModerateAuthor, canModeratePath, canActOn, roleBadge, avatarHtml,
    myStudentInfo, getRole, getProfile, getUserByStudentId, loadSettings, loadSession, ensureProfile,
    guard, fetchIp, ipKey, logAccess, screenTime, effectiveLimit, mod, withTimeout,
    messageTargetsMe, myMessages, markMessageRead,
    profileStatus, myStatus, isActiveAccount, approvalToggles, canApproveSignups, pendingUsers, loadSignupQueue, setSignupStatus,
    capOn, capRoleAllowed, CAP_SUBADMIN_ONLY,
    canManageSchedules, isSchoolWideKey, scheduleClassKeys, scheduleScopeLabel,
    SCHEDULE_ALL_KEY, SCHEDULE_GRADES, SCHEDULE_CLASSES,
    autoApproveOn, readAutoApproveFlag, setAutoApprove, approveAllPendingUsers, ensureAdminApproval, adminSelfApprovalPatch, ensureAutoApproval,
    adminTabAccessMap, adminTabAccessValue, watchAdminTabAccess, setAdminTabAccess, clearAdminTabAccess, ADMIN_TAB_ROLES,
    suggestionReplyToggles, canReplySuggestions, moderationViewOn, canViewModeration, pushAudit, suggest,
    ontalk, ontalkCfg, loadOntalkSettings, ONTALK_MIN_INVITEES,
    timetableCfg, kstDailyBoundaryMs, loadTimetableSnapshot, watchTimetable, classSchedule, classHomeroom,
    timetableUpdatedAt, timetableCooldown, timetableStaleReason, formatWait, requestTimetableSync,
    maybeAutoTimetableSync, TT_DAY_KEYS, TT_DAY_NAMES,
    sortBy: U.sortBy,
  };
})(window);

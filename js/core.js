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

  async function setSignupStatus(uid, status, extra) {
    if (!state.user) throw new Error('로그인이 필요합니다.');
    if (!canApproveSignups()) throw new Error('회원가입 승인 권한이 없습니다.');
    if (!uid) throw new Error('대상 계정이 없습니다.');
    if (status !== 'approved' && status !== 'rejected') throw new Error('잘못된 상태입니다.');
    const now = Date.now();
    const patch = Object.assign({
      status,
      statusUpdatedAt: now,
      statusBy: state.user.uid,
      statusByRole: state.role,
    }, status === 'approved' ? { approvedAt: now, approvedBy: state.user.uid, approvedByRole: state.role } : {},
       extra || {});
    await state.store.db.update('/users/' + uid, patch);
    try {
      await state.store.db.push('/moderation', {
        type: status === 'approved' ? 'signupApprove' : 'signupReject',
        path: 'users/' + uid, by: state.user.uid, byRole: state.role, at: now,
        detail: { status, reason: (extra && extra.rejectReason) || '' },
      });
    } catch (e) { /* 감사 기록 실패가 승인 자체를 막지 않는다 */ }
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

  /* ── roles ───────────────────────────────────────────────────────────── */
  function rank(role) { return U.roleRank(role); }
  function isStaff() { return rank(state.role) >= 1; }
  function isAdmin() { return state.role === 'admin'; }
  function canModerateAuthor(authorRole) { return isStaff() && (state.role === 'admin' || rank(state.role) > rank(authorRole || 'user')); }
  function canActOn(targetRole, action) {
    if (!isStaff()) return false;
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
    const r = await state.store.db.get('/roles/' + uid);
    return r || 'user';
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
  async function loadSession(user) {
    state.user = user;
    const [profile, role] = await Promise.all([
      withTimeout(getProfile(user.uid), 12000, '계정 정보를 불러오지 못했습니다. Firebase 보안 규칙을 게시했는지 확인해 주세요.'),
      withTimeout(getRole(user.uid), 12000),
    ]);
    state.profile = profile;
    state.role = role;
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
    async softDelete(path, record) {
      if (!state.user) throw new Error('로그인이 필요합니다.');
      const authorRole = (record && record.authorRole) || (record && record.role) || 'user';
      const isAuthor = !!(state.user && record && (record.authorUid === state.user.uid || record.uid === state.user.uid));
      if (!isAuthor && !canModerateAuthor(authorRole)) throw new Error('상위 권한의 글은 삭제할 수 없습니다.');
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
      if (!canModerateAuthor(authorRole)) throw new Error('상위 권한의 글은 복구할 수 없습니다.');
      await state.store.db.update(path, {
        deleted: false,
        restoredBy: state.user.uid,
        restoredByRole: state.role,
        restoredAt: Date.now(),
      });
      await this.audit('restore', path, record);
    },
    async timeout(uid, minutes, reason, targetRole) {
      if (!canActOn(targetRole || 'user', 'timeout')) throw new Error('이 사용자를 제한할 권한이 없습니다.');
      if (uid === state.user.uid) throw new Error('자기 자신은 제한할 수 없습니다.');
      const until = Date.now() + Math.max(1, Number(minutes || 10)) * 60000;
      await state.store.db.update('/users/' + uid, { timeoutUntil: until, timeoutReason: reason || '', timeoutBy: state.role });
      await this.audit('timeout', '/users/' + uid, { minutes, reason, targetRole });
      return until;
    },
    async banUid(uid, minutes, reason, targetRole) {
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
      try {
        await state.store.db.push('/moderation', {
          type, path, by: state.user ? state.user.uid : '', byRole: state.role,
          at: Date.now(), detail: detail || null,
        });
      } catch (e) { /* auditing must never break the action */ }
    },
  };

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

  /* ── boot ────────────────────────────────────────────────────────────── */
  function initStore() {
    state.store = SOP.createStore();
    return state.store;
  }

  SOP.core = {
    TABS, state, initStore, mergeSettings, settings, tabConf, tabEnabled, featureEnabled, visibleTabs,
    rank, isStaff, isAdmin, canModerateAuthor, canActOn, roleBadge, avatarHtml,
    myStudentInfo, getRole, getProfile, getUserByStudentId, loadSettings, loadSession, ensureProfile,
    guard, fetchIp, ipKey, logAccess, screenTime, effectiveLimit, mod, withTimeout,
    messageTargetsMe, myMessages, markMessageRead,
    profileStatus, myStatus, isActiveAccount, approvalToggles, canApproveSignups, pendingUsers, setSignupStatus,
    autoApproveOn, readAutoApproveFlag, setAutoApprove, approveAllPendingUsers,
    sortBy: U.sortBy,
  };
})(window);

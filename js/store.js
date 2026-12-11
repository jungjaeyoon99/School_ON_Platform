/* ==========================================================================
   중계 온(ON) — store.js
   A tiny data layer with two interchangeable backends:
     · firebase — Firebase Auth + Realtime Database (compat SDK)
     · demo     — in-memory / sessionStorage preview store
   The rest of the app only talks to this interface.
   ========================================================================== */
(function (global) {
  'use strict';

  const SOP = (global.SOP = global.SOP || {});
  const cfg = SOP.config;
  const DEMO_KEY = 'sop.demo.db.v2';
  const DEMO_SESSION = 'sop.demo.uid.v2';

  /* ── helpers ─────────────────────────────────────────────────────────── */
  const parts = (p) => String(p || '').split('/').filter(Boolean);
  function clone(v) { return v === undefined ? null : JSON.parse(JSON.stringify(v)); }
  function walkGet(tree, path) {
    let cur = tree;
    for (const k of parts(path)) {
      if (cur == null || typeof cur !== 'object') return null;
      cur = cur[k];
    }
    return cur === undefined ? null : cur;
  }
  function walkSet(tree, path, value) {
    const ps = parts(path);
    if (!ps.length) throw new Error('root write is not allowed');
    let cur = tree;
    for (let i = 0; i < ps.length - 1; i++) {
      if (typeof cur[ps[i]] !== 'object' || cur[ps[i]] === null) cur[ps[i]] = {};
      cur = cur[ps[i]];
    }
    const leaf = ps[ps.length - 1];
    if (value === null || value === undefined) delete cur[leaf];
    else cur[leaf] = clone(value);
  }

  /* ── demo backend ────────────────────────────────────────────────────── */
  function createDemoBackend() {
    let tree;
    try {
      const saved = sessionStorage.getItem(DEMO_KEY);
      tree = saved ? JSON.parse(saved) : SOP.demoSeed();
    } catch (e) { tree = SOP.demoSeed(); }
    if (!tree || !tree.users) tree = SOP.demoSeed();

    const accounts = [
      { uid: 'demo-admin-0001', email: 'jiwoo@demo.school', password: 'demo1234', role: 'admin', name: '한지우' },
      { uid: 'demo-sub-0002', email: 'serin@demo.school', password: 'demo1234', role: 'subadmin', name: '오세린' },
      { uid: 'demo-council-0003', email: 'dohyun@demo.school', password: 'demo1234', role: 'studentcouncil', name: '윤도현' },
      { uid: 'demo-student-0004', email: 'minseo@demo.school', password: 'demo1234', role: 'user', name: '김민서' },
    ];

    const watchers = new Set();
    let currentUid = null;
    try {
      const saved = sessionStorage.getItem(DEMO_SESSION);
      if (saved && (accounts.some((a) => a.uid === saved) || walkGet(tree, '/users/' + saved))) currentUid = saved;
    } catch (e) {}
    const authListeners = new Set();

    function persist() {
      try { sessionStorage.setItem(DEMO_KEY, JSON.stringify(tree)); } catch (e) {}
    }
    function notify(changedPath) {
      const cp = '/' + parts(changedPath).join('/');
      watchers.forEach((w) => {
        const wp = '/' + parts(w.path).join('/');
        if (cp === wp || cp.startsWith(wp + '/') || wp.startsWith(cp + '/')) {
          try { w.fire(); } catch (e) { console.error(e); }
        }
      });
    }
    function readValue(path) {
      if (path === '/' || path === '') return clone(tree);
      return clone(walkGet(tree, path));
    }
    function readQuery(path, opts) {
      const node = walkGet(tree, path) || {};
      const key = (opts && opts.orderByChild) || 'createdAt';
      const list = Object.keys(node).map((k) => ({ key: k, ...(node[k] || {}) }));
      list.sort((a, b) => (a[key] || 0) - (b[key] || 0));
      const limit = opts && opts.limitToLast ? opts.limitToLast : 0;
      return limit ? list.slice(-limit) : list;
    }

    const db = {
      get: async (path) => readValue(path),
      set: async (path, value) => { walkSet(tree, path, value); persist(); notify(path); },
      update: async (path, patch) => {
        Object.keys(patch || {}).forEach((k) => walkSet(tree, path + '/' + k, patch[k]));
        persist(); notify(path);
      },
      push: async (path, value) => {
        const key = '-M' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
        walkSet(tree, path + '/' + key, value);
        persist(); notify(path);
        return key;
      },
      remove: async (path) => { walkSet(tree, path, null); persist(); notify(path); },
      watch: (path, cb) => {
        const w = { path, fire: () => cb(readValue(path)) };
        watchers.add(w);
        setTimeout(w.fire, 0);
        return () => watchers.delete(w);
      },
      watchQuery: (path, opts, cb) => {
        const w = { path, fire: () => cb(readQuery(path, opts)) };
        watchers.add(w);
        setTimeout(w.fire, 0);
        return () => watchers.delete(w);
      },
    };

    const auth = {
      onChange(cb) {
        authListeners.add(cb);
        setTimeout(() => cb(auth.currentUser()), 0);
        return () => authListeners.delete(cb);
      },
      currentUser() {
        if (!currentUid) return null;
        const acc = accounts.find((a) => a.uid === currentUid);
        const profile = walkGet(tree, '/users/' + currentUid);
        return { uid: currentUid, email: (acc && acc.email) || (profile && profile.email) || '' };
      },
      async signIn(email, password) {
        const acc = accounts.find((a) => a.email.toLowerCase() === String(email).toLowerCase().trim());
        if (!acc) { const err = new Error('등록된 데모 계정이 아닙니다.'); err.code = 'auth/user-not-found'; throw err; }
        if (password && password !== acc.password) { const err = new Error('비밀번호가 맞지 않습니다. (데모: demo1234)'); err.code = 'auth/wrong-password'; throw err; }
        currentUid = acc.uid;
        try { sessionStorage.setItem(DEMO_SESSION, currentUid); } catch (e) {}
        authListeners.forEach((cb) => cb(auth.currentUser()));
        return auth.currentUser();
      },
      async signInAs(role) {
        const acc = accounts.find((a) => a.role === role) || accounts[3];
        currentUid = acc.uid;
        try { sessionStorage.setItem(DEMO_SESSION, currentUid); } catch (e) {}
        authListeners.forEach((cb) => cb(auth.currentUser()));
        return auth.currentUser();
      },
      async signUp(email, password) {
        const normalized = String(email).toLowerCase().trim();
        if (accounts.some((a) => a.email === normalized)) {
          const err = new Error('이미 사용 중인 이메일입니다.'); err.code = 'auth/email-already-in-use'; throw err;
        }
        const uid = 'demo-' + Math.random().toString(36).slice(2, 10);
        accounts.push({ uid, email: normalized, password, role: 'user', name: normalized.split('@')[0] });
        currentUid = uid;
        try { sessionStorage.setItem(DEMO_SESSION, currentUid); } catch (e) {}
        authListeners.forEach((cb) => cb(auth.currentUser()));
        return auth.currentUser();
      },
      async signOut() {
        currentUid = null;
        try { sessionStorage.removeItem(DEMO_SESSION); } catch (e) {}
        authListeners.forEach((cb) => cb(null));
      },
      async resetPassword() { return true; },
    };

    return { mode: 'demo', auth, db };
  }

  /* ── firebase backend ────────────────────────────────────────────────── */
  function createFirebaseBackend() {
    if (!global.firebase) {
      throw new Error('Firebase SDK를 불러오지 못했습니다. 네트워크를 확인해 주세요.');
    }
    if (!firebase.apps || !firebase.apps.length) firebase.initializeApp(cfg.firebase);
    const authSdk = firebase.auth();
    const dbSdk = firebase.database();

    const db = {
      get: async (path) => {
        const snap = await dbSdk.ref(path).once('value');
        return snap.val();
      },
      set: async (path, value) => dbSdk.ref(path).set(value),
      update: async (path, patch) => dbSdk.ref(path).update(patch),
      push: async (path, value) => {
        const ref = dbSdk.ref(path).push();
        await ref.set(value);
        return ref.key;
      },
      remove: async (path) => dbSdk.ref(path).remove(),
      watch: (path, cb) => {
        const ref = dbSdk.ref(path);
        const handler = (snap) => cb(snap.val());
        ref.on('value', handler);
        return () => ref.off('value', handler);
      },
      watchQuery: (path, opts, cb) => {
        let ref = dbSdk.ref(path);
        if (opts && opts.orderByChild) ref = ref.orderByChild(opts.orderByChild);
        if (opts && opts.limitToLast) ref = ref.limitToLast(opts.limitToLast);
        const handler = (snap) => {
          const list = [];
          snap.forEach((child) => { list.push({ key: child.key, ...(child.val() || {}) }); });
          cb(list);
        };
        ref.on('value', handler);
        return () => ref.off('value', handler);
      },
    };

    const auth = {
      onChange(cb) {
        return authSdk.onAuthStateChanged((u) => cb(u ? { uid: u.uid, email: u.email || '' } : null));
      },
      currentUser() {
        const u = authSdk.currentUser;
        return u ? { uid: u.uid, email: u.email || '' } : null;
      },
      async signIn(email, password) {
        const cred = await authSdk.signInWithEmailAndPassword(String(email).trim(), password);
        return { uid: cred.user.uid, email: cred.user.email };
      },
      async signUp(email, password) {
        const cred = await authSdk.createUserWithEmailAndPassword(String(email).trim(), password);
        return { uid: cred.user.uid, email: cred.user.email };
      },
      async signOut() { await authSdk.signOut(); },
      async resetPassword(email) { await authSdk.sendPasswordResetEmail(String(email).trim()); },
      async signInAs() { throw new Error('데모 모드에서만 사용할 수 있습니다.'); },
    };

    return { mode: 'firebase', auth, db, raw: { auth: authSdk, db: dbSdk } };
  }

  /* ── error messages ──────────────────────────────────────────────────── */
  const ERRORS = {
    'auth/invalid-email': '이메일 형식이 올바르지 않습니다.',
    'auth/user-not-found': '등록된 계정이 없습니다.',
    'auth/wrong-password': '비밀번호가 맞지 않습니다.',
    'auth/invalid-credential': '이메일 또는 비밀번호가 맞지 않습니다.',
    'auth/invalid-login-credentials': '이메일 또는 비밀번호가 맞지 않습니다.',
    'auth/email-already-in-use': '이미 사용 중인 이메일입니다.',
    'auth/weak-password': '비밀번호는 6자 이상이어야 합니다.',
    'auth/too-many-requests': '시도가 너무 많습니다. 잠시 후 다시 시도해 주세요.',
    'auth/network-request-failed': '네트워크 오류입니다. 연결을 확인해 주세요.',
    'auth/operation-not-allowed': 'Firebase 콘솔에서 이메일/비밀번호 로그인을 사용 설정해 주세요.',
    'PERMISSION_DENIED': '권한이 없습니다. Firebase 보안 규칙을 게시했는지 확인해 주세요.',
  };
  function friendlyError(err) {
    if (!err) return '알 수 없는 오류가 발생했습니다.';
    const code = err.code || '';
    if (ERRORS[code]) return ERRORS[code];
    const msg = String(err.message || '');
    if (/permission_denied/i.test(msg)) return ERRORS['PERMISSION_DENIED'];
    if (/index|indexOn/i.test(msg)) return '데이터 조회에 필요한 인덱스가 없습니다. (database.rules.json)';
    return msg.replace(/^Firebase:\s*/, '').replace(/\(auth\/[^)]+\)\.?/, '').trim() || '오류가 발생했습니다.';
  }

  SOP.store = null;
  SOP.friendlyError = friendlyError;
  SOP.createStore = function createStore() {
    if (SOP.store) return SOP.store;
    SOP.store = cfg.demo ? createDemoBackend() : createFirebaseBackend();
    return SOP.store;
  };
})(window);

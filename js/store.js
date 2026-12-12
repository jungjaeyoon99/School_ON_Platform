/* ==========================================================================
   중계 온(ON) — store.js
   Firebase Auth + Realtime Database (compat SDK) data layer.
   ========================================================================== */
(function (global) {
  'use strict';

  const SOP = (global.SOP = global.SOP || {});
  const cfg = SOP.config;

  /* ── firebase backend ────────────────────────────────────────────────── */
  function createFirebaseBackend() {
    if (!global.firebase) {
      throw new Error('Firebase SDK를 불러오지 못했습니다. 네트워크를 확인한 뒤 새로고침해 주세요.');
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
      watch: (path, cb, onErr) => {
        const ref = dbSdk.ref(path);
        const handler = (snap) => cb(snap.val());
        const fail = (err) => { if (typeof onErr === 'function') onErr(err); };
        ref.on('value', handler, fail);
        return () => ref.off('value', handler);
      },
      getQuery: async (path, opts) => {
        let ref = dbSdk.ref(path);
        if (opts && opts.orderByChild) ref = ref.orderByChild(opts.orderByChild);
        if (opts && opts.limitToLast) ref = ref.limitToLast(opts.limitToLast);
        const snap = await ref.once('value');
        const list = [];
        snap.forEach((child) => { list.push({ key: child.key, ...(child.val() || {}) }); });
        return list;
      },
      watchQuery: (path, opts, cb, onErr) => {        let ref = dbSdk.ref(path);
        if (opts && opts.orderByChild) ref = ref.orderByChild(opts.orderByChild);
        if (opts && opts.limitToLast) ref = ref.limitToLast(opts.limitToLast);
        const handler = (snap) => {
          const list = [];
          snap.forEach((child) => { list.push({ key: child.key, ...(child.val() || {}) }); });
          cb(list);
        };
        // 권한이 없거나 인덱스가 없으면 value 대신 error 로 온다 — 화면이 조용히 비지 않도록 알린다.
        const fail = (err) => { if (typeof onErr === 'function') onErr(err); };
        ref.on('value', handler, fail);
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
    'auth/unauthorized-domain': '이 도메인이 Firebase Auth 승인 도메인에 없습니다. 콘솔에서 추가해 주세요.',
    'PERMISSION_DENIED': '권한이 없습니다. Firebase 보안 규칙을 게시했는지 확인해 주세요.',
  };
  function friendlyError(err) {
    if (!err) return '알 수 없는 오류가 발생했습니다.';
    const code = err.code || '';
    if (code === 'timeout') return err.message || '서버 응답이 없습니다. 연결과 Firebase 규칙을 확인해 주세요.';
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
    if (!cfg.isConfigured) throw new Error(cfg.configError);
    SOP.store = createFirebaseBackend();
    return SOP.store;
  };
})(window);

/* ==========================================================================
   중계 온(ON) — config.js
   Reads firebase-config.js and turns it into runtime configuration.
   ========================================================================== */
(function (global) {
  'use strict';

  const SOP = (global.SOP = global.SOP || {});
  const raw = global.FIREBASE_CONFIG || {};
  const endpoints = global.SOP_ENDPOINTS || {};

  function looksPlaceholder(value) {
    if (!value) return true;
    const v = String(value);
    return /YOUR_|EXAMPLE|xxxx/i.test(v) || v.trim() === '';
  }

  const databaseURL = raw.databaseURL || (raw.projectId ? `https://${raw.projectId}-default-rtdb.firebaseio.com` : '');

  const firebaseConfig = {
    apiKey: raw.apiKey || '',
    authDomain: raw.authDomain || (raw.projectId ? `${raw.projectId}.firebaseapp.com` : ''),
    databaseURL,
    projectId: raw.projectId || '',
    storageBucket: raw.storageBucket || '',
    messagingSenderId: raw.messagingSenderId || '',
    appId: raw.appId || '',
  };

  const isConfigured = !!(
    !looksPlaceholder(firebaseConfig.apiKey) &&
    !looksPlaceholder(firebaseConfig.databaseURL) &&
    !looksPlaceholder(firebaseConfig.projectId)
  );

  SOP.config = {
    firebase: firebaseConfig,
    isConfigured,
    timetableApiUrl: String(endpoints.timetableApiUrl || '').replace(/\/+$/, ''),
    padletUrl: endpoints.padletUrl || 'https://padlet.com',
    defaultSchool: endpoints.defaultSchool || '중계중학교',
    appName: '중계 온',
    versionClient: '2.0.0',
    configError: 'Firebase 설정이 없습니다. firebase-config.js에 프로젝트 값을 넣고 다시 불러와 주세요.',

    /* Defaults used before /settings exists and as fallbacks */
    defaultSettings: {
      schoolName: endpoints.defaultSchool || '중계중학교',
      padletUrl: endpoints.padletUrl || 'https://padlet.com',
      allowedReelsDomains: { instagram_com: 'instagram.com', youtube_com: 'youtube.com', youtu_be: 'youtu.be' },
      tabs: {
        home: { enabled: true },
        notices: { enabled: true },
        timetable: { enabled: true },
        schedule: { enabled: true, features: { write: true } },
        info: { enabled: true, features: { write: true } },
        mentor: { enabled: true },
        chat: { enabled: true, features: { send: true } },
        ontalk: { enabled: true, features: { send: true } },
        suggest: { enabled: true },
        reels: { enabled: true, features: { write: true } },
      },
      screenTime: {
        dailyLimitMin: 0,          // 0 = unlimited
        allowExtension: true,
        maxExtensionMin: 60,
        extensionStepMin: 10,
        schedules: [],             // [{ from: 'YYYY-MM-DD', to: 'YYYY-MM-DD', limitMin: 10, label: '시험기간' }]
      },
      timetable: {
        allowedSchools: { '중계중학교': true },
        blockedClasses: {},
      },
      /* 시간표 자동 갱신 (관리자만 바꿈 · /settings/timetableApi). 기본값은 서버와 같다. */
      timetableApi: {
        manualCooldownMin: 3,
        autoMaxAgeMin: 120,
        dailyRefreshTime: '07:30',
      },
      annualStudentIdReset: { at: 0, by: '', active: false, year: 0 },
      // 건의함 답변 권한 (admin 은 항상 가능 · 여기에는 admin 키가 없다)
      suggestionReply: { roles: { subadmin: false, studentcouncil: false } },
      // 운영 기록(감사 로그)을 부관리자에게 보여 줄지 — 기본은 꺼짐(관리자만)
      moderationView: { subadmin: false },
    },
  };
})(window);

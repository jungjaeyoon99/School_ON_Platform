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

  const params = new URLSearchParams(location.search);
  const demoRequested = params.get('demo') === '1' || params.get('demo') === 'true';
  const isConfigured = !!(
    !looksPlaceholder(firebaseConfig.apiKey) &&
    !looksPlaceholder(firebaseConfig.databaseURL) &&
    !looksPlaceholder(firebaseConfig.projectId)
  );

  SOP.config = {
    firebase: firebaseConfig,
    isConfigured,
    demo: !isConfigured || demoRequested,
    demoForced: demoRequested,
    timetableApiUrl: String(endpoints.timetableApiUrl || '').replace(/\/+$/, ''),
    padletUrl: endpoints.padletUrl || 'https://padlet.com',
    defaultSchool: endpoints.defaultSchool || '중계중학교',
    appName: '중계 온',
    versionClient: '2.0.0',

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
      annualStudentIdReset: { at: 0, by: '', active: false, year: 0 },
    },
  };
})(window);

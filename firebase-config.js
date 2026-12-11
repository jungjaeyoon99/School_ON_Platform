/* ==========================================================================
   중계 온(ON) — Firebase 설정 (자리표시자)
   --------------------------------------------------------------------------
   지금은 Firebase가 연결되지 않은 상태입니다.
   · 사이트는 "미리보기 모드"로 열려 화면을 둘러볼 수 있습니다.
   · 실제 사용 전에 아래 값을 Firebase 프로젝트 값으로 바꿔 주세요.
     (자세한 절차: firebase-config.example.js / README.md)
   ========================================================================== */

window.FIREBASE_CONFIG = {
  apiKey: 'YOUR_FIREBASE_API_KEY',
  authDomain: 'YOUR_PROJECT_ID.firebaseapp.com',
  databaseURL: 'https://YOUR_PROJECT_ID-default-rtdb.firebaseio.com',
  projectId: 'YOUR_PROJECT_ID',
  storageBucket: 'YOUR_PROJECT_ID.appspot.com',
  messagingSenderId: 'YOUR_SENDER_ID',
  appId: 'YOUR_APP_ID',
};

window.SOP_ENDPOINTS = {
  timetableApiUrl: '',      // 예: 'https://junggye-timetable.onrender.com'
  padletUrl: '',            // 예: 'https://padlet.com/...'
  defaultSchool: '중계중학교',
};

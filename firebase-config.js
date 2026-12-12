/* ==========================================================================
   중계 온(ON) — Firebase 설정
   --------------------------------------------------------------------------
   Firebase 콘솔의 웹 앱 구성 값입니다. (school-on-platform)
   이 앱은 Firebase compat SDK(전역 firebase)를 사용하므로,
   콘솔에서 복사한 ESM 코드 대신 아래처럼 window.FIREBASE_CONFIG 로 전달합니다.

   ※ 웹 앱 키는 공개되어도 되는 식별자이며, 실제 보안은
      Realtime Database → 규칙에 게시한 database.rules.json 이 담당합니다.
   ========================================================================== */

window.FIREBASE_CONFIG = {
  apiKey: 'AIzaSyB9IQDwEXU1U3EyXs7fHopqawe7mCJoFqs',
  authDomain: 'school-on-platform.firebaseapp.com',
  databaseURL: 'https://school-on-platform-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId: 'school-on-platform',
  storageBucket: 'school-on-platform.firebasestorage.app',
  messagingSenderId: '226304131238',
  appId: '1:226304131238:web:73825109a21d93e334b467',
  measurementId: 'G-F964VLJY90',
};

window.SOP_ENDPOINTS = {
  // 시간표 API(Render) 주소 — 배포 후 채워 주세요. 비어 있으면 안내 문구가 표시됩니다.
  timetableApiUrl: 'https://school-on-platform.onrender.com',
  // 문제 풀이(Padlet) 주소 — 관리자 콘솔 → 설정에서도 바꿀 수 있습니다.
  padletUrl: '',
  defaultSchool: '중계중학교',
};

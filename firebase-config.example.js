/* ==========================================================================
   중계 온(ON) — Firebase 설정 (예시 파일)
   --------------------------------------------------------------------------
   이 파일을 firebase-config.example.js 처럼 채워서 firebase-config.js 로
   복사한 뒤 사용하세요. 실제 키는 공개되어도 되는 웹 앱 키이며, 보안은
   database.rules.json 규칙으로 지켜집니다.

   1) Firebase 콘솔 → 프로젝트 만들기
   2) Authentication → Sign-in method → 이메일/비밀번호 사용 설정
   3) Realtime Database → 데이터베이스 만들기 (위치: asia-southeast1 권장)
   4) 프로젝트 설정 → 내 앱(웹) 추가 → 구성 값 복사
   5) Realtime Database → 규칙 → database.rules.json 내용을 붙여넣고 게시
   6) 첫 관리자: Realtime Database 데이터 탭에서
        roles/{내 UID} = "admin"  을 직접 추가 (콘솔은 규칙을 우회합니다)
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

/* 선택 설정 — 비워 두어도 됩니다. */
window.SOP_ENDPOINTS = {
  // Render 등에 배포한 server/ FastAPI 주소 (끝에 / 없이)
  timetableApiUrl: '',

  // 문제 풀이(Padlet) 주소 — 관리자 콘솔 → 설정에서도 바꿀 수 있습니다.
  padletUrl: '',

  // 컴시간 알리미에 등록된 학교 이름
  defaultSchool: '중계중학교',
};

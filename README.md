# 중계 온(ON) — 중계중학교 학생 포털

> 공지 · 시간표 · 학급 스케줄 · 정보 공유 · 전학년 채팅 · 건의함 · 릴스를 한 곳에서.
> 정적 사이트(GitHub Pages) + Firebase(Auth / Realtime Database) + FastAPI 시간표 API로 동작합니다.

- **학생 포털**: `/` (예: `https://junggye.jjy0205.site`)
- **관리자 콘솔**: `/admin/` (예: `https://junggye.jjy0205.site/admin`)
- **저장소**: <https://github.com/jungjaeyoon99/School_ON_Platform>

---

## 1. 미리보기 (설정 없이 바로 보기)

`firebase-config.js`가 아직 자리표시자이면 사이트는 **미리보기 모드**로 열립니다.

- 학생 포털: `index.html?demo=1` — 로그인 화면에서 역할(학생·학생회·부관리자·관리자)을 골라 둘러보기
- 관리자 콘솔: `admin/index.html?demo=1`
- 데모 계정(비밀번호 공통 `demo1234`):
  | 역할 | 이메일 |
  | --- | --- |
  | 관리자 | `jiwoo@demo.school` |
  | 부관리자 | `serin@demo.school` |
  | 학생회 | `dohyun@demo.school` |
  | 학생 | `minseo@demo.school` |

데모 데이터는 브라우저 `sessionStorage`에만 저장되고 실제 Firebase에는 아무것도 쓰지 않습니다.
Firebase를 연결하면 자동으로 실제 모드로 전환됩니다.

---

## 2. 화면 구성

### 학생 포털 탭
| 탭 | 내용 |
| --- | --- |
| 홈 | 최신 공지 1건, 오늘의 시간표, 3일 안의 학급 일정, 받은 쪽지(안 읽음 표시), 오늘 이용 시간 |
| 공지사항 | 전체 공지 목록 (관리자·부관리자·학생회 작성) |
| 시간표 | 우리 반 주간 시간표 (이번 주 / 다음 주) — 컴시간 알리미 API |
| 스케줄 | **우리 반(예: 1-2) 일정만** 공유·확인 |
| 정보 공유 | 공부 팁·시험 스타일을 Padlet처럼 메모 보드(메이슨리)로 공유 |
| 문제 풀이 | 멘토&멘티 Padlet 보드로 이동 (주소는 관리자 설정) |
| 채팅 | 전학년 실시간 채팅, 메시지 즉시 삭제·시간 제한·차단 |
| 건의함 | 학생회에 건의 — **내 건의와 답변은 나만** 볼 수 있음 |
| 릴스 | 허용된 도메인의 릴스 링크만 공유 |
| 관리자 | 관리자·부관리자·학생회에게만 표시, `/admin`으로 이동 |

- 헤더(데스크톱) / 하단 탭바(모바일)로 전환하고, URL 해시(`#notices` 등)로도 이동합니다.
- **다크 모드** 토글은 헤더에 있고 `localStorage`에 저장됩니다.
- 버튼·탭은 Apple Liquid Glass 스타일(반투명 프로스트 + 스페큘러 하이라이트)입니다.

### 관리자 콘솔 섹션
개요 · 공지사항 · 탭 관리 · 학번 관리 · 접근 관리 · 시간표 설정 · 학생별 탭 제한 ·
쪽지 전송 · 계정 조회 · 릴스 도메인 · 스크린타임 · 설정.
권한이 없는 섹션은 **아예 렌더링되지 않습니다.**

### 권한 체계
`admin > subadmin > studentcouncil > user`

| 기능 | 관리자 | 부관리자 | 학생회 | 학생 |
| --- | :-: | :-: | :-: | :-: |
| 공지 작성 | O | O | O | — |
| 상위 권한 글 수정·삭제 | O | △(관리자 글 제외) | △(학생 글만) | — |
| 본인 글 삭제(소프트) | O | O | O | O |
| 메시지 삭제 | O | O | O | 본인 것만 |
| 시간 제한 | O | O | O | — |
| 계정 차단 | O | O(상위 제외) | — | — |
| IP 차단 | O | O | — | — |
| 탭 관리 | O | O(관리자가 끈 탭은 못 켬) | — | — |
| 학번 수정 | O | O | — | — |
| 학번 변경 승인 | O | O | O | — |
| 쪽지 전송 | O | — | — | — |

낮은 권한은 높은 권한이 만든 공지·메시지를 **수정·삭제·덮어쓸 수 없습니다**(규칙과 UI 양쪽에서 차단).

---

## 3. 주요 동작

- **소프트 삭제**: 모든 글·메시지는 `deleted: true`, `deletedBy`, `deletedByRole`, `deletedAt`로 표시만 하고, 관리자는 흐리게(45%) 보며 복구할 수 있습니다.
- **학번**: 5자리(학년·반·번호, 예 `10224`). 가입 시 `/studentIds/{학번}: uid` 인덱스로 중복을 막고, 변경은 관리자 승인(`/studentIdRequests/{uid}`)이 필요합니다. 연간 일괄 변경 요청도 지원합니다.
- **스크린타임**: 하루 한도 또는 기간 한도(예: 시험기간 10분)를 두고, 초과하면 잠금 화면에서 학생이 **자발적 시간 추가**를 할 수 있습니다(최대치 설정 가능). 기록은 `/screenTime/{uid}/{YYYY-MM-DD}`.
- **접근 기록**: 방문 시 IP(api.ipify.org, 실패 시 `unknown`)·UID·학번·시각을 `/access`에 **추가 전용**으로 남기고 관리자만 조회합니다.
- **쪽지**: 받는 사람별 `/inbox/{uid}` 색인을 함께 기록해, 받은 사람만 내용을 읽을 수 있습니다.
- **채팅**: 최근 200개를 실시간 구독하며, 관리 권한자는 메시지 안에서 바로 삭제·시간 제한·차단할 수 있습니다.

---

## 4. 설치 (Firebase)

1. <https://console.firebase.google.com> → 프로젝트 만들기
2. **Authentication → Sign-in method → 이메일/비밀번호** 사용 설정
3. **Realtime Database → 데이터베이스 만들기** (위치 `asia-southeast1` 권장)
4. 프로젝트 설정 → 내 앱(웹) 추가 → 구성 값 복사
5. `firebase-config.example.js`를 참고해 `firebase-config.js`를 채우기
6. **Realtime Database → 규칙**에 `database.rules.json` 내용을 붙여넣고 **게시**
7. **첫 관리자 지정**: Realtime Database → 데이터 탭에서 직접
   ```
   roles/{내 UID} = "admin"
   ```
   (콘솔에서의 수동 쓰기는 규칙을 우회합니다. 이후 권한 변경은 관리자 콘솔에서.)

### `firebase-config.js` 예시
```js
window.FIREBASE_CONFIG = {
  apiKey: 'AIza...',
  authDomain: 'junggye-on.firebaseapp.com',
  databaseURL: 'https://junggye-on-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId: 'junggye-on',
  storageBucket: 'junggye-on.appspot.com',
  messagingSenderId: '123456789012',
  appId: '1:123456789012:web:abcdef',
};

window.SOP_ENDPOINTS = {
  timetableApiUrl: 'https://junggye-timetable.onrender.com', // 5단계
  padletUrl: 'https://padlet.com/...',                        // 관리자 설정에서도 변경 가능
  defaultSchool: '중계중학교',
};
```

---

## 5. 시간표 API (server/ → Render 무료)

GitHub Pages는 정적 호스팅이라 파이썬을 실행할 수 없습니다. `server/`만 따로 배포합니다.

1. <https://render.com> → **New → Blueprint** → 이 저장소 선택 (루트의 `render.yaml` 사용)
2. 배포가 끝나면 `https://<이름>.onrender.com` 주소 확인
3. 그 주소를 `firebase-config.js`의 `SOP_ENDPOINTS.timetableApiUrl`에 입력

- 무료 플랜은 잠들면 첫 응답이 느릴 수 있습니다(10분 캐시로 완화).
- API가 없으면 시간표 탭은 안내 문구를 보여 주고 나머지 기능은 정상 동작합니다.
- 자세한 내용: [`server/README.md`](server/README.md)

---

## 6. 배포 (GitHub Pages)

1. 저장소 **Settings → Pages → Build and deployment**
   - Source: `Deploy from a branch`
   - Branch: `main` / `/ (root)`
2. `https://jungjaeyoon99.github.io/School_ON_Platform/` 에서 바로 확인 가능
3. 사용자 도메인을 쓸 경우 저장소 루트에 `CNAME` 파일을 추가
   (예: `junggye.jjy0205.site`) 후 DNS에 `CNAME junggye → jungjaeyoon99.github.io`
4. HTTPS 인증서가 발급되면 `https://junggye.jjy0205.site` 로 접속

---

## 7. 파일 구조

```
.
├── index.html                  학생 포털
├── admin/index.html            관리자 콘솔
├── css/
│   ├── base.css                디자인 토큰·라이트/다크·Liquid Glass·공통 컴포넌트
│   ├── student.css             학생 포털 화면
│   └── admin.css               관리자 콘솔 레이아웃
├── js/
│   ├── util.js                 DOM·날짜·테마·토스트·모달
│   ├── config.js               firebase-config → 런타임 설정, 기본값
│   ├── store.js                데이터 계층 (Firebase / 데모 백엔드)
│   ├── core.js                 세션·권한·설정·탭·스크린타임·접근기록·소프트삭제
│   ├── demo-seed.js            미리보기용 데모 데이터
│   ├── student.js              학생 포털 로직
│   └── admin.js                관리자 콘솔 로직
├── firebase-config.js          실제 설정 (현재 자리표시자)
├── firebase-config.example.js  설정 예시 + 절차
├── database.rules.json         Realtime Database 보안 규칙 (전체)
├── server/                     FastAPI + pycomcigan 시간표 API
├── render.yaml                 Render Blueprint
└── README.md
```

---

## 8. 보안 규칙 요약 (`database.rules.json`)

- 루트 기본값은 읽기/쓰기 모두 거부, 노드별로만 허용
- `roles`는 관리자만 변경, 값은 `admin|subadmin|studentcouncil`만 허용
- `studentIds`는 **비어 있을 때 본인 UID로만** 1회 등록(중복 방지), 해제·재할당은 관리자·부관리자·학생회
- 공지·스케줄·정보·릴스·채팅은 **작성자 UID/역할을 함께 저장**하고, 작성 역할과 실제 역할이 일치해야 생성 가능(사칭 방지)
- 수정·삭제는 `admin` 전체, `subadmin`은 관리자 글 제외, `studentcouncil`은 학생 글만, 작성자는 본인 글만
- `suggestions/{uid}`는 본인과 운영진만 읽기, 답변은 운영진만
- `messages`는 관리자만 전체 읽기, 수신자는 `/inbox/{uid}` 색인이 있을 때만 해당 쪽지 읽기
- `access`는 **추가 전용**(수정·삭제 불가), 읽기는 관리자만
- 탭 기능(`chat.send` 등)과 사용자별 차단(`blocks/chat_send`)을 **규칙에서도** 확인
- 스크린타임·기간 한도·연간 학번 초기화·허용 학교는 관리자만 변경

> 규칙은 `work/rules_sim` 방식의 식 평가기로 79개 시나리오를 확인했습니다.
> 실제 배포 전에는 Firebase 콘솔의 **규칙 시뮬레이터**로 한 번 더 확인하는 것을 권장합니다.

---

## 9. 문제 해결

| 증상 | 확인 |
| --- | --- |
| 모든 요청이 `PERMISSION_DENIED` | `database.rules.json`을 **게시**했는지, 로그인했는지 |
| 가입은 되는데 화면이 비어 있음 | Realtime Database가 만들어졌는지, `firebase-config.js`의 `databaseURL` |
| 시간표가 안 나옴 | `server/` 배포 여부와 `SOP_ENDPOINTS.timetableApiUrl` |
| 관리자 콘솔 접근 불가 | `roles/{UID} = "admin"` 값이 있는지 (대소문자 포함) |
| 학번 변경이 반영 안 됨 | 관리자 콘솔 → 학번 관리에서 **승인**했는지 |
| 채팅 전송이 막힘 | 관리자 콘솔 → 탭 관리의 `메시지 보내기`, 또는 학생별 탭 제한 |

---

## 10. 라이선스

저장소의 `LICENSE`를 따릅니다. (중계중학교 학생 포털)

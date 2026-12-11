# 중계 온(ON) — 중계중학교 학생 포털

> 공지 · 시간표 · 학급 스케줄 · 정보 공유 · 전학년 채팅 · 건의함 · 릴스를 한 곳에서.
> 정적 사이트(GitHub Pages) + Firebase(Auth / Realtime Database) + FastAPI 시간표 API로 동작합니다.

- **학생 포털**: <https://junggye.jjy0205.site/>
- **관리자 콘솔**: <https://junggye.jjy0205.site/admin/>
- **저장소**: <https://github.com/jungjaeyoon99/School_ON_Platform>

### 현재 연결 상태
| 항목 | 상태 |
| --- | --- |
| GitHub Pages (`main` / root) | ✅ 배포됨 · HTTPS · `CNAME` = `junggye.jjy0205.site` |
| Firebase 프로젝트 | ✅ `school-on-platform` (`firebase-config.js`에 연결됨) |
| Firebase Auth 이메일/비밀번호 | ✅ 사용 설정 확인됨 |
| Realtime Database | ✅ 생성됨 (익명 접근 차단 확인) |
| 보안 규칙 게시 | ✅ 게시 확인됨 (규칙 변경 시 최신 `database.rules.json` 재게시) |
| 관리자 지정 | ✅ Console에서 `roles/{UID}` 설정 (앱에서는 변경 불가) |
| 시간표 API (Render) | ⬜ `server/` 배포 후 `timetableApiUrl` 입력 |
| Padlet 주소 | ⬜ 관리자 콘솔 → 설정에서 입력 |

---

## 0. 백업 (변경 전 스냅숏)

기능을 더할 때는 **먼저 그 시점을 통째로 백업**하고, 원본을 고치지 않고 덧붙입니다.
테스트가 모두 통과할 때만 남깁니다.

| 시점 | 위치 | 내용 |
| --- | --- | --- |
| 2026-12-11 20:39 · 회원가입 승인 추가 전 (`bddfa3d`) | `backups/20261211-2039-pre-signup-approval/` (작업 사본, 저장소에는 올리지 않음 · `.gitignore`) + git 태그 **`pre-signup-approval-20261211`** (GitHub에 푸시됨) | `index.html`, `js/`, `admin/`, `css/`, `database.rules.json` |
| 2026-12-11 22:17 · 대기 전원 승인·자동 승인 추가 전 (`0131ef8`) | `backups/20261211-2217-pre-bulk-approve/` (작업 사본, 저장소에는 올리지 않음 · `.gitignore`) + git 태그 **`pre-bulk-approve-20261211`** (GitHub에 푸시됨) | `index.html`, `js/`, `admin/`, `css/`, `database.rules.json` |
| 2026-12-11 23:35 · 규칙(validate) 강화 전 (`2b16c04`) | `backups/20261211-2335-pre-rules-hardening/` (작업 사본, 저장소에는 올리지 않음 · `.gitignore`) + git 태그 **`pre-rules-hardening-20261211`** (GitHub에 푸시됨) | `index.html`, `js/`, `admin/`, `css/`, `database.rules.json` |

되돌리기: `git checkout pre-signup-approval-20261211` (또는 `git reset --hard pre-signup-approval-20261211`).
다음 변경 전에도 `backups/YYYYMMDD-hhmm-<설명>/` + 태그 `pre-<설명>-YYYYMMDD` 를 같은 방식으로 남깁니다.

---

## 1. 시작하기

이 사이트는 **실제 Firebase 프로젝트에 연결해서만** 동작합니다. 테스트·데모 모드는 없습니다.

1. `firebase-config.js`에 프로젝트 값이 있는지 확인 (현재 `school-on-platform` 연결됨)
2. Firebase 콘솔 → Realtime Database → **규칙**에 `database.rules.json`을 붙여넣고 **게시**
3. 첫 관리자 지정: 데이터 탭에서 `roles/{내 UID} = "admin"` 추가
4. https://junggye.jjy0205.site 접속 → **회원가입**으로 학번 등록

> `firebase-config.js`가 없거나 값이 비어 있으면 앱은 데이터에 접속하지 않고
> "Firebase 설정이 없습니다" 구성 오류 화면만 표시합니다.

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

### 회원가입 승인 (대기실)
- 새로 가입한 계정은 **모두 학생 · 승인 대기(`status: "pending"`)** 로 시작합니다. `subadmin`·`studentcouncil`·`admin` 역할은 예전처럼 **Firebase Console에서만** 지정합니다. (가입만으로 역할이 붙지 않습니다)
- 승인 전에는 로그인해도 9개 탭 대신 **대기 화면**(학교·이름·학번 · "관리자 승인을 기다리는 중입니다")만 보입니다. 채팅·시간표는 열리지 않고 스크린타임도 시작되지 않습니다.
- 관리자가 승인하면 **새로고침 없이 바로** 앱으로 들어갑니다(상태를 실시간으로 감지). 거절되면 "가입이 거절되었습니다"와 사유(있으면)가 보입니다.
- `status` 값이 없는 **기존 계정은 모두 승인된 것으로 취급**합니다 — 기존 데이터는 건드리지 않습니다.
- **대기 전원 승인** (관리자 전용): 「회원가입 승인」 탭의 **「대기 중 N명 전체 승인」** 버튼 하나로 대기 중인 계정을 한 번에 승인합니다. 누르면 인원 수를 보여 주는 확인 창이 뜨고, 진행 중에는 `12 / 30 승인 중…`, 끝나면 `N명 승인 완료, M명 실패`와 실패한 UID·사유를 보여 줍니다. 쓰기 직전에 상태를 다시 확인해 그 사이 거절된 계정은 건너뜁니다. 승인은 개별 승인과 같은 경로(`status`·`approvedAt`·`approvedBy`·`approvedByRole` + `/moderation` 감사 기록)로 처리됩니다.
- **자동 승인** (관리자 전용): 「회원가입 승인」 탭의 **⚡ 자동 승인** 스위치. **켜짐 → 가입 즉시 이용**, **꺼짐 → 관리자 승인 후 이용**. 값은 `/settings/signupApproval/autoApprove`(관리자만 쓰기)에 저장되고, 켜져 있으면 가입 프로필이 처음부터 `status: "approved"`로 만들어집니다(규칙이 플래그를 확인). 스위치는 플래그만 바꾸고, 새로 가입하는 학생부터 적용됩니다 — 이미 대기 중인 계정은 그대로 남으니 필요하면 「대기 중 N명 전체 승인」으로 따로 처리합니다. 플래그를 읽지 못하면 **대기(pending)** 로 — 안전한 기본값입니다.
  - ⚠️ 새 규칙을 콘솔에 **게시하기 전**에 스위치를 켜면 `approved` 생성이 거부됩니다. 이때 앱은 에러로 멈추지 않고 **pending 으로 다시 접수**하고 안내를 보여 줍니다(가입은 성공).

### 관리자 콘솔 섹션
개요 · **회원가입 승인** · 공지사항 · 탭 관리 · 학번 관리 · 접근 관리 · 시간표 설정 · 학생별 탭 제한 ·
쪽지 전송 · 계정 조회 · 릴스 도메인 · 스크린타임 · 설정 · **승인 권한 관리**.
권한이 없는 섹션은 **아예 렌더링되지 않습니다.**

- **회원가입 승인**: 대기 중인 가입 신청을 최신순으로 보여 주고(이름·학번·가입 시각·UID 복사), **승인** / **거절**(사유 입력)을 처리합니다. 최근 승인·거절 기록도 함께 보입니다. 왼쪽 메뉴에 대기 인원 배지가 붙습니다. **관리자에게만** 「대기 중 N명 전체 승인」 버튼과 ⚡ 자동 승인 스위치가 보입니다(부관리자·학생회는 개별 승인·거절만).
- **승인 권한 관리** (관리자 전용): 역할별 승인 권한 토글. `admin`은 항상 켜져 있고, `subadmin`·`studentcouncil`만 켜고 끌 수 있습니다. 끄면 그 역할은 승인 탭이 사라지고 규칙에서도 승인 쓰기가 거부됩니다.

### 권한 체계
`admin > subadmin > studentcouncil > user`
관리자(admin)의 활동·기록은 다른 관리자(부관리자·학생회)가 **조회·수정·삭제·제한할 수 없습니다.** 역할 변경은 Firebase Console에서만 가능합니다.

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
| 회원가입 승인 | O | △(권한 켤 때) | △(권한 켤 때) | — |
| 쪽지 전송 | O | — | — | — |

낮은 권한은 높은 권한이 만든 공지·메시지를 **수정·삭제·덮어쓸 수 없습니다**(규칙과 UI 양쪽에서 차단).

---

## 3. 주요 동작

- **회원가입 승인**: 가입 프로필은 `status: "pending"` 으로만 만들 수 있고, `approved`/`rejected` 로 바꾸는 것은 관리자 또는 권한을 켠 부관리자·학생회만 가능합니다(`/settings/signupApproval/roles/{role}`). 예외는 **자동 승인이 켜져 있을 때의 가입 생성**뿐입니다(`/settings/signupApproval/autoApprove === true` → 처음부터 `approved`, 가입 후 스스로 승인하는 것은 여전히 불가). 승인·거절은 `/moderation` 감사 기록에 남고, 전원 승인은 `/settings/signupApproval/lastBulkApprove`에 마지막 배치가 기록됩니다. 승인 전 계정은 규칙에서도 채팅·공지·스케줄·정보·릴스·건의 쓰기가 거부됩니다.
- **소프트 삭제**: 모든 글·메시지는 `deleted: true`, `deletedBy`, `deletedByRole`, `deletedAt`로 표시만 하고, 관리자는 흐리게(45%) 보며 복구할 수 있습니다.
- **학번**: 5자리(학년·반·번호, 예 `10224`). 가입 시 `/studentIds/{학번}: uid` 인덱스로 중복을 막고, 변경은 관리자 승인(`/studentIdRequests/{uid}`)이 필요합니다. 연간 일괄 변경 요청도 지원합니다.
- **스크린타임**: 하루 한도 또는 기간 한도(예: 시험기간 10분)를 두고, 초과하면 잠금 화면에서 학생이 **자발적 시간 추가**를 할 수 있습니다(최대치 설정 가능). 기록은 `/screenTime/{uid}/{YYYY-MM-DD}`.
- **접근 기록**: 방문 시 IP(api.ipify.org, 실패 시 `unknown`)·UID·학번·시각을 `/access`에 **추가 전용**으로 남기고 관리자만 조회합니다.
- **쪽지**: 받는 사람별 `/inbox/{uid}` 색인을 함께 기록해, 받은 사람만 내용을 읽을 수 있습니다.
- **채팅**: 최근 200개를 실시간 구독하며, 관리 권한자는 메시지 안에서 바로 삭제·시간 제한·차단할 수 있습니다.

---

## 4. 설치 (Firebase)

> 이 저장소는 이미 `school-on-platform` 프로젝트에 연결되어 있습니다.
> 아래는 새 프로젝트로 옮기거나 다시 설정할 때의 절차입니다.
> Firebase 콘솔이 보여 주는 ESM(`import { initializeApp } …`) 코드는 이 앱에서 동작하지 않습니다.
> `firebase-config.js`처럼 **`window.FIREBASE_CONFIG = { … }`** 형식으로 넣어야 합니다.

1. <https://console.firebase.google.com> → 프로젝트 만들기
2. **Authentication → Sign-in method → 이메일/비밀번호** 사용 설정
3. **Realtime Database → 데이터베이스 만들기** (위치 `asia-southeast1` 권장)
4. 프로젝트 설정 → 내 앱(웹) 추가 → 구성 값 복사
5. `firebase-config.example.js`를 참고해 `firebase-config.js`를 채우기
6. **Realtime Database → 규칙**에 `database.rules.json` 내용을 붙여넣고 **게시**
7. **관리자 지정**: Realtime Database → 데이터 탭에서 직접
   ```
   roles/{내 UID} = "admin"
   ```
   규칙상 `roles`는 앱(클라이언트)에서 쓸 수 없습니다. **관리자든 아니든 모든 역할 변경은
   Firebase Console에서만** 이루어집니다. (콘솔의 수동 쓰기는 규칙을 우회합니다.)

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
│   ├── store.js                데이터 계층 (Firebase Auth + Realtime Database)
│   ├── core.js                 세션·권한·설정·탭·스크린타임·접근기록·소프트삭제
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
- `roles`는 **클라이언트에서 쓸 수 없음**(관리자 포함). Firebase Console에서만 변경 — 앱은 읽기만 합니다
- `studentIds`는 **비어 있을 때 본인 UID로만** 1회 등록(중복 방지), 해제·재할당은 관리자·부관리자·학생회
- **회원가입 승인**: 프로필 생성은 `status: "pending"` 필수(승인된 상태로 만들거나 `status`를 빼고 만들 수 없음) — 단, **자동 승인이 켜져 있으면**(`/settings/signupApproval/autoApprove === true`) 가입 생성만 `approved` 허용. `approved`/`rejected` 전환은 관리자 또는 **권한을 켠** 부관리자·학생회만, 본인은 불가(자동 승인이 켜져 있어도 가입 후 자기 승인은 거부). 승인 전 계정은 채팅·공지·스케줄·정보·릴스·건의 **쓰기가 거부**(읽기는 그대로). `/users` 목록 읽기는 관리자 + 권한을 켠 부관리자·학생회, `/settings/signupApproval` 쓰기(`autoApprove`·`lastBulkApprove` 포함)는 관리자만.
- **부분 갱신**: `users/$uid` 검증은 프로필 생성일 때만 `name`을 요구하고, 기존 계정의 `status`만 바꾸는 부분 갱신(여러 명을 한 번에 쓰는 multi-path `update()` 포함)은 그대로 통과합니다.
- **모양 검증(validate)**: 글·프로필·설정 등 모든 노드에 **허용 필드 목록**을 두고, 타입·길이·범위·열거값을 확인합니다. 작성자(`authorUid`·`uid`·`fromUid`·`by`)·`createdAt`·`authorRole`은 한 번 쓰이면 바꿀 수 없고, 모르는 필드는 **새로 추가할 수만 없고**(기존에 있던 값은 그대로 둠) 새로 만드는 글·기록은 필수 항목이 빠지면 거부됩니다. 범위 예: 이름 40자·제목 120자·본문 5000자·채팅 500자, `grade` 0~6·`classNum` 0~30·`number` 0~60, 하루 스크린타임 0~1440분.
- `studentIds/{학번}` 단건 읽기는 가입 전 중복 확인을 위해 허용하지만, 목록은 로그인 사용자만
- 공지·스케줄·정보·릴스·채팅은 **작성자 UID/역할을 함께 저장**하고, 작성 역할과 실제 역할이 일치해야 생성 가능(사칭 방지)
- 수정·삭제는 `admin` 전체, `subadmin`은 관리자 글 제외, `studentcouncil`은 학생 글만, 작성자는 본인 글만
- `suggestions/{uid}`는 본인과 운영진만 읽기, 답변은 운영진만
- `messages`는 관리자만 전체 읽기, 수신자는 `/inbox/{uid}` 색인이 있을 때만 해당 쪽지 읽기
- `access`는 **추가 전용**(수정·삭제 불가), 읽기는 관리자만
- 관리자 기록 보호: `/access`, `/moderation`, `/screenTime`(전체), `/bans`(목록), 관리자 프로필은 **관리자만** 조회.
  부관리자·학생회는 관리자 계정을 조회·시간제한·차단할 수 없고, 관리자가 만든 차단 기록도 볼 수 없습니다.
- 관리자가 설정한 탭(`updatedByRole: admin`)은 부관리자가 바꿀 수 없고, `/settings/tabs` 상위 쓰기도 차단됩니다.
- `ipBlocks`는 IP 차단 잠금 표시용 최소 정보만 로그인 사용자에게 공개하고, 상세 차단 기록은 관리자만 봅니다.
- 탭 기능(`chat.send` 등)과 사용자별 차단(`blocks/chat_send`)을 **규칙에서도** 확인
- 스크린타임·기간 한도·연간 학번 초기화·허용 학교는 관리자만 변경

> 규칙은 식 평가기로 **299개 시나리오**(읽기/쓰기/역할/차단/학번/쪽지/관리자 기록 보호 + 회원가입 승인 + 대기 전원 승인 multi-path + 자동 승인 + 필드 화이트리스트·타입·불변 검증)와, jsdom 하네스가 기록한 **실제 클라이언트 쓰기 3개 화면분 재생**을 확인했고,
> 화면은 jsdom 하네스로 **163개** 동작을 확인했습니다.
> 다만 이 저장소의 `database.rules.json`은 **변경할 때마다 Firebase Console에 다시 게시해야** 합니다.
> 콘솔 → Realtime Database → 규칙에 붙여넣고 **게시**해야 가입 승인·쓰기 제한이 실제로 동작합니다.
> 게시 후 콘솔의 **규칙 시뮬레이터**로 한 번 더 확인하는 것을 권장합니다.

---

## 9. 문제 해결

| 증상 | 확인 |
| --- | --- |
| 모든 요청이 `PERMISSION_DENIED` | `database.rules.json`을 **게시**했는지, 로그인했는지 |
| 가입은 되는데 화면이 비어 있음 | Realtime Database가 만들어졌는지, `firebase-config.js`의 `databaseURL` |
| 시간표가 안 나옴 | `server/` 배포 여부와 `SOP_ENDPOINTS.timetableApiUrl` |
| 관리자 콘솔 접근 불가 | Firebase Console에서 `roles/{UID} = "admin"` 값이 있는지 (대소문자 포함) |
| 학번 변경이 반영 안 됨 | 관리자 콘솔 → 학번 관리에서 **승인**했는지 |
| 가입했는데 "승인을 기다리는 중"만 보임 | 관리자 콘솔 → **회원가입 승인**에서 승인 (정상 동작) |
| 승인 탭이 안 보임 | 최신 `database.rules.json`을 **게시**했는지, 관리자 콘솔 → **승인 권한 관리**에서 그 역할이 켜져 있는지 |
| 전체 승인 버튼이 안 보임 | **관리자에게만** 보입니다 (부관리자·학생회는 개별 승인·거절만) |
| 가입하자마자 바로 들어감 | 「회원가입 승인」 탭의 **⚡ 자동 승인**이 켜져 있는지 — 끄면 다시 승인 후 이용 |
| 저장이 안 되고 "권한이 없습니다" | 최신 `database.rules.json`을 **게시**했는지, 입력이 규칙 범위(길이·형식·날짜)를 넘지 않았는지 |
| 채팅 전송이 막힘 | 관리자 콘솔 → 탭 관리의 `메시지 보내기`, 또는 학생별 탭 제한 |
| 로그인 후 빈 화면/권한 오류 | `database.rules.json`이 **게시**되었는지 확인 (게시 전에는 조회가 거부됩니다) |
| "학번이 이미 다른 계정에 등록됨" | 관리자 콘솔 → 학번 관리에서 해당 학번을 조회해 **프로필 없는 계정**이면 인덱스 해제 |

---

## 10. 라이선스

저장소의 `LICENSE`를 따릅니다. (중계중학교 학생 포털)

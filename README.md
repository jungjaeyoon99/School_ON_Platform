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
| 시간표 API (Render) | ⬜ `server/` 배포 후 `timetableApiUrl` 입력 · 배포되면 **RTDB 등록 학교 전용** |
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
| 2026-12-11 23:09 · ON톡 탭 추가 전 (`5d6dc7f`) | `backups/20261211-2309-pre-ontalk/` (작업 사본 · `.gitignore`) + git 태그 **`pre-ontalk-20261211`** + 백업 저장소 **`jungjaeyoon99/School_ON_Platform_BU`** 의 `20261211-2309-pre-ontalk/` (비공개, 커밋 `4a94f09`) | `index.html`, `js/`, `admin/`, `css/`, `database.rules.json` |
| 2026-12-12 10:10 · 규칙 게시 오류(와일드카드 중복) 수정·강화 전 (`4572feb`) | `backups/20261212-1010-pre-rules-wildcard-fix/` (작업 사본 · `.gitignore`) + git 태그 **`pre-rules-wildcard-fix-20261212`** | `index.html`, `js/`, `admin/`, `css/`, `database.rules.json` |
| 2026-12-12 11:05 · 건의함 답변·ON톡 열람·운영 기록 추가 전 (`74e1f2c`) | `backups/20261212-1105-pre-suggestions-ontalk-view/` (작업 사본 · `.gitignore`) + git 태그 **`pre-suggestions-ontalk-view-20261212`** + 백업 저장소 **`jungjaeyoon99/School_ON_Platform_BU`** 의 `20261212-1105-pre-suggestions-ontalk-view/` (비공개, 커밋 `2a1a77d`) | `index.html`, `js/`, `admin/`, `css/`, `database.rules.json` |

| 2026-12-12 12:45 · admin 전권·탭 접근 관리·admin 자동 승인 추가 전 (`f777d89`) | `backups/20261212-1245-pre-admin-tab-access/` (작업 사본 · `.gitignore`) + git 태그 **`pre-admin-tab-access-20261212`** + 백업 저장소 **`jungjaeyoon99/School_ON_Platform_BU`** 의 `20261212-1245-pre-admin-tab-access/` (비공개, 커밋 `9e661dc`) | `index.html`, `js/`, `admin/`, `css/`, `database.rules.json` |
| 2026-12-12 14:15 · 기본값 전체 OFF·권한 세분화·admin 강제 접근 전 (`ab190da`) | `backups/20261212-1415-pre-default-off-itemize/` (작업 사본 · `.gitignore`) + git 태그 **`pre-default-off-itemize-20261212`** + 백업 저장소 **`jungjaeyoon99/School_ON_Platform_BU`** 의 `20261212-1415-pre-default-off-itemize/` (비공개, 커밋 `e22ccc7`) | `index.html`, `js/`, `admin/`, `css/`, `database.rules.json` |
| 2026-12-12 16:50 · 자동 승인·대기 조회·배지 수정 전 (`ac7c318`) | `backups/20261212-1650-pre-autoapprove-pending-fix/` (작업 사본 · `.gitignore`) + git 태그 **`pre-autoapprove-pending-fix-20261212`** + 백업 저장소 **`jungjaeyoon99/School_ON_Platform_BU`** 의 `20261212-1650-pre-autoapprove-pending-fix/` (비공개, 커밋 `5c289b4`) | `index.html`, `js/`, `admin/`, `css/`, `database.rules.json` |
| 2026-12-12 16:40 · 관리자 전용 승인↔거절↔대기 상태 전환 전 (`e4d425b`) | `backups/20261212-1640-pre-admin-status-flip/` (작업 사본 · `.gitignore`) + git 태그 **`pre-admin-status-flip-20261212`** + 백업 저장소 **`jungjaeyoon99/School_ON_Platform_BU`** 의 `20261212-1640-pre-admin-status-flip/` (비공개, 커밋 `57cfff0`) | `index.html`, `js/`, `admin/`, `css/`, `database.rules.json` |
| 2026-12-12 17:10 · Render 시간표 API 학교 잠금 전 (`6706f3a`) | `backups/20261212-1710-pre-server-school-lock/` (작업 사본 · `.gitignore`) + git 태그 **`pre-server-school-lock-20261212`** + 백업 저장소 **`jungjaeyoon99/School_ON_Platform_BU`** 의 `20261212-1710-pre-server-school-lock/` (비공개, 커밋 `730c7ad`) | `server/`, `render.yaml`, `database.rules.json` (+ 사이트 파일 전체) |
| 2026-12-12 19:00 · pycomcigan 1.5 호환 수정 전 (`996cff6`) | `backups/20261212-1900-pre-pycomcigan-compat/` (작업 사본 · `.gitignore`) + git 태그 **`pre-pycomcigan-compat-20261212`** + 백업 저장소 **`jungjaeyoon99/School_ON_Platform_BU`** 의 `20261212-1900-pre-pycomcigan-compat/` (비공개, 커밋 `f7b5368`) | `server/` |
| 2026-12-12 21:50 · ON톡·전학년 채팅 규칙 완화 전 (`a636e0f`) | `backups/20261212-2150-pre-chat-rules-loosen/` (작업 사본 · `.gitignore`) + git 태그 **`pre-chat-rules-loosen-20261212`** + 백업 저장소 **`jungjaeyoon99/School_ON_Platform_BU`** 의 `20261212-2150-pre-chat-rules-loosen/` (비공개, 커밋 `d64ef84`) | `database.rules.json`, `index.html`, `js/`, `admin/`, `css/` |
| 2026-12-12 22:45 · 일반 사용자·접근 관리·ON톡 관리자 개설 수정 전 (`e5db5bc`) | `backups/20261212-2245-pre-user-access-uid-lookup/` (작업 사본 · `.gitignore`) + git 태그 **`pre-user-access-uid-lookup-20261212`** + 백업 저장소 **`jungjaeyoon99/School_ON_Platform_BU`** 의 `20261212-2245-pre-user-access-uid-lookup/` | `database.rules.json`, `index.html`, `js/`, `admin/`, `css/` |
| 2026-12-14 00:20 · 관리자 전교·전학년 스케줄 관리 · 승인 권한 관리 통합 전 (`ab1f497`) | `backups/20261214-0020-pre-admin-schedules/` (작업 사본 · `.gitignore`) + git 태그 **`pre-admin-schedules-20261214`** + 백업 저장소 **`jungjaeyoon99/School_ON_Platform_BU`** 의 `20261214-0020-pre-admin-schedules/` (비공개, 커밋 `7dd3d50`) | `database.rules.json`, `index.html`, `js/`, `admin/`, `css/` |
**원격 백업 저장소**: `https://github.com/jungjaeyoon99/School_ON_Platform_BU` (비공개).
변경 전 스냅숏을 `YYYYMMDD-HHMM-<변경이름>/` 폴더로 쌓습니다(같은 파일 + `MANIFEST.md`).
사이트로 배포되지 않는 보관용입니다.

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
| 홈 | 최신 공지 1건, 오늘의 시간표, 3일 안의 학급·전교 일정, 받은 쪽지(안 읽음 표시), 오늘 이용 시간 |
| 공지사항 | 전체 공지 목록 (관리자·부관리자·학생회 작성) |
| 시간표 | 우리 반 주간 시간표 (이번 주 / 다음 주) — 컴시간 알리미 API |
| 스케줄 | **우리 반(예: 1-2) 일정 + 전교(all) 일정** 확인·공유 — 전교 일정은 「전교」 배지로 구분하고 학생은 고칠 수 없음 (다른 반 일정은 보이지 않음) |
| 정보 공유 | 공부 팁·시험 스타일을 Padlet처럼 메모 보드(메이슨리)로 공유 |
| 문제 풀이 | 멘토&멘티 Padlet 보드로 이동 (주소는 관리자 설정) |
| 채팅 | 전학년 실시간 채팅, 메시지 즉시 삭제·시간 제한·차단 |
| ON톡 | 승인제 메신저 — 학번으로 초대(1명 이상 · 본인 포함 2명) → 전원 수락 + 관리자 허가 → 개설, 사유 있는 중지·삭제, 채팅 가능 시간 |
| 건의함 | 학생회에 건의 — **내 건의와 답변은 나만** 볼 수 있음 (답변은 작성한 운영진·역할·시각과 함께 표시) |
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

### ON톡 (승인제 메신저)
학생 포털의 **ON톡** 탭과 관리자 콘솔의 **ON톡** 섹션이 한 쌍입니다. 전학년 채팅방과는 완전히 별개이고,
모든 데이터는 `/ontalk/` 아래에만 둡니다(기존 노드는 건드리지 않음).

**개설 흐름**
1. 개설자가 방 이름을 정하고 **상대의 학번(5자리)을 1명 이상**(본인 포함 2명부터, 1:1 방 허용) 입력 → 학번으로 이름을 확인해 보여 줍니다(본인·중복·없는 학번 거부).
2. 방은 `pending` 으로 만들어지고, 초대받은 사람의 **초대함**(`/ontalk/invites/{uid}`)에 표시됩니다.
3. 초대받은 사람이 **수락**하면 참여자가 되고(`counts.accepted` +1), **거절**하면 개설자 화면에 「초대 거절」로 남습니다.
4. **관리자(또는 허가된 역할)가 승인**하고 **초대가 모두 수락**되면 `active` 로 열립니다.
   - 승인 전에 모두 수락한 경우: 승인 버튼을 누르는 순간 열립니다.
   - 수락 전에 승인한 경우: 승인만 기록되고, **마지막 수락자**가 방을 엽니다.

**상태(`state.status`)와 전이** — 모든 전이는 사유(`state.reason`, 1~200자)와 `at/by/byRole` 을 함께 씁니다.

| 전이 | 누가 |
| --- | --- |
| (개설) → `pending` | 로그인·승인된 학생 누구나 (초대 1명 이상 = 본인 포함 2명) |
| (개설) → `active` | **관리자 강제 개설**만 (`createdForce: true`) |
| `pending` → `active` | 승인이 있고 초대가 모두 수락된 상태에서, 승인자 또는 마지막 수락자 |
| `pending` → `declined` | 승인 권한자(거절) 또는 개설자(취소) |
| `pending`/`active` → `suspended` | 관리자 · (부관리자 토글 켜짐) |
| `suspended` → `active` | 관리자 · (부관리자 토글 켜짐) |
| `deleted` 이외 → `deleted` | **관리자만** (소프트 삭제, 내용 보존) |
| `deleted` → 그 외 | 불가(종결) |

**방 안에서**
- 참여자 누구나 **이름 변경** 가능(`active` 방), 이름·`nameAt`·`nameBy` 가 함께 저장됩니다.
- 메시지는 실시간이며, `active` 가 아니거나 · 방 타임아웃 중이거나 · **채팅 가능 시간** 밖이면 보낼 수 없고 그 이유가 배너로 표시됩니다.
  ("관리자에 의해 중지되었습니다: 사유", "이 채팅방은 2026-12-12 오후 9:30까지 타임아웃 상태입니다 (사유)", "지금은 채팅 가능 시간이 아닙니다 (09:00–21:00)")
- 관리자가 중지·삭제하면 참여자 모두에게 **사유**가 보입니다(방을 나가지 않고도 확인 가능).

**관리자 콘솔 → ON톡**
- **방 목록**: 이름 · 참여자(이름/인원) · 마지막 대화 · 상태 · 생성일 · 개설자. 상태 필터 · 방 이름/참여자 검색.
- **보기 (관리자 전용)**: 방마다 **「보기」** 를 누르면 그 방의 대화(`/ontalk/messages/{roomId}`)를 **실시간**으로 봅니다. 새 메시지가 바로 나타나고, 각 메시지에서 **삭제**(소프트 삭제 · 복구 가능)하거나 **발신자 제한**(시간 제한·차단, 사유 필수)을 할 수 있습니다. `subadmin`·`studentcouncil`에게는 이 버튼이 없고, **규칙에서도** 비참여자의 메시지 읽기와 메시지 삭제는 `admin`만 허용됩니다.
- **개설 승인 대기** 목록에서 **승인 / 거절**(사유). 승인은 `/ontalk/rooms/{id}/approval` 에 기록됩니다.
- **중지 / 해제 / 삭제**(사유 필수, 모달) · **타임아웃**(10분~24시간, 해제 포함).
- **⚡ 자동 개설 허가**: `/ontalk/settings/autoApprove`. 켜면 새 방이 승인 없이 개설됩니다(초대 수락은 그대로 필요).
- **권한 토글**: `/ontalk/settings/roles/{subadmin|studentcouncil}` (관리자만).
  - `subadmin`: 토글이 켜져 있으면 **승인 + 중지/해제**, **삭제는 불가**.
  - `studentcouncil`: 토글이 켜져 있으면 **개설 승인만**.
  - 토글이 꺼진 역할은 ON톡 메뉴 자체가 보이지 않습니다(규칙에서도 거부).
- **채팅 가능 시간**(관리자 전용): `/ontalk/settings/chatHours` = `{enabled, startMin, endMin}`. KST 기준이고 **자정을 넘는 창**(22:00–02:00, 즉 1320–120)도 지원합니다. 시작=종료면 24시간.
- **이용 제한**: `/ontalk/restrictions/uids/{uid}` · `/ontalk/restrictions/ips/{ipKey}` (사유 필수). 제한된 학생은 개설·수락·발화가 막히고 「채팅방을 만들거나 수락할 수 없습니다: 사유」가 보입니다.
  - UID 제한은 **보안 규칙에서도** 강제됩니다. IP 제한은 앱이 접속 IP(api.ipify.org)를 확인해 적용합니다 — 규칙은 접속 IP를 알 수 없습니다.
- **강제 개설**(관리자): 학번·UID·이름으로 찾아 **2명 이상** 고르면(관리자는 참여자가 아니어도 됨) 초대·승인 없이 바로 `active` 방을 만듭니다(`createdForce`, `/moderation` 기록).
- 모든 운영 동작(승인·거절·중지·해제·삭제·타임아웃·강제 개설·제한/해제·설정)은 `/moderation` 에 `ontalkRoom*` 타입으로 남습니다.

### 관리자 콘솔 섹션
개요 · **회원가입 승인** · **건의함** · **ON톡** · 공지사항 · **스케줄 관리** · 탭 관리 · 학번 관리 · 접근 관리 · **운영 기록** · 시간표 설정 · 학생별 탭 제한 ·
쪽지 전송 · 계정 조회 · 릴스 도메인 · 스크린타임 · 설정 · **권한 관리**.
권한이 없는 섹션은 **아예 렌더링되지 않습니다.**

- **권한 관리** (관리자 전용): **회원가입 승인**·콘솔 탭 접근·**동작 권한**을 한 화면에서 역할별로 정합니다(탭마다 토글을 흩어 두지 않음). 2026-12-14부터 예전의 독립 탭 「승인 권한 관리」 를 이 화면 안의 **회원가입 승인 카드**로 합쳤습니다(역할별 승인 토글 + ⚡ 자동 승인 스위치, 저장 위치는 `/settings/signupApproval/...` 그대로).
  - **회원가입 승인 카드**: `admin` 은 항상 승인(끌 수 없음), `subadmin`·`studentcouncil` 만 켜고 끕니다. 끄면 그 역할은 「회원가입 승인」 탭이 사라지고 규칙에서도 승인 쓰기가 거부됩니다. ⚡ 자동 승인도 같은 카드에서 켜고 끕니다.
  - **콘솔 접근**: 탭을 볼 수 있는 역할. `admin` 은 **항상 접근**하고 끌 수 없습니다.
  - **운영 권한(동작)**: 탭 접근과 별개로 실제 행동을 켜고 끕니다 — **공지사항 전송**, 건의함 답변, ON톡 개설 승인, ON톡 중지·해제, **학번 변경·승인**, 계정·IP 차단, 이용 시간 제한, 운영 기록 열람. (회원가입 승인·거절은 위의 **회원가입 승인 카드**에 있습니다.)
  - **관리자 전용(고정)**: 권한 설정 화면 자체, 접속 기록 조회, 학급·학년 제한, ON톡 대화 열람·방 삭제, 역할 변경 — 토글 자체를 만들지 않고 `—` 로 표시합니다.
  값은 `/settings/adminTabAccess/{키}/{역할}` 또는 기존 권한 노드(`signupApproval`·`suggestionReply`·`moderationView`·`ontalk/settings/roles`)에 저장되고 **관리자만 쓸 수 있으며**, 접속 중인 부관리자·학생회 화면에는 **새로고침 없이 실시간**으로 반영됩니다(탭이 나타나고 사라지며, 보던 탭이 닫히면 첫 화면으로 이동). 값이 없으면 기본값을 따르고 ↺ 로 되돌립니다. 탭을 끄거나 동작 권한을 끄면 해당 데이터 쓰기도 규칙에서 함께 막힙니다(공지·학번·차단·탭 관리·건의 답변·운영 기록·시간 제한). 지금까지 관리자 전용이던 탭(쪽지·계정 조회·스크린타임·시간표 설정·릴스 도메인·설정·학생별 탭 제한)은 **부관리자에게 명시적으로 열었을 때만** 데이터 권한이 열리고(기본 꺼짐), **학생회에는 열 수 없습니다**.

- **회원가입 승인**: 대기 중인 가입 신청을 최신순으로 보여 주고(이름·학번·가입 시각·UID 복사), **승인** / **거절**(사유 입력)을 처리합니다. 최근 승인·거절 기록도 함께 보입니다. 왼쪽 메뉴에 대기 인원 배지가 붙습니다. **관리자에게만** 「대기 중 N명 전체 승인」 버튼과 ⚡ 자동 승인 스위치가 보입니다(부관리자·학생회는 개별 승인·거절만).
- **상태 되돌리기 (관리자 전용 · 2026-12-12)**: 「최근 승인·거절」 목록과 **계정 찾기** 결과에서 관리자는 계정을 **승인 · 거절 · 대기** 사이에서 자유롭게 바꿉니다 — 거절된 계정에는 **승인으로 · 대기로**, 승인된 계정에는 **거절로 · 대기로** 버튼이 붙습니다. **대기로** 되돌리면 거절 사유를 지우고, 학번 5자리가 있는 계정은 승인 명단(`/signupPending`)에 다시 올라가 「승인 대기」에 보입니다(자동 승인이 켜져 있으면 다음 로그인에 다시 승인될 수 있음을 확인 창에서 알립니다). **관리자 계정은 거절·대기로 바꿀 수 없습니다**(버튼 자체가 없고 규칙도 거부). 부관리자·학생회에게는 이 버튼이 **보이지 않고**, 규칙도 직원에게는 `pending → approved/rejected` 만 열어 두어 우회할 수 없습니다.
- **건의함** (답변 권한이 있는 역할): 학생이 보낸 건의를 최신순으로 보고 **답변 작성·수정**·소프트 삭제합니다. 답변은 건의한 학생에게만 보이고, `대기/완료/삭제` 필터와 검색이 있습니다. **관리자만** 「건의 답변 권한(역할별)」 토글을 봅니다 — `admin`은 항상 켜져 있고 `subadmin`·`studentcouncil`만 켜고 끌 수 있으며, 끈 역할은 메뉴 자체가 사라지고 규칙에서도 답변이 거부됩니다. 상위 역할이 쓴 건의·답변은 잠금(🔒)으로 표시되고 수정·삭제할 수 없습니다.
- **운영 기록** (관리자 · 토글을 켠 부관리자): `/moderation` 감사 로그를 **실시간**으로 봅니다. 관리자는 모든 기록을, 부관리자는 **관리자가 아닌 사람의 기록만** 봅니다(관리자의 활동은 구조적으로 보이지 않음). **학생회·학생은 항상 볼 수 없습니다.** 관리자에게만 「부관리자 열람 허용」 스위치(`/settings/moderationView/subadmin`, 기본 꺼짐)가 보입니다.
- **스케줄 관리** (관리자 · 권한을 받은 부관리자·학생회): 관리자 콘솔에서 **전교(all) · 전 학년(1·2·3학년) · 전 반(1~12반)** 을 골라 일정을 **조회·추가·수정·삭제(소프트)·복구**합니다. 범위는 `전교 / 학년·반 / 전 학년·전 반(전체 보기)` 세 가지로 고르고, 저장 위치는 학생 포털과 같습니다(`/schedules/{학년-반}/{키}`, 전교는 `/schedules/all`). 학년·반은 데이터가 아니라 **학급 키** 기준이라 1-1 … 3-12 어디든 열립니다. 추가·수정·삭제는 「권한 관리 → 콘솔 접근 → **스케줄 관리**」 를 켠 부관리자·학생회도 할 수 있고(기본 꺼짐), `admin` 은 언제나 가능합니다. 학생 포털의 스케줄·홈 3일 일정에는 전교 일정이 「전교」 배지로 함께 나옵니다.

### 권한 체계
`admin > subadmin > studentcouncil > user`
관리자(admin)의 활동·기록은 다른 관리자(부관리자·학생회)가 **조회·수정·삭제·제한할 수 없습니다.** 역할 변경은 Firebase Console에서만 가능합니다.
**admin 은 `/roles` 를 뺀 모든 정의된 노드를 읽고 쓸 수 있고**, 어떤 역할도(다른 admin 포함) admin 계정에 차단·시간 제한·탭 제한·ON톡 제한을 걸 수 없습니다. 반대로 **규칙에 없는(만들어지지 않은) 경로**는 admin 도 쓸 수 없습니다.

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
| 전교·전학년 스케줄 조회·추가·수정·삭제 (2026-12-14) | O | △(권한 관리에서 켤 때) | △(권한 관리에서 켤 때) | — (자기 반만 읽고 씀 · 전교는 읽기만) |
| 승인·거절·대기 상태 되돌리기 (2026-12-12) | O | — | — | — |
| ON톡 개설 승인 | O | △(ON톡 토글 켤 때) | △(ON톡 토글 켤 때) | — |
| ON톡 중지·해제·타임아웃 | O | △(ON톡 토글 켤 때, **관리자 개설 방 제외**) | — | — |
| ON톡 삭제 | O | — | — | — |
| ON톡 대화 열람·메시지 삭제 | O | — | — | — |
| 건의 답변 | O | △(답변 권한 켤 때) | △(답변 권한 켤 때) | — |
| 운영 기록 열람 | O | △(관리자 토글 켤 때, 관리자 기록 제외) | — | — |
| ON톡 채팅 가능 시간·이용 제한·강제 개설 | O | — | — | — |
| 쪽지 전송 | O | △(권한 관리에서 열 때) | △(권한 관리에서 열 때) | — |
| 계정 조회(전체 목록) | O | △(열 때) | △(열 때) | — |
| admin 계정 제한(차단·시간·탭·ON톡) | — | — | — | — |

낮은 권한은 높은 권한이 만든 공지·메시지를 **수정·삭제·덮어쓸 수 없습니다**(규칙과 UI 양쪽에서 차단).

---

## 3. 주요 동작

- **admin 은 가입 즉시 스스로 승인**: `roles/{uid}` 가 `admin` 인 계정은 가입할 때와 로그인할 때 모두 `status: "approved"` 로 스스로 승인됩니다(`statusBy`·`approvedBy` = 본인 UID, `statusByRole`·`approvedByRole` = `admin`). 자동 승인이 꺼져 있어도, 관리자가 콘솔에서 역할을 먼저 준 뒤 가입해도 대기 화면에 걸리지 않습니다. 규칙도 `roles/{uid} === 'admin'` 인 본인의 `approved` 생성·전환만 허용하고, 일반 학생의 자기 승인은 그대로 거부합니다.
- **관리자 권한 관리**: `/settings/adminTabAccess/{키}/{역할}` 하나로 콘솔 탭 접근과 동작 권한을 정합니다(관리자만 쓰기, 직원은 읽기). 접속 중인 화면은 `onValue` 구독으로 즉시 반영되고, 탭/동작을 끄면 규칙도 해당 데이터 쓰기를 거부합니다. 승인·답변·운영 기록·ON톡 승인은 기존 권한 노드를 그대로 읽고 씁니다(출처 하나).
- **회원가입 승인**: 가입 프로필은 `status: "pending"` 으로만 만들 수 있고, `approved`/`rejected` 로 바꾸는 것은 관리자 또는 권한을 켠 부관리자·학생회만 가능합니다(`/settings/signupApproval/roles/{role}`). 예외는 **자동 승인이 켜져 있을 때**뿐입니다 — ① 가입 생성부터 `approved`(`/settings/signupApproval/autoApprove === true`) ② 가입 중 경합·규칙 게시 전 가입으로 `pending` 이 남았으면 **로그인할 때 본인이 한 번 스스로 승인**(pending → approved, `approvedByRole: "auto"`, `autoApproved: true`). 거절된 계정은 자가 승인되지 않고, 남의 승인은 그대로 거부됩니다.
- **상태 전환 경계 (2026-12-12)**: `pending → approved/rejected` 는 관리자 또는 **승인 권한과 승인 탭을 함께 켠** 부관리자·학생회만. **되돌리기(`rejected → approved`, `approved → rejected`, `approved/rejected → pending`)는 `admin` 만** 가능하고, 부관리자·학생회의 되돌리기 쓰기는 **규칙에서 거부**됩니다(화면에도 버튼이 없습니다). `admin` 계정(`roles/{uid} === 'admin'`)은 어떤 역할도 `rejected`·`pending` 으로 만들 수 없습니다. `pending` 으로 되돌리면 앱은 `status: "pending"`·`statusBy`·`statusByRole`·`statusUpdatedAt` 을 쓰고 `rejectReason` 을 지우며, 학번이 있으면 `/signupPending/{uid}` 행을 다시 만들어 부관리자·학생회의 대기 명단과도 맞춥니다(지난 `approvedAt`·`approvedBy` 는 기록으로 남습니다 — 규칙이 그 필드의 삭제를 허용하지 않습니다).
- **승인 대기 목록은 `/users` 기준**: admin 은 `/users` 의 `status: "pending"` 전체를 봅니다 — **학번을 아직 등록하지 못한 계정도 포함**됩니다(예전에는 빠져서 "대기 계정이 조회되지 않는다"로 보였습니다). 사이드바의 숫자 배지와 「회원가입 승인」 목록은 **같은 목록**(`pendingList`)을 쓰고, 승인·거절로 `/users` 에서 대기 상태가 사라지면 `/signupPending` 의 유령 행(이미 승인·거절됐거나 지워진 계정)을 admin 이 자동으로 지워 배지가 남지 않습니다. 목록이 비어 있어도 **계정 찾기(학번 5자리 또는 UID)** 로 바로 승인·거절할 수 있고, 「계정 조회」 표에는 **가입 상태** 열과 승인 버튼이 있습니다.
- **계층 보호(admin > subadmin > studentcouncil > user)**: 낮은 역할은 **자기보다 높은(또는 같은) 역할의 계정·내용·활동**을 바꿀 수 없습니다. `/users/{uid}`·`/studentIds`·`/studentIdRequests` 쓰기는 대상의 실제 역할을 보고, 이용 제한(`timeoutUntil`)·차단(`/bans`)·탭 제한(`blocks`)도 같은 기준입니다. 관리자가 만든 ON톡 방은 `subadmin`이 중지·타임아웃·거절할 수 없고, 관리자의 감사 기록(`/moderation`)은 부관리자에게 **읽기 자체가 거부**됩니다. 화면에서도 잠금 표시로 먼저 막습니다(방어 이중화).
- **건의함 답변**: 답변은 `reply: {text, byUid, byRole, byName, at}`로 저장되고 `status`가 `answered`가 됩니다. `byUid`는 지금 로그인한 사람, `byRole`은 그 사람의 실제 역할과 같아야 하며(위장 거부), `at`은 `now - 5분 ~ now + 1분` 안이어야 합니다. 답변 권한은 `/settings/suggestionReply/roles/{subadmin|studentcouncil}`(관리자만 쓰기)로 정해지고, 상위 역할이 쓴 답변은 낮은 역할이 덮어쓸 수 없습니다.
- **운영 기록 열람 범위**: `/moderation`은 **관리자 전용**입니다. 규칙은 목록을 필터링할 수 없으므로, 관리자가 아닌 사람의 기록은 같은 모양으로 `/moderationStaff`에 한 번 더 남기고, 부관리자는 토글(`/settings/moderationView/subadmin`)이 켜졌을 때 **`/moderationStaff`만** 읽습니다 — 관리자 기록이 있는 노드 자체를 읽을 수 없어 구조적으로 보이지 않습니다. (기존에 `/moderation`에 쌓인 부관리자·학생회 기록은 관리자 전용 노드에 남아 있고, 사본은 이 변경 이후 기록부터 쌓입니다)
- **소프트 삭제**: 모든 글·메시지는 `deleted: true`, `deletedBy`, `deletedByRole`, `deletedAt`로 표시만 하고, 관리자는 흐리게(45%) 보며 복구할 수 있습니다. **하드 삭제는 규칙에서 거부됩니다** — 공지·채팅·스케줄·정보·릴스·건의·ON톡 방·ON톡 메시지 모두 `newData.exists()` 가 필요해, 관리자도 레코드를 지울 수 없고 소프트 삭제만 할 수 있습니다. (지우는 것은 `/bans`·`/studentIds`·`/restrictions`·`/settings` 같은 색인·설정 노드뿐입니다)
- **학번**: 5자리(학년·반·번호, 예 `10224`). 가입 시 `/studentIds/{학번}: uid` 인덱스로 중복을 막고, 변경은 관리자 승인(`/studentIdRequests/{uid}`)이 필요합니다. 연간 일괄 변경 요청도 지원합니다.
- **스크린타임**: 하루 한도 또는 기간 한도(예: 시험기간 10분)를 두고, 초과하면 잠금 화면에서 학생이 **자발적 시간 추가**를 할 수 있습니다(최대치 설정 가능). 기록은 `/screenTime/{uid}/{YYYY-MM-DD}`.
- **접근 기록**: 방문 시 IP(api.ipify.org, 실패 시 `unknown`)·UID·학번·시각을 `/access`에 **추가 전용**으로 남기고 관리자만 조회합니다.
- **쪽지**: 받는 사람별 `/inbox/{uid}` 색인을 함께 기록해, 받은 사람만 내용을 읽을 수 있습니다.
- **채팅**: 최근 200개를 실시간 구독하며, 관리 권한자는 메시지 안에서 바로 삭제·시간 제한·차단할 수 있습니다.
- **시각 위조 금지**: 글·채팅·스케줄·정보·릴스·건의·프로필·ON톡 방의 `createdAt`, ON톡 메시지의 `at` 은 **쓰는 순간 `now - 5분 ~ now + 1분`** 안이어야 하고, 그 뒤에는 바뀌지 않습니다(불변). 상태·초대·타임아웃의 시각은 같은 창으로 갱신됩니다. 몇 년 전으로 backdate 하거나 미래로 예약하는 쓰기는 거부됩니다.
- **차단·시간제한도 규칙에서**: UID 차단(`/bans/uid`, `until: 0` = 영구)이나 로그인 시간 제한(`/users/{uid}/timeoutUntil`)이 살아 있는 계정은 ON톡 방 개설·초대 수락·메시지 전송이 규칙에서 거부됩니다(만료된 차단·제한은 통과).
- **ON톡**: 방·메시지·설정·제한은 모두 `/ontalk/` 아래에 있습니다. 방 목록은 **내 방 색인**(`/ontalk/userRooms/{uid}`)으로 찾고, 방 하나를 읽으려면 그 방의 `members` 에 있어야 합니다(색인만으로는 내용을 볼 수 없음). 채팅 가능 시간과 방 타임아웃은 **규칙이 `now` 로 직접** 확인해 거부하므로, 화면을 우회한 쓰기도 막힙니다. 최소 초대 인원은 `js/core.js` 의 `ONTALK_MIN_INVITEES = 1`(본인 포함 2명) 한 줄로 바꿀 수 있고, 규칙의 `counts.invites >= 1` 도 함께 맞춰야 합니다(0 = 혼자 방은 거부).
같은 이유로 메시지의 `role` 은 계정의 실제 역할과 일치해야 하고(사칭 거부), 방의 `createdByRole` 도 실제 역할과 같아야 하며, 초대·멤버는 본인 또는 개설자·관리자만 건드릴 수 있습니다.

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
2. Render → Environment 에 **`FIREBASE_SERVICE_ACCOUNT_JSON`**(서비스 계정 키 JSON 한 줄)을 넣는다
   — 없으면 시간표를 RTDB 에 쓸 수 없어 동기화가 503 으로 닫힌다. (`server/README.md` 절차)
3. 배포가 끝나면 `https://<이름>.onrender.com` 주소 확인
4. 그 주소를 `firebase-config.js`의 `SOP_ENDPOINTS.timetableApiUrl`에 입력

- **RTDB 스냅숏(v3.0.0)**: 학생 화면은 Render 를 직접 부르지 않는다. Render 가 컴시간에서 가져와
  Firebase RTDB `/timetable` 에 써 두면 모든 학생 화면이 그 값을 읽는다 — Render 가 잠들어도 시간표는 뜨고,
  컴시간 서버도 덜 두드린다. 동기화는 `manualCooldownMin`(기본 3분) 쿨다운을 **서버가** 강제한다.
- 학생 화면의 「데이터 가져오기」는 쿨다운 안이면 Render 를 부르지 않고 남은 시간을 알려 주고,
  스냅숏이 오래됐거나(`autoMaxAgeMin`, 기본 120분) 매일 기준 시각(`dailyRefreshTime`, 기본 07:30 KST)을
  지나면 탭을 열 때 조용히 한 번 동기화한다. 이 세 값은 **admin 전용** 설정이다(`/settings/timetableApi`).
- **수기 수정**: 관리자 콘솔 → 시간표 설정에서 admin(항상)과 `timetable_edit` 권한을 켜 둔 부관리자가
  학년·반·요일·교시의 과목·선생님을 직접 고칠 수 있다(학생회는 불가 · 규칙에서도 거부).
  저장하면 `updatedBy`·`updatedByRole`·`updatedAt`·`manualEdited` 가 함께 기록된다.
- **등록 학교 잠금 (v2.1.0)**: 배포된 주소는 누구나 부를 수 있으므로, API는
  Firebase RTDB `/settings/schoolName`(관리자 콘솔 → 시간표 설정 → 기본 학교)에 등록된 **학교 하나**만 조회합니다.
  - 다른 학교를 넘기면 **403**, 등록 학교를 확인할 수 없으면(RTDB 미설정·실패·값 없음) **503** 으로 닫힙니다.
  - 게시 전이거나 비밀 값을 쓰려면 Render 환경변수 `FIREBASE_DB_SECRET`(레거시 database secret) 또는
    `REGISTERED_SCHOOL`(고정값)로도 됩니다. `/api/schools` 는 등록 학교만 돌려주고,
    관리자 ID 토큰이 있을 때만 전체 검색을 엽니다.
- 무료 플랜은 잠들면 첫 응답이 느릴 수 있습니다(스냅숏 방식이라 학생 화면은 영향 없음).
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
│   ├── main.py                 엔드포인트 (/api/timetable/sync · /api/timetable · /api/schools)
│   ├── school_guard.py         등록 학교 잠금 (RTDB /settings/schoolName 읽기·캐시)
│   ├── timetable_sync.py       컴시간 → RTDB `/timetable` 스냅숏 (쿨다운·변환)
│   ├── firebase_client.py      firebase-admin 연결 (서비스 계정으로 규칙 통과)
│   ├── test_main.py            pytest — 잠금·동기화·쿨다운
│   └── requirements.txt / requirements-dev.txt / README.md
├── render.yaml                 Render Blueprint
└── README.md
```

---

## 8. 보안 규칙 요약 (`database.rules.json`)

- 루트 기본값은 읽기/쓰기 모두 거부, 노드별로만 허용 — **admin 도 규칙에 없는 경로는 쓸 수 없습니다**(`$other` 미지의 키도 admin 이라고 열지 않음)
- **시간표 API 학교 잠금(v2.1.0)**: 조회는 RTDB `/settings/schoolName` 에 등록된 학교 하나로 제한되고(다른 학교 403, 확인 불가 503), `/settings` 는 지금처럼 로그인해야 읽힙니다. Render 는 서비스 계정으로 이 값을 읽습니다.
- **시간표 스냅숏(`/timetable`, v3.0.0)**: 읽기는 로그인한 사용자만(`auth != null`). 쓰기는 `admin` 또는 `adminTabAccess/timetable_edit/subadmin === true` 인 부관리자만 가능하고, **Render 는 서비스 계정(관리자)이라 규칙을 통과해 씁니다**. 칸마다 `lesson`(1~40자)·`teacher`(≤20자)만 허용하고, `updatedBy === auth.uid`, `updatedAt` 은 `now`-5분~+1분, `updatedByRole` 은 실제 역할과 같아야 합니다. 학생회(`studentcouncil: true`)는 `timetable_edit` 토글 자체가 없고 규칙도 거부합니다.
- **자동 갱신 정책(`/settings/timetableApi`, v3.0.0)**: 읽기 로그인 사용자, 쓰기 **admin 전용**. `manualCooldownMin` 1~1440, `autoMaxAgeMin` 1~10080, `dailyRefreshTime` `^([01][0-9]|2[0-3]):[0-5][0-9]$` 만 허용합니다.
- **시간표 API 학교 잠금(v2.1.0)**: 조회는 RTDB `/settings/schoolName` 에 등록된 학교 하나로 제한되고(다른 학교 403, 확인 불가 503), `/settings` 는 지금처럼 로그인해야 읽힙니다.
- **admin 전권(roles 제외)**: `roles/{uid} === 'admin'` 은 `/messages`(목록·단건)·`/messages/{id}/readBy/{uid}`·`/access`(삭제·정리 포함)·`/studentIdRequests/{uid}`·`/ipBlocks`(목록)·`/settings`·`/bans`·`/restrictions` 등 **정의된 모든 노드**를 읽고 쓸 수 있습니다. `/roles` 는 `".write": false` 그대로입니다
- **관리자 권한(`/settings/adminTabAccess/{키}/{역할}`)**: 쓰기는 admin 만, 읽기는 직원만. 값은 **boolean 만** 허용하고 키는 화이트리스트입니다. **2026-12-12부터 모든 권한의 기본값은 꺼짐(OFF)** — 값이 없으면(null) 거부이고, `=== true` 로 저장된 권한만 적용됩니다. admin 행 자체가 없어 admin 은 언제나 허용입니다.
  - 콘솔 탭(보기): `overview`·`approvals`·`suggestions`·`ontalk`·`notices`·**`schedules`**·`studentids`·`access`·`tabs`·`messages`·`audit`(+ 부관리자 전용 `timetable`·`reels`·`screentime`)
  - 동작(권한): `notices_send`(작성)·`notices_edit`(수정)·`notices_delete`(삭제·복구)·`approvals_status`·`suggestions_reply`·`suggestions_delete`·`studentids_index`(학번 색인 수정)·`studentids_requests`(변경 요청 처리)·`access_ban`·`access_timeout`·`ontalk_approve`·`ontalk_suspend`·`ontalk_restrict`·`schedule_moderate`·`info_moderate`·`chat_moderate`·`reels_moderate`·`audit`
  - **학생회(studentcouncil)가 켤 수 없는 키**(`—`): `tabs`·`timetable`·`userlimits`·`accounts`·`reels`·`screentime`·`settings`·`messages`·`access_ban`·`access_timeout`·`ontalk_suspend`·`ontalk_restrict`·`audit`·`notices_delete`·`suggestions_delete`·`studentids_index`·`schedule_moderate`·`info_moderate`·`chat_moderate`·`reels_moderate`. `.validate` 가 `studentcouncil: true` 쓰기 자체를 거부하고, 데이터 규칙에도 학생회 분기를 두지 않습니다(설정을 우회해도 동일).
  - 값을 지우면(↺) 다시 **꺼짐**입니다(기본값 = OFF).
- **스케줄(`/schedules`, 2026-12-14 강화)**: 학생은 **자기 반(학년-반)과 전교(`all`)만 읽고**, 루트(`/schedules`)는 읽지 못합니다(예전에는 로그인만 하면 모든 반을 읽었음). 쓰기는 세 갈래뿐입니다 — (a) `admin`, 또는 `adminTabAccess/schedules/{역할} === true` 인 부관리자·학생회: **모든 학급·전교(all)** 추가/수정/소프트 삭제/복구, (b) 학생 본인: 자기 반에만 추가 + 자기 글만 수정·삭제(생성 시 `authorUid === auth.uid`, `authorRole` = 실제 역할, `tabs/schedule/features/write !== false`), (c) `schedule_moderate` 를 켠 부관리자: 남의 글 소프트 삭제(관리자 글 제외). 하드 삭제는 여전히 모든 역할에서 거부(`newData.exists()`), `authorUid`·`createdAt`·`authorRole` 은 생성 뒤 불변, 미지의 필드는 추가 불가입니다. 승인 전(pending·rejected) 계정은 읽기·쓰기 모두 거부됩니다.
- **권한의 데이터 반영**: 탭/동작을 켜지 않으면 규칙에서도 그 역할의 쓰기가 거부됩니다 — 공지(작성·수정·삭제 분리)·학번(색인/요청 분리)·차단/시간 제한·건의 답변/삭제·ON톡 승인/중지/제한·스케줄·정보·채팅·릴스 운영·쪽지·탭 관리·스크린타임·시간표·릴스 도메인. 관리자 전용이던 탭은 **부관리자에게 명시적으로 `true` 일 때만** 열립니다(학생회 불가).
- **admin 강제 접근**: 어떤 권한 설정·차단·시간 제한·탭 제한도 admin 을 막지 못합니다. `/settings/adminTabAccess` 에는 `admin` 키를 쓸 수 없고(`$role` validate), 모든 데이터 규칙의 admin 분기는 설정을 보지 않습니다. admin 프로필·역할·학번·요청은 admin 만 읽고 쓸 수 있으며, **admin 의 학번은 그 admin 본인만** 바꿀 수 있습니다(다른 admin 포함 거부).
  - `/users` 목록과 `/roles` 목록은 **admin 만** 읽습니다(각자는 `/roles/{uid}` 로 자기 역할만). 부관리자·학생회는 필요한 계정만 단건으로 읽고, admin 프로필 읽기가 거부되므로 관리자 행은 화면에서 감춥니다.
- **가입 대기 명단 `/signupPending/{uid}`**: 부관리자·학생회가 승인 화면에서 보는 최소 정보(이름·학번·이메일·가입시각·상태). 가입 시 본인이 `pending` 으로 만들고, 승인/거절하면 지웁니다. 읽기는 승인 권한+승인 탭이 켜진 역할과 admin 만입니다.
- **admin 계정 제한 금지**: `bans/uid/{admin}`·`timeoutUntil`·`blocks`·`blockedTabs`·`ontalk/restrictions/uids/{admin}` 은 **admin 자신을 포함해 누구도** 만들 수 없고, admin 프로필은 삭제할 수 없습니다(해제·0으로 초기화는 허용). admin 계정을 `rejected` 또는 `pending` 으로 바꾸는 것도 거부됩니다
- **admin 가입 자기 승인**: 프로필 생성·상태 전환에서 `status: "approved"` 는 `roles/{uid} === 'admin'` 인 본인에게만 추가 허용(자동 승인 여부와 무관). 일반 학생은 `autoApprove === true` 일 때만 생성 시 승인되고, **이미 `pending` 인 본인 계정도 `autoApprove === true` 이면 한 번 `approved` 로 올릴 수 있습니다**(`data.val() === 'pending'` → `approved`). `rejected` 에서는 올릴 수 없고, `approvedBy` 는 본인 UID 로 고정됩니다(남의 이름으로 승인 불가)
- **학생 프로필 삭제 금지**: `/users/{uid}` 통째 삭제는 admin 만, admin 프로필은 불가. 학생이 자기 `blocks` 노드를 지워 제한을 푸는 우회도 막았습니다(`blocks`·`blockedTabs` validate)
- **학번 선점 금지**: 이미 학번이 있는 학생은 다른 빈 학번을 추가로 차지할 수 없습니다(본인 학번 재등록만 허용)
- `roles`는 **클라이언트에서 쓸 수 없음**(관리자 포함). Firebase Console에서만 변경 — 앱은 읽기만 합니다
- `studentIds`는 **비어 있을 때 본인 UID로만** 1회 등록(중복 방지), 해제·재할당은 관리자·부관리자·학생회. 값은 UID 모양(영숫자·`_`·`-` 6~64자)만, 단건 읽기도 **로그인 사용자만**(비로그인 중복 조회 차단)
- **회원가입 승인**: 프로필 생성은 `status: "pending"` 필수(승인된 상태로 만들거나 `status`를 빼고 만들 수 없음) — 단, **자동 승인이 켜져 있으면**(`/settings/signupApproval/autoApprove === true`) 가입 생성만 `approved` 허용. 같은 이유로 대기로 남은 본인 계정의 **pending → approved 자가 복구**도 `autoApprove === true` 일 때만 허용(거절 계정은 불가). `pending → approved/rejected` 는 관리자 또는 **승인 권한과 승인 탭을 함께 켠** 부관리자·학생회만, 남의 계정은 불가. **되돌리기(`rejected → approved`, `approved → rejected`, `approved/rejected → pending`)는 `admin` 만** — 직원(subadmin·studentcouncil)의 되돌리기 쓰기는 규칙이 거부하고, `admin` 은 `pending` 도 쓸 수 있습니다. `admin` 계정(`roles/{uid} === 'admin'`)은 `rejected`·`pending` 으로 만들 수 없습니다. 승인 전 계정은 채팅·공지·스케줄·정보·릴스·건의 **쓰기가 거부**(읽기는 그대로). `/users` 목록 읽기는 **admin 만**, `/settings/signupApproval` 쓰기(`autoApprove`·`lastBulkApprove` 포함)는 관리자만. `/signupPending/{uid}` 는 본인이 `pending` 으로 만들고, 승인·거절된 뒤에는 본인도 자기 행을 지울 수 있습니다(유령 행 방지). 관리자는 `pending` 으로 되돌릴 때 이 행을 다시 만들 수 있습니다(학번 일치 필수).
- **부분 갱신**: `users/$uid` 검증은 프로필 생성일 때만 `name`을 요구하고, 기존 계정의 `status`만 바꾸는 부분 갱신(여러 명을 한 번에 쓰는 multi-path `update()` 포함)은 그대로 통과합니다.
- **모양 검증(validate)**: 글·프로필·설정 등 모든 노드에 **허용 필드 목록**을 두고, 타입·길이·범위·열거값을 확인합니다. 작성자(`authorUid`·`uid`·`fromUid`·`by`)·`createdAt`·`authorRole`은 한 번 쓰이면 바꿀 수 없고, 모르는 필드는 **새로 추가할 수만 없고**(기존에 있던 값은 그대로 둠) 새로 만드는 글·기록은 필수 항목이 빠지면 거부됩니다. 범위 예: 이름 40자·제목 120자·본문 5000자·채팅 500자, `grade` 0~6·`classNum` 0~30·`number` 0~60, 하루 스크린타임 0~1440분.
- `studentIds/{학번}` 단건 읽기는 가입 전 중복 확인을 위해 허용하지만, 목록은 로그인 사용자만
- **건의함 답변**: `suggestions/{uid}/{id}` 쓰기는 작성자 본인(생성) 또는 **답변 권한을 켠 역할**만, 그리고 **자기보다 높은 역할이 쓴 건의**는 불가입니다. `reply`는 `text`·`byUid`·`byRole`·`at`를 모두 요구하고 `byUid === auth.uid`, `byRole`은 실제 역할, `at`은 최근 5분 창이며, 기존 답변의 `byRole`보다 낮은 역할은 덮어쓸 수 없습니다.
- **운영 기록 분리**: `/moderation` 읽기는 `admin`만, 쓰기는 운영진(자기 UID로만) — 수정·삭제 불가. `/moderationStaff` 읽기는 `admin` 또는 (토글이 켜진 `subadmin`), 쓰기는 `subadmin`·`studentcouncil`이 **자기 UID·자기 역할로만** 추가할 수 있고(관리자 역할 위장 거부) 수정·삭제는 불가합니다. `at` 인덱스가 있어 실시간 조회가 됩니다.
- **계층 보호**: `/users/{uid}`·`/studentIds/{학번}`·`/studentIdRequests/{uid}` 쓰기는 대상의 실제 역할이 자기보다 낮을 때만, `/users/{uid}/timeoutUntil`·`blocks`·`blockedTabs`·`timeoutBy`도 같은 기준입니다. ON톡 `state`(중지·해제·거절)·`timeout`·`approval`은 `createdByRole === 'admin'`인 방에서 관리자만 허용됩니다.
- 공지·스케줄·정보·릴스·채팅은 **작성자 UID/역할을 함께 저장**하고, 작성 역할과 실제 역할이 일치해야 생성 가능(사칭 방지)
- 수정·삭제는 `admin` 전체, `subadmin`은 관리자 글 제외, `studentcouncil`은 학생 글만, 작성자는 본인 글만
- `suggestions/{uid}`는 본인과 운영진만 읽기, 답변은 운영진만
- `messages`는 관리자만 전체 읽기, 수신자는 `/inbox/{uid}` 색인이 있을 때만 해당 쪽지 읽기
- `access`는 **추가 전용**(수정·삭제 불가), 읽기는 관리자만
- 관리자 기록 보호: `/access`, `/moderation`, `/screenTime`(전체), `/bans`(목록), 관리자 프로필은 **관리자만** 조회.
  부관리자·학생회는 관리자 계정을 조회·시간제한·차단할 수 없고, 관리자가 만든 차단 기록도 볼 수 없습니다.
- 관리자가 설정한 탭(`updatedByRole: admin`)은 부관리자가 바꿀 수 없고, `/settings/tabs` 상위 쓰기도 차단됩니다.
- `ipBlocks`는 IP 차단 잠금 표시용 최소 정보만 **자기 IP 키로 단건 조회**할 수 있고(목록 읽기는 거부), 상세 차단 기록은 관리자만 봅니다.
- 탭 기능(`chat.send` 등)과 사용자별 차단(`blocks/chat_send`)을 **규칙에서도** 확인
- 스크린타임·기간 한도·연간 학번 초기화·허용 학교는 관리자만 변경

- **하드 삭제 금지 · 시각 위조 금지**: 공지·채팅·스케줄·정보·릴스·건의·ON톡 방·ON톡 메시지의 쓰기 규칙은 `newData.exists()` 를 요구합니다(삭제 요청 거부). `createdAt`·`at` 은 `now - 300000 ~ now + 60000` 창 + 불변.
- **한 객체에 `$` 와일드카드는 하나만**: Firebase 는 같은 자리에 기본 규칙(`$a` + `$other`)을 두면 `Cannot have multiple default rules` 로 **게시를 거부**합니다. 중복이던 6곳(`rooms/{id}` 의 `members`·`invites`·`names`, `ontalk/settings/roles`, `userRooms/{uid}`, `ontalk/invites/{uid}`)은 와일드카드 하나만 남기고, 그 와일드카드의 validate 가 임의 키를 걸러 냅니다. `rules_lint.py` 가 이 구조와 게시를 막는 다른 문법(모르는 메서드·식별자, 미묘한 괄호, 검증 없는 쓰기 노드)을 검사합니다.
- **신원·역할 위장 차단(필드 단위)**: 노드를 통째로 쓰지 않고 필드 하나만 골라 써도 `deletedBy`·`restoredBy`·`editedBy`·`fromUid`·`by`·`uid`·`statusBy`·`approvedBy`·`studentIdUpdatedBy` 는 **지금 로그인한 사람**이어야 하고, `deletedByRole`·`restoredByRole`·`byRole`·`updatedByRole`·`disabledByRole`·`statusByRole` 은 **그 사람의 실제 역할**과 같아야 합니다(학생은 `user`). 차단·이용 제한 기록도 `by`/`byRole` 없이는 만들 수 없습니다.
- **학번·프로필 잠금**: 학번 변경 요청의 `status` 는 학생이 스스로 `approved` 로 바꿀 수 없고(직원만 전이), 등록이 끝난 프로필의 `grade`·`classNum`·`number` 는 학생이 스스로 못 바꿉니다(학번 등록 전이거나 직원일 때만). 이름은 학생이 고칠 수 있게 남겨 두었습니다.
- **모르는 설정 키 차단**: `/settings` 아래에 규칙에 없는 키를 새로 만드는 쓰기는 거부됩니다(기존 값 유지·삭제는 허용).
- **ON톡**: `/ontalk` 는 루트에서 읽기/쓰기 모두 거부이고, 방은 **개설(`!data.exists()`)** 과 **자식 경로별 쓰기**로만 나뉩니다 — 방 전체를 덮어쓰는 쓰기는 만들 수 없습니다. `state`·`approval`·`timeout`·`counts` 는 **객체 단위**로만 써서 사유·시각·승인자·카운터를 함께 검증하고, 상태 전이는 위 표의 경로만 허용합니다. 방 이름 40자·메시지 500자·사유 200자, `invites` 총원은 개설 시 2~20, `counts.accepted` 는 **초대받은 본인만 +1**(초대가 `pending` 일 때 한 번), 방을 열려면 `approval` 과 `accepted === invites` 가 모두 필요합니다. 메시지는 `active` 방의 참여자만, `now` 로 **채팅 가능 시간·방 타임아웃**을 확인해 거부하며, UID 이용 제한도 규칙에서 막습니다. 학생은 자기가 속한(또는 초대받은) 방과 그 메시지만 읽고, `/ontalk/restrictions` 목록은 관리자만 읽습니다(본인 제한 1건은 본인이 읽음).

> 규칙은 식 평가기로 **1213개 검사**(정적 검사 14 + 읽기/쓰기/역할/차단/학번/쪽지/관리자 기록 보호 + 회원가입 승인 + 대기 전원 승인 multi-path + 자동 승인(생성·자가 복구) + **관리자 전용 상태 전환(승인↔거절↔대기 · 직원 되돌리기 거부 · admin 계정 거절/대기 금지)** + 필드 화이트리스트·타입·불변 + ON톡 방·초대·상태 전이·메시지·시간/타임아웃·이용 제한 + 하드 삭제 금지·시각 위조 금지·차단/시간제한 + 신원·역할 위장 차단 + 역할 경계 + **admin 전권·admin 설정/역할/학번 보호·접근 로그/변경 기록·기본값 전수 OFF·admin 강제 접근·가입 대기 명단** + 비관리자 전면 잠금(역할별·비로그인)**)와, jsdom 하네스가 기록한 **실제 클라이언트 쓰기 563건 재생**을 확인했고,
> 화면은 jsdom 하네스로 **540개** 동작을 확인했습니다.
> 다만 이 저장소의 `database.rules.json`은 **변경할 때마다 Firebase Console에 다시 게시해야** 합니다.
> 콘솔 → Realtime Database → 규칙에 붙여넣고 **게시**해야 가입 승인·쓰기 제한이 실제로 동작합니다.
> 게시 후 콘솔의 **규칙 시뮬레이터**로 한 번 더 확인하는 것을 권장합니다.
>
> 규칙 파일을 다시 만들 때는 **`build_rules.py` → `ontalk_rules.py` → `harden_rules.py` → `schedules_rules.py`** 순서로 실행합니다
> (모두 `scratch/soptest/`). `schedules_rules.py` 가 전교·전학년 스케줄 규칙과 `adminTabAccess` 의 `schedules` 키를 입힙니다. 마지막 `harden_rules.py` 가 기본값 OFF·권한 세분화·admin 보호·하드 삭제 금지·시각 창·신원/역할 고정을 다시 입힙니다.
> 게시 전에는 **`python3 scratch/soptest/rules_test.py`** (안에서 `rules_lint.py` 정적 검사까지 실행) 와
> **`node scratch/soptest/run.js`** (화면 540개 + 클라이언트 쓰기 기록) 를 통과하는지 확인합니다.
> `rules_lint.py` 는 `node` 없이도 `python3 scratch/soptest/rules_lint.py` 로 단독 실행됩니다.

---

## 9. 문제 해결

| 증상 | 확인 |
| --- | --- |
| 모든 요청이 `PERMISSION_DENIED` | `database.rules.json`을 **게시**했는지, 로그인했는지 |
| 가입은 되는데 화면이 비어 있음 | Realtime Database가 만들어졌는지, `firebase-config.js`의 `databaseURL` |
| 시간표가 안 나옴 | `server/` 배포 여부와 `SOP_ENDPOINTS.timetableApiUrl` |
| 관리자 콘솔 접근 불가 | Firebase Console에서 `roles/{UID} = "admin"` 값이 있는지 (대소문자 포함) |
| 학번 변경이 반영 안 됨 | 관리자 콘솔 → 학번 관리에서 **승인**했는지 |
| 가입했는데 "승인을 기다리는 중"만 보임 | 관리자 콘솔 → **회원가입 승인**에서 승인 (정상 동작). 자동 승인이 켜져 있으면 다음 로그인 때 자동으로 풀립니다 |
| 대기 중인데 「회원가입 승인」 옆 숫자가 남음 | 최신 `database.rules.json`·`js/*` 가 배포·게시되었는지. 배지와 목록은 같은 목록을 쓰고, 유령 `/signupPending` 행은 admin 이 승인 탭을 열 때 자동 정리됩니다 |
| 로그인 화면에 "보안 규칙이 게시되지 않았습니다" | **로그인 후** 실제 데이터 읽기가 거부될 때만 뜨는 경고입니다(2026-12-12 이전에는 로그인 전에도 항상 떴음). 그래도 보이면 Console → 규칙을 최신본으로 **게시** |
| 승인 탭이 안 보임 | 최신 `database.rules.json`을 **게시**했는지, 관리자 콘솔 → **권한 관리 → 회원가입 승인 카드**에서 그 역할이 켜져 있는지 |
| 전체 승인 버튼이 안 보임 | **관리자에게만** 보입니다 (부관리자·학생회는 개별 승인·거절만) |
| 가입하자마자 바로 들어감 | 「회원가입 승인」 탭의 **⚡ 자동 승인**이 켜져 있는지 — 끄면 다시 승인 후 이용 |
| 거절한 계정을 다시 승인하고 싶음 | 「회원가입 승인」 → 「최근 승인·거절」에서 그 계정의 **승인으로** (관리자 전용). 학번으로 **계정 찾기** 해도 됩니다 |
| 승인한 계정을 거절·대기로 되돌리고 싶음 | 같은 목록의 **거절로** / **대기로** (관리자 전용). 부관리자·학생회에게는 이 버튼이 **보이지 않습니다**(규칙도 거부) |
| 대기로 되돌렸는데 바로 다시 들어감 | ⚡ **자동 승인**이 켜져 있으면 그 학생이 다시 로그인할 때 자동으로 승인됩니다 — 먼저 자동 승인을 끄세요 |
| 저장이 안 되고 "권한이 없습니다" | 최신 `database.rules.json`을 **게시**했는지, 입력이 규칙 범위(길이·형식·날짜)를 넘지 않았는지 |
| 채팅 전송이 막힘 | 관리자 콘솔 → 탭 관리의 `메시지 보내기`, 또는 학생별 탭 제한 |
| 로그인 후 빈 화면/권한 오류 | `database.rules.json`이 **게시**되었는지 확인 (게시 전에는 조회가 거부됩니다) |
| "학번이 이미 다른 계정에 등록됨" | 관리자 콘솔 → 학번 관리에서 해당 학번을 조회해 **프로필 없는 계정**이면 인덱스 해제 |
| ON톡 방이 계속 "승인 대기" | 초대받은 사람이 모두 수락했는지 + 관리자 콘솔 → ON톡에서 **승인**했는지 (둘 다 필요) |
| ON톡에서 메시지가 안 보내짐 | 방 상태(중지/삭제) · 방 타임아웃 · **채팅 가능 시간** · UID/IP 이용 제한 · 탭 관리의 ON톡 `메시지 보내기` |
| ON톡 메뉴가 안 보임 | 관리자 콘솔 → ON톡의 **권한 토글**(부관리자·학생회)이 켜져 있는지, 최신 규칙을 게시했는지 |

---

## 10. 라이선스

저장소의 `LICENSE`를 따릅니다. (중계중학교 학생 포털)

# 중계 온(ON) — 시간표 API (server/)

컴시간 알리미(pycomcigan)를 감싼 FastAPI 서버입니다.
GitHub Pages는 정적 호스팅이라 파이썬을 실행할 수 없으므로, 이 폴더만 Render(무료) 등에 따로 배포합니다.

> **v3.0.0 부터: RTDB 스냅숏 방식.**
> 학생 화면은 Render 를 직접 부르지 않습니다. Render 가 컴시간에서 시간표를 가져와
> Firebase RTDB `/timetable` 에 **스냅숏**으로 써 두면, 학생·관리자 화면이 그 값을 읽습니다.
> 그래서 Render 가 잠들어 있어도(무료 플랜) 시간표는 항상 뜨고, 컴시간 서버도 덜 두드립니다.
> 동기화는 서비스 계정(firebase-admin)으로 하고, `manualCooldownMin`(기본 3분) 쿨다운을 서버가 강제합니다.
> 조회는 **RTDB 에 등록된 학교 하나**로 제한됩니다(다른 학교 403, 확인 불가 503).

## 로컬 실행

```bash
cd server
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

> **pycomcigan 버전**: `pycomcigan>=1.5,<2`. 2.x 는 아직 없습니다(최신 1.5.0).
> 1.5 의 `TimeTable` 은 학년 0 · 반 0 · **요일 0** 을 비워 두고 1번부터 실제 값을 주며,
> 교시 칸은 문자열이 아니라 `subject`/`teacher` 를 가진 객체입니다. `timetable_sync.split_days()`,
> `timetable_sync.lesson_teacher()`, `timetable_sync.homeroom_of()` 가 두 모양을 모두 처리합니다.
> 담임은 1.5 에서 `timetable.homeroom(grade, class)` 입니다(옛 `get_homeroom` 아님).

- 상태 확인: <http://127.0.0.1:8000/api/health> · 잠금 상태까지: <http://127.0.0.1:8000/api/health?deep=true>
- 시간표 예시: <http://127.0.0.1:8000/api/timetable?school_name=중계중학교&grade=1&class_num=2&week=0>
- 동기화: `curl -X POST http://127.0.0.1:8000/api/timetable/sync`

## Render 배포

저장소 루트의 `render.yaml`을 Render 대시보드에서 **Blueprint**로 연결하면 자동으로 배포됩니다.
수동으로 만들 경우:

| 항목 | 값 |
| --- | --- |
| Root Directory | `server` |
| Build Command | `pip install -r requirements.txt` |
| Start Command | `uvicorn main:app --host 0.0.0.0 --port $PORT` |
| Health Check Path | `/api/health` |

배포 후 나온 주소(예: `https://junggye-timetable.onrender.com`)를
`firebase-config.js`의 `SOP_ENDPOINTS.timetableApiUrl`에 넣습니다.

## Cloudtype 배포 (한국 IP → 컴시간 차단 없음)

Render 의 해외 IP 는 `comci.net` 이 막는 경우가 있어, 무료 프리티어가 있는 **Cloudtype** 을 씁니다.

| 항목 | 값 |
| --- | --- |
| 템플릿 | **FastAPI** (또는 Dockerfile) |
| 저장소 / 브랜치 | `jungjaeyoon99/School_ON_Platform` · `main` |
| Root Directory | `server` |
| Python 버전 | 저장소 `requirements.txt` 가 요구하는 3.9+ (권장 3.12) |
| Install Command | `pip install -r requirements.txt` |
| Start Command | `uvicorn main:app --host=0.0.0.0 --port=8000` |
| 포트 | `8000` |
| Health Check | `/api/health` |
| 리소스 | 프리티어(₩0, 카드 등록 필요) — 하루 1회 자동 중지 |

- 환경변수는 위 Render 표와 **동일**하게 넣습니다(`FIREBASE_DB_URL`, `FIREBASE_SERVICE_ACCOUNT_JSON` 등).
- Free Tier 는 하루 한 번 멈추지만, 시간표는 RTDB 스냅숏이라 학생 화면은 그대로 보입니다.
  (24시간 무중단이 필요하면 Hobby ₩6,600/월 또는 Oracle Cloud Always Free.)
- 배포 후 나온 주소(`https://port-0-...cloudtype.app`)를 `firebase-config.js`의
  `SOP_ENDPOINTS.timetableApiUrl` 에 넣습니다.

### 환경변수 (Render → Environment)

| 이름 | 필수 | 설명 |
| --- | --- | --- |
| `FIREBASE_DB_URL` | ✅ | RTDB 주소. `https://school-on-platform-default-rtdb.asia-southeast1.firebasedatabase.app` — `render.yaml`에 이미 들어 있습니다. |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | ✅ (동기화) | Firebase 서비스 계정 키 **JSON 전체를 한 줄로**. `/timetable` 쓰기·`/settings` 읽기·ID 토큰 확인에 씁니다. **비밀 값이므로 저장소에 적지 말고 Render 대시보드에만 넣습니다.** |
| `FIREBASE_DB_SECRET` | 선택 | RTDB 레거시 database secret — 서비스 계정 없이 등록 학교 **읽기만** 할 때. |
| `REGISTERED_SCHOOL` | 선택 | RTDB 를 읽지 못할 때 쓰는 고정 학교 이름(비상용). |
| `SCHOOL_CACHE_TTL` | 선택 | 등록 학교 캐시 초. 기본 `60`. |
| `FIREBASE_TIMEOUT` | 선택 | RTDB·구글 응답을 기다리는 초. 기본 `8`. |
| `FIREBASE_WEB_API_KEY` | 선택 | 서비스 계정 없이 `/api/schools` 관리자 전체 검색을 열 때만. |
| `ALLOWED_ORIGINS` | 선택 | CORS 허용 출처(쉼표 구분). 기본 `https://junggye.jjy0205.site,https://jungjaeyoon99.github.io` + `*.github.io`·`*.jjy0205.site` 정규식. |

#### 서비스 계정 키 만드는 법 (한 번만)

1. Firebase Console → ⚙️ 프로젝트 설정 → **서비스 계정** → **새 비공개 키 생성** → JSON 파일 다운로드
2. 그 파일 내용을 **한 줄로** 만들어 Render 의 `FIREBASE_SERVICE_ACCOUNT_JSON` 값에 붙여 넣기
   (`python3 -c "import json,sys;print(json.dumps(json.load(open('키.json'))))"`)
3. 저장 → 재배포 → `/api/health?deep=true` 에서 `"rtdb_sync": {"configured": true}` 확인

> 키 파일은 절대 저장소·채팅에 올리지 않습니다. 유출되면 Firebase Console 에서 키를 삭제하고 새로 만드세요.

### 엔드포인트

| 메서드 · 경로 | 하는 일 |
| --- | --- |
| `GET /api/health` | 상태. `?deep=true` 면 RTDB 를 실제로 한 번 읽어 등록 학교·오류를 보여 줍니다. |
| `GET|POST /api/timetable/sync` | 컴시간 → RTDB `/timetable` 스냅숏 갱신. 쿨다운 안이면 `skipped_cooldown` + `remainingSec`. |
| `GET /api/timetable` | 등록 학교의 학년·반 시간표를 **직접** 조회(관리·디버그용). 학생 화면은 쓰지 않습니다. |
| `GET /api/homeroom` | 담임 정보(컴시간에 있을 때). |
| `GET /api/schools?query=` | 등록 학교만. `Authorization: Bearer <관리자 ID 토큰>` 이면 전체 검색. |

`/api/timetable/sync` 응답 예:

```json
{"updated": true, "skipped_cooldown": false, "updatedAt": 1797064490851,
 "schoolName": "중계중학교", "weeks": [0, 1], "classes": 18, "cooldownMin": 3, "remainingSec": 0}
```

쿨다운 중:

```json
{"updated": false, "skipped_cooldown": true, "updatedAt": 1797064490851,
 "cooldownMin": 3, "remainingSec": 104, "schoolName": "중계중학교"}
```

- 동시에 여러 명이 눌러도 프로세스 안에서는 한 번만 실행합니다(락). 이미 다른 요청이 가져오는 중이면 `busy: true`.
- 동기화는 로그인 없이도 부를 수 있지만(학생 화면이 부름), **쿨다운·학교 잠금은 서버가 강제**합니다. 쿨다운 안의 요청은 컴시간을 부르지 않습니다.
- 한 주(다음 주)만 컴시간에 없으면 그 주만 빼고 저장하고 `weekErrors` 로 알려 줍니다. 둘 다 실패하면 502 이고 **아무것도 덮어쓰지 않습니다**.

### RTDB 모양

```
/timetable
  schoolName    "중계중학교"
  updatedAt     1797064490851 (ms)
  updatedBy     "render-sync" | <uid>
  updatedByRole "render" | "admin" | "subadmin"
  manualEdited  false
  weeks
    0
      classes
        1-2
          periods
            월 { "1": { "lesson": "국어", "teacher": "김선생" } }
            화 { ... }
          homeroom  "김담임"   (있을 때)
```

- `/timetable` 은 **로그인한 사용자만 읽고**, 쓰기는 `admin` 또는 `adminTabAccess/timetable_edit/subadmin === true` 인 부관리자만 가능합니다(규칙).
  Render 는 서비스 계정(관리자)이라 규칙을 통과합니다.
- 관리자 콘솔의 **시간표 설정 → 시간표 직접 수정**에서 칸(과목·선생님)을 손으로 고칠 수 있고,
  그때 `updatedBy`·`updatedByRole`·`updatedAt`·`manualEdited` 가 함께 기록됩니다.
- 다음 자동 동기화가 돌면 컴시간 값으로 덮어씁니다(수기 수정은 그때까지 유지).

### 자동 갱신 정책 (`/settings/timetableApi`, **admin 전용**)

| 키 | 기본 | 범위 | 뜻 |
| --- | --- | --- | --- |
| `manualCooldownMin` | `3` | 1–1440 | 「데이터 가져오기」·탭 열기 갱신이 Render 를 다시 부를 수 있는 최소 간격 |
| `autoMaxAgeMin` | `120` | 1–10080 | 스냅숏이 이만큼 오래되면 다음 방문에서 조용히 동기화 |
| `dailyRefreshTime` | `"07:30"` | `HH:MM` (한국 시간) | 오늘 이 시각이 지났는데 스냅숏이 그보다 오래되면 동기화 |

학생 화면은 이 값을 읽어(로그인 사용자 읽기 허용) 스스로 판단합니다. 값은 **서버도 같은 값으로 쿨다운을 강제**합니다.

### 학교 잠금 (v2.1.0~)

기준 값: RTDB `/settings/schoolName` — 앱 관리자 콘솔의 **[시간표 설정 → 기본 학교 → 저장]** 과 같은 곳입니다.
서버는 이 값을 60초 캐시하고, 읽는 방법을 아래 순서로 시도합니다.

1. 서비스 계정(firebase-admin) — 규칙을 통과해 읽음
2. `FIREBASE_DB_URL` 로 REST 읽기 — `FIREBASE_DB_SECRET` 이 있으면 `?auth=` 로 붙임
3. 실패하면 `REGISTERED_SCHOOL` 고정값
4. 모두 없거나 실패하면 **503** (등록 학교를 모를 때 모든 학교를 열어 주지 않습니다)

| 요청 | 결과 |
| --- | --- |
| `school_name` 없음 | 등록 학교로 채워서 응답 |
| `school_name` = 등록 학교 (공백·대소문자 무시) | 200 |
| `school_name` = 다른 학교 | **403** `이 API 는 '<등록 학교>' 시간표만 제공합니다.` |
| 등록 학교를 확인할 수 없음 | **503** |
| 동기화인데 서비스 계정이 없음 | **503** (`FIREBASE_SERVICE_ACCOUNT_JSON` 안내) |

`/api/schools` 는 기본적으로 **등록 학교 하나만** 돌려줍니다. 등록 학교 이름과 겹치지 않는 질의는
컴시간에 보내지도 않고 `count: 0` 입니다(다른 학교 목록을 훑을 수 없음).
서비스 계정이 있으면 관리자 ID 토큰으로 전체 검색을 열 수 있습니다(역할 `admin` 확인).

## CORS

`ALLOWED_ORIGINS` 환경변수(쉼표 구분)로 허용 출처를 지정합니다.
기본값은 `https://junggye.jjy0205.site`, `https://jungjaeyoon99.github.io` 이고,
`*.github.io`·`*.jjy0205.site` 도 정규식으로 허용합니다. 메서드는 `GET`(+`OPTIONS`)만 엽니다.

## 테스트

```bash
cd server
pip install -r requirements-dev.txt
python -m pytest test_main.py -q
```

- 학교 잠금: 등록 학교 200 / 다른 학교 403 / 미설정·연결 실패 503 / `/api/schools` 잠금
- 동기화: 스냅숏 쓰기, 쿨다운(기본·관리자 설정값), 한 주 실패 시 나머지 저장, 전부 실패 502
- 컴시간 → 스냅숏 변환, 설정 범위 보정, 서비스 계정 클라이언트 없음/오류 503

외부(컴시간·RTDB·ID 토큰)는 모두 monkeypatch 로 바꿔 끼우고, RTDB 는 필요할 때 로컬 HTTP 서버로 대신해
인터넷 없이 돕니다.

## 데이터 형식

```json
{
  "school_name": "중계중학교",
  "grade": 1,
  "class_num": 2,
  "week": 0,
  "schedule": [
    {"day": "월요일", "periods": [{"period": 1, "lesson": "국어", "teacher": "김선생"}]}
  ]
}
```

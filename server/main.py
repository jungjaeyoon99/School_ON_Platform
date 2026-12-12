"""
중계 온(ON) — 시간표 API
========================
pycomcigan(컴시간 알리미)을 감싸는 FastAPI 서버입니다.
GitHub Pages는 정적 호스팅이라 파이썬을 실행할 수 없어서,
이 서버만 Render(무료 플랜) 등에 따로 배포하고
학생 포털의 SOP_ENDPOINTS.timetableApiUrl 에 주소를 넣어 사용합니다.

학교 잠금 (v2.1.0~)
------------------
배포된 주소는 누구나 부를 수 있으므로, 조회는 **Firebase RTDB 에 등록된 학교 하나**로 제한합니다.
기준 값은 `/settings/schoolName` (관리자 콘솔 → 시간표 설정 → 기본 학교) 이고,
학교를 확인할 수 없으면 503 으로 닫습니다(모든 학교를 열어 주지 않습니다).
자세한 설정은 `server/README.md`, 구현은 `school_guard.py` 참고.

시간표 동기화 (v3.0.0~)
---------------------
학생 화면은 Render 를 직접 부르지 않습니다. `GET|POST /api/timetable/sync` 가 컴시간에서
가져와 Firebase RTDB `/timetable` 에 스냅숏을 써 두면, 학생·관리자 화면이 그 값을 읽습니다.
쓰기는 서비스 계정(`FIREBASE_SERVICE_ACCOUNT_JSON` = firebase-admin)으로 하고,
`/settings/timetableApi/manualCooldownMin`(기본 3분) 쿨다운을 서버가 강제합니다.

실행 (로컬):
    pip install -r requirements.txt
    uvicorn main:app --reload --port 8000

엔드포인트:
    GET /                       서비스 정보
    GET /api/health             상태 확인 (학교 잠금·동기화 상태 포함)
    GET /api/schools?query=중계중  등록 학교만 (관리자 토큰이 있으면 전체 검색)
    GET /api/timetable?school_name=중계중학교&grade=1&class_num=2&week=0   (직접 조회·관리용)
    GET /api/homeroom?school_name=중계중학교&grade=1&class_num=2            (담임·관리용)
    GET|POST /api/timetable/sync  컴시간 → RTDB 스냅숏 갱신 (쿨다운 적용)
"""

import os
import time

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from starlette.concurrency import run_in_threadpool

import firebase_client
import school_guard
import timetable_sync

try:
    from pycomcigan import TimeTable, get_school_code
    PYCOMCIGAN_AVAILABLE = True
except Exception:  # pragma: no cover - 배포 환경에서 패키지가 없을 때
    PYCOMCIGAN_AVAILABLE = False
    TimeTable = None

    def get_school_code(query):  # type: ignore
        return []


WEEKDAYS = ["월요일", "화요일", "수요일", "목요일", "금요일"]

app = FastAPI(
    title="중계 온(ON) 시간표 API",
    description="컴시간 알리미(pycomcigan) 기반 학교 검색·시간표 API (등록 학교 전용 · RTDB 동기화)",
    version="3.0.0",
)

# 허용 출처: 환경변수 ALLOWED_ORIGINS(쉼표 구분) + 기본값
_default_origins = [
    "https://junggye.jjy0205.site",
    "https://jungjaeyoon99.github.io",
    "http://localhost:8000",
    "http://127.0.0.1:8000",
]
ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.environ.get("ALLOWED_ORIGINS", ",".join(_default_origins)).split(",")
    if origin.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_origin_regex=r"https://.*\.(github\.io|jjy0205\.site)$",
    allow_credentials=False,
    allow_methods=["GET"],
    allow_headers=["*"],
)

# ── 등록 학교 잠금 + RTDB 동기화 ────────────────────────────────────────
# FIREBASE_SERVICE_ACCOUNT_JSON (firebase-admin) 이 있으면 규칙을 통과해 읽고 쓴다.
# 없더라도 REGISTERED_SCHOOL / FIREBASE_DB_SECRET 로 학교 잠금만은 동작한다.
CLIENT = None
CLIENT_ERROR = None
try:
    CLIENT = firebase_client.build_client_from_env()
except firebase_client.FirebaseUnavailable as exc:
    CLIENT_ERROR = str(exc)

REGISTRY = school_guard.build_registry_from_env(client=CLIENT)


def _registered_school() -> str:
    """등록 학교. 모르면 503 — 절대 "제한 없음"으로 열지 않는다."""
    try:
        return REGISTRY.registered_school()
    except school_guard.RegistryUnavailable as exc:
        raise HTTPException(
            status_code=503,
            detail=(
                "등록 학교를 확인할 수 없어 시간표 조회를 닫았습니다. "
                "서버의 FIREBASE_DB_URL 설정과 Firebase RTDB 의 /settings/schoolName 을 확인해 주세요. "
                f"({exc})"
            ),
        ) from exc


def _enforce_registered_school(requested: str | None) -> str:
    """요청 학교가 등록 학교와 같아야 통과. 생략하면 등록 학교로 채운다."""
    registered = _registered_school()
    if requested is None or not str(requested).strip():
        return registered
    if school_guard.normalize_school(requested) != school_guard.normalize_school(registered):
        raise HTTPException(
            status_code=403,
            detail=f"이 API 는 '{registered}' 시간표만 제공합니다. (요청한 학교: {str(requested).strip()})",
        )
    return registered


def _bearer_token(request: Request) -> str:
    header = request.headers.get("authorization") or ""
    parts = header.split(None, 1)
    if len(parts) == 2 and parts[0].lower() == "bearer":
        return parts[1].strip()
    return ""


async def _require_admin_uid(token: str) -> str:
    """/api/schools 전체 검색은 Firebase admin 만. 서버 설정이 없으면 닫는다."""
    if not token:
        raise HTTPException(status_code=401, detail="ID 토큰이 필요합니다.")

    # 1순위: 서비스 계정(firebase-admin) — 토큰 검증과 역할 읽기를 모두 규칙 밖에서 한다
    if CLIENT is not None:
        try:
            uid = await run_in_threadpool(CLIENT.verify_token, token)
            role = await run_in_threadpool(CLIENT.get, '/roles/' + uid)
        except HTTPException:
            raise
        except Exception as exc:  # noqa: BLE001 - 만료·위조 토큰
            raise HTTPException(status_code=401, detail="ID 토큰이 유효하지 않습니다.") from exc
        if role != 'admin':
            raise HTTPException(status_code=403, detail="관리자만 다른 학교를 검색할 수 있습니다.")
        return uid

    # 2순위: 웹 API 키 + 요청자 본인 토큰으로 역할 읽기
    api_key = (os.environ.get("FIREBASE_WEB_API_KEY") or "").strip()
    db_url = (os.environ.get("FIREBASE_DB_URL") or "").strip()
    if not api_key or not db_url:
        raise HTTPException(
            status_code=503,
            detail=(
                "이 서버에는 관리자 확인 설정(FIREBASE_SERVICE_ACCOUNT_JSON 또는 "
                "FIREBASE_WEB_API_KEY, FIREBASE_DB_URL)이 없어 학교 전체 검색을 열 수 없습니다. "
                "등록 학교만 조회됩니다."
            ),
        )
    try:
        uid = await run_in_threadpool(school_guard.verify_id_token, token, api_key)
        role = await run_in_threadpool(school_guard.read_role, uid, token, db_url)
    except school_guard.AdminTokenRejected as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    except school_guard.AdminCheckUnavailable as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    if role != "admin":
        raise HTTPException(status_code=403, detail="관리자만 다른 학교를 검색할 수 있습니다.")
    return uid


# ── 아주 단순한 인메모리 캐시 (컴시간 서버 부하·응답 지연 완화) ──────────────
_cache: dict[str, tuple[float, object]] = {}
CACHE_TTL = 600  # 10분


def cache_get(key: str):
    item = _cache.get(key)
    if not item:
        return None
    saved_at, value = item
    if time.time() - saved_at > CACHE_TTL:
        _cache.pop(key, None)
        return None
    return value


def cache_set(key: str, value):
    _cache[key] = (time.time(), value)
    # 캐시가 너무 커지지 않게
    if len(_cache) > 500:
        for old_key in list(_cache.keys())[:100]:
            _cache.pop(old_key, None)


def _require_pycomcigan():
    if not PYCOMCIGAN_AVAILABLE:
        raise HTTPException(
            status_code=503,
            detail="pycomcigan 패키지가 설치되지 않았습니다. requirements.txt를 확인해 주세요.",
        )


@app.get("/")
def root():
    return {
        "name": "중계 온(ON) 시간표 API",
        "version": "3.0.0",
        "status": "running",
        "pycomcigan": PYCOMCIGAN_AVAILABLE,
        "sync": CLIENT is not None,
        "school_lock": REGISTRY.status(),
    }


@app.get("/api/health")
def health(deep: bool = Query(False, description="true 면 등록 학교를 지금 한 번 읽어 본다")):
    """상태 확인.

    기본은 메모리에 있는 잠금 상태만 돌려줍니다(Render 헬스 체크가 RTDB 를 기다리지 않게).
    `?deep=true` 면 RTDB 를 실제로 한 번 읽어 등록 학교·오류를 보여 줍니다(설정 확인용).
    """
    lock = REGISTRY.status()
    if deep:
        try:
            REGISTRY.registered_school()
        except school_guard.RegistryUnavailable as exc:
            lock = REGISTRY.status()
            lock["error"] = str(exc)
        else:
            lock = REGISTRY.status()
    return {
        "status": "healthy",
        "pycomcigan": PYCOMCIGAN_AVAILABLE,
        "time": int(time.time()),
        "rtdb_sync": {"configured": CLIENT is not None, "error": CLIENT_ERROR},
        "school_lock": lock,
    }


def _search_upstream(query: str, only_school: str | None = None):
    """컴시간 학교 검색. only_school 이 있으면 그 학교 하나만 남긴다."""
    cache_key = f"schools:{query}" + (f":{only_school}" if only_school else "")
    cached = cache_get(cache_key)
    if cached is not None:
        return cached

    try:
        results = get_school_code(query)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=f"학교 검색 실패: {exc}") from exc

    schools = []
    for item in results or []:
        if len(item) < 4:
            continue
        local_code, region, school_name, school_code = item
        if query not in school_name:
            continue
        if only_school and school_guard.normalize_school(school_name) != school_guard.normalize_school(only_school):
            continue
        schools.append(
            {
                "local_code": local_code,
                "region": region,
                "school_name": school_name,
                "school_code": school_code,
            }
        )

    payload = {"query": query, "count": len(schools), "schools": schools}
    cache_set(cache_key, payload)
    return payload


@app.get("/api/schools")
async def search_schools(
    request: Request,
    query: str = Query(..., min_length=1, description="학교 이름 또는 일부"),
):
    """학교 이름으로 컴시간 학교 코드를 검색합니다.

    기본은 **등록 학교 하나만** 돌려줍니다(다른 학교 목록을 훑을 수 없습니다).
    `Authorization: Bearer <Firebase ID 토큰>` 이고 그 계정의 `/roles/{uid}` 가 'admin' 이면
    전체 검색을 허용합니다(관리자 설정용).
    """
    _require_pycomcigan()
    query = query.strip()
    if not query:
        raise HTTPException(status_code=400, detail="학교 이름을 입력해 주세요.")

    registered = _registered_school()
    token = _bearer_token(request)

    if token:
        await _require_admin_uid(token)  # 관리자만 여기까지 온다
        payload = await run_in_threadpool(_search_upstream, query, None)
        payload["locked_to"] = registered
        return payload

    # 비관리자: 등록 학교 이름과 겹치지 않는 질의는 컴시간에 물어보지도 않는다.
    if school_guard.normalize_school(query) not in school_guard.normalize_school(registered):
        return {"query": query, "count": 0, "schools": [], "locked_to": registered}

    payload = await run_in_threadpool(_search_upstream, query, registered)
    payload["locked_to"] = registered
    return payload


def _build_timetable(school_name: str, week: int):
    try:
        return TimeTable(school_name, week_num=week)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=f"시간표 조회 실패: {exc}") from exc


@app.api_route("/api/timetable/sync", methods=["GET", "POST"])
async def sync_timetable(request: Request):
    """컴시간에서 시간표를 가져와 Firebase RTDB `/timetable` 에 저장합니다(쿨다운 적용).

    학생 화면은 이 API 를 직접 기다리지 않습니다 — RTDB 스냅숏을 읽습니다.
    호출은 시간표 탭을 열 때(오래됨·매일 기준 시각 지남)와 「데이터 가져오기」 버튼에서만 일어나고,
    `manualCooldownMin`(기본 3분) 안의 재요청은 `skipped_cooldown` 으로 돌려줍니다.
    """
    school_name = _enforce_registered_school(None)  # 등록 학교로만 동기화한다
    if CLIENT is None:
        raise HTTPException(
            status_code=503,
            detail=(
                "시간표를 RTDB 에 저장하려면 서버에 Firebase 서비스 계정이 필요합니다. "
                "Render 환경변수 FIREBASE_SERVICE_ACCOUNT_JSON 을 설정해 주세요."
                + (f" ({CLIENT_ERROR})" if CLIENT_ERROR else "")
            ),
        )
    _require_pycomcigan()

    try:
        return await run_in_threadpool(_sync_runner, CLIENT, school_name)
    except timetable_sync.SyncError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


def _sync_runner(client, school_name):
    """동기화 한 번 — 테스트에서는 이 함수를 통째로 바꿔 끼운다."""

    def fetch_week(week):
        return TimeTable(school_name, week_num=week)

    return timetable_sync.sync(client, school_name, fetch_week)


@app.get("/api/timetable")
async def get_timetable(
    school_name: str | None = Query(None, description="학교 이름 (생략하면 등록 학교)"),
    grade: int = Query(..., ge=1, le=6, description="학년"),
    class_num: int = Query(..., ge=1, le=30, description="반"),
    week: int = Query(0, ge=0, le=1, description="0: 이번 주, 1: 다음 주"),
):
    """
    특정 학년·반의 주간 시간표를 반환합니다. 등록 학교 외에는 403.


    응답 예:
        {
          "school_name": "중계중학교", "grade": 1, "class_num": 2, "week": 0,
          "schedule": [
            {"day": "월요일", "periods": [{"period": 1, "lesson": "국어"}, ...]},
            ...
          ]
        }
    """
    school_name = _enforce_registered_school(school_name)
    _require_pycomcigan()

    cache_key = f"tt:{school_name}:{grade}:{class_num}:{week}"
    cached = cache_get(cache_key)
    if cached is not None:
        return cached

    timetable = await run_in_threadpool(_build_timetable, school_name, week)

    try:
        # pycomcigan 구조: timetable[학년][반][요일][교시]
        class_timetable = timetable.timetable[grade][class_num]
    except (IndexError, KeyError, TypeError) as exc:
        raise HTTPException(status_code=404, detail="해당 학년 또는 반의 시간표를 찾을 수 없습니다.") from exc

    schedule = []
    for day_index, day_name in enumerate(WEEKDAYS):
        periods = []
        day_schedule = class_timetable[day_index] if day_index < len(class_timetable) else []
        for period_index, period_data in enumerate(day_schedule):
            lesson = str(period_data).strip()
            if lesson in ("()", "", "None"):
                lesson = None
            periods.append({"period": period_index + 1, "lesson": lesson})
        schedule.append({"day": day_name, "periods": periods})

    payload = {
        "school_name": school_name,
        "grade": grade,
        "class_num": class_num,
        "week": week,
        "schedule": schedule,
    }
    cache_set(cache_key, payload)
    return payload


@app.get("/api/homeroom")
async def get_homeroom(
    school_name: str | None = Query(None, description="학교 이름 (생략하면 등록 학교)"),
    grade: int = Query(..., ge=1, le=6),
    class_num: int = Query(..., ge=1, le=30),
):
    """담임 선생님 정보를 반환합니다. (컴시간에 정보가 있을 때) 등록 학교 외에는 403."""
    school_name = _enforce_registered_school(school_name)
    _require_pycomcigan()

    cache_key = f"hr:{school_name}:{grade}:{class_num}"
    cached = cache_get(cache_key)
    if cached is not None:
        return cached

    timetable = await run_in_threadpool(_build_timetable, school_name, 0)
    try:
        homeroom = timetable.get_homeroom(grade, class_num)  # type: ignore[attr-defined]
    except Exception:  # noqa: BLE001
        homeroom = None

    payload = {
        "school_name": school_name,
        "grade": grade,
        "class_num": class_num,
        "homeroom": homeroom,
    }
    cache_set(cache_key, payload)
    return payload

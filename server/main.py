"""
중계 온(ON) — 시간표 API
========================
pycomcigan(컴시간 알리미)을 감싸는 FastAPI 서버입니다.
GitHub Pages는 정적 호스팅이라 파이썬을 실행할 수 없어서,
이 서버만 Render(무료 플랜) 등에 따로 배포하고
학생 포털의 SOP_ENDPOINTS.timetableApiUrl 에 주소를 넣어 사용합니다.

실행 (로컬):
    pip install -r requirements.txt
    uvicorn main:app --reload --port 8000

엔드포인트:
    GET /                       서비스 정보
    GET /api/health             상태 확인
    GET /api/schools?query=중계중
    GET /api/timetable?school_name=중계중학교&grade=1&class_num=2&week=0
    GET /api/homeroom?school_name=중계중학교&grade=1&class_num=2
"""

import os
import time

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from starlette.concurrency import run_in_threadpool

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
    description="컴시간 알리미(pycomcigan) 기반 학교 검색·시간표 API",
    version="2.0.0",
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
        "version": "2.0.0",
        "status": "running",
        "pycomcigan": PYCOMCIGAN_AVAILABLE,
    }


@app.get("/api/health")
def health():
    return {"status": "healthy", "pycomcigan": PYCOMCIGAN_AVAILABLE, "time": int(time.time())}


@app.get("/api/schools")
async def search_schools(
    query: str = Query(..., min_length=1, description="학교 이름 또는 일부"),
):
    """학교 이름으로 컴시간 학교 코드를 검색합니다."""
    _require_pycomcigan()
    query = query.strip()
    if not query:
        raise HTTPException(status_code=400, detail="학교 이름을 입력해 주세요.")

    cached = cache_get(f"schools:{query}")
    if cached is not None:
        return cached

    try:
        results = await run_in_threadpool(get_school_code, query)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=f"학교 검색 실패: {exc}") from exc

    schools = []
    for item in results or []:
        if len(item) < 4:
            continue
        local_code, region, school_name, school_code = item
        if query not in school_name:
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
    cache_set(f"schools:{query}", payload)
    return payload


def _build_timetable(school_name: str, week: int):
    try:
        return TimeTable(school_name, week_num=week)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=f"시간표 조회 실패: {exc}") from exc


@app.get("/api/timetable")
async def get_timetable(
    school_name: str = Query(..., min_length=1, description="학교 이름"),
    grade: int = Query(..., ge=1, le=6, description="학년"),
    class_num: int = Query(..., ge=1, le=30, description="반"),
    week: int = Query(0, ge=0, le=1, description="0: 이번 주, 1: 다음 주"),
):
    """
    특정 학년·반의 주간 시간표를 반환합니다.

    응답 예:
        {
          "school_name": "중계중학교", "grade": 1, "class_num": 2, "week": 0,
          "schedule": [
            {"day": "월요일", "periods": [{"period": 1, "lesson": "국어"}, ...]},
            ...
          ]
        }
    """
    _require_pycomcigan()
    school_name = school_name.strip()
    if not school_name:
        raise HTTPException(status_code=400, detail="학교 이름을 입력해 주세요.")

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
    school_name: str = Query(..., min_length=1),
    grade: int = Query(..., ge=1, le=6),
    class_num: int = Query(..., ge=1, le=30),
):
    """담임 선생님 정보를 반환합니다. (컴시간에 정보가 있을 때)"""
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

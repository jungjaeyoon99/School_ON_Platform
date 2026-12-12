"""server/main.py 학교 잠금 테스트.

    cd server && python -m pytest test_main.py -q

pycomcigan·Firebase 없이 돌도록, 외부와 닿는 부분(컴시간, RTDB, ID 토큰 확인)은
monkeypatch 로 바꿔 끼운다.
"""

import sys
from pathlib import Path

import http.server
import threading

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent))

import main  # noqa: E402
import school_guard  # noqa: E402
import timetable_sync  # noqa: E402

REGISTERED = "중계중학교"


# ── 가짜 컴시간 ─────────────────────────────────────────────────────────────

class FakeTimeTable:
    def __init__(self, school_name, week_num=0):
        if school_name != REGISTERED:
            raise RuntimeError("학교를 찾을 수 없습니다")
        self.school_name = school_name
        self.week_num = week_num
        self.timetable = {1: {2: [["국어", "수학"], ["영어"], [], [], []]}}

    def get_homeroom(self, grade, class_num):
        return "김담임"


def fake_school_search(query):
    return [
        [1, "서울", REGISTERED, 12345],
        [2, "서울", "서울중학교", 99999],
        [3, "부산", "부산중학교", 77777],
    ]


@pytest.fixture(autouse=True)
def _setup(monkeypatch):
    main._cache.clear()
    monkeypatch.setattr(main, "PYCOMCIGAN_AVAILABLE", True)
    monkeypatch.setattr(main, "TimeTable", FakeTimeTable)
    monkeypatch.setattr(main, "get_school_code", fake_school_search)
    monkeypatch.setattr(main, "REGISTRY", school_guard.SchoolRegistry(lambda: REGISTERED))
    monkeypatch.setattr(main, "CLIENT", None)
    monkeypatch.setattr(main, "CLIENT_ERROR", None)
    monkeypatch.delenv("FIREBASE_WEB_API_KEY", raising=False)
    monkeypatch.delenv("FIREBASE_DB_URL", raising=False)
    yield
    main._cache.clear()


@pytest.fixture
def client():
    return TestClient(main.app)


@pytest.fixture
def fake_rtdb():
    """진짜 HTTP 로 답하는 가짜 RTDB — urllib 경로까지 그대로 검사한다."""
    state = {"value": '"중계중학교"', "status": 200, "paths": []}

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):  # noqa: N802 - 표준 라이브러리 이름
            state["paths"].append(self.path)
            if state["status"] == 200:
                body = state["value"].encode("utf-8")
            else:
                body = b'{"error":"Permission denied"}'
            self.send_response(state["status"])
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):  # 조용히
            pass

    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    state["url"] = f"http://127.0.0.1:{server.server_address[1]}"
    try:
        yield state
    finally:
        server.shutdown()
        server.server_close()


def test_rtdb_read_end_to_end_unlocks_registered_school(monkeypatch, fake_rtdb, client):
    monkeypatch.setattr(
        main, "REGISTRY", school_guard.build_registry_from_env({"FIREBASE_DB_URL": fake_rtdb["url"]})
    )
    res = client.get("/api/timetable", params={"grade": 1, "class_num": 2})
    assert res.status_code == 200
    assert res.json()["school_name"] == REGISTERED
    assert fake_rtdb["paths"][0] == "/settings/schoolName.json"


def test_rtdb_secret_is_sent_as_auth_param(monkeypatch, fake_rtdb, client):
    monkeypatch.setattr(
        main,
        "REGISTRY",
        school_guard.build_registry_from_env(
            {"FIREBASE_DB_URL": fake_rtdb["url"], "FIREBASE_DB_SECRET": "sekret"}
        ),
    )
    res = client.get("/api/timetable", params={"school_name": REGISTERED, "grade": 1, "class_num": 2})
    assert res.status_code == 200
    assert fake_rtdb["paths"][0] == "/settings/schoolName.json?auth=sekret"


def test_rtdb_permission_denied_closes_the_api(monkeypatch, fake_rtdb, client):
    fake_rtdb["status"] = 401
    monkeypatch.setattr(
        main, "REGISTRY", school_guard.build_registry_from_env({"FIREBASE_DB_URL": fake_rtdb["url"]})
    )
    res = client.get("/api/timetable", params={"school_name": REGISTERED, "grade": 1, "class_num": 2})
    assert res.status_code == 503
    assert "401" in res.json()["detail"]


def test_rtdb_empty_value_closes_the_api(monkeypatch, fake_rtdb, client):
    fake_rtdb["value"] = "null"
    monkeypatch.setattr(
        main, "REGISTRY", school_guard.build_registry_from_env({"FIREBASE_DB_URL": fake_rtdb["url"]})
    )
    res = client.get("/api/timetable", params={"grade": 1, "class_num": 2})
    assert res.status_code == 503
    assert "schoolName" in res.json()["detail"]


# ── 등록 학교 조회 ──────────────────────────────────────────────────────────

def test_registered_school_timetable_ok(client):
    res = client.get("/api/timetable", params={"school_name": REGISTERED, "grade": 1, "class_num": 2})
    assert res.status_code == 200
    data = res.json()
    assert data["school_name"] == REGISTERED
    assert data["schedule"][0]["day"] == "월요일"
    assert data["schedule"][0]["periods"][0] == {"period": 1, "lesson": "국어", "teacher": None}
    assert data["schedule"][0]["periods"][1] == {"period": 2, "lesson": "수학", "teacher": None}


def test_school_name_omitted_defaults_to_registered(client):
    res = client.get("/api/timetable", params={"grade": 1, "class_num": 2})
    assert res.status_code == 200
    assert res.json()["school_name"] == REGISTERED


def test_school_name_with_spacing_or_padding_ok(client):
    for name in ["중계 중학교", " 중계중학교 ", "중계중학교"]:
        res = client.get("/api/timetable", params={"school_name": name, "grade": 1, "class_num": 2})
        assert res.status_code == 200, name
        assert res.json()["school_name"] == REGISTERED  # 응답은 등록 학교 이름으로 통일


def test_other_school_is_forbidden(client):
    res = client.get("/api/timetable", params={"school_name": "서울중학교", "grade": 1, "class_num": 2})
    assert res.status_code == 403
    assert REGISTERED in res.json()["detail"]


def test_homeroom_registered_ok_and_other_forbidden(client):
    ok = client.get("/api/homeroom", params={"school_name": REGISTERED, "grade": 1, "class_num": 2})
    assert ok.status_code == 200
    assert ok.json()["homeroom"] == "김담임"

    blocked = client.get("/api/homeroom", params={"school_name": "부산중학교", "grade": 1, "class_num": 2})
    assert blocked.status_code == 403


def test_forbidden_school_is_not_cached_as_registered(client):
    """403 요청이 캐시에 남아 등록 학교 응답을 오염시키지 않는지."""
    assert client.get("/api/timetable", params={"school_name": "서울중학교", "grade": 1, "class_num": 2}).status_code == 403
    res = client.get("/api/timetable", params={"school_name": REGISTERED, "grade": 1, "class_num": 2})
    assert res.status_code == 200
    assert res.json()["school_name"] == REGISTERED


# ── 닫히는 쪽(fail closed) ──────────────────────────────────────────────────

def test_unconfigured_registry_fails_closed(monkeypatch, client):
    monkeypatch.setattr(main, "REGISTRY", school_guard.SchoolRegistry(None))
    for path, params in [
        ("/api/timetable", {"grade": 1, "class_num": 2}),
        ("/api/timetable", {"school_name": REGISTERED, "grade": 1, "class_num": 2}),
        ("/api/homeroom", {"grade": 1, "class_num": 2}),
        ("/api/schools", {"query": "중계중"}),
        ("/api/schools", {"query": "서울"}),
    ]:
        res = client.get(path, params=params)
        assert res.status_code == 503, (path, res.status_code, res.text)
        assert "schools" not in res.json()


def test_unreachable_rtdb_fails_closed(monkeypatch, client):
    def boom():
        raise school_guard.RegistryUnavailable("RTDB 연결 실패: timed out")

    monkeypatch.setattr(main, "REGISTRY", school_guard.SchoolRegistry(boom, source="rtdb"))
    res = client.get("/api/timetable", params={"school_name": REGISTERED, "grade": 1, "class_num": 2})
    assert res.status_code == 503
    assert "RTDB" in res.json()["detail"]


def test_health_reports_lock_state(client):
    body = client.get("/api/health").json()
    assert body["school_lock"]["configured"] is True

    deep = client.get("/api/health", params={"deep": "true"}).json()
    assert deep["school_lock"]["locked"] is True
    assert deep["school_lock"]["registered_school"] == REGISTERED
    assert "error" not in deep["school_lock"]


def test_health_deep_reports_rtdb_error(monkeypatch, client):
    def boom():
        raise school_guard.RegistryUnavailable("RTDB 연결 실패: timed out")

    monkeypatch.setattr(main, "REGISTRY", school_guard.SchoolRegistry(boom, source="rtdb"))
    body = client.get("/api/health", params={"deep": "true"}).json()
    assert body["school_lock"]["locked"] is False
    assert "RTDB" in body["school_lock"]["error"]


# ── /api/schools 잠금 ──────────────────────────────────────────────────────

def test_schools_non_admin_gets_only_registered_school(client):
    res = client.get("/api/schools", params={"query": "중계중"})
    assert res.status_code == 200
    data = res.json()
    assert data["count"] == 1
    assert [s["school_name"] for s in data["schools"]] == [REGISTERED]


def test_schools_non_admin_cannot_enumerate_other_schools(client, monkeypatch):
    calls = []
    monkeypatch.setattr(main, "get_school_code", lambda q: calls.append(q) or fake_school_search(q))

    for query in ["서울", "부산중", "중계중학교 말고"]:
        res = client.get("/api/schools", params={"query": query})
        assert res.status_code == 200
        assert res.json()["count"] == 0
        assert res.json()["schools"] == []
    assert calls == []  # 등록 학교와 무관한 질의는 컴시간에 보내지 않는다

    # 등록 학교 이름의 일부면 그 학교 하나만
    res = client.get("/api/schools", params={"query": "중계"})
    assert res.json()["count"] == 1
    assert res.json()["schools"][0]["school_name"] == REGISTERED


def test_schools_admin_token_searches_all(monkeypatch, client):
    monkeypatch.setenv("FIREBASE_WEB_API_KEY", "test-key")
    monkeypatch.setenv("FIREBASE_DB_URL", "https://example.firebaseio.com")
    monkeypatch.setattr(school_guard, "verify_id_token", lambda token, api_key: "uid-admin")
    monkeypatch.setattr(school_guard, "read_role", lambda uid, token, db_url: "admin")

    res = client.get("/api/schools", params={"query": "중학교"}, headers={"Authorization": "Bearer fake-token"})
    assert res.status_code == 200
    assert [s["school_name"] for s in res.json()["schools"]] == [REGISTERED, "서울중학교", "부산중학교"]


def test_schools_valid_token_but_not_admin_refused(monkeypatch, client):
    monkeypatch.setenv("FIREBASE_WEB_API_KEY", "test-key")
    monkeypatch.setenv("FIREBASE_DB_URL", "https://example.firebaseio.com")
    monkeypatch.setattr(school_guard, "verify_id_token", lambda token, api_key: "uid-student")
    monkeypatch.setattr(school_guard, "read_role", lambda uid, token, db_url: None)

    res = client.get("/api/schools", params={"query": "서울"}, headers={"Authorization": "Bearer fake-token"})
    assert res.status_code == 403


def test_schools_invalid_token_refused(monkeypatch, client):
    monkeypatch.setenv("FIREBASE_WEB_API_KEY", "test-key")
    monkeypatch.setenv("FIREBASE_DB_URL", "https://example.firebaseio.com")

    def reject(token, api_key):
        raise school_guard.AdminTokenRejected("ID 토큰이 유효하지 않습니다.", 401)

    monkeypatch.setattr(school_guard, "verify_id_token", reject)
    res = client.get("/api/schools", params={"query": "서울"}, headers={"Authorization": "Bearer bad"})
    assert res.status_code == 401


def test_schools_token_without_server_config_closed(client):
    res = client.get("/api/schools", params={"query": "중학교"}, headers={"Authorization": "Bearer fake-token"})
    assert res.status_code == 503
    assert "FIREBASE_WEB_API_KEY" in res.json()["detail"]


# ── 레지스트리 캐시 ─────────────────────────────────────────────────────────

def test_registry_caches_rtdb_reads():
    calls = []
    now = [1000.0]

    def loader():
        calls.append(now[0])
        return REGISTERED

    registry = school_guard.SchoolRegistry(loader, ttl=60, clock=lambda: now[0])
    assert registry.registered_school() == REGISTERED
    now[0] += 30
    assert registry.registered_school() == REGISTERED
    assert len(calls) == 1
    now[0] += 40  # 60초 지나 다시 읽는다
    assert registry.registered_school() == REGISTERED
    assert len(calls) == 2


def test_registry_keeps_last_known_value_when_rtdb_fails():
    state = {"fail": False}
    now = [1000.0]

    def loader():
        if state["fail"]:
            raise school_guard.RegistryUnavailable("RTDB 연결 실패: timed out")
        return REGISTERED

    registry = school_guard.SchoolRegistry(loader, ttl=60, clock=lambda: now[0])
    assert registry.registered_school() == REGISTERED
    state["fail"] = True
    now[0] += 120
    # 마지막으로 읽은 등록 학교로 계속 잠근다(열지 않는다)
    assert registry.registered_school() == REGISTERED
    status = registry.status()
    assert status["locked"] is True
    assert status["stale"] is True
    assert "RTDB" in status["last_error"]


def test_registry_without_value_and_failing_loader_raises():
    def loader():
        raise school_guard.RegistryUnavailable("RTDB 연결 실패")

    registry = school_guard.SchoolRegistry(loader, ttl=60)
    with pytest.raises(school_guard.RegistryUnavailable):
        registry.registered_school()
    assert registry.status()["locked"] is False


# ── 환경변수 해석 ───────────────────────────────────────────────────────────

def test_build_registry_from_env_static_school():
    registry = school_guard.build_registry_from_env({"REGISTERED_SCHOOL": "중계중학교"})
    assert registry.registered_school() == REGISTERED
    assert registry.status()["source"] == "env"


def test_build_registry_from_env_rtdb_wins_when_available(monkeypatch):
    def fake_http_json(url, params=None, timeout=None):
        assert url.endswith("/settings/schoolName.json")
        assert params == {"auth": "sekret"}
        return "중계중학교"

    monkeypatch.setattr(school_guard, "http_json", fake_http_json)
    registry = school_guard.build_registry_from_env(
        {
            "FIREBASE_DB_URL": "https://school-on-platform-default-rtdb.asia-southeast1.firebasedatabase.app",
            "FIREBASE_DB_SECRET": "sekret",
            "REGISTERED_SCHOOL": "다른학교",
        }
    )
    assert registry.registered_school() == REGISTERED


def test_build_registry_from_env_empty_db_value_uses_static(monkeypatch):
    monkeypatch.setattr(school_guard, "http_json", lambda url, params=None, timeout=None: None)
    registry = school_guard.build_registry_from_env(
        {
            "FIREBASE_DB_URL": "https://example.firebaseio.com",
            "REGISTERED_SCHOOL": "중계중학교",
        }
    )
    assert registry.registered_school() == REGISTERED


def test_read_registered_school_permission_denied_is_unavailable(monkeypatch):
    def deny(url, params=None, timeout=None):
        raise school_guard.RegistryUnavailable('RTDB 응답 HTTP 401 · { "error" : "Permission denied" }')

    monkeypatch.setattr(school_guard, "http_json", deny)
    with pytest.raises(school_guard.RegistryUnavailable):
        school_guard.read_registered_school("https://example.firebaseio.com")


def test_secret_never_appears_in_error(monkeypatch):
    captured = {}

    def fake_http_json(url, params=None, timeout=None):
        captured["params"] = params
        raise school_guard.RegistryUnavailable("RTDB 연결 실패")

    monkeypatch.setattr(school_guard, "http_json", fake_http_json)
    registry = school_guard.build_registry_from_env(
        {"FIREBASE_DB_URL": "https://example.firebaseio.com", "FIREBASE_DB_SECRET": "top-secret-value"}
    )
    with pytest.raises(school_guard.RegistryUnavailable) as info:
        registry.registered_school()
    assert captured["params"] == {"auth": "top-secret-value"}  # 비밀은 요청에만
    assert "top-secret-value" not in str(info.value)            # 오류 메시지에는 없다


# ── RTDB 동기화 (Render → 컴시간 → /timetable) ──────────────────────────────

class FakeFirebase:
    """firebase-admin 대신 쓰는 메모리 클라이언트."""

    def __init__(self, tree=None, tokens=None):
        self.tree = tree if tree is not None else {}
        self.tokens = tokens or {}
        self.set_calls = []

    # 규칙 없이 동작(관리자 SDK와 같다)
    def get(self, path):
        cur = self.tree
        for part in [p for p in str(path).split('/') if p]:
            if not isinstance(cur, dict) or part not in cur:
                return None
            cur = cur[part]
        return cur

    def set(self, path, value):
        self.set_calls.append((path, value))
        parts = [p for p in str(path).split('/') if p]
        cur = self.tree
        for part in parts[:-1]:
            cur = cur.setdefault(part, {})
        if value is None:
            cur.pop(parts[-1], None)
        else:
            cur[parts[-1]] = value

    def update(self, path, patch):
        base = self.get(path) or {}
        if not isinstance(base, dict):
            base = {}
        merged = dict(base)
        merged.update(patch)
        self.set(path, merged)

    def verify_token(self, token):
        uid = self.tokens.get(token)
        if not uid:
            raise ValueError('invalid token')
        return uid


def _client_with_settings(**overrides):
    settings = dict(timetable_sync.DEFAULT_SETTINGS)
    settings.update(overrides)
    return FakeFirebase(tree={'settings': {'timetableApi': settings}})


def test_sync_writes_rtdb_snapshot(monkeypatch, client):
    fb = _client_with_settings()
    monkeypatch.setattr(main, "CLIENT", fb)

    res = client.post("/api/timetable/sync")
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["updated"] is True
    assert body["skipped_cooldown"] is False
    assert body["schoolName"] == REGISTERED
    assert body["classes"] >= 1

    snapshot = fb.tree["timetable"]
    assert snapshot["schoolName"] == REGISTERED
    assert snapshot["updatedBy"] == "render-sync"
    assert snapshot["updatedByRole"] == "render"
    assert snapshot["manualEdited"] is False
    assert snapshot["updatedAt"] == body["updatedAt"]
    cell = snapshot["weeks"]["0"]["classes"]["1-2"]["periods"]["월"]["1"]
    assert cell == {"lesson": "국어"}
    assert snapshot["weeks"]["0"]["classes"]["1-2"]["periods"]["화"]["1"] == {"lesson": "영어"}


def test_sync_second_call_skips_by_cooldown(monkeypatch, client):
    fb = _client_with_settings()
    monkeypatch.setattr(main, "CLIENT", fb)

    first = client.post("/api/timetable/sync").json()
    second = client.post("/api/timetable/sync").json()
    assert first["updated"] is True
    assert second["updated"] is False
    assert second["skipped_cooldown"] is True
    assert second["remainingSec"] > 0
    assert second["updatedAt"] == first["updatedAt"]
    assert len(fb.set_calls) == 1


def test_sync_uses_admin_cooldown_setting(monkeypatch, client):
    fb = _client_with_settings(manualCooldownMin=30)
    fb.tree["timetable"] = {"schoolName": REGISTERED, "updatedAt": timetable_sync.now_ms() - 10 * 60000}
    monkeypatch.setattr(main, "CLIENT", fb)

    body = client.post("/api/timetable/sync").json()
    assert body["updated"] is False
    assert body["skipped_cooldown"] is True
    assert body["cooldownMin"] == 30
    assert 19 * 60 <= body["remainingSec"] <= 20 * 60 + 5


def test_sync_runs_after_cooldown_passes(monkeypatch, client):
    fb = _client_with_settings()
    fb.tree["timetable"] = {"schoolName": REGISTERED, "updatedAt": timetable_sync.now_ms() - 4 * 60000}
    monkeypatch.setattr(main, "CLIENT", fb)

    body = client.get("/api/timetable/sync").json()
    assert body["updated"] is True


def test_sync_keeps_other_week_when_one_fails(monkeypatch, client):
    fb = _client_with_settings()
    monkeypatch.setattr(main, "CLIENT", fb)

    class HalfBroken(FakeTimeTable):
        def __init__(self, school_name, week_num=0):
            if week_num == 1:
                raise RuntimeError("다음 주 시간표 없음")
            super().__init__(school_name, week_num)

    monkeypatch.setattr(main, "TimeTable", HalfBroken)
    body = client.post("/api/timetable/sync").json()
    assert body["updated"] is True
    assert body["weeks"] == [0]
    assert "1" in body["weekErrors"]
    assert "1" not in fb.tree["timetable"]["weeks"]


def test_sync_fails_when_every_week_fails(monkeypatch, client):
    fb = _client_with_settings()
    monkeypatch.setattr(main, "CLIENT", fb)

    def broken(school_name, week_num=0):
        raise RuntimeError("컴시간 응답 없음")

    monkeypatch.setattr(main, "TimeTable", broken)
    res = client.post("/api/timetable/sync")
    assert res.status_code == 502
    assert "시간표를 가져오지 못했습니다" in res.json()["detail"]
    assert "timetable" not in fb.tree  # 실패하면 아무것도 덮어쓰지 않는다


def test_sync_without_service_account_is_closed(monkeypatch, client):
    res = client.post("/api/timetable/sync")
    assert res.status_code == 503
    assert "FIREBASE_SERVICE_ACCOUNT_JSON" in res.json()["detail"]


def test_sync_without_registered_school_is_closed(monkeypatch, client):
    monkeypatch.setattr(main, "CLIENT", _client_with_settings())
    monkeypatch.setattr(main, "REGISTRY", school_guard.SchoolRegistry(None))
    res = client.post("/api/timetable/sync")
    assert res.status_code == 503


def test_sync_ignores_school_query_and_uses_registered(monkeypatch, client):
    fb = _client_with_settings()
    monkeypatch.setattr(main, "CLIENT", fb)
    seen = {}

    real = main.timetable_sync.sync

    def spy(client_obj, school_name, fetch_week, **kw):
        seen["school"] = school_name
        return real(client_obj, school_name, fetch_week, **kw)

    monkeypatch.setattr(main.timetable_sync, "sync", spy)
    res = client.post("/api/timetable/sync?school_name=서울중학교")
    assert res.status_code == 200
    assert seen["school"] == REGISTERED
    assert fb.tree["timetable"]["schoolName"] == REGISTERED


# ── 컴시간 → 스냅숏 변환 ────────────────────────────────────────────────────

def test_build_week_cleans_lessons_and_keeps_homeroom():
    class TT:
        timetable = {1: {2: [["국어", "()", ""], ["영어"], [], [], ["과학"]]}}

        def get_homeroom(self, grade, klass):
            return "김담임"

    classes = timetable_sync.build_week(TT())
    entry = classes["1-2"]
    assert entry["periods"]["월"] == {"1": {"lesson": "국어"}}
    assert entry["periods"]["화"] == {"1": {"lesson": "영어"}}
    assert entry["periods"]["금"] == {"1": {"lesson": "과학"}}
    assert entry["homeroom"] == "김담임"


def test_build_week_skips_empty_classes():
    class TT:
        timetable = {1: {2: [[], [], [], [], []]}}

    assert timetable_sync.build_week(TT()) == {}


# ── 진짜 pycomcigan(1.5) 응답 모양 ───────────────────────────────────────────

class _Lecture:
    """pycomcigan 의 Lecture/TimeTableData 와 같은 모양(과목·선생님 속성)과 __str__."""

    def __init__(self, period, subject, teacher):
        self.period = period
        self.subject = subject
        self.teacher = teacher

    def __str__(self):
        return f"{self.period}교시: {self.subject}({self.teacher})"


class _RealShapeTT:
    """pycomcigan 1.5: 학년 0 · 반 0 · 요일 0 을 비우고, 요일은 8교시까지 채워서 준다."""

    def __init__(self, empty_fill=True):
        blank = [_Lecture(p, "", "") for p in range(1, 9)] if empty_fill else []
        self.timetable = [
            [],                                                       # 학년 0
            [
                [],                                                   # 반 0
                [                                                     # 1학년 1반
                    [],                                               # 요일 0
                    [_Lecture(1, "국어", "김선생"), _Lecture(2, "수학", "이선생")],
                    [_Lecture(1, "영어", "박선생")] + blank[:7],
                    blank, blank, blank,
                ],
            ],
        ]

    def homeroom(self, grade, klass):
        return "김담임"


def test_build_week_real_pycomcigan_layout():
    classes = timetable_sync.build_week(_RealShapeTT())
    entry = classes["1-1"]
    assert entry["periods"]["월"] == {
        "1": {"lesson": "국어", "teacher": "김선생"},
        "2": {"lesson": "수학", "teacher": "이선생"},
    }
    assert entry["periods"]["화"] == {"1": {"lesson": "영어", "teacher": "박선생"}}
    assert "수" not in entry["periods"], "빈 교시는 저장하지 않는다"
    assert "금" not in entry["periods"]
    assert entry["homeroom"] == "김담임"


def test_api_timetable_real_pycomcigan_layout(client, monkeypatch):
    monkeypatch.setattr(main, "TimeTable", lambda name, week_num=0: _RealShapeTT())
    main._cache.clear()
    res = client.get("/api/timetable", params={"school_name": REGISTERED, "grade": 1, "class_num": 1})
    assert res.status_code == 200
    schedule = res.json()["schedule"]
    assert schedule[0]["day"] == "월요일", "요일 0번(빈칸)을 월요일로 밀지 않는다"
    assert schedule[0]["periods"][0] == {"period": 1, "lesson": "국어", "teacher": "김선생"}
    assert schedule[1]["periods"][0] == {"period": 1, "lesson": "영어", "teacher": "박선생"}
    assert all(p["lesson"] is None for p in schedule[4]["periods"]), "빈 교시는 lesson 없음"


def test_homeroom_of_accepts_both_method_names():
    class Old:
        def get_homeroom(self, grade, klass):
            return "옛담임"

    class New:
        def homeroom(self, grade, klass):
            return "새담임"

    class Blank:
        def homeroom(self, grade, klass):
            return ""

    assert timetable_sync.homeroom_of(Old(), 1, 1) == "옛담임"
    assert timetable_sync.homeroom_of(New(), 1, 1) == "새담임"
    assert timetable_sync.homeroom_of(Blank(), 1, 1) is None
    assert timetable_sync.homeroom_of(object(), 1, 1) is None


def test_clamp_settings_bounds():
    assert timetable_sync.clamp_settings({}) == timetable_sync.DEFAULT_SETTINGS
    assert timetable_sync.clamp_settings({"manualCooldownMin": 0})["manualCooldownMin"] == 1
    assert timetable_sync.clamp_settings({"manualCooldownMin": 99999})["manualCooldownMin"] == 1440
    assert timetable_sync.clamp_settings({"manualCooldownMin": "3"})["manualCooldownMin"] == 3
    assert timetable_sync.clamp_settings({"autoMaxAgeMin": 0})["autoMaxAgeMin"] == 1
    assert timetable_sync.clamp_settings({"dailyRefreshTime": "25:00"})["dailyRefreshTime"] == "07:30"
    assert timetable_sync.clamp_settings({"dailyRefreshTime": "8:00"})["dailyRefreshTime"] == "07:30"
    assert timetable_sync.clamp_settings({"dailyRefreshTime": "23:59"})["dailyRefreshTime"] == "23:59"


def test_build_snapshot_shape():
    snap = timetable_sync.build_snapshot(REGISTERED, {0: {"1-2": {"periods": {}}}}, at=1234567890123)
    assert snap == {
        "schoolName": REGISTERED,
        "updatedAt": 1234567890123,
        "updatedBy": "render-sync",
        "updatedByRole": "render",
        "manualEdited": False,
        "weeks": {"0": {"classes": {"1-2": {"periods": {}}}}},
    }


def test_sync_reads_token_role_with_admin_client(monkeypatch, client):
    fb = _client_with_settings()
    fb.tree["roles"] = {"uid-admin": "admin", "uid-student": None}
    fb.tokens = {"good": "uid-admin", "plain": "uid-student"}
    monkeypatch.setattr(main, "CLIENT", fb)

    ok = client.get("/api/schools", params={"query": "중학교"}, headers={"Authorization": "Bearer good"})
    assert ok.status_code == 200
    assert len(ok.json()["schools"]) == 3

    refused = client.get("/api/schools", params={"query": "중학교"}, headers={"Authorization": "Bearer plain"})
    assert refused.status_code == 403

    bad = client.get("/api/schools", params={"query": "중학교"}, headers={"Authorization": "Bearer nope"})
    assert bad.status_code == 401

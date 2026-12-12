"""
중계 온(ON) — 등록 학교 잠금 (school guard)
==========================================
이 시간표 API 는 GitHub Pages 가 아니라 Render 같은 바깥 호스팅에 올라가므로,
주소를 아는 사람은 누구나 부를 수 있습니다. 그래서 "어느 학교 시간표를 조회할 수 있는가"는
서버가 정해야 하고, 그 기준은 Firebase Realtime Database 의 `/settings/schoolName`
(관리자 콘솔 → 시간표 설정 → 기본 학교 에서 저장하는 값) 입니다.

등록 학교를 읽는 순서
--------------------
1. `FIREBASE_DB_URL` 이 있으면 RTDB REST 로 `/settings/schoolName` 을 읽습니다.
   - `FIREBASE_DB_SECRET` 이 있으면 `?auth=` 로 붙입니다(레거시 database secret, 규칙을 통과).
   - 없으면 익명 읽기 — `database.rules.json` 의 `/settings/schoolName` 이 읽기 공개일 때만 됩니다.
2. RTDB 를 못 읽으면 `REGISTERED_SCHOOL` 환경변수 값을 씁니다(비상용 고정값).
3. 둘 다 없거나 실패하면 `RegistryUnavailable` — 호출부는 503 으로 **닫습니다**.
   (등록 학교를 모를 때 모든 학교를 열어 주는 일은 없습니다.)

캐시
----
`SCHOOL_CACHE_TTL` 초(기본 60초) 동안 메모리에 둡니다. 만료 뒤 다시 읽지 못하면
마지막으로 읽은 값으로 계속 잠급니다 — 잠금이 풀리는 것보다 낫고, RTDB 가 잠깐
응답하지 않아도 학생 화면이 멈추지 않습니다.
"""

import json
import os
import threading
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request

DEFAULT_TTL = 60          # 초
DEFAULT_TIMEOUT = 8.0     # 초 — RTDB/구글 응답을 기다리는 최대 시간
USER_AGENT = "junggye-on-timetable/2.1 (+https://junggye.jjy0205.site)"


class RegistryUnavailable(RuntimeError):
    """등록 학교를 알 수 없음. 호출부는 503 으로 닫아야 합니다."""


class AdminCheckUnavailable(RuntimeError):
    """관리자 확인에 필요한 서버 설정이 없음(웹 API 키·DB 주소 등)."""


class AdminTokenRejected(RuntimeError):
    """ID 토큰이 유효하지 않거나 관리자가 아님.

    `status_code` 는 401(토큰 무효) 또는 403(관리자 아님).
    """

    def __init__(self, message, status_code=401):
        super().__init__(message)
        self.status_code = status_code


# ── 값 다듬기 ────────────────────────────────────────────────────────────────

def normalize_school(name):
    """학교 이름 비교용 정규화 — 앞뒤·중간 공백, 전각/반각, 대소문자를 무시."""
    if not name:
        return ""
    text = unicodedata.normalize("NFKC", str(name))
    return "".join(text.split()).casefold()


# ── RTDB 읽기 (표준 라이브러리만) ────────────────────────────────────────────

def http_json(url, *, params=None, timeout=DEFAULT_TIMEOUT):
    """GET 한 번. 실패는 예외로 올리고, 메시지에는 비밀 값(?auth=)을 넣지 않는다."""
    if params:
        url = url + "?" + urllib.parse.urlencode(params)
    request = urllib.request.Request(
        url,
        headers={"Accept": "application/json", "User-Agent": USER_AGENT},
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            body = response.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as exc:
        snippet = ""
        try:
            snippet = " ".join(exc.read().decode("utf-8", "replace").split())[:160]
        except Exception:  # noqa: BLE001 - 오류 본문을 못 읽어도 위쪽은 살린다
            pass
        raise RegistryUnavailable(
            f"RTDB 응답 HTTP {exc.code}{' · ' + snippet if snippet else ''}"
        ) from exc
    except (urllib.error.URLError, OSError) as exc:
        reason = getattr(exc, "reason", exc)
        raise RegistryUnavailable(f"RTDB 연결 실패: {reason}") from exc

    if not body.strip():
        return None
    try:
        return json.loads(body)
    except ValueError as exc:
        raise RegistryUnavailable("RTDB 응답이 JSON 이 아닙니다.") from exc


def read_registered_school(db_url, secret="", timeout=DEFAULT_TIMEOUT):
    """`/settings/schoolName` 을 읽어 문자열로 돌려준다. 없으면 RegistryUnavailable."""
    url = db_url.rstrip("/") + "/settings/schoolName.json"
    params = {"auth": secret} if secret else None
    raw = http_json(url, params=params, timeout=timeout)
    if isinstance(raw, dict):  # 방어: 혹시 {"name": ...} 형태로 저장돼 있으면
        raw = raw.get("name") or raw.get("schoolName")
    if isinstance(raw, str) and raw.strip():
        return raw.strip()
    raise RegistryUnavailable(
        "/settings/schoolName 이 비어 있습니다. 관리자 콘솔 → 시간표 설정 → 기본 학교에서 저장해 주세요."
    )


# ── 로더 ────────────────────────────────────────────────────────────────────

def rtdb_loader(db_url, secret="", timeout=DEFAULT_TIMEOUT):
    def load():
        return read_registered_school(db_url, secret=secret, timeout=timeout)

    return load


def static_loader(name):
    def load():
        value = (name or "").strip()
        if not value:
            raise RegistryUnavailable("REGISTERED_SCHOOL 이 비어 있습니다.")
        return value

    return load


def client_loader(client):
    """firebase-admin(서비스 계정)으로 `/settings/schoolName` 을 읽는다 — 규칙을 통과한다."""

    def load():
        try:
            raw = client.get("/settings/schoolName")
        except Exception as exc:  # noqa: BLE001 - 연결·권한 오류
            raise RegistryUnavailable(f"firebase-admin 읽기 실패: {exc}") from exc
        if isinstance(raw, str) and raw.strip():
            return raw.strip()
        raise RegistryUnavailable(
            "/settings/schoolName 이 비어 있습니다. 관리자 콘솔 → 시간표 설정 → 기본 학교에서 저장해 주세요."
        )

    return load


def combined_loader(loaders):
    """앞의 로더부터 시도하고, 모두 실패하면 오류를 모아서 올린다."""

    def load():
        errors = []
        for loader in loaders:
            try:
                return loader()
            except RegistryUnavailable as exc:
                errors.append(str(exc))
        raise RegistryUnavailable(" / ".join(errors) or "등록 학교를 읽을 수 없습니다.")

    return load


# ── 레지스트리(캐시 포함) ───────────────────────────────────────────────────

class SchoolRegistry:
    def __init__(self, loader=None, ttl=DEFAULT_TTL, source="none", clock=time.time):
        self._loader = loader
        self._ttl = max(0, ttl)
        self._source = source
        self._clock = clock
        self._value = None
        self._fetched_at = 0.0
        self._last_error = None
        self._data_lock = threading.Lock()
        self._fetch_lock = threading.Lock()

    @property
    def source(self):
        return self._source

    def _fresh(self, now):
        return self._value is not None and (now - self._fetched_at) < self._ttl

    def registered_school(self):
        """등록 학교 이름. 모르면 RegistryUnavailable."""
        now = self._clock()
        with self._data_lock:
            if self._fresh(now):
                return self._value
            last_known = self._value

        if self._loader is None:
            if last_known:
                return last_known
            raise RegistryUnavailable(
                "FIREBASE_DB_URL(또는 REGISTERED_SCHOOL) 환경변수가 없습니다. 서버 설정을 확인해 주세요."
            )

        with self._fetch_lock:  # 한 번에 하나만 새로 읽는다
            now = self._clock()
            with self._data_lock:
                if self._fresh(now):
                    return self._value
            try:
                value = (self._loader() or "").strip()
            except RegistryUnavailable as exc:
                with self._data_lock:
                    self._last_error = str(exc)
                    stale = self._value
                if stale:  # 마지막으로 읽은 등록 학교로 계속 잠근다
                    return stale
                raise
            if not value:
                with self._data_lock:
                    self._last_error = "등록 학교 값이 비어 있습니다."
                    stale = self._value
                if stale:
                    return stale
                raise RegistryUnavailable("등록 학교 값이 비어 있습니다.")
            with self._data_lock:
                self._value = value
                self._fetched_at = self._clock()
                self._last_error = None
            return value

    def status(self):
        """`/api/health` 등에 쓸 잠금 상태(비밀 값 없음)."""
        with self._data_lock:
            value = self._value
            fetched_at = self._fetched_at
            error = self._last_error
        now = self._clock()
        return {
            "configured": self._loader is not None,
            "locked": bool(value),
            "registered_school": value,
            "source": self._source,
            "cache_ttl_sec": self._ttl,
            "age_sec": int(now - fetched_at) if value else None,
            "stale": bool(value) and (now - fetched_at) >= self._ttl,
            "last_error": error,
        }


def build_registry_from_env(env=None, client=None):
    """환경변수(+서비스 계정 클라이언트)로 레지스트리를 만든다(Render 대시보드에서 설정)."""
    env = os.environ if env is None else env
    db_url = (env.get("FIREBASE_DB_URL") or "").strip()
    secret = (env.get("FIREBASE_DB_SECRET") or "").strip()
    static = (env.get("REGISTERED_SCHOOL") or "").strip()
    try:
        ttl = int(str(env.get("SCHOOL_CACHE_TTL") or DEFAULT_TTL).strip())
    except ValueError:
        ttl = DEFAULT_TTL
    try:
        timeout = float(str(env.get("FIREBASE_TIMEOUT") or DEFAULT_TIMEOUT).strip())
    except ValueError:
        timeout = DEFAULT_TIMEOUT

    loaders = []
    if client is not None:
        loaders.append(client_loader(client))
    if db_url:
        loaders.append(rtdb_loader(db_url, secret=secret, timeout=timeout))
    if static:
        loaders.append(static_loader(static))

    if not loaders:
        return SchoolRegistry(None, ttl=ttl, source="none")
    source = "admin" if client is not None else ("rtdb" if db_url else "env")
    if client is not None and static:
        source = "admin+env"
    return SchoolRegistry(combined_loader(loaders), ttl=ttl, source=source)


# ── 관리자 ID 토큰 확인 (/api/schools 전체 검색용) ──────────────────────────

def verify_id_token(id_token, api_key, timeout=DEFAULT_TIMEOUT):
    """Firebase ID 토큰을 Identity Toolkit 에 물어 확인하고 uid 를 돌려준다."""
    if not api_key:
        raise AdminCheckUnavailable("FIREBASE_WEB_API_KEY 가 설정되지 않았습니다.")
    if not id_token:
        raise AdminTokenRejected("ID 토큰이 없습니다.", 401)
    url = (
        "https://identitytoolkit.googleapis.com/v1/accounts:lookup?"
        + urllib.parse.urlencode({"key": api_key})
    )
    payload = json.dumps({"idToken": id_token}).encode("utf-8")
    request = urllib.request.Request(
        url,
        data=payload,
        method="POST",
        headers={
            "Content-Type": "application/json",
            "Accept": "application/json",
            "User-Agent": USER_AGENT,
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            data = json.loads(response.read().decode("utf-8", "replace") or "{}")
    except urllib.error.HTTPError as exc:
        raise AdminTokenRejected("ID 토큰이 유효하지 않습니다.", 401) from exc
    except (urllib.error.URLError, OSError) as exc:
        reason = getattr(exc, "reason", exc)
        raise AdminCheckUnavailable(f"ID 토큰 확인에 연결하지 못했습니다: {reason}") from exc
    except ValueError as exc:
        raise AdminCheckUnavailable("ID 토큰 확인 응답을 읽지 못했습니다.") from exc

    users = data.get("users") or []
    uid = (users[0] or {}).get("localId") if users else None
    if not uid:
        raise AdminTokenRejected("ID 토큰이 유효하지 않습니다.", 401)
    return uid


def read_role(uid, id_token, db_url, timeout=DEFAULT_TIMEOUT):
    """본인 토큰으로 `/roles/{uid}` 를 읽는다(규칙상 본인 역할은 읽을 수 있음)."""
    if not db_url:
        raise AdminCheckUnavailable("FIREBASE_DB_URL 이 설정되지 않았습니다.")
    url = f"{db_url.rstrip('/')}/roles/{urllib.parse.quote(str(uid), safe='')}.json"
    try:
        raw = http_json(url, params={"auth": id_token}, timeout=timeout)
    except RegistryUnavailable as exc:
        raise AdminCheckUnavailable(f"역할을 확인하지 못했습니다: {exc}") from exc
    return raw if isinstance(raw, str) else None

"""
중계 온(ON) — firebase-admin 클라이언트
=====================================
Render 에서 컴시간(pycomcigan) 시간표를 가져와 Firebase RTDB 에 쓰기 위한 관리자 연결입니다.
`/timetable` 은 규칙에서 `.read: auth != null` · 클라이언트 쓰기 제한이므로,
서버는 **서비스 계정(firebase-admin)** 으로 규칙을 통과해 읽고 씁니다.

설정 (Render → Environment)
    FIREBASE_SERVICE_ACCOUNT_JSON   서비스 계정 키 JSON **문자열 전체** (한 줄)
    FIREBASE_SERVICE_ACCOUNT_FILE   또는 키 파일 경로 (로컬 테스트용)
    FIREBASE_DB_URL                 RTDB 주소 (필수)
"""

import json
import os

_APP = None
_APP_LOCK_ERROR = None


class FirebaseUnavailable(RuntimeError):
    """firebase-admin 을 쓸 수 없음(설정 없음·패키지 없음·키 오류)."""


class FirebaseClient:
    """firebase-admin 위의 얇은 래퍼 — 테스트에서는 같은 메서드를 가진 가짜를 끼운다."""

    def __init__(self, app, db_url):
        self._app = app
        self.db_url = db_url

    def _ref(self, path):
        from firebase_admin import db
        return db.reference(path, app=self._app)

    def get(self, path):
        return self._ref(path).get()

    def set(self, path, value):
        self._ref(path).set(value)

    def update(self, path, patch):
        self._ref(path).update(patch)

    def verify_token(self, id_token):
        from firebase_admin import auth
        return auth.verify_id_token(id_token, app=self._app)['uid']


def build_client_from_env(env=None):
    """설정이 없으면 None. 설정이 있는데 잘못됐으면 FirebaseUnavailable."""
    global _APP, _APP_LOCK_ERROR
    env = os.environ if env is None else env
    raw = (env.get('FIREBASE_SERVICE_ACCOUNT_JSON') or '').strip()
    path = (env.get('FIREBASE_SERVICE_ACCOUNT_FILE') or '').strip()
    db_url = (env.get('FIREBASE_DB_URL') or '').strip()

    if not raw and not path:
        return None
    if not db_url:
        raise FirebaseUnavailable('FIREBASE_DB_URL 이 없습니다. RTDB 주소를 환경변수로 넣어 주세요.')
    if raw:
        try:
            info = json.loads(raw)
        except ValueError as exc:
            raise FirebaseUnavailable('FIREBASE_SERVICE_ACCOUNT_JSON 이 올바른 JSON 이 아닙니다.') from exc
        if not isinstance(info, dict) or not info.get('private_key'):
            raise FirebaseUnavailable('FIREBASE_SERVICE_ACCOUNT_JSON 에 private_key 가 없습니다.')

    try:
        import firebase_admin
        from firebase_admin import credentials
    except Exception as exc:  # noqa: BLE001 - 패키지 미설치
        raise FirebaseUnavailable(
            'firebase-admin 패키지가 없습니다. requirements.txt 를 설치해 주세요.'
        ) from exc

    if _APP is not None:
        return FirebaseClient(_APP, db_url)

    try:
        if raw:
            cred = credentials.Certificate(info)
        else:
            cred = credentials.Certificate(path)
        _APP = firebase_admin.initialize_app(cred, {'databaseURL': db_url}, name='junggye-on-timetable')
    except FirebaseUnavailable:
        raise
    except Exception as exc:  # noqa: BLE001 - 키/권한 오류
        _APP_LOCK_ERROR = str(exc)
        raise FirebaseUnavailable(f'서비스 계정으로 초기화하지 못했습니다: {exc}') from exc
    return FirebaseClient(_APP, db_url)

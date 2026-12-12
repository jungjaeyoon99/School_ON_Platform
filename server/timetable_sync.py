"""
중계 온(ON) — 시간표 동기화 (Render → 컴시간 → RTDB)
==================================================
학생 화면은 Render 를 직접 부르지 않습니다. Render 가 컴시간(pycomcigan)에서
시간표를 가져와 Firebase RTDB `/timetable` 에 **스냅숏**으로 써 두면, 모든 학생이
그 스냅숏을 읽습니다. 덕분에 컴시간 서버 부하와 Render 무료 플랜의 느린 첫 응답이
사용자 화면에 직접 닿지 않습니다.

잠금
----
동기화 대상 학교는 언제나 **RTDB 에 등록된 학교 하나**입니다(`/settings/schoolName`).
학교를 확인할 수 없으면 동기화하지 않습니다(호출부에서 503).

쿨다운
------
`/settings/timetableApi/manualCooldownMin`(기본 3분) 안에 이미 갱신했다면
컴시간을 다시 부르지 않고 `skipped_cooldown` 을 돌려줍니다. 동시에 여러 명이
눌러도 프로세스 안에서는 한 번만 실행합니다(락).

RTDB 모양
---------
/timetable
  schoolName    "중계중학교"
  updatedAt     1797... (ms)      ← 스냅숏을 쓴 시각
  updatedBy     "render-sync" | uid
  updatedByRole "render" | "admin" | "subadmin"
  manualEdited  false
  weeks
    0
      classes
        1-2
          periods
            월 { "1": { "lesson": "국어", "teacher": "김선생" }, ... }
            화 { ... }
          homeroom  "김담임" (있을 때)
"""

import math
import threading
import time

DAY_KEYS = ['월', '화', '수', '목', '금']
MAX_LESSON_LEN = 40
MAX_TEACHER_LEN = 20
WEEKS = (0, 1)

DEFAULT_SETTINGS = {
    'manualCooldownMin': 3,
    'autoMaxAgeMin': 120,
    'dailyRefreshTime': '07:30',
}

_SETTINGS_BOUNDS = {
    'manualCooldownMin': (1, 1440),
    'autoMaxAgeMin': (1, 10080),
}

_SYNC_LOCK = threading.Lock()


class SyncError(RuntimeError):
    """동기화 실패(컴시간 응답 없음 등) — 호출부는 502 로 알린다."""


def now_ms():
    return int(time.time() * 1000)


def clamp_settings(raw):
    """RTDB 값 → 안전한 설정. 범위를 벗어나거나 비었으면 기본값."""
    raw = raw if isinstance(raw, dict) else {}
    out = dict(DEFAULT_SETTINGS)
    for key, (low, high) in _SETTINGS_BOUNDS.items():
        value = raw.get(key)
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            continue
        out[key] = max(low, min(high, int(value)))
    hhmm = raw.get('dailyRefreshTime')
    if isinstance(hhmm, str) and _valid_hhmm(hhmm):
        out['dailyRefreshTime'] = hhmm
    return out


def _valid_hhmm(value):
    if len(value) != 5 or value[2] != ':':
        return False
    hh, mm = value[:2], value[3:]
    return hh.isdigit() and mm.isdigit() and int(hh) <= 23 and int(mm) <= 59


def read_settings(client):
    try:
        return clamp_settings(client.get('/settings/timetableApi'))
    except Exception:  # noqa: BLE001 - 설정을 못 읽으면 기본값으로 동기화는 계속한다
        return dict(DEFAULT_SETTINGS)


def read_status(client):
    """`/timetable` 의 머리 정보만. 없으면 빈 dict."""
    try:
        snap = client.get('/timetable')
    except Exception:  # noqa: BLE001
        return {}
    if not isinstance(snap, dict):
        return {}
    return {
        'schoolName': snap.get('schoolName'),
        'updatedAt': snap.get('updatedAt') if isinstance(snap.get('updatedAt'), (int, float)) else None,
        'updatedBy': snap.get('updatedBy'),
        'updatedByRole': snap.get('updatedByRole'),
        'manualEdited': snap.get('manualEdited') is True,
    }


def _clean_lesson(raw):
    text = str(raw).strip()
    if text in ('', '()', 'None', 'null'):
        return None
    return text[:MAX_LESSON_LEN]


def build_week(timetable):
    """pycomcigan TimeTable → { '1-2': {'periods': {...}, 'homeroom': ...}, ... }"""
    raw = getattr(timetable, 'timetable', None)
    if raw is None:
        raise SyncError('컴시간 응답에 시간표가 없습니다.')

    pairs = raw.items() if isinstance(raw, dict) else list(enumerate(raw))
    classes = {}
    for grade_key, by_class in pairs:
        try:
            grade = int(grade_key)
        except (TypeError, ValueError):
            continue
        if grade < 1 or grade > 6 or by_class is None:
            continue
        class_pairs = by_class.items() if isinstance(by_class, dict) else list(enumerate(by_class))
        for class_key, days in class_pairs:
            try:
                klass = int(class_key)
            except (TypeError, ValueError):
                continue
            if klass < 1 or klass > 30 or not days:
                continue

            periods = {}
            if isinstance(days, dict):  # 방어: {0: [...], 1: [...]} 형태로 오는 경우
                days = [days.get(i) for i in range(len(days))]
            for day_index, day_key in enumerate(DAY_KEYS):
                if day_index >= len(days):
                    break
                day_schedule = days[day_index] or []
                for period_index, cell in enumerate(day_schedule):
                    lesson = _clean_lesson(cell)
                    if not lesson:
                        continue
                    periods.setdefault(day_key, {})[str(period_index + 1)] = {'lesson': lesson}

            if not periods:
                continue
            entry = {'periods': periods}
            homeroom = _safe_homeroom(timetable, grade, klass)
            if homeroom:
                entry['homeroom'] = homeroom
            classes['%d-%d' % (grade, klass)] = entry
    return classes


def _safe_homeroom(timetable, grade, klass):
    getter = getattr(timetable, 'get_homeroom', None)
    if not callable(getter):
        return None
    try:
        value = getter(grade, klass)
    except Exception:  # noqa: BLE001 - 담임 정보는 없을 수 있다
        return None
    if isinstance(value, str) and value.strip() and value.strip() != '()':
        return value.strip()[:MAX_LESSON_LEN]
    return None


def build_snapshot(school_name, weeks_classes, *, at=None, updated_by='render-sync', role='render', manual=False):
    return {
        'schoolName': school_name,
        'updatedAt': int(at if at is not None else now_ms()),
        'updatedBy': updated_by,
        'updatedByRole': role,
        'manualEdited': bool(manual),
        'weeks': {str(week): {'classes': classes} for week, classes in weeks_classes.items()},
    }


def _cooldown_result(cooldown_min, updated_at, now):
    remaining_ms = max(0, (updated_at + cooldown_min * 60000) - now)
    return {
        'updated': False,
        'skipped_cooldown': True,
        'updatedAt': updated_at,
        'cooldownMin': cooldown_min,
        'remainingSec': int(math.ceil(remaining_ms / 1000)),
    }


def sync(client, school_name, fetch_week, *, now=None, force=False):
    """시간표를 가져와 `/timetable` 에 쓴다. 결과 상태 dict 를 돌려준다.

    fetch_week(week:int) 은 pycomcigan TimeTable 을 돌려주는 함수(테스트에서 바꿔 끼움).
    """
    at = int(now if now is not None else now_ms())
    settings = read_settings(client)
    cooldown_min = settings['manualCooldownMin']
    status = read_status(client)
    updated_at = status.get('updatedAt')

    if updated_at and not force:
        if at - updated_at < cooldown_min * 60000:
            result = _cooldown_result(cooldown_min, int(updated_at), at)
            result['schoolName'] = status.get('schoolName') or school_name
            return result

    if not _SYNC_LOCK.acquire(blocking=False):
        # 다른 요청이 이미 가져오는 중 — 기다리지 않고 지금 상태를 알려 준다
        return {
            'updated': False,
            'skipped_cooldown': False,
            'busy': True,
            'updatedAt': updated_at,
            'cooldownMin': cooldown_min,
            'remainingSec': 0,
            'schoolName': status.get('schoolName') or school_name,
        }
    try:
        # 락을 잡은 뒤 한 번 더 확인(그 사이 다른 요청이 끝냈을 수 있다)
        if not force:
            latest = read_status(client)
            latest_at = latest.get('updatedAt')
            if latest_at and at - latest_at < cooldown_min * 60000:
                result = _cooldown_result(cooldown_min, int(latest_at), at)
                result['schoolName'] = latest.get('schoolName') or school_name
                return result

        weeks = {}
        errors = {}
        for week in WEEKS:
            try:
                weeks[week] = build_week(fetch_week(week))
            except Exception as exc:  # noqa: BLE001 - 한 주만 실패해도 나머지는 저장
                errors[str(week)] = str(exc)

        if not weeks:
            raise SyncError('컴시간에서 시간표를 가져오지 못했습니다: %s' % '; '.join(sorted(errors.values()))[:300])

        snapshot = build_snapshot(school_name, weeks, at=at)
        client.set('/timetable', snapshot)

        result = {
            'updated': True,
            'skipped_cooldown': False,
            'updatedAt': snapshot['updatedAt'],
            'cooldownMin': cooldown_min,
            'remainingSec': 0,
            'schoolName': school_name,
            'weeks': sorted(weeks.keys()),
            'classes': sum(len(classes) for classes in weeks.values()),
        }
        if errors:
            result['weekErrors'] = errors
        return result
    finally:
        _SYNC_LOCK.release()

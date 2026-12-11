# 중계 온(ON) — 시간표 API (server/)

컴시간 알리미(pycomcigan)를 감싼 FastAPI 서버입니다.
GitHub Pages는 정적 호스팅이라 파이썬을 실행할 수 없으므로, 이 폴더만 Render(무료) 등에 따로 배포합니다.

## 로컬 실행

```bash
cd server
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

- 상태 확인: <http://127.0.0.1:8000/api/health>
- 시간표 예시: <http://127.0.0.1:8000/api/timetable?school_name=중계중학교&grade=1&class_num=2&week=0>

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

> 무료 플랜은 일정 시간 요청이 없으면 잠들어 첫 응답이 30초 안팎 걸릴 수 있습니다.
> 서버는 10분 캐시로 컴시간 서버 부하를 줄입니다.

## CORS

`ALLOWED_ORIGINS` 환경변수(쉼표 구분)로 허용 출처를 지정합니다.
기본값은 `https://junggye.jjy0205.site`, `https://jungjaeyoon99.github.io` 이고,
`*.github.io`·`*.jjy0205.site` 도 정규식으로 허용합니다.

## 데이터 형식

```json
{
  "school_name": "중계중학교",
  "grade": 1,
  "class_num": 2,
  "week": 0,
  "schedule": [
    {"day": "월요일", "periods": [{"period": 1, "lesson": "국어"}]}
  ]
}
```

/* ==========================================================================
   중계 온(ON) — demo-seed.js
   In-memory preview dataset used when Firebase is not configured (?demo=1).
   Nothing here is real student data.
   ========================================================================== */
(function (global) {
  'use strict';

  const SOP = (global.SOP = global.SOP || {});
  const MIN = 60 * 1000;
  const HOUR = 60 * MIN;
  const DAY = 24 * HOUR;

  function seedNow() {
    const now = Date.now();
    const today = new Date();
    const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const day = (offset) => ymd(new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset));

    const uid = { admin: 'demo-admin-0001', subadmin: 'demo-sub-0002', council: 'demo-council-0003', student: 'demo-student-0004', friend: 'demo-friend-0005' };

    const users = {};
    function user(key, name, sid, email) {
      const g = Number(sid[0]), c = Number(sid.slice(1, 3)), n = Number(sid.slice(3, 5));
      users[uid[key]] = {
        name, studentId: sid, email,
        grade: g, classNum: c, number: n,
        createdAt: now - 40 * DAY, blockedTabs: {}, blocks: {}, timeoutUntil: 0,
      };
    }
    user('admin', '한지우', '30101', 'jiwoo@demo.school');
    user('subadmin', '오세린', '30205', 'serin@demo.school');
    user('council', '윤도현', '20114', 'dohyun@demo.school');
    user('student', '김민서', '10224', 'minseo@demo.school');
    user('friend', '박예린', '10211', 'yerin@demo.school');

    const notices = {
      n1: {
        title: '12월 학사 일정 안내',
        body: '안녕하세요, 중계중학교 학생회입니다.\n\n· 12/9(수)~12/11(금) 2학기 기말고사\n· 12/18(금) 학급 임원 선거\n· 12/23(수)~1/5(화) 겨울방학\n\n시험 기간에는 채팅방 이용이 10분으로 제한됩니다. 양해 부탁드립니다.',
        authorUid: uid.admin, authorName: '한지우', authorRole: 'admin',
        createdAt: now - 3 * HOUR, deleted: false, pinned: true,
      },
      n2: {
        title: '급식 메뉴 변경 (12/12)',
        body: '12/12(토) 급식은 사정상 카레라이스에서 오므라이스로 변경되었습니다.',
        authorUid: uid.council, authorName: '윤도현', authorRole: 'studentcouncil',
        createdAt: now - 26 * HOUR, deleted: false,
      },
      n3: {
        title: '체육복 착용 안내',
        body: '체육 시간에는 체육복을 착용해 주세요. 미착용 시 참관합니다.',
        authorUid: uid.subadmin, authorName: '오세린', authorRole: 'subadmin',
        createdAt: now - 30 * HOUR, deleted: true, deletedBy: uid.admin, deletedByRole: 'admin', deletedAt: now - 20 * HOUR,
      },
    };

    const schedules = {
      '1-2': {
        s1: { title: '기말고사 대비 수학 스터디', date: day(0), time: '방과 후 16:00', place: '2층 도서관', body: '2단원 이차방정식 중심으로 기출 20문항 풀이합니다. 계산기 지참.', authorUid: uid.council, authorName: '윤도현', authorRole: 'studentcouncil', createdAt: now - 5 * HOUR, deleted: false },
        s2: { title: '국어 수행평가 준비 모임', date: day(1), time: '점심시간', place: '1-2 교실', body: '시 낭송 조별 연습. 대본 각자 준비.', authorUid: uid.student, authorName: '김민서', authorRole: 'user', createdAt: now - 9 * HOUR, deleted: false },
        s3: { title: '체육 축구반 대항전', date: day(2), time: '5교시', place: '운동장', body: '1-2 vs 1-5. 응원 오세요!', authorUid: uid.friend, authorName: '박예린', authorRole: 'user', createdAt: now - 2 * DAY, deleted: false },
        s4: { title: '반 청소 당번 정리', date: day(6), time: '종례 후', place: '1-2 교실', body: '이번 주 당번: 11~20번.', authorUid: uid.student, authorName: '김민서', authorRole: 'user', createdAt: now - 3 * DAY, deleted: false },
      },
      '1-3': {
        s5: { title: '1-3 수학 모의고사', date: day(1), time: '3교시', place: '1-3 교실', body: '다른 반 일정 (반 스코프 확인용)', authorUid: uid.council, authorName: '윤도현', authorRole: 'studentcouncil', createdAt: now - 20 * HOUR, deleted: false },
      },
    };

    const infoPosts = {
      p1: { title: '영어 수행평가 만점 받은 비법', body: '본문 3번 이상 필사하고, 모르는 단어는 문장째로 외우면 됩니다. 시험 전날엔 소리 내서 5번 읽기!', authorUid: uid.student, authorName: '김민서', authorRole: 'user', color: 'lavender', createdAt: now - 4 * HOUR, deleted: false },
      p2: { title: '과학 선생님 출제 스타일', body: '실험 과정·결론 서술형이 매번 나옵니다. 교과서 각 단원 "탐구하기" 박스 위주로 보세요.', authorUid: uid.friend, authorName: '박예린', authorRole: 'user', color: 'sage', createdAt: now - 8 * HOUR, deleted: false },
      p3: { title: '수학 오답노트 양식 공유', body: '① 문제 ② 틀린 이유 ③ 바른 풀이 ④ 비슷한 문제 1개. 이 순서로 쓰면 복습 시간이 절반으로 줄어요.', authorUid: uid.council, authorName: '윤도현', authorRole: 'studentcouncil', color: 'sand', createdAt: now - 27 * HOUR, deleted: false },
      p4: { title: '한자 암기 팁', body: '부수끼리 묶어서 외우면 30자씩 외우기 쉬워집니다. 예: 氵(물 수)가 들어간 글자들.', authorUid: uid.student, authorName: '김민서', authorRole: 'user', color: 'ink', createdAt: now - 2 * DAY, deleted: false },
      p5: { title: '시험기간 카페인 조절', body: '에너지드링크는 오후 3시 이후 금지. 대신 물 500ml씩 마시면 집중이 오래 갑니다.', authorUid: uid.friend, authorName: '박예린', authorRole: 'user', color: 'plain', createdAt: now - 3 * DAY, deleted: false },
    };

    const chat = {
      c1: { text: '다들 내일 시험 준비 어떻게 돼?', uid: uid.friend, name: '박예린', role: 'user', studentId: '10211', createdAt: now - 46 * MIN, deleted: false },
      c2: { text: '난 수학 2단원 아직도 헷갈림 ㅠㅠ', uid: uid.student, name: '김민서', role: 'user', studentId: '10224', createdAt: now - 44 * MIN, deleted: false },
      c3: { text: '이차방정식 근의 공식은 무조건 나와요. 판별식도 같이 외우세요.', uid: uid.council, name: '윤도현', role: 'studentcouncil', studentId: '20114', createdAt: now - 41 * MIN, deleted: false },
      c4: { text: '오 학생회님 감사합니다!', uid: uid.friend, name: '박예린', role: 'user', studentId: '10211', createdAt: now - 39 * MIN, deleted: false },
      c5: { text: '광고 링크 올리면 바로 차단됩니다', uid: uid.admin, name: '한지우', role: 'admin', studentId: '30101', createdAt: now - 30 * MIN, deleted: false },
      c6: { text: 'ㅋㅋㅋ 여기 광고 올리는 사람 있음?', uid: uid.student, name: '김민서', role: 'user', studentId: '10224', createdAt: now - 12 * MIN, deleted: false },
    };

    const suggestions = {
      s1: {
        title: '도서관 열람실 8시까지 연장해 주세요',
        body: '시험 기간에만이라도 30분만 연장해 주시면 정말 좋겠습니다. 지금은 7시 30분에 닫아서 공부가 끊겨요.',
        authorUid: uid.student, authorName: '김민서', authorRole: 'user', createdAt: now - 28 * HOUR,
        status: 'answered', reply: { text: '사서 선생님께 건의드렸고, 시험 기간(12/9~12/11)에는 8시까지 연장 확정되었습니다!', byName: '윤도현', byRole: 'studentcouncil', at: now - 20 * HOUR },
      },
      s2: {
        title: '채팅방에 반별 태그 기능 추가',
        body: '전학년 채팅에서 같은 반끼리만 볼 수 있는 태그가 있으면 좋겠어요.',
        authorUid: uid.student, authorName: '김민서', authorRole: 'user', createdAt: now - 3 * HOUR,
        status: 'open', reply: null,
      },
      s3: {
        title: '급식 잔반 줄이는 캠페인 제안',
        body: '잔반 통을 눈에 띄는 곳에 두고 반별로 기록하면 좋을 것 같습니다.',
        authorUid: uid.friend, authorName: '박예린', authorRole: 'user', createdAt: now - 5 * HOUR,
        status: 'open', reply: null,
      },
    };

    const reels = {
      r1: { url: 'https://www.instagram.com/reel/demo123/', title: '시험기간 5분 집중력 회복 루틴', domain: 'instagram.com', authorUid: uid.friend, authorName: '박예린', authorRole: 'user', createdAt: now - 7 * HOUR, deleted: false },
      r2: { url: 'https://youtu.be/demo456', title: '중1 수학 이차방정식 10분 정리', domain: 'youtu.be', authorUid: uid.council, authorName: '윤도현', authorRole: 'studentcouncil', createdAt: now - 22 * HOUR, deleted: false },
    };

    const messages = {
      m1: {
        title: '시험 기간 채팅 이용 안내',
        body: '시험 기간(12/9~12/11)에는 전학년 채팅방이 하루 10분으로 제한됩니다. 공부에 집중해 주세요!',
        fromUid: uid.admin, fromName: '한지우', byRole: 'admin',
        to: { type: 'grade', value: 1 },
        createdAt: now - 6 * HOUR, readBy: {},
      },
      m2: {
        title: '학생회 건의함 답변 완료',
        body: '도서관 열람실 연장 건의에 답변드렸습니다. 건의함 탭에서 확인해 주세요.',
        fromUid: uid.council, fromName: '윤도현', byRole: 'studentcouncil',
        to: { type: 'uid', value: uid.student },
        createdAt: now - 19 * HOUR, readBy: {},
      },
    };

    const access = {
      a1: { uid: uid.student, studentId: '10224', ip: '203.0.113.24', at: now - 42 * MIN, path: '/' },
      a2: { uid: uid.friend, studentId: '10211', ip: '203.0.113.51', at: now - 55 * MIN, path: '/' },
      a3: { uid: uid.friend, studentId: '10211', ip: '203.0.113.51', at: now - 26 * HOUR, path: '/' },
      a4: { uid: uid.council, studentId: '20114', ip: '198.51.100.7', at: now - 3 * HOUR, path: '/admin' },
      a5: { uid: uid.admin, studentId: '30101', ip: '198.51.100.9', at: now - 2 * HOUR, path: '/admin' },
    };

    const screenTime = {};
    screenTime[uid.student] = {}; screenTime[uid.student][day(0)] = { seconds: 1280, lastAt: now - 4 * MIN };
    screenTime[uid.friend] = {}; screenTime[uid.friend][day(0)] = { seconds: 3400, lastAt: now - 40 * MIN };

    function nestSuggestions(flat) {
      const out = {};
      Object.keys(flat).forEach((k) => {
        const rec = flat[k];
        const owner = rec.authorUid || 'unknown';
        out[owner] = out[owner] || {};
        out[owner][k] = rec;
      });
      return out;
    }

    return {
      roles: {
        [uid.admin]: 'admin',
        [uid.subadmin]: 'subadmin',
        [uid.council]: 'studentcouncil',
      },
      users,
      studentIds: {
        '30101': uid.admin, '30205': uid.subadmin, '20114': uid.council,
        '10224': uid.student, '10211': uid.friend,
      },
      notices,
      schedules,
      infoPosts,
      chat,
      suggestions: nestSuggestions(suggestions),
      reels,
      messages,
      inbox: {
        [uid.student]: { m1: true, m2: true },
        [uid.friend]: { m1: true },
      },
      access,
      screenTime,
      studentIdRequests: {},
      bans: { uid: {}, ip: {} },
      restrictions: { classes: {}, grades: {} },
      settings: {
        schoolName: '중계중학교',
        padletUrl: 'https://padlet.com',
        allowedReelsDomains: { instagram_com: 'instagram.com', youtube_com: 'youtube.com', youtu_be: 'youtu.be' },
        tabs: {
          home: { enabled: true },
          notices: { enabled: true },
          timetable: { enabled: true },
          schedule: { enabled: true, features: { write: true } },
          info: { enabled: true, features: { write: true } },
          mentor: { enabled: true },
          chat: { enabled: true, features: { send: true } },
          suggest: { enabled: true },
          reels: { enabled: true, features: { write: true } },
        },
        screenTime: { dailyLimitMin: 0, allowExtension: true, maxExtensionMin: 60, extensionStepMin: 10, schedules: [] },
        timetable: { allowedSchools: { '중계중학교': true }, blockedClasses: {} },
        annualStudentIdReset: { at: 0, by: '', active: false, year: 0 },
      },
      _demoAccounts: [
        { uid: uid.admin, email: 'jiwoo@demo.school', password: 'demo1234', role: 'admin', name: '한지우' },
        { uid: uid.subadmin, email: 'serin@demo.school', password: 'demo1234', role: 'subadmin', name: '오세린' },
        { uid: uid.council, email: 'dohyun@demo.school', password: 'demo1234', role: 'studentcouncil', name: '윤도현' },
        { uid: uid.student, email: 'minseo@demo.school', password: 'demo1234', role: 'user', name: '김민서' },
      ],
    };
  }

  SOP.demoSeed = seedNow;
})(window);

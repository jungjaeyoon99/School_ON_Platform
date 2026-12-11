/* ==========================================================================
   중계 온(ON) — util.js
   Shared helpers: DOM, escaping, dates, theme, toast, modal
   ========================================================================== */
(function (global) {
  'use strict';

  const SOP = (global.SOP = global.SOP || {});

  /* ── DOM ─────────────────────────────────────────────────────────────── */
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
  function escAttr(v) { return esc(v); }

  /* ── Dates ───────────────────────────────────────────────────────────── */
  const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
  function pad2(n) { return String(n).padStart(2, '0'); }
  function dateKey(ts) {
    const d = ts instanceof Date ? ts : new Date(ts);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }
  function parseDateKey(key) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ''));
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }
  function fmtDate(ts, withYear) {
    if (!ts) return '';
    const d = new Date(ts);
    const y = withYear ? `${d.getFullYear()}. ` : '';
    return `${y}${d.getMonth() + 1}월 ${d.getDate()}일 (${WEEKDAYS[d.getDay()]})`;
  }
  function fmtTime(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    const h = d.getHours();
    const ap = h < 12 ? '오전' : '오후';
    const hh = h % 12 === 0 ? 12 : h % 12;
    return `${ap} ${hh}:${pad2(d.getMinutes())}`;
  }
  function fmtDateTime(ts) { return ts ? `${fmtDate(ts)} ${fmtTime(ts)}` : ''; }
  function rel(ts) {
    if (!ts) return '';
    const diff = Date.now() - ts;
    if (diff < 60e3) return '방금 전';
    if (diff < 3600e3) return `${Math.floor(diff / 60e3)}분 전`;
    if (diff < 86400e3) return `${Math.floor(diff / 3600e3)}시간 전`;
    if (diff < 7 * 86400e3) return `${Math.floor(diff / 86400e3)}일 전`;
    return fmtDate(ts);
  }
  function fmtDuration(seconds) {
    const s = Math.max(0, Math.floor(seconds || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    if (h > 0) return `${h}시간 ${m}분`;
    if (m > 0) return `${m}분`;
    return `${s}초`;
  }
  function todayKey() { return dateKey(new Date()); }

  /* ── Students ────────────────────────────────────────────────────────── */
  function parseStudentId(raw) {
    const sid = String(raw || '').trim();
    if (!/^\d{5}$/.test(sid)) return null;
    const grade = Number(sid[0]);
    const classNum = Number(sid.slice(1, 3));
    const number = Number(sid.slice(3, 5));
    if (grade < 1 || grade > 6 || classNum < 1 || number < 1) return null;
    return {
      studentId: sid,
      grade,
      classNum,
      number,
      classKey: `${grade}-${classNum}`,
      classLabel: `${grade}학년 ${classNum}반`,
      fullLabel: `${grade}학년 ${classNum}반 ${number}번`,
    };
  }

  /* ── Roles ───────────────────────────────────────────────────────────── */
  const ROLE_RANK = { admin: 3, subadmin: 2, studentcouncil: 1, user: 0 };
  const ROLE_LABEL = { admin: '관리자', subadmin: '부관리자', studentcouncil: '학생회', user: '학생' };
  function roleRank(role) { return ROLE_RANK[role] || 0; }
  function roleLabel(role) { return ROLE_LABEL[role] || '학생'; }

  /* ── Misc ────────────────────────────────────────────────────────────── */
  function domainOf(url) {
    try {
      const u = new URL(String(url).trim(), location.href);
      if (!/^https?:$/.test(u.protocol)) return '';
      return u.hostname.toLowerCase().replace(/^www\./, '');
    } catch (e) { return ''; }
  }
  function domainMatches(host, allowed) {
    const h = String(host || '').toLowerCase().replace(/^www\./, '');
    const a = String(allowed || '').toLowerCase().replace(/^www\./, '').replace(/^\*\./, '');
    if (!h || !a) return false;
    return h === a || h.endsWith('.' + a);
  }
  function debounce(fn, ms) {
    let t;
    return function () {
      const args = arguments, self = this;
      clearTimeout(t);
      t = setTimeout(() => fn.apply(self, args), ms || 200);
    };
  }
  function uid8(uid) { return String(uid || '').slice(0, 8); }
  function initials(name) {
    const s = String(name || '?').trim();
    return s ? s.slice(0, 1) : '?';
  }
  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) { return false; }
  }
  function sortBy(list, key, dir) {
    return list.slice().sort((a, b) => {
      const va = a[key] || 0, vb = b[key] || 0;
      return dir === 'asc' ? (va > vb ? 1 : va < vb ? -1 : 0) : (va < vb ? 1 : va > vb ? -1 : 0);
    });
  }

  /* ── Theme ───────────────────────────────────────────────────────────── */
  const theme = {
    KEY: 'sop.theme',
    init() {
      let saved = null;
      try { saved = localStorage.getItem(this.KEY); } catch (e) {}
      const prefersDark = global.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches;
      this.apply(saved || (prefersDark ? 'dark' : 'light'));
    },
    apply(mode) {
      document.documentElement.setAttribute('data-theme', mode === 'dark' ? 'dark' : 'light');
      try { localStorage.setItem(this.KEY, mode); } catch (e) {}
      $$('[data-theme-toggle]').forEach((b) => {
        b.setAttribute('aria-pressed', mode === 'dark' ? 'true' : 'false');
        b.title = mode === 'dark' ? '라이트 모드로' : '다크 모드로';
      });
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', mode === 'dark' ? '#14120F' : '#F9F6F0');
    },
    current() { return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'; },
    toggle() { this.apply(this.current() === 'dark' ? 'light' : 'dark'); },
    bind() {
      $$('[data-theme-toggle]').forEach((b) => {
        b.addEventListener('click', () => this.toggle());
      });
      this.apply(this.current());
    },
  };

  /* ── Toast ───────────────────────────────────────────────────────────── */
  function toastHost() {
    let host = $('.toast-host');
    if (!host) {
      host = document.createElement('div');
      host.className = 'toast-host';
      document.body.appendChild(host);
    }
    return host;
  }
  function toast(message, type) {
    const host = toastHost();
    const el = document.createElement('div');
    el.className = 'toast' + (type === 'ok' ? ' ok' : '');
    el.textContent = message;
    host.appendChild(el);
    setTimeout(() => {
      el.style.transition = 'opacity .2s, transform .2s';
      el.style.opacity = '0';
      el.style.transform = 'translateY(8px)';
      setTimeout(() => el.remove(), 220);
    }, type === 'error' ? 3600 : 2400);
  }

  /* ── Modal ───────────────────────────────────────────────────────────── */
  function modal(opts) {
    const o = Object.assign({ title: '', body: '', actions: [], wide: false, onMount: null }, opts || {});
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    const box = document.createElement('div');
    box.className = 'modal' + (o.wide ? ' modal-wide' : '');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.innerHTML = `<h3>${esc(o.title)}</h3><div class="modal-body">${o.body}</div>`;
    const actions = document.createElement('div');
    actions.className = 'modal-actions';
    (o.actions || []).forEach((a) => {
      const btn = document.createElement('button');
      btn.className = 'btn ' + (a.className || 'btn-ghost');
      btn.textContent = a.label;
      btn.type = 'button';
      btn.addEventListener('click', async () => {
        if (a.onClick) {
          const keep = await a.onClick(box, close);
          if (keep === false) return;
        }
        if (a.close !== false) close();
      });
      actions.appendChild(btn);
    });
    box.appendChild(actions);
    backdrop.appendChild(box);
    document.body.appendChild(backdrop);

    function onKey(e) { if (e.key === 'Escape') close(); }
    function close() {
      document.removeEventListener('keydown', onKey);
      backdrop.remove();
    }
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
    document.addEventListener('keydown', onKey);
    if (o.onMount) o.onMount(box, close);
    const focusable = box.querySelector('input, textarea, select, button.btn-primary');
    if (focusable) setTimeout(() => focusable.focus(), 30);
    return { close, box };
  }

  function confirmDialog(opts) {
    const o = Object.assign({ title: '확인', message: '', confirmText: '확인', cancelText: '취소', danger: false }, opts || {});
    return new Promise((resolve) => {
      const m = modal({
        title: o.title,
        body: `<p style="color:var(--muted);font-size:13.5px;line-height:1.65">${o.message}</p>`,
        actions: [
          { label: o.cancelText, className: 'btn-ghost', onClick: () => resolve(false) },
          { label: o.confirmText, className: o.danger ? 'btn-primary' : 'btn-primary', onClick: () => resolve(true) },
        ],
      });
      const prev = m.box;
      // resolve(false) when dismissed by backdrop / Escape
      const observer = new MutationObserver(() => {
        if (!document.body.contains(prev)) { observer.disconnect(); resolve(false); }
      });
      observer.observe(document.body, { childList: true });
    });
  }

  SOP.util = {
    $, $$, esc, escAttr, dateKey, parseDateKey, fmtDate, fmtTime, fmtDateTime, rel, fmtDuration,
    todayKey, parseStudentId, roleRank, roleLabel, ROLE_RANK, ROLE_LABEL, domainOf, domainMatches,
    debounce, uid8, initials, copyText, sortBy, toast, modal, confirmDialog, pad2, WEEKDAYS,
  };
  SOP.theme = theme;
})(window);

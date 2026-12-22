/* Scoring shared by the student "My Analytics" page and the admin "Student Analytics" page. */
(function (root) {
  const okDay = k => /^([1-9]|[12]\d|30)$/.test(String(k));
  const officialMarks = it => typeof it.officialMarks === 'number' ? it.officialMarks : (it.firstAttemptFullPass ? 5 : 0);
  const r2 = n => Math.round(n * 100) / 100;

  function computeStats(p) {
    p = p || {};
    const t = { qE: 0, qP: 0, qDays: 0, aE: 0, aP: 0, aN: 0, cE: 0, cP: 0, cN: 0, cPending: 0 };
    const days = {};
    const day = k => days[k] || (days[k] = { quiz: null, aE: 0, aN: 0, challenge: null });
    Object.entries(p.quizzes || {}).forEach(([k, v]) => {
      if (!okDay(k) || !v || v.firstScore === undefined) return;
      t.qDays++; t.qE += v.firstScore; t.qP += (v.total || 0);
      day(k).quiz = { earned: v.firstScore, total: v.total || 0 };
    });
    Object.entries(p.assignments || {}).forEach(([k, dayMap]) => {
      if (!okDay(k) || !dayMap) return;
      Object.values(dayMap).forEach(it => {
        if (!it) return;
        const m = officialMarks(it);
        t.aN++; t.aP += 5; t.aE += m;
        day(k).aN++; day(k).aE += m;
      });
    });
    Object.entries(p.challenges || {}).forEach(([k, v]) => {
      if (!okDay(k) || !v) return;
      if (v.graded) { t.cN++; t.cE += (v.marks ?? 0); t.cP += 10; day(k).challenge = { graded: true, marks: v.marks ?? 0 }; }
      else if (v.locked) { t.cPending++; day(k).challenge = { graded: false }; }
    });
    t.possible = t.qP + t.aP + t.cP;
    t.earned = t.qE + t.aE + t.cE;
    t.pct = t.possible > 0 ? Math.round(t.earned / t.possible * 100) : 0;
    t.active = !!(t.qDays || t.aN || t.cN || t.cPending);
    t.days = days;
    return t;
  }

  root.hhAnalytics = { computeStats, r2 };
})(typeof window !== 'undefined' ? window : module.exports);

/*
  HemaZHub - CSV import for Quiz, Assignments and Challenge (admin only).

  Everything here is strict on purpose: marks depend on this data, so if ANY row has a
  problem, nothing is imported and the admin gets a list of exact row numbers to fix.

  window.HHCsv:
    parseCSV(text)                         -> {rows, delimiter}
    build(type, text, ctx)                 -> {errors, warnings, days, count, ...}
    template(type)                         -> sample CSV text
    checkQuizQuestion(q)                   -> '' or an error message (also used by the manual builder)
    checkAssignment(a)                     -> '' or an error message
  ctx = { defaultDay, mode: 'replace'|'add', existing: { '1': {quizQuestions, assignments, challenge}, ... } }
*/
(function (root) {
  'use strict';

  var MAX_QUIZ = 15, MAX_ASSIGN = 8, MAX_TESTS = 20, FIRST_DAY = 1, LAST_DAY = 30;

  /* ---------- CSV parsing (quotes, commas/semicolons/tabs, new lines inside cells) ---------- */
  function detectDelimiter(text) {
    var counts = { ',': 0, ';': 0, '\t': 0 }, inQ = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (c === '"') inQ = !inQ;
      else if (!inQ && c === '\n') break;
      else if (!inQ && counts[c] !== undefined) counts[c]++;
    }
    var best = ',', n = counts[','];
    if (counts[';'] > n) { best = ';'; n = counts[';']; }
    if (counts['\t'] > n) { best = '\t'; }
    return best;
  }

  function parseCSV(text) {
    text = String(text == null ? '' : text).replace(/^\ufeff/, '');
    var delimiter = detectDelimiter(text);
    var rows = [], row = [], field = '', inQ = false, i = 0, n = text.length;
    while (i < n) {
      var c = text[i];
      if (inQ) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
          inQ = false; i++; continue;
        }
        field += c; i++; continue;
      }
      if (c === '"' && field === '') { inQ = true; i++; continue; }
      if (c === delimiter) { row.push(field); field = ''; i++; continue; }
      if (c === '\r' || c === '\n') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(field); field = ''; rows.push(row); row = []; i++; continue;
      }
      field += c; i++;
    }
    if (inQ) return { rows: [], delimiter: delimiter, error: 'A quote (") is opened but never closed. Check the file for a missing closing quote.' };
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    rows = rows.filter(function (r) { return r.some(function (v) { return String(v).trim() !== ''; }); });
    return { rows: rows, delimiter: delimiter };
  }

  /* ---------- headers ---------- */
  function normHeader(h) { return String(h == null ? '' : h).toLowerCase().replace(/[^a-z0-9]/g, ''); }

  var COMMON = {
    day: ['day', 'daynumber', 'dayno', 'coursedayno'],
    title: ['title', 'name', 'assignmenttitle', 'challengetitle'],
    prompt: ['prompt', 'question', 'questiontext', 'problem', 'problemstatement', 'description', 'statement', 'q']
  };
  var QUIZ_COLS = {
    day: COMMON.day,
    prompt: ['question', 'questiontext', 'prompt', 'q'],
    o0: ['option1', 'opt1', 'optiona', 'choice1', 'a'],
    o1: ['option2', 'opt2', 'optionb', 'choice2', 'b'],
    o2: ['option3', 'opt3', 'optionc', 'choice3', 'c'],
    o3: ['option4', 'opt4', 'optiond', 'choice4', 'd'],
    correct: ['correct', 'correctanswer', 'correctoption', 'answer', 'ans', 'key'],
    explain: ['explanation', 'explain', 'why']
  };
  var ASSIGN_COLS = {
    day: COMMON.day,
    title: ['title', 'name', 'assignmenttitle'],
    prompt: ['prompt', 'problem', 'problemstatement', 'description', 'statement', 'question'],
    starter: ['startercode', 'starter'],
    explain: ['explanation', 'explain', 'solutionexplanation', 'hint'],
    difficulty: ['difficulty', 'level'],
    topic: ['topic', 'topics', 'tags', 'tag'],
    constraints: ['constraints', 'constraint', 'limits']
  };
  var CHALLENGE_COLS = {
    day: COMMON.day,
    title: ['title', 'name', 'challengetitle'],
    prompt: ['prompt', 'problem', 'problemstatement', 'description', 'statement', 'question'],
    sampleInput: ['sampleinput', 'sampleinputs', 'exampleinput', 'samplein'],
    sampleOutput: ['sampleoutput', 'sampleoutputs', 'exampleoutput', 'sampleout'],
    difficulty: ['difficulty', 'level'],
    topic: ['topic', 'topics', 'tags', 'tag'],
    constraints: ['constraints', 'constraint', 'limits']
  };

  function mapHeaders(headerRow, spec) {
    var map = {}, unknown = [], testIn = {}, testOut = {};
    headerRow.forEach(function (h, idx) {
      var k = normHeader(h), found = null;
      if (!k) return;
      Object.keys(spec).forEach(function (key) {
        if (!found && spec[key].indexOf(k) >= 0 && map[key] === undefined) found = key;
      });
      if (found) { map[found] = idx; return; }
      if (spec === ASSIGN_COLS) {
        var m = k.match(/^(?:test|case|tc)?(\d+)(input|stdin|in)$/) || k.match(/^(input|stdin|testinput|in)(\d+)$/);
        if (m) { var nIn = /^\d+$/.test(m[1]) ? +m[1] : +m[2]; testIn[nIn] = idx; return; }
        var o = k.match(/^(?:test|case|tc)?(\d+)(output|expected|expectedoutput|out|result)$/) || k.match(/^(output|expected|expectedoutput|testoutput|out)(\d+)$/);
        if (o) { var nOut = /^\d+$/.test(o[1]) ? +o[1] : +o[2]; testOut[nOut] = idx; return; }
      }
      unknown.push(String(h).trim());
    });
    return { map: map, unknown: unknown, testIn: testIn, testOut: testOut };
  }

  function cell(row, idx) { return idx === undefined ? '' : String(row[idx] == null ? '' : row[idx]); }
  function t(s) { return String(s).trim(); }
  // Optional layout details shown to the student: difficulty tag, topic tags, constraints box.
  function parseMeta(row, m, res, rn) {
    var dRaw = t(cell(row, m.difficulty)), diff = '';
    if (dRaw) {
      var k = dRaw.toLowerCase();
      if (k === 'easy' || k === 'medium' || k === 'hard') diff = k.charAt(0).toUpperCase() + k.slice(1);
      else addErr(res, rn, 'Difficulty must be Easy, Medium or Hard (found "' + dRaw + '").');
    }
    var tags = t(cell(row, m.topic)).split(',').map(t).filter(Boolean);
    if (tags.length > 5) addErr(res, rn, 'Use at most 5 topic tags (separated by commas).');
    if (tags.some(function (x) { return x.length > 24; })) addErr(res, rn, 'Each topic tag must be 24 characters or fewer.');
    var cons = t(cell(row, m.constraints));
    if (cons.length > 1000) addErr(res, rn, 'The constraints text is longer than 1000 characters.');
    return { difficulty: diff, topic: tags.join(', '), constraints: cons };
  }
  // In a spreadsheet cell, typing the two characters \n means "new line" for input/output columns.
  function unescapeNL(s) { return String(s).replace(/\\n/g, '\n'); }

  function parseDay(raw, ctx, hasDayCol) {
    if (!hasDayCol) return { day: ctx.defaultDay };
    var v = t(raw).replace(/^day\s*/i, '');
    if (!/^\d+$/.test(v)) return { err: 'Day must be a number from ' + FIRST_DAY + ' to ' + LAST_DAY + ' (found "' + t(raw) + '").' };
    var d = +v;
    if (d < FIRST_DAY || d > LAST_DAY) return { err: 'Day must be between ' + FIRST_DAY + ' and ' + LAST_DAY + ' (found ' + d + ').' };
    return { day: String(d) };
  }

  /* ---------- single-item checks (used by CSV import AND the manual builders) ---------- */
  function checkQuizQuestion(q) {
    if (!q || !t(q.prompt)) return 'The question text is empty.';
    if (t(q.prompt).length > 500) return 'The question is longer than 500 characters.';
    var opts = (q.options || []).map(function (o) { return t(o); });
    var filled = opts.filter(Boolean);
    if (filled.length < 2) return 'Give at least 2 options.';
    var firstEmpty = opts.indexOf('');
    if (firstEmpty >= 0 && opts.slice(firstEmpty).some(Boolean)) return 'Options must be filled in order (no empty option before a filled one).';
    var lower = filled.map(function (o) { return o.toLowerCase(); });
    if (lower.some(function (o, i) { return lower.indexOf(o) !== i; })) return 'Two options are identical.';
    if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer >= opts.length || !opts[q.answer]) return 'The correct option points to an empty or missing option.';
    return '';
  }
  function checkAssignment(a) {
    if (!a || !t(a.title)) return 'The assignment title is empty.';
    if (!t(a.prompt)) return 'The problem description is empty.';
    var tests = a.testCases || [];
    if (!tests.length) return 'Add at least one test case (input and expected output).';
    for (var i = 0; i < tests.length; i++) {
      if (!t(tests[i].expectedOutput)) return 'Test case ' + (i + 1) + ' has no expected output.';
    }
    return '';
  }

  /* ---------- builders ---------- */
  function newResult(type, ctx) {
    return { type: type, mode: ctx.mode, errors: [], warnings: [], days: {}, count: 0 };
  }
  function addErr(res, row, msg) { res.errors.push({ row: row, msg: msg }); }
  function addWarn(res, row, msg) { res.warnings.push({ row: row, msg: msg }); }

  function prepare(type, text, spec, required, res) {
    var parsed = parseCSV(text);
    if (parsed.error) { addErr(res, 0, parsed.error); return null; }
    if (parsed.rows.length < 2) { addErr(res, 0, 'The file has no data rows. It needs a header row and at least one row below it.'); return null; }
    var hm = mapHeaders(parsed.rows[0], spec);
    var missing = required.filter(function (k) { return hm.map[k] === undefined; });
    if (missing.length) {
      addErr(res, 1, 'Missing column(s): ' + missing.join(', ') + '. Use "Download template" to see the exact header names.');
      return null;
    }
    if (hm.unknown.length) addWarn(res, 1, 'Ignored unknown column(s): ' + hm.unknown.join(', ') + '.');
    return { rows: parsed.rows, hm: hm };
  }

  function buildQuiz(text, ctx) {
    var res = newResult('quiz', ctx);
    var p = prepare('quiz', text, QUIZ_COLS, ['prompt', 'o0', 'o1', 'correct'], res);
    if (!p) return res;
    var hasDay = p.hm.map.day !== undefined, perDay = {};
    for (var r = 1; r < p.rows.length; r++) {
      var row = p.rows[r], rn = r + 1, m = p.hm.map, before = res.errors.length;
      var d = parseDay(cell(row, m.day), ctx, hasDay);
      if (d.err) { addErr(res, rn, d.err); continue; }
      if (!d.day) { addErr(res, rn, 'No day given. Add a "day" column, or pick a day in the Course day box.'); continue; }
      var options = [cell(row, m.o0), cell(row, m.o1), cell(row, m.o2), cell(row, m.o3)].map(t);
      var correctRaw = t(cell(row, m.correct)), idx = -1;
      if (/^[1-4]$/.test(correctRaw)) idx = +correctRaw - 1;
      else if (/^[a-dA-D]$/.test(correctRaw)) idx = correctRaw.toUpperCase().charCodeAt(0) - 65;
      else if (correctRaw) {
        var hits = [];
        options.forEach(function (o, i) { if (o && o.toLowerCase() === correctRaw.toLowerCase()) hits.push(i); });
        if (hits.length === 1) idx = hits[0];
        else addErr(res, rn, hits.length ? 'The correct answer text matches more than one option.' : 'The correct answer "' + correctRaw + '" is not 1-4, A-D, or the exact text of an option.');
      } else addErr(res, rn, 'The correct answer is empty (use 1-4 or A-D).');
      if (res.errors.length > before) continue;
      var lastFilled = options.reduce(function (acc, o, i) { return o ? i + 1 : acc; }, 0);
      var q = { prompt: t(cell(row, m.prompt)), options: options.slice(0, Math.max(2, lastFilled)), answer: idx, explain: t(cell(row, m.explain)).slice(0, 500) };
      var msg = checkQuizQuestion(q);
      if (msg) { addErr(res, rn, msg); continue; }
      (perDay[d.day] = perDay[d.day] || []).push({ row: rn, item: q });
    }
    finishDays(res, perDay, ctx, 'quizQuestions', MAX_QUIZ, 'question', function (a, b) { return t(a.prompt).toLowerCase() === t(b.prompt).toLowerCase(); });
    return res;
  }

  function buildAssignments(text, ctx) {
    var res = newResult('assignments', ctx);
    var p = prepare('assignments', text, ASSIGN_COLS, ['title', 'prompt'], res);
    if (!p) return res;
    var tin = p.hm.testIn, tout = p.hm.testOut;
    var nums = Object.keys(tin).concat(Object.keys(tout)).map(Number).filter(function (n, i, a) { return a.indexOf(n) === i; }).sort(function (a, b) { return a - b; });
    if (!nums.length) { addErr(res, 1, 'No test-case columns found. Add columns like input1, output1, input2, output2 ...'); return res; }
    var hasDay = p.hm.map.day !== undefined, perDay = {};
    for (var r = 1; r < p.rows.length; r++) {
      var row = p.rows[r], rn = r + 1, m = p.hm.map, before = res.errors.length;
      var d = parseDay(cell(row, m.day), ctx, hasDay);
      if (d.err) { addErr(res, rn, d.err); continue; }
      if (!d.day) { addErr(res, rn, 'No day given. Add a "day" column, or pick a day in the Course day box.'); continue; }
      var tests = [];
      nums.forEach(function (n) {
        var inp = unescapeNL(cell(row, tin[n])), out = unescapeNL(cell(row, tout[n]));
        if (!t(inp) && !t(out)) return;
        if (!t(out)) { addErr(res, rn, 'Test ' + n + ' has an input but no expected output.'); return; }
        tests.push({ input: inp.replace(/\s+$/, ''), expectedOutput: out.replace(/\s+$/, '') });
      });
      if (tests.length > MAX_TESTS) addErr(res, rn, 'More than ' + MAX_TESTS + ' test cases.');
      var a = { title: t(cell(row, m.title)), prompt: t(cell(row, m.prompt)), starterCode: cell(row, m.starter).replace(/\s+$/, ''), explanation: t(cell(row, m.explain)), testCases: tests };
      var meta = parseMeta(row, m, res, rn); a.difficulty = meta.difficulty; a.topic = meta.topic; a.constraints = meta.constraints;
      if (a.title.length > 120) addErr(res, rn, 'The title is longer than 120 characters.');
      if (a.prompt.length > 3000) addErr(res, rn, 'The problem description is longer than 3000 characters.');
      if (a.starterCode.length > 3000) addErr(res, rn, 'The starter code is longer than 3000 characters.');
      if (a.explanation.length > 2000) addErr(res, rn, 'The explanation is longer than 2000 characters.');
      var msg = checkAssignment(a);
      if (msg && res.errors.length === before) addErr(res, rn, msg);
      if (res.errors.length > before) continue;
      (perDay[d.day] = perDay[d.day] || []).push({ row: rn, item: a });
    }
    finishDays(res, perDay, ctx, 'assignments', MAX_ASSIGN, 'assignment', function (a, b) { return t(a.title).toLowerCase() === t(b.title).toLowerCase(); });
    return res;
  }

  function buildChallenge(text, ctx) {
    var res = newResult('challenge', ctx);
    var p = prepare('challenge', text, CHALLENGE_COLS, ['title', 'prompt'], res);
    if (!p) return res;
    var hasDay = p.hm.map.day !== undefined, seen = {};
    for (var r = 1; r < p.rows.length; r++) {
      var row = p.rows[r], rn = r + 1, m = p.hm.map, before = res.errors.length;
      var d = parseDay(cell(row, m.day), ctx, hasDay);
      if (d.err) { addErr(res, rn, d.err); continue; }
      if (!d.day) { addErr(res, rn, 'No day given. Add a "day" column, or pick a day in the Course day box.'); continue; }
      var c = { title: t(cell(row, m.title)), prompt: t(cell(row, m.prompt)),
        sampleInput: unescapeNL(cell(row, m.sampleInput)).replace(/\s+$/, ''), sampleOutput: unescapeNL(cell(row, m.sampleOutput)).replace(/\s+$/, ''),
        maxMarks: 10, singleAttempt: true };
      var cmeta = parseMeta(row, m, res, rn); c.difficulty = cmeta.difficulty; c.topic = cmeta.topic; c.constraints = cmeta.constraints;
      if (!c.title) addErr(res, rn, 'The challenge title is empty.');
      if (!c.prompt) addErr(res, rn, 'The problem statement is empty.');
      if (c.title.length > 120) addErr(res, rn, 'The title is longer than 120 characters.');
      if (c.prompt.length > 4000) addErr(res, rn, 'The problem statement is longer than 4000 characters.');
      if (seen[d.day]) addErr(res, rn, 'Day ' + d.day + ' already has a challenge on row ' + seen[d.day] + '. Only one challenge per day.');
      if (res.errors.length > before) continue;
      seen[d.day] = rn;
      var ex = ctx.existing && ctx.existing[d.day] && ctx.existing[d.day].challenge;
      var had = !!(ex && (ex.title || ex.prompt));
      res.days[d.day] = { items: [c], rows: [rn], final: c, replaces: had };
      res.count++;
    }
    return res;
  }

  // Applies Replace/Add, enforces the per-day maximum and drops repeats in Add mode.
  function finishDays(res, perDay, ctx, field, max, noun, same) {
    Object.keys(perDay).sort(function (a, b) { return a - b; }).forEach(function (day) {
      var entries = perDay[day];
      var ex = (ctx.existing && ctx.existing[day] && ctx.existing[day][field]) || [];
      var keep = ctx.mode === 'add' ? ex.slice() : [];
      var added = [], rows = [];
      entries.forEach(function (e) {
        if (ctx.mode === 'add' && keep.concat(added).some(function (x) { return same(x, e.item); })) {
          addWarn(res, e.row, 'Skipped: this ' + noun + ' is already on Day ' + day + '.'); return;
        }
        if (ctx.mode !== 'add') {
          var firstSame = added.filter(function (x) { return same(x, e.item); }).length;
          if (firstSame) addWarn(res, e.row, 'This ' + noun + ' looks like a repeat of another one on Day ' + day + '.');
        }
        added.push(e.item); rows.push(e.row);
      });
      var finalList = keep.concat(added);
      if (finalList.length > max) {
        addErr(res, 0, 'Day ' + day + ' would have ' + finalList.length + ' ' + noun + 's, but the maximum is ' + max + (ctx.mode === 'add' ? ' (' + keep.length + ' already saved + ' + added.length + ' in the file)' : '') + '.');
      }
      res.days[day] = { items: added, rows: rows, final: finalList, kept: keep.length };
      res.count += added.length;
    });
    if (!res.count && !res.errors.length) addWarn(res, 0, 'Nothing new to import.');
  }

  function build(type, text, ctx) {
    ctx = ctx || {}; ctx.mode = ctx.mode === 'add' ? 'add' : 'replace';
    if (type === 'quiz') return buildQuiz(text, ctx);
    if (type === 'assignments') return buildAssignments(text, ctx);
    if (type === 'challenge') return buildChallenge(text, ctx);
    throw new Error('Unknown import type: ' + type);
  }

  /* ---------- templates ---------- */
  function csvLine(arr) {
    return arr.map(function (v) { v = String(v); return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(',');
  }
  function template(type) {
    var L;
    if (type === 'quiz') {
      L = [['day', 'question', 'option1', 'option2', 'option3', 'option4', 'correct', 'explanation'],
        [1, 'Which function prints text on the screen?', 'print()', 'show()', 'echo()', 'write()', 1, 'print() displays output in Python.'],
        [1, 'What is the output of 2 + 3 * 4?', '20', '14', '24', '9', 'B', 'Multiplication happens before addition: 3*4=12, then 2+12=14.'],
        [2, 'Which is a valid variable name?', 'my-name', '2name', 'my_name', 'my name', 'my_name', 'Variable names use letters, digits and underscores, and cannot start with a digit.']];
    } else if (type === 'assignments') {
      L = [['day', 'title', 'prompt', 'starter_code', 'explanation', 'difficulty', 'topic', 'constraints', 'input1', 'output1', 'input2', 'output2', 'input3', 'output3'],
        [1, 'Add two numbers', 'Read two integers (one per line) and print their sum.', '# write your code here\n', 'Convert both inputs with int() and print a + b.', 'Easy', 'Input, Numbers', 'Inputs are whole numbers between -1000 and 1000.', '2\n3', '5', '10\n-4', '6', '0\n0', '0'],
        [1, 'Greet the user', 'Read a name and print Hello, <name>!', '', 'Join the text with +, or use an f-string.', 'Easy', 'Strings', 'The name has no spaces.', 'Asha', 'Hello, Asha!', 'Ravi', 'Hello, Ravi!', '', '']];
    } else {
      L = [['day', 'title', 'prompt', 'difficulty', 'topic', 'constraints', 'sample_input', 'sample_output'],
        [1, 'Palindrome check', 'Read a word. Print YES if it reads the same backwards, otherwise print NO.', 'Medium', 'Strings', 'The word has 1 to 50 lowercase letters.', 'madam', 'YES'],
        [2, 'Count the vowels', 'Read a sentence and print how many vowels (a, e, i, o, u) it has.', 'Medium', 'Strings, Loops', 'The sentence has at most 100 characters.', 'hello world', '3']];
    }
    return '\ufeff' + L.map(csvLine).join('\r\n') + '\r\n';
  }

  var api = { parseCSV: parseCSV, build: build, template: template, checkQuizQuestion: checkQuizQuestion, checkAssignment: checkAssignment,
    LIMITS: { quiz: MAX_QUIZ, assignments: MAX_ASSIGN, tests: MAX_TESTS, lastDay: LAST_DAY } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.HHCsv = api;
})(typeof window !== 'undefined' ? window : globalThis);

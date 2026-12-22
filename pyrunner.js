/*
  HemaZHub - in-browser Python runner and test-case checker.

  Runs the student's Python inside the browser (Pyodide, in a Web Worker), so nothing
  is sent to a server. Each run has a time limit: an endless loop is stopped and the
  engine is restarted automatically.

  Public API (window.HHPython):
    preload(onStatus)                      start downloading the engine in the background
    run(code, stdinText, {timeoutMs})      -> {ok, stdout, error, timedOut}
    grade(code, tests, {timeoutMs})        -> {passed, total, results:[...]}
    compareOutput(expected, actual)        -> boolean
    normalizeOutput(text)                  -> string

  Rules used when checking:
    - input() reads the test's input, one line per input() call. The prompt text passed to
      input("...") is NOT printed, so expected output only has what print() produces.
    - Output is compared exactly, except: line endings (\r\n = \n), spaces at the end of a
      line, and blank lines at the very start or end are ignored.
*/
(function (root) {
  'use strict';

  var PYODIDE_BASE = 'https://cdn.jsdelivr.net/pyodide/v0.26.4/full/';
  var INIT_TIMEOUT_MS = 90000;

  function normalizeOutput(s) {
    return String(s == null ? '' : s)
      .replace(/\r\n?/g, '\n')
      .split('\n')
      .map(function (l) { return l.replace(/[ \t]+$/, ''); })
      .join('\n')
      .replace(/^\n+/, '')
      .replace(/\n+$/, '');
  }
  function compareOutput(expected, actual) {
    return normalizeOutput(expected) === normalizeOutput(actual);
  }

  // Python side. String.raw keeps the backslashes exactly as written.
  var HARNESS = String.raw`
import sys, io, json, builtins

class _Limited(io.StringIO):
    LIMIT = 200000
    def write(self, s):
        if self.tell() + len(s) > self.LIMIT:
            raise RuntimeError('Output is too long (over 200000 characters). Check for an endless loop.')
        return super().write(s)

def __hh_run(code, stdin_text):
    out = _Limited()
    err = None
    real_out, real_in = sys.stdout, sys.stdin
    sys.stdout = out
    sys.stdin = io.StringIO(stdin_text)

    def _input(prompt=''):
        line = sys.stdin.readline()
        if line == '':
            raise EOFError('the program asked for more input than was given')
        return line.rstrip('\n').rstrip('\r')

    ns = {'__name__': '__main__', 'input': _input}
    try:
        exec(compile(code, '<student>', 'exec'), ns)
    except SystemExit:
        pass
    except BaseException as e:
        lineno = e.lineno if isinstance(e, SyntaxError) else None
        tb = e.__traceback__
        while tb is not None:
            if tb.tb_frame.f_code.co_filename == '<student>':
                lineno = tb.tb_lineno
            tb = tb.tb_next
        if isinstance(e, SyntaxError):
            msg = type(e).__name__ + ': ' + str(e.msg)
        else:
            msg = type(e).__name__ + ': ' + str(e)
        err = msg + ((' (line ' + str(lineno) + ')') if lineno else '')
    finally:
        sys.stdout, sys.stdin = real_out, real_in
    return json.dumps({'stdout': out.getvalue(), 'error': err})
`;

  // Worker source. The Python harness is sent in the init message (not embedded here).
  var WORKER_SRC = [
    'var py=null;',
    'self.onmessage=async function(e){',
    ' var m=e.data;',
    ' if(m.type==="init"){',
    '  try{',
    '   importScripts(m.base+"pyodide.js");',
    '   py=await loadPyodide({indexURL:m.base});',
    '   await py.runPythonAsync(m.harness);',
    '   self.postMessage({type:"ready"});',
    '  }catch(err){self.postMessage({type:"initError",message:String(err&&err.message||err)})}',
    ' }else if(m.type==="run"){',
    '  try{',
    '   py.globals.set("__hh_code",m.code);py.globals.set("__hh_stdin",m.stdin);',
    '   var res=await py.runPythonAsync("__hh_run(__hh_code, __hh_stdin)");',
    '   self.postMessage({type:"result",id:m.id,data:res});',
    '  }catch(err){',
    '   self.postMessage({type:"result",id:m.id,data:JSON.stringify({stdout:"",error:String(err&&err.message||err)})});',
    '  }',
    ' }',
    '};'
  ].join('\n');

  var worker = null, ready = null, seq = 0, pending = {}, queue = Promise.resolve();

  function killWorker() {
    if (worker) { try { worker.terminate(); } catch (e) { /* ignore */ } }
    worker = null; ready = null;
  }

  function startWorker() {
    var blobUrl = URL.createObjectURL(new Blob([WORKER_SRC], { type: 'text/javascript' }));
    var w = new Worker(blobUrl);
    worker = w;
    ready = new Promise(function (resolve, reject) {
      var timer = setTimeout(function () {
        if (worker === w) killWorker();
        reject(new Error('The Python engine took too long to download. Check your internet connection and try again.'));
      }, INIT_TIMEOUT_MS);
      w.onmessage = function (e) {
        var m = e.data;
        if (m.type === 'ready') { clearTimeout(timer); resolve(); }
        else if (m.type === 'initError') {
          clearTimeout(timer);
          if (worker === w) killWorker();
          reject(new Error(m.message || 'Could not start the Python engine.'));
        } else if (m.type === 'result') {
          var p = pending[m.id];
          if (p) { delete pending[m.id]; p(m.data); }
        }
      };
      w.onerror = function () {
        clearTimeout(timer);
        if (worker === w) killWorker();
        reject(new Error('Could not load the Python engine. Check your internet connection and try again.'));
      };
      w.postMessage({ type: 'init', base: PYODIDE_BASE, harness: HARNESS });
    });
  }

  function ensureReady(onStatus) {
    if (!ready) {
      if (onStatus) onStatus('Loading the Python engine (first time only, about 10 MB)…');
      startWorker();
    }
    return ready;
  }

  function preload(onStatus) {
    return ensureReady(onStatus).then(function () { if (onStatus) onStatus(''); }, function (e) {
      if (onStatus) onStatus(e.message);
    });
  }

  function runNow(code, stdin, o) {
    var timeoutMs = (o && o.timeoutMs) || 5000;
    return ensureReady(o && o.onStatus).then(function () {
      if (o && o.onStatus) o.onStatus('');
      return new Promise(function (resolve) {
        var id = ++seq;
        var timer = setTimeout(function () {
          delete pending[id];
          killWorker(); // stops the endless loop; the next run starts a fresh engine
          resolve({ ok: false, stdout: '', timedOut: true,
            error: 'Time limit exceeded (' + (timeoutMs / 1000) + ' s). Your program may be in an endless loop.' });
        }, timeoutMs);
        pending[id] = function (data) {
          clearTimeout(timer);
          var d;
          try { d = JSON.parse(data); } catch (e) { d = { stdout: '', error: 'Internal error while reading the result.' }; }
          resolve({ ok: !d.error, stdout: d.stdout || '', error: d.error || '', timedOut: false });
        };
        worker.postMessage({ type: 'run', id: id, code: String(code), stdin: String(stdin == null ? '' : stdin) });
      });
    }).catch(function (err) {
      return { ok: false, stdout: '', error: err.message, timedOut: false, engineError: true };
    });
  }

  // Runs are queued one after another so a time limit never counts someone else's run.
  function run(code, stdin, o) {
    var job = queue.then(function () { return runNow(code, stdin, o); });
    queue = job.catch(function () { /* keep the queue alive */ });
    return job;
  }

  async function grade(code, tests, o) {
    var results = [], passed = 0, timeouts = 0;
    for (var i = 0; i < tests.length; i++) {
      var t = tests[i] || {};
      var r;
      if (timeouts >= 2) {
        r = { ok: false, stdout: '', timedOut: true, error: 'Skipped: earlier tests already timed out.' };
      } else {
        r = await run(code, t.input || '', o);
        if (r.timedOut) timeouts++;
        if (r.engineError) {
          return { passed: 0, total: tests.length, results: [], engineError: r.error };
        }
      }
      var ok = r.ok && compareOutput(t.expectedOutput, r.stdout);
      if (ok) passed++;
      results.push({ idx: i + 1, passed: ok, input: t.input || '', expected: t.expectedOutput || '',
        actual: r.stdout, error: r.error || '', timedOut: !!r.timedOut });
    }
    return { passed: passed, total: tests.length, results: results };
  }

  var api = { preload: preload, run: run, grade: grade, compareOutput: compareOutput, normalizeOutput: normalizeOutput, _HARNESS: HARNESS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.HHPython = api;
})(typeof window !== 'undefined' ? window : globalThis);

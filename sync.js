/* GitHub 私有仓库云同步模块（纯前端 Contents API，支持离线队列与按天合并） */
(function (root) {
  'use strict';

  function toBase64(str) {
    var bytes = new TextEncoder().encode(str);
    var bin = '';
    for (var i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(bin);
  }

  function fromBase64(b64) {
    var bin = atob(String(b64 || '').replace(/\s+/g, ''));
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function deepEqual(a, b) {
    return JSON.stringify(a) === JSON.stringify(b);
  }

  function fmtTime(ts) {
    if (!ts) return '';
    var d = new Date(ts);
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  function mergeRecords(localRecs, localMeta, remoteRecs, remoteMeta, localSettings, remoteSettings) {
    localRecs = localRecs || {};
    remoteRecs = remoteRecs || {};
    localMeta = localMeta || {};
    remoteMeta = remoteMeta || {};

    var lRecTs = localMeta.recTs || {};
    var lDel = localMeta.deleted || {};
    var rRecTs = remoteMeta.recTs || {};
    var rDel = remoteMeta.deleted || {};

    var keys = {};
    Object.keys(localRecs).forEach(function (k) { keys[k] = 1; });
    Object.keys(remoteRecs).forEach(function (k) { keys[k] = 1; });
    Object.keys(lDel).forEach(function (k) { keys[k] = 1; });
    Object.keys(rDel).forEach(function (k) { keys[k] = 1; });

    var mergedRecs = {};
    var mergedRecTs = {};
    var mergedDel = {};

    Object.keys(keys).sort().forEach(function (k) {
      var lHas = Object.prototype.hasOwnProperty.call(localRecs, k);
      var rHas = Object.prototype.hasOwnProperty.call(remoteRecs, k);

      var lRecT = lHas ? (lRecTs[k] || 1) : 0;
      var lDelT = lDel[k] || 0;
      var lIsDel = lDelT > lRecT;
      var lBestT = lIsDel ? lDelT : lRecT;

      var rRecT = rHas ? (rRecTs[k] || 1) : 0;
      var rDelT = rDel[k] || 0;
      var rIsDel = rDelT > rRecT;
      var rBestT = rIsDel ? rDelT : rRecT;

      if (lBestT === 0 && rBestT === 0) return;

      if (rBestT > lBestT) {
        if (rIsDel) {
          mergedDel[k] = rDelT;
        } else if (rHas) {
          mergedRecs[k] = clone(remoteRecs[k]);
          mergedRecTs[k] = rRecT;
        }
      } else {
        if (lIsDel) {
          mergedDel[k] = lDelT;
        } else if (lHas) {
          mergedRecs[k] = clone(localRecs[k]);
          mergedRecTs[k] = lRecT;
        } else if (rHas && !rIsDel) {
          mergedRecs[k] = clone(remoteRecs[k]);
          mergedRecTs[k] = rRecT;
        }
      }
    });

    var lSetTs = localMeta.settingsTs || 0;
    var rSetTs = remoteMeta.settingsTs || 0;
    var mergedSettings = localSettings ? clone(localSettings) : undefined;
    var mergedSettingsTs = lSetTs;
    if (remoteSettings && (!localSettings || rSetTs > lSetTs)) {
      mergedSettings = clone(remoteSettings);
      mergedSettingsTs = rSetTs;
    }

    var localChanged = !deepEqual(localRecs, mergedRecs) ||
      (localSettings !== undefined && !deepEqual(localSettings, mergedSettings));
    var remoteChanged = !deepEqual(remoteRecs, mergedRecs) ||
      (remoteSettings !== undefined && !deepEqual(remoteSettings, mergedSettings)) ||
      !deepEqual(rDel, mergedDel);

    return {
      records: mergedRecs,
      recTs: mergedRecTs,
      deleted: mergedDel,
      settings: mergedSettings,
      settingsTs: mergedSettingsTs,
      localChanged: localChanged,
      remoteChanged: remoteChanged
    };
  }

  function create(opts) {
    var defaultRepo = opts.defaultRepo || 'mtyzggx/pwa-data';
    var defaultPath = opts.defaultPath || 'data.json';
    var syncing = false;
    var pending = false;
    var debounceTimer = null;
    var lastStatus = { kind: 'idle', text: '', lastSync: 0, dirty: false };

    function loadCfg() {
      try {
        var c = JSON.parse(localStorage.getItem(opts.cfgKey)) || {};
        return {
          token: (c.token || '').trim(),
          repo: (c.repo || defaultRepo).trim(),
          path: (c.path || defaultPath).trim()
        };
      } catch (e) {
        return { token: '', repo: defaultRepo, path: defaultPath };
      }
    }

    function saveCfg(c) {
      var next = {
        token: (c.token || '').trim(),
        repo: (c.repo || defaultRepo).trim() || defaultRepo,
        path: (c.path || defaultPath).trim() || defaultPath
      };
      localStorage.setItem(opts.cfgKey, JSON.stringify(next));
      emitStatus(isConfigured(next) ? (loadMeta().dirty ? 'dirty' : 'idle') : 'unconfigured');
      return next;
    }

    function loadMeta() {
      try {
        var m = JSON.parse(localStorage.getItem(opts.metaKey)) || {};
        return {
          recTs: m.recTs || {},
          deleted: m.deleted || {},
          settingsTs: m.settingsTs || 0,
          lastSync: m.lastSync || 0,
          dirty: !!m.dirty
        };
      } catch (e) {
        return { recTs: {}, deleted: {}, settingsTs: 0, lastSync: 0, dirty: false };
      }
    }

    function saveMeta(m) {
      localStorage.setItem(opts.metaKey, JSON.stringify(m));
    }

    function isConfigured(c) {
      c = c || loadCfg();
      return !!(c.token && c.repo && /^[^/\s]+\/[^/\s]+$/.test(c.repo));
    }

    function emitStatus(kind, extraText) {
      var c = loadCfg();
      var m = loadMeta();
      var text = extraText || '';
      if (!isConfigured(c)) {
        kind = 'unconfigured';
        text = '未配置';
      } else if (!text) {
        if (kind === 'syncing') text = '同步中…';
        else if (kind === 'dirty' || m.dirty) text = '待同步';
        else if (m.lastSync) text = '已同步 ' + fmtTime(m.lastSync);
        else text = '已配置';
      }
      lastStatus = { kind: kind, text: text, lastSync: m.lastSync, dirty: m.dirty };
      if (typeof opts.onStatus === 'function') opts.onStatus(lastStatus);
    }

    function apiUrl(cfg, withBust) {
      var parts = cfg.repo.split('/');
      var path = cfg.path.split('/').map(encodeURIComponent).join('/');
      return 'https://api.github.com/repos/' + encodeURIComponent(parts[0]) + '/' +
        encodeURIComponent(parts[1]) + '/contents/' + path + (withBust ? '?t=' + Date.now() : '');
    }

    function ghFetch(url, cfg, init) {
      var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 8000) : null;
      var headers = {
        'Authorization': 'Bearer ' + cfg.token,
        'Accept': 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28'
      };
      if (init && init.body) headers['Content-Type'] = 'application/json';
      return fetch(url, Object.assign({
        cache: 'no-store',
        headers: headers,
        signal: ctrl ? ctrl.signal : undefined
      }, init || {})).finally(function () {
        if (timer) clearTimeout(timer);
      });
    }

    function mapError(err, status) {
      if (status === 401) return 'Token 无效或已过期';
      if (status === 403) return '权限不足（需 Contents 读写权限）';
      if (status === 404) return '仓库不存在或 Token 无权访问';
      if (status === 409) return '云端冲突，请重试';
      if (err && err.name === 'AbortError') return '网络超时，稍后重试';
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return '当前离线，联网后自动同步';
      return '网络异常，稍后重试';
    }

    function fetchRemote(cfg) {
      return ghFetch(apiUrl(cfg, true), cfg, { method: 'GET' }).then(function (res) {
        if (res.status === 404) return { missing: true, sha: null, data: null };
        if (!res.ok) {
          var e = new Error('HTTP ' + res.status);
          e.status = res.status;
          throw e;
        }
        return res.json().then(function (file) {
          var parsed = null;
          if (file && file.content) {
            try { parsed = JSON.parse(fromBase64(file.content)); } catch (err) { parsed = null; }
          }
          return { missing: false, sha: file.sha, data: parsed };
        });
      });
    }

    function putRemote(cfg, payload, sha) {
      var body = {
        message: 'sync(' + opts.app + '): ' + new Date().toISOString(),
        content: toBase64(JSON.stringify(payload))
      };
      if (sha) body.sha = sha;
      return ghFetch(apiUrl(cfg, false), cfg, {
        method: 'PUT',
        body: JSON.stringify(body)
      }).then(function (res) {
        if (!res.ok) {
          var e = new Error('HTTP ' + res.status);
          e.status = res.status;
          throw e;
        }
        return res.json();
      });
    }

    function runOnce(cfg, attempt) {
      return fetchRemote(cfg).then(function (remote) {
        var meta = loadMeta();
        var local = opts.getState();
        var rData = remote.data || {};
        var rMeta = rData.meta || {};
        var merged = mergeRecords(
          local.records, meta,
          rData.records || {}, rMeta,
          local.settings, rData.settings
        );

        if (merged.localChanged) {
          opts.applyState({
            records: merged.records,
            settings: merged.settings
          });
        }

        meta.recTs = merged.recTs;
        meta.deleted = merged.deleted;
        meta.settingsTs = merged.settingsTs;

        if (remote.missing || merged.remoteChanged || meta.dirty) {
          var payload = {
            app: opts.app,
            v: 1,
            updatedAt: Date.now(),
            records: merged.records,
            meta: {
              recTs: merged.recTs,
              deleted: merged.deleted,
              settingsTs: merged.settingsTs
            }
          };
          if (merged.settings !== undefined) payload.settings = merged.settings;

          return putRemote(cfg, payload, remote.sha).then(function () {
            meta.dirty = false;
            meta.lastSync = Date.now();
            saveMeta(meta);
            return { ok: true, msg: '已同步 ' + fmtTime(meta.lastSync), localChanged: merged.localChanged, uploaded: true };
          }).catch(function (err) {
            if (err && err.status === 409 && attempt < 1) {
              saveMeta(meta);
              return runOnce(cfg, attempt + 1);
            }
            saveMeta(meta);
            throw err;
          });
        }

        meta.dirty = false;
        meta.lastSync = Date.now();
        saveMeta(meta);
        return { ok: true, msg: '已同步 ' + fmtTime(meta.lastSync), localChanged: merged.localChanged, uploaded: false };
      });
    }

    function sync(reason) {
      var cfg = loadCfg();
      if (!isConfigured(cfg)) {
        emitStatus('unconfigured');
        return Promise.resolve({ ok: false, msg: '请先填写仓库和 Token' });
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        emitStatus('error', '当前离线');
        return Promise.resolve({ ok: false, msg: '当前离线，联网后自动同步' });
      }
      if (syncing) {
        if (reason === 'auto' || reason === 'manual') pending = true;
        return Promise.resolve({ ok: false, msg: '正在同步中…' });
      }

      syncing = true;
      emitStatus('syncing');

      return runOnce(cfg, 0).then(function (res) {
        syncing = false;
        emitStatus('ok', res.msg);
        if (pending) {
          pending = false;
          setTimeout(function () { sync('auto'); }, 300);
        }
        return res;
      }).catch(function (err) {
        syncing = false;
        pending = false;
        var msg = mapError(err, err && err.status);
        emitStatus('error', msg);
        return { ok: false, msg: msg };
      });
    }

    function scheduleAuto() {
      clearTimeout(debounceTimer);
      if (!isConfigured() || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
      debounceTimer = setTimeout(function () { sync('auto'); }, 3000);
    }

    function markDirty(key, isDelete) {
      var m = loadMeta();
      var now = Date.now();
      if (key) {
        if (isDelete) {
          m.deleted[key] = now;
          delete m.recTs[key];
        } else {
          m.recTs[key] = now;
          delete m.deleted[key];
        }
      }
      m.dirty = true;
      saveMeta(m);
      emitStatus('dirty');
      scheduleAuto();
    }

    function markSettingsDirty() {
      var m = loadMeta();
      m.settingsTs = Date.now();
      m.dirty = true;
      saveMeta(m);
      emitStatus('dirty');
      scheduleAuto();
    }

    function markAllDirty(keys) {
      var m = loadMeta();
      var now = Date.now();
      (keys || []).forEach(function (k) {
        m.recTs[k] = now;
        delete m.deleted[k];
      });
      m.settingsTs = now;
      m.dirty = true;
      saveMeta(m);
      emitStatus('dirty');
      scheduleAuto();
    }

    function markAllDeleted(keys) {
      var m = loadMeta();
      var now = Date.now();
      (keys || []).forEach(function (k) {
        m.deleted[k] = now;
        delete m.recTs[k];
      });
      m.dirty = true;
      saveMeta(m);
      emitStatus('dirty');
      scheduleAuto();
    }

    // 启动 5s 后静默同步（首帧秒开，不阻塞 UI）
    if (typeof window !== 'undefined') {
      setTimeout(function () { sync('startup'); }, 5000);
      document.addEventListener('visibilitychange', function () {
        if (document.hidden) return;
        var m = loadMeta();
        if (m.dirty || Date.now() - m.lastSync > 30000) sync('resume');
      });
      window.addEventListener('online', function () { sync('online'); });
      setInterval(function () {
        if (!document.hidden && isConfigured()) sync('timer');
      }, 5 * 60 * 1000);
      emitStatus(isConfigured() ? (loadMeta().dirty ? 'dirty' : 'idle') : 'unconfigured');
    }

    return {
      getCfg: loadCfg,
      saveCfg: saveCfg,
      getStatus: function () { return lastStatus; },
      isConfigured: isConfigured,
      markDirty: markDirty,
      markSettingsDirty: markSettingsDirty,
      markAllDirty: markAllDirty,
      markAllDeleted: markAllDeleted,
      sync: sync
    };
  }

  var api = {
    create: create,
    _test: {
      toBase64: toBase64,
      fromBase64: fromBase64,
      mergeRecords: mergeRecords
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CloudSync = api;
})(typeof window !== 'undefined' ? window : globalThis);

/**
 * 資料儲存層（Repository）。案件邏輯（case-service）只透過這個介面存取資料，
 * 未來換成雲端資料庫 / API 時，只需要提供相同方法的實作。
 *
 * 介面：all() / get(id) / put(caseObj) / replaceAll(list) / onChange(cb) / mode
 */
(function (PCD) {
  'use strict';

  function clone(x) { return x == null ? x : JSON.parse(JSON.stringify(x)); }

  /** DEMO 儲存模式：瀏覽器 localStorage（只存在這台電腦的這個瀏覽器） */
  function LocalStorageRepository(storage, key) {
    this.storage = storage;
    this.key = key || 'pcd.cases.v1';
    this.mode = 'demo-local';
    this.listeners = [];
    var self = this;
    if (typeof window !== 'undefined' && window.addEventListener) {
      // 同一瀏覽器多個分頁之間同步
      window.addEventListener('storage', function (e) {
        if (e.key === self.key) self.listeners.forEach(function (cb) { cb({ external: true }); });
      });
    }
  }
  LocalStorageRepository.prototype._read = function () {
    try {
      var raw = this.storage.getItem(this.key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  };
  LocalStorageRepository.prototype._write = function (list) {
    this.storage.setItem(this.key, JSON.stringify(list));
    this.listeners.forEach(function (cb) { cb({ external: false }); });
  };
  LocalStorageRepository.prototype.isEmpty = function () { return this._read() === null; };
  LocalStorageRepository.prototype.all = function () { return clone(this._read() || []); };
  LocalStorageRepository.prototype.get = function (id) {
    var list = this._read() || [];
    for (var i = 0; i < list.length; i++) if (list[i].caseId === id) return clone(list[i]);
    return null;
  };
  LocalStorageRepository.prototype.put = function (c) {
    var list = this._read() || [];
    var idx = -1;
    for (var i = 0; i < list.length; i++) if (list[i].caseId === c.caseId) { idx = i; break; }
    if (idx >= 0) list[idx] = clone(c); else list.push(clone(c));
    this._write(list);
    return clone(c);
  };
  LocalStorageRepository.prototype.replaceAll = function (list) { this._write(clone(list)); };
  LocalStorageRepository.prototype.onChange = function (cb) { this.listeners.push(cb); };

  /** 記憶體儲存（Node 模擬 API 伺服器與測試使用） */
  function MemoryRepository(initial, onPersist) {
    this.list = clone(initial || []);
    this.mode = 'memory';
    this.onPersist = onPersist;
    this.listeners = [];
  }
  MemoryRepository.prototype.isEmpty = function () { return this.list.length === 0; };
  MemoryRepository.prototype.all = function () { return clone(this.list); };
  MemoryRepository.prototype.get = function (id) {
    for (var i = 0; i < this.list.length; i++) if (this.list[i].caseId === id) return clone(this.list[i]);
    return null;
  };
  MemoryRepository.prototype.put = function (c) {
    var idx = -1;
    for (var i = 0; i < this.list.length; i++) if (this.list[i].caseId === c.caseId) { idx = i; break; }
    if (idx >= 0) this.list[idx] = clone(c); else this.list.push(clone(c));
    if (this.onPersist) this.onPersist(this.list);
    this.listeners.forEach(function (cb) { cb({}); });
    return clone(c);
  };
  MemoryRepository.prototype.replaceAll = function (list) {
    this.list = clone(list);
    if (this.onPersist) this.onPersist(this.list);
    this.listeners.forEach(function (cb) { cb({}); });
  };
  MemoryRepository.prototype.onChange = function (cb) { this.listeners.push(cb); };

  PCD.repository = { LocalStorageRepository: LocalStorageRepository, MemoryRepository: MemoryRepository, clone: clone };
})(typeof module !== 'undefined' && module.exports ? require('./ns.js') : (window.PCD = window.PCD || {}));

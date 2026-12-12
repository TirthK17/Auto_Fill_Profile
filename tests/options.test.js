"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function createMockElement(tagName, id = "") {
  const listeners = new Map();
  const attrs = new Map();
  const classSet = new Set();

  const el = {
    tagName: String(tagName || "div").toUpperCase(),
    id,
    type: "",
    value: "",
    checked: false,
    disabled: false,
    selected: false,
    rows: 4,
    placeholder: "",
    textContent: "",
    href: "",
    target: "",
    rel: "",
    files: [],
    dataset: {},
    options: [],
    selectionStart: 0,
    selectionEnd: 0,
    style: {},
    children: [],
    parentElement: null,
    get firstChild() {
      return el.children[0] || null;
    },
    classList: {
      add: (...cls) => cls.forEach((c) => classSet.add(c)),
      remove: (...cls) => cls.forEach((c) => classSet.delete(c)),
      toggle: (c, force) => {
        const shouldAdd = force === undefined ? !classSet.has(c) : Boolean(force);
        if (shouldAdd) classSet.add(c);
        else classSet.delete(c);
      },
      contains: (c) => classSet.has(c)
    },
    set className(val) {
      classSet.clear();
      String(val || "")
        .split(/\s+/)
        .filter(Boolean)
        .forEach((c) => classSet.add(c));
    },
    get className() {
      return Array.from(classSet).join(" ");
    },
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent: async (evt) => {
      const event = typeof evt === "string" ? { type: evt, preventDefault() {} } : evt;
      if (!event.preventDefault) event.preventDefault = () => {};
      const list = listeners.get(event.type) || [];
      for (const fn of list) {
        await fn(event);
      }
    },
    setAttribute: (k, v) => attrs.set(k, String(v)),
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
    appendChild: (child) => {
      if (!child) return child;
      child.parentElement = el;
      el.children.push(child);
      return child;
    },
    append: (...nodes) => {
      nodes.forEach((n) => el.appendChild(n));
    },
    removeChild: (child) => {
      const idx = el.children.indexOf(child);
      if (idx !== -1) el.children.splice(idx, 1);
      if (child) child.parentElement = null;
      return child;
    },
    remove: () => {
      if (el.parentElement) el.parentElement.removeChild(el);
    },
    querySelector: (sel) => {
      if (sel === "input") {
        const queue = [...el.children];
        while (queue.length) {
          const cur = queue.shift();
          if (cur.tagName === "INPUT") return cur;
          queue.push(...cur.children);
        }
      }
      return null;
    },
    querySelectorAll: () => [],
    focus: () => {},
    setSelectionRange: () => {},
    reset: () => {
      el.value = "";
    },
    contains: (node) => {
      let cur = node;
      while (cur) {
        if (cur === el) return true;
        cur = cur.parentElement;
      }
      return false;
    }
  };
  return el;
}

async function setupOptionsTestEnv(seed = {}, options = {}) {
  const db = structuredClone(seed);
  const storageListeners = [];
  const docListeners = new Map();
  const winListeners = new Map();
  const elementsById = new Map();
  let setCalls = 0;

  const html = fs.readFileSync(path.join(__dirname, "..", "options.html"), "utf8");
  for (const m of html.matchAll(/\bid=["']([^"']+)["']/g)) {
    const id = m[1];
    elementsById.set(id, createMockElement("div", id));
  }

  const documentElement = createMockElement("html");
  const documentMock = {
    documentElement,
    visibilityState: "visible",
    activeElement: null,
    getElementById: (id) => {
      if (!elementsById.has(id)) {
        elementsById.set(id, createMockElement("div", id));
      }
      return elementsById.get(id);
    },
    querySelectorAll: () => [],
    createElement: (tag) => createMockElement(tag),
    addEventListener: (type, fn) => {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    dispatchEvent: async (evt) => {
      const event = typeof evt === "string" ? { type: evt } : evt;
      for (const fn of docListeners.get(event.type) || []) {
        await fn(event);
      }
    }
  };

  const confirmCalls = [];
  const windowMock = {
    confirm: (msg) => {
      confirmCalls.push(msg);
      return options.confirmResult ?? true;
    },
    addEventListener: (type, fn) => {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    dispatchEvent: async (evt) => {
      const event = typeof evt === "string" ? { type: evt } : evt;
      for (const fn of winListeners.get(event.type) || []) {
        await fn(event);
      }
    }
  };

  const mockChrome = {
    runtime: { lastError: null },
    storage: {
      local: {
        get(keys, cb) {
          const out = {};
          const list = Array.isArray(keys) ? keys : [keys];
          for (const k of list) {
            if (k in db) out[k] = structuredClone(db[k]);
          }
          queueMicrotask(() => cb(out));
        },
        set(items, cb) {
          setCalls += 1;
          const changes = {};
          for (const [k, v] of Object.entries(items)) {
            changes[k] = { oldValue: structuredClone(db[k]), newValue: structuredClone(v) };
            db[k] = structuredClone(v);
          }
          queueMicrotask(() => {
            cb();
            if (!options.suppressExternalOnChanged) {
              for (const l of storageListeners) {
                l(changes, "local");
              }
            }
          });
        }
      },
      onChanged: {
        addListener: (fn) => storageListeners.push(fn)
      }
    }
  };

  const ctx = {
    console,
    setTimeout,
    clearTimeout,
    Promise,
    Array,
    Object,
    String,
    Number,
    Boolean,
    Error,
    Math,
    Date,
    Set,
    Map,
    URL,
    Blob,
    JSON,
    crypto: globalThis.crypto,
    Event: class Event {
      constructor(type) {
        this.type = type;
      }
    },
    document: documentMock,
    window: windowMock,
    confirm: windowMock.confirm,
    location: { hash: "" },
    history: { replaceState: () => {} },
    chrome: mockChrome,
    globalThis: null
  };
  ctx.globalThis = ctx;
  ctx.addEventListener = windowMock.addEventListener;
  ctx.dispatchEvent = windowMock.dispatchEvent;

  const storageCode = fs.readFileSync(path.join(__dirname, "..", "shared", "storage.js"), "utf8");
  vm.runInNewContext(storageCode, ctx);

  const optionsCode = fs.readFileSync(path.join(__dirname, "..", "options.js"), "utf8");
  vm.runInNewContext(optionsCode, ctx);

  await documentMock.dispatchEvent({ type: "DOMContentLoaded" });
  await new Promise((r) => setTimeout(r, 20));

  return {
    db,
    ctx,
    documentMock,
    windowMock,
    elementsById,
    confirmCalls,
    getSetCalls: () => setCalls,
    triggerStorageChange: async (changes) => {
      for (const l of storageListeners) {
        await l(changes, "local");
      }
    }
  };
}

describe("Task 7: options auto-save with advisory validation and lifecycle flush", () => {
  it("saves profile with warnings when a field is temporarily invalid and cancels old timer", async () => {
    const env = await setupOptionsTestEnv({
      profiles: [
        {
          id: "prof_1",
          profileName: "Internship",
          personal: { firstName: "Aarav", email: "aarav@example.com" },
          links: { linkedin: "https://linkedin.com/in/aarav" }
        }
      ],
      settings: { activeProfileId: "prof_1" },
      answers: [],
      applications: []
    });

    const pLinkedin = env.elementsById.get("pLinkedin");
    const pFirstName = env.elementsById.get("pFirstName");
    const saveIndicator = env.elementsById.get("saveIndicator");

    // First valid change schedules save timer
    pFirstName.value = "AaravUpdated";
    await pFirstName.dispatchEvent("input");

    // Before 350ms passes, user types an incomplete invalid URL
    pLinkedin.value = "https://";
    await pLinkedin.dispatchEvent("input");

    // Wait past debounce interval
    await new Promise((r) => setTimeout(r, 420));

    assert.equal(env.db.profiles[0].personal.firstName, "AaravUpdated");
    assert.equal(env.db.profiles[0].links.linkedin, "https://");
    assert.equal(saveIndicator.textContent, "Saved (with warnings)");

    // Editing only an invalid URL directly also saves (does not return early)
    pLinkedin.value = "ftp://invalid";
    await pLinkedin.dispatchEvent("input");
    await new Promise((r) => setTimeout(r, 420));
    assert.equal(env.db.profiles[0].links.linkedin, "ftp://invalid");
    assert.equal(saveIndicator.textContent, "Saved (with warnings)");
  });

  it("flushes pending profile save immediately on visibilitychange and pagehide", async () => {
    const env = await setupOptionsTestEnv({
      profiles: [{ id: "prof_1", profileName: "Internship", personal: { firstName: "Old" } }],
      settings: { activeProfileId: "prof_1" },
      answers: [],
      applications: []
    });

    const pFirstName = env.elementsById.get("pFirstName");
    pFirstName.value = "FlushedOnHide";
    await pFirstName.dispatchEvent("input");

    env.documentMock.visibilityState = "hidden";
    await env.documentMock.dispatchEvent("visibilitychange");
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(env.db.profiles[0].personal.firstName, "FlushedOnHide");

    pFirstName.value = "FlushedOnPagehide";
    await pFirstName.dispatchEvent("input");
    await env.windowMock.dispatchEvent("pagehide");
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(env.db.profiles[0].personal.firstName, "FlushedOnPagehide");
  });
});

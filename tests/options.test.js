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
  for (const [,id,body] of html.matchAll(/<select id="(\w+)"[^>]*>([\s\S]*?)<\/select>/g)) {
    const el = elementsById.get(id);
    el.options = Array.from(body.matchAll(/<option value="([^"]*)"/g),m => ({value:m[1]}));
  }
  elementsById.get("trackerStatusFilter").value = "ALL";
  elementsById.get("tStatus").value = "Applied";
  elementsById.get("setDateFormat").value = "YYYY-MM-DD";
  elementsById.get("setTheme").value = "system";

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

it("failed profile, answer and tracker writes keep the original records visible", async () => {
  const env = await setupOptionsTestEnv({
    profiles:[{id:"one",personal:{firstName:"First"}},{id:"two"}],settings:{activeProfileId:"one"},
    answers:[{id:"a",question:"Why?",answer:"Because"}],
    applications:[{id:"b",company:"Example",role:"Engineer",status:"Applied"}]
  });
  const get = id => env.elementsById.get(id);
  env.ctx.chrome.storage.local.set = () => { throw Error("Storage unavailable"); };
  for (const id of ["delProfileBtn","newProfileBtn","dupProfileBtn"]) {
    await get(id).dispatchEvent("click");
    assert.equal(get("profilePicker").children.length,2);
    assert.equal(get("pFirstName").value,"First");
    assert.equal(get("profileForm").inert,false);
    assert.match(get("saveIndicator").textContent,/Could not/);
  }
  await get("answersList").children[0].children[2].children[1].dispatchEvent("click");
  await get("answerSearch").dispatchEvent("input");
  assert.equal(get("answersList").querySelector("input").value,"Why?");
  const status = get("trackerTableBody").children[0].children[3].children[0];
  status.value = "Offer";
  await status.dispatchEvent("change");
  assert.equal(status.value,"Applied");
  assert.match(get("saveIndicator").textContent,/Could not/);
});

it("cancelling deletion preserves a profile, answer and application", async () => {
  const env = await setupOptionsTestEnv({
    profiles:[{id:"one"},{id:"two"}],settings:{activeProfileId:"one"},
    answers:[{id:"a",question:"Why?",answer:"Because"}],
    applications:[{id:"b",company:"Example",role:"Engineer",status:"Applied"}]
  },{confirmResult:false});
  const get = id => env.elementsById.get(id);
  await get("delProfileBtn").dispatchEvent("click");
  await get("answersList").children[0].children[2].children[1].dispatchEvent("click");
  await get("trackerTableBody").children[0].children[6].children[0].dispatchEvent("click");
  assert.equal(env.confirmCalls.length,3);
  assert.equal(env.db.profiles.length,2);
  assert.equal(env.db.answers.length,1);
  assert.equal(env.db.applications.length,1);
});

it("choice controls preserve legacy strings across rendering and unrelated edits", async () => {
  const profile = {id:"old",personal:{gender:"male",country:"Indian"},preferences:{noticePeriod:"45 days",workAuthorization:"Custom authorization",discoverySource:"LinkedIn"}};
  const env = await setupOptionsTestEnv({profiles:[profile],settings:{activeProfileId:"old"}});
  const field = id => env.elementsById.get(id);
  assert.equal(field("pGender").value,"Male");
  assert.equal(field("pCountry").value,"Other");
  assert.equal(field("pCountryOther").value,"Indian");
  assert.equal(field("prefNoticeOther").value,"45 days");
  assert.equal(field("prefWorkAuthOther").hidden,false);
  assert.equal(field("discoverySource").value,"LinkedIn");
  await field("pFirstName").dispatchEvent("input");
  await new Promise(r=>setTimeout(r,420));
  assert.equal(env.db.profiles[0].personal.gender,"male");
  assert.equal(env.db.profiles[0].personal.country,"Indian");
  assert.equal(env.db.profiles[0].preferences.noticePeriod,"45 days");
});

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

describe("Task 8: options storage.onChanged sync and fresh-read tracker updates", () => {
  it("refreshes applications, answers, settings on external storage.onChanged and avoids clobbering active profile edits", async () => {
    const env = await setupOptionsTestEnv({
      profiles: [{ id: "prof_1", profileName: "Internship", personal: { firstName: "Aarav" } }],
      settings: { activeProfileId: "prof_1", theme: "light" },
      answers: [{ id: "a1", question: "Q1", answer: "A1" }],
      applications: [{ id: "app_1", company: "Alpha", role: "SWE", status: "Applied", date: "2026-12-01" }]
    });

    // External change adds app_2 and switches theme to dark
    await env.triggerStorageChange({
      applications: {
        newValue: [
          { id: "app_2", company: "Beta", role: "Intern", status: "Interview", date: "2026-12-12" },
          { id: "app_1", company: "Alpha", role: "SWE", status: "Applied", date: "2026-12-01" }
        ]
      },
      settings: {
        newValue: { activeProfileId: "prof_1", theme: "dark" }
      }
    });

    assert.equal(env.documentMock.documentElement.dataset.theme, "dark");
    const rows = env.elementsById.get("trackerTableBody").children;
    assert.equal(rows.length, 2);

    // Simulate user editing profile form: external profile change must NOT overwrite active input
    const pFirstName = env.elementsById.get("pFirstName");
    const profileForm = env.elementsById.get("profileForm");
    profileForm.contains = (node) => node === pFirstName;
    env.documentMock.activeElement = pFirstName;
    pFirstName.value = "UserTyping";

    await env.triggerStorageChange({
      profiles: {
        newValue: [{ id: "prof_1", profileName: "Internship", personal: { firstName: "ExternalOverwrite" } }]
      }
    });

    assert.equal(pFirstName.value, "UserTyping");
  });

  it("tracker status update and delete preserve concurrently added applications in storage", async () => {
    const env = await setupOptionsTestEnv({
      profiles: [{ id: "prof_1", profileName: "Internship" }],
      settings: { activeProfileId: "prof_1" },
      answers: [],
      applications: [
        { id: "app_1", company: "Alpha", role: "SWE", status: "Applied", date: "2026-12-01" }
      ]
    });

    // Simulate popup writing app_2 directly to storage without Options knowing
    env.db.applications.unshift({
      id: "app_2",
      company: "PopupAdded",
      role: "Intern",
      status: "Applied",
      date: "2026-12-12",
      url: "",
      notes: ""
    });

    // Change app_1 status in Options table
    const tbody = env.elementsById.get("trackerTableBody");
    const firstRow = tbody.children[0];
    const statusSelect = firstRow.children[3].children[0];
    statusSelect.value = "Offer";
    await statusSelect.dispatchEvent("change");
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(env.db.applications.length, 2);
    assert.equal(env.db.applications.find((a) => a.id === "app_1").status, "Offer");
    assert.ok(env.db.applications.some((a) => a.id === "app_2"));
  });
});

describe("Task 9: options UI removes dead manualTriggerOnly toggle", () => {
  it("does not include setManualOnly in options.html or options.js", () => {
    const html = fs.readFileSync(path.join(__dirname, "..", "options.html"), "utf8");
    const js = fs.readFileSync(path.join(__dirname, "..", "options.js"), "utf8");
    assert.equal(html.includes("setManualOnly"), false);
    assert.equal(js.includes("setManualOnly"), false);
    assert.equal(js.includes("manualTriggerOnly"), false);
  });
});

describe("Repeated edits across autosaves", () => {
  for (const [list, read] of [
    ["educationList", db => db.profiles[0].education[0].college],
    ["answersList", db => db.answers[0].question]
  ]) {
    it("keeps the focused input connected to " + list, async () => {
      const env = await setupOptionsTestEnv();
      const input = env.elementsById.get(list).querySelector("input");
      env.documentMock.activeElement = input;
      env.elementsById.get("profileForm").contains = node => node === input;
      for (const value of ["first", "second"]) {
        input.value = value;
        await input.dispatchEvent("input");
        await env.windowMock.dispatchEvent("pagehide");
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(read(env.db), value);
      }
    });
  }
});

it("flushes pending edits before importing a settings-only backup", async () => {
  const env = await setupOptionsTestEnv();
  const input = env.elementsById.get("pFirstName");
  input.value = "Pending";
  await input.dispatchEvent("input");
  const file = env.elementsById.get("importFileInput");
  file.files = [{ text: async () => JSON.stringify({ settings: { theme: "dark" } }) }];
  await file.dispatchEvent("change");
  await env.elementsById.get("importMergeBtn").dispatchEvent("click");
  assert.equal(env.db.profiles[0].personal.firstName, "Pending");
  assert.equal(env.db.settings.theme, "dark");
});

it("updates generated full names while preserving custom full names", async () => {
  const env = await setupOptionsTestEnv({
    profiles: [{ id: "p", personal: { firstName: "First", lastName: "Last" } }]
  });
  const first = env.elementsById.get("pFirstName");
  const full = env.elementsById.get("pFullName");
  first.value = "New";
  await first.dispatchEvent("input");
  assert.equal(full.value, "New Last");
  full.value = "Custom Name";
  await full.dispatchEvent("input");
  first.value = "Updated";
  await first.dispatchEvent("input");
  await env.windowMock.dispatchEvent("pagehide");
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(env.db.profiles[0].personal.fullName, "Custom Name");
});

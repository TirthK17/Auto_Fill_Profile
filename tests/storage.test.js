"use strict";

const { describe, it, beforeEach } = require("node:test");
const assert = require("node:assert/strict");

const mockDb = {};

globalThis.chrome = {
  runtime: {},
  storage: {
    local: {
      get(keys, cb) {
        let out = {};
        if (!keys) {
          out = structuredClone(mockDb);
        } else {
          const list = Array.isArray(keys) ? keys : [keys];
          for (const k of list) {
            if (k in mockDb) {
              out[k] = structuredClone(mockDb[k]);
            }
          }
        }
        queueMicrotask(() => cb(out));
      },
      set(items, cb) {
        for (const [k, v] of Object.entries(items)) {
          mockDb[k] = structuredClone(v);
        }
        queueMicrotask(() => cb());
      }
    }
  }
};

const storage = require("../shared/storage.js");

function resetDb(seed = {}) {
  for (const key of Object.keys(mockDb)) {
    delete mockDb[key];
  }
  for (const [k, v] of Object.entries(seed)) {
    mockDb[k] = structuredClone(v);
  }
}

describe("Task 3: partial import replace preserves omitted keys", () => {
  beforeEach(() => {
    resetDb();
  });

  it("keeps omitted keys undefined in validateImportPayload", () => {
    const check = storage.validateImportPayload({
      answers: [{ id: "a1", question: "Why us?", answer: "Great team" }]
    });
    assert.equal(check.valid, true);
    assert.equal(check.normalized.profiles, undefined);
    assert.equal(check.normalized.settings, undefined);
    assert.equal(check.normalized.applications, undefined);
    assert.equal(check.normalized.answers.length, 1);
  });

  it("replace with only answers leaves existing profiles, settings, and applications untouched", async () => {
    const existingProfile = storage.createEmptyProfile("Full-time");
    existingProfile.personal.email = "keep@example.com";
    const existingApp = storage.normalizeApplication({
      id: "app_1",
      company: "Acme Corp",
      role: "SWE Intern",
      status: "Interview",
      date: "2026-12-01"
    });
    const existingSettings = storage.createDefaultSettings(existingProfile.id);
    existingSettings.theme = "dark";

    resetDb({
      profiles: [existingProfile],
      settings: existingSettings,
      answers: [{ id: "old", question: "Old Q", answer: "Old A" }],
      applications: [existingApp]
    });

    const result = await storage.importData(
      {
        answers: [{ id: "new1", question: "New Q", answer: "New A" }]
      },
      "replace"
    );

    assert.equal(result.answers.length, 1);
    assert.equal(result.answers[0].question, "New Q");
    assert.equal(result.profiles.length, 1);
    assert.equal(result.profiles[0].personal.email, "keep@example.com");
    assert.equal(result.applications.length, 1);
    assert.equal(result.applications[0].company, "Acme Corp");
    assert.equal(result.settings.theme, "dark");

    // Verify underlying storage wasn't wiped either
    assert.equal(mockDb.profiles[0].personal.email, "keep@example.com");
    assert.equal(mockDb.applications[0].company, "Acme Corp");
    assert.equal(mockDb.settings.theme, "dark");
  });
});

describe("Task 6: todayLocal uses local calendar date instead of UTC", () => {
  it("exports todayLocal(date) formatted as YYYY-MM-DD in local time", () => {
    assert.equal(typeof storage.todayLocal, "function");
    assert.equal(storage.todayLocal(new Date(2026, 0, 5, 0, 15, 0)), "2026-01-05");
    assert.equal(storage.todayLocal(new Date(2026, 11, 12, 23, 59, 0)), "2026-12-12");

    // Simulate UTC+5:30 at 00:15 local where UTC date is still previous day
    const tzMock = {
      getFullYear: () => 2026,
      getMonth: () => 11,
      getDate: () => 12,
      toISOString: () => "2026-12-11T18:45:00.000Z"
    };
    assert.equal(storage.todayLocal(tzMock), "2026-12-12");
  });

  it("normalizeApplication defaults missing date to todayLocal()", () => {
    const app = storage.normalizeApplication({ company: "Acme", role: "Intern" });
    assert.equal(app.date, storage.todayLocal());
  });
});

describe("Task 8: read-only getAllData, initializeDefaults, and fresh-read app updates", () => {
  beforeEach(() => {
    resetDb();
  });

  it("getAllData returns in-memory defaults without writing to storage.local", async () => {
    let setInvoked = false;
    const origSet = globalThis.chrome.storage.local.set;
    globalThis.chrome.storage.local.set = (items, cb) => {
      setInvoked = true;
      origSet(items, cb);
    };

    try {
      const data = await storage.getAllData();
      assert.equal(setInvoked, false);
      assert.equal(data.profiles.length, 1);
      assert.equal(data.answers.length, 3);
      assert.deepEqual(mockDb, {});
    } finally {
      globalThis.chrome.storage.local.set = origSet;
    }
  });

  it("initializeDefaults writes defaults when uninitialized and preserves existing keys", async () => {
    const customProfile = storage.createEmptyProfile("Custom");
    resetDb({ profiles: [customProfile] });

    const data = await storage.initializeDefaults();
    assert.equal(data.profiles[0].profileName, "Custom");
    assert.ok(Array.isArray(mockDb.answers));
    assert.ok(Array.isArray(mockDb.applications));
    assert.equal(mockDb.settings.activeProfileId, customProfile.id);
  });

  it("updateApplicationById and deleteApplicationById preserve concurrent popup additions", async () => {
    const app1 = storage.normalizeApplication({
      id: "app_1",
      company: "Alpha",
      role: "Intern",
      status: "Applied"
    });
    const app2 = storage.normalizeApplication({
      id: "app_2",
      company: "Beta",
      role: "SWE",
      status: "Applied"
    });
    resetDb({
      profiles: [storage.createEmptyProfile("Internship")],
      settings: {},
      answers: [],
      applications: [app1, app2]
    });

    // Simulate popup adding app_3 directly in storage while Options has stale state
    const app3 = storage.normalizeApplication({
      id: "app_3",
      company: "Gamma",
      role: "ML Intern",
      status: "Applied"
    });
    mockDb.applications.unshift(app3);

    const afterUpdate = await storage.updateApplicationById("app_1", { status: "Interview" });
    assert.equal(afterUpdate.length, 3);
    assert.equal(afterUpdate.find((a) => a.id === "app_1").status, "Interview");
    assert.ok(afterUpdate.some((a) => a.id === "app_3"));

    const afterDelete = await storage.deleteApplicationById("app_2");
    assert.equal(afterDelete.length, 2);
    assert.ok(afterDelete.some((a) => a.id === "app_3"));
    assert.ok(!afterDelete.some((a) => a.id === "app_2"));
  });
});

describe("Task 9: dead manualTriggerOnly setting removed from normalized settings", () => {
  it("drops manualTriggerOnly from defaults and normalized settings while tolerating it on import", async () => {
    const def = storage.createDefaultSettings("p1");
    assert.equal("manualTriggerOnly" in def, false);

    const norm = storage.normalizeSettings({ manualTriggerOnly: false, theme: "dark" }, [{ id: "p1" }]);
    assert.equal("manualTriggerOnly" in norm, false);
    assert.equal(norm.theme, "dark");

    resetDb({ profiles: [storage.createEmptyProfile("Internship")] });
    const res = await storage.importData({ settings: { manualTriggerOnly: true, theme: "light" } }, "merge");
    assert.equal("manualTriggerOnly" in res.settings, false);
    assert.equal(res.settings.theme, "light");
  });
});

describe("Storage failure handling", () => {
  it("serializes overlapping tracker and settings edits without losing either write", async () => {
    resetDb({profiles:[{id:"first"},{id:"second"}],settings:{activeProfileId:"first"},applications:[{id:"old",company:"Existing"}]});
    await Promise.all([
      storage.addApplication({company:"One"}),
      storage.addApplication({company:"Two"}),
      storage.updateApplicationById("old",{status:"Offer"}),
      storage.saveSettings({theme:"dark"}),
      storage.setActiveProfileId("second")
    ]);
    assert.deepEqual(mockDb.applications.map(a=>a.company),["Two","One","Existing"]);
    assert.equal(mockDb.applications[2].status,"Offer");
    assert.equal(mockDb.settings.activeProfileId,"second");
    assert.equal(mockDb.settings.theme,"dark");
  });

  it("rejects duplicate and unrecognized records before changing storage", async () => {
    resetDb({answers:[{id:"saved",question:"Keep",answer:"This"}]});
    for (const payload of [
      {profiles:[{id:"one",profileName:"A"},{id:" one ",profileName:"B"}]},
      {applications:[{id:"dup",company:"One"},{id:"dup",company:"Two"}]},
      {answers:[{id:"old",extra:"unknown"}]}, {answers:[{question:" ",answer:""}]}
    ]) await assert.rejects(storage.importData(payload,"replace"));
    assert.deepEqual(mockDb,{answers:[{id:"saved",question:"Keep",answer:"This"}]});
  });

  it("merging just answers leaves other records untouched", async () => {
    const profiles = [{id:"active",profileName:"Keep"}];
    resetDb({profiles});
    await storage.importData({answers:[{question:"Why?",answer:"Because"}]});
    assert.deepEqual(mockDb.profiles,profiles);
    assert.equal(mockDb.applications,undefined);
    assert.equal(mockDb.settings,undefined);
    assert.equal(storage.normalizeSettings({overwriteExisting:"false"},profiles).overwriteExisting,false);
  });

  it("does not overwrite existing applications if reading them fails", async () => {
    resetDb({ applications: [{ id: "original" }] });
    const area = globalThis.chrome.storage.local;
    const get = area.get;
    try {
      area.get = () => { throw new Error("Storage unavailable"); };
      await assert.rejects(storage.addApplication({ company: "Example" }), /Storage unavailable/);
      assert.deepEqual(mockDb.applications, [{ id: "original" }]);
    } finally {
      area.get = get;
    }
  });

  it("rejects invalid backup records before replace can erase data", () => {
    for (const payload of [{ settings: null }, { answers: [null] },
      { profiles: ["invalid"] }, { applications: [123] }]) {
      assert.equal(storage.validateImportPayload(payload).valid, false);
    }
  });
});

it("preserves the active imported profile when a name match changes its ID", async () => {
  resetDb({
    profiles: [{ id: "first", profileName: "First" }, { id: "local", profileName: "Second" }],
    settings: { activeProfileId: "first" }
  });
  const data = await storage.importData({
    profiles: [{ id: "incoming", profileName: "Second" }],
    settings: { activeProfileId: "incoming" }
  }, "merge");
  assert.equal(data.settings.activeProfileId, "local");
  assert.equal(data.profiles.length, 2);
});

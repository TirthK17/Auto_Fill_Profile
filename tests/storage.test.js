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

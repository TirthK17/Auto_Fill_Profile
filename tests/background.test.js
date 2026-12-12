"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function loadBackgroundWithMock({ executeScriptImpl, sendMessageImpl }) {
  const runtimeListeners = [];
  let badgeText = "";

  const mockChrome = {
    runtime: {
      lastError: null,
      onInstalled: { addListener: () => {} },
      onStartup: { addListener: () => {} },
      onMessage: {
        addListener: (fn) => runtimeListeners.push(fn)
      }
    },
    contextMenus: {
      removeAll: (cb) => cb && cb(),
      create: (_p, cb) => cb && cb(),
      onClicked: { addListener: () => {} }
    },
    commands: {
      onCommand: { addListener: () => {} }
    },
    action: {
      setBadgeBackgroundColor: (_opts, cb) => cb && cb(),
      setBadgeText: (opts, cb) => {
        badgeText = opts.text;
        cb && cb();
      }
    },
    scripting: {
      executeScript: (opts, cb) => executeScriptImpl(opts, cb)
    },
    tabs: {
      get: (tabId, cb) => cb({ id: tabId, url: "https://example.com/apply" }),
      query: (_q, cb) => cb([{ id: 1, url: "https://example.com/apply" }]),
      sendMessage: (tabId, msg, optsOrCb, maybeCb) => {
        const cb = typeof optsOrCb === "function" ? optsOrCb : maybeCb;
        const opts = typeof optsOrCb === "function" ? undefined : optsOrCb;
        sendMessageImpl(tabId, msg, opts, cb, runtimeListeners);
      }
    }
  };

  const ctx = {
    console,
    setTimeout: (fn, ms, ...args) => {
      const handle = setTimeout(fn, ms, ...args);
      if (ms === 4000 && handle && typeof handle.unref === "function") {
        handle.unref();
      }
      return handle;
    },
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
    chrome: mockChrome,
    globalThis: null
  };
  ctx.globalThis = ctx;

  const code = fs.readFileSync(path.join(__dirname, "..", "background.js"), "utf8");
  vm.runInNewContext(code, ctx);

  function dispatchRuntimeMessage(msg, sender = {}) {
    return new Promise((resolve) => {
      let responded = false;
      for (const listener of runtimeListeners) {
        const asyncRes = listener(msg, sender, (res) => {
          if (!responded) {
            responded = true;
            resolve(res);
          }
        });
        if (asyncRes === true) return;
      }
      if (!responded) resolve(undefined);
    });
  }

  return {
    dispatchRuntimeMessage,
    getBadgeText: () => badgeText
  };
}

describe("Task 4: background fillAllFrames summary aggregation", () => {
  it("aggregates summaries from all frames when scripting probe fails (fallback path)", async () => {
    const bg = loadBackgroundWithMock({
      executeScriptImpl: (_opts, cb) => {
        // Simulate missing activeTab permission when floating pill is clicked
        setTimeout(() => cb(undefined), 0);
      },
      sendMessageImpl: (_tabId, msg, _opts, cb, runtimeListeners) => {
        // First response comes from fast iframe (1 field), while main frame finishes later via BG_FRAME_RESULT
        setTimeout(() => {
          cb({
            ok: true,
            filled: 1,
            unsure: 0,
            missed: 0,
            missedLabels: [],
            fileInputCount: 0,
            resumeUrl: "",
            frameInstanceId: "frame_1"
          });
          for (const listener of runtimeListeners) {
            listener(
              {
                action: "BG_FRAME_RESULT",
                requestId: msg.requestId,
                ok: true,
                filled: 1,
                unsure: 0,
                missed: 0,
                missedLabels: [],
                fileInputCount: 0,
                resumeUrl: "",
                frameInstanceId: "frame_1"
              },
              { tab: { id: 1 }, frameId: 1 },
              () => {}
            );
          }
        }, 20);

        setTimeout(() => {
          for (const listener of runtimeListeners) {
            listener(
              {
                action: "BG_FRAME_RESULT",
                requestId: msg.requestId,
                ok: true,
                filled: 27,
                unsure: 1,
                missed: 2,
                missedLabels: ["Favorite Color", "Security Answer"],
                fileInputCount: 1,
                resumeUrl: "https://example.com/cv.pdf",
                frameInstanceId: "frame_0"
              },
              { tab: { id: 1 }, frameId: 0 },
              () => {}
            );
          }
        }, 90);
      }
    });

    const summary = await bg.dispatchRuntimeMessage(
      { action: "BG_FILL_ACTIVE_TAB" },
      { tab: { id: 1 } }
    );

    assert.equal(summary.ok, true);
    assert.equal(summary.filled, 28);
    assert.equal(summary.unsure, 1);
    assert.equal(summary.missed, 2);
    assert.equal(summary.fileInputCount, 1);
    assert.equal(summary.resumeUrl, "https://example.com/cv.pdf");
    assert.equal(summary.framesFilled, 2);
    assert.deepEqual([...summary.missedLabels], ["Favorite Color", "Security Answer"]);
  });

  it("keeps per-frame path when probing succeeds", async () => {
    const bg = loadBackgroundWithMock({
      executeScriptImpl: (_opts, cb) => {
        cb([
          { frameId: 0, result: true },
          { frameId: 2, result: true }
        ]);
      },
      sendMessageImpl: (_tabId, _msg, opts, cb) => {
        if (opts?.frameId === 0) {
          cb({
            ok: true,
            filled: 12,
            unsure: 1,
            missed: 1,
            missedLabels: ["Required Q"],
            fileInputCount: 1,
            resumeUrl: "https://example.com/resume.pdf"
          });
        } else {
          cb({
            ok: true,
            filled: 1,
            unsure: 0,
            missed: 0,
            missedLabels: [],
            fileInputCount: 0,
            resumeUrl: ""
          });
        }
      }
    });

    const summary = await bg.dispatchRuntimeMessage({ action: "BG_FILL_TAB", tabId: 1 });
    assert.equal(summary.ok, true);
    assert.equal(summary.filled, 13);
    assert.equal(summary.unsure, 1);
    assert.equal(summary.missed, 1);
    assert.equal(summary.framesFilled, 2);
  });
});

it("reports a failed frame when clearing highlights", async () => {
  const bg = loadBackgroundWithMock({
    executeScriptImpl: (_, cb) => cb([{ frameId: 0, result: true }, { frameId: 1, result: true }]),
    sendMessageImpl: (_, msg, opts, cb) => cb({ ok: opts.frameId === 0 })
  });
  const response = await bg.dispatchRuntimeMessage({ action: "BG_CLEAR_HIGHLIGHTS", tabId: 1 });
  assert.equal(response.ok, false);
});

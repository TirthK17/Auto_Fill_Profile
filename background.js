(() => {
  "use strict";

  const api = globalThis.browser ?? globalThis.chrome;
  const isBrowserNamespace =
    typeof globalThis.browser !== "undefined" && api === globalThis.browser;

  const LOG_PREFIX = "[Autofill]";
  const fallbackCollectors = new Map();

  const FIELD_MENU_ITEMS = [
    { id: "autofill-field-email", title: "Email", key: "email" },
    { id: "autofill-field-phone", title: "Phone", key: "phone" },
    { id: "autofill-field-fullName", title: "Full Name", key: "fullName" },
    { id: "autofill-field-firstName", title: "First Name", key: "firstName" },
    { id: "autofill-field-lastName", title: "Last Name", key: "lastName" },
    { id: "autofill-field-linkedin", title: "LinkedIn", key: "linkedin" },
    { id: "autofill-field-github", title: "GitHub", key: "github" }
  ];

  function callAsync(target, method, ...args) {
    return new Promise((resolve, reject) => {
      try {
        const fn = target?.[method];
        if (typeof fn !== "function") {
          reject(new Error(`API method ${method} is unavailable`));
          return;
        }
        if (isBrowserNamespace) {
          Promise.resolve(fn.apply(target, args)).then(resolve, reject);
          return;
        }
        let settled = false;
        const cb = (result) => {
          if (settled) return;
          settled = true;
          const err = api.runtime?.lastError;
          if (err) {
            reject(new Error(err.message || String(err)));
          } else {
            resolve(result);
          }
        };
        const maybePromise = fn.call(target, ...args, cb);
        if (maybePromise && typeof maybePromise.then === "function") {
          maybePromise.then(
            (res) => {
              if (!settled) {
                settled = true;
                resolve(res);
              }
            },
            (err) => {
              if (!settled) {
                settled = true;
                reject(err);
              }
            }
          );
        }
      } catch (err) {
        reject(err);
      }
    });
  }

  function createMenuItem(props) {
    return new Promise((resolve) => {
      try {
        if (!api.contextMenus?.create) {
          resolve();
          return;
        }
        api.contextMenus.create(props, () => {
          const err = api.runtime?.lastError;
          if (err) {
            console.warn(LOG_PREFIX, "Context menu create warning:", err.message);
          }
          resolve();
        });
      } catch (err) {
        console.warn(LOG_PREFIX, "Context menu create failed:", err);
        resolve();
      }
    });
  }

  async function registerContextMenus() {
    if (!api.contextMenus) return;
    try {
      await callAsync(api.contextMenus, "removeAll");
    } catch (err) {
      console.warn(LOG_PREFIX, "contextMenus.removeAll warning:", err?.message || err);
    }

    await createMenuItem({
      id: "autofill-fill-all",
      title: "Fill form with my details",
      contexts: ["page", "frame", "editable", "selection"]
    });

    await createMenuItem({
      id: "autofill-fill-field",
      title: "Fill this field with...",
      contexts: ["editable"]
    });

    for (const item of FIELD_MENU_ITEMS) {
      await createMenuItem({
        id: item.id,
        parentId: "autofill-fill-field",
        title: item.title,
        contexts: ["editable"]
      });
    }
  }

  function isRestrictedUrl(url = "") {
    if (!url) return false;
    const lower = url.toLowerCase();
    return (
      lower.startsWith("chrome://") ||
      lower.startsWith("edge://") ||
      lower.startsWith("brave://") ||
      lower.startsWith("opera://") ||
      lower.startsWith("about:") ||
      lower.startsWith("view-source:") ||
      lower.startsWith("chrome-extension://") ||
      lower.startsWith("moz-extension://") ||
      lower.startsWith("https://chromewebstore.google.com") ||
      lower.startsWith("https://chrome.google.com/webstore") ||
      lower.startsWith("https://addons.mozilla.org")
    );
  }

  async function getTabById(tabId) {
    if (typeof tabId === "number") {
      try {
        return await callAsync(api.tabs, "get", tabId);
      } catch (_) {
        return null;
      }
    }
    const tabs = await callAsync(api.tabs, "query", { active: true, currentWindow: true });
    return Array.isArray(tabs) ? tabs[0] || null : null;
  }

  async function ensureContentScripts(tabId, specificFrameId = null) {
    if (!api.scripting?.executeScript) {
      return specificFrameId !== null ? [specificFrameId] : [];
    }

    const target =
      typeof specificFrameId === "number"
        ? { tabId, frameIds: [specificFrameId] }
        : { tabId, allFrames: true };

    const probeResults = await callAsync(api.scripting, "executeScript", {
      target,
      func: () => Boolean(globalThis.__autofillReady)
    });

    if (!Array.isArray(probeResults)) {
      return [];
    }

    const frameIds = [];
    const missingFrameIds = [];

    for (const entry of probeResults) {
      if (typeof entry?.frameId === "number") {
        frameIds.push(entry.frameId);
        if (entry.result !== true) {
          missingFrameIds.push(entry.frameId);
        }
      }
    }

    if (missingFrameIds.length > 0) {
      await callAsync(api.scripting, "executeScript", {
        target: { tabId, frameIds: missingFrameIds },
        files: ["shared/storage.js", "shared/matcher.js", "content.js"]
      });
    }

    frameIds.sort((a, b) => a - b);
    return frameIds;
  }

  async function sendToFrame(tabId, frameId, message) {
    if (typeof frameId === "number") {
      return callAsync(api.tabs, "sendMessage", tabId, message, { frameId });
    }
    return callAsync(api.tabs, "sendMessage", tabId, message);
  }

  async function updateBadge(tabId, summary) {
    const actionApi = api.action ?? api.browserAction;
    if (!actionApi || typeof tabId !== "number") return;
    try {
      const filled = Number(summary?.filled || 0);
      const unsure = Number(summary?.unsure || 0);
      const missed = Number(summary?.missed || 0);

      let text = "";
      let color = "#16a34a";

      if (filled > 0) {
        text = String(filled);
        color = unsure > 0 ? "#d97706" : "#16a34a";
      } else if (unsure > 0) {
        text = String(unsure);
        color = "#d97706";
      } else if (missed > 0) {
        text = "!";
        color = "#dc2626";
      }

      if (typeof actionApi.setBadgeBackgroundColor === "function") {
        await callAsync(actionApi, "setBadgeBackgroundColor", { color, tabId }).catch(() => {});
      }
      if (typeof actionApi.setBadgeText === "function") {
        await callAsync(actionApi, "setBadgeText", { text, tabId }).catch(() => {});
      }

      if (text) {
        setTimeout(() => {
          try {
            if (typeof actionApi.setBadgeText === "function") {
              callAsync(actionApi, "setBadgeText", { text: "", tabId }).catch(() => {});
            }
          } catch (_) {
            // Ignore cleanup errors when tab/worker closes
          }
        }, 4000);
      }
    } catch (err) {
      console.warn(LOG_PREFIX, "Badge update warning:", err?.message || err);
    }
  }

  function createFallbackCollector(requestId) {
    let settled = false;
    let idleTimer = null;
    let hardCapTimer = null;
    const startedFrames = new Set();
    const finishedFrames = new Set();
    const resultsMap = new Map();
    let resolveFn;

    const finish = () => {
      if (settled) return;
      settled = true;
      if (idleTimer) clearTimeout(idleTimer);
      if (hardCapTimer) clearTimeout(hardCapTimer);
      fallbackCollectors.delete(requestId);
      resolveFn(Array.from(resultsMap.values()));
    };

    const scheduleIdleCheck = () => {
      if (settled) return;
      if (idleTimer) clearTimeout(idleTimer);
      if (resultsMap.size === 0) return;
      if (startedFrames.size > 0 && finishedFrames.size < startedFrames.size) {
        return;
      }
      idleTimer = setTimeout(finish, 1500);
    };

    const promise = new Promise((resolve) => {
      resolveFn = resolve;
      hardCapTimer = setTimeout(finish, 6000);
    });

    const collector = {
      promise,
      finishNow: finish,
      hasResults: () => resultsMap.size > 0 || startedFrames.size > 0,
      addStarted(frameKey) {
        if (settled || !frameKey) return;
        startedFrames.add(frameKey);
      },
      addResult(res, senderFrameId) {
        if (settled || !res || !res.ok) return;
        const key =
          res.frameInstanceId ||
          (typeof senderFrameId === "number" ? `fid_${senderFrameId}` : `anon_${resultsMap.size}`);
        resultsMap.set(key, res);
        finishedFrames.add(key);
        scheduleIdleCheck();
      }
    };

    fallbackCollectors.set(requestId, collector);
    return collector;
  }

  async function fillAllFrames(tabId) {
    const tab = await getTabById(tabId);
    if (!tab || typeof tab.id !== "number") {
      return { ok: false, error: "No active tab found." };
    }
    if (isRestrictedUrl(tab.url)) {
      return {
        ok: false,
        error: "Cannot autofill browser internal pages or extension stores."
      };
    }

    const requestId = `fill_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    let frameIds = [];
    try {
      frameIds = await ensureContentScripts(tab.id);
    } catch (err) {
      console.warn(LOG_PREFIX, "Frame probe/inject fallback:", err?.message || err);
    }

    let frameResponses = [];
    if (frameIds.length > 0) {
      const settled = await Promise.allSettled(
        frameIds.map((fid) =>
          sendToFrame(tab.id, fid, { action: "CS_FILL_FORM", requestId })
        )
      );
      for (const item of settled) {
        if (item.status === "fulfilled" && item.value && item.value.ok) {
          frameResponses.push(item.value);
        }
      }
    } else {
      const collector = createFallbackCollector(requestId);
      let broadcastErr = null;
      try {
        const firstRes = await sendToFrame(tab.id, null, { action: "CS_FILL_FORM", requestId });
        if (firstRes && firstRes.ok) {
          collector.addResult(firstRes, null);
        }
      } catch (err) {
        broadcastErr = err;
      }

      if (broadcastErr && !collector.hasResults()) {
        collector.finishNow();
        return {
          ok: false,
          error:
            broadcastErr?.message ||
            "Could not connect to page. Reload the tab or enable file URL access if local."
        };
      }

      frameResponses = await collector.promise;
    }

    const summary = {
      ok: true,
      filled: 0,
      unsure: 0,
      missed: 0,
      missedLabels: [],
      fileInputCount: 0,
      resumeUrl: "",
      framesFilled: frameResponses.length
    };

    const missedSet = new Set();
    for (const r of frameResponses) {
      summary.filled += Number(r.filled || 0);
      summary.unsure += Number(r.unsure || 0);
      summary.missed += Number(r.missed || 0);
      summary.fileInputCount += Number(r.fileInputCount || 0);
      if (!summary.resumeUrl && r.resumeUrl) {
        summary.resumeUrl = r.resumeUrl;
      }
      if (Array.isArray(r.missedLabels)) {
        for (const lbl of r.missedLabels) {
          if (lbl && !missedSet.has(lbl)) {
            missedSet.add(lbl);
            summary.missedLabels.push(lbl);
          }
        }
      }
    }

    await updateBadge(tab.id, summary);
    return summary;
  }

  async function clearHighlightsAllFrames(tabId) {
    const tab = await getTabById(tabId);
    if (!tab || typeof tab.id !== "number" || isRestrictedUrl(tab.url)) {
      return { ok: false };
    }
    try {
      const frameIds = await ensureContentScripts(tab.id);
      if (frameIds.length > 0) {
        await Promise.allSettled(
          frameIds.map((fid) =>
            sendToFrame(tab.id, fid, { action: "CS_CLEAR_HIGHLIGHTS" })
          )
        );
      } else {
        await sendToFrame(tab.id, null, { action: "CS_CLEAR_HIGHLIGHTS" });
      }
      return { ok: true };
    } catch (err) {
      console.warn(LOG_PREFIX, "Clear highlights error:", err?.message || err);
      return { ok: false, error: err?.message || String(err) };
    }
  }

  async function getPageContext(tabId) {
    const tab = await getTabById(tabId);
    if (!tab || typeof tab.id !== "number") {
      return { ok: false, error: "No active tab." };
    }
    if (isRestrictedUrl(tab.url)) {
      return {
        ok: true,
        restricted: true,
        title: tab.title || "",
        url: tab.url || "",
        company: "",
        role: "",
        fieldCount: 0,
        lastSummary: null
      };
    }

    try {
      const frameIds = await ensureContentScripts(tab.id);
      if (frameIds.length > 0) {
        const results = await Promise.allSettled(
          frameIds.map((fid) =>
            sendToFrame(tab.id, fid, { action: "CS_GET_PAGE_CONTEXT" })
          )
        );
        let mainCtx = null;
        let totalFields = 0;
        let mergedLastSummary = null;

        for (let i = 0; i < results.length; i += 1) {
          const item = results[i];
          if (item.status !== "fulfilled" || !item.value) continue;
          const val = item.value;
          totalFields += Number(val.fieldCount || 0);
          if (frameIds[i] === 0 || !mainCtx) {
            mainCtx = val;
          }
          if (val.lastSummary) {
            if (!mergedLastSummary) {
              mergedLastSummary = { ...val.lastSummary, missedLabels: [...(val.lastSummary.missedLabels || [])] };
            } else {
              mergedLastSummary.filled += Number(val.lastSummary.filled || 0);
              mergedLastSummary.unsure += Number(val.lastSummary.unsure || 0);
              mergedLastSummary.missed += Number(val.lastSummary.missed || 0);
              mergedLastSummary.fileInputCount += Number(val.lastSummary.fileInputCount || 0);
              for (const lbl of val.lastSummary.missedLabels || []) {
                if (!mergedLastSummary.missedLabels.includes(lbl)) {
                  mergedLastSummary.missedLabels.push(lbl);
                }
              }
            }
          }
        }

        if (mainCtx) {
          return {
            ok: true,
            restricted: false,
            title: mainCtx.title || tab.title || "",
            url: mainCtx.url || tab.url || "",
            company: mainCtx.company || "",
            role: mainCtx.role || "",
            fieldCount: totalFields,
            lastSummary: mergedLastSummary
          };
        }
      }
    } catch (err) {
      console.warn(LOG_PREFIX, "getPageContext warning:", err?.message || err);
    }

    return {
      ok: true,
      restricted: false,
      title: tab.title || "",
      url: tab.url || "",
      company: "",
      role: "",
      fieldCount: 0,
      lastSummary: null
    };
  }

  async function ensureDefaultStorage() {
    if (!api?.storage?.local) return;
    try {
      const stored = await callAsync(api.storage.local, "get", [
        "profiles",
        "settings",
        "answers",
        "applications"
      ]);
      const toSet = {};
      let profiles = Array.isArray(stored?.profiles) ? stored.profiles : null;
      if (!profiles || profiles.length === 0) {
        const id = `prof_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
        profiles = [
          {
            id,
            profileName: "Internship",
            personal: {
              firstName: "",
              lastName: "",
              fullName: "",
              email: "",
              phone: "",
              altPhone: "",
              dob: "",
              gender: "",
              address: "",
              city: "",
              state: "",
              country: "",
              pincode: "",
              nationality: ""
            },
            education: [
              {
                college: "",
                degree: "",
                branch: "",
                cgpa: "",
                percentage: "",
                startYear: "",
                gradYear: ""
              }
            ],
            tenthPercentage: "",
            twelfthPercentage: "",
            links: {
              linkedin: "",
              github: "",
              portfolio: "",
              leetcode: "",
              twitter: "",
              resumeUrl: ""
            },
            experience: [
              {
                company: "",
                role: "",
                startDate: "",
                endDate: "",
                current: false,
                description: ""
              }
            ],
            projects: [{ title: "", description: "", link: "", techStack: "" }],
            skills: [],
            preferences: {
              noticePeriod: "",
              currentCTC: "",
              expectedCTC: "",
              willingToRelocate: "",
              workAuthorization: "",
              preferredLocation: ""
            }
          }
        ];
        toSet.profiles = profiles;
      }

      if (!stored?.settings || !stored.settings.activeProfileId) {
        toSet.settings = {
          activeProfileId: profiles[0].id,
          autoDetectForms: true,
          highlightFields: true,
          overwriteExisting: false,
          dateFormat: "YYYY-MM-DD",
          theme: "system",
          ...(stored?.settings || {})
        };
        if (!toSet.settings.activeProfileId) {
          toSet.settings.activeProfileId = profiles[0].id;
        }
      }

      if (!Array.isArray(stored?.answers)) {
        toSet.answers = [
          {
            id: `ans_${Date.now().toString(36)}_1`,
            question: "Why do you want to join {company}?",
            answer:
              "I am excited about the {role} opportunity at {company} because it aligns strongly with my technical skills and interest in building high-impact products. I value {company}'s engineering culture and look forward to contributing from day one while learning from the team."
          },
          {
            id: `ans_${Date.now().toString(36)}_2`,
            question: "Tell us about yourself",
            answer:
              "I am a motivated software builder with hands-on experience across full-stack development, problem-solving, and collaborative engineering projects. I enjoy turning complex requirements into clean, reliable solutions and am eager to bring that ownership to the {role} role at {company}."
          },
          {
            id: `ans_${Date.now().toString(36)}_3`,
            question: "What are your greatest strengths?",
            answer:
              "My key strengths are fast learning, structured debugging, and clear communication across teams. When tackling ambiguous problems, I break them down methodically, verify edge cases early, and deliver maintainable results."
          }
        ];
      }

      if (!Array.isArray(stored?.applications)) {
        toSet.applications = [];
      }

      if (Object.keys(toSet).length > 0) {
        await callAsync(api.storage.local, "set", toSet);
      }
    } catch (err) {
      console.warn(LOG_PREFIX, "Default storage init warning:", err?.message || err);
    }
  }

  api.runtime.onInstalled.addListener(() => {
    ensureDefaultStorage().catch((err) =>
      console.warn(LOG_PREFIX, "onInstalled storage setup failed:", err)
    );
    registerContextMenus().catch((err) =>
      console.warn(LOG_PREFIX, "onInstalled menu setup failed:", err)
    );
  });

  if (api.runtime.onStartup) {
    api.runtime.onStartup.addListener(() => {
      registerContextMenus().catch((err) =>
        console.warn(LOG_PREFIX, "onStartup menu setup failed:", err)
      );
    });
  }

  if (api.contextMenus?.onClicked) {
    api.contextMenus.onClicked.addListener((info, tab) => {
      (async () => {
        if (!tab || typeof tab.id !== "number") return;
        if (info.menuItemId === "autofill-fill-all") {
          await fillAllFrames(tab.id);
          return;
        }
        const fieldItem = FIELD_MENU_ITEMS.find((m) => m.id === info.menuItemId);
        if (fieldItem) {
          const targetFrameId = typeof info.frameId === "number" ? info.frameId : 0;
          try {
            await ensureContentScripts(tab.id, targetFrameId);
            await sendToFrame(tab.id, targetFrameId, {
              action: "CS_FILL_SINGLE_FIELD",
              fieldKey: fieldItem.key
            });
          } catch (err) {
            console.warn(LOG_PREFIX, "Single field context fill error:", err?.message || err);
          }
        }
      })();
    });
  }

  if (api.commands?.onCommand) {
    api.commands.onCommand.addListener((command) => {
      if (command !== "fill-form") return;
      (async () => {
        try {
          const tab = await getTabById(null);
          if (tab?.id) {
            await fillAllFrames(tab.id);
          }
        } catch (err) {
          console.warn(LOG_PREFIX, "Command fill error:", err?.message || err);
        }
      })();
    });
  }

  api.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || typeof message !== "object") return false;

    if (message.action === "BG_FRAME_STARTED") {
      const collector = fallbackCollectors.get(message.requestId);
      if (collector) {
        const frameKey =
          message.frameInstanceId ||
          (typeof sender?.frameId === "number" ? `fid_${sender.frameId}` : null);
        collector.addStarted(frameKey);
      }
      return false;
    }

    if (message.action === "BG_FRAME_RESULT") {
      const collector = fallbackCollectors.get(message.requestId);
      if (collector) {
        collector.addResult(message, sender?.frameId);
      }
      return false;
    }

    if (message.action === "BG_FILL_TAB") {
      fillAllFrames(message.tabId)
        .then(sendResponse)
        .catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));
      return true;
    }

    if (message.action === "BG_FILL_ACTIVE_TAB") {
      const tabId = sender?.tab?.id ?? message.tabId;
      fillAllFrames(tabId)
        .then(sendResponse)
        .catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));
      return true;
    }

    if (message.action === "BG_CLEAR_HIGHLIGHTS") {
      clearHighlightsAllFrames(message.tabId)
        .then(sendResponse)
        .catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));
      return true;
    }

    if (message.action === "BG_GET_PAGE_CONTEXT") {
      getPageContext(message.tabId)
        .then(sendResponse)
        .catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));
      return true;
    }

    return false;
  });
})();

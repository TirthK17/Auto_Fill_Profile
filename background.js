(() => {
  "use strict";

  if (typeof importScripts === "function") importScripts("shared/storage.js","shared/matcher.js","shared/ai.js");
  const ai = globalThis.AutofillAI;
  const storage = globalThis.AutofillStorage;
  const api = globalThis.browser ?? globalThis.chrome;
  const isBrowserNamespace =
    typeof globalThis.browser !== "undefined" && api === globalThis.browser;

  const LOG_PREFIX = "[Autofill]";
  // Chromium access levels cover the entire area, not individual keys.
  const storageReady = (async () => {
    if (!storage) return;
    const area = api.storage.local;
    if (area.setAccessLevel) await area.setAccessLevel({accessLevel:"TRUSTED_CONTEXTS"});
    await storage.migrateAiConfig();
  })().then(() => true, () => false);

  async function publicData(action) {
    if (!await storageReady) throw new Error("Local storage unavailable.");
    switch (action) {
      case "BG_SETTINGS": return storage.getSettings();
      case "BG_ANSWERS": return storage.getAnswers();
      case "BG_AI_PUBLIC": return storage.getAiPublicConfig();
      case "BG_FILL_DATA": {
        const data = await storage.getAllData();
        const profile = data.profiles.find(p => p.id === data.settings.activeProfileId) || data.profiles[0];
        return {profile, settings:data.settings};
      }
    }
  }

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
        files: ["shared/matcher.js", "shared/ai.js", "content.js"]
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

  function createFallbackCollector(requestId, aiEnabled) {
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
      if (startedFrames.size) {
        if ([...startedFrames].every(key => finishedFrames.has(key))) finish();
        return;
      }
      idleTimer = setTimeout(finish, 1500);
    };

    const promise = new Promise((resolve) => {
      resolveFn = resolve;
      hardCapTimer = setTimeout(finish, aiEnabled ? 70000 : 6000);
    });

    const collector = {
      promise,
      finishNow: finish,
      hasResults: () => resultsMap.size > 0 || startedFrames.size > 0,
      frameIds: new Set([0]),
      addStarted(frameKey, frameId) {
        if (settled || !frameKey) return;
        if (Number.isInteger(frameId)) this.frameIds.add(frameId);
        startedFrames.add(frameKey);
        scheduleIdleCheck();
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
      const collector = createFallbackCollector(requestId, (await storage?.getAiPublicConfig())?.enabled);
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
      frameIds = [...collector.frameIds];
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
      summary.aiEnabled ||= Boolean(r.aiEnabled);
      summary.aiSkippedOptions = (summary.aiSkippedOptions || 0) + Number(r.aiSkippedOptions || 0);
      summary.skippedSafety = (summary.skippedSafety || 0) + Number(r.skippedSafety || 0);
      summary.aiAssisted = (summary.aiAssisted || 0) + Number(r.aiAssisted || 0);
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

    // Remember only numeric frame IDs so a reopened popup can query already-injected frames.
    await api.storage?.session?.set({["fillFrames:"+tab.id]:frameIds}).catch(() => {});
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
      const targets = frameIds.length ? frameIds : [null];
      const results = await Promise.allSettled(
        targets.map(fid => sendToFrame(tab.id, fid, { action: "CS_CLEAR_HIGHLIGHTS" }))
      );
      return { ok: results.every(result => result.status === "fulfilled" && result.value?.ok === true) };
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
      let frameIds = await ensureContentScripts(tab.id).catch(() => []);
      if (!frameIds.length) {
        const key = "fillFrames:"+tab.id;
        frameIds = (await api.storage?.session?.get(key))?.[key] || [0];
      }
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
              mergedLastSummary.aiEnabled ||= Boolean(val.lastSummary.aiEnabled);
              mergedLastSummary.aiSkippedOptions = (mergedLastSummary.aiSkippedOptions || 0) + Number(val.lastSummary.aiSkippedOptions || 0);
              mergedLastSummary.skippedSafety = (mergedLastSummary.skippedSafety || 0) + Number(val.lastSummary.skippedSafety || 0);
              mergedLastSummary.aiAssisted = (mergedLastSummary.aiAssisted || 0) + Number(val.lastSummary.aiAssisted || 0);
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

  async function hash(value) {
    const bytes = new TextEncoder().encode(JSON.stringify(value));
    const buffer = await crypto.subtle.digest("SHA-256",bytes);
    return Array.from(new Uint8Array(buffer), b => b.toString(16).padStart(2,"0")).join("");
  }

  // Reserve attempts across frames and tabs, including retries and connection tests.
  async function reserveAttempt(requestId, config, firstAttempt) {
    await navigator.locks.request("ai-usage", async () => {
      const latest = await storage.getAiConfig();
      if (!latest.enabled || JSON.stringify(config) !== JSON.stringify(latest) ||
          !await api.permissions.contains(ai.permission)) throw new ai.AiError("Check AI settings and permission.");
      const {aiUsage} = await api.storage.local.get("aiUsage");
      const date = storage.todayLocal();
      const usage = aiUsage?.date === date ? aiUsage : {date,count:0,fills:{}};
      if (usage.count >= config.dailyCap) throw new ai.AiError("Daily request limit reached.");
      const now = Date.now();
      for (const [id,fill] of Object.entries(usage.fills)) {
        if (!(fill.updated > now - 5 * 60000)) delete usage.fills[id];
      }
      if (requestId && firstAttempt) {
        const count = usage.fills[requestId]?.count || 0;
        if (count >= 3) throw new ai.AiError("Fill request limit reached.");
        usage.fills[requestId] = {count:count+1,updated:now};
      }
      usage.count++;
      await api.storage.local.set({aiUsage:usage});
    });
  }

  async function aiState() {
    const data = await storage.getAllData();
    const profile = data.profiles.find(p => p.id === data.settings.activeProfileId) || data.profiles[0];
    const config = await storage.getAiConfig();
    const digest = ai.buildProfileDigest(profile,{...config,savedAnswers:data.answers});
    return {config,digest,version:await hash([profile,digest,config.model])};
  }

  async function fieldPlan(fields,state,job) {
    const {config,digest,version} = state;
    const ds = ai.fields(fields).slice(0,config.maxFieldsPerRequest);
    const {aiCache = {}} = await api.storage.local.get("aiCache");
    const results = [], pending = [];
    const keys = new Map();
    const positions = new Map(fields.map(d => [d.id,d.occurrence]));
    const counts = new Map();
    for (const d of ds) {
      const group = JSON.stringify([d.sectionHeading,d.label || d.ariaLabel || d.placeholder]);
      const occurrence = positions.get(d.id) ?? counts.get(group) ?? 0;
      counts.set(group,occurrence+1);
      const key = await hash([version,occurrence,d.label,d.options,d.type,d.kind,d.ariaLabel,d.placeholder,d.sectionHeading,d.parentText]);
      keys.set(d.id,key);
      const hit = aiCache[key];
      const cached = hit && Date.now()-hit.time < config.cacheTtlDays*86400000 &&
        ai.validateFieldResult(d,{...hit.result,id:d.id},digest);
      if (cached) results.push(cached);
      else pending.push(d);
    }
    return {results,pending,keys,body:pending.length ? ai.buildFieldBatchRequest(pending,digest,job) : null};
  }

  async function handleAi(message,sender) {
    const {action,job,question,requestId} = message;
    if (!await storageReady) throw new ai.AiError("Local storage unavailable.");
    const state = await aiState();
    const {config,digest,version} = state;
    if (action === "AI_PREVIEW") {
      if (!sender.url?.startsWith(api.runtime.getURL("options.html"))) return {ok:false};
      const frames = await ensureContentScripts(message.tabId).catch(() => [0]);
      const bodies = [];
      for (const frame of frames) {
        const page = await sendToFrame(message.tabId,frame,{action:"CS_AI_PREVIEW"});
        const plan = await fieldPlan(page.fields,state,page.job);
        if (plan.body) bodies.push(plan.body);
        if (config.autoDraftOnFill && page.job.company && page.job.role) {
          for (const q of page.questions) bodies.push(ai.buildAnswerRequest(q,digest,page.job));
        }
      }
      return {ok:true,bodies:bodies.filter(Boolean).slice(0,3)};
    }
    if (!config.enabled || !config.apiKey) throw new ai.AiError("Enable AI and enter your API key.");
    const generate = async body => {
      let firstAttempt = true;
      const raw = await ai.callGemini({...config,body,fetchImpl:async (url,init) => {
        await reserveAttempt(requestId,config,firstAttempt);
        firstAttempt = false;
        return fetch(url,init);
      }});
      const latest = await aiState();
      if (JSON.stringify(latest.config) !== JSON.stringify(config) || latest.version !== version) throw new ai.AiError("Profile or settings changed. Try again.");
      return raw;
    };
    if (action === "AI_TEST_CONNECTION") {
      const raw = await generate(ai.probeBody());
      return ai.validProbe(raw) ? {ok:true} : {ok:false,error:"Gemini returned an invalid mapping for the test field."};
    }
    if (action === "AI_DRAFT_ANSWER") {
      if (requestId && !config.autoDraftOnFill) throw new ai.AiError("Auto-draft is turned off.");
      if (!job?.company || !job.role || !question?.label) {
        throw new ai.AiError("Enter company and role before drafting.");
      }
      const body = ai.buildAnswerRequest(question,digest,job,undefined,message.hint);
      if (!body) return {ok:false};
      const raw = await generate(body);
      return {ok:true,answer:ai.validateDraft(raw,digest,question,ai.job(job),message.hint)};
    }
    const {results,pending,keys,body} = await fieldPlan(message.fields,state,job);
    if (body) {
      const rows = await generate(body);
      const additions = {};
      for (const d of pending) {
        const matches = Array.isArray(rows) ? rows.filter(r => r?.id === d.id) : [];
        const result = matches.length === 1 && ai.validateFieldResult(d,matches[0],digest);
        if (result) {
          results.push(result);
          additions[keys.get(d.id)] = {time:Date.now(),result};
        }
      }
      await navigator.locks.request("ai-cache", async () => {
        const {aiCache} = await api.storage.local.get("aiCache");
        const entries = Object.entries({...aiCache,...additions})
          .filter(([,v]) => Date.now()-v.time < config.cacheTtlDays*86400000)
          .sort((a,b) => b[1].time-a[1].time).slice(0,500);
        await api.storage.local.set({aiCache:Object.fromEntries(entries)});
      });
    }
    return {ok:true,results};
  }

  api.storage?.onChanged?.addListener((changes,area) => {
    if (area === "local" && (changes.profiles || changes.answers)) {
      api.storage.local.remove("aiCache").catch(() => {});
    }
  });

  api.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || typeof message !== "object") return false;

    if (["BG_SETTINGS","BG_ANSWERS","BG_AI_PUBLIC","BG_FILL_DATA"].includes(message.action)) {
      publicData(message.action).then(sendResponse).catch(() => sendResponse(null));
      return true;
    }
    if (["AI_FILL_FIELDS","AI_DRAFT_ANSWER","AI_TEST_CONNECTION","AI_PREVIEW"].includes(message.action)) {
      handleAi(message,sender).then(sendResponse).catch(error => sendResponse({
        ok:false,error:error instanceof ai.AiError ? error.message : "AI unavailable. Check your settings."
      }));
      return true;
    }

    if (message.action === "BG_FRAME_STARTED") {
      const collector = fallbackCollectors.get(message.requestId);
      if (collector) {
        const frameKey =
          message.frameInstanceId ||
          (typeof sender?.frameId === "number" ? `fid_${sender.frameId}` : null);
        collector.addStarted(frameKey, sender?.frameId);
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

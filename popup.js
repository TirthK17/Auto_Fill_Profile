const api = globalThis.browser ?? globalThis.chrome;
const isBrowserNamespace =
  typeof globalThis.browser !== "undefined" && api === globalThis.browser;

const LOG_PREFIX = "[Autofill]";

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
        if (err) reject(new Error(err.message || String(err)));
        else resolve(result);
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

function applyTheme(theme) {
  const root = document.documentElement;
  if (theme === "light" || theme === "dark") {
    root.dataset.theme = theme;
  } else {
    delete root.dataset.theme;
  }
}

function isSafeHttpUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch (_) {
    return false;
  }
}

document.addEventListener("DOMContentLoaded", async () => {
  const profileSelect = document.getElementById("profileSelect");
  const fillBtn = document.getElementById("fillBtn");
  const clearBtn = document.getElementById("clearBtn");
  const logToggleBtn = document.getElementById("logToggleBtn");
  const logCancelBtn = document.getElementById("logCancelBtn");
  const logDrawer = document.getElementById("logDrawer");
  const logForm = document.getElementById("logForm");
  const logCompany = document.getElementById("logCompany");
  const logRole = document.getElementById("logRole");
  const logStatus = document.getElementById("logStatus");
  const logDate = document.getElementById("logDate");
  const logUrl = document.getElementById("logUrl");
  const optionsBtn = document.getElementById("optionsBtn");
  const openTrackerBtn = document.getElementById("openTrackerBtn");
  const pageStatusText = document.getElementById("pageStatusText");
  const shortcutHint = document.getElementById("shortcutHint");
  const feedbackBanner = document.getElementById("feedbackBanner");
  const summaryCard = document.getElementById("summaryCard");
  const summaryHeadline = document.getElementById("summaryHeadline");
  const pillFilled = document.getElementById("pillFilled");
  const pillUnsure = document.getElementById("pillUnsure");
  const pillMissed = document.getElementById("pillMissed");
  const resumeNote = document.getElementById("resumeNote");
  const missedWrap = document.getElementById("missedWrap");
  const missedList = document.getElementById("missedList");

  let activeTab = null;
  const toggle=document.getElementById("emptyOnly");
  let restricted=false;
  let profiles=[];
  let selectedId="";
  let busy=true;
  const undoBtn=document.getElementById("undoBtn");
  function setBusy(value) {
    busy=value;
    profileSelect.disabled=value || !profiles.length;
    toggle.disabled=value || !profiles.length;
    if (value) fillBtn.disabled=true;
    else updateProfile();
  }
  setBusy(true);
  function updateProfile(){
    const p=profiles.find(p=>p.id===profileSelect.value);
    const common=["firstName","lastName","email","phone","city","state","country","pincode"];
    const missing=common.filter(k=>!p?.personal[k]);
    const count=common.length-missing.length;
    document.getElementById("completeness").value=count;
    document.getElementById("missing").textContent=count+"/8 complete"+(missing.length?". Missing "+missing.map(k=>k.replace("Name"," name")).join(", "):"");
    const hasProfile=p && (p.tenthPercentage || p.twelfthPercentage ||
      [p.personal,p.links,p.preferences,...p.education,...p.projects,...p.experience,p.skills].some(group=>Object.values(group).some(Boolean)));
    fillBtn.disabled=busy||!activeTab?.id||restricted||!hasProfile;
    if(p && !hasProfile && !restricted) showBanner("Add profile details in Options to start filling.","error");
  }
  toggle.onchange=async()=>{
    setBusy(true);
    try {await globalThis.AutofillStorage.saveSettings({overwriteExisting:!toggle.checked});}
    catch {toggle.checked=!toggle.checked;showBanner("Could not save fill preference.","error");}
    finally {setBusy(false);}
  };

  if (/Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent || "")) {
    shortcutHint.textContent = "Control+Shift+F";
  }

  let bannerTimer;
  function showBanner(text, kind = "info") {
    clearTimeout(bannerTimer);
    feedbackBanner.textContent = text;
    feedbackBanner.className = `banner ${kind}`;
    feedbackBanner.classList.remove("hidden");
  }

  function hideBanner() {
    feedbackBanner.classList.add("hidden");
  }

  function renderSummary(summary) {
    if (!summary) return;
    undoBtn.disabled=false;
    document.getElementById("report").replaceChildren(...(summary.report||[]).map(r=>{
      const li=document.createElement("li");
      li.textContent=[r.label,r.kind,r.key,r.action,r.reason].filter(Boolean).join(" - ");
      return li;
    }));
    const filled = Number(summary.filled || 0);
    const unsure = Number(summary.unsure || 0);
    const missed = Number(summary.missed || 0);

    summaryHeadline.textContent = `Filled ${filled}${summary.aiEnabled ? `, AI-assisted ${summary.aiAssisted || 0}` : ""}, Unsure ${unsure}, Missed ${missed}, Left for you ${summary.leftForYou||0}, ${summary.skippedSafety || 0} skipped by safety rules` +
      (summary.aiSkippedOptions ? `, ${summary.aiSkippedOptions} AI skipped (options not visible)` : "");
    pillFilled.textContent = `Filled ${filled}`;
    pillUnsure.textContent = `Unsure ${unsure}`;
    pillMissed.textContent = `Missed ${missed}`;

    while (resumeNote.firstChild) resumeNote.removeChild(resumeNote.firstChild);
    if (Number(summary.fileInputCount || 0) > 0) {
      const msg = document.createElement("span");
      msg.textContent = "Upload resume manually (browser blocks auto-filling file inputs).";
      resumeNote.appendChild(msg);
      if (summary.resumeUrl && isSafeHttpUrl(summary.resumeUrl)) {
        const link = document.createElement("a");
        link.href = summary.resumeUrl;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = `Resume link: ${summary.resumeUrl}`;
        resumeNote.appendChild(link);
      }
      resumeNote.classList.remove("hidden");
    } else {
      resumeNote.classList.add("hidden");
    }

    while (missedList.firstChild) missedList.removeChild(missedList.firstChild);
    if (Array.isArray(summary.missedLabels) && summary.missedLabels.length > 0) {
      for (const lbl of summary.missedLabels) {
        const li = document.createElement("li");
        li.textContent = lbl;
        missedList.appendChild(li);
      }
      missedWrap.classList.remove("hidden");
    } else {
      missedWrap.classList.add("hidden");
    }

    summaryCard.classList.remove("hidden");
  }

  async function openOptions(hash = "") {
    try {
      if (!hash && typeof api.runtime?.openOptionsPage === "function") {
        await callAsync(api.runtime, "openOptionsPage");
        return;
      }
      const url = api.runtime.getURL(`options.html${hash}`);
      await callAsync(api.tabs, "create", { url });
    } catch (err) {
      console.warn(LOG_PREFIX, "Failed to open options page:", err);
    }
  }

  try {
    const data = await globalThis.AutofillStorage.getAllData();
    applyTheme(data.settings.theme);
    profiles=data.profiles;
    selectedId=data.settings.activeProfileId;
    toggle.checked=!data.settings.overwriteExisting;

    for (const prof of data.profiles) {
      const opt = document.createElement("option");
      opt.value = prof.id;
      opt.textContent = prof.profileName || "Untitled Profile";
      if (prof.id === data.settings.activeProfileId) {
        opt.selected = true;
      }
      profileSelect.appendChild(opt);
    }
  } catch (err) {
    console.warn(LOG_PREFIX, "Failed to load profiles in popup:", err);
    showBanner("Could not load saved profiles.", "error");
  }

  try {
    if ((await globalThis.AutofillStorage.getAiPublicConfig()).enabled) {
      const badge=document.createElement("span");
      badge.className="ai-badge";badge.textContent="AI on";
      document.querySelector(".brand-title").append(badge);
    }
    const tabs = await callAsync(api.tabs, "query", { active: true, currentWindow: true });
    activeTab = Array.isArray(tabs) ? tabs[0] || null : null;
    logDate.value = globalThis.AutofillStorage.todayLocal();

    if (activeTab?.id) {
      const ctx = await callAsync(api.runtime, "sendMessage", {
        action: "BG_GET_PAGE_CONTEXT",
        tabId: activeTab.id
      });

      if (ctx?.restricted) {
        restricted=true;
        pageStatusText.textContent = "Browser internal page";
        fillBtn.disabled = true;
        clearBtn.disabled = true;
        showBanner("Autofill cannot access browser pages, extension stores or PDF viewers.", "info");
      } else {
        const count = Number(ctx?.fieldCount || 0);
        pageStatusText.textContent =
          count > 0 ? `Detected ${count} fillable field${count === 1 ? "" : "s"}` : "Ready on this page";
        logCompany.value = ctx?.company || "";
        logRole.value = ctx?.role || "";
        logUrl.value = ctx?.url || activeTab.url || "";
        if (ctx?.lastSummary) {
          renderSummary(ctx.lastSummary);
        }
      }
    } else {
      pageStatusText.textContent = "No active tab";
      fillBtn.disabled = true;
    }
  } catch (err) {
    console.warn(LOG_PREFIX, "Failed to read page context:", err?.message || err);
    pageStatusText.textContent = "Ready";
    if (activeTab?.url) logUrl.value = activeTab.url;
  }

  setBusy(false);
  profileSelect.addEventListener("change", async () => {
    setBusy(true);
    try {
      const settings=await globalThis.AutofillStorage.setActiveProfileId(profileSelect.value);
      selectedId=settings.activeProfileId;
      profileSelect.value=selectedId;
      showBanner("Active profile updated.", "success");
      bannerTimer = setTimeout(hideBanner, 1800);
    } catch (err) {
      profileSelect.value=selectedId;
      console.warn(LOG_PREFIX, "Failed to switch profile:", err);
      showBanner("Failed to switch profile.", "error");
    } finally {
      setBusy(false);
    }
  });

  fillBtn.addEventListener("click", async () => {
    if (!activeTab?.id) return;
    hideBanner();
    setBusy(true);
    const couldUndo = !undoBtn.disabled;
    undoBtn.disabled = true;
    try {
      const res = await callAsync(api.runtime, "sendMessage", {
        action: "BG_FILL_TAB",
        tabId: activeTab.id
      });
      if (!res || !res.ok) {
        showBanner(res?.error || "Could not fill fields on this page.", "error");
      } else {
        renderSummary(res);
        if (!res.skippedSafety && !res.aiAssisted && res.filled === 0 && res.unsure === 0 && res.missed === 0) {
          showBanner("No matching empty fields found. Check your profile details in Options.", "info");
        }
      }
    } catch (err) {
      console.warn(LOG_PREFIX, "Fill error:", err);
      showBanner(err?.message || "Autofill failed on this tab.", "error");
    } finally {
      if (couldUndo) undoBtn.disabled=false;
      setBusy(false);
    }
  });

  undoBtn.onclick=async ()=>{
    setBusy(true);
    undoBtn.disabled=true;
    const res=await callAsync(api.runtime,"sendMessage",{action:"BG_UNDO",tabId:activeTab.id}).catch(()=>null);
    setBusy(false);
    if (!res?.ok) {
      undoBtn.disabled=false;
      showBanner("Undo unavailable. Please retry.","error");
      return;
    }
    showBanner("Restored "+res.restored+", unable to restore "+res.failed);
    document.getElementById("report").replaceChildren();
    summaryCard.classList.add("hidden");
  };
  clearBtn.addEventListener("click", async () => {
    if (!activeTab?.id) return;
    try {
      const result = await callAsync(api.runtime, "sendMessage", {
        action: "BG_CLEAR_HIGHLIGHTS",
        tabId: activeTab.id
      });
      if (!result?.ok) throw new Error("Clear failed");
      showBanner("Highlights cleared.", "info");
      bannerTimer = setTimeout(hideBanner, 1500);
    } catch (err) {
      console.warn(LOG_PREFIX, "Clear highlights failed:", err);
      showBanner("Could not clear all highlights.", "error");
    }
  });

  logToggleBtn.addEventListener("click", () => {
    logDrawer.classList.toggle("hidden");
    if (!logDrawer.classList.contains("hidden")) {
      logCompany.focus();
    }
  });

  logCancelBtn.addEventListener("click", () => {
    logDrawer.classList.add("hidden");
  });

  logForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const submit = logForm.querySelector("button[type=submit]");
    if (submit.disabled) return;
    submit.disabled = true;
    try {
      await globalThis.AutofillStorage.addApplication({
        company: logCompany.value,
        role: logRole.value,
        status: logStatus.value,
        date: logDate.value,
        url: logUrl.value,
        notes: ""
      });
      logDrawer.classList.add("hidden");
      showBanner("Application logged to tracker.", "success");
    } catch (err) {
      console.warn(LOG_PREFIX, "Failed to log application:", err);
      showBanner("Could not save application.", "error");
    } finally {
      submit.disabled = false;
    }
  });

  optionsBtn.addEventListener("click", () => openOptions());
  openTrackerBtn.addEventListener("click", () => openOptions("#tracker"));
});

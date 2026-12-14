(async () => {
  "use strict";
  const api = globalThis.browser ?? globalThis.chrome;
  const storage = globalThis.AutofillStorage;
  const permission = await globalThis.AutofillAI.requestPermissions(api);
  const el = (id) => document.getElementById(id);
  const status = (text) => {
    el("aiStatus").textContent = text;
  };
  const config = await storage.getAiPublicConfig();
  const controls = [...Object.keys(config),"apiKey"].map(el);
  function render(cfg) {
    for (const input of controls) {
      if (input.type === "checkbox") input.checked = cfg[input.id];
      else input.value = cfg[input.id]??"";
    }
  }
  async function usage() {
    const { aiUsage } = await api.storage.local.get("aiUsage");
    const count = aiUsage?.date === storage.todayLocal() ? aiUsage.count : 0;
    el("usage").textContent = "Requests today · " + count + " / " + el("dailyCap").value;
  }
  render(config);
  await usage();
  api.storage.onChanged.addListener((changes) => {
    if (changes.aiUsage) usage();
  });
  let queue = Promise.resolve();
  function enqueue(task) {
    queue = queue.then(task).catch(async () => {
      status("Could not complete this action. Check permission and the active form.");
      render(await storage.getAiPublicConfig());
    });
  }
  async function revoke() {
    const host = globalThis.AutofillAI.permission;
    if (await api.permissions.contains(host)) await api.permissions.remove(host);
    if (permission.data_collection) {
      const granted = (await api.permissions.getAll()).data_collection;
      const categories = permission.data_collection.filter(c => granted.includes(c));
      if (categories.length) await api.permissions.remove({data_collection:categories});
    }
  }
  function save(input) {
    const value = input.type === "checkbox" ? input.checked :
      input.type === "number" ? input.valueAsNumber : input.value;
    const patch = { [input.id]: value };
    if (input.id === "apiKey" && !value.trim()) patch.enabled = false;
    el("aiPreview").textContent = "";
    enqueue(async () => {
      const saved = await storage.saveAiConfig(patch);
      if(input.id==="apiKey") input.value="";
      if (!saved.enabled && !el("enabled").checked) await revoke();
      await usage();
      status("Saved locally.");
    });
  }
  for (const input of controls) {
    input.onchange = async () => {
      if (input.id === "enabled" && input.checked) {
        input.disabled = true;
        try {
          input.checked = await api.permissions.request(permission);
        } catch {
          input.checked = false;
        } finally {
          input.disabled = false;
        }
        if (!input.checked) {
          status("Gemini permission was not granted.");
          return;
        }
      }
      if (input.id === "apiKey" && !input.value.trim()) el("enabled").checked = false;
      if (input.type === "number" && (!input.reportValidity() || !Number.isInteger(input.valueAsNumber))) {
        input.value = (await storage.getAiPublicConfig())[input.id];
        return;
      }
      save(input);
    };
  }
  el("showKey").onclick = () => {
    const show = el("apiKey").type === "password";
    el("apiKey").type = show ? "text" : "password";
    el("showKey").textContent = show ? "Hide key" : "Show key";
  };
  el("clearKey").onclick = () =>
    enqueue(async () => {
      await storage.saveAiConfig({ enabled: false, apiKey: "" });
      await api.storage.local.remove("aiCache");
      render(await storage.getAiPublicConfig());
      await revoke();
      el("aiPreview").textContent = "";
      status("AI disabled and key cleared.");
    });
  el("clearCache").onclick = () =>
    enqueue(async () => {
      await api.storage.local.remove("aiCache");
      status("Cache cleared.");
    });
  el("testAi").onclick = () =>
    enqueue(async () => {
      status("Checking connection…");
      const result = await api.runtime.sendMessage({ action: "AI_TEST_CONNECTION" });
      status(result.ok ? "Connected." : result.error || "Unexpected response.");
    });
  el("previewAi").onclick = () =>
    enqueue(async () => {
      el("aiPreview").textContent = "";
      const tabs = await api.tabs.query({ currentWindow: true, active: false });
      const tab = tabs.sort((a, b) => b.lastAccessed - a.lastAccessed)[0];
      if (!tab) return status("Open the application in another tab first.");
      const result = await api.runtime.sendMessage({ action: "AI_PREVIEW", tabId: tab.id });
      el("aiPreview").textContent = result.ok
        ? JSON.stringify(result.bodies, null, 2)
        : "Revisit the form and return to Options to preview it.";
    });
})();

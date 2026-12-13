"use strict";
const { chromium } = require("playwright");
const http = require("node:http");
const fs = require("node:fs");
const assert = require("node:assert/strict");

async function run() {
  const server = http.createServer((req, res) => {
    if (req.url !== "/test-form.html") return res.writeHead(404).end();
    res.setHeader("Content-Type", "text/html");
    res.end(fs.readFileSync("test-form.html"));
  });
  server.listen(8089, "127.0.0.1");
  let ctx;
  try {
    const root = process.cwd();
    ctx = await chromium.launchPersistentContext("", {
      channel: process.env.CHROME || "chromium",
      headless: true,
      args: [
        "--headless=new",
        "--load-extension=" + root,
        "--disable-extensions-except=" + root,
        "--disable-background-networking",
        "--no-first-run",
        "--host-resolver-rules=MAP generativelanguage.googleapis.com ~NOTFOUND"
      ]
    });
    const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker", { timeout: 8000 }));
    const extension = new URL(sw.url()).host;
    const options = await ctx.newPage();
    await options.goto("chrome-extension://" + extension + "/options.html#ai");
    await options.locator("#enabled").waitFor();
    await options.evaluate(async () => {
      const storage = globalThis.AutofillStorage;
      const p = storage.createEmptyProfile();
      Object.assign(p.personal, {
        firstName: "Ada",
        lastName: "Test",
        email: "ada@example.org",
        city: "London"
      });
      p.personal.gender = "Female";
      p.personal.country = "India";
      p.links.github = "https://github.com/example";
      p.preferences.preferredLocation = "Remote";
      p.preferences.workAuthorization = "Authorized - No sponsorship needed";
      p.preferences.willingToRelocate = "Yes";
      p.experience = Array.from({length:5}, () => ({current:true}));
      p.preferences.discoverySource = "LinkedIn";
      p.projects = [{ title: "Atlas" }];
      await storage.saveProfiles([p]);
    });
    const outbound = [];
    ctx.on("request", (r) => {
      if (/^https?:/.test(r.url()) && !r.url().startsWith("http://127.0.0.1:8089/"))
        outbound.push(new URL(r.url()).hostname);
    });
    const page = await ctx.newPage();
    await page.goto("http://127.0.0.1:8089/test-form.html");
    const fill = () =>
      options.evaluate(async () => {
        const [tab] = await globalThis.chrome.tabs.query({ active: true, currentWindow: true });
        return globalThis.chrome.runtime.sendMessage({ action: "BG_FILL_TAB", tabId: tab.id });
      });
    const check = async () => {
      for (const [id, value] of Object.entries({
        first_name: "Ada",
        last_name: "Test",
        email: "ada@example.org",
        city: "London",
        proud: "",
        gender: "female",
        auth: "Authorized - No sponsorship needed",
        conviction: "",
        pwd: "",
        otp_box: "",
        cc_num: "",
        father_name: "",
        pronouns: ""
      })) {
        assert.equal(await page.inputValue("#" + id), value, id);
      }
      for (let i=0;i<3;i++) {
        assert.ok(await page.isChecked("#styledYes"+i));
        assert.ok(await page.isChecked("#styledCheck"+i));
      }
      assert.equal(await page.locator("#shadow_github").inputValue(),"https://github.com/example");
      assert.equal(await page.frameLocator("#childFrame").locator("#iframe_loc").inputValue(),"Remote");
      assert.equal(await page.inputValue("#country"),"IN");
      assert.equal(await page.isChecked("[name=agree_terms]"),false);
      assert.ok(await page.locator('[name*="_hp_"],[name=secret_token],#resume_file').evaluateAll(els=>els.every(el=>!el.value)));
      assert.ok(await page.isChecked("#noSponsor"));
      assert.equal(await page.isChecked("#trapCheck"),false);
      assert.equal(await page.getAttribute("#conviction", "data-autofill-highlight"), "missed");
      assert.equal(await page.locator("#eventLog").evaluate((el) => el.textContent.includes("ALERT")), false);
    };
    await page.evaluate(() => {
      const decoy = document.createElement("button");
      decoy.type = "button";
      decoy.className = "unrelated-option";
      decoy.textContent = "Authorized - No sponsorship needed";
      decoy.onclick = () => { document.body.dataset.decoy = "clicked"; };
      document.body.append(decoy);
      const input = document.getElementById("first_name");
      for (const type of ["focus","focusin","focusout"]) {
        input.addEventListener(type,()=>{ input.dataset[type] = String(Number(input.dataset[type] || 0)+1); });
      }
    });
    const baseline = await fill();
    assert.equal(await page.getAttribute("body","data-decoy"),null);
    for (const type of ["focus","focusin","focusout"]) {
      assert.equal(await page.getAttribute("#first_name","data-"+type),"1");
    }
    assert.match(await page.textContent("#workAuthCombo"),/Authorized/);
    assert.ok(baseline.ok);
    console.log("Deterministic fills",baseline.filled);
    assert.equal(baseline.filled,20);
    assert.ok(baseline.skippedSafety >= 6);
    await check();
    assert.equal(outbound.length, 0);
    assert.equal(await page.inputValue("#discovery"), "");
    console.log("Disabled baseline passed, zero outbound requests.");
    await page.reload();
    await options.bringToFront();
    await options.click("#previewAi");
    await options.waitForFunction(() => document.querySelector("#aiPreview").textContent.length > 0);
    assert.ok(await options.locator("#aiPreview").evaluate((el) => el.textContent.includes("hear about us")));
    assert.equal(outbound.length, 0);
    await options.fill("#apiKey", "test-key");
    await options.locator("#apiKey").blur();
    await options.waitForTimeout(300);
    assert.ok(await options.evaluate(async () => !!(await globalThis.AutofillStorage.getAiConfig()).apiKey));
    // Native permission bubbles cannot be accepted by a headless page.
    await options.evaluate(() => {
      const api = globalThis.browser ?? globalThis.chrome;
      api.permissions.request = async (p) =>
        p.origins.join() === "https://generativelanguage.googleapis.com/*";
    });
    await sw.evaluate(() => {
      const api = globalThis.browser ?? globalThis.chrome;
      api.permissions.contains = async (p) =>
        p.origins.join() === "https://generativelanguage.googleapis.com/*";
    });
    await options.click("#enabled");
    await options.waitForTimeout(200);
    assert.ok(await options.evaluate(async () => (await globalThis.AutofillStorage.getAiConfig()).enabled));
    assert.ok(await sw.evaluate(async () => {
      const {aiConfig,aiSecret} = await globalThis.chrome.storage.local.get(["aiConfig","aiSecret"]);
      return !("apiKey" in aiConfig) && !!aiSecret;
    }));
    let calls = 0,
      discoveryRequests = 0,
      unsafe = false;
    await ctx.route("https://generativelanguage.googleapis.com/**", async (route) => {
      calls++;
      const body = route.request().postDataJSON();
      const data = JSON.parse(body.contents[0].parts[0].text.slice(11, -12));
      if (data.fields?.some((f) => f.label.includes("hear about us"))) discoveryRequests++;
      if (
        /gender|work authorization|sponsorship|convicted|password|father.s name|credit card|otp verification|test-key/i.test(JSON.stringify(data))
      )
        unsafe = true;
      const result = data.fields
        ? data.fields.map((field) =>
            field.label.includes("hear about us")
              ? {
                  id: field.id,
                  text: null, checked: null,
                  optionIndex: 1,
                  source: "preferences.discoverySource",
                  confidence: 0.95
                }
              : field.id === "probe" ? {id:"probe",text:"Paris",checked:null,optionIndex:null,source:"personal.city",confidence:1}
              : { id: field.id, text: null, checked:null, optionIndex: null, source: "none", confidence: 0 }
          )
        : data.question.includes("project")
          ? { answer: "I worked on Atlas.", sources: ["projects[0].title"] }
          : { answer: null, sources: [] };
      await route.fulfill({
        json: { candidates: [{ content: { parts: [{ text: JSON.stringify(result) }] } }] }
      });
    });
    await page.bringToFront();
    const summary = await fill();
    assert.ok(summary.aiEnabled);
    assert.ok(
      (await options.evaluate(() => globalThis.chrome.runtime.sendMessage({ action: "AI_TEST_CONNECTION" })))
        .ok
    );
    await check();
    assert.equal(summary.filled, baseline.filled);
    console.log(
      "Requests intercepted",
      calls,
      "observed",
      outbound.length,
      "AI count",
      summary.aiAssisted,
      "usage",
      await sw.evaluate(async () => (await globalThis.chrome.storage.local.get("aiUsage")).aiUsage?.count)
    );
    assert.equal(summary.aiAssisted, 1);
    assert.equal(summary.aiSkippedOptions,1);
    assert.equal(await page.inputValue("#discovery"), "LinkedIn");
    assert.equal(await page.getAttribute("#discovery", "data-autofill-source"), "ai");
    assert.equal(await page.getAttribute("#discovery", "data-autofill-highlight"), "unsure");
    assert.ok(calls > 0);
    console.log("AI batch passed with unchanged deterministic count", summary.filled);
    const start = calls;
    for (const number of [1, 2, 3]) {
      await page.evaluate((n) => {
        const input = document.createElement("input");
        input.setAttribute("aria-label", "Mystery prompt " + n);
        document.querySelector("#dynamicContainer").append(input);
      }, number);
      await page.waitForTimeout(650);
    }
    assert.equal(calls - start, 2);
    console.log("Dynamic batches stopped at the per-Fill limit.");
    const cdp = await ctx.newCDPSession(page);
    async function clickShadow(text) {
      for (let i = 0; i < 25; i++) {
        const { nodes } = await cdp.send("DOM.getFlattenedDocument", { depth: -1, pierce: true });
        const label = nodes.find(
          (n) =>
            n.nodeType === 3 &&
            n.nodeValue.endsWith(text) &&
            nodes.find((p) => p.nodeId === n.parentId)?.nodeName === "BUTTON"
        );
        if (label) {
          try {
            const { model } = await cdp.send("DOM.getBoxModel", { nodeId: label.parentId });
            const [x, y, , , x2, y2] = model.content;
            return page.mouse.click((x + x2) / 2, (y + y2) / 2);
          } catch {
            /* Wait for the button to become visible. */
          }
        }
        await page.waitForTimeout(100);
      }
      throw Error("Missing picker control " + text);
    }
    await cdp.send("DOM.enable");
    await page.click("#proud");
    await clickShadow("Saved Answers");
    await clickShadow("Draft with AI");
    await clickShadow("Regenerate");
    await page.waitForTimeout(400);
    assert.equal(await page.inputValue("#proud"), "");
    await clickShadow("Insert");
    assert.equal(await page.inputValue("#proud"), "I worked on Atlas.");
    assert.equal(await page.getAttribute("#proud", "data-autofill-source"), "ai");
    console.log("Draft, regenerate and Insert passed.");
    const popup = await ctx.newPage();
    await page.bringToFront();
    await popup.goto("chrome-extension://" + extension + "/popup.html");
    await popup.waitForTimeout(500);
    console.log("Popup summary", await popup.textContent("#summaryHeadline"));
    await popup.waitForFunction(
      () => document.querySelector("#summaryHeadline").textContent.includes("AI-assisted 1"),
      null,
      { timeout: 3000 }
    );
    assert.ok((await popup.textContent(".brand-title")).includes("AI on"));
    assert.match(await popup.textContent("#summaryHeadline"),/Filled 20, AI-assisted 1.*skipped by safety rules.*AI skipped \(options not visible\)/);
    await popup.close();
    await options.evaluate(() => globalThis.AutofillStorage.saveAiConfig({ autoDraftOnFill: true }));
    await page.reload();
    const before = calls;
    const auto = await fill();
    assert.equal(auto.aiAssisted, 2);
    assert.equal(discoveryRequests, 1);
    assert.equal(await page.inputValue("#proud"), "I worked on Atlas.");
    assert.equal(await page.getAttribute("#proud", "data-autofill-highlight"), "unsure");
    assert.ok(calls - before <= 3);
    assert.equal(unsafe, false);
    await options.evaluate(async () => {
      const storage = globalThis.AutofillStorage;
      const profiles = await storage.getProfiles();
      profiles[0].personal.city = "Paris";
      await storage.saveProfiles(profiles);
    });
    await page.reload();
    await fill();
    assert.equal(discoveryRequests, 2);
    await options.evaluate(async () => {
      const storage = globalThis.AutofillStorage;
      const profiles = await storage.getProfiles();
      profiles[0].personal.city = "London";
      await storage.saveProfiles(profiles);
    });
    await options.evaluate(() => globalThis.AutofillStorage.saveAiConfig({ dailyCap: 1 }));
    const limited = await options.evaluate(() =>
      globalThis.chrome.runtime.sendMessage({ action: "AI_TEST_CONNECTION" })
    );
    assert.match(limited.error, /daily/i);
    await options.bringToFront();
    await options.click("#clearKey");
    await options.waitForFunction(
      () => document.querySelector("#aiStatus").textContent.includes("cleared"),
      null,
      { timeout: 3000 }
    );
    const off = outbound.length;
    await page.bringToFront();
    await page.reload();
    await fill();
    await check();
    assert.equal(outbound.length, off);
    await options.bringToFront();
    await options.reload();
    await options.click('[data-tab="profiles"]');
    await options.selectOption("#prefNotice","Other");
    await options.fill("#prefNoticeOther","45 days");
    await options.selectOption("#pGender","Non-binary");
    await options.waitForTimeout(550);
    await options.reload();
    await options.click('[data-tab="profiles"]');
    assert.equal(await options.inputValue("#prefNoticeOther"),"45 days");
    assert.equal(await options.inputValue("#pGender"),"Non-binary");
    await page.bringToFront();
    await page.reload();
    await page.evaluate(()=>document.getElementById("gender").replaceChildren(...["","Male","Female","Other"].map(s=>new Option(s,s))));
    await fill();
    assert.equal(await page.inputValue("#gender"),"Other");
    for (const [gender, labels, expected] of [
      ["Male",["Male","Female","Other","Prefer not to disclose"],"Male"],
      ["Female",["Man","Woman","Non-binary"],"Woman"],
      ["Prefer not to say",["Male","Female","Prefer not to disclose"],"Prefer not to disclose"]
    ]) {
      await options.evaluate(async value => {
        const storage = globalThis.AutofillStorage;
        const profiles = await storage.getProfiles();
        profiles[0].personal.gender = value;
        profiles[0].preferences.workAuthorization = "Requires visa sponsorship";
        await storage.saveProfiles(profiles);
      }, gender);
      await page.reload();
      await page.evaluate(values => document.getElementById("gender").replaceChildren(
        ...["",...values].map(label => new Option(label,label))
      ),labels);
      await fill();
      assert.equal(await page.inputValue("#gender"),expected);
      assert.ok(await page.isChecked('[name="require_visa_sponsorship"][value="yes"]'));
    }
    assert.equal(outbound.length,off);
    console.log("Popup page, cache, auto drafts, cap and disabling passed.");
  } finally {
    if (ctx) await ctx.close();
    server.close();
  }
}
run().catch((e) => {
  console.error(
    e.name,
    e.stack.split("\n").filter((s) => s.includes("ai.e2e.js") || s.includes("Timeout"))
  );
  process.exitCode = 1;
});

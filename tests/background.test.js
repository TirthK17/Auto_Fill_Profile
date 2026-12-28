"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function loadBackgroundWithMock({ tabUrl,executeScriptImpl, sendMessageImpl, aiEnv }) {
  const runtimeListeners = [];
  let command,menu;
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
      onClicked: { addListener: fn => {menu=fn;} }
    },
    commands: {
      onCommand: { addListener: fn => {command=fn;} }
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
      get: (tabId, cb) => cb({ id: tabId, url: tabUrl || "https://example.com/apply" }),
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
  if (aiEnv) {
    mockChrome.permissions = {contains: async()=>true};
    mockChrome.storage = {local:{setAccessLevel:aiEnv.access,
      get:async () => structuredClone(aiEnv.db),
      set:async patch => Object.assign(aiEnv.db,structuredClone(patch))
    }};
    Object.assign(ctx, {
      AutofillAI:require("../shared/ai"), TextEncoder, crypto:globalThis.crypto, fetch:aiEnv.fetch,
      navigator:{locks:{request:(_,fn)=>fn()}},
      AutofillStorage:{
        getSettings:async()=>({autoDetectForms:true,activeProfileId:"p"}),getAnswers:async()=>["private"],migrateAiConfig:aiEnv.migrate|| (async()=>{}), todayLocal:()=>"today",
        getAiConfig:async()=>({enabled:true,apiKey:"dummy",model:"test",dailyCap:10,maxFieldsPerRequest:25,cacheTtlDays:7}),
        getAllData:async()=>({profiles:[{id:"p",personal:{city:"Paris",state:"Texas"}}],settings:{activeProfileId:"p"},answers:[]})
      }
    });
  }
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
    dispatchRuntimeMessage,command,menu,
    getBadgeText: () => badgeText
  };
}

it("counts logical calls across retries, prunes old fills, and separates repeated labels",async()=>{
  let attempts=0;
  const db={aiUsage:{date:"today",count:0,fills:{stale:3}}};
  const bg=loadBackgroundWithMock({aiEnv:{db,fetch:async()=>{
    if (++attempts===1) return {status:503};
    const rows=["Paris","Texas"].map((text,i)=>({id:"f"+i,text,checked:null,optionIndex:null,confidence:.9,source:i?"personal.state":"personal.city"}));
    return {ok:true,json:async()=>({candidates:[{content:{parts:[{text:JSON.stringify(rows)}]}}]})};
  }}});
  const request = {action:"AI_FILL_FIELDS",requestId:"fill",fields:[0,1].map(i=>({id:"f"+i,label:"Region",type:"text"}))};
  const send = msg => bg.dispatchRuntimeMessage(msg);
  const first = await send(request);
  assert.equal(first.ok,true);
  const cached = await send(request);
  assert.deepEqual(Array.from(cached.results,r=>r.text),["Paris","Texas"]);
  assert.equal(attempts,2);
  assert.equal(db.aiUsage.fills.stale,undefined);
  for (let i=0;i<2;i++) assert.ok((await send({...request,fields:[{id:"unknown",label:"Q"+i}]})).ok);
  assert.match((await send({...request,fields:[{id:"more",label:"More"}]})).error,/Fill request limit/);
  assert.equal(db.aiUsage.count,4);
  const otherJob = {...request,requestId:"another",job:{url:"https://example.org/another-job"}};
  assert.ok((await send(otherJob)).ok);
  assert.equal(db.aiUsage.count,5,"a different application needs a fresh mapping");
  assert.ok((await send(otherJob)).ok);
  assert.equal(db.aiUsage.count,5,"the same application can use the cache");
});

it("distinguishes disabled automatic drafting from missing job context",async()=>{
  const bg=loadBackgroundWithMock({aiEnv:{db:{}}});
  const result=await bg.dispatchRuntimeMessage({action:"AI_DRAFT_ANSWER",requestId:"fill",job:{company:"A",role:"B"},question:{label:"Why?"}});
  assert.equal(result.error,"Auto-draft is turned off.");
});

it("waits for late frame starts and finishes as soon as all known frames respond",async()=>{
  const bg=loadBackgroundWithMock({
    executeScriptImpl:(_,cb)=>cb([]),
    sendMessageImpl:(_,msg,opts,cb,listeners)=>{
      const event=(action,id)=>listeners[0]({action,frameInstanceId:id,requestId:msg.requestId,ok:true,filled:1},{frameId:1},()=>{});
      cb({ok:true,frameInstanceId:"a",filled:1});
      setTimeout(()=>event("BG_FRAME_STARTED","b"),20);
      setTimeout(()=>event("BG_FRAME_RESULT","b"),100);
    }
  });
  const started=Date.now();
  const result=await bg.dispatchRuntimeMessage({action:"BG_FILL_TAB",tabId:1});
  assert.equal(result.filled,2);
  assert.ok(Date.now()-started<1000);
});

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

it("reopening the popup keeps the resume link and deduplicates missed labels across frames", async () => {
  const bg=loadBackgroundWithMock({
    executeScriptImpl:(_,cb)=>cb([{frameId:0,result:true},{frameId:1,result:true}]),
    sendMessageImpl:(_,msg,opts,cb)=>{
      const summary={ok:true,filled:1,missed:1,missedLabels:["Required"],fileInputCount:opts.frameId,
        resumeUrl:opts.frameId ? "https://example.org/cv" : ""};
      cb(msg.action==="CS_GET_PAGE_CONTEXT" ? {fieldCount:2,lastSummary:summary} : summary);
    }
  });
  const original=await bg.dispatchRuntimeMessage({action:"BG_FILL_TAB",tabId:1});
  const context=await bg.dispatchRuntimeMessage({action:"BG_GET_PAGE_CONTEXT",tabId:1});
  assert.equal(context.fieldCount,4);
  assert.deepEqual(context.lastSummary,original);
  assert.equal(context.lastSummary.resumeUrl,"https://example.org/cv");
  assert.equal(context.lastSummary.missedLabels.length,1);
});

it("reports a failed frame when clearing highlights", async () => {
  const bg = loadBackgroundWithMock({
    executeScriptImpl: (_, cb) => cb([{ frameId: 0, result: true }, { frameId: 1, result: true }]),
    sendMessageImpl: (_, msg, opts, cb) => cb({ ok: opts.frameId === 0 })
  });
  const response = await bg.dispatchRuntimeMessage({ action: "BG_CLEAR_HIGHLIGHTS", tabId: 1 });
  assert.equal(response.ok, false);
});

it("reports failure when no frame can undo",async()=>{
  const bg=loadBackgroundWithMock({
    executeScriptImpl:(_,cb)=>cb([{frameId:0,result:true}]),
    sendMessageImpl:(_,msg,opts,cb)=>cb({ok:false})
  });
  assert.equal((await bg.dispatchRuntimeMessage({action:"BG_UNDO",tabId:1})).ok,false);
});

it("refuses unsolicited content profile and answer reads",async()=>{
 const {dispatchRuntimeMessage:send}=loadBackgroundWithMock({aiEnv:{db:{}}});
 const sender={tab:{id:9},url:"https://example.org"};
 for(const action of ["BG_FILL_DATA","BG_ANSWERS"])assert.equal(await send({action},sender),null);
 assert.deepEqual(Object.keys(await send({action:"BG_SETTINGS"},sender)),["autoDetectForms"]);
});
it("storage setup retries after either protection or migration fails",async()=>{
 for(const failure of ["access","migrate"]){
   let n=0;
   const {dispatchRuntimeMessage:send}=loadBackgroundWithMock({aiEnv:{db:{},[failure]:async()=>{if(++n===1)throw Error("once");}}});
   await new Promise(resolve=>setTimeout(resolve,10));
   const response=await send({action:"BG_SETTINGS"},{tab:{id:1}});
   assert.ok(response?.autoDetectForms);
   assert.equal(n,2);
 }
});
it("shortcut and context menu dispatch form and field commands",async()=>{
 const actions=[];
 const bg=loadBackgroundWithMock({executeScriptImpl:(_,cb)=>cb([{frameId:0,result:true}]),sendMessageImpl:(_id,msg,_opts,cb)=>{actions.push(msg.action);cb({ok:true});}});
 bg.command("fill-form");
 bg.menu({menuItemId:"autofill-fill-all"},{id:1});
 bg.menu({menuItemId:"autofill-field-email"},{id:1});
 await new Promise(resolve=>setTimeout(resolve,60));
 assert.equal(actions.filter(a=>a==="CS_FILL_FORM").length,2);
 assert.ok(actions.includes("CS_FILL_SINGLE_FIELD"));
});
it("browser, store and PDF tabs are restricted",async()=>{
 for(const tabUrl of ["chrome://settings","https://chromewebstore.google.com/detail/example","https://example.org/cv.pdf?v=1"]){
   const bg=loadBackgroundWithMock({tabUrl});
   assert.ok((await bg.dispatchRuntimeMessage({action:"BG_GET_PAGE_CONTEXT",tabId:1})).restricted);
 }
});

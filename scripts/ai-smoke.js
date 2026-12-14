"use strict";
const ai = require("../shared/ai");
function schemaField(payload){
  const message=String(payload?.error?.message||"");
  if(!/response_?schema/i.test(message)) return "unknown";
  const allowed=["optionIndex","checked","confidence","source","text","id","nullable","properties","required","items","type","responseSchema"];
  return allowed.find(key=>new RegExp("\\b"+key+"\\b","i").test(message))||"unknown";
}
module.exports={schemaField};
if(require.main===module) (async () => {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    console.error("FAIL (no HTTP request) GEMINI_API_KEY is required.");
    process.exitCode = 1;
    return;
  }
  let status = "unavailable";
  let passed = false, field="";
  try {
    const rows = await ai.callGemini({
      apiKey, model: process.env.GEMINI_MODEL || "gemini-2.5-flash",
      body: ai.probeBody(), retry: false,
      fetchImpl: async (url, init) => {
        const response = await fetch(url, init);
        status = response.status;
        if(status===400) field=" schema field "+schemaField(await response.clone().json().catch(()=>null));
        return response;
      }
    });
    passed = ai.validProbe(rows);
  } catch {
    // Never print an exception, response or request.
  }
  console.log((passed ? "PASS" : "FAIL") + " HTTP " + status + field);
  if (!passed) process.exitCode = 1;
})();

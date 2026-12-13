"use strict";
const ai = require("../shared/ai");
(async () => {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    console.error("FAIL (no HTTP request) GEMINI_API_KEY is required.");
    process.exitCode = 1;
    return;
  }
  let status = "unavailable";
  let passed = false;
  try {
    const rows = await ai.callGemini({
      apiKey, model: process.env.GEMINI_MODEL || "gemini-2.5-flash",
      body: ai.probeBody(), retry: false,
      fetchImpl: async (url, init) => {
        const response = await fetch(url, init);
        status = response.status;
        return response;
      }
    });
    passed = ai.validProbe(rows);
  } catch {
    // Never print an exception, response or request.
  }
  console.log((passed ? "PASS" : "FAIL") + " HTTP " + status);
  if (!passed) process.exitCode = 1;
})();

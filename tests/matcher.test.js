"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const matcher = require("../shared/matcher.js");

describe("Task 1: splitPhone ITU country code parsing", () => {
  it("splits unspaced E.164 numbers accurately", () => {
    assert.deepEqual(matcher.splitPhone("+919876543210", "India"), {
      countryCode: "+91",
      national: "9876543210"
    });
    assert.deepEqual(matcher.splitPhone("+14155550123", "United States"), {
      countryCode: "+1",
      national: "4155550123"
    });
    assert.deepEqual(matcher.splitPhone("+447911123456", "United Kingdom"), {
      countryCode: "+44",
      national: "7911123456"
    });
    assert.deepEqual(matcher.splitPhone("+353871234567", ""), {
      countryCode: "+353",
      national: "871234567"
    });
  });

  it("handles spaced formats, 00 international prefix, and leading trunk 0", () => {
    assert.deepEqual(matcher.splitPhone("+91 98765 43210", "India"), {
      countryCode: "+91",
      national: "9876543210"
    });
    assert.deepEqual(matcher.splitPhone("00919876543210", ""), {
      countryCode: "+91",
      national: "9876543210"
    });
    assert.deepEqual(matcher.splitPhone("00 44 07911 123456", ""), {
      countryCode: "+44",
      national: "7911123456"
    });
    assert.deepEqual(matcher.splitPhone("09876543210", "India"), {
      countryCode: "+91",
      national: "9876543210"
    });
  });
});

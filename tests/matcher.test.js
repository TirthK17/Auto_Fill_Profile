"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const matcher = require("../shared/matcher.js");

it("distinguishes authorization from sponsorship on binary form controls", () => {
  const options = [{text:"Yes"}, {text:"No"}];
  const questions = ["Are you legally authorized to work?", "Visa sponsorship required?", "Work authorization"];
  for (const [workAuthorization, expected] of [
    ["Authorized - No sponsorship needed", ["Yes","No","Yes"]],
    ["Requires visa sponsorship", ["","Yes",""]],
    ["Student visa / OPT / CPT", ["","",""]]
  ]) {
    const matches = matcher.matchFields(questions.map(ariaLabel => ({ariaLabel, options, type:"select"})), {preferences:{workAuthorization}});
    assert.deepEqual(matches.map(m => m.value), expected);
    assert.equal(matcher.findBestOptionMatch(workAuthorization,options),null);
  }
});

it("uses grouped autocomplete hints while excluding sensitive fields and third parties", () => {
  for (const autocomplete of ["section-payment billing cc-name", "section-login one-time-code", "current-password webauthn"]) {
    assert.ok(matcher.isIgnoredDescriptor({labelText:"Full name",autocomplete}).ignored);
  }
  for (const desc of [{labelText:"Reference first name"}, {labelText:"Phone", sectionHeadingText:"Professional references"}]) {
    assert.ok(matcher.isIgnoredDescriptor(desc).ignored);
  }
  const fields = ["section-a shipping given-name","section-a additional-name","section-a home tel-national"].map(autocomplete => ({autocomplete}));
  const result = matcher.matchFields(fields,{personal:{firstName:"Asha",middleName:"K",phone:"+919876543210"}});
  assert.deepEqual(result.map(m => m.value),["Asha","K","9876543210"]);
  assert.equal(matcher.splitPhone("1234567","constructor").countryCode,"");
});

it("rejects impossible dates and follows explicit date order even with a numeric pattern", () => {
  for (const date of ["2023-02-29","2025-04-31","00/00/2020","2020-13","0000","not a date"]) {
    assert.equal(matcher.formatDateForInput(date,{}),"");
  }
  assert.equal(matcher.formatDateForInput("2024-02-29",{placeholder:"MM/DD/YYYY",pattern:"[0-9]{2}/[0-9]{2}/[0-9]{4}"}),"02/29/2024");
  assert.equal(matcher.formatDateForInput("2024-02-29",{placeholder:"YYYYMMDD",maxLength:8}),"20240229");
});

it("uses the current job and substitutes template values literally", () => {
  const [match] = matcher.matchFields([{labelText:"Current job title"}], {experience:[{role:"Past"},{role:"Present",current:true}]});
  assert.equal(match.value,"Present");
  assert.equal(matcher.applyAnswerPlaceholders("{company} {role}",{company:"$& {role}",role:"Engineer"}),"$& {role} Engineer");
});

it("prototype names cannot become autocomplete mapping keys",()=>{
  for (const autocomplete of ["constructor","__proto__"]) {
    const [m] = matcher.matchFields([{autocomplete,labelText:"First name"}],{personal:{firstName:"A"}});
    assert.equal(m.key,"personal.firstName");
  }
  assert.equal(matcher.normalizeText("items[1]"),"items 1");
});
it("maps profile choices to available options and flips sponsorship polarity", () => {
  for (const [gender,choices,expected] of [
    ["Male",["Male","Female","Other","Prefer not to disclose"],"Male"],
    ["Female",["Man","Woman","Non-binary"],"Woman"],
    ["Non-binary",["Male","Female","Other"],"Other"],
    ["Prefer not to say",["Male","Female","Prefer not to disclose"],"Prefer not to disclose"]
  ]) assert.equal(matcher.findBestOptionMatch(gender,choices.map(text=>({text}))).option.text,expected);
  for (const [workAuthorization,value] of [["Authorized - No sponsorship needed","No"],["Requires visa sponsorship","Yes"]]) {
    const [result] = matcher.matchFields([{labelText:"Do you require visa sponsorship?"}],{preferences:{workAuthorization}});
    assert.equal(result.value,value);
  }
});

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

describe("Task 2: repeatable section index extraction and fallback", () => {
  const baseProfile = {
    personal: { firstName: "Aarav", lastName: "Sharma", email: "aarav@example.com" },
    education: [
      { college: "NIT Surathkal", degree: "B.Tech", branch: "CSE", cgpa: "9.1", gradYear: "2026" }
    ],
    experience: [
      { company: "Acme Corp", role: "SWE Intern", startDate: "2025-05-01", endDate: "2025-07-31" }
    ],
    projects: []
  };

  it("ignores auto-generated trailing digits like input-17, mui-123, cgpa2023", () => {
    const matches = matcher.matchFields(
      [
        {
          tagName: "input",
          type: "text",
          id: "input-17",
          name: "input-17",
          labelText: "College Name",
          sectionHeadingText: "Education"
        },
        {
          tagName: "input",
          type: "text",
          id: "mui-123",
          name: "mui-123",
          labelText: "Degree",
          sectionHeadingText: "Education"
        },
        {
          tagName: "input",
          type: "text",
          id: "cgpa2023",
          name: "cgpa2023",
          labelText: "CGPA",
          sectionHeadingText: "Education"
        }
      ],
      baseProfile
    );

    assert.equal(matches[0].key, "education.college");
    assert.equal(matches[0].sectionIndex, 0);
    assert.equal(matches[0].value, "NIT Surathkal");
    assert.equal(matches[1].key, "education.degree");
    assert.equal(matches[1].sectionIndex, 0);
    assert.equal(matches[1].value, "B.Tech");
    assert.equal(matches[2].key, "education.cgpa");
    assert.equal(matches[2].sectionIndex, 0);
    assert.equal(matches[2].value, "9.1");
  });

  it("supports genuine index delimiters ([n], _n_, -n-, --n--, keyword+sep+n) and rejects > 20", () => {
    const profile2 = {
      ...baseProfile,
      education: [
        baseProfile.education[0],
        { college: "DPS Delhi", degree: "12th", branch: "Science", cgpa: "9.5", gradYear: "2022" }
      ]
    };

    const oneBased = matcher.matchFields(
      [
        { tagName: "input", type: "text", name: "education_1_school", labelText: "College" },
        { tagName: "input", type: "text", name: "education_2_school", labelText: "College" }
      ],
      profile2
    );
    assert.equal(oneBased[0].sectionIndex, 0);
    assert.equal(oneBased[0].value, "NIT Surathkal");
    assert.equal(oneBased[1].sectionIndex, 1);
    assert.equal(oneBased[1].value, "DPS Delhi");

    const zeroBased = matcher.matchFields(
      [
        { tagName: "input", type: "text", name: "education[0][college]", labelText: "College" },
        { tagName: "input", type: "text", name: "education_2_school", labelText: "College" }
      ],
      {
        ...profile2,
        education: [
          ...profile2.education,
          { college: "High School", degree: "10th", branch: "", cgpa: "", gradYear: "2020" }
        ]
      }
    );
    assert.equal(zeroBased[0].sectionIndex, 0);
    assert.equal(zeroBased[1].sectionIndex, 2);
    assert.equal(zeroBased[1].value, "High School");

    const over20 = matcher.matchFields(
      [
        { tagName: "input", type: "text", name: "education_2023_college", labelText: "College" }
      ],
      baseProfile
    );
    assert.equal(over20[0].sectionIndex, 0);
    assert.equal(over20[0].value, "NIT Surathkal");
  });

  it("falls back to sequential counter when explicit index >= profile array length", () => {
    const matches = matcher.matchFields(
      [
        { tagName: "input", type: "text", name: "education[5][college]", labelText: "College" },
        { tagName: "input", type: "text", name: "education[5][degree]", labelText: "Degree" }
      ],
      baseProfile
    );
    assert.equal(matches[0].sectionIndex, 0);
    assert.equal(matches[0].value, "NIT Surathkal");
    assert.equal(matches[1].sectionIndex, 0);
    assert.equal(matches[1].value, "B.Tech");
  });
});

describe("Task 5: extractJobContext word boundary and hostname fallback", () => {
  it("does not strip company names starting with ATS/job prefixes like Leverage Edu or Jobsity", () => {
    assert.deepEqual(
      matcher.extractJobContext("Software Engineer - Leverage Edu", "https://apply.example.com/1", ""),
      { company: "Leverage Edu", role: "Software Engineer" }
    );
    assert.deepEqual(
      matcher.extractJobContext("Data Analyst - Jobsity", "https://apply.example.com/2", ""),
      { company: "Jobsity", role: "Data Analyst" }
    );
    assert.deepEqual(
      matcher.extractJobContext("Backend Intern at Acme Corp - Greenhouse", "https://boards.greenhouse.io/acmecorp/jobs/1", ""),
      { company: "Acme Corp", role: "Backend Intern" }
    );
  });

  it("skips generic subdomains and extracts registrable domain company on fallback", () => {
    assert.deepEqual(
      matcher.extractJobContext("Software Engineer", "https://careers.acme.com/roles/1", ""),
      { company: "Acme", role: "Software Engineer" }
    );
    assert.deepEqual(
      matcher.extractJobContext("Frontend Intern", "https://jobs.stripe.com/listing/2", ""),
      { company: "Stripe", role: "Frontend Intern" }
    );
    assert.deepEqual(
      matcher.extractJobContext("Platform Engineer", "https://apply.job-boards.acmecorp.co.uk/apply", ""),
      { company: "Acmecorp", role: "Platform Engineer" }
    );
    assert.deepEqual(
      matcher.extractJobContext("Product Designer", "https://hire.example-labs.io/openings", ""),
      { company: "Example Labs", role: "Product Designer" }
    );
  });
});

describe("Dropdown matching", () => {
  it("rejects partial words and opposite answers", () => {
    for (const [target, text] of [
      ["Male", "Female"], ["No", "Not sure"], ["India", "Indiana"],
      ["US", "Australia"], ["Willing", "Not willing"], ["1", "10"]
    ]) {
      assert.equal(matcher.findBestOptionMatch(target, [{ text }]), null, text);
    }
    assert.equal(matcher.findBestOptionMatch("India", [{ text: "India (+91)" }]).index, 0);
    assert.equal(matcher.findBestOptionMatch("Female", [{ text: "Woman" }]).index, 0);
  });
});

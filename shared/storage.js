(() => {
  "use strict";

  const api = globalThis.browser ?? globalThis.chrome;
  const isBrowserNamespace =
    typeof globalThis.browser !== "undefined" && api === globalThis.browser;

  const LOG_PREFIX = "[Autofill]";

  // Serialize read-modify-write operations across the popup, options tabs and worker.
  // Wrap public entry points only, so nested storage calls share the same lock.
  let pendingWrite = Promise.resolve();
  function serialized(write) {
    return (...args) => {
      const task = () => write(...args);
      const locks = globalThis.navigator?.locks;
      if (locks) return locks.request("autofill-storage", task);
      const result = pendingWrite.then(task);
      pendingWrite = result.catch(() => {});
      return result;
    };
  }

  /**
   * Invoke a browser storage method cleanly across Firefox (Promise-only)
   * and Chromium-family browsers (callback or Promise).
   */
  function callStorage(method, ...args) {
    return new Promise((resolve, reject) => {
      try {
        const storageArea = api?.storage?.local;
        const fn = storageArea?.[method];
        if (typeof fn !== "function") {
          reject(new Error(`storage.local.${method} is unavailable`));
          return;
        }
        if (isBrowserNamespace) {
          Promise.resolve(fn.apply(storageArea, args)).then(resolve, reject);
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
        const maybePromise = fn.call(storageArea, ...args, cb);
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

  function generateId(prefix = "id") {
    try {
      if (globalThis.crypto && typeof globalThis.crypto.randomUUID === "function") {
        return `${prefix}_${globalThis.crypto.randomUUID()}`;
      }
    } catch (_) {
      // Fallback below
    }
    const rand = Math.random().toString(36).slice(2, 10);
    return `${prefix}_${Date.now().toString(36)}_${rand}`;
  }

  function asString(value) {
    if (!["string","number","boolean"].includes(typeof value)) return "";
    const text=String(value).trim();
    return /^(undefined|null|\[object Object\])$/i.test(text)?"":text;
  }

  function createEmptyEducation() {
    return {
      college: "",
      degree: "",
      branch: "",
      cgpa: "",
      percentage: "",
      startYear: "",
      gradYear: ""
    };
  }

  function createEmptyExperience() {
    return {
      company: "",
      role: "",
      startDate: "",
      endDate: "",
      current: false,
      description: ""
    };
  }

  function createEmptyProject() {
    return {
      title: "",
      description: "",
      link: "",
      techStack: ""
    };
  }

  function createEmptyProfile(profileName = "Internship") {
    return {
      id: generateId("prof"),
      profileName: asString(profileName).trim() || "Untitled Profile",
      personal: {
        middleName: "", preferredName: "", firstName: "",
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
      education: [createEmptyEducation()],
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
      experience: [createEmptyExperience()],
      projects: [createEmptyProject()],
      skills: [],
      preferences: {
        availableFrom: "", noticePeriod: "",
        currentCTC: "",
        expectedCTC: "",
        willingToRelocate: "",
        workAuthorization: "",
        preferredLocation: "",
        discoverySource: ""
      }
    };
  }

  function createDefaultSettings(activeProfileId = "") {
    return {
      activeProfileId: asString(activeProfileId),
      autoDetectForms: true,
      highlightFields: true,
      addAnother:false, overwriteExisting: false,
      dateFormat: "YYYY-MM-DD",
      theme: "system"
    };
  }

  function createDefaultAnswers() {
    return [
      {
        id: generateId("ans"),
        question: "Why do you want to join {company}?",
        answer:
          "I am excited about the {role} opportunity at {company} because it aligns strongly with my technical skills and interest in building high-impact products. I value {company}'s engineering culture and look forward to contributing from day one while learning from the team."
      },
      {
        id: generateId("ans"),
        question: "Tell us about yourself",
        answer:
          "I am a motivated software builder with hands-on experience across full-stack development, problem-solving, and collaborative engineering projects. I enjoy turning complex requirements into clean, reliable solutions and am eager to bring that ownership to the {role} role at {company}."
      },
      {
        id: generateId("ans"),
        question: "What are your greatest strengths?",
        answer:
          "My key strengths are fast learning, structured debugging, and clear communication across teams. When tackling ambiguous problems, I break them down methodically, verify edge cases early, and deliver maintainable results."
      }
    ];
  }

  function normalizeEducationItem(item) {
    const src = item && typeof item === "object" ? item : {};
    return {
      college: asString(src.college),
      degree: asString(src.degree),
      branch: asString(src.branch),
      cgpa: asString(src.cgpa),
      percentage: asString(src.percentage),
      startYear: asString(src.startYear),
      gradYear: asString(src.gradYear)
    };
  }

  function normalizeExperienceItem(item) {
    const src = item && typeof item === "object" ? item : {};
    return {
      company: asString(src.company),
      role: asString(src.role),
      startDate: asString(src.startDate),
      endDate: asString(src.endDate),
      current: src.current === true || src.current === "true",
      description: asString(src.description)
    };
  }

  function normalizeProjectItem(item) {
    const src = item && typeof item === "object" ? item : {};
    return {
      title: asString(src.title),
      description: asString(src.description),
      link: asString(src.link),
      techStack: asString(src.techStack)
    };
  }

  function normalizeProfile(raw) {
    const src = raw && typeof raw === "object" ? raw : {};
    const base = createEmptyProfile(src.profileName || "Internship");
    const personalSrc = src.personal && typeof src.personal === "object" ? src.personal : {};
    const linksSrc = src.links && typeof src.links === "object" ? src.links : {};
    const prefSrc = src.preferences && typeof src.preferences === "object" ? src.preferences : {};

    const personal = {};
    for (const key of Object.keys(base.personal)) {
      personal[key] = asString(personalSrc[key]);
    }
    if (!personal.fullName && (personal.firstName || personal.lastName)) {
      personal.fullName = [personal.firstName.trim(), personal.middleName.trim(), personal.lastName.trim()]
        .filter(Boolean)
        .join(" ");
    }

    const links = {};
    for (const key of Object.keys(base.links)) {
      links[key] = asString(linksSrc[key]);
    }

    const preferences = {};
    for (const key of Object.keys(base.preferences)) {
      preferences[key] = asString(prefSrc[key]);
    }

    const educationList = Array.isArray(src.education)
      ? src.education.map(normalizeEducationItem)
      : [createEmptyEducation()];

    const experienceList = Array.isArray(src.experience)
      ? src.experience.map(normalizeExperienceItem)
      : [createEmptyExperience()];

    const projectsList = Array.isArray(src.projects)
      ? src.projects.map(normalizeProjectItem)
      : [createEmptyProject()];

    let skills = [];
    if (Array.isArray(src.skills)) {
      skills = src.skills.map((s) => asString(s).trim()).filter(Boolean);
    } else if (typeof src.skills === "string") {
      skills = src.skills
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    }

    return {
      id: asString(src.id).trim() || generateId("prof"),
      profileName: asString(src.profileName).trim() || "Internship",
      personal,
      education: educationList,
      tenthPercentage: asString(src.tenthPercentage ?? src.education?.tenthPercentage),
      twelfthPercentage: asString(src.twelfthPercentage ?? src.education?.twelfthPercentage),
      links,
      experience: experienceList,
      projects: projectsList,
      skills,
      preferences
    };
  }

  function normalizeSettings(raw, profiles) {
    const src = raw && typeof raw === "object" ? raw : {};
    const validFormats = new Set(["YYYY-MM-DD", "DD/MM/YYYY", "MM/DD/YYYY"]);
    const validThemes = new Set(["system", "light", "dark"]);
    const firstId = profiles?.[0]?.id || "";
    const candidateId = asString(src.activeProfileId).trim();
    const activeExists = profiles?.some((p) => p.id === candidateId);

    return {
      activeProfileId: activeExists ? candidateId : firstId,
      autoDetectForms: src.autoDetectForms !== undefined ? src.autoDetectForms === true : true,
      highlightFields:
        src.highlightFields !== undefined ? src.highlightFields === true : true,
      addAnother:src.addAnother===true,
      overwriteExisting: src.overwriteExisting === true,
      dateFormat: validFormats.has(src.dateFormat) ? src.dateFormat : "YYYY-MM-DD",
      theme: validThemes.has(src.theme) ? src.theme : "system"
    };
  }

  function normalizeAnswer(raw) {
    const src = raw && typeof raw === "object" ? raw : {};
    return {
      id: asString(src.id).trim() || generateId("ans"),
      question: asString(src.question).trim(),
      answer: asString(src.answer)
    };
  }

  const VALID_APP_STATUSES = ["Applied", "Interview", "Offer", "Rejected"];

  function todayLocal(date = new Date()) {
    const d = date && typeof date.getFullYear === "function" ? date : new Date();
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  function normalizeApplication(raw) {
    const src = raw && typeof raw === "object" ? raw : {};
    const status = VALID_APP_STATUSES.includes(src.status) ? src.status : "Applied";
    const today = todayLocal();
    return {
      id: asString(src.id).trim() || generateId("app"),
      company: asString(src.company).trim(),
      role: asString(src.role).trim(),
      url: asString(src.url).trim(),
      date: asString(src.date).trim() || today,
      status,
      notes: asString(src.notes)
    };
  }

  function hydrateAllDataFromStored(stored) {
    let needsInit = false;
    let profiles;
    if (Array.isArray(stored?.profiles) && stored.profiles.length > 0) {
      profiles = stored.profiles.map(normalizeProfile);
    } else {
      profiles = [createEmptyProfile("Internship")];
      needsInit = true;
    }

    const settings = normalizeSettings(stored?.settings, profiles);
    if (!stored?.settings || stored.settings.activeProfileId !== settings.activeProfileId) {
      needsInit = true;
    }

    let answers;
    if (Array.isArray(stored?.answers)) {
      answers = stored.answers.map(normalizeAnswer).filter((a) => a.question || a.answer);
    } else {
      answers = createDefaultAnswers();
      needsInit = true;
    }

    let applications;
    if (Array.isArray(stored?.applications)) {
      applications = stored.applications.map(normalizeApplication);
    } else {
      applications = [];
      needsInit = true;
    }

    return { profiles, settings, answers, applications, needsInit };
  }

  async function getAllData() {
    // A failed read must abort read-modify-write operations, never seed an empty database.
    const stored = await callStorage("get", ["profiles", "settings", "answers", "applications"]);
    const { profiles, settings, answers, applications } = hydrateAllDataFromStored(stored);
    return { profiles, settings, answers, applications };
  }

  async function initializeDefaults() {
    try {
      const stored = await callStorage("get", [
        "profiles",
        "settings",
        "answers",
        "applications"
      ]);
      const hydrated = hydrateAllDataFromStored(stored);
      const toSet = {};
      if (!Array.isArray(stored?.profiles) || stored.profiles.length === 0) {
        toSet.profiles = hydrated.profiles;
      }
      if (!stored?.settings || stored.settings.activeProfileId !== hydrated.settings.activeProfileId) {
        toSet.settings = hydrated.settings;
      }
      if (!Array.isArray(stored?.answers)) {
        toSet.answers = hydrated.answers;
      }
      if (!Array.isArray(stored?.applications)) {
        toSet.applications = hydrated.applications;
      }
      if (Object.keys(toSet).length > 0) {
        await callStorage("set", toSet);
      }
      return {
        profiles: hydrated.profiles,
        settings: hydrated.settings,
        answers: hydrated.answers,
        applications: hydrated.applications
      };
    } catch (err) {
      console.warn(LOG_PREFIX, "Failed to initialize defaults:", err);
      return getAllData();
    }
  }

  async function getProfiles() {
    const data = await getAllData();
    return data.profiles;
  }

  async function saveProfiles(profiles) {
    const list =
      Array.isArray(profiles) && profiles.length > 0
        ? profiles.map(normalizeProfile)
        : [createEmptyProfile("Internship")];
    const current = await getAllData();
    const settings = normalizeSettings(current.settings, list);
    // Ordinary edits must not write back a stale copy of concurrent settings changes.
    const update = { profiles: list };
    if (settings.activeProfileId !== current.settings.activeProfileId) update.settings = settings;
    await callStorage("set", update);
    return { profiles: list, settings };
  }

  async function getSettings() {
    const data = await getAllData();
    return data.settings;
  }

  async function saveSettings(partialSettings) {
    const data = await getAllData();
    const merged = normalizeSettings(
      { ...data.settings, ...(partialSettings || {}) },
      data.profiles
    );
    await callStorage("set", { settings: merged });
    return merged;
  }

  async function getActiveProfile() {
    const data = await getAllData();
    const match = data.profiles.find((p) => p.id === data.settings.activeProfileId);
    return match || data.profiles[0];
  }

  async function setActiveProfileId(profileId) {
    return saveSettings({ activeProfileId: profileId });
  }

  async function getAnswers() {
    const data = await getAllData();
    return data.answers;
  }

  async function saveAnswers(answers) {
    const normalized = Array.isArray(answers)
      ? answers.map(normalizeAnswer).filter((a) => a.question || a.answer)
      : [];
    await callStorage("set", { answers: normalized });
    return normalized;
  }

  async function getApplications() {
    const data = await getAllData();
    return data.applications;
  }

  async function saveApplications(applications) {
    const normalized = Array.isArray(applications)
      ? applications.map(normalizeApplication)
      : [];
    await callStorage("set", { applications: normalized });
    return normalized;
  }

  async function addApplication(entry) {
    const existing = await getApplications();
    const item = normalizeApplication(entry);
    const updated = [item, ...existing];
    await saveApplications(updated);
    return item;
  }

  async function updateApplicationById(id, patch) {
    const existing = await getApplications();
    const updated = existing.map((app) =>
      app.id === id ? normalizeApplication({ ...app, ...(patch || {}), id }) : app
    );
    await saveApplications(updated);
    return updated;
  }

  async function deleteApplicationById(id) {
    const existing = await getApplications();
    const updated = existing.filter((app) => app.id !== id);
    await saveApplications(updated);
    return updated;
  }

  function isValidEmail(email) {
    const val = asString(email).trim();
    if (!val) return true;
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(val);
  }

  function isValidPhone(phone) {
    const val = asString(phone).trim();
    if (!val) return true;
    const digits = val.replace(/\D/g, "");
    return /^[+\d\s().-]{7,22}$/.test(val) && digits.length >= 7 && digits.length <= 15;
  }

  function isValidHttpUrl(url) {
    const val = asString(url).trim();
    if (!val) return true;
    try {
      const parsed = new URL(val);
      return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch (_) {
      return false;
    }
  }

  function validateProfile(profile) {
    const errors = [];
    const p = normalizeProfile(profile);
    if (!p.profileName.trim()) {
      errors.push("Profile name is required.");
    }
    if (!isValidEmail(p.personal.email)) {
      errors.push("Email address format is invalid.");
    }
    if (!isValidPhone(p.personal.phone)) {
      errors.push("Primary phone number must contain 7 to 15 digits.");
    }
    if (!isValidPhone(p.personal.altPhone)) {
      errors.push("Alternate phone number must contain 7 to 15 digits.");
    }
    for (const [key, urlVal] of Object.entries(p.links)) {
      if (!isValidHttpUrl(urlVal)) {
        errors.push(`Link "${key}" must start with http:// or https://.`);
      }
    }
    p.projects.forEach((proj, idx) => {
      if (!isValidHttpUrl(proj.link)) {
        errors.push(`Project ${idx + 1} link must start with http:// or https://.`);
      }
    });
    return { valid: errors.length === 0, errors };
  }

  function validateImportPayload(raw) {
    const errors = [];
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return { valid: false, errors: ["Imported JSON must be an object."], normalized: null };
    }

    try {
      const json=JSON.stringify(raw);
      if(json.length>5*1024*1024 || (json.length>1024*1024 && new TextEncoder().encode(json).length>5*1024*1024)) throw Error();
      raw=JSON.parse(json,(key,value)=>["__proto__","constructor","prototype"].includes(key)?undefined:value);
    } catch {
      return {valid:false,errors:["Invalid JSON or file exceeds 5 MB."],normalized:null};
    }
    const hasRecognizedKey =
      "profiles" in raw ||
      "settings" in raw ||
      "answers" in raw ||
      "applications" in raw;

    if (!hasRecognizedKey) {
      return {
        valid: false,
        errors: ["JSON does not contain profiles, settings, answers, or applications."],
        normalized: null
      };
    }

    const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);
    for (const key of ["profiles", "answers", "applications"]) {
      if (raw[key] === undefined) continue;
      if (!Array.isArray(raw[key])) {
        errors.push(`'${key}' must be an array.`);
      } else if (!raw[key].every(isRecord)) {
        errors.push(`Every entry in ${key} must be an object.`);
      }
    }
    if (raw.settings !== undefined && !isRecord(raw.settings)) {
      errors.push("'settings' must be an object.");
    }

    if (errors.length > 0) {
      return { valid: false, errors, normalized: null };
    }

    function conforms(value,template){
      if(Array.isArray(template)) return Array.isArray(value) && value.every(v=>conforms(v,template[0]??""));
      if(isRecord(template)) return isRecord(value) && Object.keys(template).every(k=>
        !Object.hasOwn(value,k) || conforms(value[k],template[k]));
      return typeof value===typeof template;
    }
    const shapes={profiles:[createEmptyProfile()],settings:createDefaultSettings(),answers:[normalizeAnswer({})],applications:[normalizeApplication({})]};
    for(const [name,shape] of Object.entries(shapes)){
      if(Object.hasOwn(raw,name) && !conforms(raw[name],shape)) errors.push("Invalid data types in "+name);
    }
    if(errors.length) return {valid:false,errors,normalized:null};
    for (const name of ["profiles","answers","applications"]) {
      const seen = new Set();
      for (const item of raw[name] || []) {
        const id = asString(item.id);
        if (id && seen.has(id)) {
          errors.push("Duplicate ID in " + name + ".");
          break;
        }
        if (id) seen.add(id);
        if (!Object.keys(shapes[name][0]).some(k => k !== "id" && Object.hasOwn(item,k))) {
          errors.push("Unrecognized record in " + name + ".");
          break;
        }
      }
    }
    if (raw.answers?.some(item => !asString(item.question) && !asString(item.answer))) {
      errors.push("A saved answer must contain a question or answer.");
    }
    if (errors.length) return {valid:false,errors,normalized:null};
    const profiles =
      raw.profiles !== undefined ? raw.profiles.map(normalizeProfile) : undefined;
    const answers =
      raw.answers !== undefined
        ? raw.answers.map(normalizeAnswer).filter((a) => a.question || a.answer)
        : undefined;
    const applications =
      raw.applications !== undefined
        ? raw.applications.map(normalizeApplication)
        : undefined;
    const settings =
      raw.settings !== undefined
        ? normalizeSettings(raw.settings, profiles || [])
        : undefined;

    if (profiles) {
      profiles.forEach((prof, idx) => {
        const check = validateProfile(prof);
        if (!check.valid) {
          check.errors.forEach((msg) => errors.push(`Profile ${idx + 1}: ${msg}`));
        }
      });
    }

    if (errors.length > 0) {
      return { valid: false, errors, normalized: null };
    }

    return {
      valid: true,
      errors: [],
      normalized: { profiles, settings, answers, applications }
    };
  }

  async function importData(rawPayload, mode = "merge") {
    const check = validateImportPayload(rawPayload);
    if (!check.valid) {
      throw new Error(check.errors.join(" "));
    }

    const incoming = check.normalized;
    const current = await getAllData();

    if (mode === "replace") {
      const toSet = {};
      let finalProfiles = current.profiles;
      if (incoming.profiles !== undefined) {
        finalProfiles =
          incoming.profiles.length > 0
            ? incoming.profiles
            : [createEmptyProfile("Internship")];
        toSet.profiles = finalProfiles;
      }

      let finalSettings = current.settings;
      if (incoming.settings !== undefined || incoming.profiles !== undefined) {
        finalSettings = normalizeSettings(
          incoming.settings !== undefined ? rawPayload.settings : current.settings,
          finalProfiles
        );
        toSet.settings = finalSettings;
      }

      let finalAnswers = current.answers;
      if (incoming.answers !== undefined) {
        finalAnswers = incoming.answers;
        toSet.answers = finalAnswers;
      }

      let finalApplications = current.applications;
      if (incoming.applications !== undefined) {
        finalApplications = incoming.applications;
        toSet.applications = finalApplications;
      }

      if (Object.keys(toSet).length > 0) {
        await callStorage("set", toSet);
      }

      return {
        profiles: finalProfiles,
        settings: finalSettings,
        answers: finalAnswers,
        applications: finalApplications
      };
    }

    // Merge mode
    const mergedPreferences = { ...current.settings, ...rawPayload.settings };
    const profileMap = new Map(current.profiles.map((p) => [p.id, p]));
    for (const prof of incoming.profiles || []) {
      if (profileMap.has(prof.id)) {
        profileMap.set(prof.id, prof);
      } else {
        const sameName = Array.from(profileMap.values()).find(
          (existing) =>
            existing.profileName.toLowerCase() === prof.profileName.toLowerCase()
        );
        if (sameName) {
          if (mergedPreferences.activeProfileId === prof.id) mergedPreferences.activeProfileId = sameName.id;
          profileMap.set(sameName.id, { ...prof, id: sameName.id });
        } else {
          profileMap.set(prof.id, prof);
        }
      }
    }
    const mergedProfiles = Array.from(profileMap.values());

    const answerMap = new Map(current.answers.map((a) => [a.id, a]));
    for (const ans of incoming.answers || []) {
      if (answerMap.has(ans.id)) {
        answerMap.set(ans.id, ans);
      } else {
        const sameQuestion = Array.from(answerMap.values()).find(
          (existing) => existing.question.toLowerCase() === ans.question.toLowerCase()
        );
        if (sameQuestion) {
          answerMap.set(sameQuestion.id, { ...ans, id: sameQuestion.id });
        } else {
          answerMap.set(ans.id, ans);
        }
      }
    }
    const mergedAnswers = Array.from(answerMap.values());

    const appMap = new Map(current.applications.map((a) => [a.id, a]));
    for (const app of incoming.applications || []) {
      if (appMap.has(app.id)) {
        appMap.set(app.id, app);
      } else {
        const duplicate = Array.from(appMap.values()).find(
          (existing) =>
            existing.url &&
            app.url &&
            existing.url === app.url &&
            existing.company.toLowerCase() === app.company.toLowerCase()
        );
        if (!duplicate) {
          appMap.set(app.id, app);
        }
      }
    }
    const mergedApplications = Array.from(appMap.values());

    const mergedSettings = normalizeSettings(
      mergedPreferences,
      mergedProfiles
    );

    const changes = {};
    if (incoming.profiles) changes.profiles = mergedProfiles;
    if (incoming.settings || incoming.profiles) changes.settings = mergedSettings;
    if (incoming.answers) changes.answers = mergedAnswers;
    if (incoming.applications) changes.applications = mergedApplications;
    await callStorage("set", changes);

    return {
      profiles: mergedProfiles,
      settings: mergedSettings,
      answers: mergedAnswers,
      applications: mergedApplications
    };
  }

  async function exportAllData() {
    const data = await getAllData();
    return {
      app: "Job & Internship Autofill",
      version: 1,
      exportedAt: new Date().toISOString(),
      profiles: data.profiles,
      settings: data.settings,
      answers: data.answers,
      applications: data.applications
    };
  }

  function escapeCsvCell(value) {
    let str = asString(value);
    if (/^[=+\-@\t\r]/.test(str)) {
      str = `'${str}`;
    }
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function exportApplicationsCsv(applications) {
    const header = ["Company", "Role", "Date", "Status", "URL", "Notes"];
    const rows = (Array.isArray(applications) ? applications : []).map((app) =>
      [
        app.company,
        app.role,
        app.date,
        app.status,
        app.url,
        app.notes
      ]
        .map(escapeCsvCell)
        .join(",")
    );
    return [header.join(","), ...rows].join("\r\n");
  }

  const aiDefaults = {
    enabled:false, model:"gemini-2.5-flash", includeDob:false,
    includeAddress:false, includePincode:false, includeNationality:false,
    includeAcademicScores:false, includeAltPhone:false, autoDraftOnFill:false,
    maxFieldsPerRequest:25, cacheTtlDays:7, dailyCap:200
  };

  function normalizeAiConfig(raw) {
    const config = { ...aiDefaults };
    for (const [key, fallback] of Object.entries(aiDefaults)) {
      const value = raw?.[key];
      if (typeof value !== typeof fallback) continue;
      if (typeof value === "number") {
        const max = {maxFieldsPerRequest:100, cacheTtlDays:365, dailyCap:200}[key];
        if (Number.isInteger(value) && value > 0) config[key] = Math.min(max,value);
      } else config[key] = typeof value === "string" ? value.trim() : value;
    }
    return config;
  }

  async function migrateAiConfig() {
    if(typeof document!=="undefined" && !globalThis.AutofillBackground) return;
    const {aiConfig, aiSecret} = await callStorage("get", ["aiConfig","aiSecret"]);
    if (!aiConfig || !Object.hasOwn(aiConfig,"apiKey")) return;
    const legacy = typeof aiConfig.apiKey === "string" ? aiConfig.apiKey.trim() : "";
    await callStorage("set", {aiConfig:normalizeAiConfig(aiConfig), aiSecret:aiSecret ?? legacy});
  }

  async function getAiPublicConfig() {
    return normalizeAiConfig((await callStorage("get","aiConfig")).aiConfig);
  }

  // Extension documents never receive the stored secret.
  async function getAiConfig() {
    if (typeof document!=="undefined" && !globalThis.AutofillBackground) return {...await getAiPublicConfig(),apiKey:await api.runtime.sendMessage({action:"BG_HAS_KEY"})};
    const {aiConfig, aiSecret} = await callStorage("get", ["aiConfig","aiSecret"]);
    return {...normalizeAiConfig(aiConfig), apiKey:aiSecret || ""};
  }

  async function saveAiConfig(patch) {
    const aiConfig = normalizeAiConfig({...await getAiPublicConfig(), ...patch});
    const update = {aiConfig};
    if (typeof patch.apiKey === "string") update.aiSecret = patch.apiKey.trim();
    await callStorage("set", update);
    if (update.aiSecret === "") await callStorage("remove","aiSecret");
    return aiConfig;
  }

  async function clearAiConfig() {
    await callStorage("remove", "aiSecret");
    await callStorage("remove", "aiConfig");
  }

  const exported = {
    migrateAiConfig: serialized(migrateAiConfig), getAiPublicConfig, getAiConfig,
    saveAiConfig: serialized(saveAiConfig), clearAiConfig: serialized(clearAiConfig),
    VALID_APP_STATUSES,
    todayLocal,
    generateId,
    createEmptyEducation,
    createEmptyExperience,
    createEmptyProject,
    createEmptyProfile,
    createDefaultSettings,
    createDefaultAnswers,
    normalizeProfile,
    normalizeSettings,
    normalizeAnswer,
    normalizeApplication,
    getAllData,
    initializeDefaults: serialized(initializeDefaults),
    getProfiles,
    saveProfiles: serialized(saveProfiles),
    getSettings,
    saveSettings: serialized(saveSettings),
    getActiveProfile,
    setActiveProfileId: serialized(setActiveProfileId),
    getAnswers,
    saveAnswers: serialized(saveAnswers),
    getApplications,
    saveApplications: serialized(saveApplications),
    addApplication: serialized(addApplication),
    updateApplicationById: serialized(updateApplicationById),
    deleteApplicationById: serialized(deleteApplicationById),
    isValidEmail,
    isValidPhone,
    isValidHttpUrl,
    validateProfile,
    validateImportPayload,
    importData: serialized(importData),
    exportAllData,
    exportApplicationsCsv
  };

  globalThis.AutofillStorage = exported;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
})();

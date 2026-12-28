const api = globalThis.browser ?? globalThis.chrome;
void api;

const LOG_PREFIX = "[Autofill]";

function applyTheme(theme) {
  const root = document.documentElement;
  if (theme === "light" || theme === "dark") {
    root.dataset.theme = theme;
  } else {
    delete root.dataset.theme;
  }
}

function downloadBlob(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function insertAtCursor(textarea, snippet) {
  const start = textarea.selectionStart ?? textarea.value.length;
  const end = textarea.selectionEnd ?? textarea.value.length;
  const before = textarea.value.slice(0, start);
  const after = textarea.value.slice(end);
  textarea.value = `${before}${snippet}${after}`;
  const pos = start + snippet.length;
  textarea.focus();
  textarea.setSelectionRange(pos, pos);
  textarea.dispatchEvent(new Event("input", { bubbles: true }));
}

document.addEventListener("DOMContentLoaded", async () => {
  const storage = globalThis.AutofillStorage;

  const saveIndicator = document.getElementById("saveIndicator");
  const tabBtns = Array.from(document.querySelectorAll(".tab-btn"));
  const tabPanels = Array.from(document.querySelectorAll(".tab-panel"));

  // Profile DOM refs
  const profileForm = document.getElementById("profileForm");
  const profilePicker = document.getElementById("profilePicker");
  const newProfileBtn = document.getElementById("newProfileBtn");
  const dupProfileBtn = document.getElementById("dupProfileBtn");
  const delProfileBtn = document.getElementById("delProfileBtn");
  const profileValidationBox = document.getElementById("profileValidationBox");
  const profName = document.getElementById("profName");
  const setActiveProfileChk = document.getElementById("setActiveProfileChk");

  const middleName=document.getElementById("middleName"), setAdd=document.getElementById("setAdd");
  const preferredName=document.getElementById("preferredName"), availableFrom=document.getElementById("availableFrom");
  const pFirstName = document.getElementById("pFirstName");
  const pLastName = document.getElementById("pLastName");
  const pFullName = document.getElementById("pFullName");
  const pEmail = document.getElementById("pEmail");
  const pPhone = document.getElementById("pPhone");
  const pAltPhone = document.getElementById("pAltPhone");
  const pDob = document.getElementById("pDob");
  const pGender = document.getElementById("pGender");
  const pNationality = document.getElementById("pNationality");
  const pAddress = document.getElementById("pAddress");
  const pCity = document.getElementById("pCity");
  const pState = document.getElementById("pState");
  const pCountry = document.getElementById("pCountry");
  const pPincode = document.getElementById("pPincode");
  const pTenth = document.getElementById("pTenth");
  const pTwelfth = document.getElementById("pTwelfth");

  const pLinkedin = document.getElementById("pLinkedin");
  const pGithub = document.getElementById("pGithub");
  const pPortfolio = document.getElementById("pPortfolio");
  const pLeetcode = document.getElementById("pLeetcode");
  const pTwitter = document.getElementById("pTwitter");
  const pResumeUrl = document.getElementById("pResumeUrl");

  const prefNotice = document.getElementById("prefNotice");
  const prefCurrentCtc = document.getElementById("prefCurrentCtc");
  const prefExpectedCtc = document.getElementById("prefExpectedCtc");
  const prefRelocate = document.getElementById("prefRelocate");
  const prefWorkAuth = document.getElementById("prefWorkAuth");
  const discoverySource = document.getElementById("discoverySource");
  const prefLocation = document.getElementById("prefLocation");

  const errEmail = document.getElementById("errEmail");
  const errPhone = document.getElementById("errPhone");
  const errAltPhone = document.getElementById("errAltPhone");
  const errLinkedin = document.getElementById("errLinkedin");
  const errGithub = document.getElementById("errGithub");
  const errPortfolio = document.getElementById("errPortfolio");
  const errLeetcode = document.getElementById("errLeetcode");
  const errTwitter = document.getElementById("errTwitter");
  const errResumeUrl = document.getElementById("errResumeUrl");

  const educationList = document.getElementById("educationList");
  const experienceList = document.getElementById("experienceList");
  const projectsList = document.getElementById("projectsList");
  const addEduBtn = document.getElementById("addEduBtn");
  const addExpBtn = document.getElementById("addExpBtn");
  const addProjBtn = document.getElementById("addProjBtn");

  const skillInput = document.getElementById("skillInput");
  const addSkillBtn = document.getElementById("addSkillBtn");
  const skillsChips = document.getElementById("skillsChips");

  // Answers DOM refs
  const answerSearch = document.getElementById("answerSearch");
  const addAnswerBtn = document.getElementById("addAnswerBtn");
  const answersList = document.getElementById("answersList");

  // Tracker DOM refs
  const trackerStats = document.getElementById("trackerStats");
  const trackerAddForm = document.getElementById("trackerAddForm");
  const tCompany = document.getElementById("tCompany");
  const tRole = document.getElementById("tRole");
  const tStatus = document.getElementById("tStatus");
  const tDate = document.getElementById("tDate");
  const tUrl = document.getElementById("tUrl");
  const tNotes = document.getElementById("tNotes");
  const trackerSearch = document.getElementById("trackerSearch");
  const trackerStatusFilter = document.getElementById("trackerStatusFilter");
  const trackerTableBody = document.getElementById("trackerTableBody");
  const trackerEmpty = document.getElementById("trackerEmpty");
  const exportCsvBtn = document.getElementById("exportCsvBtn");
  const sortBtns = Array.from(document.querySelectorAll(".sort-btn"));

  // Settings & Backup DOM refs
  const setAutoDetect = document.getElementById("setAutoDetect");
  const setHighlight = document.getElementById("setHighlight");
  const setOverwrite = document.getElementById("setOverwrite");
  const setDateFormat = document.getElementById("setDateFormat");
  const setTheme = document.getElementById("setTheme");
  const exportJsonBtn = document.getElementById("exportJsonBtn");
  const importFileInput = document.getElementById("importFileInput");
  const importPreviewBox = document.getElementById("importPreviewBox");
  const importPreviewText = document.getElementById("importPreviewText");
  const importMergeBtn = document.getElementById("importMergeBtn");
  const importReplaceBtn = document.getElementById("importReplaceBtn");
  const importStatusBox = document.getElementById("importStatusBox");

  let state = {
    profiles: [],
    settings: {},
    answers: [],
    applications: []
  };
  let editingProfileId = "";
  let profileSaveTimer = null;
  let answerSaveTimer = null;
  let profileWrite = Promise.resolve(true);
  let answerWrite = Promise.resolve(true);
  let settingsWrite = Promise.resolve(true);
  let trackerSort = { key: "date", dir: "desc" };
  let pendingImportRaw = null;

  function setSaveStatus(text, kind = "saved") {
    saveIndicator.textContent = text;
    saveIndicator.className = "save-indicator";
    if (kind === "saving") saveIndicator.classList.add("saving");
    if (kind === "error") saveIndicator.classList.add("error");
  }

  function switchTab(tabName) {
    for (const btn of tabBtns) {
      const active = btn.dataset.tab === tabName;
      btn.tabIndex=active?0:-1;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    }
    for (const panel of tabPanels) {
      panel.classList.toggle("active", panel.id === `tab-${tabName}`);
    }
  }

  tabBtns.forEach((btn,index) => {
    btn.addEventListener("keydown",event=>{
      const direction={ArrowLeft:-1,ArrowUp:-1,ArrowRight:1,ArrowDown:1}[event.key];
      if (!direction) return;
      event.preventDefault();
      const next=tabBtns[(index+direction+tabBtns.length)%tabBtns.length];
      next.click();
      next.focus();
    });
    btn.addEventListener("click", () => {
      switchTab(btn.dataset.tab);
      history.replaceState(null, "", `#${btn.dataset.tab}`);
    });
  });

  function getEditingProfile() {
    return (
      state.profiles.find((p) => p.id === editingProfileId) ||
      state.profiles[0] ||
      null
    );
  }

  function renderProfilePicker() {
    while (profilePicker.firstChild) profilePicker.removeChild(profilePicker.firstChild);
    for (const prof of state.profiles) {
      const opt = document.createElement("option");
      opt.value = prof.id;
      const isActive = prof.id === state.settings.activeProfileId;
      opt.textContent = isActive
        ? `${prof.profileName || "Untitled"} (Active)`
        : prof.profileName || "Untitled";
      if (prof.id === editingProfileId) opt.selected = true;
      profilePicker.appendChild(opt);
    }
    delProfileBtn.disabled = state.profiles.length <= 1;
  }

  function makeFieldNode(labelText, inputEl) {
    const wrap = document.createElement("div");
    wrap.className = "field";
    const lbl = document.createElement("label");
    lbl.textContent = labelText;
    inputEl.setAttribute("aria-label",labelText);
    wrap.append(lbl, inputEl);
    return wrap;
  }

  function renderEducationList(profile) {
    while (educationList.firstChild) educationList.removeChild(educationList.firstChild);
    if (!profile.education.length) {
      const p = document.createElement("p");
      p.className = "empty-msg";
      p.textContent = 'No education entries yet. Click "+ Add Education" to add one.';
      educationList.appendChild(p);
      return;
    }

    profile.education.forEach((edu, idx) => {
      const card = document.createElement("div");
      card.className = "repeat-item";

      const head = document.createElement("div");
      head.className = "repeat-item-head";
      const title = document.createElement("span");
      title.className = "repeat-item-title";
      title.textContent = `Education #${idx + 1}`;
      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "btn btn-danger-outline btn-sm";
      removeBtn.textContent = "Remove";
      removeBtn.addEventListener("click", () => {
        profile.education.splice(idx, 1);
        renderEducationList(profile);
        scheduleProfileSave();
      });
      head.append(title, removeBtn);

      const grid = document.createElement("div");
      grid.className = "grid-3";

      const specs = [
        ["College / University", "college", "text", "e.g. IIT Bombay"],
        ["Degree", "degree", "text", "e.g. B.Tech"],
        ["Branch / Major", "branch", "text", "e.g. Computer Science"],
        ["CGPA", "cgpa", "text", "e.g. 8.9"],
        ["Percentage", "percentage", "text", "e.g. 89%"],
        ["Start Year", "startYear", "text", "e.g. 2022"],
        ["Graduation Year", "gradYear", "text", "2026 or 2026-06"]
      ];

      for (const [label, key, type, ph] of specs) {
        const inp = document.createElement("input");
        inp.type = type;
        inp.className = "input";
        inp.placeholder = ph;
        inp.value = edu[key] || "";
        inp.addEventListener("input", () => {
          edu[key] = inp.value;
          scheduleProfileSave();
        });
        grid.appendChild(makeFieldNode(label, inp));
      }

      card.append(head, grid);
      educationList.appendChild(card);
    });
  }

  function renderExperienceList(profile) {
    while (experienceList.firstChild) experienceList.removeChild(experienceList.firstChild);
    if (!profile.experience.length) {
      const p = document.createElement("p");
      p.className = "empty-msg";
      p.textContent = 'No experience entries yet. Click "+ Add Experience" to add one.';
      experienceList.appendChild(p);
      return;
    }

    profile.experience.forEach((exp, idx) => {
      const card = document.createElement("div");
      card.className = "repeat-item";

      const head = document.createElement("div");
      head.className = "repeat-item-head";
      const title = document.createElement("span");
      title.className = "repeat-item-title";
      title.textContent = `Experience #${idx + 1}`;
      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "btn btn-danger-outline btn-sm";
      removeBtn.textContent = "Remove";
      removeBtn.addEventListener("click", () => {
        profile.experience.splice(idx, 1);
        renderExperienceList(profile);
        scheduleProfileSave();
      });
      head.append(title, removeBtn);

      const grid = document.createElement("div");
      grid.className = "grid-2";

      const companyInp = document.createElement("input");
      companyInp.type = "text";
      companyInp.className = "input";
      companyInp.placeholder = "e.g. Acme Labs";
      companyInp.value = exp.company || "";
      companyInp.addEventListener("input", () => {
        exp.company = companyInp.value;
        scheduleProfileSave();
      });

      const roleInp = document.createElement("input");
      roleInp.type = "text";
      roleInp.className = "input";
      roleInp.placeholder = "e.g. Software Engineer Intern";
      roleInp.value = exp.role || "";
      roleInp.addEventListener("input", () => {
        exp.role = roleInp.value;
        scheduleProfileSave();
      });

      const startInp = document.createElement("input");
      startInp.type = "date";
      startInp.className = "input";
      startInp.value = exp.startDate || "";
      startInp.addEventListener("input", () => {
        exp.startDate = startInp.value;
        scheduleProfileSave();
      });

      const endInp = document.createElement("input");
      endInp.type = "date";
      endInp.className = "input";
      endInp.value = exp.endDate || "";
      endInp.disabled = Boolean(exp.current);
      endInp.addEventListener("input", () => {
        exp.endDate = endInp.value;
        scheduleProfileSave();
      });

      grid.append(
        makeFieldNode("Company / Employer", companyInp),
        makeFieldNode("Role / Title", roleInp),
        makeFieldNode("Start Date", startInp),
        makeFieldNode("End Date", endInp)
      );

      const currentWrap = document.createElement("div");
      currentWrap.className = "mt-8";
      const curLabel = document.createElement("label");
      curLabel.className = "checkbox-label";
      const curChk = document.createElement("input");
      curChk.type = "checkbox";
      curChk.checked = Boolean(exp.current);
      curChk.addEventListener("change", () => {
        exp.current = curChk.checked;
        endInp.disabled = curChk.checked;
        if (curChk.checked) {
          exp.endDate = "";
          endInp.value = "";
        }
        scheduleProfileSave();
      });
      const curSpan = document.createElement("span");
      curSpan.textContent = "I currently work here";
      curLabel.append(curChk, curSpan);
      currentWrap.appendChild(curLabel);

      const descArea = document.createElement("textarea");
      descArea.className = "input";
      descArea.placeholder = "Key contributions, metrics, and tech used…";
      descArea.value = exp.description || "";
      descArea.addEventListener("input", () => {
        exp.description = descArea.value;
        scheduleProfileSave();
      });
      const descWrap = makeFieldNode("Description", descArea);
      descWrap.classList.add("mt-8");

      card.append(head, grid, currentWrap, descWrap);
      experienceList.appendChild(card);
    });
  }

  function renderProjectsList(profile) {
    while (projectsList.firstChild) projectsList.removeChild(projectsList.firstChild);
    if (!profile.projects.length) {
      const p = document.createElement("p");
      p.className = "empty-msg";
      p.textContent = 'No projects yet. Click "+ Add Project" to add one.';
      projectsList.appendChild(p);
      return;
    }

    profile.projects.forEach((proj, idx) => {
      const card = document.createElement("div");
      card.className = "repeat-item";

      const head = document.createElement("div");
      head.className = "repeat-item-head";
      const title = document.createElement("span");
      title.className = "repeat-item-title";
      title.textContent = `Project #${idx + 1}`;
      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "btn btn-danger-outline btn-sm";
      removeBtn.textContent = "Remove";
      removeBtn.addEventListener("click", () => {
        profile.projects.splice(idx, 1);
        renderProjectsList(profile);
        scheduleProfileSave();
      });
      head.append(title, removeBtn);

      const grid = document.createElement("div");
      grid.className = "grid-3";

      const titleInp = document.createElement("input");
      titleInp.type = "text";
      titleInp.className = "input";
      titleInp.placeholder = "e.g. Distributed Task Queue";
      titleInp.value = proj.title || "";
      titleInp.addEventListener("input", () => {
        proj.title = titleInp.value;
        scheduleProfileSave();
      });

      const linkInp = document.createElement("input");
      linkInp.type = "url";
      linkInp.className = "input proj-link-input";
      linkInp.placeholder = "https://github.com/...";
      linkInp.value = proj.link || "";

      const linkErr = document.createElement("span");
      linkErr.className = "field-error";

      linkInp.addEventListener("input", () => {
        proj.link = linkInp.value;
        const ok = storage.isValidHttpUrl(proj.link);
        linkInp.classList.toggle("invalid", !ok);
        linkErr.textContent = ok ? "" : "Must start with http:// or https://";
        scheduleProfileSave();
      });

      const linkField = makeFieldNode("Project / Demo Link", linkInp);
      linkField.appendChild(linkErr);

      const stackInp = document.createElement("input");
      stackInp.type = "text";
      stackInp.className = "input";
      stackInp.placeholder = "e.g. Go, Redis, Docker";
      stackInp.value = proj.techStack || "";
      stackInp.addEventListener("input", () => {
        proj.techStack = stackInp.value;
        scheduleProfileSave();
      });

      grid.append(
        makeFieldNode("Project Title", titleInp),
        linkField,
        makeFieldNode("Tech Stack", stackInp)
      );

      const descArea = document.createElement("textarea");
      descArea.className = "input";
      descArea.placeholder = "Short summary of what you built and the impact…";
      descArea.value = proj.description || "";
      descArea.addEventListener("input", () => {
        proj.description = descArea.value;
        scheduleProfileSave();
      });
      const descWrap = makeFieldNode("Description", descArea);
      descWrap.classList.add("mt-8");

      card.append(head, grid, descWrap);
      projectsList.appendChild(card);
    });
  }

  function renderSkillsChips(profile) {
    while (skillsChips.firstChild) skillsChips.removeChild(skillsChips.firstChild);
    profile.skills.forEach((skill, idx) => {
      const chip = document.createElement("span");
      chip.className = "chip";
      const text = document.createElement("span");
      text.textContent = skill;
      const del = document.createElement("button");
      del.type = "button";
      del.className = "chip-remove";
      del.textContent = "×";
      del.setAttribute("aria-label", `Remove ${skill}`);
      del.addEventListener("click", () => {
        profile.skills.splice(idx, 1);
        renderSkillsChips(profile);
        scheduleProfileSave();
      });
      chip.append(text, del);
      skillsChips.appendChild(chip);
    });
  }

  function validateInlineFields(profile) {
    const checks = [
      [pEmail, errEmail, storage.isValidEmail(profile.personal.email), "Invalid email address."],
      [pPhone, errPhone, storage.isValidPhone(profile.personal.phone), "Enter 7–15 digits."],
      [pAltPhone, errAltPhone, storage.isValidPhone(profile.personal.altPhone), "Enter 7–15 digits."],
      [pLinkedin, errLinkedin, storage.isValidHttpUrl(profile.links.linkedin), "Must start with http(s)://"],
      [pGithub, errGithub, storage.isValidHttpUrl(profile.links.github), "Must start with http(s)://"],
      [pPortfolio, errPortfolio, storage.isValidHttpUrl(profile.links.portfolio), "Must start with http(s)://"],
      [pLeetcode, errLeetcode, storage.isValidHttpUrl(profile.links.leetcode), "Must start with http(s)://"],
      [pTwitter, errTwitter, storage.isValidHttpUrl(profile.links.twitter), "Must start with http(s)://"],
      [pResumeUrl, errResumeUrl, storage.isValidHttpUrl(profile.links.resumeUrl), "Must start with http(s)://"]
    ];

    for (const [input, errNode, ok, msg] of checks) {
      input.setAttribute("aria-invalid",String(!ok));
      input.setAttribute("aria-describedby",errNode.id);
      input.classList.toggle("invalid", !ok);
      errNode.textContent = ok ? "" : msg;
    }

    const res = storage.validateProfile(profile);
    if (!res.valid) {
      profileValidationBox.textContent = res.errors.join(" ");
      profileValidationBox.classList.remove("hidden");
    } else {
      profileValidationBox.classList.add("hidden");
    }
    return res.valid;
  }

  const originalChoices = new WeakMap();
  const otherFor = select => document.getElementById(select.id + "Other");

  function setChoiceValue(selectEl, otherInputEl, value) {
    const saved = value || "";
    const match = Array.from(selectEl.options).find(o =>
      o.value !== "Other" && o.value.toLowerCase() === saved.trim().toLowerCase()
    );
    selectEl.value = match ? match.value : "Other";
    otherInputEl.value = match ? "" : saved;
    otherInputEl.hidden = Boolean(match);
    originalChoices.set(selectEl, saved);
  }

  function choiceValue(select) {
    if (originalChoices.has(select)) return originalChoices.get(select);
    if (select.value !== "Other") return select.value;
    const custom = otherFor(select).value;
    return /^other$/i.test(custom.trim()) ? "" : custom;
  }

  for (const select of [pGender, pCountry, prefNotice, prefWorkAuth, discoverySource]) {
    const other = otherFor(select);
    const update = () => {
      originalChoices.delete(select);
      other.hidden = select.value !== "Other";
      scheduleProfileSave();
    };
    for (const control of [select, other]) {
      control.addEventListener("input", update);
      control.addEventListener("change", update);
    }
  }

  function renderProfileForm() {
    const profile = getEditingProfile();
    if (!profile) return;
    editingProfileId = profile.id;
    renderProfilePicker();

    profName.value = profile.profileName || "";
    setActiveProfileChk.checked = profile.id === state.settings.activeProfileId;

    middleName.value=profile.personal.middleName;
    preferredName.value=profile.personal.preferredName;
    availableFrom.value=profile.preferences.availableFrom;
    pFirstName.value = profile.personal.firstName || "";
    pLastName.value = profile.personal.lastName || "";
    pFullName.value = profile.personal.fullName || "";
    pEmail.value = profile.personal.email || "";
    pPhone.value = profile.personal.phone || "";
    pAltPhone.value = profile.personal.altPhone || "";
    pDob.value = profile.personal.dob || "";
    setChoiceValue(pGender, otherFor(pGender), profile.personal.gender);
    pNationality.value = profile.personal.nationality || "";
    pAddress.value = profile.personal.address || "";
    pCity.value = profile.personal.city || "";
    pState.value = profile.personal.state || "";
    setChoiceValue(pCountry, otherFor(pCountry), profile.personal.country);
    pPincode.value = profile.personal.pincode || "";

    pTenth.value = profile.tenthPercentage || "";
    pTwelfth.value = profile.twelfthPercentage || "";

    pLinkedin.value = profile.links.linkedin || "";
    pGithub.value = profile.links.github || "";
    pPortfolio.value = profile.links.portfolio || "";
    pLeetcode.value = profile.links.leetcode || "";
    pTwitter.value = profile.links.twitter || "";
    pResumeUrl.value = profile.links.resumeUrl || "";

    setChoiceValue(prefNotice, otherFor(prefNotice), profile.preferences.noticePeriod);
    prefCurrentCtc.value = profile.preferences.currentCTC || "";
    prefExpectedCtc.value = profile.preferences.expectedCTC || "";
    prefRelocate.value = profile.preferences.willingToRelocate || "";
    setChoiceValue(prefWorkAuth, otherFor(prefWorkAuth), profile.preferences.workAuthorization);
    setChoiceValue(discoverySource, otherFor(discoverySource), profile.preferences.discoverySource);
    prefLocation.value = profile.preferences.preferredLocation || "";

    renderEducationList(profile);
    renderExperienceList(profile);
    renderProjectsList(profile);
    renderSkillsChips(profile);
    validateInlineFields(profile);
  }

  function syncScalarInputsToProfile() {
    const profile = getEditingProfile();
    if (!profile) return null;

    // Keep a generated full name in sync without changing a custom one.
    const joinedName = (first, middle, last) => [first.trim(), middle.trim(), last.trim()].filter(Boolean).join(" ");
    const previousName = joinedName(profile.personal.firstName, profile.personal.middleName, profile.personal.lastName);
    if (pFullName.value === previousName && document.activeElement !== pFullName) {
      pFullName.value = joinedName(pFirstName.value, middleName.value, pLastName.value);
    }
    profile.profileName = profName.value;
    profile.personal.middleName=middleName.value;
    profile.personal.preferredName=preferredName.value;
    profile.preferences.availableFrom=availableFrom.value;
    profile.personal.firstName = pFirstName.value;
    profile.personal.lastName = pLastName.value;
    profile.personal.fullName = pFullName.value;
    profile.personal.email = pEmail.value;
    profile.personal.phone = pPhone.value;
    profile.personal.altPhone = pAltPhone.value;
    profile.personal.dob = pDob.value;
    profile.personal.gender = choiceValue(pGender);
    profile.personal.nationality = pNationality.value;
    profile.personal.address = pAddress.value;
    profile.personal.city = pCity.value;
    profile.personal.state = pState.value;
    profile.personal.country = choiceValue(pCountry);
    profile.personal.pincode = pPincode.value;

    profile.tenthPercentage = pTenth.value;
    profile.twelfthPercentage = pTwelfth.value;

    profile.links.linkedin = pLinkedin.value;
    profile.links.github = pGithub.value;
    profile.links.portfolio = pPortfolio.value;
    profile.links.leetcode = pLeetcode.value;
    profile.links.twitter = pTwitter.value;
    profile.links.resumeUrl = pResumeUrl.value;

    profile.preferences.noticePeriod = choiceValue(prefNotice);
    profile.preferences.currentCTC = prefCurrentCtc.value;
    profile.preferences.expectedCTC = prefExpectedCtc.value;
    profile.preferences.willingToRelocate = prefRelocate.value;
    profile.preferences.workAuthorization = choiceValue(prefWorkAuth);
    profile.preferences.discoverySource = choiceValue(discoverySource);
    profile.preferences.preferredLocation = prefLocation.value;

    return profile;
  }

  async function persistProfilesNow() {
    // The input handler already updated its profile. The picker may have changed since.
    const profile = getEditingProfile();
    if (!profile) return;
    const valid = validateInlineFields(profile);
    try {
      // Keep live objects referenced by the repeatable field handlers.
      await storage.saveProfiles(state.profiles);
      renderProfilePicker();
      setSaveStatus(
        valid ? "Saved ✓" : "Saved (with warnings)",
        valid ? "saved" : "saving"
      );
    } catch (err) {
      console.warn(LOG_PREFIX, "Profile auto-save failed:", err);
      setSaveStatus("Save failed", "error");
      return false;
    }
    return true;
  }

  function scheduleProfileSave() {
    const profile = syncScalarInputsToProfile();
    if (!profile) return;

    validateInlineFields(profile);
    setSaveStatus("Saving…", "saving");
    if (profileSaveTimer) clearTimeout(profileSaveTimer);
    profileSaveTimer = setTimeout(() => {
      profileSaveTimer = null;
      profileWrite = persistProfilesNow();
    }, 350);
  }

  // Bind scalar inputs for auto-save
  [
    profName, middleName, preferredName, availableFrom, pFirstName, pLastName, pFullName, pEmail, pPhone, pAltPhone,
    pDob, pNationality, pAddress, pCity, pState, pPincode,
    pTenth, pTwelfth, pLinkedin, pGithub, pPortfolio, pLeetcode, pTwitter,
    pResumeUrl, prefCurrentCtc, prefExpectedCtc, prefRelocate, prefLocation
  ].forEach((el) => {
    el.addEventListener("input", scheduleProfileSave);
    el.addEventListener("change", scheduleProfileSave);
  });

  setActiveProfileChk.addEventListener("change", async () => {
    const profile = getEditingProfile();
    if (!profile) return;
    const target = setActiveProfileChk.checked ? profile : state.profiles.find(p => p.id !== profile.id);
    if (!target) {
      setActiveProfileChk.checked = true;
      return;
    }
    setActiveProfileChk.disabled = true;
    try {
      state.settings = await storage.setActiveProfileId(target.id);
      renderProfilePicker();
      setSaveStatus("Saved ✓", "saved");
    } catch {
      setSaveStatus("Could not change active profile", "error");
    } finally {
      setActiveProfileChk.checked = editingProfileId === state.settings.activeProfileId;
      setActiveProfileChk.disabled = false;
    }
  });

  profilePicker.addEventListener("change", () => {
    editingProfileId = profilePicker.value;
    renderProfileForm();
  });

  async function changeProfiles(profiles, selectedId) {
    // Keep both the editor and its selection intact if the storage write fails.
    profileForm.inert = true;
    for (const control of [profilePicker,newProfileBtn,dupProfileBtn,delProfileBtn]) control.disabled = true;
    try {
      if (!await flushPendingSaves()) return;
      const res = await storage.saveProfiles(profiles);
      state.profiles = res.profiles;
      state.settings = res.settings;
      editingProfileId = selectedId;
      renderProfileForm();
      setSaveStatus("Saved ✓", "saved");
    } catch {
      setSaveStatus("Could not update profiles", "error");
    } finally {
      profileForm.inert = false;
      for (const control of [profilePicker,newProfileBtn,dupProfileBtn]) control.disabled = false;
      delProfileBtn.disabled = state.profiles.length <= 1;
    }
  }

  newProfileBtn.addEventListener("click", () => {
    const created = storage.createEmptyProfile(`Profile ${state.profiles.length + 1}`);
    return changeProfiles([...state.profiles,created], created.id);
  });

  dupProfileBtn.addEventListener("click", async () => {
    const src = getEditingProfile();
    if (!src) return;
    const copy = storage.normalizeProfile({
      ...JSON.parse(JSON.stringify(src)),
      id: storage.generateId("prof"),
      profileName: `${src.profileName} (Copy)`
    });
    return changeProfiles([...state.profiles,copy], copy.id);
  });

  delProfileBtn.addEventListener("click", async () => {
    if (state.profiles.length <= 1) return;
    const idx = state.profiles.findIndex((p) => p.id === editingProfileId);
    if (idx === -1) return;
    if (!window.confirm("Delete this profile and all its saved details?")) return;
    const remaining = state.profiles.filter((_, i) => i !== idx);
    return changeProfiles(remaining, remaining[0].id);
  });

  addEduBtn.addEventListener("click", () => {
    const profile = getEditingProfile();
    if (!profile) return;
    profile.education.push(storage.createEmptyEducation());
    renderEducationList(profile);
    scheduleProfileSave();
  });

  addExpBtn.addEventListener("click", () => {
    const profile = getEditingProfile();
    if (!profile) return;
    profile.experience.push(storage.createEmptyExperience());
    renderExperienceList(profile);
    scheduleProfileSave();
  });

  addProjBtn.addEventListener("click", () => {
    const profile = getEditingProfile();
    if (!profile) return;
    profile.projects.push(storage.createEmptyProject());
    renderProjectsList(profile);
    scheduleProfileSave();
  });

  function addSkillsFromInput() {
    const profile = getEditingProfile();
    if (!profile) return;
    const tokens = skillInput.value
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (tokens.length === 0) return;

    const existingLower = new Set(profile.skills.map((s) => s.toLowerCase()));
    for (const tok of tokens) {
      if (!existingLower.has(tok.toLowerCase())) {
        profile.skills.push(tok);
        existingLower.add(tok.toLowerCase());
      }
    }
    skillInput.value = "";
    renderSkillsChips(profile);
    scheduleProfileSave();
  }

  addSkillBtn.addEventListener("click", addSkillsFromInput);
  skillInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      addSkillsFromInput();
    }
  });

  // --- Saved Answers ---

  async function persistAnswersNow() {
    try {
      // Preserve the objects captured by the focused answer inputs.
      await storage.saveAnswers(state.answers);
      setSaveStatus("Saved ✓", "saved");
    } catch (err) {
      console.warn(LOG_PREFIX, "Answers save failed:", err);
      setSaveStatus("Save failed", "error");
      return false;
    }
    return true;
  }

  function scheduleAnswersSave() {
    setSaveStatus("Saving…", "saving");
    if (answerSaveTimer) clearTimeout(answerSaveTimer);
    answerSaveTimer = setTimeout(() => {
      answerSaveTimer = null;
      answerWrite = persistAnswersNow();
    }, 350);
  }

  function flushPendingSaves() {
    if (profileSaveTimer) {
      clearTimeout(profileSaveTimer);
      profileSaveTimer = null;
      profileWrite = persistProfilesNow();
    }
    if (answerSaveTimer) {
      clearTimeout(answerSaveTimer);
      answerSaveTimer = null;
      answerWrite = persistAnswersNow();
    }
    return Promise.all([profileWrite, answerWrite, settingsWrite]).then(results => results.every(Boolean));
  }

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      flushPendingSaves();
    }
  });
  window.addEventListener("pagehide", flushPendingSaves);

  function renderAnswers() {
    while (answersList.firstChild) answersList.removeChild(answersList.firstChild);
    const query = answerSearch.value.trim().toLowerCase();
    const filtered = state.answers.filter(
      (a) =>
        !query ||
        a.question.toLowerCase().includes(query) ||
        a.answer.toLowerCase().includes(query)
    );

    if (filtered.length === 0) {
      const empty = document.createElement("p");
      empty.className = "empty-msg";
      empty.textContent = "No saved answers match your search.";
      answersList.appendChild(empty);
      return;
    }

    for (const item of filtered) {
      const card = document.createElement("div");
      card.className = "answer-card";

      const qInput = document.createElement("input");
      qInput.setAttribute("aria-label","Saved question");
      qInput.type = "text";
      qInput.className = "input";
      qInput.placeholder = "Question prompt (e.g. Why do you want to join {company}?)";
      qInput.value = item.question;
      qInput.addEventListener("input", () => {
        item.question = qInput.value;
        scheduleAnswersSave();
      });

      const aArea = document.createElement("textarea");
      aArea.setAttribute("aria-label","Reusable answer");
      aArea.className = "input";
      aArea.rows = 4;
      aArea.placeholder = "Write your reusable answer template…";
      aArea.value = item.answer;
      aArea.addEventListener("input", () => {
        item.answer = aArea.value;
        scheduleAnswersSave();
      });

      const foot = document.createElement("div");
      foot.className = "answer-card-foot";

      const phGroup = document.createElement("div");
      phGroup.className = "placeholder-btns";

      const insCompany = document.createElement("button");
      insCompany.type = "button";
      insCompany.className = "btn btn-secondary btn-sm";
      insCompany.textContent = "+ {company}";
      insCompany.addEventListener("click", () => insertAtCursor(aArea, "{company}"));

      const insRole = document.createElement("button");
      insRole.type = "button";
      insRole.className = "btn btn-secondary btn-sm";
      insRole.textContent = "+ {role}";
      insRole.addEventListener("click", () => insertAtCursor(aArea, "{role}"));

      phGroup.append(insCompany, insRole);

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-danger-outline btn-sm";
      delBtn.textContent = "Delete";
      delBtn.addEventListener("click", async () => {
        if (!window.confirm("Delete this saved answer?")) return;
        try {
          if (!await flushPendingSaves()) return;
          state.answers = await storage.saveAnswers(state.answers.filter(a => a.id !== item.id));
          renderAnswers();
          setSaveStatus("Saved ✓", "saved");
        } catch {
          setSaveStatus("Could not delete saved answer", "error");
        }
      });

      foot.append(phGroup, delBtn);
      card.append(
        makeFieldNode("Question / Label", qInput),
        makeFieldNode("Answer Template", aArea),
        foot
      );
      answersList.appendChild(card);
    }
  }

  addAnswerBtn.addEventListener("click", () => {
    const newItem = {
      id: storage.generateId("ans"),
      question: "New question",
      answer: ""
    };
    state.answers.unshift(newItem);
    scheduleAnswersSave();
    answerSearch.value = "";
    renderAnswers();
    const firstInput = answersList.querySelector("input");
    if (firstInput) firstInput.focus();
  });

  answerSearch.addEventListener("input", renderAnswers);

  // --- Application Tracker ---

  function renderTracker() {
    const counts = { Total: state.applications.length, Applied: 0, Interview: 0, Offer: 0, Rejected: 0 };
    for (const app of state.applications) {
      if (app.status in counts) counts[app.status] += 1;
    }

    while (trackerStats.firstChild) trackerStats.removeChild(trackerStats.firstChild);
    for (const [label, num] of Object.entries(counts)) {
      const box = document.createElement("div");
      box.className = "stat-box";
      const n = document.createElement("div");
      n.className = "stat-num";
      n.textContent = String(num);
      const l = document.createElement("div");
      l.className = "stat-lbl";
      l.textContent = label;
      box.append(n, l);
      trackerStats.appendChild(box);
    }

    const q = trackerSearch.value.trim().toLowerCase();
    const statusFilter = trackerStatusFilter.value;

    const filtered = state.applications.filter((app) => {
      if (statusFilter !== "ALL" && app.status !== statusFilter) return false;
      if (!q) return true;
      return (
        app.company.toLowerCase().includes(q) ||
        app.role.toLowerCase().includes(q) ||
        app.notes.toLowerCase().includes(q)
      );
    });

    filtered.sort((a, b) => {
      const av = (a[trackerSort.key] || "").toLowerCase();
      const bv = (b[trackerSort.key] || "").toLowerCase();
      if (av === bv) return 0;
      const cmp = av < bv ? -1 : 1;
      return trackerSort.dir === "asc" ? cmp : -cmp;
    });

    while (trackerTableBody.firstChild) {
      trackerTableBody.removeChild(trackerTableBody.firstChild);
    }

    trackerEmpty.classList.toggle("hidden", filtered.length > 0);

    for (const app of filtered) {
      const tr = document.createElement("tr");

      const tdCompany = document.createElement("td");
      tdCompany.textContent = app.company || "—";

      const tdRole = document.createElement("td");
      tdRole.textContent = app.role || "—";

      const tdDate = document.createElement("td");
      tdDate.textContent = app.date || "—";

      const tdStatus = document.createElement("td");
      const statusSel = document.createElement("select");
      statusSel.setAttribute("aria-label","Application status");
      statusSel.className = "input";
      statusSel.setAttribute("aria-label", `Status for ${app.company}`);
      for (const st of storage.VALID_APP_STATUSES) {
        const opt = document.createElement("option");
        opt.value = st;
        opt.textContent = st;
        if (st === app.status) opt.selected = true;
        statusSel.appendChild(opt);
      }
      statusSel.addEventListener("change", async () => {
        try {
          state.applications = await storage.updateApplicationById(app.id, {status: statusSel.value});
          renderTracker();
          setSaveStatus("Saved ✓", "saved");
        } catch {
          statusSel.value = app.status;
          setSaveStatus("Could not update application", "error");
        }
      });
      tdStatus.appendChild(statusSel);

      const tdNotes = document.createElement("td");
      tdNotes.textContent = app.notes || "—";

      const tdLink = document.createElement("td");
      if (app.url && storage.isValidHttpUrl(app.url)) {
        const a = document.createElement("a");
        a.href = app.url;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.textContent = "Open";
        tdLink.appendChild(a);
      } else {
        tdLink.textContent = "—";
      }

      const tdActions = document.createElement("td");
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-danger-outline btn-sm";
      delBtn.textContent = "Delete";
      delBtn.addEventListener("click", async () => {
        if (!window.confirm("Delete this application from the tracker?")) return;
        try {
          state.applications = await storage.deleteApplicationById(app.id);
          renderTracker();
          setSaveStatus("Saved ✓", "saved");
        } catch {
          setSaveStatus("Could not delete application", "error");
        }
      });
      tdActions.appendChild(delBtn);

      tr.append(tdCompany, tdRole, tdDate, tdStatus, tdNotes, tdLink, tdActions);
      trackerTableBody.appendChild(tr);
    }
  }

  tDate.value = storage.todayLocal();

  trackerAddForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (trackerAddForm.dataset.saving) return;
    trackerAddForm.dataset.saving = "true";
    try {
      const added = await storage.addApplication({
        company: tCompany.value,
        role: tRole.value,
        status: tStatus.value,
        date: tDate.value,
        url: tUrl.value,
        notes: tNotes.value
      });
      if (!state.applications.some(app => app.id === added.id)) state.applications.unshift(added);
      trackerAddForm.reset();
      tDate.value = storage.todayLocal();
      renderTracker();
      setSaveStatus("Saved ✓", "saved");
    } catch (err) {
      setSaveStatus("Could not log application", "error");
    } finally {
      delete trackerAddForm.dataset.saving;
    }
  });

  trackerSearch.addEventListener("input", renderTracker);
  trackerStatusFilter.addEventListener("change", renderTracker);

  sortBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.sort;
      if (trackerSort.key === key) {
        trackerSort.dir = trackerSort.dir === "asc" ? "desc" : "asc";
      } else {
        trackerSort = { key, dir: "asc" };
      }
      renderTracker();
    });
  });

  exportCsvBtn.addEventListener("click", () => {
    const csv = storage.exportApplicationsCsv(state.applications);
    const today = storage.todayLocal();
    downloadBlob(csv, `applications-${today}.csv`, "text/csv;charset=utf-8");
  });

  // --- Settings & Backup ---

  function renderSettings() {
    setAutoDetect.checked = Boolean(state.settings.autoDetectForms);
    setHighlight.checked = Boolean(state.settings.highlightFields);
    setAdd.checked=state.settings.addAnother;
    setOverwrite.checked = Boolean(state.settings.overwriteExisting);
    setDateFormat.value = state.settings.dateFormat || "YYYY-MM-DD";
    setTheme.value = state.settings.theme || "system";
    applyTheme(state.settings.theme);
  }

  async function saveSettingsFromUi() {
    setSaveStatus("Saving…", "saving");
    try {
      state.settings = await storage.saveSettings({
        autoDetectForms: setAutoDetect.checked,
        highlightFields: setHighlight.checked,
        addAnother:setAdd.checked, overwriteExisting: setOverwrite.checked,
        dateFormat: setDateFormat.value,
        theme: setTheme.value
      });
      applyTheme(state.settings.theme);
      setSaveStatus("Saved ✓", "saved");
    } catch (err) {
      renderSettings();
      setSaveStatus("Settings save failed", "error");
      return false;
    }
    return true;
  }

  [setAdd, setAutoDetect, setHighlight, setOverwrite, setDateFormat, setTheme].forEach(
    (el) => el.addEventListener("change", () => {
      settingsWrite = saveSettingsFromUi();
      return settingsWrite;
    })
  );

  exportJsonBtn.addEventListener("click", async () => {
    try {
      if (!await flushPendingSaves()) throw new Error("Pending changes could not be saved.");
      const payload = await storage.exportAllData();
      const today = storage.todayLocal();
      downloadBlob(
        JSON.stringify(payload, null, 2),
        `autofill-backup-${today}.json`,
        "application/json"
      );
    } catch (err) {
      showImportStatus("Export failed: " + err.message, true);
    }
  });

  function showImportStatus(msg, isError = false) {
    importStatusBox.textContent = msg;
    importStatusBox.className = `alert ${isError ? "alert-error" : "alert-success"}`;
    importStatusBox.classList.remove("hidden");
  }

  importFileInput.addEventListener("change", async () => {
    pendingImportRaw = null;
    importPreviewBox.classList.add("hidden");
    importStatusBox.classList.add("hidden");

    const file = importFileInput.files?.[0];
    if (!file) return;

    try {
      if(file.size>5*1024*1024) return showImportStatus("Backup exceeds 5 MB.",true);
      const text = await file.text();
      if (file !== importFileInput.files?.[0]) return;
      const parsed = JSON.parse(text);
      const check = storage.validateImportPayload(parsed);
      if (!check.valid) {
        showImportStatus(`Validation failed: ${check.errors.join(" ")}`, true);
        return;
      }
      pendingImportRaw = parsed;
      const norm = check.normalized;
      const previewParts = [];
      if (norm.profiles !== undefined) previewParts.push(`${norm.profiles.length} profile(s)`);
      if (norm.answers !== undefined) previewParts.push(`${norm.answers.length} saved answer(s)`);
      if (norm.applications !== undefined) previewParts.push(`${norm.applications.length} application(s)`);
      if (norm.settings !== undefined) previewParts.push("settings");
      importPreviewText.textContent = `Ready to import: ${previewParts.join(", ")}.`;
      importPreviewBox.classList.remove("hidden");
    } catch (err) {
      showImportStatus(`Invalid JSON file: ${err?.message || err}`, true);
    }
  });

  async function executeImport(mode) {
    if (!pendingImportRaw) return;
    if (mode === "replace") {
      const targetSections = ["profiles", "settings", "answers", "applications"].filter(
        (key) => pendingImportRaw[key] !== undefined
      );
      if (
        pendingImportRaw.profiles !== undefined &&
        pendingImportRaw.settings === undefined &&
        !targetSections.includes("settings")
      ) {
        targetSections.push("active profile setting");
      }
      const confirmed = window.confirm(
        `Replace mode will overwrite your existing ${targetSections.join(", ")}. Sections not in this file will remain untouched. Continue?`
      );
      if (!confirmed) return;
    }
    try {
      const payload = pendingImportRaw;
      if (!await flushPendingSaves()) throw new Error("Pending changes could not be saved.");
      const result = await storage.importData(payload, mode);
      state = result;
      editingProfileId = state.settings.activeProfileId || state.profiles[0]?.id || "";
      renderProfileForm();
      renderAnswers();
      renderTracker();
      renderSettings();
      importPreviewBox.classList.add("hidden");
      importFileInput.value = "";
      pendingImportRaw = null;
      showImportStatus(`Successfully imported data (${mode} mode).`, false);
    } catch (err) {
      showImportStatus(`Import failed: ${err?.message || err}`, true);
    }
  }

  importMergeBtn.addEventListener("click", () => executeImport("merge"));
  importReplaceBtn.addEventListener("click", () => executeImport("replace"));

  const storageEvents = api?.storage?.onChanged;
  if (storageEvents && typeof storageEvents.addListener === "function") {
    storageEvents.addListener((changes, areaName) => {
      if (areaName && areaName !== "local") return;
      let refreshPickerOnly = false;

      if (changes.applications && Array.isArray(changes.applications.newValue)) {
        state.applications = changes.applications.newValue.map(storage.normalizeApplication);
        renderTracker();
      }

      if (changes.answers && Array.isArray(changes.answers.newValue)) {
        const activeInAnswers =
          document.activeElement && answersList.contains(document.activeElement);
        if (!answerSaveTimer && !activeInAnswers) {
          state.answers = changes.answers.newValue
            .map(storage.normalizeAnswer)
            .filter((a) => a.question || a.answer);
          renderAnswers();
        }
      }

      if (changes.profiles && Array.isArray(changes.profiles.newValue)) {
        const nextProfiles = changes.profiles.newValue.map(storage.normalizeProfile);
        const activeInProfile =
          document.activeElement && profileForm.contains(document.activeElement);
        if (!profileSaveTimer && !activeInProfile) {
          state.profiles = nextProfiles;
          if (!state.profiles.some((p) => p.id === editingProfileId)) {
            editingProfileId = state.profiles[0]?.id || "";
          }
          renderProfileForm();
        } else {
          refreshPickerOnly = true;
        }
      }

      if (changes.settings && changes.settings.newValue) {
        state.settings = storage.normalizeSettings(changes.settings.newValue, state.profiles);
        renderSettings();
        setActiveProfileChk.checked = editingProfileId === state.settings.activeProfileId;
        refreshPickerOnly = true;
      }

      if (refreshPickerOnly) {
        renderProfilePicker();
      }
    });
  }

  // Initial load
  try {
    state = await storage.initializeDefaults();
    editingProfileId = state.settings.activeProfileId || state.profiles[0]?.id || "";
    renderSettings();
    renderProfileForm();
    renderAnswers();
    renderTracker();

    const hashTab = location.hash.replace("#", "").trim();
    if (["profiles", "answers", "tracker", "settings", "ai"].includes(hashTab)) {
      switchTab(hashTab);
    }
  } catch (err) {
    console.warn(LOG_PREFIX, "Options initialization error:", err);
    for (const panel of tabPanels) panel.inert = true;
    setSaveStatus("Load failed. Reload to retry.", "error");
  }
});

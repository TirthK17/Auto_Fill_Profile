(() => {
  "use strict";

  const api = globalThis.browser ?? globalThis.chrome;
  const isBrowserNamespace =
    typeof globalThis.browser !== "undefined" && api === globalThis.browser;

  const LOG_PREFIX = "[Autofill]";

  if (globalThis.__autofillReady) {
    return;
  }
  globalThis.__autofillReady = true;

  const HIGHLIGHT_STYLES = {
    filled: {
      outline: "2px solid #16a34a",
      shadow: "0 0 0 3px rgba(22, 163, 74, 0.22)"
    },
    unsure: {
      outline: "2px solid #f59e0b",
      shadow: "0 0 0 3px rgba(245, 158, 11, 0.24)"
    },
    missed: {
      outline: "2px solid #dc2626",
      shadow: "0 0 0 3px rgba(220, 38, 38, 0.22)"
    }
  };

  const highlightedMap = new Map(); // element -> { outline, outlineOffset, boxShadow, cleanup }
  let highlightTimerId = null;
  let highlightsEnabled = true;
  let dynamicObserver = null;
  let dynamicObserverTimerId = null;
  let lastContextTarget = null;
  let lastHandledRequestId = null;
  let lastSummary = null;
  let uiHost = null;
  let uiShadow = null;
  let activeTextareaTarget = null;
  let autoDetectDismissed = false;
  let toastTimerId = null;
  const FRAME_INSTANCE_ID = `frame_${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 8)}`;

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function randomFieldDelay() {
    return sleep(20 + Math.floor(Math.random() * 41));
  }

  function sendMessageAsync(msg) {
    return new Promise((resolve, reject) => {
      try {
        if (!api?.runtime?.sendMessage) {
          reject(new Error("runtime.sendMessage unavailable"));
          return;
        }
        if (isBrowserNamespace) {
          Promise.resolve(api.runtime.sendMessage(msg)).then(resolve, reject);
          return;
        }
        let settled = false;
        const maybePromise = api.runtime.sendMessage(msg, (res) => {
          if (settled) return;
          settled = true;
          const err = api.runtime?.lastError;
          if (err) reject(new Error(err.message || String(err)));
          else resolve(res);
        });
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

  function getRootNodeSafe(el) {
    try {
      return el?.getRootNode ? el.getRootNode() : document;
    } catch (_) {
      return document;
    }
  }

  function getDeepActiveElement() {
    let active = document.activeElement;
    while (active && active.shadowRoot && active.shadowRoot.activeElement) {
      active = active.shadowRoot.activeElement;
    }
    return active;
  }

  function isUiOwned(el) {
    if (!el) return false;
    let cur = el;
    while (cur) {
      if (cur.dataset && cur.dataset.autofillUi === "true") return true;
      cur = cur.parentElement || (cur.getRootNode && cur.getRootNode().host) || null;
    }
    return false;
  }

  function isElementVisible(el, allowSrOnlyControl = false) {
    if (!el || !el.isConnected) return false;
    if (isUiOwned(el)) return false;

    try {
      let cur = el;
      while (cur) {
        if (cur.nodeType === 1) {
          if (cur.hasAttribute("hidden") || cur.hasAttribute("inert") || cur.getAttribute("aria-hidden")==="true") {
            return false;
          }
          const st = window.getComputedStyle(cur);
          if (
            (cur!==el && st.opacity==="0") || st.display === "none" ||
            st.visibility === "hidden" ||
            st.visibility === "collapse"
          ) {
            return false;
          }
        }
        if (cur.parentElement) {
          cur = cur.parentElement;
        } else {
          const root = cur.getRootNode ? cur.getRootNode() : null;
          cur = root && root.host ? root.host : null;
        }
      }

      const ownStyle = window.getComputedStyle(el);
      const rect = el.getBoundingClientRect();

      const clipped = /^rect\(0(px)?[, ]+0(px)?[, ]+0(px)?[, ]+0(px)?\)$/.test(ownStyle.clip);
      if (ownStyle.opacity === "0" || clipped || rect.width <= 1 || rect.height <= 1) {
        if (!allowSrOnlyControl || !el.matches("input[type=radio],input[type=checkbox]")) return false;
        const label = findAssociatedLabelElement(el);
        return Boolean(label && label.control === el && isElementVisible(label) && !unsafeClick(label));
      }
      if (rect.right + window.scrollX <= 0 || rect.bottom + window.scrollY <= 0) return false;

      if (
        (ownStyle.position === "absolute" || ownStyle.position === "fixed") &&
        (parseFloat(ownStyle.left) <= -5000 || parseFloat(ownStyle.top) <= -5000)
      ) {
        return false;
      }

      return true;
    } catch (err) {
      console.warn(LOG_PREFIX, "Visibility check warning:", err?.message || err);
      return false;
    }
  }

  function findAssociatedLabelElement(el) {
    if (!el) return null;
    const root = getRootNodeSafe(el);

    if (el.id) {
      const escaped =
        typeof CSS !== "undefined" && typeof CSS.escape === "function"
          ? CSS.escape(el.id)
          : el.id.replace(/([^\w-])/g, "\\$1");
      const selector = `label[for="${escaped}"]`;
      const inRoot = root.querySelector ? root.querySelector(selector) : null;
      if (inRoot) return inRoot;
      const inDoc = document.querySelector(selector);
      if (inDoc) return inDoc;
    }

    const wrapping = el.closest ? el.closest("label") : null;
    if (wrapping) return wrapping;
    return null;
  }

  function cleanElementText(node, maxLen = 160) {
    if (!node) return "";
    try {
      const clone = node.cloneNode(true);
      const noisy = clone.querySelectorAll
        ? clone.querySelectorAll("input, textarea, [hidden], [aria-hidden=true], select, script, style, noscript, svg")
        : [];
      for (const item of noisy) {
        item.remove();
      }
      return (clone.textContent || "").replace(/\s+/g, " ").trim().slice(0, maxLen);
    } catch (_) {
      return (node.textContent || "").replace(/\s+/g, " ").trim().slice(0, maxLen);
    }
  }

  function getAriaLabelledByText(el) {
    const attr = el.getAttribute("aria-labelledby");
    if (!attr) return "";
    const root = getRootNodeSafe(el);
    const parts = [];
    for (const id of attr.split(/\s+/).filter(Boolean)) {
      const target =
        (root.getElementById ? root.getElementById(id) : null) ||
        document.getElementById(id);
      if (target) {
        const txt = cleanElementText(target, 140);
        if (txt) parts.push(txt);
      }
    }
    return parts.join(" ");
  }

  function getLabelText(el) {
    const parts = [];
    if (el.labels && el.labels.length > 0) {
      for (const lbl of el.labels) {
        const txt = cleanElementText(lbl, 140);
        if (txt) parts.push(txt);
      }
    } else {
      const lbl = findAssociatedLabelElement(el);
      if (lbl) {
        const txt = cleanElementText(lbl, 140);
        if (txt) parts.push(txt);
      }
    }

    if (parts.length > 0) return parts.join(" ");

    // Google Forms / custom listitem heading fallback
    const listItem = el.closest ? el.closest('[role="listitem"]') : null;
    if (listItem) {
      const heading = listItem.querySelector('[role="heading"], .freebirdFormviewerComponentsQuestionBaseTitle');
      if (heading) {
        return cleanElementText(heading, 140);
      }
    }

    return "";
  }

  function getSiblingText(el) {
    if (el.placeholder || el.getAttribute("aria-label")) return "";
    const texts = [];
    let cur = el.previousElementSibling;
    let steps = 0;
    while (cur && steps < 2) {
      const tag = cur.tagName?.toLowerCase() || "";
      if (!["input", "select", "textarea", "button", "script", "style"].includes(tag)) {
        const txt = cleanElementText(cur, 100);
        if (txt) texts.unshift(txt);
      }
      cur = cur.previousElementSibling;
      steps += 1;
    }
    return texts.join(" ");
  }

  function getParentText(el) {
    let cur = el.parentElement;
    for (let depth = 0; depth < 4 && cur; depth += 1) {
      const matchesWrapper =
        cur.matches?.(
          '[role="listitem"], [role="radiogroup"], .field, .form-group, .form-field, .input-group, fieldset, tr, li'
        ) || cur.querySelectorAll("input, select, textarea").length <= 1;

      if (matchesWrapper) {
        const legend = cur.querySelector(":scope > legend, :scope > label");
        if (legend) {
          const txt = cleanElementText(legend, 140);
          if (txt) return txt;
        }
        const txt = cleanElementText(cur, 150);
        if (txt) return txt;
      }
      cur = cur.parentElement;
    }
    return "";
  }

  function getSectionHeadingText(el) {
    let cur = el.parentElement;
    for (let depth = 0; depth < 7 && cur && cur !== document.body; depth += 1) {
      const legend = cur.querySelector(":scope > legend");
      if (legend) {
        const txt = cleanElementText(legend, 100);
        if (txt) return txt;
      }
      const directHeading = cur.querySelector(
        ':scope > h1, :scope > h2, :scope > h3, :scope > h4, :scope > [role="heading"], :scope > [class*="section-title"], :scope > [class*="sectionHeader"]'
      );
      if (directHeading && !directHeading.contains(el)) {
        const txt = cleanElementText(directHeading, 100);
        if (txt) return txt;
      }
      let prev = cur.previousElementSibling;
      if (prev && /^h[1-4]$/i.test(prev.tagName)) {
        const txt = cleanElementText(prev, 100);
        if (txt) return txt;
      }
      cur = cur.parentElement;
    }
    return "";
  }

  function getDataAttributesText(el) {
    const attrs = [
      "data-automation-id",
      "data-testid",
      "data-test-id",
      "data-qa",
      "data-field",
      "data-label",
      "data-name",
      "data-ui",
      "data-id"
    ];
    const parts = [];
    for (const attr of attrs) {
      const val = el.getAttribute?.(attr);
      if (val) parts.push(val);
    }
    return parts.join(" ");
  }

  function isSelectUnfilled(selectEl) {
    const idx = selectEl.selectedIndex;
    const val = (selectEl.value || "").trim();
    if (!val) return true;
    const opt = idx >= 0 ? selectEl.options[idx] : null;
    const optText = (opt?.text || "").trim().toLowerCase();
    if (
      idx <= 0 &&
      /^(select\b|choose\b|please select\b|--+|none selected\b|pick one\b)/.test(optText)
    ) {
      return true;
    }
    return false;
  }

  function isLocked(el) {
    return el.matches(":disabled, [readonly]") ||
      Boolean(el.closest('[aria-disabled="true"], [aria-readonly="true"]'));
  }

  function selectOptions(el) {
    return Array.from(el.options, o => ({
      value: o.value,
      text: o.label,
      disabled: o.matches(":disabled") || Boolean(o.closest("[hidden]"))
    }));
  }

  function isRequiredControl(el, labelText, parentText) {
    if (el.required || el.getAttribute?.("aria-required") === "true") return true;
    const combined = `${labelText || ""} ${parentText || ""}`;
    return /\*\s*$/.test(labelText || "") || /\(\s*required\s*\)/i.test(combined);
  }

  function collectElementsDeep(root, acc = []) {
    if (!root || !root.querySelectorAll) return acc;
    const all = root.querySelectorAll("*");
    for (const node of all) {
      if (isUiOwned(node)) continue;
      acc.push(node);
      if (node.shadowRoot) {
        collectElementsDeep(node.shadowRoot, acc);
      }
    }
    return acc;
  }

  /**
   * Collect fillable field descriptors and file input counters from the document + open Shadow DOMs.
   */
  function scanPageFields(observer = null) {
    if (!document.documentElement || (window.frameElement && !isElementVisible(window.frameElement))) {
      return { entries: [], fileInputs: [] };
    }

    const allNodes = collectElementsDeep(document);
    const seenElements = new WeakSet();
    const entries = [];
    const fileInputs = [];
    let skippedHidden = 0;

    for (const el of allNodes) {
      if (observer && el.shadowRoot) observer.observe(el.shadowRoot, observationOptions);
      if (seenElements.has(el)) continue;
      const tag = el.tagName?.toLowerCase() || "";
      const role = (el.getAttribute?.("role") || "").toLowerCase();
      if ((["input","textarea","select"].includes(tag) || role || el.isContentEditable) && isLocked(el)) continue;

      // Detect file inputs separately (never auto-fill, just inform user)
      if (tag === "input" && (el.type || "").toLowerCase() === "file") {
        if (!el.disabled) {
          fileInputs.push(el);
        }
        seenElements.add(el);
        continue;
      }

      // Group native radios by form + name
      if (tag === "input" && (el.type || "").toLowerCase() === "radio") {
        if (el.disabled || !isElementVisible(el, true)) {
          if (!el.disabled) skippedHidden++;
          seenElements.add(el);
          continue;
        }
        const root = getRootNodeSafe(el);
        const groupName = el.name || el.id || `anon_${entries.length}`;
        // Form ownership also covers controls outside the form with a form attribute.
        const targetRadios = el.name
          ? Array.from(root.querySelectorAll('input[type="radio"][name="' + CSS.escape(el.name) + '"]'))
            .filter(r => r.form === el.form)
          : [el];
        targetRadios.forEach((r) => seenElements.add(r));

        const uniqueMarker = el;

        const group = uniqueMarker.closest(".field, .form-group, [role='radiogroup'], fieldset");
        const prompt = group?.querySelector(":scope > legend, :scope > label:not(:has(input))");
        const parentText = cleanElementText(prompt) || getParentText(uniqueMarker);
        const sectionHeadingText = getSectionHeadingText(uniqueMarker);
        const ariaLabelledByText = getAriaLabelledByText(uniqueMarker);
        const options = targetRadios.map((r) => ({
          el: r,
          value: r.value || "",
          text: getLabelText(r) || r.getAttribute("aria-label") || r.value || "",
          disabled: isLocked(r) || !isElementVisible(r,true)
        }));

        entries.push({
          kind: "radio-group",
          el: group || uniqueMarker.parentElement || uniqueMarker,
          radioElements: targetRadios,
          descriptor: {
            tagName: "input",
            type: "radio",
            role: "radiogroup",
            id: uniqueMarker.id || "",
            name: groupName,
            autocomplete: "",
            placeholder: "",
            ariaLabel: uniqueMarker.getAttribute("aria-label") || "",
            ariaLabelledByText,
            labelText: parentText,
            siblingText: getSiblingText(uniqueMarker),
            parentText,
            sectionHeadingText,
            dataAttributesText: getDataAttributesText(uniqueMarker),
            isRequired: targetRadios.some((r) => r.required || r.getAttribute("aria-required") === "true") || /\*\s*$/.test(parentText),
            hasValue: targetRadios.some((r) => r.checked),
            options
          }
        });
        continue;
      }

      // Custom ARIA radiogroup (e.g. Google Forms)
      if (role === "radiogroup") {
        if (!isElementVisible(el, false)) {
          seenElements.add(el);
          continue;
        }
        const ariaRadios = Array.from(el.querySelectorAll('[role="radio"]'));
        if (ariaRadios.length === 0) continue;
        ariaRadios.forEach((r) => seenElements.add(r));
        seenElements.add(el);

        const labelText =
          el.getAttribute("aria-label") ||
          getAriaLabelledByText(el) ||
          getParentText(el);
        const parentText = getParentText(el);

        entries.push({
          kind: "aria-radiogroup",
          el,
          radioElements: ariaRadios,
          descriptor: {
            tagName: tag,
            type: "radio",
            role: "radiogroup",
            id: el.id || "",
            name: el.getAttribute("name") || "",
            autocomplete: "",
            placeholder: "",
            ariaLabel: el.getAttribute("aria-label") || "",
            ariaLabelledByText: getAriaLabelledByText(el),
            labelText,
            siblingText: getSiblingText(el),
            parentText,
            sectionHeadingText: getSectionHeadingText(el),
            dataAttributesText: getDataAttributesText(el),
            isRequired:
              el.getAttribute("aria-required") === "true" || /\*\s*$/.test(labelText),
            hasValue: ariaRadios.some((r) => r.getAttribute("aria-checked") === "true"),
            options: ariaRadios.map((r) => ({
              el: r,
              value: r.getAttribute("data-value") || r.textContent?.trim() || "",
              text: r.getAttribute("aria-label") || r.textContent?.trim() || "",
              disabled: r.getAttribute("aria-disabled") === "true"
            }))
          }
        });
        continue;
      }

      // Native input, textarea, select
      if (tag === "input" || tag === "textarea" || tag === "select") {
        if (["password","hidden"].includes(el.type)) skippedHidden++;
        const inputType = tag === "input" ? (el.type || "text").toLowerCase() : tag;
        if (
          tag === "input" &&
          !["text", "email", "tel", "url", "number", "date", "month", "search", "checkbox"].includes(
            inputType
          )
        ) {
          seenElements.add(el);
          continue;
        }
        if (el.disabled || el.readOnly || (tag === "select" && el.multiple)) {
          seenElements.add(el);
          continue;
        }
        const allowSrOnly = inputType === "checkbox";
        if (!isElementVisible(el, allowSrOnly)) {
          skippedHidden++;
          seenElements.add(el);
          continue;
        }

        // If an input[role=combobox] wraps custom listbox behavior, mark kind accordingly
        const isCustomCombobox = tag==="input" && (role==="combobox" || el.hasAttribute("aria-autocomplete"));
        seenElements.add(el);

        const labelText = getLabelText(el) || cleanElementText(el.closest("td")?.previousElementSibling);
        const parentText = getParentText(el);
        const hasValue =
          tag === "select"
            ? !isSelectUnfilled(el)
            : inputType === "checkbox"
            ? Boolean(el.checked)
            : Boolean((el.value || "").trim());

        const options = tag === "select" ? selectOptions(el) : undefined;

        entries.push({
          kind: isCustomCombobox ? "custom-combobox" : tag === "select" ? "select" : "native",
          el,
          descriptor: {
            tagName: tag,
            type: inputType,
            role,
            id: el.id || "",
            name: el.name || "",
            autocomplete: el.getAttribute("autocomplete") || "",
            placeholder: el.getAttribute("placeholder") || "",
            hint:cleanElementText(el.nextElementSibling?.matches("small,.hint")?el.nextElementSibling:null),
            skillGroup:inputType==="checkbox" && /^(skills|languages|programming languages)$/i.test(cleanElementText(el.closest("fieldset")?.querySelector("legend"))),
            pattern:el.pattern||"",
            maxLength: el.maxLength > 0 ? el.maxLength : 0,
            ariaLabel: el.getAttribute("aria-label") || "",
            ariaLabelledByText: getAriaLabelledByText(el),
            labelText,
            siblingText: getSiblingText(el),
            parentText,
            sectionHeadingText: getSectionHeadingText(el),
            dataAttributesText: getDataAttributesText(el),
            isRequired: isRequiredControl(el, labelText, parentText),
            hasValue,
            options
          }
        });
        continue;
      }

      // Custom ARIA combobox / listbox trigger (non-input, e.g. div/button)
      if (role === "combobox" || role === "listbox") {
        if (!isElementVisible(el, false)) {
          seenElements.add(el);
          continue;
        }
        const innerInput = el.querySelector("input, select, textarea");
        if (innerInput && seenElements.has(innerInput)) {
          seenElements.add(el);
          continue;
        }
        seenElements.add(el);
        if (innerInput) seenElements.add(innerInput);

        const labelText =
          el.getAttribute("aria-label") ||
          getAriaLabelledByText(el) ||
          getLabelText(el);
        const parentText = getParentText(el);
        const currentText = innerInput
          ? innerInput.value || ""
          : cleanElementText(el, 80);

        const looksUnfilled =
          !currentText ||
          /^(select|choose|please|--)/i.test(currentText.trim()) ||
          (labelText && currentText === labelText);

        entries.push({
          kind: "custom-combobox",
          el,
          innerInput: innerInput || null,
          descriptor: {
            tagName: tag,
            type: "combobox",
            role,
            id: el.id || "",
            name: el.getAttribute("name") || innerInput?.name || "",
            autocomplete: innerInput?.getAttribute("autocomplete") || "",
            placeholder:
              el.getAttribute("placeholder") ||
              innerInput?.getAttribute("placeholder") ||
              "",
            ariaLabel: el.getAttribute("aria-label") || "",
            ariaLabelledByText: getAriaLabelledByText(el),
            labelText,
            siblingText: getSiblingText(el),
            parentText,
            sectionHeadingText: getSectionHeadingText(el),
            dataAttributesText: getDataAttributesText(el),
            isRequired:
              el.getAttribute("aria-required") === "true" ||
              /\*\s*$/.test(labelText || ""),
            hasValue: !looksUnfilled
          }
        });
        continue;
      }

      // [contenteditable] or [role="textbox"]
      if (el.isContentEditable && !el.parentElement?.isContentEditable) {
        if (el === document.body || el === document.documentElement) continue;
        if (el.querySelector && el.querySelector("input, textarea, select")) continue;
        if (!isElementVisible(el, false)) {
          seenElements.add(el);
          continue;
        }

        const labelText =
          el.getAttribute("aria-label") ||
          getAriaLabelledByText(el) ||
          getLabelText(el);
        const placeholder =
          el.getAttribute("placeholder") || el.getAttribute("data-placeholder") || "";
        const parentText = getParentText(el);

        // Require explicit form-field cues so stray editable article blocks aren't touched
        if (!labelText && !placeholder && role !== "textbox") {
          continue;
        }

        seenElements.add(el);
        entries.push({
          kind: "contenteditable",
          el,
          descriptor: {
            tagName: tag,
            type: "text",
            role,
            isContentEditable: Boolean(el.isContentEditable),
            id: el.id || "",
            name: el.getAttribute("name") || "",
            autocomplete: "",
            placeholder,
            ariaLabel: el.getAttribute("aria-label") || "",
            ariaLabelledByText: getAriaLabelledByText(el),
            labelText,
            siblingText: getSiblingText(el),
            parentText,
            sectionHeadingText: getSectionHeadingText(el),
            dataAttributesText: getDataAttributesText(el),
            isRequired:
              el.getAttribute("aria-required") === "true" ||
              /\*\s*$/.test(labelText || ""),
            hasValue: Boolean((el.textContent || "").trim())
          }
        });
      }
    }

    // Count every occurrence before filtering filled fields or dynamic additions.
    const counts = new Map();
    for (const entry of entries) {
      const d = entry.descriptor;
      const key = JSON.stringify([d.sectionHeadingText,d.labelText || d.ariaLabelledByText || d.ariaLabel || d.placeholder]);
      entry.occurrence = counts.get(key) || 0;
      counts.set(key,entry.occurrence+1);
    }
    return { entries, fileInputs, skippedHidden };
  }

  function focusForFill(el) {
    // Native focus/blur already dispatch their bubbling counterparts in a focused tab.
    try { el.focus?.({preventScroll:true}); } catch { /* use fallback below */ }
    if (getDeepActiveElement() !== el || !document.hasFocus()) {
      el.dispatchEvent(new FocusEvent("focusin",{bubbles:true,composed:true}));
    }
  }

  function blurAfterFill(el) {
    const native = getDeepActiveElement() === el && document.hasFocus();
    el.blur?.();
    if (!native) el.dispatchEvent(new FocusEvent("focusout",{bubbles:true,composed:true}));
  }

  function dispatchKeyAndInputEvents(el, valueStr) {
    const lastChar = valueStr ? valueStr.slice(-1) : "";
    if (getDeepActiveElement() !== el) focusForFill(el);
    el.dispatchEvent(
      new KeyboardEvent("keydown", {
        bubbles: true,
        composed: true,
        key: lastChar || "Unidentified"
      })
    );
    let inputEvt;
    try {
      inputEvt = new InputEvent("input", {
        bubbles: true,
        composed: true,
        data: valueStr,
        inputType: "insertText"
      });
    } catch (_) {
      inputEvt = new Event("input", { bubbles: true, composed: true });
    }
    el.dispatchEvent(inputEvt);
    el.dispatchEvent(
      new KeyboardEvent("keyup", {
        bubbles: true,
        composed: true,
        key: lastChar || "Unidentified"
      })
    );
    el.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
    blurAfterFill(el);
  }

  function setNativeValue(el, value) {
    const strVal = value === null || value === undefined ? "" : String(value);
    const proto =
      el instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : el instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;

    const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
    if (descriptor && typeof descriptor.set === "function") {
      descriptor.set.call(el, strVal);
    } else {
      el.value = strVal;
    }
  }

  function constraintError(el,value) {
    if(el.maxLength>=0 && String(value).length>el.maxLength) return "Exceeds maximum length";
    if(el.minLength>0 && String(value).length<el.minLength) return "Below minimum length";
    if(el.tagName==="INPUT" && (el.pattern || ["email","url","date","month","number"].includes(el.type))){
      const probe=el.cloneNode(false);
      probe.value=value;
      if(!probe.value || !probe.validity.valid) return "Invalid format or outside min, max or step";
    }
    return "";
  }

  function fillNativeTextOrTextarea(el, value) {
    if(isLocked(el) || (value!=="" && constraintError(el,value))) return false;
    const strVal = String(value);
    const type = el.type;
    focusForFill(el);
    if (el.type !== type || isLocked(el) || !isElementVisible(el) || ignored(buildQuickDescriptorForElement(el))) return false;
    setNativeValue(el, strVal);
    dispatchKeyAndInputEvents(el, strVal);
    // Native controls can reject an incompatible value, such as an invalid date.
    return el.value === strVal;
  }

  function fillSelectElement(el, value, index = null) {
    if (isLocked(el) || el.multiple) return false;
    const options = selectOptions(el);
    const best = index === null ? globalThis.AutofillMatcher.findBestOptionMatch(value, options) : {index};
    if (!best || !options[best.index] || options[best.index].disabled) return false;

    const choice = el.options[best.index];
    focusForFill(el);
    if (isLocked(el) || choice !== el.options[best.index] || choice.matches(":disabled") || choice.closest("[hidden]")) return false;
    // Setting value again would select the first duplicate, not the matched label.
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,"selectedIndex").set.call(el,best.index);
    el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    el.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
    blurAfterFill(el);
    return el.options[el.selectedIndex] === choice;
  }

  function fillRadioGroup(entry, value, index = null) {
    const best = index !== null ? {option:entry.descriptor.options[index]} : globalThis.AutofillMatcher.findBestOptionMatch(
      value,
      entry.descriptor.options
    );
    if (!best || !best.option?.el) return false;

    const target = best.option.el;
    if (best.option.disabled || isLocked(target) || !isElementVisible(target, true) || unsafeClick(target)) return false;
    try {
      if (entry.kind === "aria-radiogroup") {
        target.click();
        return target.getAttribute("aria-checked") === "true";
      }
      const assocLabel = findAssociatedLabelElement(target);
      if (assocLabel && !unsafeClick(assocLabel) && !isElementVisible(target, false)) {
        assocLabel.click();
      } else {
        target.click();
      }
      return Boolean(target.checked);
    } catch (err) {
      console.warn(LOG_PREFIX, "Radio fill failed:", err?.message || err);
      return false;
    }
  }

  function parseBooleanChoice(value) {
    if (typeof value === "boolean") return value;
    const norm = globalThis.AutofillMatcher.normalizeText(value);
    if (["yes", "true", "y", "1", "willing", "current", "authorized"].includes(norm)) {
      return true;
    }
    if (["no", "false", "n", "0", "not willing"].includes(norm)) {
      return false;
    }
    return null;
  }

  function fillCheckboxElement(el, value) {
    if (isLocked(el) || !isElementVisible(el,true) || unsafeClick(el)) return false;
    const desired = parseBooleanChoice(value);
    if (desired === null) return false;
    if (Boolean(el.checked) !== desired) {
      const assocLabel = findAssociatedLabelElement(el);
      if (assocLabel && !unsafeClick(assocLabel) && !isElementVisible(el, false)) {
        assocLabel.click();
      } else {
        el.click();
      }
    }
    return Boolean(el.checked) === desired;
  }

  function collectVisibleDropdownOptions(triggerEl) {
    const root = getRootNodeSafe(triggerEl);
    const controlled = triggerEl.getAttribute("aria-controls") || triggerEl.getAttribute("aria-owns");
    const container = triggerEl.closest(".field, .form-group, .combobox-wrap") || triggerEl.parentElement;
    const lists = controlled
      ? controlled.trim().split(/\s+/).map(id => root.getElementById(id) || document.getElementById(id))
      : Array.from(container?.querySelectorAll('[role="listbox"]') || []);
    const visible = lists.filter(list => list && isElementVisible(list));
    // Never guess between multiple unrelated popup lists.
    if (!controlled && visible.length !== 1) return [];
    const optionEls = [];
    for (const list of visible) {
      const selector = controlled ? '[role="option"],[data-value],li' : '[role="option"]';
      for (const node of list.querySelectorAll(selector)) {
        if (isElementVisible(node) && !unsafeClick(node)) optionEls.push(node);
      }
    }

    return optionEls.map((node) => ({
      el: node,
      value: node.getAttribute("data-value") || node.textContent?.trim() || "",
      text: node.textContent?.trim() || node.getAttribute("aria-label") || "",
      disabled: node.getAttribute("aria-disabled") === "true"
    }));
  }

  function waitForDropdownOptions(triggerEl, timeoutMs = 1500) {
    const existing = collectVisibleDropdownOptions(triggerEl);
    if (existing.length > 0) return Promise.resolve(existing);

    return new Promise((resolve) => {
      let settled = false;
      const finish = (opts) => {
        if (settled) return;
        settled = true;
        observer.disconnect();
        clearTimeout(timer);
        resolve(opts);
      };

      const observer = new MutationObserver(() => {
        const found = collectVisibleDropdownOptions(triggerEl);
        if (found.length > 0) {
          finish(found);
        }
      });

      const targetRoot = document.body || document.documentElement;
      if (targetRoot) {
        observer.observe(targetRoot, { childList: true, subtree: true, attributes: true });
      }
      const localRoot = getRootNodeSafe(triggerEl);
      if (localRoot && localRoot !== document && localRoot instanceof Node) {
        observer.observe(localRoot, { childList: true, subtree: true, attributes: true });
      }

      const timer = setTimeout(() => {
        finish(collectVisibleDropdownOptions(triggerEl));
      }, timeoutMs);
    });
  }

  function unsafeClick(el) {
    return Boolean(el.closest('a[href],button:not([type="button"]),input[type="submit"],input[type="image"],[disabled],[aria-disabled=true]')) ||
      [el.getAttribute("aria-label"),el.textContent].some(t=>/^(submit|next|continue|apply)\b/i.test((t||"").trim()));
  }

  async function fillCustomCombobox(entry, value, discovery=false, requestId=lastHandledRequestId) {
    if (unsafeClick(entry.el)) return false;
    const trigger = entry.el;
    try {
      trigger.focus?.({ preventScroll: true });
      trigger.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
      trigger.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true }));
      trigger.click?.();

      const inputEl =
        entry.innerInput ||
        (trigger.tagName?.toLowerCase() === "input"
          ? trigger
          : trigger.querySelector?.("input"));

      if (inputEl) {
        if (isLocked(inputEl) || !isElementVisible(inputEl) || ignored(buildQuickDescriptorForElement(inputEl)) || constraintError(inputEl,value)) return false;
        setNativeValue(inputEl, String(value));
        inputEl.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
      }

      const options = await waitForDropdownOptions(trigger, 1500);
      if (requestId !== lastHandledRequestId || !safeEntry(entry) || (inputEl && inputEl.value !== String(value))) return false;
      const exact=inputEl && options.find(o=>!o.disabled && o.text.toLowerCase()===String(value).toLowerCase());
      let best=inputEl && !discovery ? exact && {option:exact} : globalThis.AutofillMatcher.findBestOptionMatch(value, options);
      if (discovery && (!best || /^other\s*[:\-]/i.test(value))) {
        best=globalThis.AutofillMatcher.findBestOptionMatch("Other",options);
        entry.otherSelected=Boolean(best);
      }
      if(inputEl && !best && inputEl.value===String(value)){entry.unconfirmed=true;return true;}

      if (best && best.option?.el) {
        const optEl = best.option.el;
        if (unsafeClick(optEl)) return false;
        optEl.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
        optEl.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true }));
        optEl.click?.();
        return true;
      }

      // Close cleanly if no match
      trigger.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true })
      );
      return false;
    } catch (err) {
      console.warn(LOG_PREFIX, "Custom combobox fill error:", err?.message || err);
      return false;
    }
  }

  function clearAllHighlights() {
    if (highlightTimerId) {
      clearTimeout(highlightTimerId);
      highlightTimerId = null;
    }
    for (const [el, saved] of highlightedMap.entries()) {
      try {
        if (saved.cleanup) saved.cleanup();
        if (el && el.style) {
          el.style.outline = saved.outline;
          el.style.outlineOffset = saved.outlineOffset;
          el.style.boxShadow = saved.boxShadow;
          el.removeAttribute("data-autofill-highlight");
          el.removeAttribute("data-autofill-source");
        }
      } catch (_) {
        // Element may have been detached
      }
    }
    highlightedMap.clear();
  }

  function highlightElement(el, status) {
    if (!highlightsEnabled || !el || !el.style || !HIGHLIGHT_STYLES[status]) return;
    if (!highlightedMap.has(el)) {
      const saved = {
        outline: el.style.outline || "",
        outlineOffset: el.style.outlineOffset || "",
        boxShadow: el.style.boxShadow || "",
        cleanup: null
      };
      const removeSingle = () => {
        const entry = highlightedMap.get(el);
        if (!entry) return;
        if (entry.cleanup) entry.cleanup();
        try {
          el.style.outline = entry.outline;
          el.style.outlineOffset = entry.outlineOffset;
          el.style.boxShadow = entry.boxShadow;
          el.removeAttribute("data-autofill-highlight");
          el.removeAttribute("data-autofill-source");
        } catch (_) {}
        highlightedMap.delete(el);
      };
      const onInteract = () => removeSingle();
      el.addEventListener("pointerdown", onInteract, { once: true });
      el.addEventListener("focus", onInteract, { once: true });
      saved.cleanup = () => {
        el.removeEventListener("pointerdown", onInteract);
        el.removeEventListener("focus", onInteract);
      };
      highlightedMap.set(el, saved);
    }

    const themeStyle = HIGHLIGHT_STYLES[status];
    el.style.setProperty("outline", themeStyle.outline, "important");
    el.style.setProperty("outline-offset", "1px", "important");
    el.style.setProperty("box-shadow", themeStyle.shadow, "important");
    el.setAttribute("data-autofill-highlight", status);
    scheduleHighlightAutoClear();
  }

  function scheduleHighlightAutoClear() {
    if (highlightTimerId) clearTimeout(highlightTimerId);
    highlightTimerId = setTimeout(() => {
      clearAllHighlights();
    }, 8000);
  }

  function getFriendlyMissedLabel(desc) {
    const raw =
      desc.labelText ||
      desc.ariaLabel ||
      desc.ariaLabelledByText ||
      desc.placeholder ||
      desc.name ||
      desc.id ||
      "Required field";
    return raw.replace(/\*+$/, "").replace(/\s+/g, " ").trim().slice(0, 60);
  }

  const ai = globalThis.AutofillAI;
  const getAiPublicConfig = () => sendMessageAsync({action:"BG_AI_PUBLIC"}).then(cfg => cfg || {enabled:false});

  function pageJob() {
    const heading = cleanElementText(document.querySelector("h1,h2"),100);
    const url = location.origin + location.pathname;
    return ai.job({...globalThis.AutofillMatcher.extractJobContext(document.title,url,heading),heading,url});
  }

  const ignored = d => globalThis.AutofillMatcher.isIgnoredDescriptor(d).ignored;

  function safeEntry(entry) {
    const {el,descriptor:d} = entry;
    if (isLocked(el) || (entry.innerInput && isLocked(entry.innerInput))) return false;
    if (entry.kind === "contenteditable" && !el.isContentEditable) return false;
    if (el.matches("input,textarea,select") && (el.disabled || el.readOnly || (el.tagName === "INPUT" && el.type !== d.type))) return false;
    return !ignored(d) && (!el.matches("input,select,textarea") || !ignored(buildQuickDescriptorForElement(el))) && isElementVisible(el, true) &&
      !el.closest('[aria-hidden="true"],[inert]') && !el.matches('button[type=submit],button:not([type]),input[type=submit]') &&
      (!entry.innerInput || (isElementVisible(entry.innerInput) && !ignored(buildQuickDescriptorForElement(entry.innerInput))));
  }

  function describe(entry,id,overwrite=false) {
    if(entry && overwrite) entry={...entry,descriptor:{...entry.descriptor,hasValue:false}};
    if (!entry || !safeEntry(entry) || ai.blocked(entry.descriptor)) return;
    const d = {...entry.descriptor,kind:entry.kind,id};
    if (!overwrite && hasCurrentValue(entry)) return;
    if (entry.kind === "custom-combobox") {
      const el = entry.el;
      d.options = collectVisibleDropdownOptions(el);
    }
    if (d.options) {
      d.options = d.options.map(o => ({...o,disabled:o.disabled ||
        (o.el && !isElementVisible(o.el,true)) || (entry.kind === "select" && !o.value)}));
    }
    const field = ai.fields([d])[0];
    if (!field || (d.options && !field.options.length)) return;
    field.occurrence = entry.occurrence;
    return {field,options:d.options};
  }

  function markAi(el) {
    if (!highlightsEnabled) return;
    el.dataset.autofillSource = "ai";
    highlightElement(el,"unsure");
  }

  function applyMapping(entry,field,result,overwrite) {
    const current = describe(entry,field.id,overwrite);
    if (!current || JSON.stringify(current.field) !== JSON.stringify(field)) return false;
    const {el,kind} = entry;
    const {optionIndex:index} = result;
    const value = result.checked ?? result.text;
    if (index !== null) {
      if (!field.options.some(o => o.index === index)) return false;
      if (kind === "select") return fillSelectElement(el,null,index);
      const target = current.options[index].el;
      if (!target || unsafeClick(target)) return false;
      if (kind === "custom-combobox") {
        target.click();
        return true;
      }
      return fillRadioGroup(entry,null,index);
    }
    if (entry.descriptor.type === "checkbox") return fillCheckboxElement(el,value);
    if (el.maxLength >= 0 && value.length > el.maxLength) return false;
    if (kind === "contenteditable") {
      insertTextIntoTarget(el,value);
      return el.textContent === value;
    }
    return fillNativeTextOrTextarea(el,value);
  }

  function candidates(entries,matches,limit,unavailable = [],overwrite=false,submitted) {
    const batch = [];
    for (let i=0; i<entries.length && batch.length<limit; i++) {
      const m = matches[i];
      if (submitted?.has(entries[i].el)) continue;
      if (m.key != null || !["unmatched","missed","no_profile_value"].includes(m.action)) continue;
      const desc = describe(entries[i],"f"+i,overwrite);
      if (desc) batch.push({el:entries[i].el,field:desc.field});
      else if (entries[i].kind === "custom-combobox" && safeEntry(entries[i]) && !ai.blocked(entries[i].descriptor)) {
        unavailable.push(entries[i]);
      }
    }
    return batch;
  }

  function questionFor(entry) {
    if (!entry || !safeEntry(entry) || ai.blocked(entry.descriptor) || hasCurrentValue(entry) ||
        !globalThis.AutofillMatcher.isOpenQuestionDescriptor(entry.descriptor)) return null;
    const d = entry.descriptor;
    const label = (d.labelText || d.ariaLabel || d.ariaLabelledByText || d.placeholder || d.parentText).slice(0,800);
    if (!label) return null;
    const q = {label};
    if (entry.el.maxLength >= 0) q.maxChars = entry.el.maxLength;
    for (const m of label.matchAll(/(\d+)\s*[- ]?\s*(words?|char(?:acter)?s?)\b/gi)) {
      const key = /^w/i.test(m[2]) ? "maxWords" : "maxChars";
      q[key] = Math.min(q[key] ?? Infinity, Number(m[1]));
    }
    return q;
  }

  function hasCurrentValue(entry) {
    const el = entry.innerInput || entry.el;
    if (entry.radioElements) return entry.radioElements.some(r => r.checked || r.getAttribute("aria-checked") === "true");
    if (el.type === "checkbox") return el.checked;
    if (el.tagName === "SELECT") return !isSelectUnfilled(el);
    if (el.matches("input,textarea")) return Boolean(el.value.trim());
    if (entry.kind === "contenteditable") return Boolean(el.textContent.trim());
    return entry.descriptor.hasValue;
  }

  function currentQuestion(el) {
    return questionFor(scanPageFields().entries.find(e => e.el === el));
  }

  let historyEntries=[], savedAnswers=[], allowOverwrite=false;
  function capture(entry) {
    const el=entry.innerInput || entry.el;
    const radios=entry.radioElements || (entry.kind==="aria-radiogroup" ? entry.descriptor.options.map(o=>o.el) : null);
    const read=()=>radios ? radios.findIndex(r=>r.checked || r.getAttribute("aria-checked")==="true") :
      el.type==="checkbox" ? el.checked : el.tagName==="SELECT" ? el.selectedIndex :
      el.matches("input,textarea") ? el.value : el.textContent;
    const before=read();
    return ()=>{
      const after=read();
      if (after===before) return;
      historyEntries.push(async ()=>{
        if (!el.isConnected || read()!==after || !safeEntry(entry)) return false;
        if (entry.kind==="aria-radiogroup") {
          if (before<0 || unsafeClick(radios[before])) return false;
          radios[before].click();
        } else if (radios) {
          radios.forEach((r,i)=>{r.checked=i===before;});
          dispatchKeyAndInputEvents(radios[before<0?after:before],"");
        } else if (el.type==="checkbox") fillCheckboxElement(el,before);
        else if (el.tagName==="SELECT") {
          el.selectedIndex=before;
          dispatchKeyAndInputEvents(el,"");
        } else if (el.matches("input,textarea")) fillNativeTextOrTextarea(el,before);
        else if (entry.kind==="contenteditable") insertTextIntoTarget(el,before,false);
        else if (entry.descriptor.hasValue) await fillCustomCombobox(entry,before);
        return read()===before;
      });
    };
  }

  async function undoFill() {
    dynamicObserver?.disconnect();
    lastHandledRequestId=null;
    clearAllHighlights();
    const changes=historyEntries.splice(0).reverse();
    let restored=0;
    for (const restore of changes) {
      try { if(await restore()) restored++; } catch { /* detached or replaced */ }
    }
    lastSummary=null;
    return {ok:true,restored,failed:changes.length-restored};
  }

  function summaryText(res) {
    return "Filled "+res.filled+(res.aiEnabled ? ", AI-assisted "+(res.aiAssisted || 0) : "")+
      ", Unsure "+res.unsure+", Left for you "+(res.leftForYou||0)+", Missed "+res.missed+", "+(res.skippedSafety || 0)+" skipped by safety rules"+
      (res.aiSkippedOptions ? ", "+res.aiSkippedOptions+" AI skipped (options not visible)" : "");
  }

  async function fillMatchedEntries(entries, profile, settings, processedSet, run) {
    const {config,requestId} = run;
    const firstRow = run.report.length;
    let aiSkippedOptions = 0;
    // Resolve repeat indices against the full form, but process each control only once.
    const allMatches = globalThis.AutofillMatcher.matchFields(entries.map(e => e.descriptor), profile, settings);
    const matches = allMatches.filter((_, i) => !processedSet.has(entries[i].el));
    entries = entries.filter(e => !processedSet.has(e.el));

    for (let i = 0; i < matches.length; i += 1) {
      const m = matches[i];
      const entry = entries[i];
      if (!entry || !entry.el) continue;
      if (run.requestId!==lastHandledRequestId) break;
      if (processedSet && processedSet.has(entry.el)) continue;

      const row={label:getFriendlyMissedLabel(entry.descriptor),kind:entry.kind==="native"?entry.descriptor.type:entry.kind,key:m.key||"",action:"unmatched",reason:"No confident match"};
      run.report.push(row);
      run.rows.set(entry.el,row);
      if (m.ignoreReason==="consent_checkbox" || ai.needsReview(m) || (entry.descriptor.type==="checkbox" && /consent|agree|terms/i.test(entry.descriptor.labelText))) {
        Object.assign(row,{action:"left-for-you",reason:"Personal decision"});
        highlightElement(entry.el,"missed");
        processedSet.add(entry.el);
        continue;
      }
      if (!safeEntry(entry) || (config.enabled && !m.key && !entry.descriptor.hasValue && ai.blocked(entry.descriptor))) {
        Object.assign(row,{action:"skipped-safety",reason:"Protected field"});
        processedSet.add(entry.el);
        continue;
      }
      if (m.action === "ignore") {
        Object.assign(row,{action:"skipped-safety",reason:"Excluded control"});
        processedSet.add(entry.el);
        continue;
      }
      if (!settings.overwriteExisting && (entry.descriptor.hasValue || hasCurrentValue(entry))) {
        Object.assign(row,{action:"preserved",reason:"Existing value preserved"});
        processedSet.add(entry.el);
        continue;
      }
      if (m.action === "open_question") {
        Object.assign(row,{action:"open-question",reason:"Write an answer or insert a template"});
        processedSet.add(entry.el);
        continue;
      }

      if (!entry.descriptor.hasValue && (m.action==="missed" ||
          (m.action==="no_profile_value" && entry.descriptor.tagName!=="textarea" && !entry.descriptor.skillGroup &&
          !(m.key==="experience.endDate" && profile.experience[m.sectionIndex]?.current)))) {
        Object.assign(row,{action:"missed",reason:m.key ? "Missing or invalid profile value" : "Required field has no confident match"});
        highlightElement(entry.el, "missed");
        if (processedSet) processedSet.add(entry.el);
        continue;
      }

      if (m.action !== "fill") {
        processedSet.add(entry.el);
        continue;
      }

      const remember=capture(entry);
      let success = false;
      const discovery=m.key==="preferences.discoverySource";
      const custom=discovery ? String(m.value).replace(/^other\s*[:\-]\s*/i,"") : "";
      const choices=entry.descriptor.options;
      if (discovery && choices && choices.some(o=>/^other$/i.test(o.text)) &&
          (custom!==m.value || !globalThis.AutofillMatcher.findBestOptionMatch(m.value,choices))) {
        m.value="Other";
      } else if (discovery && entry.kind==="native") {
        m.value=custom;
      }
      try {
        if (entry.kind === "select") {
          success = fillSelectElement(entry.el, m.value);
        } else if (entry.kind === "radio-group" || entry.kind === "aria-radiogroup") {
          success = fillRadioGroup(entry, m.value);
        } else if (entry.kind === "custom-combobox") {
          success = await fillCustomCombobox(entry, m.value, discovery, requestId);
          if(entry.unconfirmed) m.confidence="unsure";
        } else if (entry.kind === "contenteditable") {
          entry.el.focus?.({ preventScroll: true });
          entry.el.textContent = String(m.value);
          dispatchKeyAndInputEvents(entry.el, String(m.value));
          success = true;
        } else if (entry.descriptor.type === "checkbox") {
          success = fillCheckboxElement(entry.el, m.value);
        } else {
          success = fillNativeTextOrTextarea(entry.el, m.value);
        }
      } catch (err) {
        console.warn(LOG_PREFIX, "Field fill error:", m.key, err?.message || err);
        success = false;
      }

      if (processedSet) processedSet.add(entry.el);

      if (requestId !== lastHandledRequestId) return;
      remember();
      if (success) {
        Object.assign(row,{action:m.confidence==="unsure"?"unsure":"filled",reason:m.reason||(m.confidence==="unsure"?"Check match":"Profile match")});
        highlightElement(entry.el, row.action);
        await randomFieldDelay();
        // The Other input may only become visible after the choice event.
        if (discovery && (m.value==="Other" || entry.otherSelected) && custom.toLowerCase()!=="other") {
          const fresh=scanPageFields().entries;
          const pos=fresh.findIndex(e=>e.el===entry.el);
          const other=pos>=0 && fresh[pos+1];
          if (other && other.el.matches('input[type=text],input:not([type])') && safeEntry(other) &&
              !ai.review(other.descriptor) && /other|specify/i.test(getFriendlyMissedLabel(other.descriptor))) {
            if(entries[i+1]?.el!==other.el) {
              entries.splice(i+1,0,other);
              matches.splice(i+1,0,{desc:other.descriptor});
            }
            Object.assign(matches[i+1],{key:m.key,value:custom,action:"fill",confidence:"high"});
          }
        }
      } else {
        Object.assign(row,{action:"missed",reason:constraintError(entry.el,m.value)||"Control rejected value or no matching option"});
        highlightElement(entry.el, "missed");
      }
    }

    if (config.enabled && run.calls < 3 && requestId === lastHandledRequestId) {
      const unavailable = [];
      const batch = candidates(entries,matches,config.maxFieldsPerRequest,unavailable,settings.overwriteExisting,run.submitted);
      for(const item of batch) run.submitted.add(item.el);
      for(const entry of unavailable){
        run.submitted.add(entry.el);
        run.rows.get(entry.el).reason="AI skipped because options were not visible";
      }
      aiSkippedOptions = unavailable.length;
      const job = pageJob();
      entries.forEach(e => processedSet.add(e.el));
      if (batch.length) {
        run.calls++;
        const response = await sendMessageAsync({action:"AI_FILL_FIELDS",requestId,job,
          fields:batch.map(b => b.field)}).catch(() => null);
        if (requestId !== lastHandledRequestId) return;
        if (response?.error) showShadowToast(response.error);
        const fresh = new Map(scanPageFields().entries.map(e => [e.el,e]));
        for (const {el,field} of batch) {
          const result = response?.results?.find(r => r.id === field.id);
          const current=fresh.get(el);
          const remember=current && capture(current);
          if (result && current && applyMapping(current,field,result,settings.overwriteExisting)) {
            remember();
            Object.assign(run.rows.get(el),{action:"ai-assisted",key:result.source||"",reason:"AI mapping"});
            markAi(el);
          } else if (result && current && !current.descriptor.hasValue) {
            Object.assign(run.rows.get(el),{action:"missed",reason:"AI mapping could not be applied"});
            highlightElement(el,"missed");
          }
        }
      }
      if (config.autoDraftOnFill) {
        for (const entry of entries) {
          const question = questionFor(entry);
          if (!question) continue;
          const {el} = entry;
          if (job.company && job.role && run.calls < 3) {
            run.calls++;
            const response = await sendMessageAsync({action:"AI_DRAFT_ANSWER",job,question,requestId}).catch(() => null);
            if (requestId !== lastHandledRequestId) return;
            if (JSON.stringify(currentQuestion(el)) !== JSON.stringify(question)) continue;
            if (response?.answer) {
              const remember=capture(entry);
              if (insertTextIntoTarget(el,response.answer)) {
                remember();
                Object.assign(run.rows.get(el),{action:"ai-assisted",reason:"AI draft"});
                markAi(el);
                continue;
              }
            }
          }
          Object.assign(run.rows.get(el),{action:"missed",reason:"No supported draft"});
          highlightElement(el,"missed");
        }
      }
    }
    const rows = run.report.slice(firstRow);
    const count = action => rows.filter(row => row.action === action).length;
    const missedLabels = rows.filter(row => row.action === "missed").map(row => row.label);
    return {
      filled:count("filled"), leftForYou:count("left-for-you"), aiAssisted:count("ai-assisted"),
      aiSkippedOptions, skippedSafety:count("skipped-safety"), unsure:count("unsure"),
      missed:missedLabels.length, missedLabels
    };
  }

  const observationOptions = {
    childList:true, subtree:true, attributes:true,
    attributeFilter:["hidden","aria-hidden","inert","disabled","readonly","aria-disabled","aria-readonly","class","style"]
  };

  function startDynamicObserver(profile, settings, processedSet, run) {
    if (dynamicObserver) {
      dynamicObserver.disconnect();
      dynamicObserver = null;
    }
    if (dynamicObserverTimerId) {
      clearTimeout(dynamicObserverTimerId);
      dynamicObserverTimerId = null;
    }

    const rootTarget = document.body || document.documentElement;
    if (!rootTarget) return;

    let debounceTimer = null;
    let running = false;

    const scheduleScan = () => {
      if (debounceTimer) return;
      debounceTimer = setTimeout(async () => {
        debounceTimer = null;
        if (run.requestId !== lastHandledRequestId) return;
        if (running) return scheduleScan();
        running = true;
        try {
          const { entries } = scanPageFields(dynamicObserver);
          const newEntries = entries.filter((e) => !processedSet.has(e.el));
          if (!newEntries.length) return;
          const delta = await fillMatchedEntries(entries, profile, settings, processedSet, run);
          if (delta && lastSummary && run.requestId === lastHandledRequestId) {
            for (const k of ["filled","leftForYou","aiAssisted","aiSkippedOptions","skippedSafety","unsure","missed"]) lastSummary[k] += delta[k];
            lastSummary.missedLabels.push(...delta.missedLabels);
            if (delta.aiAssisted) showShadowToast(summaryText(lastSummary));
          }
        } catch {
          console.warn(LOG_PREFIX, "Dynamic observer fill failed.");
        } finally {
          running = false;
        }
      }, 260);
    };
    dynamicObserver = new MutationObserver((mutations) => {
      const hasAddedElements = mutations.some(
        (m) =>
          (m.type === "attributes" && !isUiOwned(m.target)) || m.type === "childList" &&
          Array.from(m.addedNodes).some(
            (node) => node.nodeType === 1 && !isUiOwned(node)
          )
      );
      if (hasAddedElements) scheduleScan();
    });

    dynamicObserver.observe(rootTarget, observationOptions);
    // Catch fields inserted by input/change handlers during the initial pass.
    scheduleScan();

    dynamicObserverTimerId = setTimeout(() => {
      if (dynamicObserver) {
        dynamicObserver.disconnect();
        dynamicObserver = null;
      }
      if (debounceTimer) clearTimeout(debounceTimer);
    }, 8000);
  }

  async function expandSections(profile,settings) {
    const rows=[];
    if (!settings.addAnother) return rows;
    const pattern=/^(?:\+\s*)?add(?: another)?(?: (education|experience|project|position|employer|school))?$/i;
    const groups={education:"education",school:"education",experience:"experience",position:"experience",employer:"experience",project:"projects"};
    const seen=new Set();
    for(const button of document.querySelectorAll('button[type="button"]')){
      const label=button.textContent.trim();
      const found=pattern.exec(label);
      if(!found || button.form || button.closest("form") || unsafeClick(button) || !isElementVisible(button)) continue;
      const section=button.closest("section,fieldset");
      const name=found[1]||cleanElementText(section?.querySelector("legend,h2,h3"));
      const group=groups[name.toLowerCase().replace(/s$/,"")];
      if(!group || seen.has(group)) continue;
      seen.add(group);
      const count=()=>Array.from((section||document).querySelectorAll("input,select,textarea")).filter(el=>el.name.startsWith(group+"[")).map(el=>el.name.split("]")[0]);
      const fields=scanPageFields().entries.filter(e=>!section || section.contains(e.el));
      const matches=globalThis.AutofillMatcher.matchFields(fields.map(e=>e.descriptor),profile,settings);
      const existing=Math.max(1,new Set(count()).size,...matches.filter(m=>m.key?.startsWith(group+".")).map(m=>m.sectionIndex+1));
      for(let i=existing;i<(profile[group]?.length||0);i++){
        if(!button.isConnected || button.form || button.closest("form") || unsafeClick(button) || button.textContent.trim()!==label || !isElementVisible(button)) break;
        const previous=scanPageFields().entries.length;
        button.click();
        rows.push({label,kind:"button",key:group,action:"filled",reason:"Added a section"});
        await sleep(100);
        if(scanPageFields().entries.length<=previous) break;
      }
    }
    return rows;
  }

  async function runAutofill(requestId) {
    if (requestId && requestId === lastHandledRequestId) {
      return (
        lastSummary || {
          ok: true,
          filled: 0,
          unsure: 0,
          missed: 0,
          missedLabels: [],
          fileInputCount: 0,
          resumeUrl: ""
        }
      );
    }
    if (requestId) {
      lastHandledRequestId = requestId;
      sendMessageAsync({
        action: "BG_FRAME_STARTED",
        requestId,
        frameInstanceId: FRAME_INSTANCE_ID
      }).catch(() => {});
    }

    let result;
    try {
      const data=await sendMessageAsync({action:"BG_FILL_DATA",requestId});
      if(!data) throw Error("Local storage unavailable. Retry Fill.");
      const {profile,settings}=data;
      if (requestId !== lastHandledRequestId) throw Error("Fill cancelled.");
      allowOverwrite=settings.overwriteExisting;
      highlightsEnabled=settings.highlightFields;
      const answers=await sendMessageAsync({action:"BG_ANSWERS",requestId});
      if (requestId !== lastHandledRequestId) throw Error("Fill cancelled.");
      savedAnswers=answers||[];

      clearAllHighlights();
      const added=await expandSections(profile,settings);
      if (requestId !== lastHandledRequestId) throw Error("Fill cancelled.");
      const { entries, fileInputs, skippedHidden = 0 } = scanPageFields();
      const processedSet = new WeakSet();

      historyEntries=[];
      const report=fileInputs.map(el=>({label:getLabelText(el)||"Upload",kind:"file",key:"",action:"skipped-safety",reason:"Manual upload"}));
      report.push(...added);
      for(let i=0;i<skippedHidden;i++) report.push({label:"Hidden or protected field",kind:"hidden",key:"",action:"skipped-safety",reason:"Excluded control"});
      const run = {report,submitted:new WeakSet(),rows:new WeakMap(),config:await getAiPublicConfig().catch(() => ({enabled:false})),requestId,calls:0};
      const res = await fillMatchedEntries(entries, profile, settings, processedSet, run);

      if (!res || requestId !== lastHandledRequestId) throw Error("Fill cancelled.");

      startDynamicObserver(profile, settings, processedSet, run);

      lastSummary = {
        ok: true,
        frameInstanceId: FRAME_INSTANCE_ID,
        report, filled: res.filled, leftForYou:res.leftForYou,
        aiEnabled:run.config.enabled,
        aiAssisted:res.aiAssisted,
        aiSkippedOptions:res.aiSkippedOptions,
        skippedSafety:res.skippedSafety + skippedHidden + fileInputs.length,
        unsure: res.unsure,
        missed: res.missed,
        missedLabels: res.missedLabels,
        fileInputCount: fileInputs.length,
        resumeUrl: profile?.links?.resumeUrl || ""
      };
      result = lastSummary;
    } catch (err) {
      console.warn(LOG_PREFIX, "runAutofill failed:", err);
      result = {
        ok: false,
        frameInstanceId: FRAME_INSTANCE_ID,
        filled: 0,
        unsure: 0,
        missed: 0,
        missedLabels: [],
        fileInputCount: 0,
        resumeUrl: "",
        error: err?.message || String(err)
      };
    }

    if (requestId) {
      sendMessageAsync({
        action: "BG_FRAME_RESULT",
        requestId,
        ...result
      }).catch(() => {});
    }

    return result;
  }

  async function fillSingleField(fieldKey,requestId) {
    try {
      const target =
        (lastContextTarget && lastContextTarget.isConnected ? lastContextTarget : null) ||
        getDeepActiveElement();

      if (!target || isUiOwned(target) || !target.matches("textarea,select,input[type=text],input:not([type]),input[type=email],input[type=tel],input[type=url],[contenteditable=true]")) {
        return { ok: false, error: "No editable field selected." };
      }

      const {profile,settings} = await sendMessageAsync({action:"BG_FILL_DATA",requestId});
      const entry = scanPageFields().entries.find(item => item.el === target);
      if (!entry || !safeEntry(entry) || ai.review(entry.descriptor) ||
          !["native","select","contenteditable"].includes(entry.kind)) {
        return { ok: false, error: "Cannot autofill this input type." };
      }

      const tag = target.tagName.toLowerCase();
      highlightsEnabled=settings.highlightFields;
      const names = globalThis.AutofillMatcher.resolveNameParts(profile?.personal);

      const lookup = {
        email: profile?.personal?.email || "",
        phone: profile?.personal?.phone || "",
        fullName: names.fullName,
        firstName: names.firstName,
        lastName: names.lastName,
        linkedin: profile?.links?.linkedin || "",
        github: profile?.links?.github || ""
      };

      if (!settings.overwriteExisting && hasCurrentValue(entry)) return {ok:false,error:"Field already filled."};
      const value = lookup[fieldKey] || "";
      if (!value) {
        return { ok: false, error: `No ${fieldKey} saved in active profile.` };
      }

      const remember=capture(entry);
      let ok = false;
      if (tag === "select") {
        ok = fillSelectElement(target, value);
      } else if (target.isContentEditable) {
        target.focus?.({ preventScroll: true });
        target.textContent = value;
        dispatchKeyAndInputEvents(target, value);
        ok = true;
      } else if (tag === "input" || tag === "textarea") {
        ok = fillNativeTextOrTextarea(target, value);
      }

      remember();
      if (ok) highlightElement(target, "filled");
      return { ok };
    } catch (err) {
      console.warn(LOG_PREFIX, "fillSingleField failed:", err);
      return { ok: false, error: err?.message || String(err) };
    }
  }

  function getPageContextInfo() {
    const h1 = document.querySelector("h1, h2");
    const headingText = h1 ? cleanElementText(h1, 100) : "";
    const ctx = globalThis.AutofillMatcher.extractJobContext(
      document.title || "",
      location.href || "",
      headingText
    );
    const { entries } = scanPageFields();
    return {
      title: document.title || "",
      url: location.href || "",
      company: ctx.company,
      role: ctx.role,
      fieldCount: entries.length,
      lastSummary
    };
  }

  // --- Isolated Shadow-DOM UI for Saved Answers Picker & Auto-detect Pill ---

  function ensureShadowUi() {
    if (uiHost && uiHost.isConnected && uiShadow) return uiShadow;
    if (!document.body) return null;

    uiHost = document.createElement("div");
    uiHost.dataset.autofillUi = "true";
    uiHost.style.cssText =
      "position:fixed;top:0;left:0;width:0;height:0;z-index:2147483647;pointer-events:none;";

    uiShadow = uiHost.attachShadow({ mode: "closed" });

    const style = document.createElement("style");
    style.textContent = `
      * { box-sizing: border-box; font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; }
      .af-pill {
        pointer-events: auto;
        position: fixed;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 6px 11px;
        border-radius: 999px;
        border: 1px solid #747e89;
        background: #101216;
        color: #f8fafc;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        box-shadow: 0 6px 18px rgba(15, 23, 42, 0.28);
        transition: transform 0.12s ease, background 0.12s ease;
      }
      .af-pill:hover { background: #30343b; transform: translateY(-1px); }
      .af-pill-close {
        margin-left: 4px;
        background: transparent;
        border: none;
        color: #bac4cf;
        cursor: pointer;
        font-size: 14px;
        line-height: 1;
        padding: 0 2px;
      }
      .af-pill-close:hover { color: #ffffff; }
      .af-autodetect {
        right: 18px;
        bottom: 18px;
      }
      .af-toast {
        pointer-events: auto;
        position: fixed;
        right: 18px;
        bottom: 58px;
        max-width: 300px;
        padding: 9px 13px;
        border-radius: 12px;
        border: 1px solid #334155;
        background: #101216;
        color: #f8fafc;
        font-size: 12px;
        line-height: 1.4;
        box-shadow: 0 8px 24px rgba(15, 23, 42, 0.3);
      }
      .af-picker {
        pointer-events: auto;
        color-scheme: light;
        position: fixed;
        width: 340px;
        max-width: calc(100vw - 24px);
        max-height: 360px;
        display: flex;
        flex-direction: column;
        background: #f3f7fb;
        color: #101216;
        border: 1px solid #dce3ea;
        border-radius: 18px;
        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.16);
        overflow: hidden;
      }
      .af-draft { padding: 8px 12px; display: grid; gap: 6px; flex-shrink: 0; }
      .af-draft input,.af-draft textarea { width: 100%; border: 1px solid #ccd5df; padding: 6px; border-radius: 6px; }
      .af-draft button { background:#154b87; border:none; color:white; border-radius:6px; padding:6px; cursor:pointer; margin-right:4px; }
      .af-draft button:disabled { opacity:.5; }
      .af-picker .af-pill-close { color: #46515f; }
      @media (prefers-reduced-motion: reduce) {
        .af-pill:hover, .af-pill { transition: none; transform: none; }
      }
      .af-picker-hdr {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 9px 12px;
        background: #fff;
        border-bottom: 1px solid #dce3ea;
        font-size: 12px;
        font-weight: 600;
      }
      .af-ctx-row {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 6px;
        padding: 8px 10px;
        border-bottom: 1px solid #dce3ea;
        background: #f3f7fb;
      }
      .af-ctx-input {
        width: 100%;
        padding: 5px 7px;
        border-radius: 6px;
        border: 1px solid #dce3ea;
        background: #fff;
        color: #101216;
        font-size: 11px;
      }
      .af-ans-list {
        overflow-y: auto;
        padding: 8px;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .af-ans-item {
        text-align: left;
        width: 100%;
        padding: 8px 10px;
        border-radius: 7px;
        border: 1px solid #dce3ea;
        background: #fff;
        color: #101216;
        cursor: pointer;
      }
      .af-ans-item:hover {
        border-color: #747e89;
        background: #edf3fa;
      }
      .af-ans-q {
        font-size: 12px;
        font-weight: 600;
        margin-bottom: 3px;
        color: #101216;
      }
      .af-ans-preview {
        font-size: 11px;
        color: #576372;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }
      .af-empty {
        padding: 12px;
        font-size: 12px;
        color: #576372;
        text-align: center;
      }
    `;
    uiShadow.appendChild(style);
    document.body.appendChild(uiHost);
    return uiShadow;
  }

  function removeAnswerPickerUi() {
    if (!uiShadow) return;
    uiShadow.querySelectorAll(".af-answer-trigger, .af-picker").forEach((n) => n.remove());
  }

  function positionNearElement(floatingEl, targetEl, width = 140) {
    const rect = targetEl.getBoundingClientRect();
    const top = Math.max(8, Math.min(window.innerHeight - 44, rect.top - 32));
    const left = Math.max(8, Math.min(window.innerWidth - width - 12, rect.right - width));
    floatingEl.style.top = `${Math.round(top)}px`;
    floatingEl.style.left = `${Math.round(left)}px`;
  }

  function insertTextIntoTarget(target, text, highlight = true) {
    if (!target || isLocked(target) || !isElementVisible(target) || ignored(buildQuickDescriptorForElement(target))) return false;
    if (target.isContentEditable) {
      target.focus?.({ preventScroll: true });
      target.textContent = text;
      dispatchKeyAndInputEvents(target, text);
    } else if (!fillNativeTextOrTextarea(target, text)) return false;
    if (highlight) highlightElement(target, "filled");
    return true;
  }

  function addDraftControls(picker,target,company,role) {
    const panel = document.createElement("div");
    panel.className = "af-draft";
    const hint = document.createElement("input");
    hint.placeholder = "Optional hint, e.g. mention my Go project";
    hint.maxLength = 256;
    const preview = document.createElement("textarea");
    preview.setAttribute("aria-label","Editable draft");
    preview.rows = 4;
    const status = document.createElement("small");
    status.setAttribute("role","status");
    const actions = document.createElement("div");
    const button = text => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = text;
      actions.append(btn);
      return btn;
    };
    const draft = button("\u2728 Draft with AI");
    const insert = button("Insert");
    const cancel = button("Cancel");
    insert.hidden = cancel.hidden = preview.hidden = true;
    let question;
    draft.onclick = async () => {
      const job = {...pageJob(),company:company.value.trim(),role:role.value.trim()};
      if (!job.company || !job.role) {
        status.textContent = "Enter the company and role above.";
        return;
      }
      question = currentQuestion(target);
      if (!question) {
        status.textContent = "Choose an empty, eligible question.";
        return;
      }
      status.textContent = "Drafting...";
      draft.disabled = insert.hidden = preview.hidden = true;
      cancel.hidden = false;
      const result = await sendMessageAsync({action:"AI_DRAFT_ANSWER",question,job:ai.job(job),hint:hint.value})
        .catch(() => null);
      draft.disabled = false;
      if (!result?.answer) {
        status.textContent = result?.error || "No supported answer. Review your profile.";
        highlightElement(target,"missed");
        return;
      }
      status.textContent = "Check every detail before inserting.";
      draft.textContent = "Regenerate";
      preview.value = result.answer;
      insert.hidden = preview.hidden = false;
    };
    insert.onclick = () => {
      if (!preview.value.trim() || preview.value.length > (question.maxChars ?? Infinity) ||
          preview.value.trim().split(/\s+/).length > (question.maxWords ?? Infinity) ||
          JSON.stringify(currentQuestion(target)) !== JSON.stringify(question)) {
        status.textContent = "Check the limit and make sure the question is still empty.";
        return;
      }
      const entry=scanPageFields().entries.find(e=>e.el===target);
      if(!entry || !safeEntry(entry)) return;
      const remember=capture(entry);
      if (!insertTextIntoTarget(target,preview.value)) {
        status.textContent = "This field rejected the draft.";
        return;
      }
      remember();
      markAi(target);
      removeAnswerPickerUi();
    };
    cancel.onclick = () => picker.remove();
    panel.append(hint,preview,actions,status);
    picker.append(panel);
  }

  async function openAnswerPickerPopover(targetEl) {
    const shadow = ensureShadowUi();
    if (!shadow) return;
    shadow.querySelectorAll(".af-picker").forEach((n) => n.remove());

    const answers=savedAnswers;
    const h1 = document.querySelector("h1, h2");
    const detected = globalThis.AutofillMatcher.extractJobContext(
      document.title || "",
      location.href || "",
      h1 ? cleanElementText(h1, 100) : ""
    );

    const picker = document.createElement("div");
    picker.className = "af-picker";

    const rect = targetEl.getBoundingClientRect();
    const top = Math.max(10, Math.min(window.innerHeight - 370, rect.bottom + 6));
    const left = Math.max(10, Math.min(window.innerWidth - 352, rect.left));
    picker.style.top = `${Math.round(top)}px`;
    picker.style.left = `${Math.round(left)}px`;

    const hdr = document.createElement("div");
    hdr.className = "af-picker-hdr";
    const titleSpan = document.createElement("span");
    titleSpan.textContent = "Insert Saved Answer";
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "af-pill-close";
    closeBtn.textContent = "×";
    closeBtn.setAttribute("aria-label", "Close saved answers picker");
    closeBtn.addEventListener("click", () => picker.remove());
    hdr.append(titleSpan, closeBtn);
    picker.appendChild(hdr);

    const ctxRow = document.createElement("div");
    ctxRow.className = "af-ctx-row";

    const companyInput = document.createElement("input");
    companyInput.className = "af-ctx-input";
    companyInput.type = "text";
    companyInput.placeholder = "{company}";
    companyInput.value = detected.company;
    companyInput.setAttribute("aria-label", "Company placeholder value");

    const roleInput = document.createElement("input");
    roleInput.className = "af-ctx-input";
    roleInput.type = "text";
    roleInput.placeholder = "{role}";
    roleInput.value = detected.role;
    roleInput.setAttribute("aria-label", "Role placeholder value");

    ctxRow.append(companyInput, roleInput);
    picker.appendChild(ctxRow);
    if ((await getAiPublicConfig()).enabled && currentQuestion(targetEl)) {
      addDraftControls(picker,targetEl,companyInput,roleInput);
      picker.style.overflowY = "auto";
    }

    const list = document.createElement("div");
    list.className = "af-ans-list";

    const renderList = () => {
      while (list.firstChild) list.removeChild(list.firstChild);
      if (!answers || answers.length === 0) {
        const empty = document.createElement("div");
        empty.className = "af-empty";
        empty.textContent = "No saved answers yet. Add templates in Extension Options.";
        list.appendChild(empty);
        return;
      }

      const ctx = { company: companyInput.value, role: roleInput.value };
      for (const item of answers) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "af-ans-item";

        const qEl = document.createElement("div");
        qEl.className = "af-ans-q";
        qEl.textContent = globalThis.AutofillMatcher.applyAnswerPlaceholders(
          item.question || "Saved template",
          ctx
        );

        const prevEl = document.createElement("div");
        prevEl.className = "af-ans-preview";
        const resolvedAnswer = globalThis.AutofillMatcher.applyAnswerPlaceholders(
          item.answer,
          ctx
        );
        prevEl.textContent = resolvedAnswer;

        btn.append(qEl, prevEl);
        btn.addEventListener("click", () => {
          const current=scanPageFields().entries.find(e=>e.el===targetEl);
          if(!current || !safeEntry(current) || (current.descriptor.hasValue && !allowOverwrite)) return;
          const remember=capture(current);
          if (!resolvedAnswer || !insertTextIntoTarget(targetEl, resolvedAnswer)) {
            showShadowToast("Check the answer and the field length limit.");
            return;
          }
          remember();
          removeAnswerPickerUi();
        });
        list.appendChild(btn);
      }
    };

    companyInput.addEventListener("input", renderList);
    roleInput.addEventListener("input", renderList);
    renderList();

    picker.appendChild(list);
    shadow.appendChild(picker);
  }

  function showAnswerTriggerForTarget(targetEl) {
    const shadow = ensureShadowUi();
    if (!shadow) return;
    removeAnswerPickerUi();
    activeTextareaTarget = targetEl;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "af-pill af-answer-trigger";
    btn.textContent = "Saved Answers";
    positionNearElement(btn, targetEl, 128);

    btn.addEventListener("mousedown", (e) => e.preventDefault());
    btn.addEventListener("click", () => {
      openAnswerPickerPopover(targetEl).catch(() => showShadowToast("Could not load saved answers."));
    });
    shadow.appendChild(btn);
  }

  function buildQuickDescriptorForElement(el) {
    const labelText = getLabelText(el);
    const parentText = getParentText(el);
    return {
      autocomplete: el.getAttribute?.("autocomplete") || "",
      tagName: el.tagName?.toLowerCase() || "",
      type: (el.type || "").toLowerCase(),
      role: (el.getAttribute?.("role") || "").toLowerCase(),
      isContentEditable: Boolean(el.isContentEditable),
      id: el.id || "",
      name: el.getAttribute?.("name") || "",
      placeholder: el.getAttribute?.("placeholder") || "",
      ariaLabel: el.getAttribute?.("aria-label") || "",
      ariaLabelledByText: getAriaLabelledByText(el),
      labelText,
      siblingText: getSiblingText(el),
      parentText
    };
  }

  function showShadowToast(text,summary=lastSummary) {
    const shadow = ensureShadowUi();
    if (!shadow) return;
    if (toastTimerId) {
      clearTimeout(toastTimerId);
      toastTimerId = null;
    }
    shadow.querySelectorAll(".af-toast").forEach((n) => n.remove());
    const toast = document.createElement("div");
    toast.className = "af-toast";
    toast.setAttribute("role", "status");
    toast.textContent = text;
    if (summary && window.top===window) {
      const details=document.createElement("details"), heading=document.createElement("summary");
      heading.textContent="Details";
      details.append(heading);
      details.ontoggle=()=>{if(details.open) clearTimeout(toastTimerId);};
      for (const row of summary.report) {
        const line=document.createElement("div");
        line.textContent=row.label+" - "+row.action+" ("+row.reason+")";
        details.append(line);
      }
      const undo=document.createElement("button");
      undo.type="button";
      undo.textContent="Undo";
      undo.onclick=async()=>{
        const res=await sendMessageAsync({action:"BG_UNDO"}).catch(()=>null);
        toast.textContent=res?.ok ? "Restored "+res.restored+", unable to restore "+res.failed : "Undo unavailable.";
      };
      toast.style.maxHeight="50vh";
      toast.style.overflow="auto";
      toast.append(undo,details);
    }
    shadow.appendChild(toast);
    toastTimerId = setTimeout(() => {
      toast.remove();
      toastTimerId = null;
    }, 5000);
  }

  async function maybeShowAutoDetectPill() {
    if (window.top !== window || autoDetectDismissed) return;
    try {
      const settings = await sendMessageAsync({action:"BG_SETTINGS"});
      if (!settings.autoDetectForms) return;

      const { entries } = scanPageFields();
      if (entries.length < 3) return;

      const shadow = ensureShadowUi();
      if (!shadow || shadow.querySelector(".af-autodetect")) return;

      const pill = document.createElement("div");
      pill.className = "af-pill af-autodetect";

      const actionSpan = document.createElement("button");
      actionSpan.type="button";
      actionSpan.style.cssText="border:none;background:none;color:inherit;font:inherit;cursor:pointer";
      actionSpan.textContent = "Autofill Form";
      actionSpan.addEventListener("click", async () => {
        try {
          const res = await sendMessageAsync({ action: "BG_FILL_ACTIVE_TAB" });
          if (res && res.ok) {
            const parts = [
              summaryText(res)
            ];
            if (Number(res.fileInputCount || 0) > 0) {
              parts.push("Upload resume manually.");
            }
            showShadowToast(parts.join(" · "),res);
          } else {
            showShadowToast(res?.error || "Could not autofill this page.");
          }
        } catch (err) {
          console.warn(LOG_PREFIX, "Floating autofill click failed:", err?.message || err);
          showShadowToast("Autofill failed on this page.");
        }
      });

      const closeBtn = document.createElement("button");
      closeBtn.type = "button";
      closeBtn.className = "af-pill-close";
      closeBtn.textContent = "×";
      closeBtn.setAttribute("aria-label", "Hide autofill button");
      closeBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        autoDetectDismissed = true;
        pill.remove();
      });

      pill.append(actionSpan, closeBtn);
      shadow.appendChild(pill);
    } catch (err) {
      console.warn(LOG_PREFIX, "Auto-detect check failed:", err?.message || err);
    }
  }

  // --- Event Listeners ---

  document.addEventListener(
    "contextmenu",
    (e) => {
      const pathTarget = e.composedPath ? e.composedPath()[0] : e.target;
      if (pathTarget && !isUiOwned(pathTarget)) {
        lastContextTarget = pathTarget;
      }
    },
    true
  );

  document.addEventListener(
    "focusin",
    (e) => {
      const target = e.composedPath ? e.composedPath()[0] : e.target;
      if (!target || isUiOwned(target)) return;

      const tag = target.tagName?.toLowerCase() || "";
      const role = (target.getAttribute?.("role") || "").toLowerCase();
      if (tag === "textarea" || target.isContentEditable || role === "textbox") {
        const desc = buildQuickDescriptorForElement(target);
        if (!ignored(desc) && globalThis.AutofillMatcher.isOpenQuestionDescriptor(desc)) {
          showAnswerTriggerForTarget(target);
          return;
        }
      }

      if (activeTextareaTarget && target !== activeTextareaTarget) {
        removeAnswerPickerUi();
        activeTextareaTarget = null;
      }
    },
    true
  );

  document.addEventListener(
    "mousedown",
    (e) => {
      const target = e.composedPath ? e.composedPath()[0] : e.target;
      if (target && !isUiOwned(target)) {
        if (uiShadow) {
          const picker = uiShadow.querySelector(".af-picker");
          if (picker && target !== activeTextareaTarget) {
            picker.remove();
          }
        }
      }
    },
    true
  );

  api.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || typeof message !== "object") return false;

    if (message.action === "CS_AI_PREVIEW") {
      const {entries}=scanPageFields();
      const matches=globalThis.AutofillMatcher.matchFields(entries.map(e=>e.descriptor),{});
      sendResponse({job:pageJob(),fields:candidates(entries,matches,100,[],message.overwrite).map(b=>b.field),questions:entries.map(questionFor).filter(Boolean)});
      return true;
    }
    if (message.action === "CS_FILL_FORM") {
      runAutofill(message.requestId)
        .then(sendResponse)
        .catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));
      return true;
    }

    if (message.action === "CS_FILL_SINGLE_FIELD") {
      fillSingleField(message.fieldKey,message.requestId)
        .then(sendResponse)
        .catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));
      return true;
    }

    if(message.action==="CS_UNDO"){undoFill().then(sendResponse);return true;}
    if(message.action==="CS_SUMMARY"){
      showShadowToast(summaryText(message.summary),message.summary);
      sendResponse({ok:true});
      return false;
    }
    if (message.action === "CS_CLEAR_HIGHLIGHTS") {
      clearAllHighlights();
      sendResponse({ ok: true });
      return false;
    }

    if (message.action === "CS_GET_PAGE_CONTEXT") {
      try {
        sendResponse(getPageContextInfo());
      } catch (err) {
        sendResponse({
          title: document.title || "",
          url: location.href || "",
          company: "",
          role: "",
          fieldCount: 0,
          lastSummary
        });
      }
      return false;
    }

    return false;
  });

  // Gentle delayed auto-detect check on document_idle (never auto-fills)
  setTimeout(() => {
    maybeShowAutoDetectPill();
  }, 500);
})();

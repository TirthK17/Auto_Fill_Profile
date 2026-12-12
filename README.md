# Job & Internship Autofill

A privacy-first, local-only Manifest V3 browser extension that stores your job & internship application details once and fills application forms across **Chrome, Edge, Brave, Opera, and Firefox** from a single codebase — **without ever auto-submitting forms**.

---

## Features

- **Multi-Profile Editor**: Manage separate profiles (e.g., *Internship*, *Full-time*) with personal details, schooling (10th/12th %), repeatable Education, Experience, and Projects sections, Skills chips, Links, and Job Preferences. Auto-saves locally with inline email, phone, and URL validation.
- **One-Click Multi-Frame Fill**: Trigger from the popup (**Fill this page**), keyboard shortcut (`Ctrl+Shift+F` / `Cmd+Shift+F`), or right-click menu (**Fill form with my details**). Fills all accessible frames including same-origin `about:blank` iframes and open Shadow DOM fields.
- **Framework-Friendly Engine**: Uses native property value setters and dispatches `focus`, `keydown`, `input`, `keyup`, `change`, and `blur` events for React, Angular, Vue, Workday, Greenhouse, Lever, Internshala, LinkedIn, Naukri, Google Forms, and Microsoft Forms.
- **Smart Highlighting & Summary**: Green outline = high-confidence fill, Yellow = unsure match, Red = missed required field. Auto-clears after 8 seconds, on field click, or via **Clear highlights**.
- **Single-Field Context Submenu**: Right-click any input → **Fill this field with...** (Email, Phone, Full Name, First Name, Last Name, LinkedIn, GitHub).
- **Saved Answers Picker**: Focus open-ended question textareas to insert reusable answers with `{company}` and `{role}` placeholders auto-detected from the page title.
- **Application Tracker**: Log applications directly from the popup or manage them in Options with search, status filters, sorting, and CSV export.
- **Backup & Restore**: Export/import all profiles, settings, answers, and applications as validated JSON with **Merge** or **Replace** options.
- **Safety Guarantees**: Never clicks Submit/Next buttons, never auto-submits, and skips passwords, OTPs, credit cards, CAPTCHAs, consent checkboxes, non-applicant fields (e.g. Father's Name), and hidden/off-screen honeypots.

---

## Folder Structure

```text
AutoFill/
├── manifest.json
├── background.js
├── content.js
├── popup.html
├── popup.css
├── popup.js
├── options.html
├── options.css
├── options.js
├── shared/
│   ├── storage.js
│   └── matcher.js
├── icons/
│   ├── icon16.png
│   ├── icon32.png
│   ├── icon48.png
│   └── icon128.png
├── test-form.html
└── README.md
```

---

## Installation

### Chrome, Edge, Brave, and Opera
1. Open the extensions page for your browser:
   - **Chrome**: `chrome://extensions`
   - **Edge**: `edge://extensions`
   - **Brave**: `brave://extensions`
   - **Opera**: `opera://extensions`
2. Enable **Developer mode** (top-right or top-left toggle).
3. Click **Load unpacked** and select this `AutoFill` folder.
4. *(Optional)* To test local `file://` HTML files like `test-form.html` directly without a local server, open the extension's **Details** page and enable **Allow access to file URLs**.
5. *(Optional)* Customize the keyboard shortcut if `Ctrl+Shift+F` conflicts with a browser find shortcut: open `chrome://extensions/shortcuts` (or your browser's shortcuts page).

### Firefox (121+)
1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…** and select `manifest.json` inside the `AutoFill` folder.
3. In Firefox MV3, grant site permission if prompted (right-click the extension icon → **Always Allow on All Sites**, or manage permissions in `about:addons` → **Permissions**).
4. **Permanent install in Firefox**: Temporary add-ons unload when Firefox restarts. Package the folder into a `.zip` (excluding dev files if desired) and sign it via [Mozilla Add-ons (AMO)](https://addons.mozilla.org/developers/) as an unlisted self-distributed `.xpi` (or use `web-ext sign`).

---

## How to Use

1. Click the **Autofill** extension icon → **Options** to fill in your profile details (your entries auto-save locally).
2. Navigate to any internship/job application form.
3. Fill the form using any of three triggers:
   - Popup → **Fill this page**
   - Keyboard shortcut: `Ctrl+Shift+F` (`Cmd+Shift+F` on macOS)
   - Right-click anywhere → **Fill form with my details**
4. Review highlighted fields (yellow = double-check, red = required field not matched).
5. Click inside any open-ended `<textarea>` and click **Saved Answers** to insert a `{company}` / `{role}` template.
6. Click **Log application** in the popup to record the job in your Application Tracker.

---

## Permissions Explained

| Permission | Why It Is Needed |
| --- | --- |
| `storage` | Stores your profiles, settings, saved answers, and application tracker locally in `storage.local`. Zero cloud sync or external servers. |
| `activeTab` | Allows triggering autofill and reading the active tab title/URL when you click the extension icon, shortcut, or context menu. |
| `scripting` | Checks whether the content script is already running in each frame and injects it into already-open tabs after install/reload. |
| `contextMenus` | Adds the right-click menu items (**Fill form with my details** and **Fill this field with...**). |
| `content_scripts (<all_urls>, all_frames, match_about_blank)` | Lets the matching engine detect and fill fields inside job portals and embedded ATS iframes (Greenhouse, Lever, Workday, etc.). |

No network requests, no telemetry, no remote code, and no analytics are ever executed.

---

## How to Test (`test-form.html`)

Serve the folder locally (recommended so all browsers behave identically):

```bash
python -m http.server 8080
```

Then open `http://localhost:8080/test-form.html`.

### Manual Test Checklist

- [ ] **Profile Setup**: Open Options, fill Personal, Education, Experience, Skills, Links (including Resume URL), and verify the `Saved` indicator updates and email/phone/URL validation flags bad input.
- [ ] **Popup & Profile Switcher**: Open popup, switch profiles, verify active selection persists across reopen.
- [ ] **One-Click Fill & Summary**: Click **Fill this page** on `test-form.html`. Verify:
  - First Name, Last Name, Email, Confirm Email, Country Code (`+91`), 10-digit Mobile, DOB, Gender, City, Pincode, Country, Education fields, Experience fields, Skills, Relocate radio, and `"I currently work here"` checkbox all fill.
  - React controlled input (`LinkedIn Profile URL`) displays `"Controlled state synced: ..."`.
  - Open Shadow DOM field (`GitHub Profile`) fills.
  - Custom ARIA combobox (`Work Authorization`) opens, waits for options, and selects the best match.
  - Embedded `<iframe>` (`Preferred Work Location`) fills (`all_frames` + `match_about_blank`).
  - Summary shows `Filled X, Unsure Y, Missed 1` and lists `"Unmapped Required Question"` plus `"Upload resume manually"` notice.
- [ ] **Security & Exclusions**: Confirm `Father's Name`, `Password`, `OTP`, `Card Number`, Terms checkbox, and all 4 hidden/off-screen honeypots remain **empty / unchecked**. Confirm the form is **never submitted**.
- [ ] **Highlight Clearing**: Confirm green/yellow/red outlines disappear when clicked, when clicking **Clear highlights**, or automatically after 8 seconds.
- [ ] **Dynamic Observer**: Click **Fill this page**, then within 8 seconds click **Add Dynamic Step Field**; confirm `Portfolio Website` fills automatically.
- [ ] **Single-Field Submenu**: Right-click an empty input → **Fill this field with...** → **Email**; confirm only that input fills.
- [ ] **Saved Answers Picker**: Click the `"Why do you want to join Acme Corp?"` textarea, click **Saved Answers**, confirm `{company}` resolves to `Acme Corp` and `{role}` resolves to `Software Engineer Intern`, and insert an answer.
- [ ] **Tracker & Backup**: Click **Log application** in popup, open **View Tracker** in Options, sort/filter/export CSV, and test **Export All Data (JSON)** + **Import (Merge / Replace)**.
- [ ] **Themes**: Switch between System, Light, and Dark in Options → Settings & Backup and verify both Options and Popup update.

---

## Known Limitations

- **File Uploads (`<input type="file">`)**: Browser security prevents extensions from programmatically setting file paths on `<input type="file">`. The extension detects file inputs and shows an `"Upload resume manually"` reminder (with your saved Resume URL if provided).
- **Closed Shadow DOM**: Only `open` Shadow DOMs can be inspected by content scripts (`element.shadowRoot` is `null` for `mode: "closed"` components).
- **Cross-Origin Restricted Frames / Browser Pages**: Browser internal pages (`chrome://`, `about:`), extension stores, and third-party CAPTCHA iframes block script execution by design.
- **Heavy Canvas / Non-DOM Editors**: Custom canvas-rendered widgets or third-party virtualized controls without standard inputs/ARIA roles cannot be filled automatically.
- **`file://` Local Testing**: Chromium browsers block content scripts on `file://` URLs unless **Allow access to file URLs** is enabled on the extension details page; serving `test-form.html` over `http://localhost` avoids this.

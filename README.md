# Job & Internship Autofill

This Manifest V3 extension stores application details in your browser and fills forms on **Chrome, Edge, Brave, Opera and Firefox 128+**. Matching runs locally. If you enable Gemini, selected profile and form data goes to Google. You review and submit each application yourself.

---

## Features

- **Multi-Profile Editor**: Manage separate profiles (e.g., *Internship*, *Full-time*) with personal details, schooling (10th/12th %), repeatable Education, Experience, and Projects sections, Skills chips, Links, and Job Preferences. Auto-saves locally with inline email, phone, and URL validation.
- **Profile dropdowns** cover gender, work authorization, country, notice period and discovery source. Choose Other to enter a custom value. For “Authorized - No sponsorship needed,” a direct work authorization question gets Yes and a sponsorship requirement question gets No. Review ambiguous questions and visa categories manually.
- **One-Click Multi-Frame Fill**: Trigger from the popup (**Fill this page**), keyboard shortcut (`Ctrl+Shift+F`, including Control on macOS), or right-click menu (**Fill form with my details**). Fills all accessible frames including same-origin `about:blank` iframes and open Shadow DOM fields.
- **Controlled inputs** use native setters and dispatch input and change events. Tests use hand-written fixtures that imitate common application forms. Individual sites can reject changes or replace controls.
- **Smart Highlighting & Summary**: Green outline = high-confidence fill, Yellow = unsure match, Red = missed or needs review. Auto-clears after 8 seconds, on field click, or via **Clear highlights**.
- **Single-Field Context Submenu**: Right-click any input → **Fill this field with...** (Email, Phone, Full Name, First Name, Last Name, LinkedIn, GitHub).
- **Saved Answers Picker**: Run Fill, then focus open-ended question textareas to insert reusable answers with `{company}` and `{role}` placeholders auto-detected from the page title.
- **Application Tracker**: Log applications directly from the popup or manage them in Options with search, status filters, sorting, and CSV export.
- **Backup & Restore** supports **Merge** and **Replace** for profiles, settings, saved answers and applications. The importer rejects duplicate IDs within a section and leaves omitted sections untouched. Replacing profiles can also update the active profile setting.
- **Safety checks** exclude Submit, Apply, Continue and Next controls. The extension does not submit forms. It filters passwords, OTPs, credit cards, CAPTCHAs, consent checkboxes, non-applicant fields (e.g. Father's Name), and hidden/off-screen honeypots.

---

## Folder Structure

The repository clones as `Auto_Fill_Profile/`. If your local folder is named `AutoFill/`, use that folder directly.

```text
Auto_Fill_Profile/
├── manifest.json
├── background.js
├── content.js
├── popup.html
├── popup.css
├── popup.js
├── options.html
├── options.css
├── options.js
├── options-ai.js
├── package.json
├── scripts/ai-smoke.js
├── tests/
├── shared/
│   ├── ai.js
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
3. Click **Load unpacked** and select the folder containing `manifest.json` (`Auto_Fill_Profile` by default).
4. *(Optional)* To test local `file://` HTML files like `test-form.html` directly without a local server, open the extension's **Details** page and enable **Allow access to file URLs**.
5. *(Optional)* Customize the keyboard shortcut if `Ctrl+Shift+F` conflicts with a browser find shortcut: open `chrome://extensions/shortcuts` (or your browser's shortcuts page).

### Firefox (128+)

Before publishing, replace `replace-before-publishing@example.invalid` in `manifest.json` with your permanent Firefox add-on ID. Existing publishers must keep their assigned ID for updates. Firefox versions with [built-in data consent](https://extensionworkshop.com/documentation/develop/firefox-builtin-data-consent/) request optional data permissions when you enable AI. These cover identifying details, page content and paths, location, compensation preferences and API authentication. No data collection is required for local filling.

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…** and select `manifest.json` inside the repository folder.
3. In Firefox MV3, grant site permission if prompted (right-click the extension icon → **Always Allow on All Sites**, or manage permissions in `about:addons` → **Permissions**).
4. **Permanent install in Firefox**: Temporary add-ons unload when Firefox restarts. Run `npm run package` and sign it via [Mozilla Add-ons (AMO)](https://addons.mozilla.org/developers/) as an unlisted self-distributed `.xpi` (or use `web-ext sign`).

---

## How to Use

1. Click the **Autofill** extension icon → **Options** to fill in your profile details (your entries auto-save locally).
2. Navigate to any internship/job application form.
3. Fill the form using any of three triggers:
   - Popup → **Fill this page**
   - Keyboard shortcut: `Ctrl+Shift+F` (`MacCtrl+Shift+F` in the manifest uses Control on macOS)
   - Right-click anywhere → **Fill form with my details**
4. Review highlighted fields (yellow = double-check, red = missed or needs review).
5. Click inside any open-ended `<textarea>` and click **Saved Answers** to insert a `{company}` / `{role}` template.
6. Click **Log application** in the popup to record the job in your Application Tracker.

---

## Permissions Explained

| Permission | Why It Is Needed |
| --- | --- |
| `storage` | Stores your profiles, settings, saved answers, and application tracker locally in `storage.local`. AI settings, usage and mapping cache also use local storage. No sync. |
| `activeTab` | Allows triggering autofill and reading the active tab title/URL when you click the extension icon, shortcut, or context menu. |
| `scripting` | Checks whether the content script is already running in each frame and injects it into already-open tabs after install/reload. |
| `contextMenus` | Adds the right-click menu items (**Fill form with my details** and **Fill this field with...**). |
| `content_scripts (<all_urls>, all_frames, match_about_blank)` | Lets the matching engine detect and fill fields inside job portals and embedded ATS iframes (Greenhouse, Lever, Workday, etc.). |
| Optional `https://generativelanguage.googleapis.com/*` | Requested from the AI tab when you enable Gemini. Used only by the background script. |

There are no required host permissions. Firefox optional data collection categories cover contact and profile information (personallyIdentifyingInfo), labels and questions (websiteContent), application origin and path (browsingActivity), address (locationInfo), compensation (financialAndPaymentInfo) and the Gemini API credential (authenticationInfo). The extension pages allow packaged scripts only. Backups are limited to 5 MB and checked before import.

Firefox 128 is the first release with [optional host permissions](https://github.com/mdn/browser-compat-data/blob/main/webextensions/manifest/optional_host_permissions.json). The minimum version keeps access to Google optional across browsers.

## Privacy

**No network requests unless you enable AI.** The extension has no telemetry, analytics or remote code. With AI off, matching and saved templates run locally. The same safety checks apply in both modes. Local matching can fill gender, nationality, work authorization and sponsorship from your saved profile. Gemini cannot answer sensitive questions. Unmapped sensitive questions stay empty and are marked red for your review. Never rely on field detection alone. Review the form before you submit it.

### Set up optional Gemini assistance

1. Create a key in [Google AI Studio](https://aistudio.google.com/apikey). Follow [Google's key guidance](https://ai.google.dev/gemini-api/docs/api-key) and restrict it to the Gemini API. Your key is stored **unencrypted in this browser profile**. Anyone with access to the profile may be able to read it. Free and paid tiers have different data handling. Check [Google's current terms](https://ai.google.dev/gemini-api/terms) before sharing personal data.
2. Open **Options > AI**, enter your key and choose or type a model ID. The default is `gemini-2.5-flash`. Turn on **Enable AI** and grant access to the single Google host. **Test Connection** sends one synthetic city field and a fictional profile to check the response schema.
3. Visit the application, return directly to Options in the same window and click **Preview what will be sent**. This local dry run shows the JSON request bodies for eligible fields on the most recently visited tab. It omits the key and cached mappings. Without frame access it can preview only the main document. Later page changes, dynamic fields and manual draft hints can change what is sent.
4. Click **Fill**. Local matching runs first. Gemini can help with remaining empty, unrecognized fields. Yellow AI-assisted results have a separate count. If the profile lacks evidence, enter the answer yourself. For example, save the actual discovery source in Job Preferences only if it applies to the application. A LinkedIn URL does not establish how you heard about a job.
5. For a long question, focus the field and open **Saved Answers > Draft with AI**. Supply missing company and role, optionally add a hint, then edit, regenerate, cancel or insert the preview. Drafts use first-person prose. Local checks compare sources, names, numbers, technologies and links with the available evidence. These checks can miss inaccuracies or reject valid answers. Review every draft. Automatic insertion during Fill is a separate opt-in and requires detected job context.

The API key is kept separately in `storage.local.aiSecret`. Older installations move the key out of AI preferences on startup. On [Chrome 140+ and compatible browsers](https://developer.chrome.com/docs/extensions/reference/api/storage), the extension restricts the entire local storage area to trusted contexts. [Firefox lacks this access control](https://github.com/mdn/browser-compat-data/blob/main/webextensions/api/storage.json). On every browser, content scripts request only the settings, active profile or answers needed for a task through background messages. The background limits profile and answers to a tab and a live Fill request. Use Fill once before opening saved templates. The page keeps them in memory until navigation. Options accepts a replacement key without displaying the stored one. Firefox and older Chromium versions may expose extension storage to extension content scripts.

### What leaves the browser

- The background sends requests only to Google's Gemini API over HTTPS. The key travels in the `x-goog-api-key` header. There is no extension server.
- Requests contain the origin and path without query or fragment, company, role, heading, and eligible field metadata such as labels, nearby text, required status and options. Drafts include the question, available length limits and optional hint. No page HTML, uploads or full form values are requested.
- The digest includes name, email, phone, city, state, country, education, experience, projects, skills, links, job preferences and saved answers as style examples. Date of birth, street address, pincode, nationality, alternate phone and 10th/12th percentages each require opt-in. Check descriptions, saved answers, URLs and free text for details you do not want shared. The switches apply to structured profile fields.
- The local mapping cache stores up to 500 validated mappings (text, checkbox state or option index, source path, confidence and timestamp) under hashed identifiers and expires after seven days by default. Changing the profile invalidates it. Drafts are never cached. AI settings, key, prompts, generated responses, cache and counters are excluded from JSON backups. Backups still contain your original profile and saved templates.
- The default batch size is 25 fields. Each Fill allows up to three logical requests across frames and dynamic updates. A retry counts toward the daily limit only. The local daily maximum is 200 requests, including connection tests and retries. You can reduce it in Options.

Turn off **Enable AI** to stop new requests and remove the permission. **Clear key** also disables AI and clears the mapping cache. Use **Clear AI cache** to discard mappings separately. Revoke a compromised key in AI Studio. To erase all local data, remove the extension from each browser profile, close application tabs and delete any downloaded backups or tracker files. This does not delete data Google already received.

---

## How to Test (`test-form.html`)

Serve the folder locally (recommended so all browsers behave identically):

```bash
python -m http.server 8080
```

Then open `http://localhost:8080/test-form.html`.

### Automated checks

With Node.js 24, run `npm ci` to install development tools, `npm test` for the Node regression suite and `npm run lint` for undefined and unused variable checks. For the browser test, install Chrome for Testing with `npx playwright install chromium --no-shell` and run `npm run test:e2e`. The tests serve offline fixtures on loopback ports 8089, 8091 and 8092, mocks the native permission decision and intercepts Gemini requests. No real API key is needed.

For a live schema check, set `GEMINI_API_KEY` in the process environment and optionally set `GEMINI_MODEL`. Run `npm run ai:smoke`. This separate Node command sends one synthetic request to Google, uses API quota and prints PASS or FAIL with the HTTP status and an allowlisted schema field name on HTTP 400. It refuses to run without a key. Keep secrets out of files and shell history.

### Manual Test Checklist

- [ ] **Profile Setup**: Open Options, fill Personal, Education, Experience, Skills, Links (including Resume URL), and verify the `Saved` indicator updates and email/phone/URL validation flags bad input.
- [ ] **Popup & Profile Switcher**: Open popup, switch profiles, verify active selection persists across reopen.
- [ ] **One-Click Fill & Summary**: Click **Fill this page** on `test-form.html`. Verify:
  - First Name, Last Name, Email, Confirm Email, Country Code (`+91`), 10-digit Mobile, DOB, City, Pincode, Country, Education fields, Experience fields, Skills, Relocate radio, and `"I currently work here"` checkbox all fill.
  - The LinkedIn field updates its input-event indicator. This checks native event handling only.
  - Open Shadow DOM field (`GitHub Profile`) fills.
  - Gender and Work Authorization fill from the saved profile. Criminal history stays empty and red.
  - Embedded `<iframe>` (`Preferred Work Location`) fills (`all_frames` + `match_about_blank`).
  - With AI enabled the summary shows `Filled X, AI-assisted Y, Unsure Z, Missed W` and lists `"Unmapped Required Question"` plus `"Upload resume manually"` notice.
- [ ] **Security & Exclusions**: Confirm `Father's Name`, `Password`, `OTP`, `Card Number`, Terms checkbox, and all 4 hidden/off-screen honeypots remain **empty / unchecked**. Confirm the form is **never submitted**.
- [ ] **Highlight Clearing**: Confirm green/yellow/red outlines disappear when clicked, when clicking **Clear highlights**, or automatically after 8 seconds.
- [ ] **Dynamic Observer**: Click **Fill this page**, then within 8 seconds click **Add Dynamic Step Field**; confirm `Portfolio Website` fills automatically.
- [ ] **Single-Field Submenu**: Right-click an empty input → **Fill this field with...** → **Email**; confirm only that input fills.
- [ ] **Saved Answers Picker**: Click the `"Why do you want to join Acme Corp?"` textarea, click **Saved Answers**, confirm `{company}` resolves to `Acme Corp` and `{role}` resolves to `Software Engineer Intern`, and insert an answer.
- [ ] **Tracker & Backup**: Click **Log application** in popup, open **View Tracker** in Options, sort/filter/export CSV, and test **Export All Data (JSON)** + **Import (Merge / Replace)**.
- [ ] **Themes**: Switch between System, Light, and Dark in Options → Settings & Backup and verify both Options and Popup update.

---

## Known Limitations

- **Multi-select menus** are left for manual entry to preserve existing selections. The extension also skips read-only controls and unavailable options.

- **Custom dropdowns** that load choices only after opening are reported as **AI skipped (options not visible)**. Choose manually. AI only selects from options visible during the scan.

- **File Uploads (`<input type="file">`)**: Browser security prevents extensions from programmatically setting file paths on `<input type="file">`. The extension detects file inputs and shows an `"Upload resume manually"` reminder (with your saved Resume URL if provided).
- **Closed Shadow DOM**: Only `open` Shadow DOMs can be inspected by content scripts (`element.shadowRoot` is `null` for `mode: "closed"` components).
- **Cross-Origin Restricted Frames / Browser Pages**: Browser internal pages (`chrome://`, `about:`), extension stores, and third-party CAPTCHA iframes block script execution by design.
- **Heavy Canvas / Non-DOM Editors**: Custom canvas-rendered widgets or third-party virtualized controls without standard inputs/ARIA roles cannot be filled automatically.
- **`file://` Local Testing**: Chromium browsers block content scripts on `file://` URLs unless **Allow access to file URLs** is enabled on the extension details page; serving `test-form.html` over `http://localhost` avoids this.

On Windows, Linux and ChromeOS the default is Ctrl+Shift+F. On macOS use Control+Shift+F (MacCtrl in the manifest). A browser conflict may require reassignment. The popup shows missing common profile fields, Fill empty only, the latest in-memory report and Undo. Undo preserves subsequent edits and reports controls that could not be restored. Reloading a page discards its history.

## Packaging 1.1.0

Run `npm run package` to create `job-autofill-1.1.0.zip` from the 18 runtime assets. Run `npx web-ext lint` for Firefox manifest and source validation. The Gecko ID is a placeholder and must be replaced before publication. See [manual checks](MANUAL_TEST.md), [privacy notice](PRIVACY.md) and [changes](CHANGELOG.md).

The golden form uses the profile in tests/forms.e2e.js. It covers 39 deterministic changes and five manual decisions. The fixture suite models common patterns, without guaranteeing compatibility with individual sites. Closed page shadow roots, inaccessible frames, custom controls with no reset action and late-rendering steps may require manual entry or another Fill. Only enable Add another on trusted sites. It targets explicit non-submit buttons outside forms.

Firefox lint reports three compatibility warnings with this shared manifest. Firefox uses background.scripts and ignores Chromium's background.service_worker. The two minimum-version warnings concern optional data_collection_permissions on desktop before Firefox 140 and Android before 142. The minimum stays at 128. Verify permission prompts on real browsers before publication.

Use YYYY-MM for a graduation month and year. A year alone supplies no month. Enter an explicit CGPA scale such as 8.9/10 to allow proportional conversions. Check the institution's grading rules before using a converted value. Years of experience uses merged date intervals and approximate elapsed years. Manual review is especially important for ambiguous date masks and custom controls.

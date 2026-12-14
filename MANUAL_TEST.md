# Release checklist

Use synthetic data. Repeat on Chrome, Edge, Brave, Opera and Firefox 128 and current Firefox. Record versions, platform, results and any inaccessible frames. Never submit a test application.

- [ ] Load the unpacked extension or load manifest.json temporarily in Firefox. Grant site access for the fixture. Verify AI starts off.
- [ ] Open Options. Enter the profile in tests/forms.e2e.js, check Saved, reload and check the values. Navigate by keyboard in both themes.
- [ ] Serve tests/fixtures on localhost. Open sample-job-application-form.html and use the actual toolbar popup. Expect 39 filled, 0 unsure, 0 missed and 5 left for you. Check sponsorship No and the authorization combobox.
- [ ] Check all textareas, resume, father, referral code, veteran, disability, convictions, consent, current job end date and traps remain untouched. Check network and console.
- [ ] Compare Details with the popup report. Undo and verify the custom selection is reported if it cannot be cleared. Test both empty-only and overwrite.
- [ ] Reload between tests of the pill, right-click menu, single-field menu and Ctrl+Shift+F (Control on macOS).
- [ ] Export, inspect and import JSON. Confirm AI settings, key and cache are absent. Try malformed and oversized backups.
- [ ] With a test key and permission, preview Gemini data first. With automatic drafting off, generate a draft, check the field stays empty until Insert, then clear the key, disable AI and verify requests stop.
- [ ] Before signing, replace the placeholder Gecko ID with the assigned permanent ID. Inspect the packaged ZIP.

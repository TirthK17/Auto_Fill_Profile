"use strict";
const { chromium } = require("playwright");
const http = require("node:http");
const fs = require("node:fs");
const assert = require("node:assert/strict");

async function run() {
  const server = http.createServer((req, res) => {
    if (!/^\/[\w-]+\.html$/.test(req.url)) return res.writeHead(204).end();
    res.setHeader("Content-Type", "text/html");
    res.end(fs.readFileSync("tests/fixtures"+req.url));
  });
  server.listen(8091, "127.0.0.1");
  const second=http.createServer(server.listeners("request")[0]).listen(8092,"127.0.0.1");
  let ctx;
  try {
    const root = process.cwd();
    ctx = await chromium.launchPersistentContext("", {
      channel: process.env.CHROME || "chromium",
      headless: true,
      args: [
        "--headless=new",
        "--load-extension=" + root,
        "--disable-extensions-except=" + root,
        "--disable-background-networking",
        "--no-first-run",
        "--host-resolver-rules=MAP generativelanguage.googleapis.com ~NOTFOUND"
      ]
    });
    const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker", { timeout: 8000 }));
    const extension = new URL(sw.url()).host;
    const options = await ctx.newPage();
    await options.goto("chrome-extension://" + extension + "/options.html#ai");
    await options.locator("#enabled").waitFor();

    await options.setViewportSize({width:360,height:800});
    await options.emulateMedia({colorScheme:"dark"});
    await options.click('[data-tab="profiles"]');
    const unlabelled=await options.locator("input,textarea,select").evaluateAll(els=>els.filter(el=>!el.labels.length&&!el.getAttribute("aria-label")&&!el.getAttribute("aria-labelledby")).map(el=>el.id||el.placeholder));
    assert.deepEqual(unlabelled,[]);
    assert.ok(await options.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    const height=()=>options.evaluate(()=>document.documentElement.scrollHeight);
    const before=await height();
    await options.selectOption("#pGender","Other");
    assert.equal(await height(),before);
    await options.fill("#pEmail","bad");
    await options.waitForTimeout(600);
    assert.match(await options.textContent("#saveIndicator"),/Saved/);
    assert.equal(await options.getAttribute("#pEmail","aria-invalid"),"true");
    await options.focus('[data-tab="profiles"]');
    await options.keyboard.press("ArrowRight");
    assert.equal(await options.getAttribute('[data-tab="answers"]',"aria-selected"),"true");
    const popup=await ctx.newPage();
    await popup.goto("chrome-extension://"+extension+"/popup.html");
    await popup.waitForSelector("#completeness");
    assert.ok(await popup.isChecked("#emptyOnly"));
    assert.match(await popup.textContent("#missing"),/phone/i);
    const waitForOverwrite=async expected=>{
      await popup.waitForFunction(()=>!document.querySelector("#emptyOnly")?.disabled);
      for(let i=0;i<40;i++){
        if((await popup.evaluate(()=>globalThis.AutofillStorage.getSettings())).overwriteExisting===expected) return;
        await popup.waitForTimeout(25);
      }
      assert.equal((await popup.evaluate(()=>globalThis.AutofillStorage.getSettings())).overwriteExisting,expected);
    };
    await popup.uncheck("#emptyOnly");
    await waitForOverwrite(true);
    await popup.check("#emptyOnly");
    await waitForOverwrite(false);
    await popup.close();
    await options.reload();
    await options.waitForSelector("#answerSearch");
    const profile={
      personal:{firstName:"Asha",lastName:"Patel",preferredName:"Ash",email:"asha@example.com",phone:"+919876543210",dob:"2003-08-15",gender:"Female",nationality:"Indian",city:"Vadodara",state:"Gujarat",country:"India",pincode:"390001",address:"12 Alkapuri Road"},
      links:{linkedin:"https://linkedin.com/in/asha",github:"https://github.com/asha",portfolio:"https://asha.example",leetcode:"https://leetcode.com/asha"},
      education:[{college:"MSU Baroda",degree:"B.Tech / B.E.",branch:"Computer Science",startYear:"2022",gradYear:"2026",cgpa:"8.9"}],
      tenthPercentage:"91",twelfthPercentage:"88",experience:[{company:"Acme Labs",role:"SDE Intern",current:true,startDate:"2025-05-01"}],
      skills:["Python","Go","React"],preferences:{noticePeriod:"30 days",expectedCTC:"40000",preferredLocation:"Bengaluru",willingToRelocate:"Yes",workAuthorization:"Authorized - No sponsorship needed",discoverySource:"LinkedIn",availableFrom:"2027-06-01"}
    };
    const save=p=>options.evaluate(p=>globalThis.AutofillStorage.saveProfiles([p]),p);
    await save(profile);
    const errors=[], outbound=[];
    ctx.on("request",r=>{if(/^https?:/.test(r.url())&&!/^http:\/\/127\.0\.0\.1:809[12]\//.test(r.url()))outbound.push(new URL(r.url()).hostname);});
    const page=await ctx.newPage();
    page.on("pageerror",err=>errors.push(err.message));
    page.on("console",msg=>{if(msg.type()==="error")errors.push(msg.type());});
    const open=name=>page.goto("http://127.0.0.1:8091/"+name+".html");
    const send=(action="BG_FILL_TAB")=>options.evaluate(async action=>{
      const [tab]=await globalThis.chrome.tabs.query({active:true,currentWindow:true});
      return globalThis.chrome.runtime.sendMessage({action,tabId:tab.id});
    },action);
    await save({...profile,preferences:{discoverySource:"Local meetup",noticePeriod:"30 days"}});
    await open("sources");
    const sources=await send();
    assert.equal(await page.inputValue("#custom"),"Local meetup");
    assert.equal(await page.inputValue("#free"),"Local meetup");
    assert.ok(await page.isChecked("[value=meetup]"));
    assert.equal(await page.inputValue("[aria-label='First name']"),"");
    assert.equal(await page.inputValue("[type=date]"),"");
    assert.ok(sources.missedLabels.includes("Available from"));
    assert.ok(await page.locator("#protected input").evaluateAll(els=>els.every(el=>el.type==="checkbox"?!el.checked:!el.value)));
    const year=new Date().getFullYear();
    const history={...profile,personal:{...profile.personal,middleName:"K"},education:[{...profile.education[0],gradYear:"2026-06",cgpa:"8.9/10"},{college:"Second"}],
      experience:[{company:"First",startDate:"2020-01-01",endDate:"2020-01-01"},{...profile.experience[0],startDate:(year-1)+"-01-01"}],projects:[{title:"Atlas"},{title:"Nova"}]};
    await save(history);
    for(const [name,expected] of Object.entries({
      widgets:["Asha K Patel","K","India",""],
      dates:["15/08/2003","15-08-2003","08/15/2003","15082003","August","15","2003","June","2026"],
      phone:["India (+91)","9876543210","9876543210"],
      async:["Vadodara","MSU Baroda"],
      history:["Acme Labs","SDE Intern","1","1-3","3.56","89",true,false,true,false],
      repeat:["MSU Baroda","Second","First","Acme Labs","Atlas"],
      labels:["Asha","Patel","asha@example.com","Vadodara","Asha","Patel","Asha","asha@example.com"]
    })){
      await open(name);
      const res=await send();
      const values=()=>page.locator("input,select").evaluateAll(els=>els.filter(el=>!el.closest("#protected")).map(el=>el.type==="checkbox"?el.checked:el.value));
      assert.deepEqual(await values(),expected,name);
      if(name==="widgets"){
        for(const id of ["full","country"])for(const ev of ["input","change"])assert.equal(await page.getAttribute("#"+id,"data-"+ev),id==="full"?expected[0]:"India");
        assert.ok(!await page.evaluate(()=>window.advanced));
        await page.evaluate(()=>document.querySelector("#step").hidden=false);
        assert.equal((await options.evaluate(async()=> (await globalThis.AutofillStorage.getActiveProfile()).personal.email)),"asha@example.com");
        await send();
        assert.equal(await page.inputValue("#step input"),"asha@example.com");
      }
      if(name==="phone")assert.equal(await page.textContent("button"),"India (+91)");
      if(name==="async"){
        assert.equal(await page.getAttribute("[aria-controls=cities]","data-chosen"),"yes");
        assert.equal(await page.getAttribute("[aria-controls=schools]","data-chosen"),null);
        assert.ok(res.unsure);
      }
      if(name==="repeat"){
        await options.evaluate(()=>globalThis.AutofillStorage.saveSettings({addAnother:true}));
        await page.reload();
        const repeated=await send();
        assert.deepEqual(await values(),[...expected,"Nova"]);
        assert.equal(repeated.report.filter(r=>r.kind==="button").length,1);
        await send();
        assert.deepEqual(await values(),[...expected,"Nova"]);
        await options.evaluate(()=>globalThis.AutofillStorage.saveSettings({addAnother:false}));
      }
      for(const frame of page.frames()){
        if(frame!==page.mainFrame())assert.equal(await frame.inputValue("body > input"),"Asha");
        assert.ok(await frame.locator("#protected input").evaluateAll(els=>els.length===4&&els.every(el=>el.type==="checkbox"?!el.checked:!el.value)));
      }
      assert.deepEqual(errors,[],name);
    }
    await save({...profile,experience:[{description:"Built resilient tools"}],preferences:{expectedCTC:"$40,000"}});
    await open("limits");
    const limits=await send();
    assert.deepEqual(await page.locator("body>input,body>textarea").evaluateAll(els=>els.map(el=>el.value)),["40000","$40,000","","","","Built",""]);
    assert.equal(limits.missed,4);
    assert.ok(limits.unsure);
    assert.ok(await page.locator("#protected input").evaluateAll(els=>els.every(el=>el.type==="checkbox"?!el.checked:!el.value)));
    await save(profile);
    await options.evaluate(()=>globalThis.AutofillStorage.saveSettings({highlightFields:false}));
    await open("guards");
    const guards=await send();
    assert.equal(await page.frameLocator("iframe").locator("body > input").inputValue(),"");
    assert.deepEqual(await page.locator("#protected input,#protected select,#protected [role=textbox]").evaluateAll(els=>
      els.filter(el=>el.value || el.textContent && el.matches("[role=textbox]")).map(el=>el.getAttribute("aria-label"))),[]);
    assert.equal(await page.inputValue("#auth"),"Yes");
    assert.deepEqual(await page.locator("#multi option:checked").allTextContents(),["France","Spain"]);
    assert.ok(guards.missedLabels.includes("Mystery field"));
    assert.equal(guards.missed,guards.report.filter(r=>r.action==="missed").length);
    assert.equal(guards.leftForYou,guards.report.filter(r=>r.action==="left-for-you").length);
    await page.waitForFunction(()=>document.querySelector("#host").shadowRoot.querySelector("input")?.value==="Patel");
    await page.evaluate(()=>{
      const city = document.createElement("input");
      city.placeholder="City";
      document.querySelector("#host").shadowRoot.append(city);
    });
    await page.waitForFunction(()=>document.querySelector("#host").shadowRoot.querySelector("[placeholder=City]").value==="Vadodara");
    assert.equal(await page.locator("[data-autofill-highlight]").count(),0);
    await page.fill("#first","Manual");
    const restored=await send("BG_UNDO");
    assert.equal(restored.failed,1);
    assert.equal(await page.inputValue("#first"),"Manual");
    assert.equal(await page.inputValue("#host input"),"");
    assert.equal(await page.inputValue("#auth"),"");
    await options.evaluate(()=>globalThis.AutofillStorage.saveSettings({highlightFields:true}));
    await open("sample-job-application-form");
    const result=await send();
    const golden=async()=>{
      const actual=await page.evaluate(()=>Object.fromEntries([...document.querySelectorAll("input,textarea,select")].filter(el=>el.id!=="extra"&&(el.type!=="radio"||el.checked)).map(el=>[el.id||el.name,el.type==="checkbox"?el.checked:el.value])));
      assert.deepEqual(actual,{first_name:"Asha",last_name:"Patel",preferred_name:"Ash",dob:"2003-08-15",email:"asha@example.com",mobile_no:"9876543210",phone_cc:"+91",nationality:"Indian",gender_sel:"Female",addr1:"12 Alkapuri Road",city:"Vadodara",state:"Gujarat",country:"India",pin:"390001",...profile.links,college_1:"MSU Baroda",degree_1:"B.Tech / B.E.",branch_1:"Computer Science",start_1:"2022",grad_1:"2026",cgpa_1:"8.9",tenth:"91",twelfth:"88",company_1:"Acme Labs",role_1:"SDE Intern",exp_start_1:"2025-05-01",exp_end_1:"",current_1:true,exp_desc_1:"",skills:"Python, Go, React",notice:"30 days",start_date:"2027-06-01",ctc:"40000",pref_loc:"Bengaluru",relocate:"Yes",sponsorship:"No",source:"LinkedIn",resume:"",q_why:"",q_project:"",q_strength:"",q_cover:"",veteran:"",disability:"",father_name:"",emp_ref:"",agree_terms:false,agree_contact:false,website_hp:"",url_confirm:"",fax:""});
      assert.equal(await page.textContent("#workAuthCombo"),profile.preferences.workAuthorization);
    };
    await golden();
    assert.equal(result.filled,39);
    assert.equal(result.leftForYou,5);
    assert.equal(result.missed,0);
    assert.equal(result.report.filter(r=>r.action==="filled").length,39);
    assert.ok(!/asha@example|987654|Alkapuri|Patel/i.test(JSON.stringify(result.report)));
    const undo=await send("BG_UNDO");
    assert.equal(undo.restored,38,JSON.stringify(undo));
    assert.equal(undo.failed,1);
    assert.equal(await page.locator("input:checked").count(),0);
    assert.equal(await page.inputValue("#first_name"),"");
    assert.equal(await page.inputValue("#source"),"");
    await page.fill("#first_name","Manual");
    await send();
    assert.equal(await page.inputValue("#first_name"),"Manual");
    const overwrite=v=>options.evaluate(overwriteExisting=>globalThis.AutofillStorage.saveSettings({overwriteExisting}),v);
    await overwrite(true);
    await send();
    assert.equal(await page.inputValue("#first_name"),"Asha");
    await send("BG_UNDO");
    assert.equal(await page.inputValue("#first_name"),"Manual");
    await overwrite(false);
    await page.reload();
    await page.evaluate(()=>document.querySelector("#source").insertAdjacentHTML("afterend",'<input aria-label="Other source" id="custom">'));
    await save({...profile,preferences:{discoverySource:"Local meetup"}});
    await send();
    assert.equal(await page.inputValue("#source"),"Other");
    assert.equal(await page.inputValue("#custom"),"Local meetup");
    await save(profile);
    assert.deepEqual(errors,[]);
    assert.deepEqual(outbound,[]);
    await page.reload();
    await page.evaluate(()=>document.body.insertAdjacentHTML("afterbegin",'<input id="extra" aria-label="Home base">'));
    await sw.evaluate(()=>{globalThis.chrome.permissions.contains=async()=>true;});
    await options.evaluate(()=>globalThis.AutofillStorage.saveAiConfig({apiKey:"test-key",enabled:true}));
    let unsafe=false;
    await ctx.route("https://generativelanguage.googleapis.com/**",async route=>{
      const body=route.request().postDataJSON();
      const data=JSON.parse(body.contents[0].parts[0].text.slice(11,-12));
      if(/veteran|disability|convicted|agree_terms|agree_contact|sponsorship|father.s name|certify|test-key/i.test(JSON.stringify(data))) unsafe=true;
      const result=data.fields?data.fields.map(f=>({id:f.id,text:f.ariaLabel==="Home base"?"Vadodara":null,checked:null,optionIndex:null,source:f.ariaLabel==="Home base"?"personal.city":"none",confidence:1})):
        {answer:"I worked at Acme Labs.",sources:["experience[0].company"]};
      await route.fulfill({json:{candidates:[{content:{parts:[{text:JSON.stringify(result)}]}}]}});
    });
    const assisted=await send();
    const exported=await options.evaluate(()=>globalThis.AutofillStorage.exportAllData());
    assert.doesNotMatch(JSON.stringify(exported),/aiConfig|aiSecret|aiCache|test-key/);
    await golden();
    assert.equal(assisted.filled,39);
    assert.equal(assisted.aiAssisted,1,JSON.stringify([assisted.aiEnabled,assisted.report.find(r=>r.label==="Home base"),outbound,errors]));
    assert.equal(await page.inputValue("#extra"),"Vadodara");
    const cdp = await ctx.newCDPSession(page);
    async function clickShadow(text) {
      for (let i = 0; i < 25; i++) {
        const { nodes } = await cdp.send("DOM.getFlattenedDocument", { depth: -1, pierce: true });
        const label = nodes.find(
          (n) =>
            n.nodeType === 3 &&
            n.nodeValue.endsWith(text) &&
            nodes.find((p) => p.nodeId === n.parentId)?.nodeName === "BUTTON"
        );
        if (label) {
          try {
            const { model } = await cdp.send("DOM.getBoxModel", { nodeId: label.parentId });
            const [x, y, , , x2, y2] = model.content;
            return page.mouse.click((x + x2) / 2, (y + y2) / 2);
          } catch {
            /* Wait for the button to become visible. */
          }
        }
        await page.waitForTimeout(100);
      }
      throw Error("Missing picker control " + text);
    }
    await cdp.send("DOM.enable");
    await page.click("#q_why");
    await clickShadow("Saved Answers");
    await clickShadow("Draft with AI");
    await page.waitForTimeout(500);
    assert.equal(await page.inputValue("#q_why"),"");
    await clickShadow("Insert");
    assert.equal(await page.inputValue("#q_why"),"I worked at Acme Labs.");
    await page.fill("#extra","Manual");
    await send();
    assert.equal(await page.inputValue("#extra"),"Manual");
    await overwrite(true);
    await send();
    assert.equal(await page.inputValue("#extra"),"Vadodara");
    await send("BG_UNDO");
    assert.equal(await page.inputValue("#extra"),"Manual");
    assert.equal(unsafe,false);
    assert.deepEqual(errors,[]);
    console.log("Golden form",result.filled,"filled",result.unsure,"unsure",result.missed,"missed");
  } finally {await ctx?.close();second.close();server.close();}
}
run().catch(err=>{console.error(err);process.exitCode=1;});

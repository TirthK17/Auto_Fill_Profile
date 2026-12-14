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
    ctx.on("request",r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith("http://127.0.0.1:8091/"))outbound.push(new URL(r.url()).hostname);});
    const page=await ctx.newPage();
    page.on("pageerror",err=>errors.push(err.message));
    page.on("console",msg=>{if(msg.type()==="error")errors.push(msg.type());});
    const open=name=>page.goto("http://127.0.0.1:8091/"+name+".html");
    const send=(action="BG_FILL_TAB")=>options.evaluate(async action=>{
      const [tab]=await globalThis.chrome.tabs.query({active:true,currentWindow:true});
      return globalThis.chrome.runtime.sendMessage({action,tabId:tab.id});
    },action);
    await open("sample-job-application-form");
    const result=await send();
    const golden=async()=>{
      const actual=await page.evaluate(()=>Object.fromEntries([...document.querySelectorAll("input,textarea,select")].filter(el=>el.type!=="radio"||el.checked).map(el=>[el.id||el.name,el.type==="checkbox"?el.checked:el.value])));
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
    console.log("Golden form",result.filled,"filled",result.unsure,"unsure",result.missed,"missed");
  } finally {await ctx?.close();server.close();}
}
run().catch(err=>{console.error(err);process.exitCode=1;});

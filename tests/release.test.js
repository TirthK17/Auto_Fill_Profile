const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const M=require("../shared/matcher");
const S=require("../shared/storage");
const match=(labelText,p={},type="text",extra={})=>M.matchFields([{labelText,type,...extra}],p)[0];
test("every profile leaf has a matcher rule",()=>{
 const keys=new Set([...fs.readFileSync("shared/matcher.js","utf8").matchAll(/key: "([\w.]+)"/g)].map(m=>m[1]));
 function walk(obj,prefix=""){
 for(const [k,v] of Object.entries(obj)){
 if(["profileName","id"].includes(k))continue;
 if(v && typeof v==="object" && k!=="skills")walk(Array.isArray(v)?v[0]:v,prefix+k+".");
 else assert.ok(keys.has(prefix+k),prefix+k);
 }}
 walk(S.createEmptyProfile());
});
test("discovery, preferred name and availability",()=>{
 const p=S.normalizeProfile({personal:{firstName:"Asha",lastName:"Patel"},preferences:{noticePeriod:"30 days",discoverySource:"Referral"}});
 for(const l of ["How did you hear about us","Where did you find this role","Where did you learn about us","How did you find out","Source of application","Referral source"])assert.equal(match(l,p).value,"Referral",l);
 for(const l of ["Preferred name","Nickname","Known as","Name you go by","Chosen name"])assert.equal(match(l,p).value,"Asha");
 assert.equal(match("Earliest start date",p,"date").action,"missed");
 assert.equal(match("Available from",p).value,"30 days");
 p.preferences.availableFrom="2027-06-01";
 assert.equal(match("When can you start",p,"month").value,"2027-06");
 for(const [x,y] of [["Company website","Careers page"],["Referral","Employee referral"],["Indeed","Job board"],["Campus","College placement"],["Twitter","Social media"]])assert.ok(M.findBestOptionMatch(x,[{text:y}]));
});

test("profile leaf fuzz and name spacing",()=>{
 for(const bad of [undefined,null," undefined ","null","[object Object]",{},["null"]]){
   const p=S.createEmptyProfile();
   function corrupt(o){for(const k of Object.keys(o)){
     if(k==="skills")o[k]=[bad];
     else if(typeof o[k]==="object") corrupt(o[k]);
     else o[k]=bad;
   }}
   corrupt(p);
   assert.doesNotMatch(JSON.stringify(S.normalizeProfile(p)),/undefined|null|object Object/i);
 }
 assert.equal(S.normalizeProfile({personal:{firstName:"  dE  la "}}).personal.firstName,"dE  la");
});
test("option boundaries and geography",()=>{
 for(const [x,y] of [["No","Not applicable"],["Male","Female"],["India","Indiana"],["Yes","No, I am not"]])assert.equal(M.findBestOptionMatch(x,[{text:y}]),null);
 for(const [x,y] of [["Yes","Yes, I am willing to relocate"],["No","No, I am not"],["California","CA"],["TX","Texas"],["Gujarat","GJ"],["MH","Maharashtra"],["India","IN"],["+91","India (+91)"]])assert.ok(M.findBestOptionMatch(x,[{text:y}]),x);
 assert.equal(match("Do you require sponsorship?",{preferences:{workAuthorization:"Authorized"}}).value,"No");
});
test("URLs and mismatches",()=>{
 for(const [key,host,wrong] of [["linkedin","linkedin.com","github.com"],["github","github.com","linkedin.com"],["leetcode","leetcode.com","github.com"]]){
   assert.equal(match(key,{links:{[key]:host+"/a"}}).value,"https://"+host+"/a");
   assert.equal(match(key,{links:{[key]:"https://"+wrong+"/a"}}).value,"");
 }
});

test("draft claims must be supported sentence by sentence",()=>{
 const ai=require("../shared/ai"), p={projects:[{title:"Atlas"}]};
 const check=answer=>ai.validateDraft({answer,sources:["projects[0].title"]},p,{label:"Describe a project"});
 for(const s of ["I built award-winning Atlas.","I led a team of engineers on Atlas.","I built Atlas. I improved delivery."])assert.equal(check(s),null);
 assert.equal(check("I built Atlas."),"I built Atlas.");
});
test("safe 400 diagnostic",()=>{
 const {schemaField}=require("../scripts/ai-smoke");
 assert.equal(schemaField({error:{message:"generation_config.response_schema.items.properties[optionIndex].nullable key=private"}}),"optionIndex");
 assert.equal(schemaField({error:{message:"private value"}}),"unknown");
});
test("extension CSP and safe DOM sinks",()=>{
 const manifest=require("../manifest.json");
 assert.equal(manifest.content_security_policy.extension_pages,"script-src 'self'; object-src 'none'; base-uri 'none'");
 for(const dir of [".","shared"])for(const file of fs.readdirSync(dir).filter(f=>/\.(js|html)$/.test(f)&&f!=="test-form.html")){
  const source=fs.readFileSync(dir+"/"+file,"utf8");
  assert.doesNotMatch(source,/\beval\s*\(|new\s+Function|innerHTML|<script[^>]+src=["'](?:https?:)?\/\/|\.src\s*=\s*["']https?:/i,file);
 }
 assert.match(fs.readFileSync("content.js","utf8"),/attachShadow\(\{ mode: "closed"/);
});
test("backup size, nested schema and prototype keys",()=>{
 for(const p of [{profiles:[{personal:{email:{}}}]},{profiles:[{education:[3]}]},{answers:[{question:123}]},{settings:{overwriteExisting:"false"}},{profiles:[],extra:"x".repeat(5242880)}])assert.equal(S.validateImportPayload(p).valid,false);
 const clean=S.validateImportPayload(JSON.parse('{"profiles":[{"personal":{"__proto__":{"x":1},"firstName":"A"}}]}'));
 assert.ok(clean.valid);
 assert.doesNotMatch(JSON.stringify(clean.normalized),/__proto__|aiSecret|aiConfig|aiCache/);
});

test("dark theme text contrast",()=>{
 const css=fs.readFileSync("shared/interface.css","utf8");
 const colors=Object.fromEntries([...css.matchAll(/--([\w-]+): light-dark\([^,]+, #([a-f0-9]{6})\)/g)].map(m=>[m[1],m[2]]));
 function lum(hex){return hex.match(/../g).map(h=>parseInt(h,16)/255).reduce((n,x,i)=>n+[.2126,.7152,.0722][i]*(x<=.04045?x/12.92:((x+.055)/1.055)**2.4),0);}
 for(const [fg,bg] of [["text","surface"],["text-muted","surface-alt"],["red-text","red-bg"],["yellow-text","yellow-bg"],["green-text","green-bg"]])assert.ok((lum(colors[fg])+.05)/(lum(colors[bg])+.05)>=4.5);
});
test("1.1.0 archive contains only runtime assets with correct contents",()=>{
 assert.equal(require("../manifest.json").version,"1.1.0");
 const {archive,files}=require("../scripts/package");
 const zip=archive();
 let offset=0;
 for(const path of files){
  assert.match(path,/^(manifest\.json|(?:options(?:-ai)?|popup|background|content)\.(?:js|html|css)|icons\/icon\d+\.png|shared\/\w+\.(js|css))$/);
  const next=offset+30+zip.readUInt16LE(offset+26);
  assert.equal(zip.toString("utf8",offset+30,next),path);
  offset=next+zip.readUInt32LE(offset+18);
  assert.deepEqual(require("node:zlib").inflateRawSync(zip.subarray(next,offset)),fs.readFileSync(path));
 }
 assert.equal(zip.readUInt32LE(offset),0x02014b50);
 assert.equal(zip.readUInt16LE(zip.length-12),18);
 for(const file of ["CHANGELOG.md","MANUAL_TEST.md","PRIVACY.md",".github/workflows/ci.yml"])assert.ok(fs.existsSync(file));
});
test("availability, privacy and choice regressions",()=>{
 const p={personal:{firstName:"A",preferredName:"Ash"},preferences:{noticePeriod:"30 days",workAuthorization:"Requires visa sponsorship"}};
 assert.equal(match("Preferred name",p,"text",{autocomplete:"name"}).value,"Ash");
 assert.equal(match("Notice period",p,"date").value,"");
 assert.equal(match("Do you require sponsorship?",p).value,"Yes");
 assert.ok(M.isIgnoredDescriptor({labelText:"Card holder name"}).ignored);
 assert.equal(M.findBestOptionMatch("India",[{value:"IN",text:"Indiana"}]),null);
 assert.equal(M.findBestOptionMatch("No",[{value:"No",text:"Not applicable"}]),null);
 assert.equal(M.findBestOptionMatch("Yes",[{text:"Not applicable"}]),null);
 assert.equal(match("Current company",{experience:[{company:"Old",current:false}]}).value,"");
});

test("AI excludes sensitive saved examples and job headings",()=>{
 const ai=require("../shared/ai");
 const p=ai.buildProfileDigest(S.createEmptyProfile(),{savedAnswers:[{question:"Background",answer:"I certify that I am a veteran."}]});
 assert.equal(p.savedAnswers.length,0);
 assert.equal(ai.job({heading:"Veteran status"}).heading,"");
});

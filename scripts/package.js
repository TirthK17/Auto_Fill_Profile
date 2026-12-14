"use strict";
const fs=require("node:fs");
const {crc32,deflateRawSync}=require("node:zlib");
const {version,icons}=require("../manifest.json");

const files=[
  "manifest.json","background.js","content.js",
  "popup.html","popup.css","popup.js",
  "options.html","options.css","options.js","options-ai.js",
  "shared/storage.js","shared/matcher.js","shared/ai.js","shared/interface.css",
  ...Object.values(icons)
];

// Single-disk ZIP with a fixed DOS timestamp, no extras and no data descriptors.
function archive(){
  const data=[],directory=[];
  let offset=0;
  for(const path of files){
    const name=Buffer.from(path);
    const raw=fs.readFileSync(path);
    const compressed=deflateRawSync(raw);
    const local=Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20,4);
    local.writeUInt16LE(8,8);
    local.writeUInt16LE(33,12);
    local.writeUInt32LE(crc32(raw),14);
    local.writeUInt32LE(compressed.length,18);
    local.writeUInt32LE(raw.length,22);
    local.writeUInt16LE(name.length,26);
    const record=Buffer.alloc(46);
    record.writeUInt32LE(0x02014b50);
    record.writeUInt16LE(20,4);
    local.copy(record,6,4);
    record.writeUInt32LE(offset,42);
    directory.push(record,name);
    data.push(local,name,compressed);
    offset+=local.length+name.length+compressed.length;
  }
  const central=Buffer.concat(directory);
  const end=Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(files.length,8);
  end.writeUInt16LE(files.length,10);
  end.writeUInt32LE(central.length,12);
  end.writeUInt32LE(offset,16);
  return Buffer.concat([...data,central,end]);
}
module.exports={archive,files};
if(require.main===module){
  const name="job-autofill-"+version+".zip";
  fs.writeFileSync(name,archive());
  console.log(name,files.length,"files");
}

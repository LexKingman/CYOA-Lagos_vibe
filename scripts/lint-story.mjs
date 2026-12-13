#!/usr/bin/env node
// Structural story checks; every passage must be present and reachable.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const root=fileURLToPath(new URL("../",import.meta.url));
const read=async p=>JSON.parse(await readFile(join(root,p),"utf8"));
const errors=[],warnings=[],fail=m=>errors.push(m);
const meta=await read("src/story/meta.json");
if(!Array.isArray(meta.acts)||!meta.acts.length)throw new Error('meta.json: "acts" must be a non-empty array');
if(meta.awaitingPages?.length)fail("meta.json: awaitingPages is obsolete; add the passages to the story and remove this exemption");
const actIds=new Set(),nodes=new Map(),nodeAct=new Map();
for(const act of meta.acts){
 if(!act.id||actIds.has(act.id))fail('meta.json: missing or duplicate act id "'+act.id+'"');
 actIds.add(act.id);
 const file=act.file??act.id+".json";let data;
 try{data=await read(join("public/story",file));}catch(e){fail("public/story/"+file+": "+e.message);continue;}
 if(data.act!==act.id)fail("public/story/"+file+": act does not match metadata");
 if(!Array.isArray(data.nodes)){fail("public/story/"+file+': "nodes" must be an array');continue;}
 for(const n of data.nodes){
  if(!n||typeof n!=="object"||typeof n.id!=="string"||!n.id.trim()){fail("public/story/"+file+": invalid node or missing id");continue;}
  if(nodes.has(n.id)){fail('duplicate node id "'+n.id+'"');continue;}
  if(typeof n.title!=="string"||!n.title.trim())fail('node "'+n.id+'": missing title');
  if(typeof n.text!=="string"||!n.text.trim())fail('node "'+n.id+'": missing text');
  if(n.act&&n.act!==act.id)fail('node "'+n.id+'": act does not match source file');
  if(n.gated)fail('node "'+n.id+'": gated is no longer supported');
  if(n.hint!==undefined&&(typeof n.hint!=="string"||!n.hint.trim()))fail('node "'+n.id+'": hint must be a non-empty string');
  if(n.kind&&!["scene","ending","gameover"].includes(n.kind))fail('node "'+n.id+'": invalid kind "'+n.kind+'"');
  if(n.choices!==undefined&&!Array.isArray(n.choices))fail('node "'+n.id+'": choices must be an array');
  if(n.onEnter!==undefined&&!Array.isArray(n.onEnter))fail('node "'+n.id+'": onEnter must be an array');
  if(n.presentation!==undefined&&!["fourth-wall","epilogue"].includes(n.presentation))fail('node "'+n.id+'": invalid presentation');
  const hasChoices=Array.isArray(n.choices)&&n.choices.length>0,hasCont=Boolean(n.continuation?.target),terminal=!hasChoices&&!hasCont;
  if(n.continuation&&(!n.continuation.target||typeof n.continuation.target!=="string"||!n.continuation.target.trim()))fail('node "'+n.id+'": invalid continuation target');
  if(n.terminalLink&&(!n.terminalLink.target||typeof n.terminalLink.target!=="string"||typeof n.terminalLink.label!=="string"||!n.terminalLink.label.trim()))fail('node "'+n.id+'": terminalLink needs a string target and non-empty label');
  if(terminal&&!n.kind)fail('node "'+n.id+'": terminal node needs kind ending or gameover');
  if(!terminal&&n.kind)fail('node "'+n.id+'": terminal kind is invalid on a node with choices/continuation');
  if(!terminal&&n.epitaph)warnings.push('node "'+n.id+'": epitaph on non-terminal node');
  for(const c of n.choices??[]){if(!c||typeof c!=="object"){fail('node "'+n.id+'": invalid choice');continue;}if(typeof c.label!=="string"||!c.label.trim())fail('node "'+n.id+'": choice without a valid label');if(typeof c.target!=="string"||!c.target.trim())fail('node "'+n.id+'": choice without a valid target');if(c.when!==undefined&&!Array.isArray(c.when))fail('node "'+n.id+'": choice conditions must be an array');for(const w of c.when??[])if(!w?.flag)fail('node "'+n.id+'": choice condition without flag');}
  for(const e of n.onEnter??[])if(!e?.setFlag)fail('node "'+n.id+'": onEnter effect without setFlag');
  nodes.set(n.id,n);nodeAct.set(n.id,act.id);
 }
}
for(const a of meta.acts){if(!a.entry)fail('act "'+a.id+'": missing entry');else if(!nodes.has(a.entry))fail('act "'+a.id+'": entry "'+a.entry+'" does not exist');else if(nodeAct.get(a.entry)!==a.id)fail('act "'+a.id+'": entry belongs to another act');}
if(!nodes.has(meta.start))fail('start node "'+meta.start+'" does not exist');else if(nodeAct.get(meta.start)!==meta.acts[0].id)fail("start node is not in the first act");
const edges=n=>[...(n.choices??[]).map(c=>c.target),...(n.continuation?[n.continuation.target]:[]),...(n.terminalLink?[n.terminalLink.target]:[])];
for(const n of nodes.values())for(const t of edges(n))if(t&&!nodes.has(t))fail('node "'+n.id+'" points to missing node "'+t+'"');
const reachable=new Set();if(nodes.has(meta.start)){const q=[meta.start];reachable.add(meta.start);while(q.length){const n=nodes.get(q.shift());for(const t of edges(n))if(nodes.has(t)&&!reachable.has(t)){reachable.add(t);q.push(t);}}}
for(const id of nodes.keys())if(!reachable.has(id))fail('node "'+id+'" is unreachable from start');
const setFlags=new Set();for(const n of nodes.values())for(const e of n.onEnter??[])if(e?.setFlag)setFlags.add(e.setFlag);
for(const n of nodes.values())for(const c of n.choices??[])for(const w of c.when??[])if(w?.flag&&!setFlags.has(w.flag))fail('node "'+n.id+'" requires flag "'+w.flag+'" which nothing sets');
const terminals=[...nodes.values()].filter(n=>!n.choices?.length&&!n.continuation);
const dead=terminals.filter(n=>n.kind==="gameover").length;
for(const w of warnings)console.warn("warn  "+w);
if(errors.length){for(const e of errors)console.error("error "+e);console.error("\\nStory lint failed: "+errors.length+" error(s), "+warnings.length+" warning(s).");process.exit(1);}
console.log("Story lint passed: "+nodes.size+" nodes across "+meta.acts.length+" acts, "+terminals.length+" terminal ("+dead+" dead ends), "+warnings.length+" warning(s).");

import { createRequire as __radarCreateRequire } from "node:module"; const require = __radarCreateRequire(import.meta.url);
import{randomBytes as o}from"node:crypto";import{rename as e,writeFile as m}from"node:fs/promises";async function f(t,i,n){let r=t+"."+o(6).toString("hex")+".tmp";await m(r,JSON.stringify(i,null,n),"utf8"),await e(r,t)}export{f as a};

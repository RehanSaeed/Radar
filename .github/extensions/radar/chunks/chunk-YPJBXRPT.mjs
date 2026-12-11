import { createRequire as __radarCreateRequire } from "node:module"; const require = __radarCreateRequire(import.meta.url);
async function t(o,e){let n="";for await(let r of o)if(n+=String(r),Buffer.byteLength(n)>e)throw new Error("Request body is too large.");return JSON.parse(n)}export{t as a};

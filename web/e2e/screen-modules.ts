import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, posix } from "node:path";
import ts from "typescript";

// Puts a real screen into an empty page without a server. It follows the screen's own imports, so a new pure module or
// component needs no change in the test. Only the edges are listed: the network, server actions, sign-in, the wallet and
// packages other than React. An edge without a stand-in stops the test instead of being called for real.

const REACT: Record<string, string> = {
  react: "react/cjs/react.production.js", "react/jsx-runtime": "react/cjs/react-jsx-runtime.production.js",
  "react-dom": "react-dom/cjs/react-dom.production.js", "react-dom/client": "react-dom/cjs/react-dom-client.production.js",
  scheduler: "scheduler/cjs/scheduler.production.js",
};
const NO_ICON = "new Proxy({},{get:()=>()=>null})";
/** Next's own pieces and the icon sets, as plain elements. A test may give its own. */
const COMMON: Record<string, string> = {
  "next/link": "{__esModule:true,default:p=>require('react').createElement('a',p,p.children)}",
  "next/image": `{__esModule:true,default:({fill,unoptimized,style,...p})=>require('react').createElement('img',{...p,
    style:fill?{position:'absolute',inset:0,width:'100%',height:'100%',...style}:style})}`,
  "next/navigation": "{useRouter:()=>({replace(){},push(){},prefetch(){}}),usePathname:()=>location.pathname,useSearchParams:()=>new URLSearchParams()}",
  "@remixicon/react": NO_ICON, "@phosphor-icons/react": NO_ICON,
};
const CLASS_NAMES = "{__esModule:true,default:new Proxy({},{get:(_,key)=>key})}";

function edge(id: string, source: string) {
  if (/^lib\/supabase\//.test(id)) return "talks to Supabase";
  if (/^lib\/server\//.test(id) || /^import "server-only"/m.test(source)) return "runs on the server";
  if (/^\s*["']use server["']/.test(source)) return "is a server action";
  return null;
}

/**
 * Script text that defines `require` in the page: the real modules `entries` reach, and the stand-ins.
 * @param entries app paths without extension ("components/screens/ActivityScreen")
 * @param standIns app path or package → a JavaScript expression, read on first use in the page's own scope
 */
export function screenModules(entries: readonly string[], standIns: Record<string, string>, root = process.cwd()): string {
  const given: Record<string, string> = { ...COMMON, ...standIns };
  const modules = new Map<string, string>();
  const packages = createRequire(join(process.cwd(), "package.json"));

  function add(id: string, chain: string[]) {
    if (Object.hasOwn(given, id) || modules.has(id)) return;
    const refuse = (why: string): never => {
      throw new Error(`${id} ${why}, so this test needs a stand-in for it (or for a component on the way).\n  Reached by: ${[...chain, id].join(" → ")}`);
    };
    if (REACT[id]) {
      const [name, ...file] = REACT[id].split("/");
      modules.set(id, readFileSync(join(dirname(packages.resolve(`${name}/package.json`)), ...file), "utf8"));
      if (id !== "react") for (const other of Object.keys(REACT)) add(other, chain);
      return;
    }
    const file = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"].map(end => join(root, id + end)).find(path => existsSync(path) && statSync(path).isFile());
    if (!file) return refuse("is a package");
    if (id.endsWith(".css")) { given[id] = CLASS_NAMES; return; }
    const source = readFileSync(file, "utf8");
    const why = edge(id, source);
    if (why) refuse(why);
    modules.set(id, "");
    const code = ts.transpileModule(source, { fileName: file, compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
    modules.set(id, code.replace(/\brequire\("([^"]+)"\)/g, (_, spec: string) => {
      const next = (spec.startsWith("@/") ? spec.slice(2) : spec.startsWith(".") ? posix.join(posix.dirname(id), spec) : spec).replace(/\.tsx?$/, "");
      add(next, [...chain, id]);
      return `require(${JSON.stringify(next)})`;
    }));
  }
  for (const entry of ["react-dom/client", ...entries]) add(entry, []);

  return `const require=(()=>{
    const modules={${[...modules].map(([id, code]) => `${JSON.stringify(id)}:(module,exports,require,process)=>{${code}\n}`).join(",")}};
    const standIns={${Object.entries(given).map(([id, code]) => `${JSON.stringify(id)}:()=>(${code})`).join(",")}},cache={};
    return name=>{const id=name.replace(/^@\\//,'');
      if(!cache[id]){
        if(standIns[id])cache[id]={exports:standIns[id]()};
        else if(modules[id]){const module=cache[id]={exports:{}};modules[id](module,module.exports,name=>require(name),{env:{NODE_ENV:'production'}});}
        else throw Error('Not loaded in this page: '+id);
      }
      return cache[id].exports;};
  })();
  for(const name of ['fetch','EventSource','WebSocket','XMLHttpRequest'])window[name]=function(){throw Error(name+' needs a stand-in in this test')};
  `;
}

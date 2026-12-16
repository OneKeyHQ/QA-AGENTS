import { createHash, randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { register } from 'node:module';

const root = join(import.meta.dirname, '../tests/api');

// Check content, not just entry-point mtimes. An edit can change a request
// without changing the case's ID, display name or the .test.mjs wrapper.
export function apiRevision() {
  const digest = createHash('sha256');
  function scan(dir: string) {
    for (const item of readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))) {
      const file=join(dir,item.name);
      if (item.isDirectory()) scan(file);
      else if (item.isFile() && /\.(m?js|json)$/.test(item.name)) {
        const bytes=readFileSync(file);
        digest.update(JSON.stringify([file,bytes.length])).update(bytes);
      }
    }
  }
  scan(root);
  return digest.digest('hex');
}

// Register once, not on every refresh. The resolver passes the version only
// to local API dependencies. The plan and runner keep using that same graph.
let installed=false;
let source: ApiSource | undefined;
export interface ApiSource {
  version:string;
  revision:string;
  load:(file:string)=>Promise<any>;
}

export function apiSource():ApiSource {
  if (!installed) {
    register(new URL('./api-dependencies.mjs',import.meta.url));
    installed=true;
  }
  const revision=apiRevision();
  if (source?.revision!==revision) {
    const version=randomUUID();
    source={revision,version,load(file){
      const url=pathToFileURL(file);
      url.searchParams.set('apiVersion',version);
      return import(url.href);
    }};
  }
  return source;
}

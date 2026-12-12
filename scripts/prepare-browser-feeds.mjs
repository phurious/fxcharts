import { mkdir, copyFile, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
const root = fileURLToPath(new URL('../',import.meta.url));
const pkg = JSON.parse(await readFile(root+'node_modules/ccxt/package.json','utf8'));
if (pkg.version !== '4.5.94') throw new Error('Review browser feed compatibility before changing the pinned CCXT version.');
// CCXT package 4.5.94 ships a browser bundle whose runtime identifies as 4.5.93.
const bundle=await readFile(root+'node_modules/ccxt/dist/ccxt.browser.min.js');
if(createHash('sha256').update(bundle).digest('hex')!=='ebb75a1f8bb0618d9c2a2b42c9bcb6c297662e09814ffb56c039ead7922e8de4')throw new Error('Review the CCXT browser bundle before changing its runtime.');
await mkdir(root+'public/vendor',{recursive:true});
await copyFile(root+'node_modules/ccxt/dist/ccxt.browser.min.js',root+'public/vendor/ccxt-4.5.93.browser.min.js');
await copyFile(root+'node_modules/ccxt/dist/ccxt.browser.min.js.LICENSE.txt',root+'public/vendor/ccxt-4.5.93.browser.min.js.LICENSE.txt');
await copyFile(root+'node_modules/ccxt/LICENSE.txt',root+'public/vendor/CCXT-LICENSE.txt');

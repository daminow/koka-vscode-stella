import * as tar from 'tar'
import {fileURLToPath} from 'node:url'
const cwd=fileURLToPath(new URL('../packages/stella-server-sdk/',import.meta.url))
const file=fileURLToPath(new URL('../outputs/release/stella-server-sdk-0.2.2.tar.gz',import.meta.url))
await tar.c({cwd,file,gzip:true,portable:true,noMtime:true},['package.json','README.md','server.cjs','stella/server/hover.kk'])

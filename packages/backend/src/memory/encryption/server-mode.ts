/** Per-server explicit mode. Never inferred from environment, disk contents or a request body. */
const encryptedServers=new WeakSet<object>();
let anyEncrypted=false;
export function bindEncryptedMemoryServer(server:object):void{encryptedServers.add(server);anyEncrypted=true;}
/** This process serves encrypted memory (set only by bindEncryptedMemoryServer). */
export function encryptedMemoryInUse():boolean{return anyEncrypted;}
export function isEncryptedMemoryServer(server:object):boolean{return encryptedServers.has(server);}

/** Operator door: a Unix socket inside a private directory of the service user. It has no network address, so only
 * the service user and root on the same server can reach it. Two operations: delete one account, or
 * remove one computer from it, exactly as its owner can do. */
import fs from 'node:fs';import http from 'node:http';import path from 'node:path';
import {exact} from './contracts.js';import type {AccountService} from './service.js';
const MAX_BODY=1024;
function socketPath(file:string){
  if(process.platform==='win32'||!path.isAbsolute(file)||path.resolve(file)!==file)throw Error('account_configuration_invalid');
  const directory=fs.lstatSync(path.dirname(file));
  if(!directory.isDirectory()||(directory.mode&0o077)!==0||directory.uid!==process.getuid!())throw Error('account_operator_directory_refused');
  let old:fs.Stats|undefined;try{old=fs.lstatSync(file);}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
  /* The caller holds the exclusive writer lease, so a socket left here belongs to a stopped service. */
  if(old){if(!old.isSocket()||old.uid!==process.getuid!())throw Error('account_operator_socket_refused');fs.unlinkSync(file);}
  return file;
}
export async function listenOperator(file:string,service:AccountService){
  const target=socketPath(file);
  const server=http.createServer({requestTimeout:10000,headersTimeout:10000,maxHeaderSize:4096},async(req,res)=>{
    const send=(status:number,body:unknown)=>{res.writeHead(status,{'content-type':'application/json','cache-control':'no-store',connection:'close'});res.end(JSON.stringify(body));};
    try{
      const remove=req.url==='/devices/remove';if(req.method!=='POST'||!remove&&req.url!=='/accounts/delete')throw Error('account_route_unavailable');
      if(req.headers['content-type']!=='application/json')throw Error('account_request_refused');
      const chunks:Buffer[]=[];let size=0;
      for await(const chunk of req){size+=chunk.length;if(size>MAX_BODY)throw Error('account_request_refused');chunks.push(chunk);}
      const input=JSON.parse(Buffer.concat(chunks).toString('utf8'));
      exact(input,remove?['accountId','deviceId','confirmation']:['accountId','createdAt','confirmation']);
      send(200,remove?service.operatorRemoveDevice(input):service.operatorDelete(input));
    }catch(error){
      const message=error instanceof Error?error.message:'',code=/^account_[a-z_]{1,80}$/.test(message)?message:'account_request_refused';
      send(code==='account_route_unavailable'||code==='account_not_found'||code==='account_device_unavailable'?404:code.includes('restore')?503:403,{code});
    }
  });
  server.maxConnections=4;
  await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(target,resolve);});
  fs.chmodSync(target,0o600);
  return {async close(){server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}};
}

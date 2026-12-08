import {useCallback,useEffect,useState} from 'react';
import type {SessionClient} from './session';
import {BROWSER_APP_PATH} from './browser-app-contract.js';
import { tr } from './i18n';
export function useBrowserApp(client:SessionClient, owner:boolean) {
  const [available,setAvailable] = useState(false), [problem,setProblem] = useState('');
  useEffect(()=>{let active=true;const epoch=client.getSnapshot().epoch;
    const read=async()=>{if(!owner){setAvailable(false);return;}try{const [r,apps]=await Promise.all([client.request({method:'GET',path:BROWSER_APP_PATH} as never),client.request({method:'GET',path:'/api/apps'} as never)]);
      // BROWSER-IN-01: Browser is a Store app; the page and its settings appear only once it is added.
      const added=apps.status===200&&(apps.body as {items?:{id:string}[]}).items?.some(x=>x.id==='app:browser')===true;
      if(active&&client.getSnapshot().epoch===epoch)setAvailable(added&&r.status===200&&(r.body as {available?:boolean}).available===true);}catch{if(active)setAvailable(false);}};
    void read();const timer=owner?setInterval(()=>void read(),5000):undefined;window.addEventListener('focus',read);window.addEventListener('girru:apps-changed',read);
    return()=>{active=false;clearInterval(timer);window.removeEventListener('focus',read);window.removeEventListener('girru:apps-changed',read);};
  },[client,owner]);
  const open=useCallback(async()=>{setProblem('');try{const r=await client.request({method:'POST',path:BROWSER_APP_PATH,body:{action:'open'}} as never);if(r.status!==200)throw Error();}catch{setProblem(tr('browser.browserCouldNotOpenTry'));}},[client]);
  return {available,open,problem};
}

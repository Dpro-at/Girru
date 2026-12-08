import {useEffect,useState} from 'react';
import {DproMark} from './DproMark';
import { tr } from './i18n';
export function StartupSplash(){
 const [visible,setVisible]=useState(()=>typeof window!=='undefined'&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches);
 useEffect(()=>{const timer=setTimeout(()=>setVisible(false),2600);return()=>clearTimeout(timer);},[]);
 if(!visible)return null;
 return <div className="startup-splash" aria-label={tr('shell.startingGirru')}><div className="startup-animation" role="img" aria-label={tr('shell.girruLogoAnimation')}/><div className="startup-static"><DproMark/></div><button type="button" onClick={()=>setVisible(false)}>{tr('shell.skipAnimation')}</button></div>;
}

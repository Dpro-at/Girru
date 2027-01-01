/** Boards P11 and P18 to P20: one usual browser for all accounts, or one of its own for an account. */
import type {MenuItem} from './desktop-ui';
import type {Account,Browser} from './content-planner-data';
import {UiIcon} from './ui-icons';
import {tr} from './i18n';
export const browserName=(b:{id:string;name:string})=>b.id==='girru'?tr('content-planner.girruBrowser'):b.name;
export const BrowserMark=({browser,size=18}:{browser?:Browser;size?:number})=>browser?.icon?<img className="cplan-browser" src={browser.icon} alt="" width={size} height={size}/>:<UiIcon name="globe" size={Math.round(size*.85)}/>;
/** The list every "Sign in…" opens: only what is on this computer. */
export const browserItems=(list:readonly Browser[],chosen:string|undefined,pick:(b:Browser)=>void):MenuItem[]=>list.map(b=>({label:browserName(b),picture:<BrowserMark browser={b} size={20}/>,note:b.usual?tr('content-planner.yourUsualOne'):undefined,checked:b.id===chosen,run:()=>pick(b)}));
/** Where an account's pages open. `gone`: the browser it was given is no longer on this computer. */
export function browserOf(list:readonly Browser[],openIn:string,account?:Pick<Account,'browser'>):{browser?:Browser;gone?:string}{
 const own=account?.browser;if(own){const browser=list.find(b=>b.id===own.id);return browser?{browser}:{gone:browserName(own)};}
 return {browser:list.find(b=>b.id===openIn)??list.find(b=>b.usual)};
}

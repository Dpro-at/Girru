// The browsers on this computer, as the desktop app found them, with Girru's own Browser first when it is added.
// Empty where Girru cannot look (another computer's Girru, the phone, Linux): then a link opens as it always did.
import girruMark from './girru-mark.png';
import type {Browser} from './content-planner-data';
type Bridge={browsers?:()=>Promise<Browser[]>;openInBrowser?:(id:string,url:string)=>Promise<boolean>};
const bridge=():Bridge|undefined=>typeof window==='undefined'?undefined:(window as unknown as {dproApp?:Bridge}).dproApp;
export async function installedBrowsers(girru:boolean):Promise<Browser[]>{
 const list=await bridge()?.browsers?.().catch(()=>[])??[];
 return list.length?[...(girru?[{id:'girru',name:'Girru Browser',icon:girruMark,usual:false}]:[]),...list]:[];
}
export const openInInstalled=async(id:string,url:string)=>await bridge()?.openInBrowser?.(id,url).catch(()=>false)??false;

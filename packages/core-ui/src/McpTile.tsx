// MCP-ICONS-01 (board MI): a connection's tile with its real picture. The plugin's logo, the icon
// its server sends, or its site icon (kept by Girru, read by id); else Girru's built-in mark;
// else the letter tile, in the plugin's colour when it has one.
import {useEffect,useState} from 'react';
import type {SessionClient} from './session';
import {ServiceLogo,serviceMark} from './ServiceLogo';
import {Tile} from './desktop-ui';

const cache=new Map<string,string>(),waiting=new Map<string,Promise<string|null>>();
const ICON_ID=/^[a-f0-9]{64}\.(png|svg|jpg|webp|ico)$/;

function load(client:SessionClient,id:string):Promise<string|null>{
 const hit=cache.get(id);if(hit)return Promise.resolve(hit);
 let p=waiting.get(id);
 if(!p){
  p=client.request({method:'GET',path:`/api/mcp/icons/${id}`} as never).then(r=>{const b=r.body as {type?:string;data?:string};if(r.status!==200||!b?.type||!b.data)return null;const url=`data:${b.type};base64,${b.data}`;if(cache.size>300)cache.clear();cache.set(id,url);return url;}).catch(()=>null).finally(()=>waiting.delete(id));
  waiting.set(id,p);
 }
 return p;
}

/** The picture of an icon id, as a data URL once loaded. */
export function useMcpIcon(client:SessionClient|undefined,id:string|null|undefined){
 const valid=!!client&&!!id&&ICON_ID.test(id);
 const [src,setSrc]=useState<string|null>(valid?cache.get(id!)??null:null);
 useEffect(()=>{if(!valid){setSrc(null);return;}let alive=true;setSrc(cache.get(id!)??null);void load(client!,id!).then(u=>{if(alive)setSrc(u);});return()=>{alive=false;};},[client,id,valid]);
 return src;
}

export function McpTile({client,name,icon,color,size}:{client?:SessionClient;name:string;icon?:string|null;color?:string|null;size:number}){
 const src=useMcpIcon(client,icon);
 if(src)return <span className="service-tile mcp-real-tile" data-kind={icon!.endsWith('.svg')?'mark':'picture'} style={{inlineSize:size,blockSize:size}} aria-hidden="true"><img src={src} alt="" draggable={false}/></span>;
 if(serviceMark(name))return <span className="service-tile" style={{inlineSize:size,blockSize:size}} aria-hidden="true"><ServiceLogo id={name} size={Math.round(size*.56)}/></span>;
 return <Tile name={name} colour={color??undefined} size={size}/>;
}

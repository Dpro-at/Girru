// GIF-01: the GIF routes the chat and Saved keys may call, and the only fields their answers may carry.
// A GIF is fetched by its GIPHY id; the own key is sent once and never comes back.
export const GIF_SETTINGS_PATH='/api/gif/settings';
export const GIF_KEY_PATH='/api/gif/key';
const ID=/^[A-Za-z0-9]{4,64}$/;
const object=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
const gifId=path=>{const m=/^\/api\/gifs\/([^/?#]+)$/.exec(path);return m&&ID.test(m[1])?m[1]:null;};
export const gifPath=id=>`/api/gifs/${id}`;
export function gifRoute(path){return path===GIF_SETTINGS_PATH||path===GIF_KEY_PATH||/^\/api\/gifs\//.test(path);}
export function allowedGif(method,path,b){
 if(gifId(path))return method==='GET'&&b===undefined;
 if(path===GIF_SETTINGS_PATH)return method==='GET'&&b===undefined;
 if(path===GIF_KEY_PATH){
  if(method==='DELETE')return b===undefined;
  return method==='PUT'&&object(b)&&Object.keys(b).join()==='key'&&typeof b.key==='string'&&/^[A-Za-z0-9]{16,64}$/.test(b.key);
 }
 return false;
}
export function gifResponse(path,status,b){
 if(!object(b))return null;
 if(status!==200)return typeof b.code==='string'&&/^[a-z_]{1,40}$/.test(b.code)?{code:b.code}:null;
 if(gifId(path))return b.mime==='image/gif'&&typeof b.base64==='string'&&b.base64.length<=6_000_000&&/^[A-Za-z0-9+/=]+$/.test(b.base64)?{mime:'image/gif',base64:b.base64}:null;
 return b.source==='girru'||b.source==='own'?{source:b.source}:null;
}

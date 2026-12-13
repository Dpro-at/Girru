export const GIF_SETTINGS_PATH:string;
export const GIF_KEY_PATH:string;
export function gifPath(id:string):string;
export function gifRoute(path:string):boolean;
export function allowedGif(method:string,path:string,body?:unknown):boolean;
export function gifResponse(path:string,status:number,body:unknown):unknown;

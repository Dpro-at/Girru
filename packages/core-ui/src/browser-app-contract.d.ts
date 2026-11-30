export const BROWSER_APP_PATH: '/api/browser/app';
export function allowedBrowserApp(method:string,path:string,body?:unknown):boolean;
export function browserAppResponse(status:number,body:unknown):Record<string,unknown>;

export type SearchEngine='google'|'duckduckgo'|'bing'|'brave';
export const SEARCH_ENGINES:SearchEngine[];
export type StartShortcut={id:string;name:string;url:string;builtin?:string;icon?:string};
export type StartView={searchEngine:SearchEngine;showShortcuts:boolean;shortcuts:StartShortcut[]};
export function startView(value:unknown):StartView;
export function searchAddress(engine:SearchEngine,words:string):string;
export function browserAddress(value:unknown,engine?:SearchEngine):string|null;
export type PageContext={title:string;url:string;selection:string;text:string};
export type PageRequest={id:string;kind:'ask'|'task'|'memory'|'watch'|'shortcut';tabId:string;selection:string;title:string;url:string};

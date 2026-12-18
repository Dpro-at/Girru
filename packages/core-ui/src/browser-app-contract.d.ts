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
/** `captured` (CAPTURE-01): a picture taken with ⌘⇧S inside the page; `title` is its file name in Captures. */
export type PageRequest={id:string;kind:'ask'|'task'|'memory'|'watch'|'shortcut'|'captured';tabId:string;selection:string;title:string;url:string;copied?:boolean;thumb?:string};
export type BookmarkLink={id:string;type:'link';name:string;url:string;icon?:string};
export type BookmarkFolder={id:string;type:'folder';name:string;children:BookmarkItem[]};
export type BookmarkItem=BookmarkLink|BookmarkFolder;
export type BookmarksView={bar:BookmarkItem[];other:BookmarkItem[];showBar:boolean};
export function bookmarkTree(bar:unknown,other:unknown):boolean;
export function bookmarksView(value:unknown):BookmarksView;
export type HistoryLine={at:number;agent:string;text:string};
export type AgentRules={use:boolean;signins:'own'|'team'|'owner';sites:'all'|'only';siteList:string[];ask:{form:boolean;pay:boolean;post:boolean};afterTask:'keep'|'clear'};
export function agentRulesShape(value:unknown):boolean;

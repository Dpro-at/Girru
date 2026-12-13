// Small stroke icons for display parts, drawn like the app's own icon set (24 grid, 1.7 stroke, currentColor).
import type {ReactNode} from 'react';
const P:Record<string,ReactNode>={
 info:<><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></>,
 warning:<><path d="M12 4 2.8 19.5h18.4z"/><path d="M12 10v4M12 17h.01"/></>,
 tip:<><path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.3 1.1 2.2h5c0-.9.4-1.6 1.1-2.2A6 6 0 0 0 12 3z"/></>,
 important:<><path d="M8.2 3h7.6L21 8.2v7.6L15.8 21H8.2L3 15.8V8.2z"/><path d="M12 8v5M12 16h.01"/></>,
 check:<path d="m5 12.5 4.5 4.5L19 7.5"/>,
 left:<path d="m14.5 6-6 6 6 6"/>,
 right:<path d="m9.5 6 6 6-6 6"/>,
 down:<path d="m6 9.5 6 6 6-6"/>,
 search:<><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/></>,
 sun:<><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/></>,
 cloud:<path d="M7 18h10.5a4 4 0 0 0 .4-8 6 6 0 0 0-11.5 1.6A3.3 3.3 0 0 0 7 18z"/>,
 rain:<><path d="M7 14h10.5a4 4 0 0 0 .4-8 6 6 0 0 0-11.5 1.6A3.3 3.3 0 0 0 7 14z"/><path d="M8 17.5 7 20M12 17.5 11 20M16 17.5 15 20"/></>,
 snow:<><path d="M7 14h10.5a4 4 0 0 0 .4-8 6 6 0 0 0-11.5 1.6A3.3 3.3 0 0 0 7 14z"/><path d="M8 18h.01M12 19h.01M16 18h.01M10 21h.01M14 21h.01"/></>,
 wind:<path d="M3 9h11a3 3 0 1 0-3-3M3 15h15a3 3 0 1 1-3 3"/>,
 drop:<path d="M12 3s6 6.4 6 11a6 6 0 0 1-12 0c0-4.6 6-11 6-11z"/>,
 user:<><circle cx="12" cy="8.5" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/></>,
 mail:<><rect x="3" y="5.5" width="18" height="13" rx="2"/><path d="m3.5 7 8.5 6 8.5-6"/></>,
 play:<path d="M8 5.5v13l10-6.5z"/>,
 send:<><path d="M12 19V5"/><path d="m6 11 6-6 6 6"/></>,
 chat:<path d="M5 5h14a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 17h-8l-4.5 3.5V17H5a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 5 5z"/>,
};
export function Icon({name,size=16}:{name:keyof typeof P|string;size?:number}){return <svg className="spec-icon" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{P[name]??P.info}</svg>;}
export function weatherIcon(condition:string):string{const c=condition.toLowerCase();return /rain|shower|storm|drizzle/.test(c)?'rain':/snow|sleet/.test(c)?'snow':/cloud|overcast|fog|mist/.test(c)?'cloud':/wind/.test(c)?'wind':'sun';}

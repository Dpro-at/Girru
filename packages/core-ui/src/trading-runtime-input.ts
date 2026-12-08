import {parsePaperLocalExpiry} from './trading-account-setup-input';
import {tr} from './i18n';
/** Exact integer units only; buy values are minor units, never inferred decimal currency amounts. */
export function parseRuntimeInteger(value:string,min:number,max:number,label:string){
 const text=value.trim();if(text.length>16||!/^\d+$/.test(text))throw Error(tr('trading-runtime-input-text.wholeNumber',{label}));
 const n=BigInt(text);if(n<BigInt(min)||n>BigInt(max))throw Error(tr('trading-runtime-input-text.between',{label,min:String(min),max:String(max)}));return Number(n);
}
export function captureRuntimeDraft(botId:string,draft:{symbol:string;side:string;amount:string;expiry:string;attempts:string;interval:string},now=Date.now()){
 const symbol=draft.symbol.trim();if(!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/.test(symbol))throw Error(tr('trading-runtime-input-text.symbol'));
 if(!['buy','sell'].includes(draft.side))throw Error(tr('trading-runtime-input-text.side'));
 let expiresAt:number;try{expiresAt=parsePaperLocalExpiry(draft.expiry,now);}catch(error){throw Error(error instanceof Error?error.message.replace('Policy expiry','Consent expiry'):tr('trading-runtime-input-text.expiry'));}
 return {botId,strategy:{kind:'fixed-paper-order' as const,version:1 as const,symbol,side:draft.side as 'buy'|'sell',amount:parseRuntimeInteger(draft.amount,1,1e12,tr('trading-runtime-input-text.amount'))},limits:{expiresAt,maxAttempts:parseRuntimeInteger(draft.attempts,1,1000,tr('trading-runtime-input-text.maxAttempts')),cadenceMs:parseRuntimeInteger(draft.interval,1,86400,tr('trading-runtime-input-text.intervalSeconds'))*1000}};
}

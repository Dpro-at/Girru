import {tr} from './i18n';
/** The app's own plain sentence, or one that fits everywhere. Girru and the app are two bundles, so the code tells, not the class. */
export const failText=(e:unknown)=>e instanceof Error&&typeof (e as {code?:unknown}).code==='string'&&e.message?e.message:tr('content-planner.thatDidNotWork');

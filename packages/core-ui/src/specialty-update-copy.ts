import { tr } from './i18n';
// User-facing update copy is kept together for translation.
export const updateCopy={
 get title() { return tr('specialty.specialtyUpdates'); },open:'Check for updates',close:'Close',reload:'Refresh',loading:'Checking installed specialties…',reviewing:'Preparing the changes…',saving:'Saving the reviewed revision…',
 empty:'No installed specialties need an update here.',retired:'Retired specialty',review:'Review changes',back:'Back to updates',save:'Save reviewed update',
 skillReview:'Review skill update',bindingReview:'Review skill assignment',preparationTitle:'Prepare required skills',shared:'This updates a shared skill for every specialty and agent listed below. Content updates still need their own review.',specialties:'Affected specialties',noConsumers:'No specialties currently use this skill.',noSkillAgents:'No agents currently use this skill.',bindIntro:'Add only the listed skills to this specialty. Agents listed below that use this specialty will start using these skills. Tool access, memory and action permissions stay as they are.',prepareConfirm:'I have reviewed the skill changes and everyone affected.',prepareSave:'Save reviewed skill changes',prepareSaved:'The skill changes were saved. Refresh to check which content updates are ready.',
 intro:'Review one specialty at a time. Your agent settings and tool access stay as they are.',
 confirm:'I have reviewed these changes and the affected agents.',agents:'Affected agents',none:'No agents currently use this specialty.',before:'Current content',after:'Updated content',
 quiet:'Other specialties need no action here.',unassigned:'Not assigned',resourceHelp:'In Library, open Skills to add or update the listed skills, then open this specialty and assign them under Skills. Return here and refresh.',package:'Required skills',blocked:'Required skills must match this release and be assigned to this specialty before reviewing.',
 saved:'The reviewed revision was saved. Its previous version is available in Versions.',unknown:'The save result could not be confirmed. Refresh and check Skills and the specialty’s Versions before starting a new review. Do not repeat the previous save.',
 configuration:'Review this specialty’s saved permission settings separately before updating its content.',
 error:'Could not complete this request. Refresh and review again.',stale:'This specialty, its source or its affected agents changed. Refresh and review again.',denied:'Only the owner can review and apply these updates.',
 statuses:{current:'Up to date',content_update_available:'Update available',local_conflict:'Locally edited — review manually',ambiguous:'Multiple recognised copies — resolve first',unmatched:'No matching installed specialty',retired:'No longer in this source'},
 resources:{current:'Matching version',missing:'Missing',conflict:'Different version',ambiguous:'Multiple matches'},
 fields:{name:'Name',department:'Department',get description() { return tr('specialty.responsibilities'); },instructions:'Instructions'},
};

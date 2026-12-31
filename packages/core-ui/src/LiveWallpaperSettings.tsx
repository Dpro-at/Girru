import {useEffect} from 'react';
import type {SessionClient} from './session';
import {PreferenceGroup,PreferenceRow} from './Preferences';
import {useWallpapers} from './wallpapers';
import {tr} from './i18n';

/** Settings › General: Live wallpapers is a preview, off until the owner switches it on. Only a Mac has this group. */
export function LiveWallpaperSettings({client}:{client:SessionClient}){
 const [{value,problem},c]=useWallpapers(client);
 useEffect(()=>{void c.load();},[c]);
 if(!value?.state.available)return null;
 return <PreferenceGroup title={tr('wallpapers.liveWallpapers')} note={problem||tr('wallpapers.previewNote')}>
  <PreferenceRow title={tr('wallpapers.previewSwitch')} description={tr('wallpapers.previewText')} icon="image"><input type="checkbox" role="switch" aria-label={tr('wallpapers.previewSwitch')} checked={value.state.enabled} onChange={e=>void c.enable(e.target.checked)}/></PreferenceRow>
 </PreferenceGroup>;
}

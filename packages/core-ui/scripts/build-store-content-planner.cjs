'use strict';
// Build Content Planner's page for the Girru Store package, with every translation of it inside.
const fs=require('node:fs'),path=require('node:path'),{createRequire}=require('node:module');
const AREA='content-planner';
/** The few shared words the reused window parts show; the rest of the interface text stays out of the bundle. */
const SHARED=['undo','tryAgain','show'];
function localeModule(root){
 const english={},metas={},others=[];
 for(const code of fs.readdirSync(root).sort()){
  const meta=path.join(root,code,'meta.json');if(!fs.existsSync(meta))continue;
  metas[`../../../locales/${code}/meta.json`]=JSON.parse(fs.readFileSync(meta,'utf8'));
  for(const area of [AREA,'shell']){const file=path.join(root,code,area+'.json');if(!fs.existsSync(file))continue;
   let words=JSON.parse(fs.readFileSync(file,'utf8'));if(area==='shell')words=Object.fromEntries(SHARED.filter(k=>k in words).map(k=>[k,words[k]]));
   const key=`../../../locales/${code}/${area}.json`;if(code==='en')english[key]=words;else if(Object.keys(words).length)others.push(`${JSON.stringify(key)}:async()=>(${JSON.stringify(words)})`);}
 }
 if(!english[`../../../locales/en/${AREA}.json`])throw Error('The English text of Content Planner is missing.');
 return `export const englishFiles=${JSON.stringify(english)};export const languageMetas=${JSON.stringify(metas)};export const languageFiles={${others.join(',')}};`;
}
async function buildStoreContentPlanner(storeDir){
 if(!storeDir||!path.isAbsolute(storeDir))throw Error('Provide an absolute --store-dir for the Girru Store checkout.');
 const ui=path.resolve(__dirname,'..'),load=createRequire(path.join(ui,'package.json')),esbuild=load('esbuild'),folder=path.join(storeDir,'apps',AREA,'package');
 if(!fs.statSync(folder).isDirectory())throw Error('Content Planner package is missing.');
 const locales=path.resolve(ui,'..','..','locales');
 await esbuild.build({stdin:{contents:`import React from 'react';import {createRoot} from 'react-dom/client';import {ContentPlannerWorkspace} from './ContentPlannerWorkspace';import {I18nProvider} from './i18n';import './content-planner.css';const view=p=>React.createElement(I18nProvider,null,React.createElement(ContentPlannerWorkspace,p));export function mount(node,props){const root=createRoot(node);root.render(view(props));return {update(next){root.render(view(next));},unmount(){root.unmount();}};}`,resolveDir:path.join(ui,'src'),loader:'tsx',sourcefile:'content-planner-renderer.tsx'},
  plugins:[{name:'planner-words',setup(b){b.onResolve({filter:/^\.\/locale-files$/},()=>({path:'locale-files',namespace:'planner-words'}));b.onLoad({filter:/.*/,namespace:'planner-words'},()=>({contents:localeModule(locales),loader:'js'}));}}],
  bundle:true,platform:'browser',format:'esm',target:'es2022',minify:true,charset:'utf8',define:{'process.env.NODE_ENV':'"production"'},legalComments:'eof',outfile:path.join(folder,'client.js')});
 fs.copyFileSync(path.join(path.dirname(load.resolve('react/package.json')),'LICENSE'),path.join(folder,'react-LICENSE.txt'));
 return folder;
}
if(require.main===module){(async()=>{if(process.argv.length!==4||process.argv[2]!=='--store-dir')throw Error('Usage: node build-store-content-planner.cjs --store-dir /absolute/girru-store');console.log('Content Planner page rebuilt: '+await buildStoreContentPlanner(process.argv[3]));})().catch(error=>{console.error(error.message);process.exitCode=1;});}
module.exports={buildStoreContentPlanner,localeModule};

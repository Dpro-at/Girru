// GIF-01: the session client may call only the GIF routes in their exact shape, and keeps only their known fields.
require('./load.cjs');const {test}=require('node:test'),assert=require('node:assert/strict');
const {allowedGif,gifResponse,gifRoute,GIF_KEY_PATH,GIF_SETTINGS_PATH}=require('../src/gif-contract.js');
const {allowedRequest}=require('../src/session.ts');
test('only GIPHY-style ids, the settings read and the own-key save or remove are allowed',()=>{
 assert.equal(allowedRequest('GET','/api/gifs/03IoP34ByFpdRvT0wb'),true);
 for(const p of ['/api/gifs/../x','/api/gifs/a%2Fb','/api/gifs/ab','/api/gifs/x?y=1'])assert.equal(allowedRequest('GET',p),false,p);
 assert.equal(allowedGif('POST','/api/gifs/abcd1234'),false);
 assert.equal(allowedGif('GET',GIF_SETTINGS_PATH),true);
 assert.equal(allowedGif('PUT',GIF_KEY_PATH,{key:'K'.repeat(32)}),true);
 for(const b of [{key:'short'},{key:'K'.repeat(32),extra:1},{key:'bad key with spaces!!'},undefined])assert.equal(allowedGif('PUT',GIF_KEY_PATH,b),false);
 assert.equal(allowedGif('DELETE',GIF_KEY_PATH),true);assert.equal(gifRoute('/api/gifsx'),false);
});
test('answers keep only the picture, the source or an error code; the key never comes back',()=>{
 assert.deepEqual(gifResponse('/api/gifs/abcd1234',200,{mime:'image/gif',base64:'R0lGOD==',extra:'x'}),{mime:'image/gif',base64:'R0lGOD=='});
 assert.equal(gifResponse('/api/gifs/abcd1234',200,{mime:'text/html',base64:'x'}),null);
 assert.deepEqual(gifResponse(GIF_KEY_PATH,200,{source:'own',key:'SECRET'}),{source:'own'});
 assert.deepEqual(gifResponse(GIF_SETTINGS_PATH,400,{code:'invalid_key',detail:'x'}),{code:'invalid_key'});
});

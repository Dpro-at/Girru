// TEAM-ACCESS-01: Settings › Team may call only the team routes in their exact shape; errors come back only as codes.
require('./load.cjs');const {test}=require('node:test'),assert=require('node:assert/strict');
const {allowedTeam,teamResponse,teamRoute}=require('../src/team-contract.js');
const {allowedRequest}=require('../src/session.ts');
test('only the team routes, each with its own fields',()=>{
 assert.equal(allowedRequest('GET','/api/team'),true);
 assert.equal(allowedRequest('POST','/api/team/invite',{name:'Sara',access:{all:null,projects:{p1:'write'}}}),true);
 assert.equal(allowedTeam('POST','/api/team/invite',{name:'Sara',access:{all:'admin',projects:{}}}),false,'unknown level');
 assert.equal(allowedTeam('POST','/api/team/invite',{name:'Sara',access:{all:null,projects:{'../x':'read'}}}),false,'bad project id');
 assert.equal(allowedTeam('POST','/api/team/let-in',{inviteId:'abcdefgh12',number:42,password:'pw',extra:1}),false,'extra field');
 assert.equal(allowedTeam('POST','/api/team/let-in',{inviteId:'abcdefgh12',number:'42',password:'pw'}),false,'number as text');
 assert.equal(allowedTeam('GET','/api/team/remove'),false);
 assert.equal(teamRoute('/api/teams'),false);assert.equal(teamRoute('/api/team/../x'),false);
});
test('errors keep only a team or account code, never text',()=>{
 assert.deepEqual(teamResponse('/api/team',409,{code:'team_password_needed'}),{code:'team_password_needed'});
 assert.deepEqual(teamResponse('/api/team',500,{code:'Error: /home/x leaked',stack:'x'}),{code:'team_operation_refused'});
});

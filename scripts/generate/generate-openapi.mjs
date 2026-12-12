import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve,dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const text=readFileSync(resolve(root,'apps/api/src/routes.ts'),'utf8');
const routes=[...text.matchAll(/add\('([A-Z]+)','([^']+)'/g)].map(m=>[m[1],m[2]]);
for(const name of ['overview','users','verifications','reports','posts','places','audit'])routes.push(['GET','/admin/'+name]);
const string={type:'string'},id={type:'string',description:'Opaque resource identifier'},date={type:'string',format:'date-time'};
const requestId={type:'string',pattern:'^[a-fA-F0-9]{32}$',description:'Reuse the same request ID to retry a creation with the same content.'};
const reportCategory={enum:['child_safety','threat','privacy','fraud','harassment','sexual','copyright','spam','other']};
const activityId={type:'string',pattern:'^[1-9][0-9]{0,17}$'};
const activityCategory={enum:['reactions','comments']};
const ref=name=>({$ref:'#/components/schemas/'+name});
const object=(properties,required=[])=>({type:'object',properties,...(required.length?{required}:{} )});
const array=items=>({type:'array',items});
const localized=object({zh:string,en:string},['zh','en']);
const storyText=object({title:string,body:string},['title','body']);
const storyVideoId={type:['string','null'],format:'uuid',description:'ID of a story-video upload. Use null to remove the video. Videos and photos are mutually exclusive.'};
const commentTranslationPath='/posts/:id/comments/:commentId/translation';
const postTranslationPath='/posts/:id/translation';
const translationBody={...object({locale:{enum:['zh','en','zh-TW','es','fr','de']}},['locale']),additionalProperties:false};
const emailCode={type:'string',pattern:'^[0-9]{6}$'};
const email={type:'string',format:'email',maxLength:254};
const profileAge={type:['integer','null'],minimum:18,readOnly:true};
const birthDate={type:'string',format:'date',writeOnly:true,description:'YYYY-MM-DD, minimum age 18 at the current UTC date.'};
const listState={lastSequence:{type:'integer',minimum:0},listState:{enum:['default','unread',null]}};
const schemas={
 Error:object({code:string,message:string,requestId:string},['code','message']),
 User:object({id,email,emailVerified:{type:'boolean',readOnly:true,description:'Only exposed to the account owner'},name:string,avatar:string,bio:string,signature:{type:'string',maxLength:100},gender:{enum:['male','female','other']},age:profileAge,birthDateRequired:{type:'boolean',readOnly:true},computedAge:profileAge,credentialPhotoId:id,guideVerified:{type:'boolean'},bioTranslations:object({zh:string,en:string}),verified:{type:'boolean'},providerStatus:{enum:['none','pending','approved','rejected']},role:{enum:['user','admin']},accountType:{enum:['individual','guide','agency','demo'],readOnly:true},priceRange:object({min:{type:'number',minimum:0,maximum:1000000},max:{type:'number',minimum:0,maximum:1000000},currency:{enum:['USD','CNY','EUR','GBP','JPY']},unit:{enum:['hour','half-day','day','experience']}},['min','max','currency','unit']),languages:array({type:'string',maxLength:30}),school:{type:'string',maxLength:120},educationLevel:{enum:['high-school','vocational','associate','bachelor','master','doctorate','other']},tags:array(string),cityIds:array(id),quote:string},['id','name','avatar','bio','verified','providerStatus','role','accountType','tags','cityIds']),
 StorySubmission:object({id,reviewId:id,reviewStatus:{enum:['pending','approved','rejected','appealed','upheld','superseded']}},['id','reviewId','reviewStatus']),
 Post:object({id,userId:id,author:ref('User'),cityId:id,title:string,body:string,mediaHeld:{type:'boolean',readOnly:true},images:array(string),video:object({id,url:string},['id','url']),likes:{type:'integer',minimum:0},liked:{type:'boolean'},saved:{type:'boolean'},saves:{type:'integer',minimum:0},createdAt:date,editedAt:{type:['string','null'],format:'date-time'},translations:object({zh:storyText,en:storyText})},['id','userId','cityId','title','body','images','likes','saves','createdAt']),
 PostComment:object({id,body:string,parentId:id,author:ref('User'),createdAt:date,editedAt:{type:['string','null'],format:'date-time'},likes:{type:'integer',minimum:0},liked:{type:'boolean'}},['id','body','createdAt','likes','liked']),
 Place:object({id,kind:{enum:['country','city','attraction']},parentId:id,country:string,name:localized,lat:{type:'number',minimum:-90,maximum:90},lng:{type:'number',minimum:-180,maximum:180},description:localized,image:string,aliases:array(string)},['id','kind','country','name','lat','lng','description','image']),
 ProfileBlock:object({id,type:{enum:['intro','prompts','gallery','experiences','skills','cities','packages','posts','social']},span:{enum:[1,2]},size:{enum:['compact','expanded']},title:string,content:string,refs:array(string),photoCityIds:{type:'object',additionalProperties:id,maxProperties:50,description:'Catalogue city IDs keyed by each footprint photo upload ID'},prompts:array(object({question:string,answer:string},['question','answer']))},['id','type','span','size']),
 ProfileLayout:object({schemaVersion:{const:1},theme:{enum:['ocean','forest','nocturne']},accent:{type:'string',pattern:'^#[0-9a-fA-F]{6}$'},blocks:array(ref('ProfileBlock'))},['schemaVersion','theme','accent','blocks']),
 ProfileDraft:object({revision:{type:'integer'},layout:ref('ProfileLayout'),publishedRevision:{type:['integer','null']}},['revision','layout','publishedRevision']),
 LayoutJob:object({id,status:{enum:['queued','running','validating','ready','failed','cancelled']},baseRevision:{type:'integer'},layout:ref('ProfileLayout'),error:string},['id','status','baseRevision']),
 GroupConversation:object({id,kind:{const:'group'},title:string,lastMessage:string,...listState,isNew:{type:'boolean'},unread:{type:'integer'},createdAt:date,updatedAt:date},['id','kind','title','unread','createdAt','updatedAt']),
 ConversationMember:object({id,name:string,avatar:string},['id','name','avatar']),
 Friend:object({id,name:string,avatar:string,friendshipId:id},['id','name','avatar','friendshipId']),
 ActivityItem:object({id:activityId,kind:{enum:['like','save','comment']},actor:ref('ConversationMember'),createdAt:date,unread:{type:'boolean'},
  post:object({id,title:string,image:string},['id','title']),comment:object({id,body:string,parentId:id},['id','body'])},['id','kind','actor','createdAt','unread']),
 Conversation:object({id,peer:ref('User'),cityId:id,lastMessage:string,...listState,listState:{enum:['default','unread','removed',null]},isNew:{type:'boolean'},unread:{type:'integer'},createdAt:date,updatedAt:date},['id','peer','unread','createdAt','updatedAt']),
 Message:object({id,conversationId:id,senderId:id,senderName:string,clientMessageId:id,sequence:{type:'integer'},type:{enum:['text','image','contact','place','package','trip','friend-request']},body:string,data:object({}),createdAt:date},['id','conversationId','senderId','clientMessageId','sequence','type','body','createdAt']),
 FriendRequest:object({messageId:id,senderId:id,acceptedAt:{type:['string','null'],format:'date-time'}},['messageId','senderId','acceptedAt']),
 Session:object({accessToken:string,refreshToken:string,user:ref('User')},['accessToken','refreshToken','user'])
};
const bodies={
 'PUT /me/footprint-cities':object({cityIds:{...array(id),maxItems:50}},['cityIds']),
 'POST /me/birth-date':object({birthDate},['birthDate']),
 'POST /auth/register/code':object({email,birthDate},['email','birthDate']),
 'POST /auth/register':object({email,password:{type:'string',minLength:8},name:string,code:emailCode,birthDate},['email','password','name','code','birthDate']),
 'POST /auth/login':object({email:{type:'string',format:'email'},password:string},['email','password']),
 'POST /auth/refresh':object({refreshToken:string},['refreshToken']),
 'POST /auth/logout':object({refreshToken:string},['refreshToken']),
 'POST /auth/forgot':object({email:{type:'string',format:'email'}},['email']),
 'POST /auth/reset':object({email,code:emailCode,password:{type:'string',minLength:8}},['email','code','password']),
 'POST /me/email/verify':object({code:emailCode},['code']),
 'POST /me/closure':object({code:emailCode},['code']),
 'PATCH /me':object({name:string,bio:string,signature:{type:'string',maxLength:100},gender:{enum:['male','female','other',null]},showAge:{type:'boolean'},tags:array({type:'string',maxLength:40}),cityIds:array(id),quote:{type:'string',maxLength:100},avatar:string,socialLinks:array(object({label:string,url:string},['label','url'])),priceRange:schemas.User.properties.priceRange,languages:array({type:'string',maxLength:30}),school:{type:['string','null'],maxLength:120},educationLevel:{enum:['high-school','vocational','associate','bachelor','master','doctorate','other',null]}}),
 'POST /verification':object({kind:{enum:['guide','agency']},photoId:{type:'string',format:'uuid'},sharePhoto:{const:true}},['kind','photoId','sharePhoto']),
 'PUT /profile/draft':object({revision:{type:'integer'},layout:ref('ProfileLayout')},['revision','layout']),
 'POST /profile/publish':object({revision:{type:'integer'}},['revision']),
 'POST /profile/restore':object({revision:{type:'integer'}},['revision']),
 'POST /profile/jobs':object({prompt:{type:'string',minLength:2,maxLength:4000},baseRevision:{type:'integer'}},['prompt','baseRevision']),
 'POST /profile/jobs/:id/apply':object({revision:{type:'integer'}},['revision']),
 'POST /conversations/group':object({title:{type:'string',minLength:1,maxLength:80},memberIds:array(id),requestId},['title','memberIds']),
 'POST /conversations/direct':object({userId:id,cityId:id,restoreRemoved:{type:'boolean',description:'Explicitly restore a removed chat when the caller swipes right in discovery or chooses to join from the peer profile'}},['userId']),
 'POST /conversations/:id/messages':object({clientMessageId:id,type:{enum:['text','image','place','package']},body:string,data:object({})},['clientMessageId','type','body']),
 'PUT /conversations/:id/read':object({sequence:{type:'integer',minimum:0}},['sequence']),
 'PUT /conversations/:id/list-state':{oneOf:[
  object({state:{const:'default'}},['state']),
  object({state:{const:'unread'},onlyIfUnset:{type:'boolean'}},['state']),
  object({state:{const:'removed'},sequence:{type:'integer',minimum:0},onlyIfUnset:{type:'boolean'}},['state','sequence']),
 ]},
 'POST /admin/reports/:id/resolve':object({action:{enum:['resolve','dismiss','hide','suspend']},reason:string},['action','reason']),
 'POST /admin/safety/:id/decision':object({status:{enum:['pending','appealed']},approve:{type:'boolean'},reason:string},['status','approve','reason']),
 'POST /admin/posts/:id/regions':object({regions:{type:'array',items:{type:'string',pattern:'^[A-Z]{2}$'},maxItems:100},reason:string},['regions','reason']),
 'POST /safety/:id/appeal':object({reason:string},['reason']),
 'POST /notices':object({targetType:{enum:['post','comment','package']},targetId:id,category:reportCategory,reason:string},['targetType','targetId','category','reason']),
 'POST /reports':object({targetType:{enum:['user','post','message','comment','package']},targetId:id,reason:string,category:reportCategory,requestId},['targetType','targetId','reason']),
 'POST /posts':object({cityId:id,title:string,body:string,images:{...array(string),maxItems:9},videoFileId:storyVideoId,requestId},['cityId','title','body']),
 'PATCH /posts/:id':{...object({cityId:id,title:{type:'string',maxLength:160},body:{type:'string',maxLength:15000},images:{...array(string),maxItems:9},videoFileId:storyVideoId}),minProperties:1,additionalProperties:false},
 'POST /posts/:id/comments':object({body:string,requestId},['body']),
 'POST /posts/:id/comments/:commentId/replies':object({body:string,requestId},['body']),
 ['POST '+commentTranslationPath]:translationBody,
 ['POST '+postTranslationPath]:translationBody,
 'PUT /activity/read':object({ids:{...array(activityId),minItems:1,maxItems:100}},['ids']),
 'POST /admin/places':ref('Place'),
 'PATCH /admin/places/:id':object(schemas.Place.properties)
};
const paths={};
for(const [method,path]of routes){
 if(path.startsWith('/assets')||path.startsWith('/seed'))continue;
 const target=path.replace(/:(\w+)/g,'{$1}');
 const parameters=[...path.matchAll(/:(\w+)/g)].map(m=>({name:m[1],in:'path',required:true,schema:string}));
 const queries=path==='/admin/safety/:id/file'?['fileId']:path==='/places'?['q','kind','parentId','limit','offset']:path.includes('people-feed')?['feedId','cursor','cityIds','coverage']:path.endsWith('/messages')&&method==='GET'?['before','after']:path==='/posts/:id/comments'&&method==='GET'?['before']:path==='/posts'&&method==='GET'?['cityId','countryId','userId','cursor','q']:path==='/me/saved-posts'?['cursor']:path==='/admin/safety'?['cursor']:path==='/admin/reports'?['status','cursor','urgent']:path==='/admin/verifications'?['kind','status','cursor']:path==='/packages'?['userId']:path==='/conversations'&&method==='GET'?['includeGroups','cursor']:[];
 parameters.push(...queries.map(name=>({name,in:'query',required:false,schema:name==='limit'?{type:'integer',minimum:1,maximum:250,default:250}:name==='offset'?{type:'integer',minimum:0,maximum:1000000,default:0}:name==='coverage'?{type:'string',enum:['any','all']}:name==='includeGroups'?{type:'boolean',default:false}:string})));
 if(path==='/posts/:id/comments'&&method==='GET')parameters.push({name:'replies',in:'query',schema:{const:'1'},description:'Return the replies capability flag'});
 const optional=path==='/notices'||path.startsWith('/auth/')||['/health','/ready','/places','/places/:id','/posts','/posts/:id','/posts/:id/comments','/packages','/users/:id'].includes(path)&&method==='GET'||path.includes('people-feed')||[commentTranslationPath,postTranslationPath].includes(path);
 const operation={operationId:(method+'_'+path).replace(/[^a-zA-Z0-9]+/g,'_'),tags:[path.split('/')[1]],summary:method+' '+path,security:optional?[{},{bearerAuth:[]}]:[{bearerAuth:[]}],parameters,responses:{'200':{description:'Resource or page; see docs/api/contract.md',content:{'application/json':{schema:object({})}}},'400':{description:'Invalid request',content:{'application/json':{schema:ref('Error')}}},'401':{description:'Authentication required'},'403':{description:'Not authorized'},'404':{description:'Unavailable resource'},'409':{description:'Version/state conflict'},'429':{description:'Rate limit exceeded'},'503':{description:'Dependency or model unavailable'}}};
 if(path==='/health')operation.responses['200'].content['application/json'].schema=object({
  ok:{const:true},service:{const:'yotrip-api'},birthDateRequired:{type:'boolean'},contentSafety:{type:'boolean'},storyReview:{type:'boolean'},credentialPhotos:{type:'boolean'},storyVideoMaxBytes:{type:'integer',minimum:1},
  translationLocales:array(translationBody.properties.locale),
 },['ok','service','storyVideoMaxBytes','translationLocales']);
 if(path==='/admin/safety/:id/file')operation.responses['200']={description:'Pending review file',content:{'image/*':{schema:{type:'string',format:'binary'}},'video/mp4':{schema:{type:'string',format:'binary'}}}};
 if(path==='/safety')operation.responses['200'].content['application/json'].schema=object({items:array(object({})),reports:array(object({}))},['items','reports']);
 if(path==='/uploads')operation.responses['200'].content['application/json'].schema=object({id,url:string,reviewPending:{type:'boolean'}},['id','url']);
 if(['/admin/safety','/admin/reports','/admin/verifications'].includes(path))operation.responses['200'].content['application/json'].schema=object({items:array(object({})),nextCursor:{type:['string','null']}},['items','nextCursor']);
 if(path==='/admin/reports/:id/media')operation.responses['200']={description:'Private reported image',content:{'image/*':{schema:{type:'string',format:'binary'}}}};
 if(path==='/places'&&method==='GET')operation.responses['200'].content['application/json'].schema=object({items:array(ref('Place')),nextOffset:{type:['integer','null'],minimum:0}},['items','nextOffset']);
 if(path==='/cities/:cityId/people-feed'&&method==='GET')operation.responses['200'].content['application/json'].schema=object({
  feedId:id,items:array({allOf:[ref('User'),object({cardPhoto:{type:'string',description:'Selected photo from the published profile puzzle'}})]}),
  nextCursor:{type:['string','null']},exhausted:{type:'boolean'},
 },['feedId','items','nextCursor','exhausted']);
 if(path==='/places/:id'&&method==='GET')operation.responses['200'].content['application/json'].schema={allOf:[ref('Place'),object({
  imageCredit:object({title:localized,source:string,author:string,license:string,licenseUrl:string},['title','source','author','license','licenseUrl']),
 })]};
 if(path==='/users/:id'&&method==='GET')operation.responses['200'].content['application/json'].schema=object({
  user:ref('User'),
  layout:{oneOf:[ref('ProfileLayout'),{type:'null'}]},packages:array(object({})),posts:array(ref('Post')),places:array(ref('Place')),
  photoPreviews:{type:'object',additionalProperties:string,description:'Public profile photo thumbnails keyed by original image URL'},
  storyStats:object({storyCount:{type:'integer',minimum:0,description:'All visible published stories by the profile owner'},cityCount:{type:'integer',minimum:0,description:'Distinct cities across those stories'}},['storyCount','cityCount']),
  footprints:object({photoCityBinding:{const:true},cities:array(object({city:ref('Place'),countryName:localized,storyCount:{type:'integer',minimum:0},cover:string},['city','countryName','storyCount'])),
   manualCityIds:{...array(id),description:'Selected footprint cities, included only for the profile owner'}},['cities']),
  hasDirectConversation:{type:'boolean',description:'Whether the signed-in viewer and this profile owner already share a private conversation'},
  hasVisibleDirectConversation:{type:'boolean',description:'Whether that conversation appears in the signed-in viewer’s conversation list'},
  savedStoriesAvailable:{const:true,description:'The private saved story feed is available to the profile owner'},
 },['user','layout','packages','posts','places','storyStats','footprints']);
 if(path==='/blocks/:userId'&&method==='GET')operation.responses['200'].content['application/json'].schema=object({blockedByMe:{type:'boolean'}},['blockedByMe']);
 if(path==='/conversations'&&method==='GET')operation.responses['200'].content['application/json'].schema=object({items:array({oneOf:[ref('Conversation'),ref('GroupConversation')]}),groupsEnabled:{const:true},listStateSync:{const:true},friendsEnabled:{const:true},blockListEnabled:{const:true},nextCursor:{type:['string','null']}},['items']);
 if(path==='/conversations/group'&&method==='POST')operation.responses['200'].content['application/json'].schema=ref('GroupConversation');
 if(path==='/conversations/direct'&&method==='POST')operation.responses['200'].content['application/json'].schema=ref('Conversation');
 if(['/conversations/group/contacts','/conversations/:id/members'].includes(path)&&method==='GET')operation.responses['200'].content['application/json'].schema=object({items:array(ref('ConversationMember'))},['items']);
 if(path==='/blocks'&&method==='GET')operation.responses['200'].content['application/json'].schema=object({items:array(ref('ConversationMember'))},['items']);
 if(path==='/me/friends'&&method==='GET')operation.responses['200'].content['application/json'].schema=object({items:array(ref('Friend'))},['items']);
 if(path==='/me/friends/:friendshipId'&&method==='DELETE')operation.responses['200'].content['application/json'].schema=object({ok:{const:true}},['ok']);
 if(path==='/me/footprint-cities'&&method==='PUT')operation.responses['200'].content['application/json'].schema=bodies['PUT /me/footprint-cities'];
 if(path==='/conversations/:id/friend-request'&&method==='GET')operation.responses['200'].content['application/json'].schema=object({
  request:{anyOf:[ref('FriendRequest'),{type:'null'}]},canInteract:{type:'boolean'},canCancelRequests:{const:true},
 },['request','canInteract','canCancelRequests']);
 if(['/conversations/:id/friend-request','/conversations/:id/friend-request/:messageId/accept'].includes(path)&&method==='POST')operation.responses['200'].content['application/json'].schema=ref('FriendRequest');
 if(path==='/conversations/:id/friend-request/:messageId/cancel'&&method==='POST')operation.responses['200'].content['application/json'].schema=ref('Message');
 if(['/posts','/me/saved-posts'].includes(path)&&method==='GET')operation.responses['200'].content['application/json'].schema=object({items:array(ref('Post')),nextCursor:{type:['string','null']}},['items','nextCursor']);
 if((path==='/posts/:id'&&method==='PATCH')||(path==='/posts'&&method==='POST'))operation.responses['200'].content['application/json'].schema=ref('StorySubmission');
 if(path==='/posts/:id'&&method==='GET')operation.responses['200'].content['application/json'].schema=ref('Post');
 if(path==='/posts/:id/comments'&&method==='GET')operation.responses['200'].content['application/json'].schema=object({items:array(ref('PostComment')),nextCursor:{type:['string','null']},total:{type:'integer',minimum:0,description:'Total comments visible to the viewer. Returned on the first page.'},repliesEnabled:{const:true}},['items','nextCursor']);
 if(['/posts/:id/comments','/posts/:id/comments/:commentId/replies'].includes(path)&&method==='POST')operation.responses['200'].content['application/json'].schema=ref('PostComment');
 if([commentTranslationPath,postTranslationPath].includes(path)){
  operation.responses['200'].content['application/json'].schema=path===commentTranslationPath
   ?object({source:string,body:string},['source','body'])
   :object({source:storyText,title:string,body:string},['source','title','body']);
  operation.responses['504']={description:'Translation timed out',content:{'application/json':{schema:ref('Error')}}};
 }
 if(path==='/activity'){
  (operation.parameters??=[]).push({name:'category',in:'query',required:true,schema:activityCategory},{name:'before',in:'query',schema:activityId});
  operation.responses['200'].content['application/json'].schema=object({items:array(ref('ActivityItem')),nextCursor:{type:['string','null']}},['items','nextCursor']);
 }
 if(path==='/activity/unread'){
  const count={type:'integer',minimum:0};
  operation.responses['200'].content['application/json'].schema=object({reactions:count,comments:count},['reactions','comments']);
 }
 if(path==='/activity/read')operation.responses['200'].content['application/json'].schema=object({ok:{const:true}},['ok']);
 if(path==='/posts/:id/save')operation.responses['200'].content['application/json'].schema=object({saved:{type:'boolean'},saves:{type:'integer',minimum:0}},['saved','saves']);
 if(['/posts/:id/like','/posts/:id/comments/:commentId/like'].includes(path))operation.responses['200'].content['application/json'].schema=object({ok:{const:true},liked:{type:'boolean'},likes:{type:'integer',minimum:0}},['ok','liked','likes']);
 if(path==='/conversations/:id/messages'&&method==='GET')operation.responses['200'].content['application/json'].schema=object({items:array(ref('Message')),nextCursor:{type:['string','null']},peerReadSequence:{type:'integer',minimum:0}},['items','nextCursor']);
 if(bodies[method+' '+path])operation.requestBody={required:true,content:{'application/json':{schema:bodies[method+' '+path]}}};
 if(path==='/uploads'&&method==='POST')operation.requestBody={required:true,content:{'multipart/form-data':{schema:object({file:{type:'string',format:'binary'},purpose:{enum:['public','chat','credential','story-video']}},['file'])}}};
 (paths[target]||={})[method.toLowerCase()]=operation;
}
const doc={openapi:'3.1.0',info:{title:'YoTrip API',version:'0.1.0',description:'Local travel connections, no payment processing. Full behavior and response types: docs/api/contract.md and @yotrip/contracts.'},servers:[{url:'/api/v1'}],paths,components:{securitySchemes:{bearerAuth:{type:'http',scheme:'bearer',bearerFormat:'JWT'}},schemas}};
const value=JSON.stringify(doc,null,2)+'\n';
for(const name of ['docs/api/openapi.json','apps/web/public/openapi.json']){const file=resolve(root,name);mkdirSync(dirname(file),{recursive:true});writeFileSync(file,value)}
console.log('OpenAPI paths: '+Object.keys(paths).length);

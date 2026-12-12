export { placeText, placeSearchQuery } from './place-names.js';
export { cityContains } from './city-geometry.js';
export { cityPopularityOrder } from './city-popularity.js';
export type Locale = 'zh' | 'en';
export type Localized = { zh: string; en: string };
export type Currency = 'USD'|'CNY'|'EUR'|'GBP'|'JPY';
export type PriceUnit = 'hour'|'half-day'|'day'|'experience';
export interface PriceRange { min: number; max: number; currency: Currency; unit: PriceUnit }
export const EDUCATION_LEVELS = ['high-school','vocational','associate','bachelor','master','doctorate','other'] as const;
export type EducationLevel = typeof EDUCATION_LEVELS[number];
export const DEFAULT_BIO_BACKGROUND_OPACITY = 40;
export interface BioBackground {fileId: string; image: string; opacity: number}
export const GENDERS = ['male','female','other'] as const;
export type Gender = typeof GENDERS[number];
export {ageAt,MINIMUM_AGE} from './age.js';
export const MAX_PROFILE_AGE = 120;
export const MAX_PROFILE_HOBBIES = 5;
export type AccountType = 'individual'|'guide'|'agency'|'demo';
export interface User { id: string; email?: string; emailVerified?: boolean; name: string; avatar: string; bio: string; signature?: string; guideVerified?: boolean; credentialPhotoId?: string; bioTranslations?: Partial<Record<Locale,string>>; bioBackground?: BioBackground; verified: boolean; providerStatus: 'none'|'pending'|'approved'|'rejected'; role: 'user'|'admin'; accountType: AccountType; gender?: Gender; age?: number|null; birthDateRequired?:boolean; computedAge?:number|null; priceRange?: PriceRange; languages?: string[]; school?: string; educationLevel?: EducationLevel; tags: string[]; cityIds: string[]; quote?: string; socialLinks?: {label:string;url:string}[] }
export interface PlaceImageCredit { title: Localized; source: string; author: string; license: string; licenseUrl: string }
export interface Place { id: string; kind: 'country'|'city'|'attraction'; parentId?: string; country: string; name: Localized; lat: number; lng: number; description: Localized; image: string; aliases?: string[]; imageCredit?: PlaceImageCredit }
export type Person = User & {cardPhoto?:string};
export interface Page<T> { items: T[]; nextCursor: string|null }
export interface PeopleFeed extends Page<Person> { feedId: string; exhausted: boolean }
export type BlockType = 'intro'|'prompts'|'gallery'|'experiences'|'skills'|'cities'|'packages'|'posts'|'social';
export interface ProfileBlock { id: string; type: BlockType; span: 1|2; size: 'compact'|'expanded'; title?: string; content?: string; refs?: string[]; photoCityIds?: Record<string,string>; prompts?: {question:string;answer:string}[] }
export const profilePhotoKey = (ref:string) => ref.match(/\/(?:media|uploads)\/([^/?#]+)/)?.[1] || ref;
export interface ProfileLayout { schemaVersion: 1; theme: 'ocean'|'forest'|'nocturne'; accent: string; blocks: ProfileBlock[] }
export {isLifePuzzleBlock,readLifePuzzleTiles,profileCardPhoto} from './profile-puzzle.js';
export interface ProfileDraft { revision: number; layout: ProfileLayout; publishedRevision: number|null }
export interface ProfileStoryStats { storyCount: number; cityCount: number }
export interface ProfileFootprintCity { city:Place; countryName:Localized; storyCount:number; cover?:string }
export interface ProfileFootprints { cities:ProfileFootprintCity[]; manualCityIds?:string[]; photoCityBinding?:true }
export interface ServicePackage { id:string; userId:string; title:string; description:string; cityIds:string[]; price:string; currency:string; unit:string; image:string; status:'draft'|'published'|'archived' }
export const UPLOAD_MAX_BYTES = 10 * 1024 * 1024;
export const STORY_VIDEO_MAX_BYTES = UPLOAD_MAX_BYTES;
export interface Post { mediaHeld?:boolean; translations?:Partial<Record<Locale,{title:string;body:string}>>; id:string; userId:string; author?:User; cityId:string; title:string; body:string; images:string[]; video?:{id:string;url:string}; imagePreviews?:{cover?:string;details:(string|null)[]}; likes:number; liked?:boolean; saved?:boolean; saves?:number; createdAt:string; editedAt?:string|null }
export interface PostComment { id:string; body:string; parentId?:string; author?:User; createdAt:string; editedAt?:string|null; likes?:number; liked?:boolean }
export interface PostCommentsPage extends Page<PostComment> { total?:number; repliesEnabled?:true }
export interface PostCommentTranslation { source:string; body:string }
export interface Conversation { id:string; peer:User; cityId?:string; lastMessage?:string; lastSequence?:number; listState?:'default'|'unread'|'removed'|null; isNew?:boolean; unread:number; createdAt:string; updatedAt:string }
export interface GroupConversation extends Omit<Conversation,'peer'|'cityId'> { kind:'group'; title:string }
export interface ConversationMember { id:string; name:string; avatar:string }
export interface Friend extends ConversationMember { friendshipId:string }
export const ACTIVITY_CATEGORIES = ['reactions','comments'] as const;
export type ActivityCategory = typeof ACTIVITY_CATEGORIES[number];
export type ActivityKind = 'like'|'save'|'comment';
export type ActivityCounts = Record<ActivityCategory,number>;
export interface ActivityItem {
 id:string; kind:ActivityKind; actor:ConversationMember; createdAt:string; unread:boolean;
 post?:{id:string;title:string;image?:string}; comment?:{id:string;body:string;parentId?:string};
}
export interface Message { id:string; conversationId:string; senderId:string; senderName?:string; clientMessageId:string; sequence:number; type:'text'|'image'|'contact'|'place'|'package'|'trip'|'friend-request'; body:string; data?:Record<string,unknown>; createdAt:string }
export interface FriendRequest { messageId:string; senderId:string; acceptedAt:string|null }
export interface FriendRequestState { request:FriendRequest|null; canInteract:boolean; canCancelRequests?:boolean }
// Older city-local replies and conversation previews contain this fixed introduction.
export function cityLocalReplyText(accountId:string,body:string):string {
 if(!/^city-local-[a-f0-9]{32}-[1-5]$/.test(accountId))return body;
 return body.replace(/^(?:你好！我是演示账号，下面是自动回复。(?=我只能陪你|时间有限的话|不客气，|在)|Hi! I’m a fictional demo local\. This is an automated reply\. (?=I can chat about|For |You’re welcome\.))/u,'');
}
export interface LayoutJob { id:string; status:'queued'|'running'|'validating'|'ready'|'failed'|'cancelled'; baseRevision:number; layout?:ProfileLayout; error?:string }
export interface RealtimeEvent { event:string; data:Record<string,unknown> }
export type CityMapLabel={name:Localized;kind:'capital'|'city'|'regional'|'district'};
export interface GlobeCommand { bridgeVersion:1; event:'focusPlace'|'clearCountryFocus'|'setMarkers'|'restoreCamera'|'setTheme'|'setActive'; data:Record<string,unknown> }
export interface GlobeEvent { bridgeVersion:1; event:'rendererReady'|'countryLocked'|'placeSelected'|'cityAreaTapped'|'cameraChanged'|'rendererError'; data:Record<string,unknown> }
export const BLOCK_TYPES: BlockType[] = ['intro','prompts','gallery','experiences','skills','cities','packages','posts','social'];
export const PROFILE_THEMES = ['ocean','forest','nocturne'] as const;
export const CURRENCIES: Currency[] = ['USD','CNY','EUR','GBP','JPY'];
export const PRICE_UNITS: PriceUnit[] = ['hour','half-day','day','experience'];
export const DEFAULT_LAYOUT: ProfileLayout = { schemaVersion:1, theme:'nocturne', accent:'#d9a670', blocks:[{id:'intro',type:'intro',span:2,size:'compact'},{id:'prompts',type:'prompts',span:2,size:'compact'},{id:'gallery',type:'gallery',span:2,size:'expanded'},{id:'skills',type:'skills',span:1,size:'compact'},{id:'cities',type:'cities',span:1,size:'compact'},{id:'packages',type:'packages',span:2,size:'expanded'}] };

export * from './translation.js';
export * from './translation-locale.js';

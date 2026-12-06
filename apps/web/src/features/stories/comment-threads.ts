import type {PostComment} from '@yotrip/contracts';

export function groupStoryComments(comments:PostComment[]){
 const byId=new Map(comments.map(comment=>[comment.id,comment]));
 const roots=new Map<string,string>();
 const rootFor=(comment:PostComment)=>{
  const visited=new Set<string>();
  let current=comment;
  while(current.parentId&&!roots.has(current.id)&&!visited.has(current.id)){
   const parent=byId.get(current.parentId);
   if(!parent)break;
   visited.add(current.id);
   current=parent;
  }
  const root=roots.get(current.id)??current.id;
  for(const id of visited)roots.set(id,root);
  return root;
 };
 const replies=new Map<string,PostComment[]>();
 const topLevel:PostComment[]=[];
 for(const comment of comments){
  const root=rootFor(comment);
  if(root===comment.id)topLevel.push(comment);
  else{
   const thread=replies.get(root)??[];
   thread.push(comment);
   replies.set(root,thread);
  }
 }
 return topLevel.flatMap(item=>[
  {item,indented:false},
  ...(replies.get(item.id)??[]).map(item=>({item,indented:true})),
 ]).map(comment=>({...comment,parent:comment.item.parentId?byId.get(comment.item.parentId):undefined}));
}

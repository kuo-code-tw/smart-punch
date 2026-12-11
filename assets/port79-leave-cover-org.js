/* Leave-only official organization scope. Never read the legacy department field. */
(function(root){
'use strict';
function p79LeaveCoverOrgValue_(person,fields,fallbackUnit){
 const sources=[person,person?.orgHierarchy,person?.organization,person?.orgPath].filter(v=>v&&typeof v==='object'&&!Array.isArray(v));
 const clean=v=>typeof v==='string'?v.trim():'';
 let defined=false;
 for(const source of sources)for(const field of fields){
  if(!Object.prototype.hasOwnProperty.call(source,field))continue;
  defined=true;const v=clean(source[field]);
  if(v&&(!fallbackUnit||!/(?:總公司|事業部|事業處)$/.test(v)))return v;
 }
 if(defined||!fallbackUnit)return '';
 for(const source of sources){const v=clean(source.unit);if(v&&!/(?:總公司|事業部|事業處)$/.test(v))return v;}
 return '';
}
function p79LeaveCoverUnit_(person){return p79LeaveCoverOrgValue_(person,['section','orgUnit','sections'],true);}
function p79LeaveCoverSameUnit_(a,b){
 const unit=p79LeaveCoverUnit_(a);
 if(!unit||unit!==p79LeaveCoverUnit_(b))return false;
 // Preserve manual coverage across employers in the same operational unit,
 // but never accept conflicting formal division or office.
 for(const fields of [['division','businessDivision','divisions'],['office','businessOffice','offices']]){
  const x=p79LeaveCoverOrgValue_(a,fields,false),y=p79LeaveCoverOrgValue_(b,fields,false);
  if(x&&y&&x!==y)return false;
 }
 return true;
}
root.P79LeaveCoverOrg={unit:p79LeaveCoverUnit_,sameUnit:p79LeaveCoverSameUnit_};
})(typeof window==='undefined'?globalThis:window);

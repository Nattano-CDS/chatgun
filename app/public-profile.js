// Public profile UI only. All persistence, eligibility, CSRF, and media
// availability decisions remain in the existing authenticated APIs.
export function mountPublicProfile({root, getState, openFriends, openUpload, openPhoto, refresh, escape, mediaUrl}){
  const $=id=>root.querySelector('#'+id);
  const home=$('public-profile-home'),edit=$('public-profile-edit'),settings=$('public-profile-settings');
  const form=$('profile-form'),legacyToolbar=root.querySelector(':scope > .toolbar-actions');
  if(!home||!edit||!settings||!form)throw Error('Public profile markup missing');
  // Relocate the actual existing controls. Do not duplicate their IDs, listeners
  // or persistence paths, and leave the legacy/private test experience untouched.
  $('cg-profile-actions').append($('view-own-profile'));
  $('cg-profile-editor-host').append(form);
  const privacy=$('cg-profile-privacy');
  privacy.append($('hide-discovery'),$('direct-contact-toggle').closest('label'),$('online-preference'));
  $('cg-profile-notification').append($('notification-toggle'));
  $('cg-profile-safety').append($('blocked-list'),$('media-moderation-panel'),$('moderation-link'));
  if(legacyToolbar)legacyToolbar.hidden=true;
  const intro=root.querySelector(':scope > .subtitle');
  if(intro)intro.hidden=true;
  const oldNote=[...form.querySelectorAll('small.wide')].find(el=>el.textContent.includes('ไม่ใช่ Push'));
  if(oldNote)oldNote.hidden=true;
  const legacyGallery=$('manage-gallery');
  legacyGallery.classList.add('cg-profile-legacy-gallery');
  $('profile-avatar').hidden=true;

  function selectTab(name){
    const photos=name==='photos';
    $('cg-profile-photos-tab').setAttribute('aria-pressed',String(photos));
    $('cg-profile-about-tab').setAttribute('aria-pressed',String(!photos));
    $('cg-profile-photos').hidden=!photos;
    $('cg-profile-about').hidden=photos;
  }
  function show(screen='home',{focus=false}={}){
    home.hidden=screen!=='home';edit.hidden=screen!=='edit';settings.hidden=screen!=='settings';
    $('cg-profile-menu').setAttribute('aria-expanded',String(screen==='settings'));
    if(screen==='home')selectTab('photos');
    if(focus){
      const target=screen==='home'?$('cg-profile-menu'):(screen==='edit'?form.elements.name:settings.querySelector('[data-cg-profile-home]'));
      target?.focus({preventScroll:true});
    }
  }
  function render(){
    const state=getState(), p=state.profile;
    if(!p)return;
    $('cg-profile-name').textContent=p.name||'สมาชิก ChatGun';
    $('cg-profile-header-name').textContent=p.name||'โปรไฟล์';
    $('cg-profile-bio').textContent=p.bio||'ยังไม่ได้เพิ่มคำแนะนำตัว';
    const avatar=$('cg-profile-avatar');avatar.textContent=Array.from(p.name||'C')[0]||'C';
    if(state.config.mediaUploadEnabled&&p.selected_photo_id){
      const img=document.createElement('img');img.alt='';img.src=mediaUrl(p.selected_photo_id);avatar.replaceChildren(img);
      img.addEventListener('error',()=>{avatar.textContent=Array.from(p.name||'C')[0]||'C';},{once:true});
    }
    $('cg-profile-friend-count').textContent=String(state.relationships.filter(r=>r.status==='accepted').length);
    $('cg-profile-request-count').textContent=String(state.relationships.filter(r=>r.status==='pending'&&r.requested_by!==state.account.user.id).length);
    $('cg-profile-friends').disabled=!state.config.friendRequestsEnabled;
    $('cg-profile-requests').disabled=!state.config.friendRequestsEnabled;
    const interests=$('cg-profile-interests');interests.replaceChildren();
    const values=String(p.interests||'').split(/[,，]/u).map(i=>i.trim()).filter(Boolean);
    for(const value of values){const chip=document.createElement('span');chip.textContent=value;interests.append(chip);}
    if(!values.length)interests.textContent='ยังไม่ได้เพิ่มความสนใจ';
    const enabled=state.config.mediaUploadEnabled===true;
    const gallery=$('cg-profile-gallery'),photos=enabled?state.myGallery.filter(i=>i.visibility==='public'):[];
    gallery.innerHTML=photos.map(photo=>{
      const status=photo.review_status;
      if(status!=='released')return `<article class="cg-photo-review"><span>${status==='pending'?'รอตรวจสอบ':'ยังไม่เผยแพร่'}</span></article>`;
      return `<article><button type="button" data-cg-photo="${escape(photo.id)}" aria-label="ดูรูปภาพ"><img src="${escape(mediaUrl(photo.id))}" loading="lazy" alt="รูปโปรไฟล์"></button></article>`;
    }).join('')+`<button id="cg-photo-add" type="button" class="cg-photo-add" ${enabled?'':'disabled'}><b aria-hidden="true">+</b>เพิ่มรูปภาพ</button>`;
    $('cg-profile-gallery-status').textContent=enabled?'รูปใหม่จะรอผู้ดูแลตรวจสอบก่อนแสดงให้สมาชิกคนอื่นเห็น':'การอัปโหลดรูปภาพยังไม่เปิดใช้งาน';
  }
  root.addEventListener('click',event=>{
    const b=event.target.closest('button');if(!b)return;
    if(b.id==='cg-profile-menu')show('settings',{focus:true});
    if(b.id==='cg-profile-edit')show('edit',{focus:true});
    if(b.hasAttribute('data-cg-profile-home'))show('home',{focus:true});
    if(b.id==='cg-profile-photos-tab')selectTab('photos');
    if(b.id==='cg-profile-about-tab')selectTab('about');
    if(b.id==='cg-profile-friends'||b.id==='cg-profile-requests')openFriends();
    if(b.id==='cg-settings-refresh')refresh();
    if(b.id==='cg-photo-add'&&getState().config.mediaUploadEnabled===true)openUpload();
    if(b.dataset.cgPhoto&&getState().config.mediaUploadEnabled===true)openPhoto(b.dataset.cgPhoto);
  });
  show();
  return {render,show,selectTab};
}

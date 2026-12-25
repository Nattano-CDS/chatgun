// Public profile UI only. All persistence, eligibility, CSRF, and media
// availability decisions remain in the existing authenticated APIs.
export function mountPublicProfile({root, getState, openFriends, refresh, escape, mediaUrl, sendPhoto, managePhoto, reloadGallery, reportPhoto, notify}){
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

  const uploadDialog=document.querySelector('#cg-profile-upload-dialog'),photoDialog=document.querySelector('#cg-profile-photo-dialog');
  const picker=document.querySelector('#cg-profile-files'),submit=document.querySelector('#cg-upload-submit');
  const uploadStatus=document.querySelector('#cg-upload-status'),previews=document.querySelector('#cg-upload-previews');
  const detail=document.querySelector('#cg-photo-detail'),photoStatus=document.querySelector('#cg-photo-status'),controls=document.querySelector('#cg-photo-controls');
  let uploads=[],reading=false,uploading=false,viewed=null,photoBusy=false;
  const canUseGallery=()=>getState().config.profileGalleryEnabled===true;
  const immediatePublication=()=>getState().config.profileGalleryImmediatePublication===true;
  const canDisplay=p=>p?.displayable===true||p?.review_status==='released';
  const imageStatus={pending:'รอผู้ดูแลตรวจสอบ',rejected:'ไม่ผ่านการตรวจสอบ'};
  async function preparePhoto(file){
    if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>15*1024*1024)throw Error('เลือกรูป JPG, PNG หรือ WebP ขนาดไม่เกิน 15 MB');
    let bitmap=null, image=null;
    try {
      if(typeof createImageBitmap==='function')try{bitmap=await createImageBitmap(file);}catch{}
      if(!bitmap){
        const url=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(file)});
        image=new Image();image.src=url;await image.decode();
      }
      const source=bitmap||image, width=source.width||source.naturalWidth,height=source.height||source.naturalHeight;
      if(!width||!height||width*height>40_000_000)throw Error('รูปมีขนาดใหญ่เกินไป กรุณาลดขนาดก่อน');
      const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{alpha:false});
      if(!ctx)throw Error('อุปกรณ์ไม่รองรับการปรับขนาดรูป');
      let scale=Math.min(1,1600/Math.max(width,height));
      for(let trial=0;trial<8;trial++){
        canvas.width=Math.max(1,Math.round(width*scale));canvas.height=Math.max(1,Math.round(height*scale));
        ctx.fillStyle='#ffffff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(source,0,0,canvas.width,canvas.height);
        const quality=trial%2===0?0.84:0.68;
        const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));
        if(blob?.type==='image/jpeg'&&blob.size<=512*1024){
          const preview=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(blob)});
          return {blob,preview,key:crypto.randomUUID(),done:false};
        }
        if(trial%2===1)scale*=0.75;
      }
      throw Error('ไม่สามารถปรับรูปให้เล็กกว่า 512 KB ได้');
    }finally{bitmap?.close();}
  }
  function renderUpload(){
    previews.innerHTML=uploads.map(item=>`<article><img src="${escape(item.preview)}" alt="${item.done?'ส่งรูปแล้ว':'รูปตัวอย่างก่อนส่ง'}"></article>`).join('');
    picker.disabled=reading||uploading;
    submit.disabled=reading||uploading||!uploads.some(i=>!i.done);
    uploadDialog.querySelectorAll('[data-cg-upload-close]').forEach(b=>b.disabled=uploading||reading);
  }
  function openUploadDialog(){
    if(!canUseGallery()||uploading)return;
    uploads=[];picker.value='';uploadStatus.textContent='';
    document.querySelector('#cg-upload-publication-notice').textContent=immediatePublication()?'เมื่อกดเผยแพร่ รูปทั่วไปของคุณจะแสดงทันทีให้สมาชิกที่มีสิทธิ์ดูโปรไฟล์ และผู้ดูแลจะตรวจสอบภายหลัง ห้ามอัปโหลดรูปต้องห้ามหรือรูปที่ไม่มีสิทธิ์เผยแพร่':'เลือกรูปทั่วไปของคุณ (JPG, PNG หรือ WebP) รูปจะรอ Admin ตรวจสอบก่อนแสดงให้สมาชิกคนอื่นเห็น';
    submit.textContent=immediatePublication()?'เผยแพร่รูป':'ส่งรูปให้ตรวจสอบ';
    renderUpload();uploadDialog.showModal();
  }
  picker.addEventListener('change',async()=>{
    if(reading||uploading||!canUseGallery())return;
    const files=[...picker.files];uploads=[];reading=true;uploadStatus.textContent='กำลังปรับขนาดรูปภาพ…';renderUpload();
    const remaining=Math.max(0,12-getState().myGallery.length);
    let skipped=0;
    for(const file of files.slice(0,Math.min(3,remaining))){
      try{uploads.push(await preparePhoto(file));}catch{skipped++;}
    }
    skipped+=Math.max(0,files.length-Math.min(3,remaining));
    reading=false;uploadStatus.textContent=`พร้อมส่ง ${uploads.length} รูป${skipped?' · ข้าม '+skipped+' รูป (เลือกได้ครั้งละ 3 รูป หรือไฟล์ไม่รองรับ)':''}`;
    renderUpload();
  });
  uploadDialog.querySelectorAll('[data-cg-upload-close]').forEach(b=>b.addEventListener('click',()=>{if(!uploading&&!reading)uploadDialog.close();}));
  uploadDialog.addEventListener('cancel',e=>{if(uploading||reading)e.preventDefault()});
  uploadDialog.addEventListener('close',()=>{uploads=[];picker.value='';previews.replaceChildren();});
  submit.addEventListener('click',async()=>{
    if(uploading||reading||!canUseGallery())return;
    uploading=true;renderUpload();let failure='';
    try{
      for(const item of uploads.filter(i=>!i.done)){
        uploadStatus.textContent=immediatePublication()?'กำลังเผยแพร่รูป…':'กำลังส่งรูปให้ผู้ดูแลตรวจสอบ…';
        try{await sendPhoto(item.blob,item.key,immediatePublication());item.done=true;renderUpload();}catch(error){failure=error.message;break;}
      }
      await reloadGallery();
      const saved=uploads.filter(i=>i.done).length;
      uploadStatus.textContent=failure?`ส่งแล้ว ${saved} รูป · ${failure} · สามารถลองส่งรูปที่เหลืออีกครั้ง`:`ส่งแล้ว ${saved} รูป · ${immediatePublication()?'เผยแพร่แล้ว รอตรวจภายหลัง':'รอผู้ดูแลตรวจสอบ'}`;
      if(!failure){uploadDialog.close();notify(immediatePublication()?'เผยแพร่รูปแล้ว':'ส่งรูปแล้ว รอผู้ดูแลตรวจสอบ');}
    }catch(error){uploadStatus.textContent='โหลดผลไม่สำเร็จ: '+error.message;}finally{uploading=false;renderUpload();}
  });
  function openViewer(p,own){
    if(!canUseGallery()||!p)return;
    viewed={p,own};
    photoStatus.textContent='';
    detail.replaceChildren();
    if(canDisplay(p)){
      const img=document.createElement('img');img.alt='รูปโปรไฟล์';img.src=mediaUrl(p.id);
      img.addEventListener('error',()=>{photoStatus.textContent='ไม่สามารถแสดงรูปได้ หรือสิทธิ์การเข้าถึงเปลี่ยนแปลงแล้ว';},{once:true});detail.append(img);
    }else{
      const label=document.createElement('div');label.className='cg-photo-review';label.textContent=imageStatus[p.review_status]||'ยังไม่เผยแพร่';detail.append(label);
    }
    controls.innerHTML=own?`<button type="button" class="secondary" data-cg-photo-action="select" ${!canDisplay(p)||p.selected?'disabled':''}>${p.selected?'รูปโปรไฟล์ปัจจุบัน':'ใช้เป็นรูปโปรไฟล์'}</button><button type="button" class="secondary" data-cg-photo-action="delete">ลบรูปภาพ</button>`:`<button type="button" class="secondary" data-cg-photo-action="report">รายงานรูปภาพ</button>`;
    photoDialog.showModal();
  }
  photoDialog.querySelector('[data-cg-photo-close]').addEventListener('click',()=>{if(!photoBusy)photoDialog.close();});
  photoDialog.addEventListener('cancel',e=>{if(photoBusy)e.preventDefault()});
  photoDialog.addEventListener('close',()=>{viewed=null;detail.replaceChildren();controls.replaceChildren();});
  controls.addEventListener('click',async e=>{
    const button=e.target.closest('[data-cg-photo-action]');
    if(!button||!viewed||photoBusy)return;
    const {p,own}=viewed,action=button.dataset.cgPhotoAction;
    if(action==='report'&&!own){photoDialog.close();reportPhoto(p.id);return;}
    if(!own||!['select','delete'].includes(action))return;
    if(action==='delete'&&!confirm('ลบรูปนี้หรือไม่? รูปจะถูกซ่อนทันทีและส่งเข้าคิวลบไฟล์'))return;
    photoBusy=true;[...controls.querySelectorAll('button')].forEach(b=>b.disabled=true);
    try{await managePhoto(action,p.id);await reloadGallery();photoDialog.close();notify(action==='delete'?'ลบรูปแล้วและส่งเข้าคิวลบไฟล์':'ตั้งรูปโปรไฟล์แล้ว');}
    catch(error){photoStatus.textContent=error.message;[...controls.querySelectorAll('button')].forEach(b=>b.disabled=b.dataset.cgPhotoAction==='select'&&(!canDisplay(p)||p.selected));}
    finally{photoBusy=false;}
  });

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
  let avatarSignature="",gallerySignature="",avatarRetryAt=0;
  function render(){
    const state=getState(), p=state.profile;
    if(!p)return;
    $('cg-profile-name').textContent=p.name||'สมาชิก ChatGun';
    $('cg-profile-header-name').textContent=p.name||'โปรไฟล์';
    $('cg-profile-bio').textContent=p.bio||'ยังไม่ได้เพิ่มคำแนะนำตัว';
    const avatar=$('cg-profile-avatar');
    const chosen=canUseGallery()?state.myGallery.find(i=>i.selected&&canDisplay(i)):null;
    const nextAvatar=JSON.stringify([p.name,chosen?.id]);
    if(nextAvatar!==avatarSignature||(avatarRetryAt>0&&Date.now()>=avatarRetryAt)){
      avatarSignature=nextAvatar;avatarRetryAt=0;avatar.textContent=Array.from(p.name||'C')[0]||'C';
      if(chosen){
        const img=document.createElement('img');img.alt='';
        img.addEventListener('error',()=>{if(avatarSignature===nextAvatar&&avatar.contains(img)){avatar.textContent=Array.from(p.name||'C')[0]||'C';avatarRetryAt=Date.now()+30000;}},{once:true});
        avatar.replaceChildren(img);img.src=mediaUrl(chosen.id);
      }
    }
    $('cg-profile-friend-count').textContent=String(state.relationships.filter(r=>r.status==='accepted').length);
    $('cg-profile-request-count').textContent=String(state.relationships.filter(r=>r.status==='pending'&&r.requested_by!==state.account.user.id).length);
    $('cg-profile-friends').disabled=!state.config.friendRequestsEnabled;
    $('cg-profile-requests').disabled=!state.config.friendRequestsEnabled;
    const interests=$('cg-profile-interests');interests.replaceChildren();
    const values=String(p.interests||'').split(/[,，]/u).map(i=>i.trim()).filter(Boolean);
    for(const value of values){const chip=document.createElement('span');chip.textContent=value;interests.append(chip);}
    if(!values.length)interests.textContent='ยังไม่ได้เพิ่มความสนใจ';
    const enabled=canUseGallery();
    const gallery=$('cg-profile-gallery'),photos=enabled?state.myGallery:[];
    const signature=JSON.stringify([enabled,photos.map(p=>[p.id,p.review_status,p.displayable,p.selected])]);
    if(signature!==gallerySignature){gallerySignature=signature;gallery.innerHTML=photos.map(photo=>{
      const status=photo.review_status;
      if(!canDisplay(photo))return `<article><button type="button" class="cg-photo-review" data-cg-photo="${escape(photo.id)}">${escape(imageStatus[status]||'ยังไม่เผยแพร่')}</button></article>`;
      return `<article><button type="button" data-cg-photo="${escape(photo.id)}" aria-label="ดูรูปภาพ"><img src="${escape(mediaUrl(photo.id))}" loading="lazy" alt="รูปโปรไฟล์"></button>${photo.selected?'<span class="cg-selected-photo">รูปหลัก</span>':''}</article>`;
    }).join('')+`<button id="cg-photo-add" type="button" class="cg-photo-add" ${enabled&&photos.length<12?'':'disabled'}><b aria-hidden="true">+</b>เพิ่มรูปภาพ</button>`;}
    $('cg-profile-gallery-status').textContent=enabled?`${photos.length}/12 รูป · ${immediatePublication()?'รูปใหม่เผยแพร่ทันทีและตรวจสอบภายหลัง':'รูปใหม่รอผู้ดูแลตรวจสอบก่อนเผยแพร่'}`:'การอัปโหลดรูปภาพยังไม่เปิดใช้งาน';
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
    if(b.id==='cg-photo-add'&&canUseGallery())openUploadDialog();
    if(b.dataset.cgPhoto&&canUseGallery())openViewer(getState().myGallery.find(p=>p.id===b.dataset.cgPhoto),true);
  });
  show();
  return {render,show,selectTab,openViewer};
}

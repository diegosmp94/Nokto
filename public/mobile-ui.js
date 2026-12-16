'use strict';
for (const [sidebarSelector, triggerSelector] of [['#ws-sidebar','#ws-menu'],['#sidebar','#nav-toggle']]) {
  const sidebar=document.querySelector(sidebarSelector), trigger=document.querySelector(triggerSelector);
  if (!sidebar || !trigger) continue;
  const close=document.createElement('button');
  close.type='button'; close.className='mobile-close'; close.textContent='Fermer le menu';
  sidebar.prepend(close);
  function closeSidebar() {
    if (sidebar.classList.contains('open')) { trigger.click(); trigger.focus(); }
  }
  close.addEventListener('click',closeSidebar);
  const observer=new MutationObserver(() => {
    if (sidebar.classList.contains('open')) close.focus({preventScroll:true});
  });
  observer.observe(sidebar,{attributes:true,attributeFilter:['class']});
  document.addEventListener('keydown',event => {
    if (event.key!=='Tab' || !sidebar.classList.contains('open')) return;
    const items=[...sidebar.querySelectorAll('a[href],button:not([disabled]),input:not([disabled])')]
      .filter(el => el.getClientRects().length);
    if (!items.length) return;
    if (event.shiftKey && document.activeElement===items[0]) { event.preventDefault(); items.at(-1).focus(); }
    else if (!event.shiftKey && document.activeElement===items.at(-1)) { event.preventDefault(); items[0].focus(); }
  });
  document.addEventListener('keydown',event => { if (event.key==='Escape') closeSidebar(); });
  matchMedia('(max-width:760px)').addEventListener('change',event => { if (!event.matches) closeSidebar(); });
}
const menu=document.querySelector('#menu-toggle,#menu');
const nav=document.querySelector('#navigation,#nav');
if (menu && nav) {
  function closeMenu() {
    if (menu.getAttribute('aria-expanded')==='true') { menu.click(); menu.focus(); }
  }
  document.addEventListener('keydown',event => { if (event.key==='Escape') closeMenu(); });
  document.addEventListener('click',event => { if (!event.target.closest('.site-header')) closeMenu(); });
}

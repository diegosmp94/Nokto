'use strict';
const rail = document.querySelector('#metiers .category-grid');
const railButtons = [...document.querySelectorAll('[data-rail]')];
if (rail && railButtons.length) {
  function updateRail() {
    const end = rail.scrollWidth - rail.clientWidth;
    railButtons.forEach(button => {
      button.disabled = Number(button.dataset.rail) < 0 ? rail.scrollLeft <= 2 : rail.scrollLeft >= end - 2;
    });
  }
  railButtons.forEach(button => button.addEventListener('click', () => {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    rail.scrollBy({left:Number(button.dataset.rail) * rail.clientWidth * .75, behavior:reduced?'instant':'smooth'});
  }));
  rail.addEventListener('scroll',updateRail,{passive:true});
  new ResizeObserver(updateRail).observe(rail);
  new MutationObserver(updateRail).observe(rail,{childList:true});
  updateRail();
}

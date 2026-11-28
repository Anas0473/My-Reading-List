// Fades book covers in once they load (see src/styles/motion.css). Covers are hidden only after
// this runs, and every cover is marked on load or error, so a cover can never stay invisible.
const COVER_SELECTOR = '.search-card img, .card .cover-img';

function watchCover(image: HTMLImageElement) {
  if (image.dataset.loaded !== undefined) return;
  const show = () => { image.dataset.loaded = ''; };
  if (image.complete) {
    show();
    return;
  }
  image.addEventListener('load', show, { once: true });
  image.addEventListener('error', show, { once: true });
}

function watchWithin(node: Node) {
  if (!(node instanceof Element)) return;
  if (node.matches(COVER_SELECTOR)) watchCover(node as HTMLImageElement);
  node.querySelectorAll<HTMLImageElement>(COVER_SELECTOR).forEach(watchCover);
}

export function enableCoverFade() {
  if (typeof MutationObserver === 'undefined') return;
  const root = document.documentElement;
  if (root.classList.contains('cover-fade')) return;
  watchWithin(document.body);
  new MutationObserver((records) => {
    records.forEach((record) => record.addedNodes.forEach(watchWithin));
  }).observe(document.body, { childList: true, subtree: true });
  root.classList.add('cover-fade');
}

/** Placeholder cards shown while results load; screen readers get the status text instead. */
export function skeletonCards(count: number, status = '') {
  const card = '<div class="skeleton-card" aria-hidden="true"><span class="skeleton-cover"></span>'
    + '<span class="skeleton-line"></span><span class="skeleton-line short"></span></div>';
  const statusText = status ? `<p class="visually-hidden" role="status">${status}</p>` : '';
  return `${statusText}${card.repeat(count)}`;
}

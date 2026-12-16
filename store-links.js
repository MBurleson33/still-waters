// store-links.js — "Get the app" buttons for the website.
//
// THE SWITCH: paste each store link below when that app goes live.
// While a link is empty, its button stays hidden. Inside the iOS/Android app, no buttons show.
//
//   iPhone:  https://apps.apple.com/app/id<APPLE-ID>   (App Store Connect → App Information → Apple ID)
//   Android: https://play.google.com/store/apps/details?id=com.treetopbusiness.stillwaters
window.SW_STORES = {
  ios: '',
  android: ''
};

(function () {
  'use strict';
  function render() {
    var s = window.SW_STORES || {};
    if (window.SWNative && window.SWNative.isNative) return;
    if (!s.ios && !s.android) return;

    var css = document.createElement('style');
    css.textContent = [
      '.sw-store-row{display:flex;flex-wrap:wrap;gap:10px;justify-content:center;margin:18px 0 6px}',
      '.sw-store-btn{display:inline-flex;align-items:center;gap:9px;padding:10px 18px;border-radius:12px;background:#2E2621;color:#FAF7F2;',
      'text-decoration:none;font-family:"DM Sans",-apple-system,sans-serif;font-size:14px;font-weight:500;line-height:1;transition:opacity .2s}',
      '.sw-store-btn:hover{opacity:.85}',
      '.sw-store-btn svg{width:18px;height:18px;flex-shrink:0}',
      '.sw-store-btn small{display:block;font-size:10px;font-weight:400;opacity:.7;letter-spacing:.04em;margin-bottom:3px}'
    ].join('');
    document.head.appendChild(css);

    var apple = '<svg viewBox="0 0 17 20" fill="currentColor" aria-hidden="true"><path d="M14.05 10.63c-.02-2.2 1.8-3.26 1.88-3.31-1.02-1.5-2.62-1.7-3.19-1.72-1.36-.14-2.65.8-3.34.8-.69 0-1.75-.78-2.88-.76-1.48.02-2.85.86-3.61 2.19-1.54 2.67-.39 6.62 1.11 8.79.73 1.06 1.6 2.25 2.75 2.2 1.1-.04 1.52-.71 2.85-.71 1.33 0 1.71.71 2.88.69 1.19-.02 1.94-1.08 2.67-2.14.84-1.23 1.19-2.42 1.21-2.48-.03-.01-2.32-.89-2.33-3.55zM11.86 4.17c.61-.74 1.02-1.76.91-2.78-.88.04-1.94.59-2.57 1.32-.56.65-1.06 1.69-.93 2.69.98.08 1.98-.5 2.59-1.23z"/></svg>';
    var android = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17.6 9.48l1.84-3.18a.38.38 0 0 0-.66-.38l-1.86 3.22a11.4 11.4 0 0 0-9.84 0L5.22 5.92a.38.38 0 0 0-.66.38L6.4 9.48A10.8 10.8 0 0 0 1 18h22a10.8 10.8 0 0 0-5.4-8.52zM7 15.25a1.25 1.25 0 1 1 0-2.5 1.25 1.25 0 0 1 0 2.5zm10 0a1.25 1.25 0 1 1 0-2.5 1.25 1.25 0 0 1 0 2.5z"/></svg>';

    var html = '';
    if (s.ios) html += '<a class="sw-store-btn" href="' + s.ios + '" target="_blank" rel="noopener">' + apple + '<span><small>Get the app for</small>iPhone</span></a>';
    if (s.android) html += '<a class="sw-store-btn" href="' + s.android + '" target="_blank" rel="noopener">' + android + '<span><small>Get the app for</small>Android</span></a>';

    var spots = document.querySelectorAll('[data-store-links]');
    for (var i = 0; i < spots.length; i++) spots[i].innerHTML = '<div class="sw-store-row">' + html + '</div>';
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', render);
  else render();
})();

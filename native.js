// native.js — Still Waters native-app bridge
// Loaded by every page. On the website it does nothing except define
// window.SWNative = { isNative: false }. Inside the iOS app (Capacitor),
// it adds native sign-in, push, share, haptics and safe-area handling.
(function () {
  'use strict';

  var C = window.Capacitor;
  var isNative = !!(C && typeof C.isNativePlatform === 'function' && C.isNativePlatform());
  var SW = (window.SWNative = {
    isNative: isNative,
    platform: isNative ? C.getPlatform() : 'web',
    haptic: function () {},
    share: null
  });
  if (!isNative) return;

  var SUPABASE_URL = 'https://olhpiqxxofcwlkpvimug.supabase.co';
  var SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9saHBpcXh4b2Zjd2xrcHZpbXVnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQ1NzgxMzgsImV4cCI6MjA5MDE1NDEzOH0.7t8CE_VxXzHCEpLIFOiwRFbgsWQWRQ42QxlESgE1tGQ';
  var SESSION_KEY = 'sb-olhpiqxxofcwlkpvimug-auth-token';
  var SITE_HOST = /(^|\.)by-still-waters\.com$/;
  // Android push needs Firebase (google-services.json) built into the app. Builds before this one
  // were made without it, and asking them to register would crash, so only newer builds get push.
  var ANDROID_PUSH_MIN_BUILD = 6;
  var pushAvailable = SW.platform === 'ios';
  var pushChecked = SW.platform === 'ios' ? Promise.resolve() : null;
  function checkPush() {
    if (pushChecked) return pushChecked;
    pushChecked = (SW.platform === 'android' && App.getInfo ? App.getInfo() : Promise.resolve(null))
      .then(function (info) { pushAvailable = !!info && parseInt(info.build, 10) >= ANDROID_PUSH_MIN_BUILD; })
      .catch(function () { pushAvailable = false; });
    return pushChecked;
  }

  // The app loads the live site, so Capacitor's JS library isn't bundled and registerPlugin
  // may not exist. Native plugins are always exposed on Capacitor.Plugins, so use those first.
  var P = function (name) {
    if (C.Plugins && C.Plugins[name]) return C.Plugins[name];
    if (typeof C.registerPlugin === 'function') return C.registerPlugin(name);
    return {};
  };
  // ── Look & feel ─────────────────────────────────────────────
  var root = document.documentElement;
  root.classList.add('native-app', 'native-' + SW.platform);

  var App = P('App');
  var Haptics = P('Haptics');
  var Share = P('Share');
  var Push = P('PushNotifications');
  var AppleSignIn = P('SignInWithApple');

  var vp = document.querySelector('meta[name="viewport"]');
  if (vp && vp.content.indexOf('viewport-fit') === -1) vp.content += ', viewport-fit=cover';

  var css = document.createElement('style');
  css.textContent = [
    // Push the fixed top nav (and everything sized from --nav-h) below the notch
    'html.native-app { --nav-h: calc(56px + env(safe-area-inset-top)); }',
    '@media (min-width: 768px) { html.native-app { --nav-h: calc(72px + env(safe-area-inset-top)); } }',
    'html.native-app #nav { padding-top: env(safe-area-inset-top); }',
    // Sign-in page: keep content clear of the notch, hide the link back to the marketing page
    'html.native-app .auth-panel { padding-top: calc(env(safe-area-inset-top) + 12px); }',
    'html.native-app .auth-back { display: none !important; }',
    // Feel like an app: no long-press callouts or tap flashes on UI chrome
    'html.native-app body { -webkit-tap-highlight-color: transparent; -webkit-touch-callout: none; }',
    'html.native-app input, html.native-app textarea, html.native-app [contenteditable] { -webkit-touch-callout: default; }'
  ].join('\n');
  (document.head || root).appendChild(css);

  // The marketing landing page isn't part of the app
  var path = location.pathname;
  if (path === '/' || path === '/index.html') {
    location.replace(localStorage.getItem(SESSION_KEY) ? '/feed' : '/auth');
    return;
  }

  // ── Deep links (universal links: https://by-still-waters.com/...) ──
  App.addListener('appUrlOpen', function (ev) {
    try {
      var u = new URL(ev.url);
      if (SITE_HOST.test(u.hostname)) {
        location.href = u.pathname + u.search + u.hash;
      }
    } catch (e) { /* ignore malformed URLs */ }
  });

  // ── Haptics ─────────────────────────────────────────────────
  SW.haptic = function (style) {
    Haptics.impact({ style: style || 'LIGHT' }).catch(function () {});
  };

  // ── Native share sheet ──────────────────────────────────────
  SW.share = function (opts) {
    return Share.share({
      title: opts.title || 'Still Waters',
      text: opts.text || '',
      url: opts.url || undefined,
      dialogTitle: opts.title || 'Share'
    }).catch(function () {}); // user cancelled
  };

  // ── Sessions ────────────────────────────────────────────────
  function saveSession(data) {
    localStorage.setItem(SESSION_KEY, JSON.stringify({
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_in: data.expires_in || 3600,
      expires_at: data.expires_at || Math.floor(Date.now() / 1000) + (data.expires_in || 3600),
      token_type: 'bearer'
    }));
  }

  async function sha256Hex(str) {
    var buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
    return Array.from(new Uint8Array(buf)).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
  }

  function randomString(len) {
    var bytes = new Uint8Array(len);
    crypto.getRandomValues(bytes);
    return Array.from(bytes).map(function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }

  // Shows Apple's sign-in sheet and returns { response, rawNonce }
  async function appleSheet() {
    var rawNonce = randomString(16);
    var hashedNonce = await sha256Hex(rawNonce);
    var result = await AppleSignIn.authorize({
      clientId: 'com.treetopbusiness.stillwaters',
      redirectURI: 'https://by-still-waters.com/auth',
      scopes: 'email name',
      nonce: hashedNonce
    });
    return { response: result.response, rawNonce: rawNonce };
  }

  // Attach Sign in with Apple to the account that's signed in now (needs Manual Linking on in Supabase)
  SW.connectApple = async function (accessToken) {
    var sheet = await appleSheet();
    var res = await fetch(SUPABASE_URL + '/auth/v1/token?grant_type=id_token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_ANON_KEY, 'Authorization': 'Bearer ' + accessToken },
      body: JSON.stringify({ provider: 'apple', id_token: sheet.response.identityToken, nonce: sheet.rawNonce, link_identity: true })
    });
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) {
      var msg = String(data.msg || data.error_description || data.message || '');
      var err = new Error(msg || ('Linking failed (' + res.status + ')'));
      err.code = /already|exists|linked/i.test(msg) ? 'already_linked'
               : /manual linking/i.test(msg) ? 'linking_disabled' : 'failed';
      throw err;
    }
    if (data.access_token) saveSession(data);
    return data;
  };

  // Native "Sign in with Apple" sheet → Supabase session
  SW.signInWithApple = async function () {
    var sheet = await appleSheet();
    var r = sheet.response;
    var rawNonce = sheet.rawNonce;
    var res = await fetch(SUPABASE_URL + '/auth/v1/token?grant_type=id_token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_ANON_KEY },
      body: JSON.stringify({ provider: 'apple', id_token: r.identityToken, nonce: rawNonce })
    });
    if (!res.ok) throw new Error('Apple sign-in failed (' + res.status + ')');
    var data = await res.json();
    saveSession(data);
    // Apple only shares the person's name on their very first sign-in, so save it right away
    var name = [r.givenName, r.familyName].filter(Boolean).join(' ');
    if (name) {
      var auth = { 'Content-Type': 'application/json', 'apikey': SUPABASE_ANON_KEY, 'Authorization': 'Bearer ' + data.access_token };
      await fetch(SUPABASE_URL + '/auth/v1/user', {
        method: 'PUT', headers: auth, body: JSON.stringify({ data: { full_name: name } })
      }).catch(function () {});
      // Fill the profile name only if it's still empty (never overwrite an existing one)
      await fetch(SUPABASE_URL + '/rest/v1/profiles?id=eq.' + data.user.id + '&full_name=is.null', {
        method: 'PATCH',
        headers: Object.assign({ 'Content-Profile': 'stillwaters', 'Prefer': 'return=minimal' }, auth),
        body: JSON.stringify({ full_name: name })
      }).catch(function () {});
    }
    return data;
  };

  // 6-digit code from the sign-in email → Supabase session
  // (works even when the email link opens in Safari instead of the app)
  SW.verifyEmailCode = async function (email, code) {
    var res = await fetch(SUPABASE_URL + '/auth/v1/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_ANON_KEY },
      body: JSON.stringify({ type: 'email', email: email, token: code })
    });
    if (!res.ok) throw new Error('That code didn’t work. Check it and try again, or request a new one.');
    var data = await res.json();
    saveSession(data);
    return data;
  };

  // ── Push notifications (APNs) ───────────────────────────────
  // ctx: { getToken(), userId, onOpen(url), setLabel(text, color), toast(msg) }
  var pushCtx = null;
  var listenersAdded = false;

  async function saveDeviceToken(deviceToken) {
    if (!pushCtx) return;
    var headers = {
      'apikey': SUPABASE_ANON_KEY,
      'Authorization': 'Bearer ' + pushCtx.getToken(),
      'Content-Type': 'application/json',
      'Content-Profile': 'stillwaters',
      'Accept-Profile': 'stillwaters',
      'Prefer': 'return=minimal'
    };
    var endpoint = (SW.platform === 'android' ? 'fcm:' : 'apns:') + deviceToken;
    localStorage.setItem('sw-device-endpoint', endpoint);
    // Skip if this device is already saved for this user
    var check = await fetch(SUPABASE_URL + '/rest/v1/push_subscriptions?select=id&user_id=eq.' + pushCtx.userId +
      '&endpoint=eq.' + encodeURIComponent(endpoint), { headers: headers });
    if (check.ok && (await check.json()).length) return;
    var res = await fetch(SUPABASE_URL + '/rest/v1/push_subscriptions', {
      method: 'POST',
      headers: headers,
      body: JSON.stringify({
        user_id: pushCtx.userId,
        endpoint: endpoint,
        platform: SW.platform,
        device_token: deviceToken
      })
    });
    if (!res.ok && res.status !== 409) console.error('Saving device token failed', res.status, await res.text());
  }

  function addPushListeners() {
    if (listenersAdded) return;
    listenersAdded = true;
    Push.addListener('registration', function (t) { saveDeviceToken(t.value); });
    Push.addListener('registrationError', function (e) { console.error('APNs registration error', e); });
    Push.addListener('pushNotificationActionPerformed', function (action) {
      var data = (action.notification && action.notification.data) || {};
      if (data.url && pushCtx && pushCtx.onOpen) pushCtx.onOpen(data.url);
    });
  }

  function labelFor(state) {
    if (!pushCtx || !pushCtx.setLabel) return;
    if (state === 'granted') pushCtx.setLabel('Notifications enabled ✓', 'var(--sage)');
    else if (state === 'denied') pushCtx.setLabel('Notifications blocked', 'var(--stone)');
    else pushCtx.setLabel('Enable notifications', '');
  }

  // Called once the user is signed in. Registers silently if already allowed.
  SW.initPush = async function (ctx) {
    pushCtx = ctx;
    await checkPush();
    if (!pushAvailable) { if (ctx.setLabel) ctx.setLabel('Notifications coming soon', 'var(--stone)'); return; }
    addPushListeners();
    var perm = await Push.checkPermissions();
    labelFor(perm.receive);
    if (perm.receive === 'granted') await Push.register();
    Push.removeAllDeliveredNotifications().catch(function () {});
  };

  // Called from the "Enable notifications" menu item
  SW.requestPush = async function () {
    await checkPush();
    if (!pushAvailable) return 'unavailable';
    var perm = await Push.checkPermissions();
    if (perm.receive === 'denied') {
      return 'denied';
    }
    if (perm.receive !== 'granted') perm = await Push.requestPermissions();
    labelFor(perm.receive);
    if (perm.receive === 'granted') await Push.register();
    return perm.receive;
  };

  // Remove this phone's push registration for the signed-in user (called on sign-out)
  SW.forgetDevice = async function (accessToken) {
    var endpoint = localStorage.getItem('sw-device-endpoint');
    if (!endpoint) return;
    await fetch(SUPABASE_URL + '/rest/v1/push_subscriptions?endpoint=eq.' + encodeURIComponent(endpoint), {
      method: 'DELETE',
      headers: {
        'apikey': SUPABASE_ANON_KEY,
        'Authorization': 'Bearer ' + accessToken,
        'Content-Profile': 'stillwaters'
      }
    });
    localStorage.removeItem('sw-device-endpoint');
  };

  // Clear the app icon badge whenever the app comes back to the foreground
  App.addListener('appStateChange', function (s) {
    if (s.isActive && pushAvailable) Push.removeAllDeliveredNotifications().catch(function () {});
  });
})();

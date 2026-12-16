// api/send-push.js
// Sends a push notification to a user's subscribed devices

import webpush from 'web-push';
import http2 from 'node:http2';
import crypto from 'node:crypto';

const SUPABASE_URL = 'https://olhpiqxxofcwlkpvimug.supabase.co';

webpush.setVapidDetails(
  process.env.VAPID_EMAIL,
  process.env.VAPID_PUBLIC_KEY,
  process.env.VAPID_PRIVATE_KEY
);

// ── Apple Push Notification service (iOS app) ──
// Env: APNS_KEY_ID, APNS_TEAM_ID, APNS_KEY_P8 (the .p8 file contents), optional APNS_BUNDLE_ID
const APNS_HOST = 'https://api.push.apple.com';
const APNS_TOPIC = process.env.APNS_BUNDLE_ID || 'com.treetopbusiness.stillwaters';
let apnsJwt = { token: null, at: 0 };

function getApnsJwt() {
  // Apple wants the same token reused for 20–60 minutes
  if (apnsJwt.token && Date.now() - apnsJwt.at < 40 * 60 * 1000) return apnsJwt.token;
  const b64 = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
  const header = b64({ alg: 'ES256', kid: process.env.APNS_KEY_ID });
  const claims = b64({ iss: process.env.APNS_TEAM_ID, iat: Math.floor(Date.now() / 1000) });
  const key = process.env.APNS_KEY_P8.replace(/\\n/g, '\n');
  const sig = crypto.sign('sha256', Buffer.from(`${header}.${claims}`), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  apnsJwt = { token: `${header}.${claims}.${sig}`, at: Date.now() };
  return apnsJwt.token;
}

function sendApns(client, deviceToken, { title, body, url, tag }) {
  return new Promise((resolve, reject) => {
    const req = client.request({
      ':method': 'POST',
      ':path': `/3/device/${deviceToken}`,
      'authorization': `bearer ${getApnsJwt()}`,
      'apns-topic': APNS_TOPIC,
      'apns-push-type': 'alert',
      'apns-priority': '10',
      ...(tag ? { 'apns-collapse-id': String(tag).slice(0, 64) } : {})
    });
    let status = 0, data = '';
    req.on('response', h => { status = h[':status']; });
    req.setEncoding('utf8');
    req.on('data', c => { data += c; });
    req.on('end', () => {
      if (status === 200) return resolve();
      const err = new Error(`APNs ${status} ${data}`);
      // 410 = token no longer active; 400 BadDeviceToken = token from another environment/app
      err.statusCode = status === 400 && /BadDeviceToken/.test(data) ? 410 : status;
      reject(err);
    });
    req.on('error', reject);
    req.end(JSON.stringify({ aps: { alert: { title, body }, sound: 'default', 'thread-id': tag || 'still-waters' }, url }));
  });
}

// ── Firebase Cloud Messaging (Android app) ──
// Env: FCM_SERVICE_ACCOUNT_JSON (the Firebase service account key file contents)
let fcmAuth = { token: null, exp: 0, projectId: null };

async function getFcmAccess() {
  if (fcmAuth.token && Date.now() < fcmAuth.exp - 60_000) return fcmAuth;
  const sa = JSON.parse(process.env.FCM_SERVICE_ACCOUNT_JSON);
  const now = Math.floor(Date.now() / 1000);
  const b64 = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
  const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({
    iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600
  })}`;
  const sig = crypto.sign('sha256', Buffer.from(unsigned), sa.private_key).toString('base64url');
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${sig}` })
  });
  if (!r.ok) throw new Error(`FCM auth ${r.status} ${await r.text()}`);
  const j = await r.json();
  fcmAuth = { token: j.access_token, exp: Date.now() + j.expires_in * 1000, projectId: sa.project_id };
  return fcmAuth;
}

async function sendFcm(deviceToken, { title, body, url, tag }) {
  const { token, projectId } = await getFcmAccess();
  const r = await fetch(`https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: {
      token: deviceToken,
      notification: { title, body },
      data: { url: url || '/feed' },
      android: { priority: 'high', notification: { ...(tag ? { tag: String(tag).slice(0, 64) } : {}), sound: 'default' } }
    } })
  });
  if (r.ok) return;
  const text = await r.text();
  const err = new Error(`FCM ${r.status} ${text}`);
  // Token no longer valid → tell the caller to delete it
  err.statusCode = (r.status === 404 || /UNREGISTERED|registration-token-not-registered/.test(text)) ? 410 : r.status;
  throw err;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) return res.status(401).json({ error: 'Unauthorized' });

  const token = authHeader.replace('Bearer ', '');
  const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

  try {
    // Verify the calling user
    const userRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { 'apikey': SERVICE_ROLE_KEY, 'Authorization': `Bearer ${token}` }
    });
    if (!userRes.ok) return res.status(401).json({ error: 'Invalid token' });

    const { userId, title, body, url, tag } = req.body;
    if (!userId) return res.status(400).json({ error: 'userId required' });

    // Get all subscriptions for this user
    const subRes = await fetch(
      `${SUPABASE_URL}/rest/v1/push_subscriptions?user_id=eq.${userId}&select=*`,
      { headers: { 'apikey': SERVICE_ROLE_KEY, 'Authorization': `Bearer ${SERVICE_ROLE_KEY}`, 'Accept-Profile': 'stillwaters' } }
    );
    if (!subRes.ok) return res.status(500).json({ error: 'Could not fetch subscriptions' });

    const subscriptions = await subRes.json();
    if (!subscriptions.length) return res.status(200).json({ sent: 0 });

    const payload = JSON.stringify({ title, body, url: url || '/feed', tag: tag || 'still-waters' });

    const hasApns = subscriptions.some(s => s.platform === 'ios');
    const apnsClient = hasApns && process.env.APNS_KEY_P8 ? http2.connect(APNS_HOST) : null;
    apnsClient?.on('error', e => console.error('APNs connection error:', e));

    // Send to all devices
    const results = await Promise.allSettled(
      subscriptions.map(async sub => {
        if (sub.platform === 'android') {
          if (!process.env.FCM_SERVICE_ACCOUNT_JSON) throw new Error('FCM not configured');
          try {
            await sendFcm(sub.device_token, { title, body, url: url || '/feed', tag });
          } catch (err) {
            if (err.statusCode === 410) {
              await fetch(
                `${SUPABASE_URL}/rest/v1/push_subscriptions?id=eq.${sub.id}`,
                { method: 'DELETE', headers: { 'apikey': SERVICE_ROLE_KEY, 'Authorization': `Bearer ${SERVICE_ROLE_KEY}`, 'Content-Profile': 'stillwaters' } }
              );
            }
            throw err;
          }
          return;
        }
        if (sub.platform === 'ios') {
          if (!apnsClient) throw new Error('APNs not configured');
          try {
            await sendApns(apnsClient, sub.device_token, { title, body, url: url || '/feed', tag });
          } catch (err) {
            if (err.statusCode === 410) {
              await fetch(
                `${SUPABASE_URL}/rest/v1/push_subscriptions?id=eq.${sub.id}`,
                { method: 'DELETE', headers: { 'apikey': SERVICE_ROLE_KEY, 'Authorization': `Bearer ${SERVICE_ROLE_KEY}`, 'Content-Profile': 'stillwaters' } }
              );
            }
            throw err;
          }
          return;
        }
        const pushSub = {
          endpoint: sub.endpoint,
          keys: { p256dh: sub.p256dh, auth: sub.auth }
        };
        try {
          await webpush.sendNotification(pushSub, payload);
        } catch (err) {
          // Subscription expired — remove it
          if (err.statusCode === 410 || err.statusCode === 404) {
            await fetch(
              `${SUPABASE_URL}/rest/v1/push_subscriptions?id=eq.${sub.id}`,
              { method: 'DELETE', headers: { 'apikey': SERVICE_ROLE_KEY, 'Authorization': `Bearer ${SERVICE_ROLE_KEY}`, 'Content-Profile': 'stillwaters' } }
            );
          }
          throw err;
        }
      })
    );

    apnsClient?.close();
    const sent = results.filter(r => r.status === 'fulfilled').length;
    return res.status(200).json({ sent });

  } catch (err) {
    console.error('Push error:', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

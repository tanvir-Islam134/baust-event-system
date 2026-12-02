import admin from 'firebase-admin';
import dotenv from 'dotenv';

dotenv.config();

let db = null;
let auth = null;

const projectId = process.env.FIREBASE_PROJECT_ID;
const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
const rawPrivateKey = process.env.FIREBASE_PRIVATE_KEY;
const privateKey = rawPrivateKey ? rawPrivateKey.replace(/\\n/g, '\n') : undefined;

if (!admin.apps.length) {
  if (projectId && clientEmail && privateKey && !privateKey.includes('YOUR_PRIVATE_KEY_HERE')) {
    admin.initializeApp({
      credential: admin.credential.cert({
        projectId,
        clientEmail,
        privateKey,
      }),
    });
    console.log('[Firebase Admin] Initialized with service account credentials');
  } else {
    // Provide a development fallback if credentials are not yet configured in .env
    console.warn(
      '[Firebase Admin] Notice: Firebase credentials are placeholder or unset in .env. Initializing in fallback mode.'
    );
    admin.initializeApp({
      projectId: projectId || 'baust-event-system',
    });
  }
}

try {
  db = admin.firestore();
  if (db && typeof db.settings === 'function') {
    try {
      // Remove RESOURCE_EXHAUSTED (code 8) from automatic SDK retry loops, prefer HTTP/1.1 REST
      // on Vercel serverless functions, and bound RPC timeout so quota exhaustion fails fast.
      db.settings({
        preferRest: true,
        ignoreUndefinedProperties: true,
        clientConfig: {
          interfaces: {
            'google.firestore.v1.Firestore': {
              retry_codes: {
                no_quota: ['DEADLINE_EXCEEDED', 'INTERNAL', 'UNAVAILABLE'],
                no_quota_write: ['UNAVAILABLE'],
              },
              retry_params: {
                fast: {
                  initial_retry_delay_millis: 100,
                  retry_delay_multiplier: 1.3,
                  max_retry_delay_millis: 1500,
                  initial_rpc_timeout_millis: 8000,
                  rpc_timeout_multiplier: 1,
                  max_rpc_timeout_millis: 8000,
                  total_timeout_millis: 8000,
                },
              },
              methods: {
                GetDocument: { retry_codes_name: 'no_quota', retry_params_name: 'fast' },
                ListDocuments: { retry_codes_name: 'no_quota', retry_params_name: 'fast' },
                RunQuery: { retry_codes_name: 'no_quota', retry_params_name: 'fast' },
                RunAggregationQuery: { retry_codes_name: 'no_quota', retry_params_name: 'fast' },
                BatchGetDocuments: { retry_codes_name: 'no_quota', retry_params_name: 'fast' },
                Commit: { retry_codes_name: 'no_quota_write', retry_params_name: 'fast' },
                CreateDocument: { retry_codes_name: 'no_quota_write', retry_params_name: 'fast' },
                UpdateDocument: { retry_codes_name: 'no_quota_write', retry_params_name: 'fast' },
              },
            },
          },
        },
      });
    } catch (settingsErr) {
      console.warn('[Firebase Admin] Firestore settings already locked:', settingsErr.message);
    }
  }
  auth = admin.auth();
} catch (error) {
  console.warn('[Firebase Admin] Warning getting db/auth instances:', error.message);
}

export { db, auth, admin };
export default admin;


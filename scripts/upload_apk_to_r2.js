const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');
const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');

// Resolve environment variables from the web app's .env.local
dotenv.config({ path: path.join(__dirname, '../apps/web/.env.local') });

const ACCOUNT_ID = process.env.R2_ACCOUNT_ID;
const ACCESS_KEY_ID = process.env.R2_ACCESS_KEY_ID;
const SECRET_ACCESS_KEY = process.env.R2_SECRET_ACCESS_KEY;
const BUCKET_NAME = process.env.R2_BUCKET_NAME;

if (!ACCOUNT_ID || !ACCESS_KEY_ID || !SECRET_ACCESS_KEY || !BUCKET_NAME) {
  console.error('Missing R2 environment variables. Ensure apps/web/.env.local is configured properly.');
  process.exit(1);
}

const s3Client = new S3Client({
  region: 'auto',
  endpoint: `https://${ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: ACCESS_KEY_ID,
    secretAccessKey: SECRET_ACCESS_KEY,
  },
});

const FLUTTER_APK_DIR = path.join(__dirname, '../apps/supro_flutter/build/app/outputs/flutter-apk');

// Flagship Mobile Strategy: Flutter (`apps/supro_flutter`) serves all official APK channels.
const ARTIFACTS = [
  {
    localPath: path.join(FLUTTER_APK_DIR, 'app-arm64-v8a-release.apk'),
    keys: ['supro-app.apk', 'supro.apk', 'supro-arm64.apk', 'supro-flutter.apk'],
  },
  {
    localPath: path.join(FLUTTER_APK_DIR, 'app-armeabi-v7a-release.apk'),
    keys: ['supro-armv7.apk'],
  },
  {
    localPath: path.join(FLUTTER_APK_DIR, 'app-release.apk'),
    keys: ['supro-universal.apk'],
  },
];

async function uploadApks() {
  let uploadedCount = 0;
  for (const item of ARTIFACTS) {
    if (!fs.existsSync(item.localPath)) {
      console.warn(`Skipping missing APK: ${item.localPath}`);
      continue;
    }
    const stat = fs.statSync(item.localPath);
    for (const key of item.keys) {
      console.log(`Uploading ${item.localPath} (${stat.size} bytes) to R2 ${BUCKET_NAME}/${key}...`);
      await s3Client.send(new PutObjectCommand({
        Bucket: BUCKET_NAME,
        Key: key,
        Body: fs.createReadStream(item.localPath),
        ContentType: 'application/vnd.android.package-archive',
        CacheControl: 'public, max-age=300, must-revalidate',
      }));
      uploadedCount++;
      console.log(`Uploaded -> ${key}`);
    }
  }
  if (uploadedCount === 0) {
    console.error('No APKs found to upload.');
    process.exit(1);
  }
  console.log(`Done! Uploaded ${uploadedCount} Flutter APK object(s) to R2 bucket ${BUCKET_NAME}.`);
}

uploadApks().catch((err) => {
  console.error('Error uploading APKs to R2:', err);
  process.exit(1);
});
